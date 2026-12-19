'use strict';
// בדיקת קצה-לקצה: התוסף נטען (unpacked) ל-Chromium, כספית מדומה (context.route) ושרת cxBot מדומה (127.0.0.1).
// מכסה: חיבור עם קוד, חיבור שפג בכספית (needs-login) והמשך אחרי התחברות, ריצה מלאה (קטלוג, מכירות לכל יום, קבצים לכספית),
// טריגר כפול, אותו קובץ לא נשלח פעמיים, כפתור שהשתנה (selector-miss), מגבלת 500 מחירים, מצב היכרות + הורדת דוח בלי סודות,
// "סנכרן עכשיו" מהטלפון (poll: ריצה אחת לכל בקשה, לא בזמן ריצה, שרת ישן), והיכרות עם מסך הנוכחות לפי התפריט (בלי לחיצות).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const D = require('../src/lib/days.js');
const X = require('../src/lib/xlsx.full.min.js');
const fx = require('./fixtures/data.js');
const fake = require('./fixtures/fake-cxbot.js');

const EXT_ID = 'mianlmahikfdnffiipdfpojnfjhcipbp';
const TOKEN = 'testbiz1.' + 'Q'.repeat(43);
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures/caspit/index.html'));
const POS = '<!doctype html><html dir="rtl"><body><h1>טוען תוכנה</h1><button id="x">ייצוא לאקסל</button><a href="#/catalogs">ממשקים</a><select><option>טעינת פריטים חדשים</option></select><input type="file">'
  + '<script>window.posHits=0;document.addEventListener("click",()=>{window.posHits++;localStorage.setItem("posHits",String(+(localStorage.getItem("posHits")||0)+1))},true);'
  + 'document.addEventListener("change",()=>localStorage.setItem("posHits",String(+(localStorage.getItem("posHits")||0)+1)),true)</script></body></html>';
const SECRETS = ['SESSIONabc123def456', 'eyJhbGciOiJIUzI1NiJ9', 'Zx9kQ2mP7vL4nR8sT1wY6bC3', 'owner@example.co.il', '052-1234567', '4580123412341234', 'hunter2pass', 'owner-secret-value'];

let ctx, srv, sw, tmp, ext;
const imports = [];
const salesReq = [];
const nlReq = []; // 0.1.13: דוחות מכירות שהורדו בסניף נחל לכיש
let nlMode = 'rows';
const today = D.dayStr(Date.now(), 'Asia/Jerusalem');
const days = [D.addDays(today, -2), D.addDays(today, -1)];

async function caspitRoute(route) {
  const u = new URL(route.request().url());
  const p = u.pathname;
  // המשרד האחורי של כספית: /bo#/... (כמו באתר האמיתי). כל נתיב אחר – "קופת המכירה" המדומה, שסופרת כל לחיצה (אסור שהתוסף ייגע בה)
  if (p === '/bo' || p === '/bo/') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE });
  const JSONR = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
  // 0.1.30: המבצע הקיים (טופס העריכה) – שמות, מחירים, ברקודים וטלפון; אסור שיגיעו לדוח, רק המפתחות והסוגים
  if (p === '/bo/promotions/301') return JSONR({ id: 301, name: 'קוקה קולה 1+1 סודי', description: 'מבצע סודי לחברים', price: 13.9, buy_quantity: 3, is_active: true, discount_type: null, store_ids: [7, 9], start_date: '2026-11-01', items: [{ barcode: '7290000000017', item_name: 'קוקה קולה 1.5 ליטר', price: 13.9 }, { barcode: '7290000000024', item_name: 'ספרייט 1.5 ליטר', price: 12.4, qty: 5 }], customer_group: { name: 'רותם בלומנפלד', phone: '0521234567' }, prices_by_barcode: { '7290000000099': { price: 4.55 } }, 'שם פרטי': 'משה' });
  if (p === '/bo/promotions/301/get_barcodes') return JSONR([{ barcode: '7290000000017', item_name: 'קוקה קולה 1.5 ליטר' }, { barcode: '7290000000024', item_name: 'ספרייט 1.5 ליטר', is_main: false }]);
  if (p === '/api/me') return JSONR({ email: 'owner@example.co.il', phone: '052-1234567', token: 'Zx9kQ2mP7vL4nR8sT1wY6bC3', items: [{ id: 4580123412341234, name: 'x' }] });
  // משימות של כספית (run-as-job) והקובץ שלהן
  if (/^\/bo\/merkaz\/(items\/(full_)?report\.xlsx|reports\/sales_items)$/.test(p)) return JSONR({ job_id: 7, success: true });
  // 0.1.21: "יצוא לאקסל" של לקוחות הקפה (כספית המדומה, hkXlsx) – xlsx כמו באמיתי; bad=1 – כותרות לא מוכרות
  if (p === '/bo/hakafa/customers_export.xlsx') return route.fulfill({ status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, body: Buffer.from(fx.hkXlsx(X, u.searchParams.get('bad') === '1')) });
  if (p === '/bo/files/get_job_result') {
    const f = u.searchParams.get('filename') || '';
    if (f === 'catalogs_with_barcodes.xlsx') return route.fulfill({ status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, body: Buffer.from(fx.catalogXlsx(X)) });
    if (f === 'catalogs.xlsx') return route.fulfill({ status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, body: Buffer.from(fx.catalogXlsx(X, true)) });
    const m = /^sales_items_(\d{4})(\d{2})(\d{2})_\d{8}\.csv$/.exec(f);
    // 0.1.13: הדוח לפי הסניף הנבחר בכספית המדומה (store). נחל לכיש: nlMode = rows (סניף ב / 2, ברירת מחדל) · empty (בלי מכירות) · same (אותו סניף כמו יהודה הנשיא)
    if (m) {
      const nl = u.searchParams.get('store') === 'נחל לכיש', day = `${m[1]}-${m[2]}-${m[3]}`;
      (nl ? nlReq : salesReq).push(f);
      const br = !nl ? null : nlMode === 'empty' ? { rows: false } : nlMode === 'same' ? { bn: 'סניף א', bno: '1' } : { bn: 'סניף ב', bno: '2' };
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/csv; charset=windows-1255' }, body: Buffer.from(fx.win1255(fx.salesCsv(day, br))) });
    }
    return route.fulfill({ status: 404, body: '' });
  }
  if (p === '/bo/merkaz/upload_csv_index') return JSONR({ load_catalog_jobs: [], meta: { files_structure: [{ job_type: 'new_items', columns: ['קוד פריט'], not_required_columns: [], skip_unnecessary_columns: true }], total: 1 } });
  if (p === '/bo/merkaz/upload_csv') {
    const b = JSON.parse(route.request().postData() || '{}');
    imports.push(b);
    return JSONR({ n: Math.max(0, String(b.text || '').trim().split('\n').length - 1) });
  }
  if (!p.startsWith('/api/') && !p.startsWith('/bo/')) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: POS });
  return route.fulfill({ status: 404, body: '' });
}
const store = () => sw.evaluate(() => chrome.storage.local.get(null));
async function waitFor(fn, ms, what) {
  const end = Date.now() + (ms || 120e3);
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout waiting for ' + (what || 'condition'));
    await new Promise((r) => setTimeout(r, 400));
  }
}
// מחכה שריצה שהתחילה אחרי t0 תסתיים
const waitRun = (t0) => waitFor(async () => { const s = await store(); return s.st && s.st.lastRun && s.st.lastRun.at > t0 ? s : null; }, 240e3, 'run end');
const caspitPage = () => ctx.pages().find((p) => p.url().startsWith('https://caspit.valu.co.il/'));
const posHits = (p) => p.evaluate(() => +(localStorage.getItem('posHits') || 0));

test.before(async () => {
  srv = await fake.start({ token: TOKEN, days: days.concat([today]) });
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cxext-'));
  ext = path.join(tmp, 'ext');
  execFileSync(process.execPath, [path.join(__dirname, '../build.js'), '--backend', 'local', '--api', `http://127.0.0.1:${srv.port}/cxBot`, '--out', ext], { stdio: 'pipe' });
  impOn(ext);
  ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    channel: 'chromium', headless: true, acceptDownloads: true,
    // כספית האמיתית לא נגישה בבדיקה: בלשונית שהתוסף פותח, הבקשה הראשונה לפעמים יוצאת לפני שה-route מחובר. בסביבת הפיתוח
    // האתר חסום (דף שגיאה → התוסף טוען מחדש → הדמה), אבל ב-GitHub הוא נטען באמת (דף של Cloudflare) והבדיקה נכשלה.
    // מפנים את הכתובת ל-127.0.0.1 (חיבור נדחה) – אותה התנהגות בכל מקום
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP caspit.valu.co.il 127.0.0.1', '--no-proxy-server'],
  });
  await ctx.route(/^https?:\/\/(?!(127\.0\.0\.1|localhost|caspit\.valu\.co\.il)[:/])/, (r) => r.abort()); // סבב בדיקה 1: בלי שום רשת אמיתית (כספית – רק המדומה; השרת – 127.0.0.1)
  await ctx.route('https://caspit.valu.co.il/**', caspitRoute);
  sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
});
// במוצר העלאה לכספית כבויה (selectors.json importEnabled:false) – כדי לבדוק את זרימת הייבוא על כספית המדומה, מדליקים אותה בעותק של הבדיקה
function impOn(dir) {
  const f = path.join(dir, 'selectors.json'), j = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(j.importEnabled, true, 'במוצר – פעיל (מ-0.1.4)');
  j.importEnabled = true;
  j.hkSync = false; // 0.1.21: יתרות הקפה – כבוי בעותק של הבדיקה (הבדיקות הקודמות לא משתנות); הבדיקות של hkSnap מדליקות דרך sel()
  j.branch.switch.ms = 8000; j.branch.switch.settle = 800; // 0.1.13: בבדיקה – המתנה קצרה לבחירת סניף שלא נקלטת
  j.branch.switch.reloadMs = 6000; j.branch.switch.commitMs = 3000; // 0.1.22: בבדיקה – המתנה קצרה לטעינה מחדש של כספית אחרי החלפת סניף
  fs.writeFileSync(f, JSON.stringify(j));
}
test.after(async () => {
  if (ctx) await ctx.close();
  if (srv) await srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('התוסף נטען עם המזהה הקבוע (key), הרשאות מינימליות', async () => {
  assert.equal(new URL(sw.url()).host, EXT_ID);
  const m = await sw.evaluate(() => chrome.runtime.getManifest());
  assert.deepEqual(m.permissions.sort(), ['alarms', 'idle', 'nativeMessaging', 'scripting', 'storage']); // nativeMessaging – הגשר למסוף (0.1.39+)
  assert.deepEqual(m.host_permissions, ['https://caspit.valu.co.il/*', 'http://127.0.0.1/*']);
  const al = await waitFor(async () => { const a = await sw.evaluate(async () => (await chrome.alarms.getAll()).map((x) => x.name)); return a.includes('daily') && a.includes('tick') && a.includes('poll') ? a : null; }, 10e3, 'alarms');
  assert.ok(al.length >= 3);
});

test('חיבור: קוד שגוי נדחה, קוד נכון מתחבר (עמוד ההגדרות)', async () => {
  const pg = await ctx.newPage();
  await pg.goto(`chrome-extension://${EXT_ID}/options.html`);
  await pg.fill('#tok', 'not-a-token');
  await pg.click('#connect');
  await pg.waitForFunction(() => document.getElementById('msg').textContent.includes('לא תקין'));
  await pg.fill('#tok', TOKEN);
  await pg.click('#connect');
  await pg.waitForFunction(() => document.getElementById('msg').textContent.includes('מחובר'));
  assert.equal((await store()).token, TOKEN);
  assert.equal(await pg.textContent('#biz'), 'עסק בדיקה');
  await pg.close();
});

test('חיבור לכספית פג → "צריך התחברות", בלי למלא סיסמה; אחרי התחברות הבדיקה הבאה מריצה הכול', async () => {
  const pop = await ctx.newPage();
  await pop.goto(`chrome-extension://${EXT_ID}/popup.html`);
  let t0 = Date.now();
  await pop.click('#sync');
  let s = await waitRun(t0);
  const diag = async () => { const p = caspitPage(); return p ? { url: p.url(), body: (await p.evaluate(() => document.body && document.body.innerText).catch(() => '?') || '').slice(0, 300) } : { pages: ctx.pages().map((x) => x.url()) }; };
  assert.equal(s.st.lastRun.st, 'needs-login', JSON.stringify(s.st.lastRun) + ' ' + JSON.stringify(await diag()));
  const cp = caspitPage();
  assert.ok(cp, 'extension opened its own Caspit tab');
  assert.equal(await cp.evaluate(() => document.getElementById('p').value + document.getElementById('u').value), '');
  const rep = srv.ops('report').at(-1);
  assert.equal(rep.err.code, 'needs-login');
  await pop.reload();
  await pop.waitForFunction(() => document.getElementById('stT').textContent.includes('צריך להתחבר'));

  // בעל העסק מתחבר בלשונית; הבדיקה של כל 15 דקות מגלה שצריך לרוץ ומתזמנת התחלה בעוד 2 דקות
  await cp.evaluate(() => { localStorage.setItem('auth', '1'); location.hash = '#/catalogs'; });
  assert.equal(await sw.evaluate(() => self.__cxTest.tick()), true);
  assert.ok(await sw.evaluate(async () => !!(await chrome.alarms.get('start'))));
  t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startAuto()); // כמו ה-alarm 'start' אחרי 2 דקות
  s = await waitRun(t0);
  assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
  assert.equal(s.st.lastOkDay, D.slotDay(Date.now(), '03:00', 'Asia/Jerusalem'));

  // קטלוג: הועלה ונשמר
  const up = srv.ops('upload');
  const cat = up.filter((c) => c.items);
  assert.equal(cat.length, 1);
  assert.equal(cat[0].items.length, 3);
  assert.ok(cat[0].items.every((x) => x.bc || (x.bcs && x.bcs.length)), 'הקטלוג "כולל ברקודים" (ולא "יצוא לאקסל" בלי ברקודים): ' + JSON.stringify(cat[0].items[0]));
  assert.deepEqual(salesReq.slice(0, 2).map((f) => f.slice(12, 20)), days.map((d) => d.replace(/-/g, '')), 'דוח מכירות לכל יום – התאריך נבחר בלוח השנה');
  // מכירות: כל יום שלם בנפרד, אף פעם לא היום
  const sales = up.filter((c) => c.kind === 'sales');
  assert.deepEqual(sales.map((c) => c.day), days);
  // 0.1.13 (א): שני סניפים → העלאה אחת לכל יום עם שני מספרי סניף (יהודה הנשיא 3 שורות + נחל לכיש 2), וכספית חזרה ליהודה הנשיא
  for (const c of sales) { assert.equal(c.lines.length, 5); assert.ok(c.lines.every((l) => l.d === c.day)); assert.deepEqual([...new Set(c.lines.map((l) => l.bk))].sort(), ['1', '2']); assert.equal(c.parts, 1); }
  assert.deepEqual(nlReq.slice(0, 2).map((f) => f.slice(12, 20)), days.map((d) => d.replace(/-/g, '')), 'אותו דוח לאותו יום גם בנחל לכיש');
  assert.equal(await caspitPage().evaluate(() => localStorage.getItem('store') || 'יהודה הנשיא'), 'יהודה הנשיא');
  assert.deepEqual(s.st.lastRun.sum.sales[days[0]].brs, [['יהודה הנשיא', 3], ['נחל לכיש', 2]]);
  assert.ok(!sales.some((c) => c.day === today));
  assert.ok(srv.ops('apply').length >= 3);
  // קבצים לכספית: פריטים חדשים ואז מחירים, עם האפשרות הנכונה, ודיווח תוצאה
  assert.deepEqual(imports.map((i) => i.type), ['new', 'price']);
  assert.match(imports[0].text, /900001/);
  assert.match(imports[1].text, /101,5\.5/);
  const ir = srv.ops('importResult');
  assert.deepEqual(ir.map((r) => [r.kind, r.n, r.ok]), [['new', 1, true], ['price', 2, true]]);
  assert.deepEqual(ir.map((r) => [r.id, r.status, r.errors, r.loaded]), [[25521, 'בוצע', 0, 1], [25522, 'בוצע', 0, 2]], 'השורה החדשה בטבלת "טעינות קודמות" (מזהה גדול מהקודם, השם שלנו)');
  assert.ok(imports.every((i) => /^lp-(new|price)-[\w-]+\.csv$/.test(i.name)), 'שם ייחודי לריצה: ' + imports.map((i) => i.name));
  { const evs = await caspitPage().evaluate(() => window.ev || []); assert.ok(!evs.includes('cancel') && !evs.includes('histlink'), 'לא נלחץ שום דבר בטבלת "טעינות קודמות"'); }
  assert.equal(srv.ops('export').find((e) => e.kind === 'price').max, 500);
  assert.equal(srv.ops('export').find((e) => e.kind === 'new').max, 50);
  const last = srv.ops('report').at(-1);
  assert.equal(last.st, 'ok');
  // הקובץ לא ירד לתיקיית ההורדות (נתפס), ותצוגת הלשונית לא הוחלפה ללשונית אחרת
  assert.equal(ctx.pages().filter((p) => p.url().startsWith('https://caspit.valu.co.il/')).length, 1);
  await pop.close();
});

test('טריגר כפול אחרי הצלחה – לא רץ שוב; ריצה ידנית נוספת לא שולחת שוב אותם קבצים', async () => {
  assert.equal(await sw.evaluate(() => self.__cxTest.trigger('idle')), false);
  assert.equal(await sw.evaluate(async () => !!(await chrome.alarms.get('start'))), false);
  const nSales = srv.ops('upload').filter((c) => c.kind === 'sales').length, nImp = imports.length;
  const t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  assert.equal(s.st.lastRun.st, 'ok');
  assert.equal(srv.ops('upload').filter((c) => c.kind === 'sales').length, nSales, 'same sales file not uploaded twice');
  assert.equal(imports.length, nImp, 'same CSV not imported twice the same day');
  assert.deepEqual(Object.values(s.st.lastRun.sum.sales).map((x) => x.skip), ['same', 'same']);
});

test('"סנכרן עכשיו" מהטלפון: בקשה → ריצה אחת (manual, req); poll נוסף לא מתחיל שוב; בזמן ריצה – לא; שרת ישן → כל 15 דקות', async () => {
  const pollOnce = () => sw.evaluate(() => self.__cxTest.pollOnce());
  const helloReq = (id) => srv.ops('hello').filter((h) => h.req === id);
  // בלי בקשה – כלום
  assert.equal(await pollOnce(), null);
  srv.req = 'qtest0001aa'; srv.taken = false;
  let t0 = Date.now();
  if (!(await pollOnce())) await pollOnce(); // (ה-alarm של כל דקה יכול להקדים את הבדיקה)
  let s = await waitFor(async () => { const x = await store(); return x.st && x.st.lastRun && x.st.lastRun.at > t0 && x.st.lastRun.req ? x : null; }, 240e3, 'remote run');
  assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
  assert.equal(s.lastReq, 'qtest0001aa');
  assert.equal(helloReq('qtest0001aa').length, 1, 'hello אחד עם הבקשה');
  assert.equal(helloReq('qtest0001aa')[0].manual, true);
  // שלוש בדיקות נוספות – גם אם השרת עדיין מחזיר את אותה בקשה – לא מתחילות ריצה נוספת
  srv.taken = false;
  const nHello = srv.ops('hello').length;
  for (let i = 0; i < 3; i++) assert.equal(await pollOnce(), null);
  assert.equal(srv.ops('hello').length, nHello);
  srv.taken = true;
  // בזמן ריצה (busy) – לא מתחילים, וגם לא פונים לשרת
  await sw.evaluate(() => { self.__cxTest.startRun({ manual: true }); });
  await waitFor(() => sw.evaluate(() => self.__cxTest.isBusy()), 10e3, 'busy');
  srv.req = 'qtest0002bb'; srv.taken = false;
  const nPoll = srv.ops('poll').length;
  assert.equal(await pollOnce(), null);
  assert.equal(srv.ops('poll').length, nPoll, 'בזמן ריצה – בלי פנייה לשרת');
  await waitFor(() => sw.evaluate(() => !self.__cxTest.isBusy()), 240e3, 'run end');
  t0 = Date.now();
  if (!(await pollOnce())) await pollOnce();
  s = await waitFor(async () => { const x = await store(); return x.st && x.st.lastRun && x.st.lastRun.at > t0 && x.st.lastRun.req ? x : null; }, 240e3, 'remote run 2');
  assert.equal(helloReq('qtest0002bb').length, 1);
  srv.req = null;
  // שרת ישן (bad-op) → הבדיקה מאטה ל-15 דקות, בלי תקלה בחלון; שרת חדש → חזרה לכל דקה
  srv.noPoll = true;
  assert.equal(await pollOnce(), null);
  assert.equal(await sw.evaluate(async () => (await chrome.alarms.get('poll')).periodInMinutes), 15);
  srv.noPoll = false;
  await pollOnce();
  assert.equal(await sw.evaluate(async () => (await chrome.alarms.get('poll')).periodInMinutes), 1);
  // העסק כבוי זמנית (403) → לא מפסיקים לבדוק, רק כל 15 דקות
  srv.bizOff = true;
  assert.equal(await pollOnce(), null);
  assert.equal(await sw.evaluate(async () => (await chrome.alarms.get('poll')).periodInMinutes), 15);
  srv.bizOff = false;
  await pollOnce();
  assert.equal(await sw.evaluate(async () => (await chrome.alarms.get('poll')).periodInMinutes), 1);
  // ריצה שממתינה לניסיון חוזר: הבקשה לא מתחילה ריצה, ו-poll מדווח מתי הניסיון הבא (wait)
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get('run')).run);
  await sw.evaluate(async () => { const { run } = await chrome.storage.local.get('run'); await chrome.storage.local.set({ run: Object.assign({}, run, { st: 'wait', retryAt: Date.now() + 600e3, touchedAt: Date.now() }) }); });
  srv.req = 'qtest0003cc'; srv.taken = false;
  assert.equal(await pollOnce(), null);
  assert.ok(srv.ops('poll').at(-1).wait > Date.now(), JSON.stringify(srv.ops('poll').at(-1)));
  assert.equal(helloReq('qtest0003cc').length, 0);
  assert.notEqual((await store()).lastReq, 'qtest0003cc', 'בקשה שלא התחילה – לא מסומנת');
  await sw.evaluate(async (r) => chrome.storage.local.set({ run: r }), saved);
  srv.req = null;
});

test('כפתור שהשתנה בכספית → selector-miss, דיווח לשרת, בלי ניסיון חוזר', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.setItem('variant', 'new'); location.hash = '#/'; });
  const t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  assert.equal(s.st.lastRun.st, 'fail');
  assert.equal(s.st.lastRun.code, 'selector-miss');
  assert.equal(s.st.lastRun.step, 'catalog');
  assert.equal(srv.ops('report').at(-1).err.code, 'selector-miss');
  assert.equal(await sw.evaluate(async () => !!(await chrome.alarms.get('retry'))), false);
  // גם הבדיקה של כל 15 דקות לא מנסה שוב באותו מועד (גם אם היום עוד לא סונכרן)
  await sw.evaluate(async () => { const { st } = await chrome.storage.local.get('st'); st.lastOkDay = '2000-01-01'; await chrome.storage.local.set({ st }); });
  assert.equal(await sw.evaluate(() => self.__cxTest.trigger('tick')), false);
  await cp.evaluate(() => { localStorage.removeItem('variant'); location.hash = '#/'; });
});

test('יותר מ-500 מחירים → עוצר, לא טוען לכספית', async () => {
  srv.exportN.price = 600;
  const nImp = imports.length;
  const t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  assert.equal(s.st.lastRun.code, 'limit');
  assert.equal(s.st.lastRun.step, 'exportPrice');
  assert.equal(imports.length, nImp);
  srv.exportN.price = 2;
});

test('מצב היכרות: דוח מסונן, עד 1MB, בלי סודות שתולים, ניתן להורדה ולשליחה', async () => {
  const pop = await ctx.newPage();
  await pop.goto(`chrome-extension://${EXT_ID}/popup.html`);
  await caspitPage().evaluate(() => localStorage.removeItem('brPicks')); // 0.1.13: רק הבחירות של ההיכרות
  await pop.click('#disc');
  const s = await waitFor(async () => { const x = await store(); return x.discSt && x.discSt.st !== 'run' && x.disc ? x : null; }, 420e3, 'discovery'); // 0.1.28: גם טופסי המבצע
  assert.equal(s.discSt.st, 'ok', JSON.stringify(s.disc.rep.err));
  const rep = s.disc.rep;
  const txt = JSON.stringify(rep);
  for (const x of SECRETS) assert.ok(!txt.includes(x), 'leaked ' + x);
  assert.ok(s.disc.size <= 1024 * 1024);
  const HKP = ['hk-customers', 'hk-reports', 'hk-cust-reports', 'hk-sales-lines', 'hk-sales-total', 'hk-monthly', 'hk-merakez', 'hk-shipments', 'hk-sales-all'];
  const PAY = ['pay-reports', 'pay-hos', 'pay-rikuz', 'pay-cat', 'pay-x'];
  assert.deepEqual(rep.pages.map((p) => p.name), ['catalogs', 'csv-imports', 'sales', 'employees', 'emp-hours', ...HKP, 'imp-screen', 'promos', ...PAY]);
  // 0.1.13 דוחות אמצעי תשלום לפי hash ישיר; רק "יצוא לאקסל" נלחץ (רק ב-payment-reports יש)
  const p1 = rep.pages.find((p) => p.name === 'pay-reports'), p2 = rep.pages.find((p) => p.name === 'pay-x');
  assert.deepEqual(rep.pages.filter((p) => PAY.includes(p.name)).map((p) => p.hash), ['#/payment-reports', '#/payment-report-hos', '#/rikuz-reports', '#/payments-by-categories-reports', '#/xreports']);
  assert.deepEqual(p1.heads, [['תאריך', 'סניף', 'מזומן', 'אשראי', 'הקפה', 'סה"כ']]);
  assert.deepEqual(p1.probe.map((x) => [x.op, x.found, x.done]), [['click', true, true]]);
  assert.equal(p2.probe[0].found, false, 'בלי יצוא – לא לוחצים כלום');
  assert.ok(p1.controls.some((c) => c.id === 'payStore' && c.tag === 'select') && p1.controls.some((c) => c.id === 'payDay'));
  const payF = rep.files.filter((f) => f.flow === 'hkExport' && /^pay-/.test(f.page));
  assert.deepEqual(payF.map((f) => [f.page, !f.none]), [['pay-reports', true], ['pay-hos', false], ['pay-rikuz', false], ['pay-cat', false], ['pay-x', false]]);
  assert.deepEqual(payF[0].hdr, ['תאריך', 'סניף', 'מזומן', 'אשראי', 'הקפה', 'סה"כ']); assert.deepEqual(payF[0].kinds[1], ['date', 'text', 'num', 'num', 'num', 'num']);
  assert.equal(await caspitPage().evaluate(() => localStorage.getItem('payX')), '1');
  // 0.1.13: רשימות בחירה קצרות (בלי לפתוח): סוג דוח / סניף / קופה / אמצעי תשלום – כן; קופאי (שמות) – רק '?'
  const lsOf = (p) => Object.fromEntries((p.lists || []).filter((x) => x.lbl !== '?').map((x) => [x.lbl, x.opts]));
  assert.deepEqual(lsOf(p1), { 'סניף': ['יהודה הנשיא', 'נחל לכיש'], 'סוג דוח': ['מפורט', 'מרוכז'], 'קופה': ['כל הקופות', 'קופה 1', 'קופה 2'], 'אמצעי תשלום': ['מזומן', 'אשראי', 'הקפה'] }, JSON.stringify(p1.lists));
  assert.ok(p1.lists.some((x) => x.lbl === '?' && x.opts === undefined), 'רשימת הקופאים – בלי תווית ובלי אפשרויות');
  assert.ok(!txt.includes('זלמן') && !txt.includes('קופאיסקי'), 'שם קופאי בדוח');
  assert.ok(!rep.pages.some((p) => p.hash === '#/stock-report'), 'דוח שלא קשור לאמצעי תשלום – לא נפתח');
  // תיקון בודק 0.1.12: "הגדרות אשראי", "ייבוא תקבולים", "הוסף אמצעי תשלום" (מילה אסורה / הגדר / ייבוא) ו"דוח תקבולים" שלא תחת "דוחות" – לא נפתחו
  for (const h of ['#/credit-settings', '#/receipts-import', '#/payment-methods/new', '#/receipts-outside']) assert.ok(!rep.pages.some((p) => p.hash === h), 'נפתח: ' + h);
  // 0.1.13: בלי findAll – התפריט "דוחות" כבר לא נפתח במעבר עכבר; קישור עם מילה אסורה שגלוי בדף עדיין מסומן bad
  assert.equal(rep.menu.find((l) => l.h === '#/receipts-outside').u, undefined, 'קישור מחוץ לתפריט – בלי u');
  assert.ok(p1.controls.every((c) => c.options === undefined && c.placeholder === undefined && (c.text === undefined || /^(הצג|יצוא לאקסל)$/.test(c.text))), 'noText: ' + JSON.stringify(p1.controls.filter((c) => c.text || c.options)));
  assert.ok(!JSON.stringify(p1).includes('99887.5'), 'בלי tfoot');
  for (const nm of ['4321.5', '8765.25', '345.75', '13432.5']) assert.ok(!txt.includes(nm), 'סכום מהדוח: ' + nm);
  // 0.1.12 בחירת סניף: מתועד בכל מסך, בלי select / click / פוקוס על הפקד (attHits למטה, branch-*)
  const br = rep.branch.picks.find((b) => /store-switch-field/.test(b.css));
  assert.ok(br, JSON.stringify(rep.branch));
  assert.equal(br.kind, 'dropdown'); assert.deepEqual(br.opts, ['יהודה הנשיא', 'נחל לכיש']); assert.equal(br.t, 'יהודה הנשיא');
  assert.ok(br.on.includes('catalogs') && br.on.includes('hk-customers') && br.on.includes('pay-reports'), JSON.stringify(br.on));
  assert.deepEqual(rep.branch.store, ['יהודה הנשיא'], 'רק שם הסניף, לא הטקסט המלא: ' + JSON.stringify(rep.branch.store));
  // תיקון בודק 0.1.12: "נחל לכיש: ₪12,345.00" → רק "נחל לכיש"; שום טקסט מלא / סכום מהפקדים
  assert.ok(rep.branch.picks.some((b) => b.t === 'נחל לכיש' && b.on.includes('pay-reports')), JSON.stringify(rep.branch.picks));
  const brTxt = JSON.stringify(rep.branch);
  for (const x of ['12,345', '₪', 'לארג', 'חנות']) assert.ok(!brTxt.includes(x), 'טקסט מלא בפקד הסניף: ' + x + ' ' + brTxt);
  const hkB = rep.branch.picks.find((b) => b.css === 'select#hkStore');
  assert.ok(hkB && hkB.opts.every((o) => o === 'נחל לכיש' || o === 'יהודה הנשיא'), 'בדף priv – רק שמות סניפים: ' + JSON.stringify(hkB));
  // 0.1.13: הבחירה הוחלפה רק פעם אחת – לקוחות ההקפה בנחל לכיש (discBranch) – וחזרה ליהודה הנשיא; בשאר ההיכרות (גם דפי pay) – לא
  assert.equal(await caspitPage().evaluate(() => localStorage.getItem('brPicks')), 'נחל לכיש;יהודה הנשיא;');
  assert.equal(await caspitPage().evaluate(() => localStorage.getItem('store')), 'יהודה הנשיא');
  assert.equal(rep.brEnd, 'ok');
  const bd = rep.brDisc;
  assert.equal(bd.ok, true, JSON.stringify(bd)); assert.equal(bd.br, 'נחל לכיש');
  assert.deepEqual(bd.pages.map((x) => [x.name, x.tables[0].rows, x.file.rows]), [['hk-customers', 1, 3], ['hk-reports', 1, 3]], 'בנחל לכיש – רשימה אחרת (שורה אחת)');
  assert.deepEqual(bd.pages[0].file.hdr, ['מספר לקוח', 'שם לקוח', 'ח.פ/ע.מ', 'טלפון', 'כתובת', 'יתרה', '?']);
  assert.deepEqual(bd.pages[0].tables[0].th, ['מספר לקוח', 'שם לקוח', 'ח.פ/ע.מ', 'טלפון', 'כתובת', 'יתרה', 'פעולות']);
  for (const nm of ['גן העיר', '515151515', '6999999', 'הגפן', '77.1']) assert.ok(!txt.includes(nm), 'פרט לקוח של נחל לכיש בדוח: ' + nm);
  // 0.1.12 מבצעים: "כרטיס הטבות" (מעבר עכבר) ← "מבצעים"; הלחיצה היחידה – "יצוא לאקסל"; "הוסף מבצע" / ייבוא – רק מתועדים (בלי לחיצה ובלי ניווט)
  const pr = rep.pages.find((p) => p.name === 'promos');
  assert.equal(pr.ok, true, JSON.stringify(pr)); assert.equal(pr.hash, '#/promotions');
  assert.equal(rep.menu.find((l) => l.t === 'ייבוא מבצעים').bad, true); assert.equal(rep.menu.find((l) => l.t === 'הוספת מבצעים').bad, true);
  assert.deepEqual(pr.probe.map((x) => [x.op, x.found, x.done]), [['click', true, true]]);
  assert.deepEqual(pr.heads, [['מספר מבצע', 'שם מבצע', 'מתאריך', 'עד תאריך', 'סוג מבצע', 'מחיר מבצע', 'סטטוס', 'פעולות']]);
  const mk = pr.scr.marks.map((m) => m.t);
  for (const t of ['ייבוא מבצעים', 'הוסף מבצע', 'ייבוא מבצעים מקובץ']) assert.ok(mk.includes(t), t + ' ' + JSON.stringify(pr.scr.marks));
  assert.equal(pr.scr.marks.find((m) => m.t === 'הוסף מבצע').h, '#/promotions/new', 'hash של "הוסף מבצע" – מתועד בלבד');
  assert.ok(pr.scr.files.some((f) => f.accept === '.xlsx,.csv' && !f.vis), 'שדה הקובץ (מוסתר) של הייבוא – מתועד');
  assert.ok(pr.controls.some((c) => c.text === 'יצוא לאקסל'));
  for (const h of ['#/promotions/new', '#/promotions-import']) assert.ok(rep.menu.some((l) => l.h === h), 'קישורי התת-תפריט של "כרטיס הטבות": ' + h);
  const pf = rep.files.find((f) => f.page === 'promos');
  assert.ok(pf && !pf.none, JSON.stringify(rep.files));
  assert.equal(pf.hi, 1); assert.deepEqual(pf.hdr, ['מספר מבצע', 'שם מבצע', 'מתאריך', 'עד תאריך', 'סוג מבצע', 'מחיר מבצע', 'סטטוס']);
  assert.deepEqual(pf.kinds[2], ['num', 'text', 'date', 'date', 'text', 'num', 'text']);
  assert.equal(await caspitPage().evaluate(() => localStorage.getItem('prmX')), '1', '"יצוא לאקסל" נלחץ פעם אחת');
  for (const nm of ['קוקה קולה', 'במבה', 'X+Y', '30/11/2026']) assert.ok(!txt.includes(nm), 'תוכן מבצע בדוח: ' + nm);
  // 0.1.28 טופסי המבצע (מסך): "הוסף מבצע" ו"עריכה" (שורה ראשונה) – לחיצה אחת כל אחד; בטופס קריאה בלבד; יציאה בלי לחיצה; מספר השורות לא השתנה
  { const PF = rep.promoForm, PE = rep.promoEdit;
    assert.equal(PF.st, 'ok', JSON.stringify(PF)); assert.equal(PE.st, 'ok', JSON.stringify(PE));
    assert.equal(rep.promoAlarm, undefined); assert.equal(PF.alarm, false); assert.equal(PE.alarm, false);
    assert.deepEqual([PF.before, PF.after, PE.before, PE.after], [2, 2, 2, 2]);
    assert.deepEqual([PF.kind, PF.hash, PF.leave, PE.kind, PE.hash, PE.leave], ['route', '#/promotions/new', 'nav', 'route', '#/promotions/{id}/edit', 'nav']);
    assert.equal(PF.click.t, 'הוסף מבצע'); assert.equal(PF.click.where, 'page'); assert.equal(PE.click.by, 'text');
    assert.deepEqual(PF.heads, ['הוספת מבצע', 'פרטי מבצע', 'תנאי המבצע', 'מוצרים במבצע']);
    assert.deepEqual(PE.heads, ['עריכת מבצע ?', 'פרטי מבצע', 'תנאי המבצע', 'מוצרים במבצע'], 'כותרת עם שם המבצע → רק המילים המבניות');
    const fl = (R) => Object.fromEntries(R.fields.filter((f) => f.kind !== 'radio').map((f) => [f.lbl, f])), A = fl(PF), E = fl(PE);
    assert.deepEqual(Object.keys(A), ['שם מבצע', 'סוג מבצע', 'סוג הטבה', 'כמות', 'מחיר מבצע', 'אחוז הנחה', 'מתאריך', 'עד תאריך', 'מועדון לקוחות', 'פעיל', 'מוצרים']);
    assert.deepEqual(Object.keys(E), Object.keys(A));
    assert.deepEqual([A['שם מבצע'].kind, A['שם מבצע'].req, A['שם מבצע'].ph, A['שם מבצע'].vis], ['text', true, 'שם המבצע', true]);
    assert.deepEqual([A['סוג מבצע'].kind, A['סוג מבצע'].n], ['select', 5]); assert.deepEqual(A['סוג מבצע'].opts, ['בחר סוג', 'מחיר קבוע', 'כמות במחיר', 'אחוז הנחה', 'קנה X קבל Y']);
    assert.deepEqual([A['סוג הטבה'].kind, A['סוג הטבה'].opened, A['סוג הטבה'].closed], ['multiselect', true, true]); assert.deepEqual(A['סוג הטבה'].opts, ['הנחה בשקלים', 'הנחה באחוזים', 'מחיר מבצע']);
    assert.deepEqual([A['מועדון לקוחות'].n, A['מועדון לקוחות'].opts], [2, undefined], 'מועדון / לקוחות – רק המספר');
    assert.deepEqual([A['מוצרים'].kind, A['מוצרים'].search, A['מוצרים'].async, A['מוצרים'].n, A['מוצרים'].opts], ['multiselect', true, true, 0, undefined], 'פריטים – חיפוש אסינכרוני, בלי הקלדה');
    // 0.1.29: placeholder גולמי (עד 80 תווים) – רצף ספרות ארוך מוחלף בניקוי הכללי
    assert.deepEqual([A['כמות'].kind, A['מחיר מבצע'].ph, A['אחוז הנחה'].ph], ['number', '0.00', '[phone]'], 'מספר טלפון – הניקוי הכללי מחליף');
    assert.deepEqual([A['מתאריך'].kind, A['מתאריך'].dp, A['מתאריך'].ro, A['מתאריך'].ph], ['date', 'vdp', true, 'dd/mm/yyyy']);
    assert.deepEqual([A['שם מבצע'].grp, A['כמות'].grp, A['מוצרים'].grp], ['פרטי מבצע', 'תנאי המבצע', 'מוצרים במבצע'], '0.1.29: הקבוצה של כל שדה');
    assert.deepEqual([A['שם מבצע'].ord, A['סוג מבצע'].ord], [0, 1]); assert.equal(A['מחיר מבצע'].step, '0.01');
    assert.deepEqual(rep.promoList.cols, ['מספר מבצע', 'שם מבצע', 'מתאריך', 'עד תאריך', 'סוג מבצע', 'מחיר מבצע', 'סטטוס', 'פעולות'], '0.1.29: כותרות הרשימה');
    assert.deepEqual([PF.tabs, PE.tabs], [[], []], 'בטופס הזה אין לשוניות');
    assert.deepEqual([A['עד תאריך'].dp, A['עד תאריך'].req, A['עד תאריך'].fmt], ['native', true, 'yyyy-mm-dd']);
    assert.deepEqual(PF.fields.filter((f) => f.kind === 'radio').map((f) => [f.lbl, f.group]), [['כל הימים', 'pfDays'], ['ימים נבחרים', 'pfDays']]);
    assert.ok(Object.values(A).every((f) => f.filled !== true || f.lbl === 'מועדון לקוחות'), 'טופס ההוספה ריק');
    // עריכה: רק "יש ערך" ותבנית התאריך – בלי הערכים עצמם
    for (const k of ['שם מבצע', 'סוג מבצע', 'סוג הטבה', 'כמות', 'מחיר מבצע', 'מתאריך', 'עד תאריך', 'מוצרים']) assert.equal(E[k].filled, true, k);
    // תיקון בודק 3: תיבת סימון / רדיו – בלי filled (מה שמסומן במבצע הקיים)
    assert.equal(E['פעיל'].filled, undefined); assert.ok(PE.fields.filter((f) => f.kind === 'radio' || f.kind === 'checkbox').every((f) => f.filled === undefined), JSON.stringify(PE.fields));
    assert.equal(E['אחוז הנחה'].filled, false); assert.equal(E['מתאריך'].fmt, 'dd/mm/yyyy'); assert.equal(E['עד תאריך'].fmt, 'yyyy-mm-dd'); assert.equal(E['מוצרים'].multi, true);
    assert.deepEqual(PF.btns, ['שמור', 'ביטול']); assert.deepEqual(PE.btns, ['שמור', 'ביטול', 'מחק מבצע']);
    for (const v of ['קוקה', '13.9', '01/11/2026', '2026-11-30', '1.5 ליטר', 'כהנוביץ', 'זהב']) assert.ok(!JSON.stringify([PF, PE]).includes(v) && !txt.includes(v), 'ערך מטופס המבצע בדוח: ' + v);
    const g = await caspitPage().evaluate(() => ['prmAdd', 'prmEdit', 'prmMsOpen', 'prmExtra', 'prmState'].map((k) => localStorage.getItem(k)));
    assert.deepEqual(g, ['1', '1', '2', null, null], 'לחיצה אחת על "הוסף מבצע", אחת על "עריכה"; "שמור" / "ביטול" לא נלחצו'); }
  // 0.1.12: מסך הייבוא – קריאה בלבד: בלי שום לחיצה / פוקוס / שינוי (impClicks של הרינדור האחרון), בלי בחירת סוג ובלי קובץ
  const is = rep.pages.find((p) => p.name === 'imp-screen');
  assert.equal(is.ok, true); assert.equal(is.ro, true); assert.equal(is.hash, '#/csv-imports'); assert.equal(is.probe, undefined);
  assert.equal(await caspitPage().evaluate(() => localStorage.getItem('impClicks')), '0', 'במסך הייבוא לא נלחץ כלום');
  assert.ok(is.controls.some((c) => c.id === 'job_type') && !is.controls.some((c) => c.id === 'positive-file-uploader'), 'הסוג לא נבחר – שדה הקובץ לא נחשף');
  assert.ok(is.scr && is.scr.heads.includes('טעינות קודמות') && is.scr.qhead === 'none', JSON.stringify(is.scr));
  assert.deepEqual(is.scr.files, []);
  assert.ok(is.scr.tables.some((t) => t.th.includes('סוג קובץ') && t.rows >= 2), JSON.stringify(is.scr.tables));
  assert.ok(is.scr.btns.includes('העלה קבצים והרץ טעינה'), JSON.stringify(is.scr.btns));
  assert.ok(!JSON.stringify(is).includes('ישן.csv') && !JSON.stringify(is).includes('בעל העסק'), 'בלי תוכן תאים מהטבלה');
  // עובדים (0.1.9): רשימת העובדים – קריאה בלבד, בכתובת ישירה; כותרות הטבלה בלי השורות, טקסט רק של כפתורי פעולה
  const emp = rep.pages[3];
  assert.equal(emp.ok, true, JSON.stringify(emp));
  assert.equal(emp.ro, true); assert.equal(emp.hash, '#/employees');
  assert.deepEqual(emp.heads, [['שם', 'כרטיס מגנטי', 'טלפון נייד', 'מנהל', 'סטטוס', 'פעולות']]);
  assert.ok(emp.controls.every((c) => (c.text === undefined || c.text === 'יצוא לאקסל') && c.options === undefined && c.aria === undefined), JSON.stringify(emp.controls));
  // שעות לעובד: "הצג רק עובדים פעילים" → "שעות לעובד" של העובד הפעיל הראשון → "יצוא לאקסל" של דף השעות. החודש – ברירת המחדל
  const eh = rep.pages[4];
  assert.equal(eh.ok, true, JSON.stringify(eh.probe));
  assert.deepEqual(eh.probe.map((x) => [x.op, x.found, x.done]), [['nav', true, true], ['waitFor', true, true], ['click', true, true], ['click', true, true], ['waitFor', true, true], ['click', true, true]]);
  assert.equal(eh.hash, '#/employee-time-tracks/{id}', 'מזהה העובד מוחלף כולו');
  assert.equal(eh.title, undefined, 'בדף priv – בלי כותרת הדף');
  assert.ok(eh.controls.every((c) => c.options === undefined && c.aria === undefined && c.placeholder === undefined), JSON.stringify(eh.controls));
  assert.ok(eh.controls.some((c) => c.text === 'יצוא לאקסל') && eh.controls.some((c) => c.id === 'ttAdd'), 'פקדי דף השעות נאספו (בלי טקסט חופשי)');
  const bo0 = caspitPage();
  assert.equal(await bo0.evaluate(() => localStorage.getItem('empVisit')), '12', 'נכנסנו לעובד הפעיל הראשון (התיבה סומנה)');
  const hf = rep.files.find((f) => f.flow === 'empHours');
  assert.ok(hf && !hf.none, 'קובץ השעות נתפס: ' + JSON.stringify(rep.files));
  assert.equal(hf.ext, 'csv'); assert.equal(hf.rows, 4); assert.equal(hf.kind, null);
  // 0.1.10: שורת הכותרות רק דרך רשימה לבנה (שורת הכותרת עם שם העובד – לא נבחרת), ומ-5 השורות הראשונות רק סוג התא
  assert.deepEqual(hf.hdr, ['תאריך', 'כניסה', 'יציאה', 'שעות רגילות', '125%', '150%'], JSON.stringify(hf));
  assert.equal(hf.hi, 1);
  assert.deepEqual(hf.kinds, [['text'], ['text', 'text', 'text', 'text', 'num', 'num'], ['date', 'time', 'time', 'time', 'num', 'num'], ['date', 'time', 'time', 'time', 'num', 'num']]);
  // פרטיות: אין שמות עובדים, טלפונים או שעות מהרשימה / מדף השעות / מהקובץ
  const txtNoTs = txt.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z?/g, ''); // חותמות זמן ISO של הדוח עצמו (בריצה ב-08:17 UTC נמצא "8:17")
  for (const nm of ['שפרינצק', 'רוזנצוויג', 'טננבאום', '7654321', '7654322', '07:41', '15:58', '8:17', '07:39']) assert.ok(!txtNoTs.includes(nm), 'שם / טלפון / שעה של עובד בדוח: ' + nm);
  assert.ok(rep.menu.some((l) => l.t === 'רשימת עובדים' && l.h === '#/employees'), JSON.stringify(rep.menu));
  // לא נלחצו: "עריכה", "עובד חדש", "הצג רק מנהלים", "יצוא לאקסל" של הרשימה, "הוספת כניסה ויציאה", ולא "עובדים" בתפריט
  assert.equal(await bo0.evaluate(() => localStorage.getItem('attHits')), null, 'לא נלחץ שום כפתור אסור');
  // לקוחות הקפה (0.1.11): כל 8 המסכים, קריאה בלבד; "יצוא לאקסל" רק בזרימה hkExport; כותרות – רק מהרשימה הלבנה
  const HKH = { 'hk-customers': '#/hakafa-customers', 'hk-reports': '#/hakafa-reports', 'hk-cust-reports': '#/hakafa-customer-reports', 'hk-sales-lines': '#/customer-sales-report', 'hk-sales-total': '#/total-sales-per-customer', 'hk-monthly': '#/hakafa_monthly_charge_customers', 'hk-merakez': '#/merakez_invoices', 'hk-shipments': '#/customer-shipments', 'hk-sales-all': '#/total-sales-all-customers' };
  const DOCP = ['hk-sales-lines', 'hk-sales-total', 'hk-merakez', 'hk-shipments', 'hk-sales-all'];
  for (const n of HKP) {
    const p = rep.pages.find((x) => x.name === n);
    assert.equal(p.hash, HKH[n], n + ' ' + p.hash);
    assert.equal(p.title, undefined, n + ': בלי כותרת הדף');
    assert.ok(p.controls.length > 5 && p.controls.every((c) => c.options === undefined && c.aria === undefined && c.placeholder === undefined && (c.text === undefined || /^(הצג|יצוא לאקסל|לאקסל|הפק דוח)$/.test(c.text))), n + ' ' + JSON.stringify(p.controls.filter((c) => c.text || c.options)));
    assert.ok((DOCP.includes(n) || p.controls.some((c) => c.id === 'hkFrom' && c.type === 'date')) && p.controls.some((c) => c.id === 'hkStore' && c.optN === 3), n + ': פקדי הסינון (תאריך, סניף) נאספו');
    assert.ok(Array.isArray(p.heads) && p.heads.length === 1, n + ' ' + JSON.stringify(p.heads));
  }
  const hp = (n) => rep.pages.find((x) => x.name === n);
  assert.deepEqual(hp('hk-customers').heads, [['מספר לקוח', 'שם לקוח', 'ח.פ/ע.מ', 'טלפון', 'כתובת', 'יתרה', 'פעולות']]);
  assert.deepEqual(hp('hk-cust-reports').heads, [['מספר לקוח', 'שם לקוח', 'יתרה', '?']], 'כותרת עם שם לקוח → ?');
  assert.deepEqual(hp('hk-sales-total').heads, [['שם לקוח', 'ח.פ/ע.מ', 'סה"כ', '?']]);
  assert.equal(hp('hk-monthly').ro, true); assert.equal(hp('hk-monthly').flow, undefined, 'הפקת חשבוניות מרכזות – בלי זרימה');
  assert.deepEqual(hp('hk-customers').probe.map((x) => [x.op, x.found, x.done]), [['click', true, true]]);
  assert.deepEqual(hp('hk-sales-total').probe.map((x) => [x.op, x.found, x.done]), [['setDate', true, true], ['setDate', true, true], ['click', true, true], ['click', false, false]], 'אין יצוא – לא לוחצים');
  const tr = hp('hk-shipments').probe[3];
  assert.equal(tr.err, 'denied', '"שמירה ויצוא לאקסל" – נחסם: ' + JSON.stringify(tr)); assert.equal(tr.done, false);
  const hf2 = rep.files.filter((f) => /^hk-/.test(f.page)); // 0.1.12: גם מבצעים / אמצעי תשלום משתמשים ב-hkExport; 0.1.13: מסמכי ההקפה – hkDocs
  assert.deepEqual(hf2.map((f) => [f.page, !f.none]), [['hk-customers', true], ['hk-reports', true], ['hk-cust-reports', true], ['hk-sales-lines', true], ['hk-sales-total', false], ['hk-merakez', true], ['hk-shipments', false], ['hk-sales-all', false]], JSON.stringify(hf2));
  // 0.1.13 מסמכי הקפה (hkDocs): חלון השגיאה נסגר ב"אישור" (הטקסט מתועד), טווח החודש הקודם, "הצג" בלי לבחור לקוח, כותרות ומספר שורות
  { const yd = D.addDays(today, -1), [yy, mm] = yd.split('-').map(Number), pf0 = (mm === 1 ? yy - 1 : yy) + '-' + String(mm === 1 ? 12 : mm - 1).padStart(2, '0') + '-01', pt0 = D.addDays(yd.slice(0, 8) + '01', -1);
    assert.equal(await bo0.evaluate(() => localStorage.getItem('dlgOk')), 'merakez_invoices;total-sales-all-customers;');
    assert.equal(await bo0.evaluate(() => localStorage.getItem('hkShow')), ['customer-sales-report', 'total-sales-per-customer', 'total-sales-all-customers'].map((k) => [k, pf0, pt0, 'כל הלקוחות'].join('|') + ';').join(''));
    for (const n of DOCP) { const d0 = hp(n).docs; assert.ok(d0 && d0.month === pt0.slice(5, 7) + '/' + pt0.slice(0, 4) && d0.d1 === 1 && d0.d2 === +pt0.slice(8), n + ' ' + JSON.stringify(d0)); }
    const mz = hp('hk-merakez').docs;
    // תיקון בודק: בדף priv – רק סיווג החלון / ההודעה, בלי הטקסט
    assert.deepEqual(mz.dlg, [{ k: 'err', closed: true }]);
    assert.ok(!txt.includes('חלה שגיאה') && !txt.includes('צור קשר עם התמיכה'), 'טקסט חלון השגיאה בדוח');
    assert.ok(DOCP.every((n) => hp(n).docs.msgs.every((m) => m === 'err' || m === 'nodata')));
    assert.equal(rep.brStart, 'ok', 'בתחילת ההיכרות – וידוא יהודה הנשיא');
    // צילום מסך 21.11: בלי "הצג"; "יצוא לאקסל" נחשף רק אחרי סגירת החלון – ונלחץ
    assert.equal(mz.show.found, false);
    assert.deepEqual(mz.tables[0].th, ['מספר פתקית', 'תאריך הפקה', 'חשבונית', 'פעולות']); assert.equal(mz.tables[0].rows, 2);
    assert.equal(hp('hk-merakez').probe[3].done, true, JSON.stringify(hp('hk-merakez').probe));
    assert.deepEqual(mz.tables[0].hrefs, ['#/invoice/{id}']); assert.deepEqual(mz.tables[0].bw, ['עריכה']);
    assert.equal(hp('hk-shipments').docs.show.found, false, 'בלי "הצג" מפורש ("הפק דוח" אסור) – לא לוחצים');
    assert.equal(hp('hk-sales-lines').docs.dlg.length, 0); }
  for (const f of hf2.filter((x) => !x.none)) {
    assert.equal(f.ext, 'csv'); assert.equal(f.rows, 4); assert.equal(f.hi, 1);
    assert.deepEqual(f.hdr, ['מספר לקוח', 'שם לקוח', 'ח.פ/ע.מ', 'טלפון', 'כתובת', 'יתרה', '?'], JSON.stringify(f));
    assert.deepEqual(f.kinds[2], ['num', 'text', 'num', 'text', 'text', 'num', 'date']);
  }
  assert.equal(await bo0.evaluate(() => localStorage.getItem('hkX')), 'hakafa-customers;hakafa-reports;hakafa-customer-reports;customer-sales-report;merakez_invoices;hakafa-customers;hakafa-reports;', 'יצוא לאקסל – רק במסכים שמותר (ושוב hk-customers / hk-reports בנחל לכיש)');
  // פרטיות: אין שמות לקוחות, טלפונים, ע.מ, כתובות או סכומים מהמסכים / מהקבצים
  for (const nm of ['שלומציון', 'ברקוביץ', 'פנינת', 'מרכולית', '514789632', '036547891', '9876543', '6712345', 'הדקל', 'אשקלון', 'שדרות', '1234.5', '88.2', 'סיווג פנימי', 'כהן', 'משה', 'כרטסת', 'c-4521', 'pick-c1001', 'cust_1001', 'cust_']) assert.ok(!txt.includes(nm), 'פרט לקוח בדוח: ' + nm);
  // תיקוני בודק 0.1.11: מהרכיב שנלחץ / נחסם – רק tag ו-css; פקד בתוך טבלה – בלי id/name; יומן הרשת – מקטע עם ספרה → '?'
  for (const n of HKP) for (const x of hp(n).probe || []) assert.ok(!x.el || (x.el.text === undefined && Object.keys(x.el).every((k) => k === 'tag' || k === 'css')), n + ' ' + JSON.stringify(x.el));
  assert.equal(hp('hk-cust-reports').probe[0].done, true, 'יצוא עם שם על הכפתור – נלחץ (יצוא מותר), אבל השם לא נשלח');
  assert.ok(hp('hk-customers').controls.some((c) => c.inData && c.type === 'checkbox' && c.id === undefined && c.name === undefined), JSON.stringify(hp('hk-customers').controls.filter((c) => c.inData)));
  assert.ok(rep.net.some((e) => e.pv && e.p === '/bo/api/customers/?/docs'), JSON.stringify(rep.net.filter((e) => e.pv).map((e) => e.p)));
  assert.ok(rep.net.some((e) => !e.pv && /^\/bo\//.test(e.p)), 'בקשות לפני הדף הפרטי הראשון – כמו קודם');
  assert.ok(rep.menu.some((l) => l.t === 'לקוחות הקפה' && l.h === '#/hakafa-customers'), JSON.stringify(rep.menu));
  const imp = rep.pages[1];
  assert.ok(!imp.controls.some((c) => c.type === 'password'));
  assert.ok(imp.probe.every((p) => !p.done || ['nav', 'waitFor', 'text', 'select', 'histMark'].includes(p.op)), 'no change made on csv-imports: ' + JSON.stringify(imp.probe));
  // היכרות v2: אפשרויות רשימת סוג הקובץ, ואחרי בחירה (רק לחשיפה) – שדה הקובץ וכפתור הטעינה; אף קובץ לא הועלה
  assert.deepEqual(imp.peek[0].items, ['טעינת פריטים חדשים', 'טעינת מועדון לקוחות', 'טעינת לקוחות הקפה', 'עדכון מחיר לצרכן ו/או מחיר עלות לפריטים', 'עדכון מחיר בחנות', 'עדכון פריטים', 'טעינת פריטים חדשים מנטפוס']);
  assert.ok(imp.controls.some((c) => c.id === 'positive-file-uploader' && c.type === 'file') && imp.controls.some((c) => c.text === 'הורד קובץ דוגמה'), 'שדה הקובץ נחשף אחרי בחירת הסוג');
  assert.ok(!imp.controls.some((c) => c.text === 'טען קובץ'), 'בלי קובץ – אין כפתור טעינה (לא נבחר קובץ)');
  assert.ok(!imp.probe.some((p) => (p.op === 'setFile' || p.op === 'click') && p.done), 'בלי קובץ ובלי לחיצה על טעינה');
  const sp = rep.pages[2];
  assert.equal(sp.peek[0].found, true); assert.ok(sp.peek[0].struct && /vdp-datepicker__calendar/.test(sp.peek[0].struct.cls), JSON.stringify(sp.peek[0]));
  assert.ok(sp.probe.filter((p) => p.op === 'setDate').every((p) => p.done), 'בחירת תאריך בלוח השנה: ' + JSON.stringify(sp.probe));
  const fs1 = rep.net.find((n) => n.p === '/bo/merkaz/upload_csv_index');
  assert.deepEqual(Object.keys(fs1.keys.meta.files_structure[0]).sort(), ['columns', 'job_type', 'not_required_columns', 'skip_unnecessary_columns']);
  const catFile = rep.files.find((f) => f.flow === 'catalog');
  assert.equal(catFile.kind, 'cat');
  assert.ok(catFile.hdr.includes('מחיר לצרכן'));
  assert.equal(rep.files.find((f) => f.flow === 'sales').kind, 'sales');
  const net = rep.net.find((n) => /full_report/.test(n.p));
  assert.ok(net && net.q.includes('token={s}') && net.rh.includes('authorization'), JSON.stringify(rep.net));
  const me = rep.net.find((n) => n.p === '/api/me');
  assert.equal(me.keys.email, 'string');
  assert.equal(imports.filter((i) => i.type === 'cust').length, 0);
  await pop.reload();
  await pop.waitForSelector('#dl:not(.hide)');
  const [dl] = await Promise.all([pop.waitForEvent('download'), pop.click('#dl')]);
  const file = path.join(tmp, 'disc.json');
  await dl.saveAs(file);
  const got = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(got.kind, 'disc');
  await pop.click('#send');
  await pop.waitForFunction(() => document.getElementById('msg').textContent.includes('נשלח'));
  const sent = srv.ops('report').at(-1);
  assert.equal(sent.kind, 'disc');
  for (const x of SECRETS) assert.ok(!JSON.stringify(sent).includes(x), 'leaked to server ' + x);
  await pop.close();
});

// 0.1.28 טופסי המבצע – וריאנטים של כספית המדומה (prmMode), דרך __cxTest.promo (רק טופסי המבצע, בלי כל ההיכרות)
const PRM_KEYS = ['prmMode', 'prmAddRow', 'prmExtra', 'prmState', 'prmAdd', 'prmEdit', 'prmMsOpen', 'attHits'];
const prmLs = async (o) => {
  const pg = caspitPage();
  await pg.evaluate(([K, x]) => { for (const k of K) localStorage.removeItem(k); for (const [k, v] of Object.entries(x)) localStorage.setItem(k, v); }, [PRM_KEYS, o || {}]);
};
const prmGet = () => caspitPage().evaluate((K) => Object.fromEntries(K.map((k) => [k, localStorage.getItem(k)])), PRM_KEYS);
const VALS = ['קוקה', '13.9', '01/11/2026', '2026-11-30', '1.5 ליטר', 'כהנוביץ', 'זהב'];

test('0.1.28 טופס מבצע בחלון (modal): "מבצע חדש" וסמל "עריכה" (title); קריאה בלבד; יציאה בטעינה מחדש, בלי לחיצה; השורות לא השתנו', async () => {
  await prmLs({ prmMode: 'modal' });
  try {
    const r = await sw.evaluate(() => self.__cxTest.promo('#/promotions'));
    assert.equal(r.alarm, false, JSON.stringify(r));
    assert.deepEqual([r.form.st, r.form.kind, r.form.hash, r.form.leave, r.form.before, r.form.after, r.form.click.t], ['ok', 'modal', '#/promotions', 'reload', 2, 2, 'מבצע חדש'], JSON.stringify(r.form));
    assert.deepEqual([r.edit.st, r.edit.kind, r.edit.leave, r.edit.before, r.edit.after, r.edit.click.by], ['ok', 'modal', 'reload', 2, 2, 'title'], JSON.stringify(r.edit));
    assert.deepEqual(r.form.heads.slice(0, 2), ['מבצע חדש', 'הוספת מבצע']); assert.equal(r.edit.heads[0], 'עריכת מבצע'); assert.equal(r.edit.heads[1], 'עריכת מבצע ?');
    assert.ok(r.form.fields.some((f) => f.lbl === 'סוג הטבה' && f.opened && f.closed && f.opts.length === 3), JSON.stringify(r.form.fields));
    assert.ok(r.edit.fields.find((f) => f.lbl === 'מחיר מבצע').filled);
    const t = JSON.stringify(r);
    for (const v of VALS) assert.ok(!t.includes(v), 'ערך בטופס: ' + v);
    const g = await prmGet();
    assert.deepEqual([g.prmAdd, g.prmEdit, g.prmMsOpen, g.prmExtra, g.prmState, g.attHits], ['1', '1', '2', null, null, null], JSON.stringify(g));
    assert.equal(await caspitPage().evaluate(() => document.querySelectorAll('[role=dialog]').length), 0, 'החלון נסגר (טעינה מחדש)');
  } finally { await prmLs(); }
});

test('0.1.28 אזעקה: "הוסף מבצע" שמוסיף שורה מיד → alarm, ועוצרים (בלי "עריכה")', async () => {
  await prmLs({ prmAddRow: '1' });
  try {
    const r = await sw.evaluate(() => self.__cxTest.promo('#/promotions'));
    assert.equal(r.alarm, true, JSON.stringify(r)); assert.equal(r.form.alarm, true);
    assert.deepEqual([r.form.before, r.form.after], [2, 3]);
    assert.deepEqual(r.edit, { st: 'stopped' });
    const g = await prmGet();
    assert.deepEqual([g.prmAdd, g.prmEdit, g.prmState, g.attHits], ['1', null, null, null], JSON.stringify(g));
  } finally { await prmLs(); }
});

test('0.1.28 not-found: בלי "הוסף מבצע" / בלי רשימה → not-found ועוצרים בלי ללחוץ; בלי "עריכה" → רק טופס ההוספה', async () => {
  try {
    await prmLs({ prmMode: 'noadd' });
    let r = await sw.evaluate(() => self.__cxTest.promo('#/promotions'));
    assert.deepEqual([r.form.st, r.form.what, r.form.before, r.edit.st, r.alarm], ['not-found', 'add', 2, 'stopped', false], JSON.stringify(r));
    assert.deepEqual([(await prmGet()).prmAdd, (await prmGet()).prmEdit], [null, null]);
    await prmLs({ prmMode: 'nolist' });
    r = await sw.evaluate(() => self.__cxTest.promo('#/promotions'));
    assert.deepEqual([r.form.st, r.form.what, r.form.before, r.edit.st], ['not-found', 'list', -1, 'stopped'], JSON.stringify(r));
    assert.deepEqual([(await prmGet()).prmAdd, (await prmGet()).prmEdit], [null, null], 'בלי רשימה – לא לוחצים גם על "הוסף מבצע"');
    await prmLs({ prmMode: 'noedit' });
    r = await sw.evaluate(() => self.__cxTest.promo('#/promotions'));
    assert.deepEqual([r.form.st, r.form.alarm, r.edit.st, r.edit.what, r.alarm], ['ok', false, 'not-found', 'edit', false], JSON.stringify(r));
    const g = await prmGet();
    assert.deepEqual([g.prmAdd, g.prmEdit, g.attHits], ['1', null, null], JSON.stringify(g));
  } finally { await prmLs(); }
});

// ---------- 0.1.29: המבנה של כספית האמיתית (ag-grid, #/advanced-promotions/new), "כמה שיותר פרטים" ----------
const AG_KEYS = ['agEd', 'agTabRow', 'agPost', 'agExtra', 'agAddN', 'agEditN', 'agTabN', 'agMsOpen', 'attHits', 'agTy', 'agTyPost', 'agTySel', 'agTyOpen', 'agTyLog', 'agNoTb', 'agLeavePost'];
const agLs = (o) => caspitPage().evaluate(([K, x]) => { for (const k of K) localStorage.removeItem(k); for (const [k, v] of Object.entries(x)) localStorage.setItem(k, v); }, [AG_KEYS, o || {}]);
const agGet = () => caspitPage().evaluate((K) => Object.fromEntries(K.map((k) => [k, localStorage.getItem(k)])), AG_KEYS);
// ערכים של המבצע הקיים (טופס העריכה) – אסור שיגיעו לדוח
const AG_VALS = ['1+1 סודי', '37.5', '13.9', '01/11/2026', '30/11/2026', 'מבצע סודי לחברים', 'כהנוביץ', 'בלומנפלד', '0521234567', 'חברי זהב'];

test('0.1.29 ag-grid (#/advanced-promotions): טקסטים גולמיים, לשוניות / מתגים (לא שמירה / ביטול / X), כפתור העריכה בתא, עריכה בלי ערכים, מועדון לקוחות – רק המספר', async () => {
  await agLs();
  try {
    const r = await sw.evaluate(() => self.__cxTest.promo('#/advanced-promotions'));
    assert.equal(r.alarm, false, JSON.stringify(r));
    const F = r.form, E = r.edit;
    // רשימה: כותרות גולמיות, הסיכום של ag-grid → המספר הכולל בספירה (בלי countPartial), מסננים
    assert.deepEqual(r.list.cols, ['מזהה', 'סוג', 'תאריך התחלה', 'שם', 'מבצע פעיל', 'תיאור', 'תאריך סיום', 'פעולות']);
    assert.deepEqual([r.list.ag, r.list.sum.first, r.list.sum.last, r.list.sum.total, r.list.sum.pages], [true, 1, 3, 5, 2]);
    assert.deepEqual(r.list.filters.map((f) => [f.k, f.t]), [['lbl', 'חיפוש לפי שם מבצע'], ['ph', 'הקלד שם'], ['cb', 'הצג מבצעים לא פעילים'], ['cb', 'הצג מבצעים שפג תוקפם']]);
    assert.deepEqual([F.st, F.kind, F.hash, F.leave, F.before, F.after, F.totalBefore, F.totalAfter, F.countPartial], ['ok', 'route', '#/advanced-promotions/new', 'nav', 3, 3, 5, 5, undefined], JSON.stringify(F));
    // הוספה: טקסטים גולמיים – כותרות, תוויות, placeholder, עזרה, title, כפתורים (גם בלי מילים), תיבות סימון עם הטקסט של ההורה והכותרת הקרובה
    assert.deepEqual(F.heads, ['מבצע חדש', 'סוג מבצע', 'ימים בשבוע', 'מוצרים', 'קטגוריות']);
    assert.deepEqual(F.btns, ['כמות במחיר', 'אחוז הנחה', 'קנה X קבל Y', 'תצוגה מקדימה', 'עזרה', 'X', 'ביטול', 'שמור מבצע']);
    assert.deepEqual(F.icons.map((b) => [b.t || '', b.title || '', b.aria || '', b.icon || '']), [['', 'עזרה', '', 'fa fa-question-circle'], ['X', '', 'Close', '']]);
    assert.deepEqual(F.tips, ['ריק = כל הסניפים']);
    const by = (R) => Object.fromEntries(R.filter((f) => f.lbl).map((f) => [f.lbl, f])), A = by(F.fields);
    assert.deepEqual(Object.keys(A), ['שם', 'סניפים', 'כמות', 'מחיר', 'בתוקף מתאריך', 'בתוקף עד תאריך', 'מועדון לקוחות', 'טקסט לקבלה', 'מוצרים', 'כפל מבצעים', 'הדפס שלט']);
    assert.deepEqual([A['שם'].name, A['שם'].grp, A['שם'].ord], ['name', 'מבצע חדש', 1]);
    assert.deepEqual([A['כמות'].min, A['כמות'].step, A['כמות'].def, A['כמות'].near, A['מחיר'].ph, A['מחיר'].step], ['1', '1', '1', 'סוג מבצע', '0.00', '0.01']);
    assert.deepEqual([A['סניפים'].title, A['סניפים'].ph, A['סניפים'].opts], ['ריק = כל הסניפים', 'בחר סניפים', ['יהודה הנשיא', 'נחל לכיש']]);
    assert.equal(A['טקסט לקבלה'].help, 'יודפס בתחתית הקבלה');
    assert.deepEqual([A['בתוקף מתאריך'].dp, A['בתוקף מתאריך'].fmt, A['בתוקף מתאריך'].def], ['vdp', 'dd/mm/yyyy', undefined]);
    assert.deepEqual(F.fields.filter((f) => f.kind === 'checkbox' && !f.lbl).map((f) => [f.ptxt, f.near]), ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי'].map((d) => [d, 'ימים בשבוע']));
    // מוצרים – שמות מותרים; מועדון לקוחות – רק המספר
    assert.deepEqual(A['מוצרים'].opts, ['קוקה קולה 1.5 ליטר', 'במבה 80 גרם', 'ביסלי גריל']);
    assert.deepEqual([A['מועדון לקוחות'].n, A['מועדון לקוחות'].opts, A['מועדון לקוחות'].optsHidden], [3, undefined, 'person']);
    // לשוניות / מתגים: כל אחד נלחץ פעם אחת, ואילו שדות הופיעו; "ביטול" / "שמור מבצע" (גם בתוך .btn-group) – לא
    // תיקון בודק 0.1.29 (סבב 1): מתג רק בקבוצה מסומנת (data-toggle=buttons); כפתור בקבוצה רגילה – מועמד (cand), לא נלחץ
    assert.deepEqual(F.tabs.map((t) => [t.t, t.kind, t.st, t.bad || '']), [['כמות במחיר', 'toggle', 'ok', ''], ['אחוז הנחה', 'toggle', 'ok', ''], ['קנה X קבל Y', 'toggle', 'ok', ''], ['תצוגה מקדימה', 'toggle', 'skip', 'cand'], ['מוצרים', 'tab', 'ok', ''], ['קטגוריות', 'tab', 'ok', ''], ['ביטול', 'toggle', 'skip', 'denied'], ['שמור מבצע', 'toggle', 'skip', 'denied']]);
    assert.deepEqual(F.tabs.filter((t) => t.st === 'ok').map((t) => t.added), [[], ['אחוז הנחה'], ['קנה', 'קבל'], ['קנה', 'קבל'], ['קנה', 'קבל', 'קטגוריה']]);
    assert.ok(F.tabs[1].fields.some((f) => f.lbl === 'אחוז הנחה' && f.min === '0' && f.max === '100'), JSON.stringify(F.tabs[1]));
    assert.equal(F.tabs[0].on, true); assert.ok(!JSON.stringify(F.tabs).includes('sig'));
    assert.deepEqual(F.net.filter((n) => n.p.startsWith('/bo/api/')).map((n) => [n.p, (n.q || []).join()]), [['/bo/api/advanced-promotions/new', 'store'], ['/bo/api/promotion-types', '']], 'בקשות GET של הטופס – נתיב בלבד');
    // עריכה: המועמדים נרשמו, נלחץ הכפתור (לא ה-span) לפי הטקסט "עריכה"; מחיקה / שכפול – מסומנים bad
    assert.deepEqual(E.cands.map((c) => [c.tag, c.t || '', c.title || '', c.icon || '', c.col, c.sig || '', !!c.bad]), [['button', 'עריכה', '', 'fa fa-pencil', 'פעולות', 'text', false], ['button', '', 'מחיקה', 'fa fa-trash', 'פעולות', '', true], ['button', '', 'שכפול מבצע', 'fa fa-copy', 'פעולות', '', true]]);
    assert.deepEqual([E.st, E.click.tag, E.click.by, E.kind, E.hash, E.leave, E.before, E.after, E.totalBefore, E.totalAfter], ['ok', 'button', 'text', 'route', '#/advanced-promotions/{id}', 'nav', 3, 3, 5, 5], JSON.stringify(E));
    assert.match(E.click.css, /span\.ag-cell-value>div>button\.btn-primary\.btn$/);
    // עריכה – אותו מבנה, בלי ערכים: בלי def, בלי מצב תיבות סימון, בלי הלשונית הפעילה, בלי added; כותרות – רק המילים המבניות
    assert.deepEqual(E.heads, ['עריכת מבצע ?', 'סוג מבצע', 'ימים ?', 'מוצרים', 'קטגוריות']);
    assert.ok(E.fields.every((f) => f.grp === 'עריכת מבצע ?'), 'כותרת הקבוצה בעריכה – בלי שם המבצע');
    assert.ok(E.fields.concat(...E.tabs.map((t) => t.fields || [])).every((f) => f.def === undefined && (f.kind !== 'checkbox' || f.filled === undefined)), 'בלי ערכים ובלי מצב תיבות סימון');
    assert.ok(E.tabs.every((t) => t.on === undefined && t.added === undefined), JSON.stringify(E.tabs));
    assert.deepEqual(E.tabs.map((t) => [t.t, t.st]), F.tabs.map((t) => [t.t, t.st]));
    assert.deepEqual(by(E.fields)['מועדון לקוחות'].opts, undefined);
    const txt = JSON.stringify(r);
    for (const v of AG_VALS) assert.ok(!txt.includes(v), 'ערך בדוח: ' + v);
    // לחיצות: "הוסף מבצע" ו"עריכה" פעם אחת; 5 לשוניות בכל טופס; אף שמירה / ביטול / X / מחיקה / שכפול / מסנן, בלי הקלדה ובלי בחירה (attHits ריק)
    const g = await agGet();
    assert.deepEqual([g.agAddN, g.agEditN, g.agTabN, g.agExtra, g.attHits], ['1', '1', '10', null, null], JSON.stringify(g));
    assert.ok(+g.agMsOpen >= 6, 'רשימות נפתחו לקריאה: ' + g.agMsOpen);
  } finally { await agLs(); }
});

test('0.1.29 ag-grid: כפתורי השורה בלי סימן עריכה → לא לוחצים (רק המועמדים); כפתור יחיד btn-primary בלי סימן → גם לא נלחץ; מתג שמוסיף שורה → אזעקה ועצירה', async () => {
  try {
    await agLs({ agEd: 'amb' });
    let r = await sw.evaluate(() => self.__cxTest.promo('#/advanced-promotions'));
    assert.deepEqual([r.form.st, r.edit.st, r.edit.what, r.edit.cands.length, r.alarm], ['ok', 'not-found', 'edit', 2, false], JSON.stringify(r.edit));
    assert.deepEqual(r.edit.cands.map((c) => c.icon), ['fa fa-cog', 'fa fa-eye']);
    let g = await agGet();
    assert.deepEqual([g.agAddN, g.agEditN, g.attHits], ['1', null, null], JSON.stringify(g));
    await agLs({ agEd: 'only' });
    r = await sw.evaluate(() => self.__cxTest.promo('#/advanced-promotions'));
    // תיקון בודק 0.1.29 (סבב 1, ליקוי 6): כפתור btn-primary יחיד בלי סימן עריכה – לא נלחץ (רק המועמד נרשם)
    assert.deepEqual([r.edit.st, r.edit.what, r.edit.click, r.edit.cands.length, r.alarm], ['not-found', 'edit', undefined, 1, false], JSON.stringify(r.edit));
    g = await agGet();
    assert.deepEqual([g.agAddN, g.agEditN, g.attHits], ['1', null, null], JSON.stringify(g));
    // לחיצה על מתג סוג המבצע מוסיפה שורה (המספר הכולל של ag-grid משתנה, העמוד עדיין 3 שורות) → אזעקה, בלי "עריכה"
    await agLs({ agTabRow: '1' });
    r = await sw.evaluate(() => self.__cxTest.promo('#/advanced-promotions'));
    assert.deepEqual([r.form.alarm, r.alarm, r.form.before, r.form.after, r.form.totalBefore, r.form.totalAfter, r.form.leave], [true, true, 3, 3, 5, 8, 'nav'], JSON.stringify(r.form));
    assert.deepEqual(r.edit, { st: 'stopped' });
    g = await agGet();
    assert.deepEqual([g.agAddN, g.agEditN, g.attHits], ['1', null, null], JSON.stringify(g));
  } finally { await agLs(); }
});

test('תיקון בודק 0.1.29 (סבב 1, הערה 2): בקשה שאינה GET לאותו מקור בזמן שהטופס פתוח → אזעקה, עצירת הלשוניות, יציאה בלי לחיצה, בלי "עריכה"', async () => {
  try {
    await agLs({ agPost: '1' });
    const r = await sw.evaluate(() => self.__cxTest.promo('#/advanced-promotions'));
    const F = r.form;
    assert.deepEqual([F.st, F.err && F.err.code, F.netAlarm, F.alarm, r.alarm, F.leave, F.before, F.after], ['err', 'net-write', true, true, true, 'nav', 3, 3], JSON.stringify(F));
    assert.deepEqual(F.netWrite, [{ m: 'POST', p: '/bo/api/advanced-promotions/autosave', st: 404 }]);
    assert.deepEqual(F.tabs.map((t) => [t.t, t.st]), [['כמות במחיר', 'net-write']], 'נעצרו אחרי הלשונית הראשונה');
    assert.deepEqual(r.edit, { st: 'stopped' });
    const g = await agGet();
    assert.deepEqual([g.agAddN, g.agEditN, g.agTabN, g.attHits], ['1', null, '1', null], JSON.stringify(g));
  } finally { await agLs(); }
});

// ---------- 0.1.30: סוגי המבצע (#promotionTypeId) ומבנה המבצע הקיים ----------
const AG_TYPES = ['קנה X פריטים בהנחה/מחיר קבועים (למשל 3 ב-10)', 'קנה/קבל (קנה פריט וקבל פריט אחר בהנחה)', 'קנה X פריטים קבל הנחה על הזול מביניהם', 'הנחת חשבון (על כל החשבון)', 'קנה פריטים לפי משקל (ק"ג)', 'מבצע משולב (כמה קבוצות פריטים)', 'מבצע מדורג (מדרגות כמות)', 'מבצע דרבון (הטבה לקנייה הבאה)'];
// ערכי המבצע הקיים (טופס העריכה ותשובות /bo/promotions/301) – אסור שיגיעו לדוח
const TY_VALS = ['7290000000017', '7290000000024', '7290000000099', '4.55', '13.9', '12.4', 'בלומנפלד', '0521234567', 'סודי', 'ספרייט', '2026-11-01'];

test('0.1.30 סוגי המבצע: בחירה אחת לכל סוג רק ב-#promotionTypeId בטופס ההוספה, שדות שהופיעו / השתנו, בורר פריטים; בעריכה – כותרות הטבלה ומבנה המבצע בלי ערכים', async () => {
  await agLs({ agTy: '1' });
  try {
    const r = await sw.evaluate(() => self.__cxTest.promo('#/advanced-promotions'));
    assert.equal(r.alarm, false, JSON.stringify(r).slice(0, 3000));
    const F = r.form, E = r.edit;
    assert.deepEqual([F.st, F.hash, F.leave, F.before, F.after], ['ok', '#/advanced-promotions/new', 'nav', 3, 3], JSON.stringify(F).slice(0, 2000));
    assert.deepEqual([F.typeSel.found, F.typeSel.kind, F.typeSel.n, F.typeSel.opts], [true, 'multiselect', 8, AG_TYPES]);
    assert.equal(F.typeOptsRaw, undefined); assert.equal(F.fRaw, undefined);
    assert.deepEqual(F.types.map((t) => [t.i, t.label, t.st, t.leave, t.cnt, !!t.alarm]), AG_TYPES.map((l, i) => [i + 1, l.slice(0, 40), 'ok', 'nav', 3, false]), JSON.stringify(F.types).slice(0, 3000));
    const T = F.types;
    assert.deepEqual(T[0].added, ['קנה', 'פריטים ב-', 'סוג הנחה', 'המבצע יכול לרדת מספר פעמים באותו חשבון (כפולות)', 'המבצע עובד על כל פריט בנפרד', 'מבצע לפי קבוצות פריטים']);
    const t1 = Object.fromEntries(T[0].fields.map((f) => [f.lbl, f]));
    assert.deepEqual([t1['קנה'].kind, t1['קנה'].min, t1['פריטים ב-'].kind, t1['סוג הנחה'].kind, t1['סוג הנחה'].opts, t1['מבצע לפי קבוצות פריטים'].id], ['number', '0.01', 'number', 'multiselect', ['ש"ח הנחה', 'אחוז הנחה', 'ש"ח'], 'is_item_groups_promotion']);
    assert.ok(t1['סוג מבצע'] && t1['סוג מבצע'].filled === true, 'רשימת הסוג עצמה השתנתה (נבחר ערך)');
    assert.deepEqual(T[0].removed, []);
    assert.deepEqual(T[1].added, ['קבל', 'פריטים לקבלה']);
    assert.deepEqual(T[1].pickers.filter((p) => p.kind === 'table').map((p) => [p.heads, p.btns, p.lbl]), [[['ברקוד', 'שם פריט', 'כמות', 'פעולות'], ['הוסף פריט'], 'פריטים לקבלה']]);
    assert.ok(T[1].pickers.some((p) => p.kind === 'items' && p.ms && p.ph === 'חיפוש פריט לפי שם או ברקוד'), JSON.stringify(T[1].pickers));
    assert.deepEqual(T[5].added, ['מספר קבוצות']); assert.equal(T[5].fields.find((f) => f.lbl === 'מספר קבוצות').n, 3);
    assert.deepEqual(T[7].added, ['טקסט דרבון', 'סף לקנייה הבאה']);
    // עריכה: אף בחירה; כותרות הטבלה שבטופס וכפתורים מחוץ לשורות; מבנה המבצע – מפתחות וסוגים בלבד
    assert.deepEqual([E.st, E.leave, E.types, E.dataN], ['ok', 'nav', undefined, 2], JSON.stringify(E).slice(0, 2000));
    assert.deepEqual(E.data, [{ kind: 'table', heads: ['?', '?', '?', '?', ''], btns: ['הוסף ברקוד'] }], 'תיקון בודק 0.1.30: כותרות בעריכה – דרך promoHead (רק מילים מבניות)');
    const P = E.schema.promo.s.k;
    assert.deepEqual([E.schema.promo.st, P.id, P.name, P.price, P.is_active, P.discount_type, P.store_ids, P['{n}#'], P['{n}']], [200, 'num', 'str', 'num', 'bool', 'null', { t: 'arr', n: 2, of: 'num' }, 1, 'str']);
    assert.deepEqual(P.items, { t: 'arr', n: 2, of: { t: 'obj', k: { barcode: 'str', item_name: 'str', price: 'num', qty: 'num' } } });
    assert.deepEqual(P.prices_by_barcode, { t: 'obj', k: { '{n}#': 1, '{n}': { t: 'obj', k: { price: 'num' } } } }, 'מפתח שהוא ברקוד → {n}');
    assert.deepEqual(P.customer_group, { t: 'obj', k: { name: 'str', phone: 'str' } });
    assert.deepEqual(E.schema.barcodes, { st: 200, s: { t: 'arr', n: 2, of: { t: 'obj', k: { barcode: 'str', item_name: 'str', is_main: 'bool' } } }, keys: 3 }, 'גם דרך XHR');
    const ej = JSON.stringify([E.schema, E.data]);
    for (const v of TY_VALS.concat(['קוקה', 'משה'])) assert.ok(!ej.includes(v), 'ערך במבנה / בטבלה: ' + v);
    const txt = JSON.stringify(r);
    for (const v of TY_VALS) assert.ok(!txt.includes(v), 'ערך בדוח: ' + v);
    // לחיצות: 8 בחירות, רק בטופס ההוספה, לפי הסדר; בלי בחירה אחרת / הקלדה / שמירה (attHits ריק)
    const g = await agGet();
    assert.deepEqual([g.agAddN, g.agEditN, g.agTySel, g.agTyLog, g.agExtra, g.attHits], ['1', '1', '8', '1;2;3;4;5;6;7;8;', null, null], JSON.stringify(g));
  } finally { await agLs(); }
});

test('0.1.30 סוגי המבצע: בחירה ששולחת POST → אזעקה, עצירה אחרי הסוג הראשון, יציאה בלי לחיצה, בלי "עריכה"', async () => {
  await agLs({ agTy: '1', agTyPost: '1' });
  try {
    const r = await sw.evaluate(() => self.__cxTest.promo('#/advanced-promotions'));
    const F = r.form;
    assert.deepEqual([r.alarm, F.alarm, F.typesAlarm, F.types.length], [true, true, true, 1], JSON.stringify(F.types));
    const t = F.types[0];
    assert.deepEqual([t.st, t.err && t.err.code, t.netAlarm, t.alarm, t.leave, t.cnt], ['net-write', 'net-write', true, true, 'nav', 3], JSON.stringify(t));
    assert.deepEqual(t.netWrite, [{ m: 'POST', p: '/bo/promotions/draft', st: 404 }]);
    assert.deepEqual(r.edit, { st: 'stopped' });
    const g = await agGet();
    assert.deepEqual([g.agAddN, g.agEditN, g.agTySel, g.attHits], ['1', null, '1', null], JSON.stringify(g));
  } finally { await agLs(); }
});

test('תיקון בודק 0.1.30 (ליקויים 1–2): בעריכה – טבלה בלי tbody עם כפתורי שם פריט בשורות, וטבלה בלי thead ששורתה הראשונה שורת נתונים עם th – בלי תוכן שורות', async () => {
  await agLs({ agTy: '1', agNoTb: '1' });
  try {
    const r = await sw.evaluate(() => self.__cxTest.promo('#/advanced-promotions'));
    const E = r.edit;
    assert.deepEqual([r.alarm, E.st, E.leave], [false, 'ok', 'nav'], JSON.stringify(E).slice(0, 2000));
    assert.deepEqual(E.data, [{ kind: 'table', heads: ['?', '?', '?', '?', ''], btns: ['הוסף ברקוד'] }, { kind: 'table', heads: ['?', '?'], btns: ['הוסף פריט'] }, { kind: 'table', heads: [], btns: [] }], JSON.stringify(E.data));
    const ej = JSON.stringify(E), txt = JSON.stringify(r); // בהוספה "קוקה" מופיע כאפשרות בורר הפריטים של כספית המדומה – לא ערך של המבצע
    for (const v of TY_VALS.concat(['קוקה', 'מחק'])) assert.ok(!ej.includes(v), 'ערך בעריכה: ' + v);
    for (const v of TY_VALS) assert.ok(!txt.includes(v), 'ערך בדוח: ' + v);
    const g = await agGet();
    assert.deepEqual([g.agEditN, g.attHits], ['1', null], JSON.stringify(g));
  } finally { await agLs(); }
});

test('תיקון בודק 0.1.30 (ליקוי 3): POST בזמן היציאה – אחרי הסוג האחרון, ובטופס ההוספה עצמו (one) → אזעקה ועצירה', async () => {
  await agLs({ agTy: '1', agLeavePost: '8' });
  try {
    let r = await sw.evaluate(() => self.__cxTest.promo('#/advanced-promotions'));
    let F = r.form;
    assert.deepEqual([r.alarm, F.alarm, F.typesAlarm, F.types.length], [true, true, true, 8], JSON.stringify(F.types).slice(0, 3000));
    const t = F.types[7];
    assert.deepEqual([t.st, t.netAlarm, t.alarm, t.leave, t.cnt], ['ok', true, true, 'nav', 3], JSON.stringify(t));
    assert.deepEqual(t.netWrite, [{ m: 'POST', p: '/bo/promotions/leave-draft', st: 404 }]);
    assert.ok(F.types.slice(0, 7).every((x) => !x.alarm), 'רק הסוג האחרון');
    assert.deepEqual(r.edit, { st: 'stopped' });
    let g = await agGet();
    assert.deepEqual([g.agEditN, g.agTySel, g.attHits], [null, '8', null], JSON.stringify(g));
    await agLs({ agTy: '1', agLeavePost: '0' });
    r = await sw.evaluate(() => self.__cxTest.promo('#/advanced-promotions'));
    F = r.form;
    assert.deepEqual([r.alarm, F.alarm, F.netAlarm, F.leave, F.types, F.st], [true, true, true, 'nav', undefined, 'ok'], JSON.stringify(F).slice(0, 2000));
    assert.deepEqual(F.netWrite, [{ m: 'POST', p: '/bo/promotions/leave-draft', st: 404 }]);
    assert.deepEqual(r.edit, { st: 'stopped' });
    g = await agGet();
    assert.deepEqual([g.agEditN, g.agTySel, g.attHits], [null, null, null], JSON.stringify(g));
  } finally { await agLs(); }
});

test('תיקון בודק 0.1.28 (ליקוי 5): תקלה אחרי הלחיצה (קריאת הטופס / היציאה) → תמיד יציאה בלי לחיצה וספירה; אזעקה ועצירה', async () => {
  await prmLs();
  try {
    await sw.evaluate(() => { self.__cxTest.fault = 'read'; });
    let r = await sw.evaluate(() => self.__cxTest.promo('#/promotions'));
    assert.deepEqual([r.form.st, r.form.err && r.form.err.code, r.form.leave, r.form.before, r.form.after, r.form.alarm, r.alarm, r.edit.st], ['err', 'timeout', 'nav', 2, 2, true, true, 'stopped'], JSON.stringify(r));
    const bo = ctx.pages().find((x) => /caspit\.valu\.co\.il\/bo/.test(x.url()) && x.url().includes('#/promotions'));
    assert.ok(ctx.pages().some((x) => /caspit\.valu\.co\.il\/bo#\/promotions$/.test(x.url())), 'יצאנו מהטופס לרשימה: ' + ctx.pages().map((x) => x.url()).join(' '));
    assert.ok(bo);
    await sw.evaluate(() => { self.__cxTest.fault = 'leave'; });
    r = await sw.evaluate(() => self.__cxTest.promo('#/promotions'));
    assert.deepEqual([r.form.leave, r.form.after, r.form.alarm, r.alarm, r.edit.st], ['err', -1, true, true, 'stopped'], JSON.stringify(r));
    const g = await prmGet();
    assert.deepEqual([g.prmAdd, g.prmEdit, g.attHits], ['2', null, null], JSON.stringify(g));
  } finally { await sw.evaluate(() => { self.__cxTest.fault = null; }); await prmLs(); }
});

test('תיקון בודק 0.1.28 (ליקוי 4): אזעקה בהיכרות → עוצרים (בלי discBranch / החלפת סניף), discSt promo-alarm, הודעה בולטת בחלון התוסף', async () => {
  await prmLs({ prmAddRow: '1' });
  await caspitPage().evaluate(() => localStorage.removeItem('brPicks'));
  // ההיכרות רק עם דף המבצעים (כדי שתהיה קצרה); discBranch נשאר בהגדרה
  await sw.evaluate(async () => { const s = await self.__cxTest.sel(); s.__disc = s.disc; s.disc = s.disc.filter((p) => p.name === 'promos'); await chrome.storage.local.remove(['disc', 'discSt']); });
  const pop = await ctx.newPage();
  try {
    await pop.goto(`chrome-extension://${EXT_ID}/popup.html`);
    await pop.click('#disc');
    const s = await waitFor(async () => { const x = await store(); return x.discSt && x.discSt.st !== 'run' && x.disc ? x : null; }, 240e3, 'discovery');
    assert.equal(s.discSt.st, 'promo-alarm', JSON.stringify(s.discSt)); assert.equal(s.discSt.code, 'promo-alarm');
    const rep = s.disc.rep;
    assert.equal(rep.promoAlarm, true); assert.equal(rep.ok, false); assert.equal(rep.err.code, 'promo-alarm');
    assert.equal(rep.brDisc, undefined, 'בלי discBranch');
    assert.equal(rep.promoForm.alarm, true); assert.deepEqual(rep.promoEdit, { st: 'stopped' });
    const pk = await caspitPage().evaluate(() => localStorage.getItem('brPicks') || '');
    assert.ok(!pk.includes('נחל לכיש'), 'בלי החלפת סניף: ' + pk);
    await pop.reload();
    await pop.waitForFunction(() => document.getElementById('msg').textContent.includes('אזעקה'));
    assert.ok(/bad/.test(await pop.evaluate(() => document.getElementById('msg').className)));
  } finally {
    await pop.close();
    await sw.evaluate(async () => { const s = await self.__cxTest.sel(); if (s.__disc) { s.disc = s.__disc; delete s.__disc; } });
    await prmLs();
    await waitFor(async () => !(await sw.evaluate(() => self.__cxTest.isBusy())), 120e3, 'disc end');
  }
});

test('0.1.28 טופסי המבצע לא רצים בסנכרון: ריצה ידנית מלאה – בלי "הוסף מבצע" / "עריכה" / פתיחת רשימות; promoForms נקרא רק מההיכרות', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/sw.js'), 'utf8');
  const calls = src.split('\n').filter((l) => /promoForms\(/.test(l) && !/^async function promoForms/.test(l));
  assert.equal(calls.length, 2, calls.join('\n')); // runDisc + __cxTest.promo
  assert.ok(calls.some((l) => /promoAt \? await promoForms\(tab, promoAt\)/.test(l)) && calls.some((l) => /const promoTest =/.test(l)));
  await prmLs();
  const t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  await waitRun(t0);
  const g = await prmGet();
  assert.deepEqual([g.prmAdd, g.prmEdit, g.prmMsOpen, g.attHits], [null, null, null, null], JSON.stringify(g));
  const ag = await agGet(); // 0.1.29: גם לא בכספית במבנה האמיתי – בלי לשוניות / פתיחת רשימות
  assert.deepEqual([ag.agAddN, ag.agEditN, ag.agTabN, ag.agMsOpen], [null, null, null, null], JSON.stringify(ag));
});

test('שמירה: כספית מעבירה לקופה (לא /bo) → wrong-page מיד, בלי שום לחיצה בקופה; דיווח לשרת; בלי ניסיון חוזר', async () => {
  const cp = caspitPage();
  assert.match(cp.url(), /^https:\/\/caspit\.valu\.co\.il\/bo#\//, 'הלשונית של התוסף במשרד האחורי');
  await cp.evaluate(() => localStorage.setItem('posHits', '0'));
  // כמו התקלה האמיתית: מסך הייבוא מעביר ל-/csv-imports#/csv-imports (לא במשרד האחורי)
  await cp.evaluate(() => localStorage.setItem('redir', '#/csv-imports'));
  srv.exportN.new = 1;
  await sw.evaluate(async () => { const { impHash } = await chrome.storage.local.get('impHash'); await chrome.storage.local.set({ impHash: {} }); void impHash; });
  let t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  let s = await waitRun(t0);
  assert.equal(s.st.lastRun.code, 'wrong-page', JSON.stringify(s.st.lastRun));
  assert.equal(s.st.lastRun.st, 'fail');
  assert.equal(srv.ops('report').at(-1).err.code, 'wrong-page');
  assert.equal(await sw.evaluate(async () => !!(await chrome.alarms.get('retry'))), false);
  let pos = ctx.pages().find((p) => /caspit\.valu\.co\.il\/(?!bo)/.test(p.url()));
  assert.ok(pos, 'הלשונית הגיעה לקופה המדומה');
  assert.equal(await posHits(pos), 0, 'אף לחיצה / שינוי בקופה');
  // לשונית שכבר בקופה (שורש האתר): התוסף לא משתמש בה – פותח לשונית חדשה במשרד האחורי; ואם גם היא עוברת לקופה – עוצר מיד
  await pos.evaluate(() => { localStorage.removeItem('redir'); localStorage.setItem('redirLoad', '1'); });
  await pos.goto('https://caspit.valu.co.il/');
  t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  s = await waitRun(t0);
  assert.equal(s.st.lastRun.code, 'wrong-page', JSON.stringify(s.st.lastRun));
  assert.equal(s.st.lastRun.step, 'login');
  for (const p of ctx.pages().filter((x) => /caspit\.valu\.co\.il\/(?!bo)/.test(x.url()))) assert.equal(await posHits(p), 0);
  await pos.evaluate(() => localStorage.removeItem('redirLoad'));
  srv.exportN.new = 1;
});

test('היכרות לא יוצאת מהמשרד האחורי: מסך שמעביר לקופה → wrong-page, בלי לחיצות', async () => {
  const anyPage = ctx.pages().find((p) => p.url().startsWith('https://caspit.valu.co.il/'));
  await anyPage.evaluate(() => { localStorage.setItem('redir', '#/csv-imports'); localStorage.setItem('posHits', '0'); });
  await sw.evaluate(() => chrome.storage.local.remove(['disc', 'discSt']));
  const pop = await ctx.newPage();
  await pop.goto(`chrome-extension://${EXT_ID}/popup.html`);
  await pop.click('#disc');
  const s = await waitFor(async () => { const x = await store(); return x.discSt && x.discSt.st !== 'run' && x.disc ? x : null; }, 180e3, 'discovery');
  assert.equal(s.discSt.st, 'fail');
  assert.equal(s.disc.rep.err.code, 'wrong-page');
  assert.deepEqual(s.disc.rep.pages.map((p) => p.name), ['catalogs'], 'עצר לפני שאסף משהו מהקופה');
  for (const p of ctx.pages().filter((x) => /caspit\.valu\.co\.il\/(?!bo)/.test(x.url()))) assert.equal(await posHits(p), 0);
  await anyPage.evaluate(() => localStorage.removeItem('redir')).catch(() => {});
  await pop.close();
});

test('היכרות עובדים: המסך מוביל אל מחוץ למשרד האחורי → wrong-page, בלי לאסוף מהקופה ובלי לחיצות', async () => {
  const cp = caspitPage() || ctx.pages().find((p) => p.url().startsWith('https://caspit.valu.co.il/'));
  await cp.evaluate(() => { localStorage.setItem('redir', '#/employees'); localStorage.setItem('posHits', '0'); localStorage.removeItem('attHits'); });
  await sw.evaluate(() => chrome.storage.local.remove(['disc', 'discSt']));
  const pop = await ctx.newPage();
  await pop.goto(`chrome-extension://${EXT_ID}/popup.html`);
  await pop.click('#disc');
  const s = await waitFor(async () => { const x = await store(); return x.discSt && x.discSt.st !== 'run' && x.disc ? x : null; }, 240e3, 'discovery');
  assert.equal(s.discSt.st, 'fail');
  assert.equal(s.disc.rep.err.code, 'wrong-page');
  assert.deepEqual(s.disc.rep.pages.map((p) => p.name), ['catalogs', 'csv-imports', 'sales'], 'עצר לפני שאסף משהו מהקופה');
  assert.ok(s.disc.rep.menu.some((l) => l.h === '#/employees'), 'רשימת הקישורים נשמרה גם כשהניווט נכשל');
  for (const p of ctx.pages().filter((x) => /caspit\.valu\.co\.il\/(?!bo)/.test(x.url()))) assert.equal(await posHits(p), 0);
  const bo = ctx.pages().find((p) => /caspit\.valu\.co\.il\/bo/.test(p.url()));
  if (bo) assert.equal(await bo.evaluate(() => localStorage.getItem('attHits')), null);
  await cp.evaluate(() => localStorage.removeItem('redir')).catch(() => {});
  await pop.close();
});

test('ייבוא: בתור "ממתין לטעינה" כבר יש קובץ של מישהו אחר → import-queue-not-empty; לא מעלים, לא מסירים', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.removeItem('redir'); localStorage.removeItem('redirLoad'); localStorage.setItem('preq', 'someone-else.csv'); });
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 1;
  const nImp = imports.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  assert.equal(s.st.lastRun.code, 'import-queue-not-empty', JSON.stringify(s.st.lastRun));
  assert.equal(s.st.lastRun.step, 'exportNew');
  assert.equal(imports.length, nImp, 'שום קובץ לא הועלה');
  const tabs = ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url()));
  const evs = (await Promise.all(tabs.map((p) => p.evaluate(() => window.ev || []).catch(() => [])))).flat();
  assert.ok(!evs.includes('run') && !evs.includes('rm'), 'לא נלחץ "העלה קבצים והרץ טעינה" ולא "הסר": ' + evs.join('|'));
  assert.equal(srv.ops('report').at(-1).err.code, 'import-queue-not-empty');
  await cp.evaluate(() => localStorage.removeItem('preq'));
});

// 0.1.18 – התקלה של 23.11 (03:02): בכספית שורת הקובץ בתור היא <th>שם</th><th>סוג</th><td>פעולות</td>. הקובץ נכנס לתור, אבל התוסף
// ספר את השורה ככותרת, חשב שהתור ריק וניסה שוב ושוב (הקובץ נכנס פעמיים). עכשיו: נקלט מהניסיון הראשון ומועלה פעם אחת
test('0.1.18 העלאה: שורת קובץ בתאי th (כמו בכספית) → נקלטת בניסיון הראשון; מועלה פעם אחת', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.removeItem('redir'); localStorage.removeItem('redirLoad'); localStorage.removeItem('preq'); localStorage.removeItem('imperr'); localStorage.removeItem('imphang'); localStorage.removeItem('qtdhead'); localStorage.setItem('qthrow', '1'); });
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 0; srv.exportN.price = 2;
  const nImp = imports.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  await cp.evaluate(() => localStorage.removeItem('qthrow'));
  assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
  assert.equal(imports.length, nImp + 1, 'הועלה בדיוק קובץ אחד');
  assert.equal(imports.at(-1).type, 'price');
});

// 0.1.18 – אותו מבנה, וקובץ של מישהו אחר כבר בתור → עוצרים, לא מעלים
test('0.1.18 העלאה: קובץ זר בתור בתאי th → עוצרים לפני הבחירה', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.removeItem('redir'); localStorage.removeItem('redirLoad'); localStorage.removeItem('imperr'); localStorage.removeItem('imphang'); localStorage.setItem('qthrow', '1'); localStorage.setItem('preq', 'someone-else.csv'); });
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 0; srv.exportN.price = 2;
  const nImp = imports.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  await cp.evaluate(() => { localStorage.removeItem('preq'); localStorage.removeItem('qthrow'); });
  assert.equal(imports.length, nImp, 'שום קובץ לא הועלה');
  assert.match(JSON.stringify(s.st.lastRun), /import-queue-not-empty|כבר ממתינים/);
});

// 0.1.16 – התקלה של 22.11 (15:02): בכספית שורת הכותרת של התור היא td רגיל – לא נספרת כשורת קובץ; הקובץ שלנו מועלה פעם אחת
test('0.1.16 העלאה: כותרת התור בתאי td (כמו בכספית) → לא נחשבת קובץ נוסף; מועלה פעם אחת', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.removeItem('redir'); localStorage.removeItem('redirLoad'); localStorage.removeItem('preq'); localStorage.removeItem('imperr'); localStorage.removeItem('imphang'); localStorage.setItem('qtdhead', '1'); });
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 0; srv.exportN.price = 2;
  const nImp = imports.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
  assert.equal(imports.length, nImp + 1, 'הועלה בדיוק קובץ אחד');
  assert.equal(imports.at(-1).type, 'price');
  await cp.evaluate(() => localStorage.removeItem('qtdhead'));
});

test('0.1.16 קובץ של מישהו אחר בתור (כותרת td) → import-queue-not-empty עם פירוט התור בהודעה; בלי העלאה ובלי "הסר"', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.removeItem('redir'); localStorage.removeItem('redirLoad'); localStorage.setItem('qtdhead', '1'); localStorage.setItem('preq', 'someone-else.csv'); });
  await Promise.all(ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url())).map((p) => p.evaluate(() => { window.ev = []; }).catch(() => {})));
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 0; srv.exportN.price = 2;
  const nImp = imports.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  assert.equal(s.st.lastRun.code, 'import-queue-not-empty', JSON.stringify(s.st.lastRun));
  assert.equal(imports.length, nImp, 'שום קובץ לא הועלה');
  const m = String(s.st.lastRun.msg || '');
  assert.ok(m.startsWith('במסך הייבוא של כספית כבר ממתינים'), m);
  assert.ok(/לפני הבחירה · שורות: 1 \(\+1 כותרת\) · 1: 3 תאים, שם לא תואם/.test(m), m);
  const tabs = ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url()));
  const evs = (await Promise.all(tabs.map((p) => p.evaluate(() => window.ev || []).catch(() => [])))).flat();
  assert.ok(!evs.includes('run') && !evs.includes('rm'), evs.join('|'));
  await cp.evaluate(() => { localStorage.removeItem('preq'); localStorage.removeItem('qtdhead'); });
});

// 0.1.17 – התקלה של 22.11 (14:59, 19:19): הכותרת "ממתין לטעינה" גלויה כשהתור ריק, והטבלה הבאה היא "טעינות קודמות" (שורות "בוצע").
// קודם: השורות של "טעינות קודמות" נספרו כתור → import-queue-not-empty. עכשיו: תור ריק עובר, והקובץ שלנו מועלה פעם אחת
test('0.1.17 תור ריק + כותרת "ממתין לטעינה" גלויה + טבלת "טעינות קודמות" → לא נעצר; מועלה פעם אחת', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.removeItem('redir'); localStorage.removeItem('redirLoad'); localStorage.removeItem('preq'); localStorage.removeItem('imperr'); localStorage.removeItem('imphang'); localStorage.removeItem('qtdhead'); localStorage.setItem('qhalways', '1'); });
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 0; srv.exportN.price = 2;
  const nImp = imports.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  try {
    assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
    assert.equal(imports.length, nImp + 1, 'הועלה בדיוק קובץ אחד');
    assert.equal(imports.at(-1).type, 'price');
  } finally { await cp.evaluate(() => localStorage.removeItem('qhalways')); }
});

test('0.1.17 קובץ של מישהו אחר בתור (כותרת גלויה תמיד) → עדיין import-queue-not-empty + פירוט מסך הייבוא (info.scr, op queueEmpty); בלי העלאה ובלי "הסר"', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.removeItem('redir'); localStorage.removeItem('redirLoad'); localStorage.setItem('qhalways', '1'); localStorage.setItem('preq', 'someone-else.csv'); });
  await Promise.all(ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url())).map((p) => p.evaluate(() => { window.ev = []; }).catch(() => {})));
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 0; srv.exportN.price = 2;
  const nImp = imports.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  try {
    assert.equal(s.st.lastRun.code, 'import-queue-not-empty', JSON.stringify(s.st.lastRun));
    assert.equal(s.st.lastRun.step, 'exportPrice');
    assert.equal(imports.length, nImp, 'שום קובץ לא הועלה');
    assert.ok(/לפני הבחירה · שורות: 1 · 1: 3 תאים, שם לא תואם/.test(String(s.st.lastRun.msg || '')), s.st.lastRun.msg);
    const rp = srv.ops('report').at(-1);
    assert.equal(rp.err.code, 'import-queue-not-empty');
    const sc = rp.info && rp.info.scr;
    assert.ok(sc, 'info.scr נשלח: ' + JSON.stringify(rp.info));
    assert.equal(sc.flow, 'importPrice'); assert.equal(sc.op, 'queueEmpty'); assert.equal(sc.err, 'import-queue-not-empty');
    assert.equal(sc.qhead, 'exact');
    assert.ok(!JSON.stringify(sc).includes('someone-else'), 'בלי תוכן תאים: ' + JSON.stringify(sc));
    const tabs = ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url()));
    const evs = (await Promise.all(tabs.map((p) => p.evaluate(() => window.ev || []).catch(() => [])))).flat();
    assert.ok(!evs.includes('run') && !evs.includes('rm'), evs.join('|'));
  } finally { await cp.evaluate(() => { localStorage.removeItem('preq'); localStorage.removeItem('qhalways'); }); }
});

test('ניסיון חוזר: הקובץ של הריצה כבר ב"טעינות קודמות" → לא מעלים שוב, התוצאה נקראת מהשורה הקיימת', async () => {
  const cp = caspitPage();
  srv.runId = 'retryrun1';
  await cp.evaluate(() => { localStorage.removeItem('preq'); localStorage.removeItem('imperr'); localStorage.removeItem('imphang'); const L = JSON.parse(localStorage.getItem('hist') || '[]'); const mx = Math.max(25520, ...L.map((x) => x.id)); L.push({ id: mx + 1, name: 'lp-new-retryrun1.csv', tn: 'טעינת פריטים חדשים', st: 'בוצע', c: 'שגויים: 0, נטענו: 1' }); localStorage.setItem('hist', JSON.stringify(L)); window.ev = []; });
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 1; srv.exportN.price = 0;
  const nImp = imports.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
  assert.equal(imports.length, nImp, 'לא הועלה קובץ נוסף');
  const ir = srv.ops('importResult').at(-1);
  assert.equal(ir.kind, 'new'); assert.equal(ir.ok, true); assert.equal(ir.loaded, 1);
  const tabs = ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url()));
  const evs = (await Promise.all(tabs.map((p) => p.evaluate(() => window.ev || []).catch(() => [])))).flat();
  assert.ok(!evs.includes('run'), 'לא נלחץ "העלה קבצים והרץ טעינה": ' + evs.join('|'));
  delete srv.runId; srv.exportN.price = 2;
});

test('"טעינות קודמות" נטענת באיחור → מחכים לה ומעלים פעם אחת; לא מופיעה בכלל (0.1.22: אין טעינות אחרונות) → מעלים פעם אחת; כותרת בלי טבלה → selector-miss בלי העלאה ובלי קובץ בתור', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.setItem('histlate', '1'); });
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 1; srv.exportN.price = 0;
  let nImp = imports.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  let s = await waitRun(t0);
  assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
  assert.equal(imports.length, nImp + 1, 'הועלה בדיוק קובץ אחד');
  // 0.1.22 – כמו בכספית האמיתית (25.11): בלי טעינות מהזמן האחרון אין כותרת ואין טבלה → אין טעינות קודמות, מעלים; אחרי ההעלאה הטבלה מופיעה
  await cp.evaluate(() => { localStorage.removeItem('histlate'); localStorage.setItem('histnone', '1'); });
  await sw.evaluate(async () => { await chrome.storage.local.set({ impHash: {} }); });
  nImp = imports.length; t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  s = await waitRun(t0);
  assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
  assert.equal(imports.length, nImp + 1, 'הועלה בדיוק קובץ אחד');
  await cp.evaluate(() => { localStorage.removeItem('histnone'); localStorage.setItem('histhead', '1'); });
  await sw.evaluate(async () => { await chrome.storage.local.set({ impHash: {} }); });
  nImp = imports.length; t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  s = await waitRun(t0);
  assert.equal(s.st.lastRun.code, 'selector-miss', JSON.stringify(s.st.lastRun));
  assert.equal(imports.length, nImp, 'לא הועלה כלום');
  const tabs = ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url()));
  const q = (await Promise.all(tabs.map((p) => p.evaluate(() => document.querySelectorAll('#queue tr').length).catch(() => 0)))).reduce((a, b) => a + b, 0);
  assert.equal(q, 0, 'הקובץ שלנו לא נוסף לתור');
  await cp.evaluate(() => localStorage.removeItem('histhead'));
  srv.exportN.price = 2;
});

// 0.1.6 – התקלה של 19.11: הקובץ לא נכנס ל"ממתין לטעינה" בבחירה הרגילה. ניסיונות חלופיים: גרירה, ואז סוג קובץ של Excel
// 0.1.13 – האבחון מ-22.11: hidvis – הקובץ חייב להיכנס לשדה הגלוי שליד "בחר קובץ" (לא ל-#positive-file-uploader המוסתר); hidlast – רק המוסתר עובד (חלופה אחרונה)
for (const [mode, evx] of [['drop', 'drop'], ['xls', 'add:application/vnd.ms-excel'], ['hidvis', 'vis-change'], ['hidlast', 'hidden-change']]) {
  test(`העלאה: בחירה רגילה לא נקלטת (${mode}) → ניסיון חלופי, קובץ אחד בדיוק בתור ומועלה פעם אחת`, async () => {
    const cp = caspitPage();
    await cp.evaluate((m) => { localStorage.removeItem('preq'); localStorage.removeItem('imperr'); localStorage.removeItem('imphang'); localStorage.setItem('upmode', m); }, mode);
    await Promise.all(ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url())).map((p) => p.evaluate(() => { window.ev = []; }).catch(() => {})));
    await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
    srv.exportN.new = 0; srv.exportN.price = 2;
    // 0.1.23: ההעלאות לכספית לפני המכירות – בלי ימי מכירות, כדי שהחלפת הסניף (טעינה מחדש של הדף) לא תמחק את window.ev
    const d0 = srv.days; srv.days = [];
    const nImp = imports.length, t0 = Date.now();
    await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
    const s = await waitRun(t0);
    srv.days = d0;
    assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
    assert.equal(imports.length, nImp + 1, 'הועלה בדיוק קובץ אחד');
    assert.equal(imports.at(-1).type, 'price');
    const tabs = ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url()));
    const evs = (await Promise.all(tabs.map((p) => p.evaluate(() => window.ev || []).catch(() => [])))).flat();
    assert.ok(evs.includes(evx), evs.join('|'));
    assert.equal(evs.filter((e) => e.startsWith('add:')).length, 1, 'נוסף לתור פעם אחת בלבד: ' + evs.join('|'));
    if (mode === 'hidvis') assert.ok(!evs.includes('hidden-change'), 'השדה המוסתר לא נוגע כשהגלוי עובד: ' + evs.join('|'));
    if (mode === 'hidlast') assert.ok(evs.indexOf('vis-change') >= 0 && evs.indexOf('vis-change') < evs.indexOf('hidden-change'), 'קודם הגלוי, המוסתר רק בסוף: ' + evs.join('|'));
    await cp.evaluate(() => localStorage.removeItem('upmode'));
  });
}

test('העלאה: הקובץ לא נקלט בשום דרך → selector-miss עם אבחון (מסונן), בלי לחיצה על "העלה קבצים והרץ טעינה"', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.setItem('upmode', 'none'); window.ev = []; });
  await Promise.all(ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url())).map((p) => p.evaluate(() => { window.ev = []; }).catch(() => {})));
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 0; srv.exportN.price = 2;
  const nImp = imports.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  assert.equal(s.st.lastRun.code, 'selector-miss', JSON.stringify(s.st.lastRun));
  assert.equal(s.st.lastRun.step, 'exportPrice');
  const msg = s.st.lastRun.msg;
  assert.match(msg, /לא נכנס ל"ממתין לטעינה" אחרי 3 ניסיונות/, msg);
  assert.match(msg, /שדות קובץ: 1/, msg);
  assert.match(msg, /הקובץ לא נקלט/, 'ההודעה הגלויה בדף: ' + msg);
  assert.match(msg, /יש לבחור קובץ מסוג CSV/, 'ההודעה לא נחתכה גם עם accept ארוך: ' + msg);
  assert.ok(!msg.includes('0521234567'), 'מספר טלפון סונן: ' + msg);
  assert.equal(srv.ops('report').at(-1).err.code, 'selector-miss');
  assert.equal(imports.length, nImp, 'לא הועלה כלום');
  const tabs = ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url()));
  const evs = (await Promise.all(tabs.map((p) => p.evaluate(() => window.ev || []).catch(() => [])))).flat();
  assert.ok(!evs.includes('run'), 'לא נלחץ "העלה קבצים והרץ טעינה": ' + evs.join('|'));
  await cp.evaluate(() => localStorage.removeItem('upmode'));
});

// 0.1.12 – האבחון מ-20.11: הקובץ נבחר, אבל הכותרת "ממתין לטעינה" לא נמצאה. האבחון המורחב (info.scr) מראה מה כן יש במסך
test('העלאה: אין כותרת "ממתין לטעינה" → selector-miss כמו קודם + תמונת מסך מסוננת (info.scr) בדיווח, בלי תוכן תאים ובלי לחיצה על "העלה"', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.removeItem('upmode'); localStorage.setItem('qhead', 'קבצים ממתינים'); });
  await Promise.all(ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url())).map((p) => p.evaluate(() => { window.ev = []; }).catch(() => {})));
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 0; srv.exportN.price = 2;
  const nImp = imports.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  try {
    assert.equal(s.st.lastRun.code, 'selector-miss', JSON.stringify(s.st.lastRun));
    assert.equal(s.st.lastRun.step, 'exportPrice');
    assert.match(s.st.lastRun.msg, /אין כותרת ממתין/, s.st.lastRun.msg);
    const rp = srv.ops('report').at(-1);
    assert.equal(rp.err.code, 'selector-miss');
    const sc = rp.info && rp.info.scr;
    assert.ok(sc, 'info.scr נשלח: ' + JSON.stringify(rp.info));
    assert.equal(sc.flow, 'importPrice'); assert.equal(sc.op, 'setFile'); assert.equal(sc.err, 'no-queue');
    assert.equal(sc.qhead, 'none');
    for (const h of ['קבצים ממתינים', 'טעינות קודמות', 'שים לב']) assert.ok(sc.heads.includes(h), h + ' ' + JSON.stringify(sc.heads));
    assert.ok(sc.wait.some((w) => w.t === 'קבצים ממתינים'), JSON.stringify(sc.wait));
    assert.ok(sc.tables.some((t) => t.th.join('|') === 'שם|סוג קובץ|פעולות' && t.rows >= 1), JSON.stringify(sc.tables));
    assert.ok(sc.btns.includes('העלה קבצים והרץ טעינה'), JSON.stringify(sc.btns));
    assert.equal(sc.files.length, 1); assert.equal(sc.files[0].lbl, 'בחר קובץ'); assert.equal(sc.files[0].css, 'input#positive-file-uploader');
    assert.deepEqual(sc.dialogs.map((d) => d.t), ['שים לב']);
    const txt = JSON.stringify(sc);
    for (const x of ['lp-price-', 'ישן.csv', 'עדכון מחיר (1).csv', 'בעל העסק', '0521234567', 'הודעה בתוך החלון']) assert.ok(!txt.includes(x), 'בלי תוכן תאים / טקסט חופשי: ' + x);
    assert.ok(txt.length <= 4000, 'קטן: ' + txt.length);
    assert.equal(imports.length, nImp, 'לא הועלה כלום');
    const tabs = ctx.pages().filter((p) => /caspit\.valu\.co\.il\/bo/.test(p.url()));
    const evs = (await Promise.all(tabs.map((p) => p.evaluate(() => window.ev || []).catch(() => [])))).flat();
    assert.ok(!evs.includes('run'), 'לא נלחץ "העלה קבצים והרץ טעינה": ' + evs.join('|'));
  } finally { await cp.evaluate(() => localStorage.removeItem('qhead')); }
});

test('ייבוא עם שגויים בכספית → import-errors (עם המספרים), בלי ניסיון חוזר; זמן קצוב → import-timeout', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.removeItem('preq'); localStorage.setItem('imperr', '1'); });
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 1;
  let t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  let s = await waitRun(t0);
  assert.equal(s.st.lastRun.code, 'import-errors', JSON.stringify(s.st.lastRun));
  assert.match(s.st.lastRun.msg, /שגויים 1/);
  const ir = srv.ops('importResult').at(-1);
  assert.equal(ir.errors, 1); assert.equal(ir.ok, false); assert.ok(ir.id > 25521);
  assert.equal(await sw.evaluate(async () => !!(await chrome.alarms.get('retry'))), false);
  await cp.evaluate(() => { localStorage.removeItem('imperr'); localStorage.setItem('imphang', '1'); });
  await sw.evaluate(async () => { const S = await self.__cxTest.sel(); S.importWaitMs = 8000; await chrome.storage.local.set({ impHash: {} }); });
  t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  s = await waitRun(t0);
  assert.equal(s.st.lastRun.code, 'import-timeout', JSON.stringify(s.st.lastRun));
  assert.match(s.st.lastRun.msg, /בתהליך/);
  await cp.evaluate(() => localStorage.removeItem('imphang'));
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importWaitMs = 600000; });
});

// 0.1.22 – 25.11: כספית דחתה פריטים חדשים (ברקוד קיים) והריצה נעצרה לפני עדכון המחירים. עכשיו: המחירים נשלחים, והריצה "נכשלה" עם import-errors.
// גם הסטטוס של כספית האמיתית: "טעינה הסתיימה בהצלחה – קיימים פריטים שלא נטענו ראה קובץ שגיאות" (stfin)
test('0.1.22 שגויים בפריטים החדשים לא עוצרים את עדכון המחירים; הסטטוס "טעינה הסתיימה בהצלחה" מזוהה כסיום', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { for (const k of ['preq', 'imperr', 'imphang', 'histnone', 'histhead', 'histlate']) localStorage.removeItem(k); localStorage.setItem('imperrNew', '1'); localStorage.setItem('stfin', '1'); });
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; await chrome.storage.local.set({ impHash: {} }); });
  srv.exportN.new = 1; srv.exportN.price = 2;
  const n0 = srv.ops('importResult').length, nImp = imports.length, t0 = Date.now();
  try {
    await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
    const s = await waitRun(t0);
    assert.equal(s.st.lastRun.code, 'import-errors', JSON.stringify(s.st.lastRun));
    assert.equal(imports.length, nImp + 2, 'גם קובץ המחירים הועלה');
    const ir = srv.ops('importResult').slice(n0);
    assert.deepEqual(ir.map((x) => [x.kind, x.ok, x.errors]), [['new', false, 1], ['price', true, 0]]);
    assert.match(ir[1].status, /הסתיימה בהצלחה/);
  } finally { await cp.evaluate(() => { localStorage.removeItem('imperrNew'); localStorage.removeItem('stfin'); }); }
});

test('העלאה לכספית כבויה (importEnabled:false): קטלוג ומכירות בלבד – בלי export לשרת ובלי ייבוא; הריצה "הצליחה" עם imp:off; הודעה בחלון', async () => {
  const cp = caspitPage();
  await cp.evaluate(() => { localStorage.removeItem('redir'); localStorage.removeItem('redirLoad'); });
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = false; await chrome.storage.local.set({ impHash: {}, salesHash: {} }); });
  const nExp = srv.ops('export').length, nImp = imports.length, nUp = srv.ops('upload').length;
  const t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
  assert.equal(s.st.lastRun.sum.imp, 'off');
  assert.equal(srv.ops('export').length, nExp, 'בלי export – שום שורה לא מסומנת pd');
  assert.equal(imports.length, nImp, 'בלי ייבוא לכספית');
  assert.ok(srv.ops('upload').length > nUp, 'קטלוג ומכירות כן נשלחו');
  const rep = srv.ops('report').at(-1);
  assert.equal(rep.st, 'ok'); assert.equal(rep.info.imp, 'off');
  assert.ok(!rep.steps.some((x) => x.s === 'exportNew' || x.s === 'exportPrice'));
  const pop = await ctx.newPage();
  await pop.goto(`chrome-extension://${EXT_ID}/popup.html`);
  await pop.waitForFunction(() => !document.getElementById('impN').classList.contains('hide'));
  assert.match(await pop.textContent('#impN'), /ידנית בינתיים/);
  await pop.close();
  await sw.evaluate(async () => { (await self.__cxTest.sel()).importEnabled = true; });
});

test('עדכון אוטומטי (0.1.7): upd.json נקרא מהדיסק ונשלח ב-hello; גרסה חדשה בדיסק → רענון רק כשהסקריפט סיים, לא בזמן ריצה, פעם אחת לשעה', async () => {
  const mf = path.join(ext, 'manifest.json'), uf = path.join(ext, 'upd.json'), orig = fs.readFileSync(mf, 'utf8');
  const VER = JSON.parse(orig).version;
  await sw.evaluate(() => { self.__rl = 0; self.__cxTest.reload = () => { self.__rl++; }; return chrome.storage.local.remove(['updReload', 'upd']); });
  try {
    // בלי upd.json: "לא מותקן", בלי רענון
    assert.deepEqual(await sw.evaluate(() => self.__cxTest.updInfo()), { disk: VER, upd: null });
    assert.equal(await sw.evaluate(() => self.__cxTest.updTick()), false);
    // הסקריפט רץ ולא היה מה לעדכן → נשלח ב-hello
    fs.writeFileSync(uf, JSON.stringify({ v: 1, at: 1763500000000, ok: true, ver: VER, err: '', fails: 0 }));
    srv.exportN.new = 0; srv.exportN.price = 0;
    const t0 = Date.now();
    await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
    await waitRun(t0);
    const h = srv.ops('hello').at(-1);
    assert.deepEqual(h.upd, { at: 1763500000000, ok: true, ver: VER, err: '', fails: 0 }, JSON.stringify(h));
    // גרסה חדשה בדיסק, אבל upd.json עוד מהגרסה הקודמת (הסקריפט באמצע) → לא מרעננים
    fs.writeFileSync(mf, orig.replace(`"version": "${VER}"`, '"version": "9.9.9"'));
    assert.equal(await sw.evaluate(() => self.__cxTest.updTick()), false);
    // הסקריפט סיים (ok + אותה גרסה) → רענון אחד; ניסיון נוסף לאותה גרסה תוך שעה – לא
    fs.writeFileSync(uf, JSON.stringify({ v: 1, at: Date.now(), ok: true, ver: '9.9.9', err: '', fails: 0 }));
    assert.equal(await sw.evaluate(() => self.__cxTest.updTick()), true);
    assert.equal(await sw.evaluate(() => self.__cxTest.updTick()), false);
    assert.equal(await sw.evaluate(() => self.__rl), 1);
    // כישלון של הסקריפט (גרסה בדיסק שלא אושרה) → לא מרעננים, והמצב מוצג בחלון
    await sw.evaluate(() => chrome.storage.local.remove('updReload'));
    fs.writeFileSync(uf, JSON.stringify({ v: 1, at: Date.now(), ok: false, ver: VER, err: 'bad-hash <x>', fails: 2 }));
    assert.equal(await sw.evaluate(() => self.__cxTest.updTick()), false);
    const pop = await ctx.newPage();
    await pop.goto(`chrome-extension://${EXT_ID}/popup.html`);
    await pop.waitForFunction(() => /העדכון נכשל/.test(document.getElementById('upd').textContent));
    assert.match(await pop.textContent('#upd'), /bad-hash x/);
    await pop.close();
  } finally {
    fs.writeFileSync(mf, orig);
    fs.rmSync(uf, { force: true });
    await sw.evaluate(() => { self.__cxTest.reload = null; return chrome.storage.local.remove(['updReload', 'upd']); });
    srv.exportN.price = 2;
  }
});

test('מכירות היום כל שעה (0.1.10): רק דוח המכירות של היום, upload חלקי עם השעה; בלי hello / report / קטלוג; פעם אחת בשעה; לא בשבת; שרת ישן – לא', async () => {
  const TZ = 'Asia/Jerusalem', W = D.zonedToUtc('2026-11-18', '10:05', TZ); // יום רביעי
  const tt = (now) => sw.evaluate((n) => self.__cxTest.todayTick({ now: n }), now);
  const cnt = () => ({ hello: srv.ops('hello').length, report: srv.ops('report').length, cat: srv.ops('upload').filter((c) => c.items).length, part: srv.ops('upload').filter((c) => c.partial).length, exp: srv.ops('export').length });
  // בזמן הבדיקה – בלי ה-alarms שמפעילים ריצה שעתית "אמיתית" (לפי השעון של עכשיו) במקביל
  await sw.evaluate(async () => { await chrome.alarms.clear('tick'); await chrome.alarms.clear('hour'); return chrome.storage.local.remove(['caps', 'todaySt']); });
  srv.caps = null;
  // שרת ישן (בלי caps) – לא רץ
  assert.equal(await tt(W), null);
  srv.caps = ['today', 'uq'];
  await sw.evaluate(() => self.__cxTest.pollOnce());
  assert.deepEqual((await store()).caps, { today: true, uq: true, hours: false, hours2: false, tf: false, prod30: false, upf: false });
  const c0 = cnt(), H0 = (await store()).salesHash || {};
  const r = await tt(W);
  assert.equal(r && r.st, 'ok', JSON.stringify(r));
  assert.equal(r.n, 5); assert.equal(r.hm, '10:05'); assert.equal(r.day, '2026-11-18');
  assert.deepEqual(r.brs, [['יהודה הנשיא', 3], ['נחל לכיש', 2]], '(ה) ריצה שעתית לשני הסניפים');
  const up = srv.ops('upload').filter((c) => c.partial).at(-1);
  assert.equal(up.partial, true); assert.equal(up.kind, 'sales'); assert.equal(up.day, '2026-11-18'); assert.equal(up.hm, '10:05');
  assert.equal(up.part, 0); assert.equal(up.parts, 1); assert.equal(up.lines.length, 5); assert.ok(up.lines.every((l) => l.d === '2026-11-18'));
  assert.deepEqual([...new Set(up.lines.map((l) => l.bk))].sort(), ['1', '2'], 'העלאה חלקית אחת עם שני הסניפים');
  assert.equal(await caspitPage().evaluate(() => localStorage.getItem('store') || 'יהודה הנשיא'), 'יהודה הנשיא');
  assert.ok(salesReq.at(-1).includes('20261118'), 'דוח המכירות של היום: ' + salesReq.at(-1));
  const c1 = cnt();
  assert.deepEqual({ ...c1, part: 0 }, { ...c0, part: 0 }, 'בלי hello, report, קטלוג או קבצים לכספית');
  assert.equal(c1.part, c0.part + 1);
  assert.deepEqual((await store()).salesHash || {}, H0, 'לא נרשם כיום שנקלט');
  // אותה שעה – לא שוב; השעה הבאה – כן
  assert.equal(await tt(W + 20 * 60e3), null);
  assert.equal(cnt().part, c1.part);
  assert.equal((await tt(W + 60 * 60e3)).hm, '11:05');
  // לפני 07:00, שבת, ערב שבת מ-14:00 – לא
  assert.equal(await tt(D.zonedToUtc('2026-11-18', '06:30', TZ)), null);
  assert.equal(await tt(D.zonedToUtc('2026-11-21', '12:00', TZ)), null);
  assert.equal(await tt(D.zonedToUtc('2026-11-20', '15:00', TZ)), null);
  // ריצה פעילה עכשיו – לא; סנכרון לילי שממתין לניסיון חוזר / שעוד לא הצליח – לא עוצר
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get(['run', 'st'])));
  await sw.evaluate(async () => { const { run } = await chrome.storage.local.get('run'); await chrome.storage.local.set({ run: Object.assign({}, run, { st: 'run', touchedAt: Date.now() }) }); });
  assert.equal(await tt(W + 2 * 3600e3), null, 'ריצה פעילה');
  await sw.evaluate(async () => { const { run, st } = await chrome.storage.local.get(['run', 'st']); await chrome.storage.local.set({ run: Object.assign({}, run, { st: 'wait', retryAt: Date.now() + 600e3, touchedAt: Date.now() }), st: Object.assign({}, st, { lastOkDay: '2000-01-01' }) }); });
  assert.equal((await tt(W + 2 * 3600e3)).st, 'ok', 'סנכרון לילי ממתין / לא הצליח – מכירות היום רצות בכל זאת');
  await sw.evaluate(async (x) => chrome.storage.local.set(x), saved);
  // השרת דוחה today-off (שעון) → השעה לא נלקחת
  srv.todayOff = true;
  const off = await tt(W + 3 * 3600e3);
  assert.equal(off.code, 'today-off'); assert.equal(off.slot, null);
  srv.todayOff = false;
  assert.equal((await tt(W + 3.1 * 3600e3)).st, 'ok', 'אותה שעה – ניסיון חוזר מותר');
  // שרת שלא מכיר partial (bad-field) → נכשל בשקט, ומפסיקים עד שהשרת יודיע אחרת
  srv.noPartial = true;
  const f = await tt(W + 4 * 3600e3);
  assert.equal(f.st, 'fail'); assert.equal(f.code, 'bad-field');
  assert.equal((await store()).caps.today, false);
  assert.equal(cnt().report, c0.report, 'בלי דיווח לשרת');
  srv.noPartial = false; srv.caps = null;
  await sw.evaluate(async () => { await chrome.storage.local.remove(['caps', 'todaySt']); await self.__cxTest.setupAlarms(); });
});

// ---------- 0.1.13: סניפים ----------
const store0 = () => caspitPage().evaluate(() => localStorage.getItem('store') || 'יהודה הנשיא');
const picks = () => caspitPage().evaluate(() => localStorage.getItem('brPicks') || '');
// 0.1.23: שינוי store – טוענים את הדף מחדש, כדי שפקד הסניף יציג את הסניף החדש (התוסף כבר לא מחזיר ליהודה הנשיא בתחילת ריצה – מתחיל מהסניף שמוצג)
const ls = async (o) => {
  const pg = caspitPage();
  await pg.evaluate((x) => { for (const [k, v] of Object.entries(x)) { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } }, o);
  if ('store' in o) for (const p of ctx.pages().filter((x) => /^https:\/\/caspit\.valu\.co\.il\/bo/.test(x.url()))) { await p.reload().catch(() => {}); await p.waitForLoadState().catch(() => {}); } // כל הלשוניות (גם של התוסף)
};
async function syncOneDay() {
  srv.days = [days[1]];
  const n0 = srv.calls.length, t0 = Date.now();
  await sw.evaluate(() => self.__cxTest.startRun({ manual: true }));
  const s = await waitRun(t0);
  const calls = srv.calls.slice(n0);
  return { s, sales: calls.filter((c) => c.op === 'upload' && c.kind === 'sales'), rep: calls.filter((c) => c.op === 'report').at(-1) };
}
test('0.1.13 (ב) branch-same: נחל לכיש מחזיר את אותו סניף → רק יהודה הנשיא נשלח, הריצה "נכשלה" עם הערכים, חזרה ליהודה הנשיא', async () => {
  nlMode = 'same';
  try {
    const { s, sales, rep } = await syncOneDay();
    assert.equal(s.st.lastRun.st, 'fail', JSON.stringify(s.st.lastRun)); assert.equal(s.st.lastRun.code, 'branch-same');
    assert.equal(sales.length, 1); assert.equal(sales[0].lines.length, 3); assert.ok(sales[0].lines.every((l) => l.bk === '1'), 'רק יהודה הנשיא');
    assert.equal(rep.st, 'fail'); assert.equal(rep.err.code, 'branch-same');
    assert.match(rep.err.msg, /סניף א/); assert.match(rep.err.msg, /מספר: 1/);
    assert.ok(rep.info.sales[days[1]], 'היום נחשב שנקלט (יהודה הנשיא)'); assert.equal(rep.info.flags.br.code, 'branch-same');
    assert.equal(await store0(), 'יהודה הנשיא');
  } finally { nlMode = 'rows'; }
});
test('0.1.13 (ג) כישלון באמצע נחל לכיש (אין "צור קובץ") → יהודה הנשיא נשלח, חזרה ליהודה הנשיא, branch-sales', async () => {
  await ls({ nlNoBtn: '1', brPicks: null });
  try {
    const { s, sales, rep } = await syncOneDay();
    assert.equal(s.st.lastRun.code, 'branch-sales', JSON.stringify(s.st.lastRun));
    assert.equal(sales.length, 1); assert.ok(sales[0].lines.every((l) => l.bk === '1'));
    assert.match(rep.err.msg, /^נחל לכיש: /);
    assert.equal(await picks(), 'נחל לכיש;יהודה הנשיא;');
    assert.equal(await store0(), 'יהודה הנשיא');
  } finally { await ls({ nlNoBtn: null }); }
});
test('0.1.13 (ד) → 0.1.23: מעבר לנחל לכיש לא נקלט → branch-switch (יהודה הנשיא נשלח, המוצרים סונכרנו, אבחון הפקד); החזרה ליהודה הנשיא נכשלת → branch-back: לא עוצר, הכול נשלח; הריצה הבאה מתחילה מהסניף שמוצג', async () => {
  await ls({ brFail: 'switch', brPicks: null });
  let r = await syncOneDay();
  assert.equal(r.s.st.lastRun.code, 'branch-switch', JSON.stringify(r.s.st.lastRun));
  assert.equal(r.rep.info.prod, true, 'שלבי המוצרים הסתיימו לפני המכירות');
  const brd = r.rep.info.flags.br.brd;
  assert.ok(brd && brd.want === 'נחל לכיש' && brd.tries.length === 4, JSON.stringify(brd));
  assert.deepEqual(brd.tries[0].ev, ['open', 'click']); assert.equal(brd.tries[0].pre.cur, 'יהודה הנשיא'); assert.equal(brd.tries[0].shown, false);
  assert.deepEqual(brd.tries.map((t) => [t.m, t.rd]), [['click', undefined], ['key', undefined], ['click', 2], ['key', 2]], '0.1.35: שיטה אחרת בכל ניסיון; 0.1.44: סבב שני אחרי טעינה מחדש');
  assert.deepEqual(r.rep.info.brd, brd, '0.1.44: האבחון גם ב-info.brd (השרת מוחק את flags.*.brd)'); assert.deepEqual(brd.tries[1].ev.slice(-1), ['enter']);
  assert.equal(await store0(), 'יהודה הנשיא');
  // סבב בדיקה 1 (ליקוי 1): ריצה שנכשלה רושמת failSlot גם כשהמוצרים הצליחו – אחרת tick מריץ שוב כל רבע שעה
  const st1 = await store();
  assert.ok(st1.st.failSlot && st1.st.failSlot === st1.run.slot, JSON.stringify([st1.st.failSlot, st1.run.slot]));
  assert.ok(st1.st.prodAt >= st1.st.lastRun.at - 5000, 'וגם "מוצרים סונכרנו לאחרונה"');
  await ls({ brFail: 'restore', brPicks: null });
  try {
    r = await syncOneDay();
    assert.equal(r.s.st.lastRun.st, 'ok', JSON.stringify(r.s.st.lastRun));
    assert.equal(r.rep.st, 'ok'); assert.equal(r.rep.info.flags.back.code, 'branch-back'); assert.equal(r.rep.info.flags.back.br, 'יהודה הנשיא');
    assert.ok(r.s.st.lastRun.sum.sales[days[1]], 'היום נשלח');
    assert.equal(await store0(), 'נחל לכיש', 'כספית נשארה בנחל לכיש');
    // הריצה הבאה: בלי החזרה ליהודה הנשיא בהתחלה – מתחילים מנחל לכיש (המוצג), עוברים ליהודה הנשיא וחוזרים
    await ls({ brFail: null, brPicks: null });
    r = await syncOneDay();
    assert.equal(r.s.st.lastRun.st, 'ok', JSON.stringify(r.s.st.lastRun));
    assert.equal(await picks(), 'יהודה הנשיא;נחל לכיש;');
    assert.equal(await store0(), 'נחל לכיש');
    assert.equal(r.rep.info.flags.back, undefined);
  } finally { await ls({ brFail: null, store: 'יהודה הנשיא' }); }
});
// סבב בדיקה 1 (ליקוי 7): בלי בסיס השוואה אמין לא פוסלים את הסניף השני ולא מסמנים את היום כנקלט
test('סבב בדיקה 1 (ליקוי 7): פעם ראשונה על נחל לכיש בלי מכירות ובלי בסיס – היום לא נשלח ולא נחשב שנקלט (branch-unsure); עם בסיס שמור של יהודה הנשיא – נשלח', async () => {
  nlMode = 'empty';
  await sw.evaluate(() => chrome.storage.local.remove(['brRefs', 'brRef', 'salesHash']));
  await ls({ store: 'נחל לכיש', brPicks: null });
  try {
    let r = await syncOneDay();
    assert.equal(r.s.st.lastRun.code, 'branch-unsure', JSON.stringify(r.s.st.lastRun));
    assert.equal(r.sales.length, 0, 'היום לא נשלח');
    assert.ok(!r.rep.info.sales[days[1]], 'לא נחשב שנקלט – ייקלט בריצה הבאה');
    assert.equal(await store0(), 'נחל לכיש');
    await sw.evaluate(() => chrome.storage.local.set({ brRef: { bn: ['סניף א'], bk: ['1'] } })); // הבסיס הישן של יהודה הנשיא (עד 0.1.22)
    r = await syncOneDay();
    assert.equal(r.s.st.lastRun.st, 'ok', JSON.stringify(r.s.st.lastRun));
    assert.ok(r.rep.info.sales[days[1]]);
    assert.equal(r.sales.length, 1); assert.ok(r.sales[0].lines.every((l) => l.bk === '1'));
    assert.deepEqual((await store()).brRefs['יהודה הנשיא'], { bn: ['סניף א'], bk: ['1'] }, 'נשמר בסיס גם לסניף השני');
  } finally { nlMode = 'rows'; await ls({ store: 'יהודה הנשיא', brPicks: null }); }
});
// 0.1.23 (השערה לתקלה 26.11): כספית שואלת "לעבור לחנות…?" – התוסף לוחץ "אישור" רק בחלון שמזכיר חנות/סניף (branch.switch.confirm)
test('0.1.23 חלון אישור בהחלפת חנות (brFail=confirm): "אישור" נלחץ, נחל לכיש נשלח, חזרה ליהודה הנשיא', async () => {
  await ls({ brFail: 'confirm', brPicks: null, brOk: null });
  try {
    const { s } = await syncOneDay();
    assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('brOk')), 'נחל לכיש;יהודה הנשיא;');
    assert.equal(await store0(), 'יהודה הנשיא');
  } finally { await ls({ brFail: null, brOk: null, store: 'יהודה הנשיא' }); }
});
// 0.1.22 – תקלה 25.11 בכספית האמיתית: השם החדש מופיע בפקד מיד, אבל הבחירה נשמרת רק כשכספית טוענת את הדף מחדש (אחרי כמה שניות).
// עד 0.1.21 התוסף עבר למסך הדוח לפני כן → הדוח של "נחל לכיש" יצא של יהודה הנשיא (branch-same).
test('0.1.22 החלפת סניף שנשמרת רק בטעינה מחדש של כספית (brFail=lag): מחכים לטעינה → נחל לכיש נשלח, חזרה ליהודה הנשיא', async () => {
  await ls({ brFail: 'lag', brLagMs: '2500', brPicks: null });
  await sw.evaluate(async () => { await chrome.storage.local.set({ salesHash: {} }); }); // אותו יום כבר נשלח בבדיקה הקודמת – בלי זה "אותו קובץ"
  try {
    const { s, sales } = await syncOneDay();
    assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
    assert.equal(sales.length, 1);
    const bks = [...new Set(sales[0].lines.map((l) => l.bk))].sort();
    assert.equal(bks.length, 2, 'שני הסניפים נשלחו: ' + bks.join(','));
    assert.equal(await picks(), 'נחל לכיש;יהודה הנשיא;', 'בחירה אחת לכל כיוון, בלי ניסיון חוזר');
    assert.equal(await store0(), 'יהודה הנשיא');
  } finally { await ls({ brFail: null, brLagMs: null, store: 'יהודה הנשיא' }); }
});
test('0.1.22 השם מופיע בפקד אבל הבחירה לא נשמרת ואין טעינה מחדש (brFail=lost): התוסף טוען מחדש בעצמו, בוחר שוב, ואז branch-switch (לא branch-same)', async () => {
  await ls({ brFail: 'lost', brPicks: null });
  await sw.evaluate(async () => { await chrome.storage.local.set({ salesHash: {} }); }); // אותו יום כבר נשלח בבדיקה הקודמת – בלי זה "אותו קובץ"
  try {
    const { s, sales, rep } = await syncOneDay();
    assert.equal(s.st.lastRun.code, 'branch-switch', JSON.stringify(s.st.lastRun));
    assert.equal(rep.err.code, 'branch-switch');
    assert.equal(sales.length, 1); assert.ok(sales[0].lines.every((l) => l.bk === '1'), 'רק יהודה הנשיא');
    assert.equal(await picks(), 'נחל לכיש;'.repeat(4), 'שני ניסיונות בחירה בכל סבב (0.1.44: שני סבבים)');
    assert.equal(await store0(), 'יהודה הנשיא');
  } finally { await ls({ brFail: null, store: 'יהודה הנשיא' }); }
});
// 0.1.35 (תקלה 26.11–10.12 + בעל העסק 10.12): בכספית האמיתית לחיצה על אפשרות מציגה את השם אבל הרשימה נשארת פתוחה, והסניף מתחלף באמת רק כ-5 שניות
// אחרי שהבחירה ננעלה (סגירת הרשימה); טעינה מחדש לפני כן מחזירה. כספית המדומה brFail=vms (brCommitMs), vmsKey – רק Enter על האפשרות המסומנת בוחר
const boPage = () => ctx.pages().find((p) => /^https:\/\/caspit\.valu\.co\.il\/bo/.test(p.url()));
const vmsTry = async (m) => {
  const pg = boPage();
  await pg.addScriptTag({ path: path.join(__dirname, '../src/lib/selectors.js') });
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/selectors.json'), 'utf8')).branch;
  // כמו brSet: הבחירה, ואחרי רגע – סגירת הרשימה אם נשארה פתוחה (רק בשיטות החדשות; הדרך הישנה לא סגרה)
  return pg.evaluate(async ([c, mm]) => {
    const B = Object.assign({ names: c.names }, c.switch), r = await window.CxSel.branchPick(document, B, 'נחל לכיש', { m: mm, win: window, sleep: (ms) => new Promise((x) => setTimeout(x, ms)) });
    if (mm !== 'focus') { await new Promise((x) => setTimeout(x, 300)); r.ev = r.ev.concat(window.CxSel.branchClose(document, B, window).ev); }
    return r;
  }, [cfg, m]);
};
test('0.1.35 כספית המדומה (vms): הדרך הישנה (focus + click) לא ננעלת – אחרי טעינה מחדש חוזר; click (עם סגירת הרשימה) ננעל אחרי brCommitMs', async () => {
  await ls({ brFail: 'vms', brCommitMs: '1500', brPicks: null, brCommits: null, store: 'יהודה הנשיא' });
  try {
    const pg = boPage();
    assert.deepEqual(await vmsTry('focus'), { ok: true, ev: ['focus', 'click'] });
    assert.equal(await pg.evaluate(() => getComputedStyle(document.querySelector('#store-switch-field .multiselect__content-wrapper')).display), 'block', 'הרשימה נשארה פתוחה (כמו ב-brd של 27.11)');
    await new Promise((r) => setTimeout(r, 2500));
    await pg.reload(); await pg.waitForLoadState('load');
    assert.equal(await store0(), 'יהודה הנשיא', 'לא נקלט');
    assert.deepEqual(await vmsTry('click'), { ok: true, ev: ['open', 'click', 'blur'] });
    await pg.reload(); await pg.waitForLoadState('load');
    assert.equal(await store0(), 'יהודה הנשיא', 'טעינה מחדש לפני שהבחירה נשמרה – חוזר');
    assert.deepEqual(await vmsTry('click'), { ok: true, ev: ['open', 'click', 'blur'] });
    await new Promise((r) => setTimeout(r, 2500));
    await pg.reload(); await pg.waitForLoadState('load');
    assert.equal(await store0(), 'נחל לכיש', 'אחרי ההמתנה – נשאר');
  } finally { await ls({ brFail: null, brCommitMs: null, brCommits: null, store: 'יהודה הנשיא' }); }
});
for (const [bf, m] of [['vms', 'click'], ['vmsKey', 'key']]) {
  test(`0.1.35 החלפת סניף שננעלת רק בסגירת הרשימה ונשמרת ~2.5 שניות אחר כך (brFail=${bf}): ${m} → נחל לכיש נשלח, חזרה ליהודה הנשיא`, async () => {
    await ls({ brFail: bf, brCommitMs: '2500', brPicks: null, brCommits: null });
    await sw.evaluate(async () => { await chrome.storage.local.set({ salesHash: {} }); });
    try {
      const { s, sales } = await syncOneDay();
      assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
      assert.equal(sales.length, 1);
      assert.equal([...new Set(sales[0].lines.map((l) => l.bk))].length, 2, 'שני הסניפים נשלחו');
      assert.equal(await caspitPage().evaluate(() => localStorage.getItem('brCommits')), 'נחל לכיש;יהודה הנשיא;');
      assert.equal(await store0(), 'יהודה הנשיא');
    } finally { await ls({ brFail: null, brCommitMs: null, brCommits: null, store: 'יהודה הנשיא' }); }
  });
}
test('0.1.35 טעינה מחדש לפני שכספית שמרה (brCommitMs ארוך מההמתנה): branch-switch, רק יהודה הנשיא נשלח, brd עם השיטה / פתוח / ls', async () => {
  await ls({ brFail: 'vms', brCommitMs: '15000', brPicks: null, brCommits: null });
  await sw.evaluate(async () => { await chrome.storage.local.set({ salesHash: {} }); });
  try {
    const { s, sales, rep } = await syncOneDay();
    assert.equal(s.st.lastRun.code, 'branch-switch', JSON.stringify(s.st.lastRun));
    assert.equal(sales.length, 1); assert.ok(sales[0].lines.every((l) => l.bk === '1'), 'רק יהודה הנשיא');
    const brd = rep.info.flags.br.brd;
    assert.deepEqual(brd.tries.slice(0, 2).map((t) => [t.m, t.op, t.cl, t.ls, t.shown, t.rel, t.after && t.after.cur]), [['click', true, false, 'same', true, 'own', 'יהודה הנשיא'], ['key', false, undefined, 'same', true, 'own', 'יהודה הנשיא']], JSON.stringify(brd));
    assert.deepEqual(brd.tries.slice(2).map((t) => [t.m, t.rd, t.after && t.after.cur]), [['click', 2, 'יהודה הנשיא'], ['key', 2, 'יהודה הנשיא']], '0.1.44: גם הסבב השני (המתנה כפולה 6 שניות < 15) לא נשמר');
    assert.deepEqual(brd.tries[0].ev, ['open', 'click', 'blur']);
    assert.ok(brd.tries.every((t) => t.w >= 6000), 'לא טוענים מחדש לפני reloadMs');
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('brCommits')), null);
    assert.equal(await store0(), 'יהודה הנשיא');
  } finally { await ls({ brFail: null, brCommitMs: null, brCommits: null, store: 'יהודה הנשיא' }); }
});
test('0.1.44 סבב שני: כספית שומרת אחרי 5 שניות – בסבב הראשון (המתנה 3) לא נקלט, אחרי טעינה מחדש ובסבב השני (המתנה 6) נקלט: שני הסניפים נשלחו, בלי branch-switch', async () => {
  await ls({ brFail: 'vms', brCommitMs: '5000', brPicks: null, brCommits: null, store: 'יהודה הנשיא' });
  await sw.evaluate(async () => { await chrome.storage.local.set({ salesHash: {} }); });
  try {
    const { s, rep } = await syncOneDay();
    assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
    assert.equal(rep.info.flags.br, undefined, JSON.stringify(rep.info.flags));
    assert.equal(rep.info.brd, undefined);
    // לפני 0.1.44 אותו מצב נגמר ב-branch-switch. בסבב השני: או שהסניף כבר מוצג אחרי הטעינה מחדש (נשמר בינתיים), או בחירה נוספת
    assert.ok((await picks()).startsWith('נחל לכיש;נחל לכיש;'), 'שתי השיטות של הסבב הראשון: ' + (await picks()));
    assert.equal(await store0(), 'יהודה הנשיא', 'חזרה ליהודה הנשיא');
  } finally { await ls({ brFail: null, brCommitMs: null, brCommits: null, store: 'יהודה הנשיא' }); }
});
test('0.1.13 היכרות לקוחות בנחל לכיש: כישלון באמצע (אין טבלה) → חזרה ליהודה הנשיא; החזרה נכשלת → branch-restore', async () => {
  await ls({ nlHkEmpty: '1', brPicks: null });
  try {
    let r = await sw.evaluate(() => self.__cxTest.discBr());
    assert.equal(r.out.err.code, 'selector-miss', JSON.stringify(r.out)); assert.equal(r.cur, 'יהודה הנשיא');
    assert.equal(await picks(), 'נחל לכיש;יהודה הנשיא;');
    await ls({ nlHkEmpty: null, brFail: 'restore' });
    r = await sw.evaluate(() => self.__cxTest.discBr());
    assert.equal(r.out.err.code, 'branch-restore', JSON.stringify(r.out)); assert.equal(r.cur, 'נחל לכיש');
  } finally { await ls({ nlHkEmpty: null, brFail: null, store: 'יהודה הנשיא' }); }
});

// 0.1.19: העדכון השעתי שנכשל מדווח לשרת ב-poll (tf) – רק לשרת עם caps tf, ורק כשהשתנה
test('0.1.19 poll: עדכון שעתי שנכשל → tf פעם אחת; שינוי → שוב; שרת בלי tf – לא נשלח', async () => {
  const polls = () => srv.ops('poll');
  await sw.evaluate(async () => { await chrome.alarms.clear('tick'); await chrome.alarms.clear('hour'); await chrome.alarms.clear('poll'); return chrome.storage.local.remove(['caps', 'tfSent']); });
  await sw.evaluate(() => chrome.storage.local.set({ todaySt: { slot: '2026-11-24 11', st: 'fail', at: Date.now(), code: 'needs-login' } }));
  srv.caps = ['today', 'uq'];
  await sw.evaluate(() => self.__cxTest.pollOnce());
  assert.equal(polls().at(-1).tf, undefined, 'שרת בלי tf – לא נשלח');
  srv.caps = ['today', 'uq', 'tf'];
  await sw.evaluate(() => self.__cxTest.pollOnce()); // לומד את caps
  const n0 = polls().length;
  await sw.evaluate(() => self.__cxTest.pollOnce());
  const got = polls().slice(n0 - 1).map((c) => c.tf).filter(Boolean);
  assert.deepEqual(got, [{ s: '2026-11-24 11', c: 'needs-login' }], 'נשלח פעם אחת');
  await sw.evaluate(() => self.__cxTest.pollOnce());
  assert.equal(polls().at(-1).tf, undefined, 'לא נשלח שוב כשלא השתנה');
  await sw.evaluate(() => chrome.storage.local.set({ todaySt: { slot: '2026-11-24 12', st: 'ok', at: Date.now() } }));
  await sw.evaluate(() => self.__cxTest.pollOnce());
  assert.equal(polls().at(-1).tf, undefined, 'הצליח – לא מדווחים');
  await sw.evaluate(() => chrome.storage.local.set({ todaySt: { slot: '2026-11-24 13', st: 'run', at: Date.now() - 25 * 60e3 } }));
  await sw.evaluate(() => self.__cxTest.pollOnce());
  assert.deepEqual(polls().at(-1).tf, { s: '2026-11-24 13', c: 'stuck' });
  await sw.evaluate(async () => { await chrome.storage.local.remove(['todaySt', 'tfSent']); return self.__cxTest.setupAlarms(); });
  srv.caps = null;
});

test('0.1.24 (תקלה 26.11) שעתי: הסניף השני נכשל (branch-same / branch-switch) → מעלים את הסניף המוצג בלבד, ואז הכשל נרשם ב-todaySt', async () => {
  const TZ = 'Asia/Jerusalem', W = D.zonedToUtc('2026-11-18', '16:05', TZ);
  await sw.evaluate(async () => { await chrome.alarms.clear('tick'); await chrome.alarms.clear('hour'); await chrome.storage.local.set({ caps: { today: true, uq: false } }); return chrome.storage.local.remove('todaySt'); });
  nlMode = 'same';
  try {
    const parts = () => srv.ops('upload').filter((c) => c.partial);
    const n0 = parts().length;
    const r = await sw.evaluate((n) => self.__cxTest.todayTick({ now: n }), W);
    assert.equal(r.st, 'fail', JSON.stringify(r)); assert.equal(r.code, 'branch-same'); assert.equal(r.br.code, 'branch-same');
    assert.equal(parts().length, n0 + 1, 'הסניף המוצג הועלה');
    const up = parts().at(-1);
    assert.ok(up.lines.length > 0 && up.lines.every((l) => l.bk === '1'), 'רק הסניף המוצג (לפי מספר הסניף בדוח)');
    assert.equal(r.n, up.lines.length);
    assert.equal(await store0(), 'יהודה הנשיא');
    // המעבר לנחל לכיש לא נקלט (התקלה בחנות) – אותו דבר
    nlMode = 'rows'; await ls({ brFail: 'switch', brPicks: null });
    const r2 = await sw.evaluate((n) => self.__cxTest.todayTick({ now: n }), W + 3600e3);
    assert.equal(r2.st, 'fail', JSON.stringify(r2)); assert.equal(r2.code, 'branch-switch');
    assert.equal(parts().length, n0 + 2);
    assert.ok(parts().at(-1).lines.every((l) => l.bk === '1'));
  } finally { nlMode = 'rows'; await ls({ brFail: null, store: 'יהודה הנשיא' }); await sw.evaluate(async () => { await chrome.storage.local.remove(['caps', 'todaySt']); await self.__cxTest.setupAlarms(); }); }
});
test('0.1.13 (תיקון בודק) היכרות שמתחילה כשכספית בנחל לכיש: קודם חזרה ליהודה הנשיא; לא מצליח → branch-restore, בלי לקרוא אף מסך', async () => {
  await ls({ store: 'נחל לכיש', brFail: 'restore', brPicks: null });
  // הלשונית של התוסף (/bo) – לא caspitPage(), שבסוויטה המלאה עלול להיות דף הקופה מבדיקה קודמת
  for (const p of ctx.pages().filter((x) => /caspit\.valu\.co\.il\/bo/.test(x.url()))) { await p.reload(); await p.waitForLoadState('load'); }
  assert.ok(ctx.pages().some((x) => /caspit\.valu\.co\.il\/bo/.test(x.url())), 'יש לשונית /bo');
  try {
    await sw.evaluate(() => chrome.storage.local.remove(['disc', 'discSt']));
    const pop = await ctx.newPage();
    await pop.goto(`chrome-extension://${EXT_ID}/popup.html`);
    await pop.click('#disc');
    const s = await waitFor(async () => { const x = await store(); return x.discSt && x.discSt.st !== 'run' && x.disc ? x : null; }, 120e3, 'discovery');
    await pop.close();
    assert.equal(s.discSt.st, 'fail'); assert.equal(s.disc.rep.err.code, 'branch-restore', JSON.stringify(s.disc.rep.err));
    assert.deepEqual(s.disc.rep.pages, [], 'לא נקרא אף מסך');
    assert.ok((await picks()).startsWith('יהודה הנשיא;'), await picks());
  } finally {
    await ls({ brFail: null, store: 'יהודה הנשיא' });
    await waitFor(async () => !(await sw.evaluate(() => self.__cxTest.isBusy())), 300e3, 'disc end'); // שהבדיקה הבאה לא תתחיל באמצע היכרות
  }
});

test('"עדכון המחשב" (0.1.10): בקשה מהטלפון (poll uq) → בדיקת הדיסק, תשובה לשרת (ack) פעם אחת, וטעינה מחדש רק כשיש גרסה חדשה שהועתקה; upd נשלח ב-poll רק כשהשתנה', async () => {
  const mf = path.join(ext, 'manifest.json'), uf = path.join(ext, 'upd.json'), orig = fs.readFileSync(mf, 'utf8');
  const VER = JSON.parse(orig).version;
  const pollOnce = () => sw.evaluate(() => self.__cxTest.pollOnce());
  await sw.evaluate(async () => { self.__rl = 0; self.__cxTest.reload = () => { self.__rl++; }; await chrome.alarms.clear('tick'); await chrome.alarms.clear('hour'); return chrome.storage.local.remove(['updReload', 'upd', 'updSent', 'lastUq', 'caps']); });
  try {
    srv.caps = ['today', 'uq'];
    fs.writeFileSync(uf, JSON.stringify({ v: 1, at: 1763500000000, ok: true, ver: VER, err: '', fails: 0 }));
    await pollOnce(); // לומדים את היכולות
    await pollOnce(); // עכשיו נשלח upd (השתנה)
    const withUpd = srv.ops('poll').filter((p) => p.upd);
    assert.deepEqual(withUpd.at(-1).upd, { at: 1763500000000, ok: true, ver: VER, err: '', fails: 0 });
    const n0 = withUpd.length;
    await pollOnce();
    assert.equal(srv.ops('poll').filter((p) => p.upd).length, n0, 'upd לא נשלח שוב כשלא השתנה');
    // בקשה: אין גרסה חדשה בדיסק → same, בלי טעינה
    srv.uq = 'qupd0001aa'; srv.uqTook = false;
    await pollOnce();
    let ack = srv.ops('poll').filter((p) => p.ack).at(-1);
    assert.deepEqual(ack && { ack: ack.ack, res: ack.res }, { ack: 'qupd0001aa', res: { st: 'same', cur: VER, disk: VER } });
    assert.equal(await sw.evaluate(() => self.__rl), 0);
    const nAck = srv.ops('poll').filter((p) => p.ack).length;
    srv.uqTook = false; // גם אם השרת עדיין מחזיר אותה – לא עונים שוב
    await pollOnce();
    assert.equal(srv.ops('poll').filter((p) => p.ack).length, nAck);
    // גרסה חדשה בדיסק שהמשימה סיימה להעתיק → reload (updReload: הבדיקה האוטומטית של כל דקה לא מקדימה את הבקשה)
    await sw.evaluate(() => chrome.storage.local.set({ updReload: { to: '9.9.9', at: Date.now() } }));
    fs.writeFileSync(mf, orig.replace(`"version": "${VER}"`, '"version": "9.9.9"'));
    fs.writeFileSync(uf, JSON.stringify({ v: 1, at: Date.now(), ok: true, ver: '9.9.9', err: '', fails: 0 }));
    srv.uq = 'qupd0002bb'; srv.uqTook = false;
    await pollOnce();
    ack = srv.ops('poll').filter((p) => p.ack).at(-1);
    assert.equal(ack.ack, 'qupd0002bb'); assert.equal(ack.res.st, 'reload'); assert.equal(ack.res.disk, '9.9.9');
    assert.equal(await sw.evaluate(() => self.__rl), 1);
    // ההעתקה עוד לא אושרה (upd.json "copying") → copying, בלי טעינה
    fs.writeFileSync(uf, JSON.stringify({ v: 1, at: Date.now(), ok: false, ver: '', err: 'copying', fails: 0 }));
    srv.uq = 'qupd0003cc'; srv.uqTook = false;
    await pollOnce();
    assert.equal(srv.ops('poll').filter((p) => p.ack).at(-1).res.st, 'copying');
    assert.equal(await sw.evaluate(() => self.__rl), 1);
  } finally {
    fs.writeFileSync(mf, orig);
    fs.rmSync(uf, { force: true });
    srv.uq = null; srv.caps = null;
    await sw.evaluate(async () => { self.__cxTest.reload = null; await chrome.storage.local.remove(['updReload', 'upd', 'updSent', 'lastUq', 'caps']); await self.__cxTest.setupAlarms(); });
  }
});

// ---------- 0.1.14: שעות העובדים ----------
// כספית המדומה (hrsMode=grid): 5 עובדים ברשימת ag-grid וירטואלית (2 שורות בתצוגה) – 11 לא פעיל, 12 ו-15 עם שעות ביהודה הנשיא (15 רק אחרי גלילה),
// 13 עם שעות רק בנחל לכיש, 14 בלי שעות. מזהה + חודש + סניף של כל יצוא נרשמים ב-hrsX; לחיצה אסורה – ב-attHits
const HRS_NAMES = ['שפרינצק', 'רוזנצוויג', 'טננבאום', 'פרלמוטר', 'שטרנברג', '07:41', '15:58', '22:10', '06:05'];
const hrsUps = (n0) => srv.calls.slice(n0).filter((c) => c.op === 'upload' && c.kind === 'hours');
const curYm = () => { const p = D.parts(Date.now(), 'Asia/Jerusalem'); return p.y + '-' + String(p.m).padStart(2, '0'); };
// יום חול בחודש הנוכחי (הנתונים בכספית המדומה לפי החודש של עכשיו) בשעה hm
const curDay = (hm, from) => { for (let d = from || 1; d <= 28; d++) { const day = curYm() + '-' + String(d).padStart(2, '0'); if (!D.restDay(day) && !D.restDay(D.addDays(day, 1))) return D.zonedToUtc(day, hm, 'Asia/Jerusalem'); } return null; };
async function hrsOn(o) {
  srv.caps = ['hours'];
  await sw.evaluate(async () => { await chrome.alarms.clear('tick'); await chrome.alarms.clear('hour'); await chrome.alarms.clear('hrs'); await chrome.storage.local.set({ caps: { today: false, uq: false, hours: true } }); return chrome.storage.local.remove('hrsSt'); });
  if (!caspitPage()) { const pg = await ctx.newPage(); await pg.goto('https://caspit.valu.co.il/bo#/'); await pg.evaluate(() => localStorage.setItem('auth', '1')); } // הרצה חלקית של הבדיקות (בלי הבדיקות הקודמות)
  await ls(Object.assign({ auth: '1', hrsMode: 'grid', hrsX: null, attHits: null, brPicks: null }, o || {}));
}
async function hrsOff() {
  srv.caps = null;
  await ls({ hrsMode: null, hrsLink: null, hrsFmt: null, hrsFmtOne: null, hrsGone: null, hrsBackStuck: null, hrsMonthStuck: null, hrsPg: null, hrsVirt: null, hrsPgStuck: null, hrsPgBack: null, hrsPgDup: null, hrsNoCtl: null, hrsLate: null, hrsHalf: null, hrsHalfP1: null, hrsRafBg: null, hrsNoSum: null, hrsNoPrev: null, hrsPgN: null, brFail: null, store: 'יהודה הנשיא' });
  await sw.evaluate(async () => { await chrome.storage.local.remove(['caps', 'hrsSt']); await self.__cxTest.setupAlarms(); });
}
const byId = (up) => Object.fromEntries(up.emps.map((e) => [e.id, e]));
const lst0 = (x) => Object.fromEntries(Object.entries(x).filter(([k]) => !['pg', 'pgN', 'ncK', 'ce'].includes(k))); // 0.1.51: בלי האבחון החדש
test('0.1.14 שעות בסנכרון הלילי: אחרי המכירות (0.1.23: וההעלאות לכספית לפני שתיהן), שני סניפים, רק עובדים עם שעות; גלילה ברשימה; בלי לחיצות אסורות; בלי שמות בדיווח', async () => {
  await hrsOn();
  try {
    const n0 = srv.calls.length;
    const { s, rep } = await syncOneDay();
    assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
    const calls = srv.calls.slice(n0), ix = (f) => calls.findIndex(f);
    const up = hrsUps(n0).filter((u) => u.m === curYm()); // בימים 1–5 בחודש נשלח גם החודש הקודם (monthsFor)
    assert.equal(up.length, 2, JSON.stringify(up.map((u) => [u.br, u.m])));
    const iH = ix((c) => c.kind === 'hours'), iS = calls.map((c, i) => (c.op === 'upload' && c.kind === 'sales' ? i : -1)).filter((i) => i >= 0).pop(), iE = ix((c) => c.op === 'export');
    assert.ok(iE < iH && (iS === undefined || iS < iH), `סדר (0.1.23): העלאות לכספית ${iE} → מכירות ${iS} → שעות ${iH}`);
    const sl = rep.steps.map((x) => x.s); // גם כשהמכירות של היום כבר נשלחו בריצה קודמת (אותו קובץ)
    assert.ok(sl.indexOf('exportUpd') < sl.indexOf('sales') && sl.lastIndexOf('sales') < sl.indexOf('hours'), sl.join(','));
    const [yh, nl] = up;
    assert.equal(yh.br, 'יהודה הנשיא'); assert.equal(nl.br, 'נחל לכיש'); assert.equal(yh.m, curYm()); assert.equal(nl.m, curYm());
    assert.deepEqual(yh.emps.map((e) => e.id).sort(), ['12', '15'], 'רק עובדים עם שעות; 15 – אחרי גלילה; 11 (לא פעיל) ו-14 (בלי שעות) – לא');
    assert.deepEqual(nl.emps.map((e) => e.id), ['13']);
    assert.ok(up.every((u) => !('empty' in u)), 'שרת בלי caps.hours2 – בלי empty');
    const e12 = byId(yh)['12'], m = curYm();
    assert.equal(e12.nm, 'מיכל רוזנצוויג');
    assert.deepEqual(e12.rows, [{ d: m + '-01', i: '07:41', o: '15:58', b: 30, t: 467 }, { d: m + '-02', i: '22:10', o: '06:05', b: 15, t: 460, n: 1 }, { d: m + '-03', i: '07:39', o: '', b: 0 }]);
    assert.equal(typeof yh.run, 'string'); assert.equal(yh.log, rep.run, 'log = מזהה הריצה בשרת');
    const X = await caspitPage().evaluate(() => localStorage.getItem('hrsX') || '');
    for (const id of ['12', '13', '14', '15']) assert.ok(X.includes(id + '|' + m + '|יהודה הנשיא;'), 'יהודה הנשיא ' + id + ': ' + X);
    assert.ok(!/(^|;)11\|/.test(X), 'עובד לא פעיל לא נפתח: ' + X);
    assert.equal((X.match(new RegExp('\\|' + m + '\\|נחל לכיש;', 'g')) || []).length, 4);
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('attHits')), null, 'לא נלחצו "עריכה" / "עובד חדש" / "הוספת כניסה ויציאה" / "הצג רק מנהלים" / יצוא הרשימה');
    assert.equal(await store0(), 'יהודה הנשיא');
    const cut = rep.info.hrs.m.length > 1 ? 3 : 4; // בימים 1–5 העמודה הרביעית כוללת גם את שורות החודש הקודם
    assert.deepEqual(rep.info.hrs.brs.map((x) => x.slice(0, cut)), [['יהודה הנשיא', 4, 2, 4], ['נחל לכיש', 4, 1, 1]].map((x) => x.slice(0, cut)));
    const txt = JSON.stringify(rep) + JSON.stringify(s.st.lastRun);
    for (const w of HRS_NAMES) assert.ok(!txt.includes(w), 'שם / שעה בדיווח: ' + w);
  } finally { await hrsOff(); }
});
test('0.1.14 שעות כל 30 דקות (0.1.15: עד 23:00): רק החודש הנוכחי, בלי hello / report; פעם אחת בחצי שעה; לא לפני 07:00 / אחרי 23:00 / בשבת; שרת בלי caps.hours – לא; קישורים ברשימה', async () => {
  await hrsOn({ hrsLink: '1' });
  try {
    const W = curDay('08:10');
    const ht = (now) => sw.evaluate((n) => self.__cxTest.hoursTick({ now: n }), now);
    const c0 = { hello: srv.ops('hello').length, report: srv.ops('report').length, sales: srv.ops('upload').filter((c) => c.kind === 'sales').length }, n0 = srv.calls.length;
    const r = await ht(W);
    assert.equal(r && r.st, 'ok', JSON.stringify(r));
    assert.deepEqual(r.m, [curYm()]); assert.deepEqual(r.brs, [['יהודה הנשיא', 4, 2, 4], ['נחל לכיש', 4, 1, 1]]);
    assert.equal(hrsUps(n0).length, 2);
    assert.deepEqual({ hello: srv.ops('hello').length, report: srv.ops('report').length, sales: srv.ops('upload').filter((c) => c.kind === 'sales').length }, c0, 'בלי hello / report / מכירות');
    assert.equal(await ht(W + 10 * 60e3), null, 'אותה חצי שעה');
    assert.equal(await ht(W - 80 * 60e3), null, '06:50');
    assert.equal(await ht(W + 920 * 60e3), null, '23:30');
    const sat = (() => { for (let d = 1; d <= 28; d++) { const day = curYm() + '-' + String(d).padStart(2, '0'); if (new Date(day + 'T12:00:00Z').getUTCDay() === 6) return D.zonedToUtc(day, '09:00', 'Asia/Jerusalem'); } return null; })();
    assert.equal(await ht(sat), null, 'שבת');
    await sw.evaluate(async () => { const { run } = await chrome.storage.local.get('run'); await chrome.storage.local.set({ runSaved: run, run: Object.assign({}, run, { st: 'run', touchedAt: Date.now() }) }); });
    assert.equal(await ht(W + 30 * 60e3), null, 'ריצה אחרת פעילה');
    await sw.evaluate(async () => { const { runSaved } = await chrome.storage.local.get('runSaved'); await chrome.storage.local.set({ run: runSaved }); await chrome.storage.local.remove('runSaved'); });
    const n1 = srv.calls.length;
    const r2 = await ht(W + 30 * 60e3);
    assert.equal(r2 && r2.st, 'ok', JSON.stringify(r2)); assert.equal(hrsUps(n1).length, 2, 'חצי השעה הבאה');
    await sw.evaluate(() => chrome.storage.local.set({ caps: { today: false, uq: false, hours: false } }));
    assert.equal(await ht(W + 60 * 60e3), null, 'שרת בלי caps.hours');
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('attHits')), null);
    const st = await sw.evaluate(() => chrome.storage.local.get('hrsSt'));
    for (const w of HRS_NAMES) assert.ok(!JSON.stringify(st).includes(w), 'שם / שעה בחלון התוסף: ' + w);
  } finally { await hrsOff(); }
});
test('0.1.14 שעות: כישלון בנחל לכיש → יהודה הנשיא נשלח, חזרה ליהודה הנשיא, hours-branch; החזרה נכשלת (0.1.23) → branch-back: שני הסניפים נשלחו, בלי דיווח', async () => {
  await hrsOn({ hrsLink: '1', brFail: 'switch' });
  try {
    let n0 = srv.calls.length;
    let r = await sw.evaluate(() => self.__cxTest.hrsRun());
    assert.equal(r.st, 'fail', JSON.stringify(r)); assert.equal(r.code, 'hours-branch'); assert.match(r.msg, /^נחל לכיש: /);
    const up = hrsUps(n0);
    assert.equal(up.length, 1); assert.equal(up[0].br, 'יהודה הנשיא'); assert.deepEqual(up[0].emps.map((e) => e.id).sort(), ['12', '15']);
    assert.equal(await store0(), 'יהודה הנשיא');
    await ls({ brFail: 'restore', brPicks: null });
    n0 = srv.calls.length;
    r = await sw.evaluate(() => self.__cxTest.hrsRun());
    assert.equal(r.st, 'ok', JSON.stringify(r)); assert.equal(r.back && r.back.code, 'branch-back'); assert.equal(r.back.br, 'יהודה הנשיא');
    assert.deepEqual(hrsUps(n0).map((u) => u.br), ['יהודה הנשיא', 'נחל לכיש'], 'החזרה נכשלה – השעות נשלחו בכל זאת');
    assert.equal(srv.calls.slice(n0).filter((c) => c.op === 'report').length, 0, 'בלי דיווח – אזהרה בלבד');
    assert.equal(await store0(), 'נחל לכיש');
  } finally { await hrsOff(); }
});
test('0.1.14 שעות: קובץ במבנה לא מוכר → hours-format (כותרות דרך הרשימה הלבנה, בלי שמות), בלי העלאת שעות; המכירות וההעלאות לכספית נשלחו', async () => {
  await hrsOn({ hrsLink: '1', hrsFmt: 'bad' });
  try {
    const n0 = srv.calls.length;
    const { s, sales, rep } = await syncOneDay();
    assert.equal(s.st.lastRun.st, 'fail'); assert.equal(s.st.lastRun.code, 'hours-format', JSON.stringify(s.st.lastRun));
    assert.equal(hrsUps(n0).length, 0);
    assert.ok(rep.info.sales[days[1]], 'המכירות נקלטו (או שאותו קובץ כבר נשלח)'); assert.ok(Array.isArray(sales)); assert.ok(srv.calls.slice(n0).some((c) => c.op === 'export'), 'ההעלאות לכספית רצו');
    assert.equal(rep.err.code, 'hours-format');
    const f = rep.info.flags.hrs.fmt;
    assert.deepEqual(f.hdr, ['מספר', 'שם', 'ערך'], JSON.stringify(f)); assert.equal(f.hi, 1); assert.equal(f.rows, 3);
    // 0.1.35: תיאור מסונן (fmt.d) – סוג קובץ, לכל שורה סוגי תאים / אורכים / מילות כותרת מוכרות, בלי ערכים
    assert.deepEqual([f.why, f.at, f.d.file.kind, f.d.rows, f.d.cols, f.d.r.length], ['no-hdr', 0, 'csv', 3, 3, 3], JSON.stringify(f.d));
    assert.deepEqual(f.d.r[0].hw, ['שעות', 'עובד', 'דוח']); assert.deepEqual(f.d.r[2].k, ['num', 'text', 'time']);
    const txt = JSON.stringify(rep);
    for (const w of HRS_NAMES) assert.ok(!txt.includes(w), 'שם / שעה בדיווח: ' + w);
    assert.equal(await store0(), 'יהודה הנשיא');
  } finally { await hrsOff(); }
});
test('0.1.35 שעות: קובץ עם טאבים (בשורה הראשונה אין מפריד) → ניסיון נוסף עם מפריד אחר, השעות נשלחות; קובץ "אין נתונים" (עמודה אחת) → hours-format עם התאמה לרשימה הסגורה, בלי שמות / שעות', async () => {
  await hrsOn({ hrsLink: '1', hrsFmt: 'tab' });
  try {
    let n0 = srv.calls.length;
    let r = await syncOneDay();
    assert.notEqual(r.s.st.lastRun.code, 'hours-format', JSON.stringify(r.s.st.lastRun));
    assert.ok(hrsUps(n0).length >= 1, 'השעות נשלחו');
    assert.ok(hrsUps(n0).some((u) => u.emps.some((e) => e.rows && e.rows.length)), 'עם שורות');
    await ls({ hrsFmt: 'none' });
    n0 = srv.calls.length;
    r = await syncOneDay();
    assert.equal(r.s.st.lastRun.code, 'hours-format', JSON.stringify(r.s.st.lastRun));
    assert.equal(hrsUps(n0).length, 0);
    const d = r.rep.info.flags.hrs.fmt.d;
    assert.deepEqual([d.file.kind, d.cols, d.rows], ['csv', 1, 6], JSON.stringify(d));
    assert.deepEqual(d.r[4].msg, ['אין נתונים'], JSON.stringify(d.r));
    assert.deepEqual(d.r[3].k, ['empty']); assert.equal(d.r[5].dt, 1); assert.equal(d.r[5].tm, 1);
    // 0.1.42: השרת שומר מ-flags רק קוד והודעה – האבחון גם ב-info.hrs.fmt (שנשמר כמו שהוא)
    assert.deepEqual(r.rep.info.hrs.fmt, r.rep.info.flags.hrs.fmt); assert.equal(r.rep.info.hrs.err, 'hours-format');
    const txt = JSON.stringify(r.rep);
    for (const w of HRS_NAMES) assert.ok(!txt.includes(w), 'שם / שעה בדיווח: ' + w);
  } finally { await hrsOff(); }
});
test('0.1.14 שעות בימים 1–5: גם החודש הקודם (בחירה ב"בחר חודש"); בחירה שלא נקלטת → בלי החודש הקודם, pm.bad', async () => {
  await hrsOn({ hrsLink: '1' });
  try {
    const W = curDay('09:00'), p = D.parts(Date.now(), 'Asia/Jerusalem'), prev = p.m === 1 ? (p.y - 1) + '-12' : p.y + '-' + String(p.m - 1).padStart(2, '0');
    const W3 = D.zonedToUtc(curYm() + '-03', '09:00', 'Asia/Jerusalem');
    let n0 = srv.calls.length;
    let r = await sw.evaluate((n) => self.__cxTest.hrsRun({ now: n, full: true }), W3);
    assert.equal(r.st, 'ok', JSON.stringify(r)); assert.deepEqual(r.m, [prev, curYm()]); assert.deepEqual(r.pm, { ok: 1, bad: 0, none: 0, why: '' });
    let up = hrsUps(n0);
    assert.deepEqual(up.map((u) => [u.br, u.m]), [['יהודה הנשיא', prev], ['יהודה הנשיא', curYm()], ['נחל לכיש', curYm()]]);
    assert.deepEqual(up[0].emps.map((e) => [e.id, e.rows]), [['12', [{ d: prev + '-28', i: '08:00', o: '16:00', b: 30, t: 450 }]]]);
    await ls({ hrsMonthStuck: '1' });
    n0 = srv.calls.length;
    r = await sw.evaluate((n) => self.__cxTest.hrsRun({ now: n, full: true }), W3);
    assert.equal(r.pm.ok, 0); assert.ok(r.pm.bad >= 1, JSON.stringify(r));
    up = hrsUps(n0);
    assert.ok(!up.some((u) => u.m === prev), 'החודש הקודם לא נשלח');
    assert.ok(W > 0);
  } finally { await hrsOff(); }
});
test('0.1.15 שעות: עובד שכל השורות שלו נמחקו בכספית → empty (רק עם caps.hours2, רק מי שנשלח בעבר עם שורות, רק החודש הנוכחי); כל העובדים ריקים → בלי empty + אזהרה; מבנה לא מוכר בסניף → בלי העלאה ובלי empty; חזרה לחודש הנוכחי לא אושרה → בלי empty', async () => {
  await hrsOn({ hrsLink: '1' });
  try {
    srv.caps = ['hours', 'hours2'];
    await sw.evaluate(async () => { await chrome.storage.local.remove('hrsSeen'); return chrome.storage.local.set({ caps: { today: false, uq: false, hours: true, hours2: true } }); });
    const run = async (n) => { const n0 = srv.calls.length; const r = await sw.evaluate((x) => self.__cxTest.hrsRun(x ? { now: x, full: true } : undefined), n || 0); return { r, up: hrsUps(n0) }; };
    // ריצה ראשונה – 12 ו-15 נשלחים עם שורות (hrsSeen); 13 / 14 בלי שורות ביהודה הנשיא – אף פעם לא נשלחו, אין מה למחוק
    let { r, up } = await run();
    assert.equal(r.st, 'ok', JSON.stringify(r));
    assert.ok(up.every((u) => !('empty' in u)), JSON.stringify(up.map((u) => [u.br, u.empty])));
    // 12 נמחק בכספית → empty ['12'] ביהודה הנשיא בלבד
    await ls({ hrsGone: '12' });
    ({ r, up } = await run());
    assert.equal(r.st, 'ok', JSON.stringify(r)); assert.equal(r.warn, undefined);
    assert.deepEqual(up.map((u) => [u.br, u.m]), [['יהודה הנשיא', curYm()], ['נחל לכיש', curYm()]]);
    assert.deepEqual(up[0].emps.map((e) => e.id), ['15']); assert.deepEqual(up[0].empty, ['12']);
    assert.equal(up[1].empty, undefined, 'נחל לכיש – 12 לא נשלח שם עם שורות');
    // שוב – 12 כבר נמחק (לא ב-hrsSeen) → בלי empty
    ({ r, up } = await run());
    assert.equal(up[0].empty, undefined);
    // מעצור: כל העובדים ביהודה הנשיא ריקים (12 חזר, נשלח, ואז 12 ו-15 נמחקו) → בלי empty, אזהרה
    await ls({ hrsGone: null }); await run();
    await ls({ hrsGone: '12,15' });
    ({ r, up } = await run());
    assert.equal(r.warn, 'hours-empty-many', JSON.stringify(r));
    assert.ok(up.every((u) => !('empty' in u)), JSON.stringify(up.map((u) => [u.br, u.empty])));
    // יצוא במבנה לא מוכר בנחל לכיש → לנחל לכיש לא נשלח כלום
    await ls({ hrsGone: '12', hrsFmtOne: 'נחל לכיש|15' });
    ({ r, up } = await run());
    assert.equal(r.code, 'hours-format', JSON.stringify(r));
    assert.deepEqual(up.map((u) => u.br), ['יהודה הנשיא']); assert.deepEqual(up[0].empty, ['12']);
    // ימים 1–5: המעבר לחודש הקודם נקלט, החזרה לחודש הנוכחי לא (הפקד "בחר חודש" נשאר בחודש הקודם) → בלי empty לסניף, אזהרה
    await ls({ hrsFmtOne: null, hrsGone: null }); await run();
    await ls({ hrsGone: '12', hrsBackStuck: '1' });
    ({ r, up } = await run(D.zonedToUtc(curYm() + '-03', '09:00', 'Asia/Jerusalem')));
    assert.ok(up.every((u) => !('empty' in u)), 'החזרה לחודש הנוכחי לא אושרה – בלי empty: ' + JSON.stringify(up.map((u) => [u.br, u.m, u.empty])));
    assert.equal(r.warn, 'hours-empty-month', JSON.stringify(r));
    const st = JSON.stringify(await sw.evaluate(() => chrome.storage.local.get(['hrsSt', 'hrsSeen'])));
    for (const w of HRS_NAMES) assert.ok(!st.includes(w), 'שם / שעה באחסון: ' + w);
  } finally { await sw.evaluate(() => chrome.storage.local.remove('hrsSeen')); await hrsOff(); }
});

// ---------- 0.1.45: רשימת עובדים מחולקת לעמודים (כספית האמיתית 15.12: נקרא עובד אחד, paged) ----------
// כספית המדומה hrsPg=2: 4 עובדים פעילים בשני עמודים (12, 13 | 14, 15), מחלק עמודים ב-RTL; hrsVirt=1 – בכל עמוד מצוירת שורה אחת,
// והשנייה רק בגלילה של האב שגולל באמת. בלי קישורים (hrsLink) – כל עובד בלחיצה לפי row-index, גם בעמוד 2 (חזרה לרשימה ו"הבא")
test('0.1.45 שעות: רשימה מחולקת לעמודים עם שורות שלא צוירו בשני העמודים → כל העובדים בשני הסניפים; lst באבחון; רק לחיצות מותרות; בלי שמות', async () => {
  await hrsOn({ hrsPg: '2', hrsVirt: '1', hrsPgN: null });
  try {
    const n0 = srv.calls.length;
    const r = await sw.evaluate(() => self.__cxTest.hrsRun());
    assert.equal(r.st, 'ok', JSON.stringify(r));
    assert.deepEqual(r.brs, [['יהודה הנשיא', 4, 2, 4], ['נחל לכיש', 4, 1, 1]], JSON.stringify(r));
    assert.deepEqual(r.lst.map(lst0), [{ tot: 4, pages: 2, noCtl: 0, grid: 1, cnt: 3 }, { tot: 4, pages: 2, noCtl: 0, grid: 1, cnt: 3 }], JSON.stringify(r.lst));
    // 0.1.51: pg – לכל עמוד n / nc / שורת הסיכום / vr ([aria-rowcount, נסרקו, לפי גובה]); ce – תאים לא ריקים; בלי ncK (אין שורות בלי הפקד); הכול קטן מ-1500
    for (const x of r.lst) {
      assert.deepEqual(x.pg, [{ n: 2, nc: 0, first: 1, last: 2, total: 4, page: 1, pages: 2, vr: [3, 2, 2] }, { n: 2, nc: 0, first: 3, last: 4, total: 4, page: 2, pages: 2, vr: [3, 2, 2] }], JSON.stringify(x));
      assert.deepEqual(x.ce, [5, null]); assert.equal(x.ncK, undefined);
    }
    assert.ok(JSON.stringify(r.lst).length < 1500);
    const up = hrsUps(n0);
    assert.deepEqual(up.map((u) => u.br), ['יהודה הנשיא', 'נחל לכיש']);
    assert.deepEqual(up[0].emps.map((e) => e.id).sort(), ['12', '15'], '15 – בעמוד 2, בשורה שלא צוירה');
    assert.deepEqual(up[1].emps.map((e) => e.id), ['13']);
    const m = curYm(), X = await caspitPage().evaluate(() => localStorage.getItem('hrsX') || '');
    for (const br of ['יהודה הנשיא', 'נחל לכיש']) for (const id of ['12', '13', '14', '15']) assert.ok(X.includes(id + '|' + m + '|' + br + ';'), br + ' ' + id + ': ' + X);
    assert.ok(+(await caspitPage().evaluate(() => localStorage.getItem('hrsPgN'))) >= 4, 'מעבר עמודים ב"הבא"');
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('attHits')), null, 'רק "שעות לעובד", "יצוא לאקסל" של דף השעות ו"הבא"');
    assert.equal(await store0(), 'יהודה הנשיא');
    const st = JSON.stringify(await sw.evaluate(() => chrome.storage.local.get('hrsSt')));
    for (const w of HRS_NAMES) assert.ok(!st.includes(w), 'שם / שעה בחלון התוסף: ' + w);
  } finally { await hrsOff(); }
});
test('0.1.45 שעות: מגן – הרשימה נקראה חלקית ("הבא" לא מחליף עמוד) → בלי empty, אזהרה hours-empty-list, lst עם short / pe; כשהרשימה מלאה (גם עם שורה בלי "שעות לעובד") – empty נשלח', async () => {
  await hrsOn({ hrsPg: '2', hrsVirt: '1', hrsNoCtl: '14' }); // סבב בדיקה 1: שורה בלי הפקד (noCtl) נקראה – לא חסרה, ולא מסמנת short
  try {
    srv.caps = ['hours', 'hours2'];
    await sw.evaluate(async () => { await chrome.storage.local.remove('hrsSeen'); return chrome.storage.local.set({ caps: { today: false, uq: false, hours: true, hours2: true } }); });
    const run = async () => { const n0 = srv.calls.length; const r = await sw.evaluate(() => self.__cxTest.hrsRun()); return { r, up: hrsUps(n0) }; };
    let { r, up } = await run(); // 12 ו-15 נשלחים עם שורות (hrsSeen)
    assert.equal(r.st, 'ok', JSON.stringify(r));
    assert.deepEqual(lst0(r.lst[0]), { tot: 4, pages: 2, noCtl: 1, grid: 1, cnt: 3 }, JSON.stringify(r.lst)); assert.equal(r.brs[0][1], 3);
    // 0.1.51: השורה בלי "שעות לעובד" – רק "עריכה" (לא ברשימה הלבנה → button בלבד), 5 תאים לא ריקים; בעמוד שלה (השני: 12,13 | 14,15) nc 1
    assert.deepEqual([r.lst[0].ncK, r.lst[0].ce, r.lst[0].pg.map((p) => [p.n, p.nc])], [{ button: 1 }, [5, 5], [[2, 0], [1, 1]]], JSON.stringify(r.lst[0]));
    await ls({ hrsGone: '12' });
    ({ r, up } = await run());
    assert.equal(r.warn, undefined, JSON.stringify(r));
    assert.deepEqual(up[0].empty, ['12'], 'רשימה מלאה (שני העמודים) – empty כרגיל');
    await ls({ hrsGone: null }); await run();
    await ls({ hrsGone: '12', hrsPgStuck: '1' });
    ({ r, up } = await run());
    assert.equal(r.warn, 'hours-empty-list', JSON.stringify(r));
    assert.ok(up.every((u) => !('empty' in u)), JSON.stringify(up.map((u) => [u.br, u.empty])));
    assert.deepEqual(r.brs.map((x) => x.slice(0, 2)), [['יהודה הנשיא', 2], ['נחל לכיש', 2]]);
    assert.deepEqual(lst0(r.lst[0]), { tot: 4, pages: 1, noCtl: 0, grid: 1, cnt: 3, pe: 'stuck', short: 1 }, JSON.stringify(r.lst));
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('attHits')), null);
    // סבב בדיקה 1: "הבא" חוזר אחורה (העמוד התחלף, אבל לא התקדם) → back, וה-row-index חוזר על עצמו בעמוד הבא → dup; בשניהם short ובלי empty
    await ls({ hrsPgStuck: null, hrsNoCtl: null, hrsVirt: null, hrsPg: '1', hrsPgBack: '1' });
    ({ r, up } = await run());
    assert.equal(r.warn, 'hours-empty-list', JSON.stringify(r)); assert.ok(up.every((u) => !('empty' in u)));
    assert.deepEqual([r.lst[0].pe, r.lst[0].short, r.lst[0].pages, r.brs[0][1]], ['back', 1, 2, 2], JSON.stringify(r.lst));
    await ls({ hrsPgBack: null, hrsPg: '2', hrsPgDup: '1' });
    ({ r, up } = await run());
    assert.equal(r.warn, 'hours-empty-list', JSON.stringify(r)); assert.ok(up.every((u) => !('empty' in u)));
    assert.deepEqual([r.lst[0].pe, r.lst[0].short, r.lst[0].pages, r.brs[0][1]], ['dup', 1, 2, 2], JSON.stringify(r.lst));
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('attHits')), null);
  } finally { await sw.evaluate(() => chrome.storage.local.remove('hrsSeen')); await hrsOff(); }
});
// ---------- 0.1.55: שורות "חצי מצוירות" ברשימת העובדים (כספית האמיתית: 18 שורות בלי "שעות לעובד" ועם ~3 תאים, והקריאה נעצרה ב-19 מתוך 25) ----------
// כספית המדומה hrsLate=1500: כל שורה שמצוירת לראשונה – רק שם וכרטיס, בלי תא הפעולות; הכפתורים מופיעים אחרי 1.5 שניות.
// השורה נבדקת שוב (זמנית), וכשהפקד מופיע – נקראת כעובד (pg[].late). שורה שבאמת אין בה "שעות לעובד" (hrsNoCtl) – עדיין noCtl, בלי short
test('0.1.55 שעות: שורות שמצוירות בהדרגה בשני העמודים → כל העובדים נקראים (late), ושורה בלי "שעות לעובד" עדיין נספרת noCtl', async () => {
  await hrsOn({ hrsPg: '2', hrsVirt: '1', hrsLate: '1500' });
  try {
    const run = async () => { const n0 = srv.calls.length; const r = await sw.evaluate(() => self.__cxTest.hrsRun()); return { r, up: hrsUps(n0) }; };
    let { r, up } = await run();
    assert.equal(r.st, 'ok', JSON.stringify(r));
    assert.deepEqual(r.brs, [['יהודה הנשיא', 4, 2, 4], ['נחל לכיש', 4, 1, 1]], JSON.stringify(r));
    assert.deepEqual(r.lst.map(lst0), [{ tot: 4, pages: 2, noCtl: 0, grid: 1, cnt: 3 }, { tot: 4, pages: 2, noCtl: 0, grid: 1, cnt: 3 }], JSON.stringify(r.lst));
    for (const x of r.lst) {
      assert.deepEqual(x.pg.map((p) => [p.n, p.nc, p.first, p.last]), [[2, 0, 1, 2], [2, 0, 3, 4]], JSON.stringify(x));
      assert.ok(x.pg.some((p) => p.late > 0), 'שורה שנקראה קודם בלי הפקד והפקד הופיע: ' + JSON.stringify(x));
      assert.deepEqual(x.ce, [5, null]); assert.equal(x.ncK, undefined);
    }
    assert.deepEqual(up.map((u) => u.br), ['יהודה הנשיא', 'נחל לכיש']);
    assert.deepEqual(up[0].emps.map((e) => e.id).sort(), ['12', '15']);
    assert.deepEqual(up[1].emps.map((e) => e.id), ['13']);
    const m = curYm(), X = await caspitPage().evaluate(() => localStorage.getItem('hrsX') || '');
    for (const br of ['יהודה הנשיא', 'נחל לכיש']) for (const id of ['12', '13', '14', '15']) assert.ok(X.includes(id + '|' + m + '|' + br + ';'), br + ' ' + id + ': ' + X);
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('attHits')), null, 'רק "שעות לעובד", "יצוא לאקסל" של דף השעות ו"הבא"');
    // שורה שבאמת אין בה "שעות לעובד" (14, בעמוד השני) – אחרי ההמתנה noCtl; הרשימה לא חלקית
    await ls({ hrsNoCtl: '14', hrsX: null });
    ({ r, up } = await run());
    assert.equal(r.st, 'ok', JSON.stringify(r));
    assert.deepEqual(lst0(r.lst[0]), { tot: 4, pages: 2, noCtl: 1, grid: 1, cnt: 3 }, JSON.stringify(r.lst)); assert.equal(r.brs[0][1], 3);
    assert.deepEqual([r.lst[0].ncK, r.lst[0].ce, r.lst[0].pg.map((p) => [p.n, p.nc])], [{ button: 1 }, [5, 5], [[2, 0], [1, 1]]], JSON.stringify(r.lst[0]));
    const st = JSON.stringify(await sw.evaluate(() => chrome.storage.local.get('hrsSt'))) + JSON.stringify(r.lst);
    for (const w of HRS_NAMES) assert.ok(!st.includes(w), 'שם / שעה בחלון התוסף / באבחון: ' + w);
  } finally { await sw.evaluate(() => chrome.storage.local.remove('hrsSeen')); await hrsOff(); }
});
// 0.1.55 סבב בדיקה 1: hrsHalf=<מזהים> – השורות נשארות "חצי מצוירות" (ag-grid שלא מסיים לצייר, למשל לשונית ברקע): לא noCtl ולא מוכרעות (nh),
// הרשימה short ו-empty לא נשלח; הזמן מוגבל. עמוד אחד עם 3 שורות כאלה – תקציב ההמתנה לעמוד (10 שניות) נגמר, והשלישית לא מוכרעת מיד (לא noCtl)
test('0.1.55 שעות: שורה שנשארת "חצי מצוירת" → nh ו-short, בלי empty, בזמן מוגבל; גם כשתקציב ההמתנה לעמוד נגמר', async () => {
  await hrsOn({ hrsPg: '2', hrsVirt: '1' });
  try {
    srv.caps = ['hours', 'hours2'];
    await sw.evaluate(async () => { await chrome.storage.local.remove('hrsSeen'); return chrome.storage.local.set({ caps: { today: false, uq: false, hours: true, hours2: true } }); });
    const run = async () => { const n0 = srv.calls.length, t0 = Date.now(); const r = await sw.evaluate(() => self.__cxTest.hrsRun()); return { r, up: hrsUps(n0), ms: Date.now() - t0 }; };
    let { r, up, ms } = await run(); // 12 ו-15 נשלחים עם שורות (hrsSeen)
    assert.equal(r.st, 'ok', JSON.stringify(r)); assert.equal(r.lst[0].short, undefined, JSON.stringify(r.lst));
    const ms0 = ms;
    await ls({ hrsGone: '12', hrsHalf: '14' }); // 12 מועמד ל-empty; 14 (עמוד 2) לא מסיים להצטייר
    ({ r, up, ms } = await run());
    assert.equal(r.warn, 'hours-empty-list', JSON.stringify(r));
    assert.ok(up.every((u) => !('empty' in u)), JSON.stringify(up.map((u) => [u.br, u.empty])));
    assert.deepEqual(lst0(r.lst[0]), { tot: 4, pages: 2, noCtl: 0, grid: 1, cnt: 3, short: 1, nh: 1 }, JSON.stringify(r.lst));
    assert.deepEqual(r.lst[0].pg.map((p) => [p.n, p.nc, p.nh || 0]), [[2, 0, 0], [1, 0, 1]], JSON.stringify(r.lst[0]));
    // 0.1.57: בעמוד האחרון עם שורה לא מוכרעת – הלוך-חזור ("הקודם" ו"הבא") וקריאה נוספת; השורה נשארת לא מוכרעת
    assert.deepEqual(r.lst[0].pg.map((p) => [p.rr, p.nh0]), [[undefined, undefined], [1, 1]], JSON.stringify(r.lst[0]));
    assert.equal(r.lst[0].ncK, undefined, 'שורה לא מוכרעת – לא באבחון השורות בלי הפקד');
    assert.ok(ms < ms0 + 60e3, `זמן מוגבל: ${ms} מול ${ms0}`);
    await ls({ hrsPg: '4', hrsHalf: '12,13,14' }); // עמוד אחד: 3 שורות "חצי מצוירות" (5 שניות לכל אחת > 10 שניות לעמוד)
    ({ r, up, ms } = await run());
    assert.ok(up.every((u) => !('empty' in u)), JSON.stringify(up.map((u) => [u.br, u.empty])));
    assert.deepEqual([r.lst[0].noCtl, r.lst[0].nh, r.lst[0].short, r.lst[0].pg.map((p) => [p.n, p.nc, p.nh])], [0, 3, 1, [[1, 0, 3]]], JSON.stringify(r.lst[0]));
    assert.equal(r.lst[0].pg[0].rr, undefined, '0.1.57: רשימה של עמוד אחד – בלי הלוך-חזור');
    assert.ok(ms < ms0 + 60e3, `זמן מוגבל: ${ms} מול ${ms0}`);
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('attHits')), null);
  } finally { await sw.evaluate(() => chrome.storage.local.remove('hrsSeen')); await hrsOff(); }
});
// 0.1.57 (כספית האמיתית, סנכרון ידני על 0.1.55: עמוד 1 – n:1, nh:18, ועמוד 2 נקרא במלואו): כספית המדומה hrsHalfP1=<מזהים> – השורות "חצי מצוירות"
// בעמוד 1 עד שהעמוד צויר מחדש דרך מחלק העמודים. עמוד עם nh > 0 וכשיש עמוד נוסף – "הבא" ו"הקודם" (רק מחלק העמודים) וקריאה נוספת: כל העובדים, בלי short
test('0.1.57 שעות: עמוד 1 "חצי מצויר" עד ציור מחדש → הלוך-חזור במחלק העמודים וקריאה חוזרת: כל העובדים, בלי short, pg[0].rr / nh0; רק לחיצות מותרות', async () => {
  await hrsOn({ hrsPg: '2', hrsVirt: '1', hrsHalfP1: '12,13' });
  try {
    srv.caps = ['hours', 'hours2'];
    await sw.evaluate(async () => { await chrome.storage.local.remove('hrsSeen'); return chrome.storage.local.set({ caps: { today: false, uq: false, hours: true, hours2: true } }); });
    const n0 = srv.calls.length;
    const r = await sw.evaluate(() => self.__cxTest.hrsRun());
    assert.equal(r.st, 'ok', JSON.stringify(r)); assert.equal(r.warn, undefined, JSON.stringify(r));
    assert.deepEqual(r.brs.map((x) => x.slice(0, 2)), [['יהודה הנשיא', 4], ['נחל לכיש', 4]], JSON.stringify(r));
    for (const x of r.lst) {
      assert.deepEqual(lst0(x), { tot: 4, pages: 2, noCtl: 0, grid: 1, cnt: 3 }, JSON.stringify(r.lst));
      assert.deepEqual(x.pg.map((p) => [p.n, p.nc, p.nh || 0, p.first, p.last]), [[2, 0, 0, 1, 2], [2, 0, 0, 3, 4]], JSON.stringify(x));
      assert.equal(x.pg[1].rr, undefined);
    }
    assert.deepEqual([r.lst[0].pg[0].rr, r.lst[0].pg[0].nh0], [1, 2], JSON.stringify(r.lst[0]));
    const up = hrsUps(n0);
    assert.deepEqual(up.map((u) => u.br), ['יהודה הנשיא', 'נחל לכיש']);
    assert.deepEqual(up[0].emps.map((e) => e.id).sort(), ['12', '15']);
    assert.deepEqual(up[1].emps.map((e) => e.id), ['13']);
    const m = curYm(), X = await caspitPage().evaluate(() => localStorage.getItem('hrsX') || '');
    for (const br of ['יהודה הנשיא', 'נחל לכיש']) for (const id of ['12', '13', '14', '15']) assert.ok(X.includes(id + '|' + m + '|' + br + ';'), br + ' ' + id + ': ' + X);
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('attHits')), null, 'רק "שעות לעובד", "יצוא לאקסל" של דף השעות ומחלק העמודים');
    assert.equal(await store0(), 'יהודה הנשיא');
    const st = JSON.stringify(await sw.evaluate(() => chrome.storage.local.get('hrsSt'))) + JSON.stringify(r.lst);
    for (const w of HRS_NAMES) assert.ok(!st.includes(w), 'שם / שעה בחלון התוסף / באבחון: ' + w);
    assert.ok(!/kN[ch]/.test(st), 'מספרי השורות למיזוג לא יוצאים');
  } finally { await sw.evaluate(() => chrome.storage.local.remove('hrsSeen')); await hrsOff(); }
});
// 0.1.58 (כספית האמיתית 0.1.57: עמוד 1 – n:1, nh:18, עמוד 2 – n:0, nh:14): כספית המדומה hrsRafBg=1 – לשונית "מוסתרת" (document.hidden) ו-rAF המקורי
// מוקפא; התאים של רשימת העובדים נוצרים רק דרך rAF. בלי הציור ברקע (hours.bgPaint:false) – שורות לא מוכרעות (nh, short); עם הציור ברקע – כל העובדים,
// vis { h:1, raf:0, sh:1, n>0 }, ובסוף ה-rAF של הדף חוזר להיות המקורי (גם window.__cxBgP.on = 0)
test('0.1.58 שעות: לשונית ברקע ו-rAF מוקפא – בלי הציור ברקע nh ו-short; עם הציור ברקע כל העובדים, vis, והמקור מוחזר', async () => {
  await hrsOn({ hrsPg: '2', hrsVirt: '1', hrsRafBg: '1' });
  const bgSet = (v) => sw.evaluate(async (x) => { const S = await self.__cxTest.sel(); if (x == null) delete S.hours.bgPaint; else S.hours.bgPaint = x; }, v);
  const pagesSt = () => Promise.all(ctx.pages().filter((p) => p.url().startsWith('https://caspit.valu.co.il/')).map((p) => p.evaluate(() => ({ s: !!window.__cxBgP, on: window.__cxBgP ? window.__cxBgP.on : null, orig: window.requestAnimationFrame === window.rafNative, nat: typeof window.rafNative === 'function', fz: window.rafFrozen, hid: document.hidden }))));
  try {
    const m = curYm();
    // (1) בלי הציור ברקע: התאים לא מצוירים – שורות לא מוכרעות (nh), הרשימה short, בלי vis
    await bgSet(false);
    await caspitPage().reload(); await ls({ hrsX: null }); // בהרצה המלאה בדיקות קודמות משאירות את __cxBgP בדף (CI 50084131529) – מתחילים מדף נקי
    let n0 = srv.calls.length, r = await sw.evaluate(() => self.__cxTest.hrsRun());
    assert.ok(r.lst && r.lst.length, JSON.stringify(r));
    const L0 = r.lst[0];
    assert.equal(L0.short, 1, JSON.stringify(L0)); assert.ok(L0.nh > 0, JSON.stringify(L0));
    assert.ok(L0.pg[0].nh > 0 && L0.pg[0].n === 1, JSON.stringify(L0.pg)); // כמו כספית האמיתית 0.1.57: עמוד 1 – n:1
    assert.equal(r.vis, undefined, JSON.stringify(r.vis));
    assert.ok(hrsUps(n0).every((u) => !('empty' in u)));
    // בהרצה המלאה לשוניות של בדיקות קודמות יכולות להחזיק תחליף כבוי (on:0) או דף שנטען בלי rafNative – הבדיקה: אין תחליף פעיל, ו-rAF הוא המקורי איפה שיש מקור
    const P0 = await pagesSt();
    assert.ok(P0.every((x) => !(x.s && x.on) && (!x.nat || x.orig)), 'בלי התקנה: ' + JSON.stringify(P0));
    // (2) עם הציור ברקע: כל העובדים בשני הסניפים, בלי nh ו-short; vis – הלשונית מוסתרת, rAF המקורי לא רץ, התחליף הותקן והריץ callbacks
    await bgSet(null);
    await caspitPage().reload(); await ls({ hrsX: null });
    n0 = srv.calls.length; r = await sw.evaluate(() => self.__cxTest.hrsRun());
    assert.equal(r.st, 'ok', JSON.stringify(r)); assert.equal(r.warn, undefined, JSON.stringify(r));
    assert.deepEqual(r.brs.map((x) => x.slice(0, 2)), [['יהודה הנשיא', 4], ['נחל לכיש', 4]], JSON.stringify(r));
    for (const x of r.lst) {
      assert.deepEqual([x.short, x.nh || 0, x.noCtl, x.tot, x.pages], [undefined, 0, 0, 4, 2], JSON.stringify(x));
      assert.deepEqual(x.pg.map((p) => [p.n, p.nc, p.nh || 0]), [[2, 0, 0], [2, 0, 0]], JSON.stringify(x));
    }
    assert.deepEqual([r.vis.h, r.vis.raf, r.vis.sh], [1, 0, 1], JSON.stringify(r.vis));
    assert.ok(Number.isInteger(r.vis.n) && r.vis.n > 0, JSON.stringify(r.vis));
    assert.ok(Object.values(r.vis).every((v) => typeof v === 'number'), 'vis – מספרים בלבד');
    const up = hrsUps(n0);
    assert.deepEqual(up.map((u) => u.br), ['יהודה הנשיא', 'נחל לכיש']);
    assert.deepEqual(up[0].emps.map((e) => e.id).sort(), ['12', '15']);
    assert.deepEqual(up[1].emps.map((e) => e.id), ['13']);
    const X = await caspitPage().evaluate(() => localStorage.getItem('hrsX') || '');
    for (const id of ['12', '13', '14', '15']) assert.ok(X.includes(id + '|' + m + '|יהודה הנשיא;'), id + ': ' + X);
    // (3) המקור מוחזר בסוף הקריאה: בכל לשונית של כספית – rAF הוא המקורי (של הדף), והתחליף כבוי (הלשונית נטענת מחדש בכל עובד – לכן גם (4))
    const P = await pagesSt();
    assert.ok(P.every((x) => (!x.nat || x.orig) && (!x.s || x.on === 0)) && P.some((x) => x.nat && x.orig), JSON.stringify(P)); // הלשונית של הרובוט נטענת מחדש – לכן לא דורשים __cxBgP
    // (4) ישירות בלשונית של הרובוט: התקנה (rAF המקורי לא רץ תוך שנייה), התקנה שנייה לא מתקינה שוב, callback רץ עם performance.now(), והחזרת המקור
    const Q = await sw.evaluate(async () => {
      const { tab } = await chrome.storage.session.get('tab'), T = self.__cxTest.bgPaintT;
      const q = (func) => chrome.scripting.executeScript({ target: { tabId: tab }, world: 'MAIN', func }).then((x) => x[0].result);
      const st = () => q(() => ({ orig: window.requestAnimationFrame === window.rafNative, same: window.requestAnimationFrame === window.__w1, on: window.__cxBgP ? window.__cxBgP.on : null, n: window.__cxBgP ? window.__cxBgP.n : null }));
      const a = await T.on(tab);
      await q(() => { window.__w1 = window.requestAnimationFrame; });
      const s1 = await st(), b = await T.on(tab), s2 = await st();
      const ran = await q(() => new Promise((res) => { const t0 = performance.now(); let k = 0; const f = (ts) => { if (typeof ts !== 'number' || ts < t0) return res(0); if (++k < 5) window.requestAnimationFrame(f); else res(k); }; window.requestAnimationFrame(f); setTimeout(() => res(-1), 5000); }));
      const cx = await q(() => { let hit = 0; const i = window.requestAnimationFrame(() => { hit = 1; }); window.cancelAnimationFrame(i); return new Promise((res) => setTimeout(() => res(hit), 1200)); });
      const c = await T.off(tab), s3 = await st();
      return { a, b, s1, s2, ran, cx, c, s3 };
    });
    assert.deepEqual([Q.a.h, Q.a.raf, Q.a.on, Q.s1.orig, Q.s1.on], [1, 0, 1, false, 1], JSON.stringify(Q));
    assert.deepEqual([Q.b.g, Q.b.raf, Q.b.on, Q.s2.same], [Q.a.g, null, 1, true], 'התקנה שנייה – אותו תחליף: ' + JSON.stringify(Q));
    assert.equal(Q.ran, 5, 'callbacks רצים ברקע, עם performance.now(): ' + JSON.stringify(Q));
    assert.equal(Q.cx, 0, 'cancelAnimationFrame מבטל: ' + JSON.stringify(Q));
    assert.deepEqual([Q.c.g, Q.c.n >= 5, Q.s3.orig, Q.s3.on], [Q.a.g, true, true, 0], 'המקור מוחזר: ' + JSON.stringify(Q));
    const st = JSON.stringify(await sw.evaluate(() => chrome.storage.local.get('hrsSt')));
    for (const w of HRS_NAMES) assert.ok(!st.includes(w), 'שם / שעה בחלון התוסף / באבחון: ' + w);
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('attHits')), null);
  } finally { await bgSet(null); await sw.evaluate(() => chrome.storage.local.remove('hrsSeen')); await hrsOff(); }
});
// 0.1.57 סבב בדיקה 1: אימות החזרה לאותו עמוד – בלי שורת סיכום (hrsNoSum) לפי השורה הראשונה (k0 + t0); השורה הראשונה השתנתה → pe 'rr', short,
// והלחיצות מתחילות מטעינה של הרשימה. "הקודם" לא מזוהה (hrsNoPrev) → נשארים בעמוד הבא וקוראים אותו בלי לחיצה נוספת (at:'next')
test('0.1.57 (סבב בדיקה 1) שעות: הלוך-חזור בלי שורת סיכום – אימות לפי השורה הראשונה; אימות שנכשל → pe rr ו-short; "הקודם" לא מזוהה → העמוד הבא בלי דילוג', async () => {
  await hrsOn({ hrsPg: '2', hrsNoSum: '1', hrsHalfP1: '13' });
  try {
    const m = curYm();
    const run = async () => { await caspitPage().reload(); await ls({ hrsX: null }); const n0 = srv.calls.length; const r = await sw.evaluate(() => self.__cxTest.hrsRun()); return { r, up: hrsUps(n0), X: await caspitPage().evaluate(() => localStorage.getItem('hrsX') || '') }; };
    // (1) בלי שורת סיכום, השורה הראשונה (12) לא משתנה – החזרה מאומתת, 13 נקרא בקריאה החוזרת
    let { r, up, X } = await run();
    assert.equal(r.st, 'ok', JSON.stringify(r));
    let L = r.lst[0];
    assert.deepEqual([L.pages, L.short, L.nh, L.pe, L.tot], [2, undefined, undefined, undefined, null], JSON.stringify(L));
    assert.deepEqual(L.pg.map((p) => [p.n, p.nc, p.nh || 0, p.rr, p.nh0]), [[2, 0, 0, 1, 1], [2, 0, 0, undefined, undefined]], JSON.stringify(L));
    assert.deepEqual(up[0].emps.map((e) => e.id).sort(), ['12', '15']);
    for (const id of ['12', '13', '14', '15']) assert.ok(X.includes(id + '|' + m + '|יהודה הנשיא;'), id + ': ' + X);
    // (2) השורה הראשונה (12) "חצי מצוירת" – אחרי החזרה הטקסט שלה שונה, ואין דרך לוודא שזה אותו עמוד → בלי מיזוג, pe 'rr', short, בלי עמוד 2;
    // הלחיצות מתחילות מטעינה של הרשימה (13 נמצא ונלחץ)
    await ls({ hrsHalfP1: '12' });
    ({ r, up, X } = await run());
    L = r.lst[0];
    assert.deepEqual([L.pages, L.short, L.nh, L.pe], [1, 1, 1, 'rr'], JSON.stringify(L));
    assert.deepEqual(L.pg.map((p) => [p.n, p.nc, p.nh || 0, p.rr]), [[1, 0, 1, undefined]], JSON.stringify(L));
    assert.ok(X.includes('13|' + m + '|יהודה הנשיא;'), X);
    for (const id of ['12', '14', '15']) assert.ok(!X.includes(id + '|' + m + '|יהודה הנשיא;'), id + ': ' + X);
    assert.ok(up.every((u) => !('empty' in u)));
    // (3) עם שורת סיכום, "הקודם" לא מזוהה: "הבא" נלחץ, "הקודם" לא – העמוד הבא נקרא בלי לחיצה נוספת; עמוד 1 נשאר nh (short), בלי דילוג ובלי כפילות
    await ls({ hrsNoSum: null, hrsNoPrev: '1' });
    ({ r, up, X } = await run());
    L = r.lst[0];
    assert.deepEqual([L.pages, L.short, L.nh, L.pe], [2, 1, 1, undefined], JSON.stringify(L));
    assert.deepEqual(L.pg.map((p) => [p.n, p.nc, p.nh || 0, p.first, p.last, p.rr]), [[1, 0, 1, 1, 2, undefined], [2, 0, 0, 3, 4, undefined]], JSON.stringify(L));
    for (const id of ['13', '14', '15']) assert.ok(X.includes(id + '|' + m + '|יהודה הנשיא;'), id + ': ' + X);
    assert.ok(!X.includes('12|' + m + '|יהודה הנשיא;'), X);
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('attHits')), null);
  } finally { await hrsOff(); }
});
test('0.1.45 שעות: המעבר לנחל לכיש לא נקלט → אבחון בחירת הסניף (brd) גם ב-flags.hrs, ו-info.brd לא null', async () => {
  await hrsOn({ hrsLink: '1', brFail: 'switch' });
  try {
    const r = await syncOneDay();
    const h = r.rep.info.flags.hrs;
    assert.equal(h && h.code, 'hours-branch', JSON.stringify(h));
    assert.ok(h.brd && h.brd.want === 'נחל לכיש' && Array.isArray(h.brd.tries), JSON.stringify(h.brd));
    assert.ok(r.rep.info.brd && r.rep.info.brd.want === 'נחל לכיש', 'info.brd');
    const h2 = await sw.evaluate(() => self.__cxTest.hrsRun()); // השעתי: brd גם ב-hrsSt
    assert.equal(h2.code, 'hours-branch'); assert.ok(h2.brd && h2.brd.want === 'נחל לכיש', JSON.stringify(h2));
    assert.equal(await store0(), 'יהודה הנשיא');
  } finally { await hrsOff(); }
});
// ---------- 0.1.51: החלפת סניף דרך positive.bo.store_id (שיטה 'ls') ----------
// כספית המדומה brFail=lost: בחירה בלחיצה / במקלדת לא נשמרת (בשני הכיוונים). brById=1: הסניף המוצג נקבע לפי positive.bo.store_id
const LS_KEYS = ['positive.bo.store_id', 'Service.AutoEmployeeStore', 'brById'];
const lsVals = () => caspitPage().evaluate((K) => Object.fromEntries(K.map((k) => [k, localStorage.getItem(k)])), LS_KEYS);
const brIdsSet = (o) => sw.evaluate(async (x) => { await chrome.storage.local.remove(['brIds', 'brIdsAt']); if (x) await chrome.storage.local.set({ brIds: x }); }, o || null);
const AUTO_EMP = '{"name":"ישראל ישראלי","tz":"012345678"}';
test('0.1.51 שעות: הבחירה בלחיצה לא נשמרת, אבל כתיבה ל-positive.bo.store_id ואז טעינה מחדש מחליפה; אותם עובדים כמו ביהודה הנשיא → לא נשלח (ls.same); עובדים שונים → שעות משני הסניפים; החזרה דרך brLsUndo; brIds נלמד; מפתח אחר לא נגע', async () => {
  await hrsOn({ hrsLink: '1', brFail: 'lost', brById: '1', 'positive.bo.store_id': '1', 'Service.AutoEmployeeStore': AUTO_EMP });
  try {
    await brIdsSet({ 'נחל לכיש': 2 }); // נלמד בעבר, כשעבדו בנחל לכיש; יהודה הנשיא – נלמד עכשיו (brNow)
    // (א) סבב בדיקה 1: רשימת העובדים בנחל לכיש זהה לזו של יהודה הנשיא → אולי רק השם הוחלף: לא שולחים את נחל לכיש
    let n0 = srv.calls.length;
    let r = await sw.evaluate(() => self.__cxTest.hrsRun());
    assert.equal(r.code, 'hours-branch', JSON.stringify(r));
    assert.deepEqual(r.brd.ls, { ok: 1, same: 1 }, JSON.stringify(r.brd));
    assert.deepEqual(hrsUps(n0).map((u) => u.br), ['יהודה הנשיא'].concat(r.m.length > 1 ? ['יהודה הנשיא'] : []));
    assert.equal(r.lsUndo, 1, 'החזרה לסניף המקורי דרך brLsUndo');
    assert.deepEqual(await lsVals(), { 'positive.bo.store_id': '1', 'Service.AutoEmployeeStore': AUTO_EMP, brById: '1' });
    assert.equal(await sw.evaluate(async () => (await chrome.storage.local.get('brLsUndo')).brLsUndo), undefined);
    // (ב) עובדים שונים (hrsBrDiff: בנחל לכיש בלי 14) → נשלח
    await ls({ hrsBrDiff: '1', brPicks: null });
    n0 = srv.calls.length;
    r = await sw.evaluate(() => self.__cxTest.hrsRun());
    assert.equal(r.st, 'ok', JSON.stringify(r));
    assert.deepEqual(r.brs.map((x) => x.slice(0, 3)), [['יהודה הנשיא', 4, 2], ['נחל לכיש', 3, 1]], JSON.stringify(r));
    assert.deepEqual(r.brIds, { 'יהודה הנשיא': 1, 'נחל לכיש': 2 });
    assert.equal(r.back, undefined, JSON.stringify(r.back)); assert.equal(r.lsUndo, 1);
    assert.deepEqual([...new Set(hrsUps(n0).map((u) => u.br))], ['יהודה הנשיא', 'נחל לכיש']);
    const m = curYm(), X = await caspitPage().evaluate(() => localStorage.getItem('hrsX') || '');
    assert.ok(X.includes('13|' + m + '|נחל לכיש;'), X);
    assert.deepEqual(await lsVals(), { 'positive.bo.store_id': '1', 'Service.AutoEmployeeStore': AUTO_EMP, brById: '1' }, 'חזרה ליהודה הנשיא; Service.AutoEmployeeStore לא השתנה');
    assert.equal(await sw.evaluate(async () => (await chrome.storage.local.get('brLsUndo')).brLsUndo), undefined, 'הרשומה נמחקה בחזרה');
    assert.equal(await store0(), 'יהודה הנשיא', 'store לא נכתב (הבחירה בלחיצה לא נשמרה)');
    assert.ok((await picks()).includes('נחל לכיש;'), 'השיטות הרגילות נוסו קודם');
    const st = await sw.evaluate(() => chrome.storage.local.get(['brIds', 'brIdsAt']));
    assert.deepEqual(st.brIds, { 'יהודה הנשיא': 1, 'נחל לכיש': 2 }); assert.ok(st.brIdsAt['יהודה הנשיא'] > 0, JSON.stringify(st));
    const txt = JSON.stringify(r);
    for (const w of ['ישראל', '012345678']) assert.ok(!txt.includes(w), 'ערך האחסון נחשף: ' + w);
  } finally { await brIdsSet(); await ls({ brById: null, hrsBrDiff: null, 'positive.bo.store_id': null, 'Service.AutoEmployeeStore': null }); await sw.evaluate(() => chrome.storage.local.remove('brLsUndo')); await hrsOff(); }
});
test('0.1.51 (סבב בדיקה 1) wrong-page באמצע מעבר ls → הרשומה brLsUndo נשארת; בכניסה הבאה (brNow) הערך מוחזר, טעינה מחדש, והרשומה נמחקת', async () => {
  await hrsOn({ hrsLink: '1', brFail: 'lost', brById: '1', 'positive.bo.store_id': '1', brLsOff: '2' });
  try {
    await brIdsSet({ 'נחל לכיש': 2 });
    const r = await sw.evaluate(() => self.__cxTest.hrsRun());
    assert.equal(r.code, 'wrong-page', JSON.stringify(r));
    const u = await sw.evaluate(async () => (await chrome.storage.local.get('brLsUndo')).brLsUndo);
    assert.deepEqual([u && u.prev, u && u.id], ['1', 2], JSON.stringify(u));
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('positive.bo.store_id')), '2', 'הכתיבה נשארה (הלשונית עברה לקופה)');
    await caspitPage().evaluate(() => localStorage.removeItem('brLsOff'));
    const b = await sw.evaluate(() => self.__cxTest.brNow());
    assert.deepEqual(b, { cur: 'יהודה הנשיא', undo: 1 });
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('positive.bo.store_id')), '1');
    assert.equal(await sw.evaluate(async () => (await chrome.storage.local.get('brLsUndo')).brLsUndo), undefined);
    assert.deepEqual(await sw.evaluate(() => self.__cxTest.brNow()), { cur: 'יהודה הנשיא', undo: 0 }, 'אין מה להחזיר');
  } finally {
    await brIdsSet(); await sw.evaluate(() => chrome.storage.local.remove('brLsUndo'));
    await caspitPage().evaluate(() => { for (const k of ['brLsOff', 'brById', 'positive.bo.store_id']) localStorage.removeItem(k); });
    await hrsOff();
  }
});
test('0.1.51 שעות: הערך של נחל לכיש לא ידוע → לא נכתב כלום, השגיאה הרגילה (brd.ls why unk, sv0/sv1); הכתיבה לא עוזרת → הערך הקודם מוחזר, השגיאה הרגילה (brd.ls tried 1, ok 0, rb 1)', async () => {
  await hrsOn({ hrsLink: '1', brFail: 'lost', 'positive.bo.store_id': '1', 'Service.AutoEmployeeStore': AUTO_EMP });
  try {
    await brIdsSet();
    let r = await sw.evaluate(() => self.__cxTest.hrsRun());
    assert.equal(r.code, 'hours-branch', JSON.stringify(r));
    assert.deepEqual(r.brd.ls, { tried: 0, why: 'unk' }, JSON.stringify(r.brd));
    assert.ok([r.brd.sv0, r.brd.sv1].every((v) => Array.isArray(v) && v.some((x) => x.k === 'positive.bo.store_id' && x.v === 1) && v.some((x) => x.k === 'Service.AutoEmployeeStore' && x.t === 'json' && !('v' in x))), JSON.stringify([r.brd.sv0, r.brd.sv1]));
    assert.deepEqual(r.brIds, { 'יהודה הנשיא': 1 });
    assert.deepEqual(await lsVals(), { 'positive.bo.store_id': '1', 'Service.AutoEmployeeStore': AUTO_EMP, brById: null }, 'לא נכתב כלום');
    // brById כבוי: הכתיבה לא מחליפה סניף → מחזירים '1'
    await brIdsSet({ 'יהודה הנשיא': 1, 'נחל לכיש': 2 });
    r = await sw.evaluate(() => self.__cxTest.hrsRun());
    assert.equal(r.code, 'hours-branch', JSON.stringify(r));
    assert.deepEqual(r.brd.ls, { tried: 1, ok: 0, rb: 1, cur: 'יהודה הנשיא' }, JSON.stringify(r.brd));
    assert.deepEqual(await lsVals(), { 'positive.bo.store_id': '1', 'Service.AutoEmployeeStore': AUTO_EMP, brById: null }, 'הערך הקודם הוחזר');
    assert.equal(await sw.evaluate(async () => (await chrome.storage.local.get('brLsUndo')).brLsUndo), undefined, 'הוחזר – הרשומה נמחקה');
    assert.equal(await store0(), 'יהודה הנשיא');
    assert.ok(!JSON.stringify(r).includes('012345678'));
  } finally { await brIdsSet(); await ls({ 'positive.bo.store_id': null, 'Service.AutoEmployeeStore': null }); await hrsOff(); }
});

// ---------- 0.1.21: יתרות הקפה (hkSnap) ----------
// כספית המדומה (hkXlsx=1): "יצוא לאקסל" ב-#/hakafa-customers מחזיר xlsx עם 22 עמודות (fixtures/data.js hkXlsx); כל יצוא נרשם ב-hkXs לפי הסניף
const hkUps = (n0) => srv.calls.slice(n0).filter((c) => c.op === 'hkSnap');
async function hkOn(mode, ms) {
  if (!caspitPage()) { const pg = await ctx.newPage(); await pg.goto('https://caspit.valu.co.il/bo#/'); await pg.evaluate(() => localStorage.setItem('auth', '1')); }
  await ls({ auth: '1', hkXlsx: mode, hkXs: null, hkX: null, attHits: null, store: 'נחל לכיש' }); // מתחילים כשכספית בנחל לכיש (0.1.23: בלי החלפה – היתרות בסניף שמוצג, והמכירות חוזרות אליו)
  for (const p of ctx.pages().filter((x) => /caspit\.valu\.co\.il\/bo/.test(x.url()))) { await p.reload(); await p.waitForLoadState('load'); } // הסניף שבמסך = הסניף שבנתונים
  await sw.evaluate(async (w) => { const S = await self.__cxTest.sel(); S.hkSync = true; if (w) S.flows.hkSnap[1].ms = w; }, ms || 0);
}
async function hkOff() {
  await ls({ hkXlsx: null, hkXs: null, store: 'יהודה הנשיא' });
  await sw.evaluate(async () => { const S = await self.__cxTest.sel(); S.hkSync = false; S.flows.hkSnap[1].ms = 30000; });
}
test('0.1.21 יתרות הקפה בריצה הלילית: hkSnap פעם אחת (0.1.27: מכל הסניפים, החל מהסניף שמוצג, איחוד וסכום יתרות), רק xc/tz/name/ph/addr/bal (באגורות), בלי עמודות אחרות; הריצה הצליחה', async () => {
  await hkOn('1');
  try {
    const n0 = srv.calls.length;
    const { s, rep } = await syncOneDay();
    assert.equal(s.st.lastRun.st, 'ok', JSON.stringify(s.st.lastRun));
    const up = hkUps(n0);
    assert.equal(up.length, 1, 'שליחה אחת מאוחדת (לא לכל סניף)');
    const b = up[0];
    assert.deepEqual(Object.keys(b).sort(), ['day', 'op', 'rows', 'run', 'ver'], JSON.stringify(Object.keys(b)));
    assert.match(b.run, /^[A-Za-z0-9_-]{8,40}$/); assert.ok([today, D.dayStr(Date.now(), 'Asia/Jerusalem')].includes(b.day), b.day); // ריצה שחוצה חצות (שעון העסק)
    assert.deepEqual(b.rows, fx.HK_WANT.map((r) => Object.assign({}, r, { bal: r.bal * 2 })), 'אותה רשימה בשני הסניפים → חוב אחד = סכום היתרות');
    const txt = JSON.stringify(srv.calls.slice(n0)) + JSON.stringify(s.st.lastRun);
    for (const w of fx.HK_SECRETS) assert.ok(!txt.includes(w), 'עמודה שאסור לשלוח: ' + w);
    assert.ok(!JSON.stringify(rep).includes('ברקוביץ'), 'בדיווח – רק מספרים');
    assert.deepEqual([rep.info.hk.n, rep.info.hk.skip, rep.info.hk.bad], [3, 4, 0], JSON.stringify(rep.info.hk));
    assert.ok(!rep.info.flags.hk);
    const sl = rep.steps.map((x) => x.s);
    assert.ok(sl.indexOf('exportUpd') < sl.indexOf('hours') && sl.indexOf('hours') < sl.indexOf('hk'), sl.join(',')); // 0.1.23: ההעלאות לכספית ראשונות
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('hkXs')), 'נחל לכיש;יהודה הנשיא;', 'יצוא בכל סניף פעם אחת, קודם בסניף שמוצג');
    assert.equal(await store0(), 'נחל לכיש', 'חזרה לסניף שהיה מוצג בתחילת הריצה');
    assert.equal(await caspitPage().evaluate(() => localStorage.getItem('attHits')), null, 'בלי "לקוח חדש" / "טעינת לקוחות" / "עריכה"');
  } finally { await hkOff(); }
});
test('0.1.21 יתרות הקפה: אין כפתור יצוא → hk-export בנפרד; המכירות וההעלאות לכספית נשלחו והריצה הצליחה; קובץ במבנה לא מוכר → hk-format', async () => {
  await hkOn('none', 3000);
  try {
    const n0 = srv.calls.length;
    const { s, rep } = await syncOneDay();
    assert.equal(s.st.lastRun.st, 'ok', 'כישלון היתרות לא מכשיל את הריצה: ' + JSON.stringify(s.st.lastRun));
    assert.equal(hkUps(n0).length, 0);
    assert.equal(rep.st, 'ok'); assert.equal(rep.info.flags.hk.code, 'hk-export', JSON.stringify(rep.info.flags));
    assert.equal(rep.info.hk.err, 'hk-export');
    assert.equal(s.st.lastRun.sum.flags.hk.code, 'hk-export', 'מסומן בנפרד בסיכום הריצה');
    assert.ok(rep.info.sales[days[1]], 'המכירות נקלטו (או שאותו קובץ כבר נשלח)');
    assert.ok(srv.calls.slice(n0).some((c) => c.op === 'export'), 'ההעלאות לכספית רצו');
    assert.equal(await store0(), 'נחל לכיש', '0.1.23: חזרה לסניף שהיה מוצג');
    await ls({ hkXlsx: 'bad' });
    const n1 = srv.calls.length;
    const r2 = await syncOneDay();
    assert.equal(r2.s.st.lastRun.st, 'ok');
    assert.equal(hkUps(n1).length, 0);
    const f = r2.rep.info.flags.hk;
    assert.equal(f.code, 'hk-format'); assert.equal(f.fmt.hi, 0); assert.equal(f.fmt.rows, 2); assert.equal(f.fmt.why, 'hdr');
    assert.deepEqual([f.fmt.d.file.kind, f.fmt.d.rows, f.fmt.d.r.length], ['xlsx', 2, 2], JSON.stringify(f.fmt.d)); // 0.1.35: תיאור מסונן
    assert.ok(!JSON.stringify(r2.rep).includes('ברקוביץ'), 'בלי שמות באבחון');
    // 0.1.35: כישלון החלפת הסניף בזמן היתרות → hk-branch (עד 0.1.34 דווח בטעות hk-format)
    await ls({ hkXlsx: '1', brFail: 'restore' });
    const r3 = await syncOneDay();
    const f3 = r3.rep.info.flags.hk;
    assert.equal(f3.code, 'hk-branch', JSON.stringify(f3)); assert.match(f3.msg, /branch-switch/); assert.equal(f3.fmt, undefined);
    assert.ok(f3.brd && f3.brd.want === 'יהודה הנשיא', 'אבחון הפקד גם כאן');
    await ls({ brFail: null });
  } finally { await hkOff(); }
});

// 0.1.23 – מוצרים כל 30 דקות (prodTick): בלי hello / מכירות / שעות, בלי שום החלפת סניף
test('0.1.23 מוצרים כל 30 דקות: cfg → קטלוג → preview → apply → פריטים חדשים / מחירים / עדכוני פריטים → report prod; בלי hello / מכירות; בלי החלפת סניף (גם בנחל לכיש); פעם אחת בחצי שעה; לא לפני 07:00 / בשבת / בריצה פעילה; שרת בלי prod30 – לא', async () => {
  srv.caps = ['prod30', 'upf']; srv.exportN = { new: 1, price: 2, upd: 1 };
  await sw.evaluate(async () => { await chrome.alarms.clear('tick'); await chrome.alarms.clear('hour'); await chrome.alarms.clear('hrs'); await chrome.storage.local.set({ caps: { prod30: true, upf: true } }); return chrome.storage.local.remove('prodSt'); });
  await ls({ store: 'נחל לכיש', brPicks: null });
  try {
    const W = curDay('08:10');
    const pt = (now) => sw.evaluate((n) => self.__cxTest.prodTick({ now: n }), now);
    const n0 = srv.calls.length, i0 = imports.length;
    const r = await pt(W);
    assert.equal(r && r.st, 'ok', JSON.stringify(r));
    const calls = srv.calls.slice(n0), ops = calls.map((c) => c.op + (c.kind ? ':' + c.kind : ''));
    const seq = ['cfg', 'upload', 'preview', 'apply', 'export:new', 'export:price', 'export:upd', 'report:prod'];
    let k = 0; for (const o of ops) if (o === seq[k]) k++;
    assert.equal(k, seq.length, 'סדר: ' + ops.join(','));
    assert.ok(!ops.some((o) => o === 'hello' || o === 'upload:sales' || o === 'upload:hours' || o === 'report:run'), ops.join(','));
    const rp = calls.find((c) => c.op === 'report');
    assert.deepEqual([rp.st, rp.n.up, rp.n.pr, rp.n.nw], ['ok', 1, 2, 1]);
    assert.equal(calls.find((c) => c.op === 'export' && c.kind === 'upd').max, 5, 'updMax מ-cfg');
    // 0.1.24: עדכוני הפריטים נטענים בסוג הייבוא "עדכון פריטים" (importUpd), לא כ"פריטים חדשים"
    const im = imports.slice(i0).filter((b) => b.name.startsWith('lp-upd-')); // new / price – אולי כבר נטענו היום באותו קובץ (impHash)
    assert.deepEqual(im.map((b) => b.type), ['upd'], JSON.stringify(imports.slice(i0).map((b) => [b.name, b.type])));
    assert.match(im[0].text, /^\ufeff?קוד פריט,שם פריט,/, 'הקובץ מהשרת כמו שהוא'); // ה-BOM נבלע בקריאת הקובץ בדף
    assert.equal(await picks(), '', 'בלי שום בחירת סניף');
    assert.equal(await store0(), 'נחל לכיש');
    assert.ok((await store()).st.prodAt >= r.at - 1000, 'מוצרים סונכרנו לאחרונה');
    assert.equal(await pt(W + 10 * 60e3), null, 'אותה חצי שעה');
    assert.equal(await pt(W - 80 * 60e3), null, '06:50');
    const sat = (() => { for (let d = 1; d <= 28; d++) { const day = curYm() + '-' + String(d).padStart(2, '0'); if (new Date(day + 'T12:00:00Z').getUTCDay() === 6) return D.zonedToUtc(day, '09:00', 'Asia/Jerusalem'); } return null; })();
    assert.equal(await pt(sat), null, 'שבת');
    await sw.evaluate(async () => { const { run } = await chrome.storage.local.get('run'); await chrome.storage.local.set({ runSaved: run, run: Object.assign({}, run, { st: 'run', touchedAt: Date.now() }) }); });
    assert.equal(await pt(W + 30 * 60e3), null, 'ריצה אחרת פעילה');
    await sw.evaluate(async () => { const { runSaved } = await chrome.storage.local.get('runSaved'); await chrome.storage.local.set({ run: runSaved }); await chrome.storage.local.remove('runSaved'); });
    // עדכוני פריטים מעל המגבלה – לא נשלחים לכספית, הריצה "נכשלה" עם limit, המחירים נשלחו
    srv.updMax = 1; srv.exportN.upd = 2;
    const n1 = srv.calls.length;
    const r2 = await pt(W + 30 * 60e3);
    assert.equal(r2.st, 'fail', JSON.stringify(r2)); assert.equal(r2.code, 'limit');
    assert.ok(srv.calls.slice(n1).some((c) => c.op === 'export' && c.kind === 'price'));
    assert.equal(srv.calls.slice(n1).filter((c) => c.op === 'report').at(-1).c, 'limit');
    srv.exportN.upd = 1;
    // 0.1.24 (סבב בדיקה 1): updMax 0 = כבוי – בלי export upd ובלי limit
    srv.updMax = 0;
    const n0b = srv.calls.length;
    const r0 = await pt(W + 60 * 60e3);
    assert.equal(r0 && r0.st, 'ok', JSON.stringify(r0));
    assert.ok(!srv.calls.slice(n0b).some((c) => c.op === 'export' && c.kind === 'upd'), 'updMax 0 – בלי export upd');
    srv.updMax = null;
    // 0.1.24 (סבב בדיקה 1): קובץ upd שהכותרת שלו לא HDR_UPD – לא נטען לכספית, flag upd-format (המחירים נשלחו)
    srv.updBad = true;
    const n2 = srv.calls.length, i2 = imports.length;
    const r3 = await pt(W + 90 * 60e3);
    assert.deepEqual([r3.st, r3.code], ['fail', 'upd-format'], JSON.stringify(r3));
    assert.ok(srv.calls.slice(n2).some((c) => c.op === 'export' && c.kind === 'upd'));
    assert.ok(!imports.slice(i2).some((b) => b.name.startsWith('lp-upd-')), 'לא נטען');
    srv.updBad = false;
    // שרת בלי upf – לא מבקשים upd בכלל
    await sw.evaluate(() => chrome.storage.local.set({ caps: { prod30: true, upf: false } }));
    const n3 = srv.calls.length;
    const r4 = await pt(W + 120 * 60e3);
    assert.equal(r4 && r4.st, 'ok', JSON.stringify(r4));
    assert.ok(!srv.calls.slice(n3).some((c) => c.op === 'export' && c.kind === 'upd'), 'בלי upf – בלי export upd');
    await sw.evaluate(() => chrome.storage.local.set({ caps: { prod30: false } }));
    assert.equal(await pt(W + 150 * 60e3), null, 'שרת בלי prod30');
  } finally {
    srv.caps = null; srv.exportN = { new: 1, price: 2 }; srv.updMax = null; srv.updBad = false;
    await ls({ store: 'יהודה הנשיא', brPicks: null });
    await sw.evaluate(async () => { await chrome.storage.local.remove(['caps', 'prodSt']); await self.__cxTest.setupAlarms(); });
  }
});
test('ניתוק: הקוד נמחק', async () => {
  const pg = await ctx.newPage();
  await pg.goto(`chrome-extension://${EXT_ID}/options.html`);
  pg.on('dialog', (d) => d.accept());
  await pg.click('#disconnect');
  await pg.waitForFunction(() => document.getElementById('msg').textContent.includes('נותק'));
  assert.equal((await store()).token, undefined);
  await pg.close();
});
