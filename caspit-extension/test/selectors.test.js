'use strict';
// מריץ צעדי המסך בדפדפן אמיתי (Chromium של Playwright) על דף בדיקה
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const SRC = fs.readFileSync(path.join(__dirname, '../src/lib/selectors.js'), 'utf8');
const SEL = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/selectors.json'), 'utf8'));
const SEL_DENY = require('../src/lib/selectors.js').DENY_HE;
const HTML = `<!doctype html><html dir="rtl"><body>
<nav><span>ממשקים</span><div id="sub" hidden><a href="#/rep">דוח מכירות לפריטים</a></div></nav>
<div class="menu"><div><button id="exp1">ייצוא לאקסל</button></div><button style="display:none">ייצוא לאקסל נסתר</button></div>
<button aria-label="סגור חלון">x</button>
<select id="kind"><option value="">בחר</option><option value="1">טעינת פריטים חדשים</option><option value="2">עדכון מחיר לצרכן ו/או מחיר עלות לפריטים</option></select>
<div id="dd" role="combobox">בחר סוג</div><ul id="opts" hidden><li role="option">אפשרות א</li><li role="option">אפשרות ב</li></ul>
<table><tr><td><a href="#/cust/7">ישראל ישראלי</a></td></tr></table>
<input type="date" id="from"><input type="text" id="to" placeholder="עד תאריך">
<input type="file" id="f"><button id="go">טען קובץ</button><div id="res" role="alert"></div>
<form><input name="user" value="owner1"><input type="password" name="pw" value="secret1"></form>
<script>
window.ev=[];
document.querySelector('nav span').onclick=()=>{document.getElementById('sub').hidden=false};
document.getElementById('exp1').onclick=()=>ev.push('exp');
document.getElementById('dd').onclick=()=>{document.getElementById('opts').hidden=false};
document.querySelectorAll('#opts li').forEach(li=>li.onclick=()=>ev.push('opt:'+li.textContent));
document.getElementById('kind').addEventListener('change',e=>ev.push('kind:'+e.target.value));
['from','to'].forEach(id=>document.getElementById(id).addEventListener('change',e=>ev.push(id+':'+e.target.value)));
document.getElementById('f').addEventListener('change',async e=>{const f=e.target.files[0];ev.push('file:'+f.name+':'+(await f.text()))});
document.getElementById('go').onclick=()=>{ev.push('go');setTimeout(()=>{document.getElementById('res').textContent='הטעינה הסתיימה: 2 פריטים נטענו'},200)};
</script></body></html>`;

let browser, page;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
  page = await browser.newPage();
});
test.after(async () => { await browser.close(); });
test.beforeEach(async () => { await page.setContent(HTML); await page.addScriptTag({ content: SRC }); });
const run = (steps, extra) => page.evaluate(([s, x]) => window.CxSel.runSteps(s, Object.assign({ doc: document, win: window, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 30))) }, x)), [steps, extra || {}]);
const ev = () => page.evaluate(() => window.ev);

test('find: טקסט מדויק, הרכיב הקטן ביותר, בלי רכיבים נסתרים, aria', async () => {
  const r = await page.evaluate(() => {
    const S = window.CxSel;
    return [S.find(document, { text: 'ייצוא לאקסל' }).id, S.find(document, { textAny: ['לא קיים', 'ייצוא'] }).id, S.find(document, { text: 'ייצוא לאקסל נסתר' }), S.find(document, { aria: 'סגור' }).tagName, S.find(document, { css: 'input', nth: 1 }).id];
  });
  assert.deepEqual(r, ['exp1', 'exp1', null, 'BUTTON', 'to']);
});

test('ייבוא: בחירת אפשרות לפי הטקסט, קובץ דרך DataTransfer, לחיצה, קריאת התוצאה', async () => {
  // הזרימה האמיתית (#job_type) נבדקת ב-e2e; כאן – אותם סוגי צעדים על <select> רגיל
  const flow = [{ op: 'select', t: { css: '#kind' }, option: 'עדכון מחיר לצרכן ו/או מחיר עלות לפריטים' }, { op: 'setFile', t: { css: 'input[type=file]' }, file: 'csv' },
    { op: 'click', t: { text: 'טען קובץ' }, submit: true, wait: 300 }, { op: 'waitFor', t: { textAny: ['הסתיימה'] }, ms: 5000 }, { op: 'text', t: { css: '[role=alert]' }, optional: true }];
  const r = await run(flow, { files: { csv: { name: 'p.csv', mime: 'text/csv', b64: Buffer.from('קוד,מחיר\n1,2\n').toString('base64') } } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.match(r.text, /הסתיימה/);
  const e = await ev();
  assert.ok(e.includes('kind:2'), e.join('|'));
  assert.ok(e.includes('go'));
  assert.ok(e.some((x) => x === 'file:p.csv:קוד,מחיר\n1,2\n'), e.join('|'));
  const r2 = await run([{ op: 'select', t: { css: '#kind' }, option: 'טעינת פריטים חדשים' }]);
  assert.equal(r2.ok, true);
  assert.ok((await ev()).includes('kind:1'));
});

test('רשימה נפתחת שאינה select, תפריט ממשקים, תאריכים', async () => {
  const r = await run([
    { op: 'select', t: { css: '#dd' }, option: 'אפשרות ב' },
    { op: 'click', t: { text: 'ממשקים' } },
    { op: 'waitFor', t: { text: 'דוח מכירות לפריטים' }, ms: 2000 },
    { op: 'setDate', t: { css: '#from' }, value: '{day}' },
    { op: 'setDate', t: { css: '#to' }, value: '{day}' },
  ], { vars: { day: '2026-11-17' } });
  assert.equal(r.ok, true, JSON.stringify(r));
  const e = await ev();
  assert.ok(e.includes('opt:אפשרות ב'));
  assert.ok(e.includes('from:2026-11-17'));
  assert.ok(e.includes('to:17/11/2026'));
});

test('רכיב חסר → miss עם מספר הצעד; nav משנה את ה-hash; צעד לא מוכר נדחה', async () => {
  const r = await run([{ op: 'nav', hash: '#/catalogs', ms: 10 }, { op: 'click', t: { text: 'כפתור שלא קיים' }, ms: 300 }, { op: 'click', t: { text: 'ממשקים' } }]);
  assert.equal(r.ok, false);
  assert.equal(r.miss, 1);
  assert.equal(await page.evaluate(() => location.hash), '#/catalogs');
  assert.ok(!(await ev()).length);
  const bad = await run([{ op: 'eval', code: 'alert(1)' }]);
  assert.equal(bad.ok, false);
  assert.equal(bad.steps[0].err, 'bad-op');
  const badHash = await run([{ op: 'nav', hash: 'javascript:alert(1)' }]);
  assert.equal(badHash.steps[0].err, 'bad-hash');
});

test('מצב היכרות (probe): לא לוחץ על submit ולא משנה שדות; לוחץ רק על safe; מדווח מה נמצא', async () => {
  const r = await run([
    { op: 'click', t: { text: 'ממשקים' }, safe: true },
    { op: 'select', t: { css: '#kind' }, option: 'טעינת פריטים חדשים' },
    { op: 'setDate', t: { css: '#from' }, value: '2026-11-17' },
    { op: 'click', t: { text: 'טען קובץ' }, submit: true, safe: true },
    { op: 'click', t: { text: 'לא קיים' }, ms: 200 },
    { op: 'click', t: { text: 'ייצוא לאקסל' }, safe: true },
  ], { probe: true });
  assert.deepEqual(r.steps.map((s) => s.found), [true, true, true, true, false, true]);
  assert.deepEqual(r.steps.map((s) => s.done), [true, false, false, false, false, true]);
  assert.equal(r.miss, 4);
  assert.deepEqual(await ev(), ['exp']);
  assert.equal(await page.evaluate(() => document.getElementById('kind').value), '');
});

test('לעולם לא נוגע בשדה סיסמה', async () => {
  const r = await run([{ op: 'setDate', t: { css: 'input[type=password]' }, value: '2026-11-17' }]);
  assert.equal(r.ok, false);
  assert.equal(r.steps[0].err, 'password-field');
  assert.equal(await page.evaluate(() => document.querySelector('[name=pw]').value), 'secret1');
});

test('guard: דף שאינו המשרד האחורי (/bo) – אף צעד לא מבוצע, wrong', async () => {
  const r = await page.evaluate(async () => { window.ev.length = 0; return window.CxSel.runSteps([{ op: 'click', t: { text: 'ייצוא לאקסל' }, safe: true }], { doc: document, win: window, guard: { origin: 'https://caspit.valu.co.il', path: '/bo' }, sleep: () => Promise.resolve() }); });
  assert.equal(r.ok, false); assert.equal(r.wrong, true); assert.equal(r.steps[0].err, 'wrong-page');
  assert.deepEqual(await page.evaluate(() => window.ev), [], 'לא נלחץ כלום');
  assert.equal(await page.evaluate(() => window.CxSel.onPath({ location: { origin: 'https://caspit.valu.co.il', pathname: '/bo' } }, { origin: 'https://caspit.valu.co.il', path: '/bo' })), true);
  assert.equal(await page.evaluate(() => window.CxSel.onPath({ location: { origin: 'https://caspit.valu.co.il', pathname: '/csv-imports' } }, { origin: 'https://caspit.valu.co.il', path: '/bo' })), false);
  assert.equal(await page.evaluate(() => window.CxSel.onPath({ location: { origin: 'https://caspit.valu.co.il', pathname: '/bogus' } }, { origin: 'https://caspit.valu.co.il', path: '/bo' })), false);
});

test('monthYear: עברית, אנגלית, מספרים', async () => {
  const r = await page.evaluate(() => [window.CxSel.monthYear('נובמבר 2026'), window.CxSel.monthYear('January 2027'), window.CxSel.monthYear('3/2026'), window.CxSel.monthYear('xx'), window.CxSel.monthYear('נוב 2026'), window.CxSel.monthYear('דצמ׳ 2026'), window.CxSel.monthYear('\u200fינו 2027'), window.CxSel.monthYear('מאי 2026'), window.CxSel.monthYear('Nov 2026')]);
  assert.deepEqual(r, [{ y: 2026, m: 10 }, { y: 2027, m: 0 }, { y: 2026, m: 2 }, null, { y: 2026, m: 10 }, { y: 2026, m: 11 }, { y: 2027, m: 0 }, { y: 2026, m: 4 }, { y: 2026, m: 10 }]);
});

test('controls: בלי ערכים ובלי שדות סיסמה; isLogin מזהה שדה סיסמה', async () => {
  const c = await page.evaluate(() => window.CxSel.controls(document));
  const s = JSON.stringify(c);
  assert.ok(!s.includes('owner1') && !s.includes('secret1'));
  assert.ok(!c.some((x) => x.type === 'password'));
  assert.ok(c.find((x) => x.tag === 'select').options.includes('טעינת פריטים חדשים'));
  assert.ok(c.find((x) => x.text === 'ייצוא לאקסל'));
  assert.ok(!s.includes('ישראל ישראלי') && c.some((x) => x.inData), 'טקסט בתוך טבלה (שמות) לא נאסף');
  assert.equal(await page.evaluate(() => window.CxSel.isLogin(document, window, {})), true);
  // שדה סיסמה בתוך המערכת המחוברת (יש תפריט "ממשקים") – לא דף התחברות
  assert.equal(await page.evaluate(() => window.CxSel.isLogin(document, window, { shell: { text: 'ממשקים' } })), false);
  assert.equal(await page.evaluate(() => { location.hash = '#/login'; return window.CxSel.isLogin(document, window, { hash: ['#/login'], shell: { text: 'ממשקים' } }); }), true);
  await page.evaluate(() => { location.hash = ''; });
  await page.evaluate(() => document.querySelector('form').remove());
  assert.equal(await page.evaluate(() => window.CxSel.isLogin(document, window, { hash: ['#/login'] })), false);
});

test('selectors.json: דפי ההיכרות – זרימות קיימות; עובדים לקריאה בלבד; שעות לעובד – זרימה בטוחה שרצה רק בהיכרות', () => {
  for (const pg of SEL.disc) if (pg.flow) assert.ok(Array.isArray(SEL.flows[pg.flow]), pg.name);
  const emp = SEL.disc.find((p) => p.name === 'employees');
  assert.ok(emp);
  assert.equal(emp.flow, undefined); assert.equal(emp.peek, undefined); assert.equal(emp.hash, '#/employees'); assert.equal(emp.btn, true);
  for (const n of ['hours', 'on-shift', 'attendance']) assert.ok(!SEL.disc.some((p) => p.name === n), n);
  const eh = SEL.disc.find((p) => p.name === 'emp-hours');
  assert.equal(eh.flow, 'empHours'); assert.equal(eh.priv, true);
  const F = SEL.flows.empHours;
  assert.equal(F[0].op, 'nav'); assert.equal(F[0].hash, '#/employees');
  // אסור ללחוץ: עריכה, עובד חדש, הוספת כניסה ויציאה; "יצוא לאקסל" רק בדף השעות (at) ורק אחרי שהגענו אליו (stop)
  const words = JSON.stringify(F.filter((x) => x.op === 'click').map((x) => x.t));
  for (const w of ['עריכה', 'עובד חדש', 'הוספת כניסה ויציאה', 'הצג רק מנהלים']) assert.ok(!words.includes(w), w);
  assert.ok(F.every((x) => x.op !== 'click' || (x.safe && !x.submit)));
  const xl = F.find((x) => x.capture);
  assert.equal(xl.at, '#/employee-time-tracks/'); assert.equal(xl, F[F.length - 1]);
  assert.ok(F.find((x) => x.op === 'waitFor' && JSON.stringify(x.t).includes('הוספת כניסה ויציאה')).stop);
  // פרטיות: לא מחכים על הכותרת עם שם העובד
  assert.ok(!JSON.stringify(F).includes('דוח שעות עובד'));
  assert.equal(SEL.v, 17); // 0.1.35: החלפת סניף (methods / commitMs); 0.1.33: ערכי המבצעים (promos vals); 0.1.31: העברת מבצעים לכספית; 0.1.21: hkSnap; 0.1.24: importUpd; 0.1.28: טופסי המבצע (promos form); 0.1.29: פרטי טופסי המבצע; 0.1.30: סוגי המבצע ומבנה המבצע הקיים
});

test('selectors.json v9 (0.1.14): זרימות השעות – רק קריאה; לא לוחצים "עריכה" / "עובד חדש" / "הוספת כניסה ויציאה" / "הצג רק מנהלים" / יצוא של הרשימה', () => {
  const L = SEL.flows.hrsList, G = SEL.flows.hrsPage, X = SEL.flows.hrsExport;
  assert.deepEqual(L.map((x) => x.op), ['nav', 'waitFor', 'click']); assert.equal(L[0].hash, '#/employees');
  assert.equal(L[2].check, true); assert.match(JSON.stringify(L[2].t), /הצג רק עובדים פעילים/);
  const all = [...L, ...G, ...X];
  const words = JSON.stringify(all.filter((x) => x.op === 'click').map((x) => x.t));
  for (const w of ['עריכה', 'עובד חדש', 'הוספת כניסה ויציאה', 'הצג רק מנהלים']) assert.ok(!words.includes(w), w);
  assert.ok(all.every((x) => x.op !== 'click' || (x.safe && !x.submit)), 'כל לחיצה safe (רצות במצב probe – denied)');
  assert.ok(G.every((x) => x.op === 'waitFor' && x.stop && x.at === '#/employee-time-tracks/'));
  assert.deepEqual(X.map((x) => [x.op, x.at, !!x.capture, !!x.stop]), [['click', '#/employee-time-tracks/', true, true]], '"יצוא לאקסל" רק בדף השעות');
  assert.ok(!JSON.stringify(all).includes('דוח שעות עובד'));
  assert.ok(SEL.hours.max > 0 && SEL.hours.max <= 500);
  // denied לא חוסם את מה שצריך ללחוץ
  const S = require('../src/lib/selectors.js');
  const fake = (t) => ({ innerText: t, textContent: t, getAttribute: () => null });
  for (const t of ['שעות לעובד', 'יצוא לאקסל', 'הצג רק עובדים פעילים']) assert.equal(S.denied(fake(t)), false, t);
  for (const t of ['עריכה', 'עובד חדש', 'הוספת כניסה ויציאה']) assert.equal(S.denied(fake(t)), true, t);
});

test('selectors.json v6: לקוחות הקפה – 8 מסכים priv בכתובת ישירה; hkExport לוחץ רק "יצוא לאקסל"; הפקת חשבוניות מרכזות – בלי זרימה', () => {
  const H = ['#/hakafa-customers', '#/hakafa-reports', '#/hakafa-customer-reports', '#/customer-sales-report', '#/total-sales-per-customer', '#/hakafa_monthly_charge_customers', '#/merakez_invoices', '#/customer-shipments', '#/total-sales-all-customers'];
  const P = SEL.disc.filter((p) => /^hk-/.test(p.name));
  assert.deepEqual(P.map((p) => p.hash), H);
  assert.ok(P.every((p) => p.priv === true && !p.peek && (!p.flow || p.flow === 'hkExport' || (p.flow === 'hkDocs' && p.docs === true))));
  // 0.1.13: מסמכי ההקפה – hkDocs (טווח תאריכים ב-vdp-datepicker, "הצג" / "חפש" בלבד, יצוא אם יש); בלי בחירת לקוח
  assert.deepEqual(P.filter((p) => p.flow === 'hkDocs').map((p) => p.hash), ['#/customer-sales-report', '#/total-sales-per-customer', '#/merakez_invoices', '#/customer-shipments', '#/total-sales-all-customers']);
  const K = SEL.flows.hkDocs;
  assert.deepEqual(K.map((x) => x.op), ['setDate', 'setDate', 'click', 'click']);
  assert.ok(K.every((x) => x.safe && !x.submit));
  assert.ok(K.filter((x) => x.op === 'setDate').every((x) => x.t.css === '.vdp-datepicker input' && !x.t.alt), 'תאריכים רק דרך vdp-datepicker');
  assert.deepEqual(K[2].t.textAny, ['הצג', 'חפש', 'חיפוש']); assert.ok(K[2].optional && !K[2].capture);
  assert.ok(K[3].capture && K[3].at === '{hash}');
  assert.ok(!JSON.stringify(K).includes('לקוח'), 'לא בוחרים לקוח');
  assert.equal(P.find((p) => p.hash === '#/hakafa_monthly_charge_customers').flow, undefined);
  const F = SEL.flows.hkExport;
  assert.equal(F.length, 1); assert.equal(F[0].op, 'click'); assert.equal(F[0].at, '{hash}'); assert.ok(F[0].capture && F[0].safe && F[0].stop && !F[0].submit);
  assert.ok(F[0].t.textAny.every((x) => /^(ייצוא|יצוא) ל-?(אקסל|Excel)$/.test(x)), JSON.stringify(F[0].t));
  // כל צעד click בכל הזרימות לא מכוון לכפתור עם מילה אסורה (אחרת denied היה חוסם אותו בהיכרות)
  for (const [n, fl] of Object.entries(SEL.flows)) for (const x of fl) if (x.op === 'click' && x.safe) for (const t of x.t.textAny || [x.t.text || '']) assert.ok(!SEL_DENY.some((w) => t.includes(w)), n + ': ' + t);
});

test('denied (0.1.11): בהיכרות לא לוחצים על שמירה / מחיקה / הפקה / טעינה – גם בצעד safe; מחוץ להיכרות – בלי שינוי', async () => {
  await page.evaluate(() => {
    const d = document.createElement('div'); d.id = 'dn';
    d.innerHTML = ['שמירה ויצוא לאקסל', 'מחיקה', 'הפקת חשבוניות מרכזות', 'טעינת לקוחות', 'ייצוא לאקסל של לקוחות', 'Save', 'יצוא לאקסל ושליחה במייל', 'הנפקת חשבונית', 'ביצוע חיוב', 'שלח ב-Email'].map((x, k) => '<button id="dn' + k + '">' + x + '</button>').join('');
    document.body.appendChild(d);
    d.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => window.ev.push('dn:' + b.id)));
  });
  for (const [k, txt] of [[0, 'שמירה ויצוא לאקסל'], [1, 'מחיקה'], [2, 'הפקת חשבוניות מרכזות'], [3, 'טעינת לקוחות'], [5, 'Save'], [6, 'יצוא לאקסל ושליחה במייל'], [7, 'הנפקת חשבונית'], [8, 'ביצוע חיוב'], [9, 'שלח ב-Email']]) {
    const r = await run([{ op: 'click', t: { text: txt, tag: 'button' }, safe: true }, { op: 'click', t: { text: 'ייצוא לאקסל של לקוחות', tag: 'button' }, safe: true }], { probe: true });
    assert.equal(r.steps[0].err, 'denied', txt); assert.equal(r.ok, false); assert.equal(r.steps.length, 1, 'הזרימה נעצרה – ' + k);
  }
  assert.deepEqual((await ev()).filter((x) => x.startsWith('dn:')), [], 'שום כפתור לא נלחץ');
  const r = await run([{ op: 'click', t: { text: 'ייצוא לאקסל של לקוחות', tag: 'button' }, safe: true }], { probe: true });
  assert.equal(r.ok, true);
  assert.deepEqual((await ev()).filter((x) => x.startsWith('dn:')), ['dn:dn4']);
  // "יצוא לאקסל" שמוכל ב"יצוא לאקסל ושליחה במייל" (התאמה חלקית, כמו hkExport) – נחסם
  const r2 = await run([{ op: 'click', t: { textAny: ['יצוא לאקסל'], tag: 'button#dn6' }, safe: true }], { probe: true });
  assert.equal(r2.steps[0].err, 'denied', JSON.stringify(r2.steps[0]));
  assert.deepEqual((await ev()).filter((x) => x.startsWith('dn:')), ['dn:dn4'], 'השליחה במייל לא נלחצה');
  // at "{hash}" (hkExport): לא במסך שההיכרות עברה אליו (המעבר נכשל) / בלי המשתנה – לא לוחצים
  for (const vars of [{ hash: '#/hakafa-customers' }, {}]) {
    const r3 = await run([{ op: 'click', at: '{hash}', t: { text: 'ייצוא לאקסל של לקוחות', tag: 'button' }, safe: true }], { probe: true, vars });
    assert.equal(r3.steps[0].err, 'wrong-hash', JSON.stringify(vars));
  }
  await page.evaluate(() => { location.hash = '#/hakafa-customers'; });
  const r4 = await run([{ op: 'click', at: '{hash}', t: { text: 'ייצוא לאקסל של לקוחות', tag: 'button' }, safe: true }], { probe: true, vars: { hash: '#/hakafa-customers' } });
  assert.equal(r4.ok, true);
  assert.deepEqual((await ev()).filter((x) => x.startsWith('dn:')), ['dn:dn4', 'dn:dn4']);
  await page.evaluate(() => document.getElementById('dn').remove());
});

test('click עם check: תיבת סימון דרך התווית – מסמנים רק אם לא מסומנת; at/stop עוצרים גם בהיכרות', async () => {
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.innerHTML = '<div class="custom-control"><input type="checkbox" id="cb1" class="custom-control-input"><label class="custom-control-label" for="cb1">הצג רק עובדים פעילים</label></div><span id="s2"><input type="checkbox" id="cb2"><span>תיבה ב</span></span>';
    document.body.appendChild(d);
    document.getElementById('cb1').addEventListener('change', () => window.ev.push('cb1'));
  });
  const T = { op: 'click', t: { textAny: ['הצג רק עובדים פעילים'], tag: 'label,span,div' }, check: true, safe: true };
  let r = await run([T], { probe: true });
  assert.equal(r.ok, true); assert.equal(await page.evaluate(() => document.getElementById('cb1').checked), true);
  r = await run([T], { probe: true });
  assert.equal(r.steps[0].already, true);
  assert.equal(await page.evaluate(() => document.getElementById('cb1').checked), true, 'לחיצה שנייה לא מבטלת את הסימון');
  assert.deepEqual(await ev(), ['cb1']);
  await run([{ op: 'click', t: { text: 'תיבה ב', tag: 'span' }, check: true, safe: true }], { probe: true });
  assert.equal(await page.evaluate(() => document.getElementById('cb2').checked), true, 'תיבה ליד טקסט (בלי label)');
  // stop: רכיב חסר עוצר; הצעד שאחריו (ייצוא) לא רץ
  r = await run([{ op: 'waitFor', t: { text: 'הוספת כניסה ויציאה' }, ms: 100, stop: true }, { op: 'click', t: { text: 'ייצוא לאקסל' }, safe: true }], { probe: true });
  assert.equal(r.ok, false); assert.equal(r.steps.length, 1);
  // at: לא בדף הנכון – לא לוחצים
  r = await run([{ op: 'click', at: '#/employee-time-tracks/', t: { text: 'ייצוא לאקסל' }, safe: true }], { probe: true });
  assert.equal(r.steps[0].err, 'wrong-hash');
  assert.deepEqual(await ev(), ['cb1'], 'הייצוא לא נלחץ');
});

test('controls במצב noText (דף לקריאה בלבד): בלי טקסט, בלי aria ובלי אפשרויות – רק מספרן', async () => {
  const c = await page.evaluate(() => window.CxSel.controls(document, 400, { noText: true }));
  const s = JSON.stringify(c);
  assert.ok(!s.includes('טעינת פריטים חדשים') && !s.includes('ייצוא לאקסל') && !s.includes('סגור חלון'), s);
  assert.equal(c.find((x) => x.tag === 'select').optN, 3);
  assert.ok(c.filter((x) => x.href).every((x) => x.href === '(int)' || x.href === '(ext)'));
  // btn: רק כפתורים עם מילת פעולה, מחוץ לטבלאות
  const b = await page.evaluate(() => window.CxSel.controls(document, 400, { noText: true, btn: true }));
  assert.ok(b.every((x) => x.text === undefined || /יצוא|ייצוא|הצג|קובץ|דוח|סנן/.test(x.text)), JSON.stringify(b.filter((x) => x.text)));
  assert.ok(!JSON.stringify(b).includes('סגור חלון'));
  // שמות ושעות על כפתורים: נשמרות רק מילות הפעולה עצמן (התאמה מלאה של מילה)
  const t = await page.evaluate(() => {
    const box = document.createElement('div'); box.id = 'btnt';
    box.innerHTML = ['אבי צור', 'משה בן צור', 'רונית נבחרה', 'דני כהן הצג פרטים', 'הצג 08:02-16:00', 'ייצוא לאקסל'].map((x, k) => '<button id="bt' + k + '">' + x + '</button>').join('');
    document.body.appendChild(box);
    const r = window.CxSel.controls(document, 400, { noText: true, btn: true }).filter((x) => /^button#bt\d$/.test(x.css)).map((x) => [x.css, x.text]);
    box.remove(); return r;
  });
  const T = JSON.stringify(t);
  for (const nm of ['אבי', 'משה', 'רונית', 'נבחרה', 'דני', 'כהן', 'פרטים', '08', '16']) assert.ok(!T.includes(nm), nm + ' ' + T);
  assert.deepEqual(Object.fromEntries(t), { 'button#bt0': 'צור', 'button#bt1': 'צור', 'button#bt2': undefined, 'button#bt3': 'הצג', 'button#bt4': 'הצג', 'button#bt5': 'ייצוא לאקסל' });
});

test('selectors.json v7 (0.1.12): מסך הייבוא בהיכרות – קריאה בלבד (בלי זרימה, בלי peek), זרימות הייבוא לא השתנו', () => {
  const p = SEL.disc.find((x) => x.name === 'imp-screen');
  assert.ok(p);
  assert.equal(p.hash, '#/csv-imports'); assert.equal(p.imp, true);
  assert.equal(p.flow, undefined); assert.equal(p.peek, undefined); assert.equal(p.find, undefined);
  assert.equal(SEL.flows.importNew.find((x) => x.op === 'nav').hash, p.hash, 'אותו מסך כמו importNew');
  assert.equal(SEL.flows.importPrice.find((x) => x.op === 'nav').hash, p.hash, 'אותו מסך כמו importPrice');
  assert.equal(SEL.importEnabled, true, 'ההעלאה האוטומטית נשארת פועלת');
  // מבצעים: "כרטיס הטבות" ← "מבצעים" (רק טקסט מלא – לא "הוסף מבצע"), הזרימה היחידה – hkExport ("יצוא לאקסל" בלבד), לא priv
  const pr = SEL.disc.find((x) => x.name === 'promos');
  assert.deepEqual(pr.menu, ['כרטיס הטבות']); assert.deepEqual(pr.find, ['מבצעים']);
  assert.equal(pr.flow, 'hkExport'); assert.equal(pr.promo, true); assert.equal(pr.priv, undefined); assert.equal(pr.hash, undefined);
  // 0.1.13: אמצעי תשלום לפי hash ישיר (בלי findAll), רק hkExport
  assert.ok(!SEL.disc.some((x) => x.findAll), 'בלי findAll');
  const py = SEL.disc.filter((x) => x.pay);
  assert.deepEqual(py.map((x) => x.hash), ['#/payment-reports', '#/payment-report-hos', '#/rikuz-reports', '#/payments-by-categories-reports', '#/xreports']);
  assert.ok(py.every((x) => x.flow === 'hkExport' && !x.priv && /^pay-/.test(x.name)));
  assert.deepEqual(SEL.branch.names, ['יהודה הנשיא', 'נחל לכיש']);
  assert.ok(!JSON.stringify(SEL.flows).includes('יהודה הנשיא') && !JSON.stringify(SEL.flows).includes('נחל לכיש'), 'אף זרימה לא נוגעת בבחירת הסניף');
  // 0.1.13: החלפת סניף – רק דרך branch.switch (home / also), ובהיכרות רק discBranch (לקוחות)
  assert.equal(SEL.branch.home, 'יהודה הנשיא'); assert.deepEqual(SEL.branch.also, ['נחל לכיש']);
  assert.equal(SEL.branch.switch.field, '#store-switch-field');
  assert.deepEqual(SEL.discBranch, { br: 'נחל לכיש', pages: ['hk-customers', 'hk-reports'] });
});

const BR = { names: ['יהודה הנשיא', 'נחל לכיש'], field: '#store-switch-field', cur: '.multiselect__single', box: '.multiselect', opt: '.multiselect__option' };
const BR_HTML = '<div id="store-switch-field"><div class="multiselect" tabindex="0"><div class="multiselect__tags"><span class="multiselect__single"><div class="selected-store">לארג\' פעמי-יהודה הנשיא</div></span></div>'
  + '<div class="multiselect__content-wrapper" style="display:none"><ul><li><span class="multiselect__option"><span>יהודה הנשיא</span></span></li><li><span class="multiselect__option"><span>נחל לכיש</span></span></li></ul></div></div></div>';
test('branchCur / branchPick (0.1.13): הסניף הנבחר מהטקסט, פתיחה בפוקוס ולחיצה על האפשרות; אפשרות חסרה – no-opt', async () => {
  await page.evaluate((h) => {
    const d = document.createElement('div'); d.innerHTML = h; document.body.appendChild(d);
    const ms = d.querySelector('.multiselect'), w = d.querySelector('.multiselect__content-wrapper');
    ms.addEventListener('focus', () => { w.style.display = 'block'; window.ev.push('focus'); });
    d.querySelectorAll('.multiselect__option').forEach((o) => o.addEventListener('click', () => { d.querySelector('.selected-store').textContent = "לארג' פעמי-" + o.textContent; w.style.display = 'none'; window.ev.push('pick:' + o.textContent); }));
  }, BR_HTML);
  const cur = () => page.evaluate((c) => window.CxSel.branchCur(document, c), BR);
  assert.deepEqual(await cur(), { found: true, cur: 'יהודה הנשיא', open: false, opts: ['יהודה הנשיא', 'נחל לכיש'] });
  const r = await page.evaluate((c) => window.CxSel.branchPick(document, c, 'נחל לכיש', { win: window, sleep: (ms) => new Promise((x) => setTimeout(x, ms)) }), BR);
  assert.deepEqual(r, { ok: true, ev: ['open', 'click'] }); // 0.1.23: האירועים שנשלחו (לאבחון); 0.1.35: open = פתיחת הפקד כמו משתמש
  assert.equal((await cur()).cur, 'נחל לכיש');
  assert.deepEqual([...new Set(await ev())], ['focus', 'pick:נחל לכיש']);
  assert.equal((await page.evaluate((c) => window.CxSel.branchPick(document, c, 'סניף אחר', { win: window, sleep: (ms) => new Promise((x) => setTimeout(x, ms)) }), BR)).why, 'no-opt');
  await page.evaluate(() => { document.getElementById('store-switch-field').remove(); });
  assert.deepEqual(await cur(), { found: false });
});

// 0.1.35 (תקלה 26.11–10.12): פקד כמו שנראה בכספית האמיתית – לחיצה על אפשרות מציגה את השם אבל הרשימה נשארת פתוחה; הבחירה ננעלת (commit) רק כשהרשימה
// נסגרת (blur) או ב-Enter על האפשרות המסומנת. הדרך הישנה (focus) לא ננעלת; click ו-key כן. key בלי סימון (highlight) – לא לוחצים Enter
const VMS = (noHl) => `(() => {
  window.ev = [];
  const d = document.createElement('div'); d.id = 'vms'; d.innerHTML = ${JSON.stringify(BR_HTML)}; document.body.appendChild(d);
  const ms = d.querySelector('.multiselect'), w = d.querySelector('.multiselect__content-wrapper'), O = [...d.querySelectorAll('.multiselect__option')];
  let pending = null, ptr = -1;
  const show = (nm) => { d.querySelector('.selected-store').textContent = "לארג' פעמי-" + nm; };
  const close = () => { if (w.style.display === 'none') return; w.style.display = 'none'; if (pending) { window.ev.push('commit:' + pending); pending = null; } };
  ms.addEventListener('focus', () => { w.style.display = 'block'; });
  ms.addEventListener('blur', close);
  ms.addEventListener('keydown', (e) => { if (${noHl ? 'true' : 'false'}) return; if (e.key === 'ArrowDown') { ptr = (ptr + 1) % O.length; O.forEach((o, i) => o.classList.toggle('multiselect__option--highlight', i === ptr)); } });
  ms.addEventListener('keypress', (e) => { if (e.key === 'Enter' && e.keyCode === 13 && ptr >= 0) { pending = O[ptr].textContent; show(pending); close(); } });
  O.forEach((o) => o.addEventListener('click', (e) => { e.stopPropagation(); pending = o.textContent; show(pending); }));
})()`;
test('branchPick 0.1.35: שיטות בחירה (focus הישנה / click / key) מול פקד שננעל רק בסגירה; branchClose; brStoreSig בלי ערכים', async () => {
  const cx = '{ win: window, sleep: (ms) => new Promise((x) => setTimeout(x, ms)), m: M }';
  const pick = (nm, m) => page.evaluate(([c0, n0, cx0, m0]) => { const M = m0; return window.CxSel.branchPick(document, c0, n0, eval('(' + cx0 + ')')); }, [BR, nm, cx, m]);
  const cur = () => page.evaluate((c) => window.CxSel.branchCur(document, c), BR);
  const reset = async (noHl) => { await page.evaluate(() => { const x = document.getElementById('vms'); if (x) x.remove(); if (document.activeElement) document.activeElement.blur(); }); await page.evaluate(VMS(noHl)); };
  // הדרך הישנה: השם מוצג, הרשימה נשארת פתוחה, אין commit
  await reset();
  assert.deepEqual(await pick('נחל לכיש', 'focus'), { ok: true, ev: ['focus', 'click'] });
  assert.deepEqual([(await cur()).cur, (await cur()).open], ['נחל לכיש', true]);
  assert.deepEqual(await ev(), [], 'לא ננעל');
  // branchClose – יציאה מהפקד: נסגר וננעל
  assert.deepEqual(await page.evaluate((c) => window.CxSel.branchClose(document, c, window), BR), { ev: ['blur'], open: false });
  assert.deepEqual(await ev(), ['commit:נחל לכיש']);
  assert.deepEqual(await page.evaluate((c) => window.CxSel.branchClose(document, c, window), BR), { ev: [], open: false }, 'סגור – לא נוגעים');
  // click: פתיחה, לחיצה מלאה, ויציאה מהפקד כשהרשימה נשארה פתוחה
  await reset();
  assert.deepEqual(await pick('נחל לכיש', 'click'), { ok: true, ev: ['open', 'click'] });
  assert.equal((await cur()).open, true, 'הלחיצה לבדה לא סוגרת (כמו בכספית האמיתית)');
  assert.deepEqual(await page.evaluate((c) => window.CxSel.branchClose(document, c, window), BR), { ev: ['blur'], open: false });
  assert.deepEqual(await ev(), ['commit:נחל לכיש']);
  assert.equal((await cur()).open, false);
  // key: חיצים עד שהאפשרות המבוקשת מסומנת, ואז Enter
  await reset();
  const k = await pick('נחל לכיש', 'key');
  assert.deepEqual(k, { ok: true, ev: ['open', 'down', 'down', 'enter'] });
  assert.deepEqual(await ev(), ['commit:נחל לכיש']);
  await reset();
  assert.deepEqual((await pick('יהודה הנשיא', 'key')).ev, ['open', 'down', 'enter']);
  assert.deepEqual(await ev(), ['commit:יהודה הנשיא']);
  // key בלי סימון – לא לוחצים Enter (אולי תיבחר אפשרות אחרת), no-hl
  await reset(true);
  const n = await pick('נחל לכיש', 'key');
  assert.equal(n.ok, false); assert.equal(n.why, 'no-hl'); assert.ok(!n.ev.includes('enter'));
  assert.deepEqual(await ev(), []);
  await page.evaluate(() => document.getElementById('vms').remove());
  // brStoreSig: מספר בלבד; משתנה כשערך של מפתח חנות משתנה; null בלי מפתחות כאלה
  const sig = (o) => page.evaluate((x) => { const mk = (m) => ({ get length() { return Object.keys(m).length; }, key: (i) => Object.keys(m)[i], getItem: (k) => m[k] }); return window.CxSel.brStoreSig({ localStorage: mk(x), sessionStorage: mk({}) }); }, o);
  const a = await sig({ 'positive.bo.store_id': '1', other: 'x' }), b = await sig({ 'positive.bo.store_id': '2', other: 'x' }), c = await sig({ 'positive.bo.store_id': '1', other: 'y' });
  assert.equal(typeof a, 'number'); assert.notEqual(a, b); assert.equal(a, c, 'רק מפתחות של חנות/סניף');
  assert.equal(await sig({ other: 'x' }), null);
});

// 0.1.23 (תקלה 26.11): חלון אישור אחרי הבחירה – נלחץ "אישור" רק עם confirm ורק בחלון שמזכיר סניף/חנות; select רגיל – השמה + change; branchDiag בלי נתונים פרטיים
test('branchPick / branchDiag (0.1.23): חלון אישור של החלפת חנות, select רגיל, ואבחון מסונן', async () => {
  await page.evaluate((h) => {
    window.ev = [];
    const d = document.createElement('div'); d.id = 'brx'; d.innerHTML = h; document.body.appendChild(d);
    const ms = d.querySelector('.multiselect'), w = d.querySelector('.multiselect__content-wrapper');
    ms.addEventListener('focus', () => { w.style.display = 'block'; });
    d.querySelectorAll('.multiselect__option').forEach((o) => o.addEventListener('click', () => {
      w.style.display = 'none';
      const dl = document.createElement('div'); dl.setAttribute('role', 'dialog'); dl.id = 'cdl';
      dl.innerHTML = '<p>האם לעבור לחנות ' + o.textContent + '? (ישראל ישראלי)</p><button type="button" id="cok">אישור</button><button type="button">ביטול</button>';
      document.body.appendChild(dl);
      dl.querySelector('#cok').onclick = () => { window.ev.push('confirm:' + o.textContent); d.querySelector('.selected-store').textContent = "לארג' פעמי-" + o.textContent; dl.remove(); };
    }));
  }, BR_HTML);
  const ctx = '{ win: window, sleep: (ms) => new Promise((x) => setTimeout(x, ms)) }';
  const pick = (c, nm) => page.evaluate(([c0, n0, cx]) => window.CxSel.branchPick(document, c0, n0, eval('(' + cx + ')')), [c, nm, ctx]);
  // בלי confirm – לא נוגעים בחלון (התנהגות 0.1.22)
  assert.deepEqual(await pick(BR, 'נחל לכיש'), { ok: true, ev: ['open', 'click'] });
  // דף בדיקה בלי localStorage (about:blank) – חלון מדומה עם שני מפתחות
  const dg = await page.evaluate((c) => { const K = ['storeId', 'owner_phone']; return window.CxSel.branchDiag(document, c, { localStorage: { length: 2, key: (i) => K[i] }, sessionStorage: { length: 0, key: () => null } }); }, BR);
  assert.deepEqual([dg.found, dg.ms, dg.sel, dg.cur, dg.nOpt], [true, true, false, 'יהודה הנשיא', 2]);
  assert.deepEqual(dg.dlg, [{ kw: true, btns: ['אישור', 'ביטול'] }]);
  assert.deepEqual(dg.keys, ['l:storeId'], 'רק שמות מפתחות שקשורים לחנות, בלי ערכים');
  assert.ok(!JSON.stringify(dg).includes('ישראל') && !JSON.stringify(dg).includes('050'), 'בלי טקסט חופשי מהחלון');
  await page.evaluate(() => document.getElementById('cdl').remove());
  // עם confirm – לוחצים "אישור" בחלון שמזכיר חנות
  assert.deepEqual(await pick(Object.assign({ confirm: true }, BR), 'נחל לכיש'), { ok: true, ev: ['open', 'click', 'confirm'] });
  assert.deepEqual(await ev(), ['confirm:נחל לכיש']);
  assert.equal((await page.evaluate((c) => window.CxSel.branchCur(document, c), BR)).cur, 'נחל לכיש');
  // חלון שלא מזכיר סניף/חנות – לא לוחצים
  await page.evaluate(() => { window.ev = []; const d = document.getElementById('brx'); d.querySelectorAll('.multiselect__option').forEach((o) => { const c = o.cloneNode(true); o.replaceWith(c); c.addEventListener('click', () => { const dl = document.createElement('div'); dl.setAttribute('role', 'dialog'); dl.id = 'odl'; dl.innerHTML = '<p>למחוק את הקובץ?</p><button type="button" id="ook">אישור</button>'; document.body.appendChild(dl); dl.querySelector('#ook').onclick = () => window.ev.push('bad-confirm'); }); }); });
  assert.deepEqual(await pick(Object.assign({ confirm: true }, BR), 'יהודה הנשיא'), { ok: true, ev: ['open', 'click'] });
  assert.deepEqual(await ev(), []);
  await page.evaluate(() => { document.getElementById('odl').remove(); document.getElementById('brx').remove(); });
  // select רגיל בתוך הפקד
  await page.evaluate(() => { window.ev = []; const d = document.createElement('div'); d.id = 'store-switch-field'; d.innerHTML = '<select><option value="1">יהודה הנשיא</option><option value="2">נחל לכיש</option></select><span class="multiselect__single">יהודה הנשיא</span>'; document.body.appendChild(d); d.querySelector('select').addEventListener('change', (e) => window.ev.push('change:' + e.target.value)); });
  assert.deepEqual(await pick(BR, 'נחל לכיש'), { ok: true, ev: ['select'] });
  assert.deepEqual(await ev(), ['change:2']);
  assert.equal((await page.evaluate((c) => window.CxSel.branchDiag(document, c, window), BR)).sel, true);
  await page.evaluate(() => document.getElementById('store-switch-field').remove());
});

test('lists / errDialogs / rowScan (0.1.13, היכרות): רשימות קצרות בלי פקד הסניף; חלון שגיאה נסגר רק ב"אישור"; שורות בלי טקסט תאים', async () => {
  await page.evaluate((h) => {
    const d = document.createElement('div');
    d.innerHTML = h + '<label for="rt">סוג דוח</label><select id="rt"><option>מפורט</option><option>מרוכז</option></select>'
      + '<div class="form-group"><label>אמצעי תשלום</label><div class="multiselect"><input id="pm"><span class="multiselect__option">מזומן</span><span class="multiselect__option">אשראי</span></div></div>'
      + '<div class="modal show" role="dialog" style="display:block"><h5>שגיאה</h5><p>חלה שגיאה בייבוא המידע. אנא צור קשר עם התמיכה</p><button id="ok">אישור</button><button id="del">מחק הכל</button></div>'
      + '<div class="modal show" role="dialog" style="display:block" id="info"><p>שים לב</p><button id="ok2">אישור</button></div>'
      + '<table><thead><tr><th>מספר מסמך</th><th>שם לקוח</th></tr></thead><tbody><tr><td>5</td><td>ישראל ישראלי</td><td><a href="#/invoice/123">ישראל</a><button>הצגה</button></td></tr></tbody></table>';
    document.body.appendChild(d);
    for (const id of ['ok', 'del', 'ok2']) document.getElementById(id).addEventListener('click', () => window.ev.push(id));
  }, BR_HTML);
  const L = await page.evaluate(() => window.CxSel.lists(document));
  assert.deepEqual(L.filter((x) => x.lbl).map((x) => [x.kind, x.lbl, x.opts]), [['select', 'סוג דוח', ['מפורט', 'מרוכז']], ['multiselect', 'אמצעי תשלום', ['מזומן', 'אשראי']]]);
  assert.ok(!JSON.stringify(L).includes('נחל לכיש'), 'פקד הסניף לא ברשימות');
  const D0 = await page.evaluate(() => window.CxSel.errDialogs(document, false));
  assert.equal(D0.length, 1); assert.equal(D0[0].closed, false); assert.deepEqual(await ev(), []);
  const D1 = await page.evaluate(() => window.CxSel.errDialogs(document, true));
  assert.equal(D1[0].closed, true); assert.deepEqual(await ev(), ['ok'], 'רק "אישור" של חלון השגיאה');
  const R = await page.evaluate(() => window.CxSel.rowScan(document));
  const t = R.tables.find((x) => x.th.includes('מספר מסמך'));
  assert.equal(t.rows, 1); assert.equal(t.links, 1); assert.deepEqual(t.hrefs, ['#/invoice/{id}']); assert.deepEqual(t.bw, ['הצגה']);
  assert.ok(!JSON.stringify(R).includes('ישראל'), 'בלי טקסט תאים');
});

test('screen (0.1.12): בלי כותרת "ממתין לטעינה" – כותרות אחרות, כותרות טבלה ומספר שורות, מה שמסביב לשדה הקובץ, דיאלוג; בלי תוכן תאים', async () => {
  await page.setContent(`<!doctype html><html dir="rtl"><body>
<h2>טעינת קבצים</h2><ul class="nav nav-tabs"><li><a class="nav-link" href="#/a">טעינה מקובץ</a></li><li><a class="nav-link" href="#/b">היסטוריה</a></li></ul>
<div class="card"><div class="card-header">בחירת קובץ</div><div class="form-group"><label for="up">בחר קובץ</label><input type="file" id="up" accept=".csv,.xlsx" multiple></div>
<input type="file" id="hid" style="display:none"></div>
<h4>קבצים בהמתנה (1)</h4><table><thead><tr><th>שם</th><th>סוג קובץ</th><th>פעולות</th></tr></thead><tbody><tr><td>לקוח-סודי-0521234567.csv</td><td>עדכון</td><td><button>הסר</button></td></tr></tbody></table>
<h4>טעינות קודמות</h4><table><thead><tr><th>מזהה</th><th>שם</th></tr></thead><tbody><tr><td>25520</td><td>ישראל ישראלי.csv</td></tr><tr><td>25521</td><td>פרטי.csv</td></tr></tbody><tfoot><tr><th>סה"כ 777123</th></tr></tfoot></table>
<div class="up-box"><span>נבחר: lp-price-abc123XYZ.csv</span><input type="file" id="up2"></div>
<button>העלה קבצים והרץ טעינה</button><button>משה כהן</button><a href="#/promotions/77/new">הוסף מבצע</a>
<div role="dialog" aria-modal="true"><h5 class="modal-title">אישור טעינה</h5><p>טקסט ארוך בתוך החלון</p></div>
</body></html>`);
  await page.addScriptTag({ content: SRC });
  const r = await page.evaluate(() => { window.ev = []; document.addEventListener('click', () => window.ev.push('click'), true); document.addEventListener('change', () => window.ev.push('change'), true); return window.CxSel.screen(document, { head: 'ממתין לטעינה', marks: true }); });
  assert.deepEqual(r.marks.map((m) => [m.t, m.h]), [['טעינה מקובץ', '#/a'], ['בחר קובץ', undefined], ['העלה קבצים והרץ טעינה', undefined], ['הוסף מבצע', '#/promotions/{n}/new']], JSON.stringify(r.marks));
  assert.ok(!/promotions/.test(await page.evaluate(() => location.hash)), 'לא ניווטנו');
  assert.equal(r.qhead, 'none');
  for (const h of ['טעינת קבצים', 'טעינה מקובץ', 'היסטוריה', 'בחירת קובץ', 'קבצים בהמתנה (1)', 'טעינות קודמות', 'אישור טעינה']) assert.ok(r.heads.includes(h), h + ' ' + JSON.stringify(r.heads));
  assert.ok(r.wait.some((w) => w.t === 'קבצים בהמתנה (1)' && w.vis), JSON.stringify(r.wait));
  assert.deepEqual(r.tables.map((t) => [t.rows, t.th]), [[1, ['שם', 'סוג קובץ', 'פעולות']], [2, ['מזהה', 'שם']]]);
  assert.deepEqual(r.btns, ['העלה קבצים והרץ טעינה'], 'רק מילות פעולה, לא כפתור עם שם ולא כפתור בתוך טבלה');
  assert.equal(r.files.length, 3);
  assert.deepEqual([r.files[0].vis, r.files[0].multi, r.files[0].accept, r.files[0].lbl, r.files[1].vis], [true, true, '.csv,.xlsx', 'בחר קובץ', false]);
  assert.ok(r.files[0].up[0].t === 'בחר קובץ' && /form-group/.test(r.files[0].up[0].tag), JSON.stringify(r.files[0].up));
  assert.deepEqual(r.dialogs.map((d) => d.t), ['אישור טעינה']);
  const s = JSON.stringify(r);
  for (const x of ['לקוח-סודי', '0521234567', 'ישראל ישראלי', 'פרטי.csv', '25521', 'משה', 'טקסט ארוך', '777123', 'lp-price']) assert.ok(!s.includes(x), x + ' ' + s);
  assert.ok(r.files.some((f) => f.up.some((u) => u.t === 'נבחר: {file}')), 'שם הקובץ שלנו מוחלף ב-{file}: ' + JSON.stringify(r.files.map((f) => f.up)));
  assert.deepEqual(await page.evaluate(() => window.ev), [], 'קריאה בלבד – בלי לחיצה ובלי שינוי');
  // הכותרת המקורית קיימת → exact; קיימת רק בתוך טקסט ארוך יותר → part
  await page.evaluate(() => { document.querySelector('h4').textContent = 'ממתין לטעינה'; });
  assert.equal(await page.evaluate(() => window.CxSel.screen(document, {}).qhead), 'exact');
  await page.evaluate(() => { document.querySelector('h4').textContent = 'ממתין לטעינה (1)'; });
  assert.equal(await page.evaluate(() => window.CxSel.screen(document, {}).qhead), 'part');
});

test('queueRows (0.1.17): "טעינות קודמות" לעולם לא נקראת כתור; כותרת מוסתרת = אין תור; קובץ זר בתור – נספר', async () => {
  const HIST = '<h4>טעינות קודמות</h4><table><thead><tr><th>מזהה</th><th>שם</th><th>סוג קובץ</th><th>סטטוס</th></tr></thead><tbody><tr><td>25520</td><td>a.csv</td><td>עדכון</td><td>בוצע</td></tr></tbody></table>';
  const PICK = '<span><input type="file" id="positive-file-uploader" style="display:none"></span><div><label for="v">בחר קובץ</label><input type="file" id="v"></div>';
  const QT = (rows) => '<table><thead><tr><th>שם</th><th>סוג קובץ</th><th>פעולות</th></tr></thead><tbody>' + rows + '</tbody></table>';
  const C = [
    ['כמו במסך האמיתי: בלי כותרת, רק "טעינות קודמות"', `${PICK}<div>${HIST}</div>`, null, true],
    ['כותרת גלויה בלי טבלה משלה – הטבלה הבאה היא ההיסטוריה', `${PICK}<h4>ממתין לטעינה</h4><button>העלה קבצים והרץ טעינה</button><div>${HIST}</div>`, [], true],
    ['כותרת ב-visibility:hidden', `${PICK}<div style="visibility:hidden"><h4>ממתין לטעינה</h4></div><div>${HIST}</div>`, null, true],
    ['כותרת באזור בגובה 0', `${PICK}<div style="height:0;overflow:hidden"><h4>ממתין לטעינה</h4></div><div>${HIST}</div>`, null, true],
    ['כותרת ב-opacity:0', `${PICK}<div style="opacity:0"><h4>ממתין לטעינה</h4></div><div>${HIST}</div>`, null, true],
    ['כותרת אחרי ההיסטוריה, בתוך אותו div', `<div>${PICK}<div>${HIST}</div><h4>ממתין לטעינה</h4></div>`, [], true],
    ['כותרת שקופה בלי שורות בתור (רק היסטוריה) – עובר', `${PICK}<h4 style="opacity:0">ממתין לטעינה</h4>${QT('')}<div>${HIST}</div>`, null, true],
    // תרחישי הבודק (סבב 1) – כולם חייבים לעצור כשבתור קובץ זר
    ['A: לשונית / קישור "טעינות קודמות" בראש הדף, תור עם קובץ זר', `<ul class="nav nav-tabs"><li><a href="#/x">טעינות קודמות</a></li></ul><div role="tablist"><span role="tab">טעינות קודמות</span></div>${PICK}<h4>ממתין לטעינה</h4>${QT('<tr><td>someone-else.csv</td><td>עדכון פריטים</td><td><button>הסר</button></td></tr>')}`, [['someone-else.csv', 'עדכון פריטים', 'הסר']], false],
    ['C: כותרת "טעינות קודמות" (בלי טבלה עדיין) מעל התור, תור עם קובץ זר', `<h4>טעינות קודמות</h4><p>טוען...</p>${PICK}<h4>ממתין לטעינה</h4>${QT('<tr><td>someone-else.csv</td><td>עדכון פריטים</td><td><button>הסר</button></td></tr>')}`, [['someone-else.csv', 'עדכון פריטים', 'הסר']], false],
    ['F: תור עם עמודות "מזהה" ו"סטטוס", קובץ זר', `${PICK}<h4>ממתין לטעינה</h4><table><thead><tr><th>מזהה</th><th>שם</th><th>סטטוס</th></tr></thead><tbody><tr><td>1</td><td>someone-else.csv</td><td>ממתין</td></tr></tbody></table><div>${HIST}</div>`, [['1', 'someone-else.csv', 'ממתין']], false],
    ['E: כותרת "ממתין לטעינה" שקופה (opacity:0), תור גלוי עם קובץ זר', `${PICK}<h4 style="opacity:0">ממתין לטעינה</h4>${QT('<tr><td>someone-else.csv</td><td>עדכון פריטים</td><td><button>הסר</button></td></tr>')}<div>${HIST}</div>`, [['someone-else.csv', 'עדכון פריטים', 'הסר']], false],
    ['E2: כותרת ב-visibility:hidden, תור גלוי עם קובץ זר', `${PICK}<div><h4 style="visibility:hidden">ממתין לטעינה</h4></div>${QT('<tr><td>someone-else.csv</td><td>עדכון פריטים</td><td><button>הסר</button></td></tr>')}<div>${HIST}</div>`, [['someone-else.csv', 'עדכון פריטים', 'הסר']], false],
    ['טבלת תור ריקה', `${PICK}<h4>ממתין לטעינה</h4>${QT('')}<div>${HIST}</div>`, [], true],
    ['קובץ זר בתור', `${PICK}<h4>ממתין לטעינה</h4>${QT('<tr><td>someone-else.csv</td><td>עדכון פריטים</td><td><button>הסר</button></td></tr>')}<div>${HIST}</div>`, [['someone-else.csv', 'עדכון פריטים', 'הסר']], false],
    // 0.1.18 – כמו בכספית האמיתית (23.11): שם וסוג בתאי th, פעולות ב-td
    ['קובץ זר בתור, שם וסוג ב-th', `${PICK}<h4>ממתין לטעינה</h4>${QT('<tr><th>someone-else.csv</th><th>עדכון פריטים</th><td><button>הסר</button></td></tr>')}<div>${HIST}</div>`, [['someone-else.csv', 'עדכון פריטים', 'הסר']], false],
    ['כותרת ב-th בתוך tbody (בלי thead), שורה עם th – נספרת', `${PICK}<h4>ממתין לטעינה</h4><table><tbody><tr><th>שם</th><th>סוג קובץ</th><th>פעולות</th></tr><tr><th>x.csv</th><th>עדכון</th><td>הסר</td></tr></tbody></table><div>${HIST}</div>`, [['x.csv', 'עדכון', 'הסר']], false],
    ['כותרת th+td בתוך tbody לא נספרת', `${PICK}<h4>ממתין לטעינה</h4><table><tbody><tr><th>שם</th><th>סוג קובץ</th><td>פעולות</td></tr></tbody></table><div>${HIST}</div>`, [], true],
    ['קובץ זר בתור, כותרת td', `${PICK}<h4>ממתין לטעינה</h4><table><tbody><tr><td>שם</td><td>סוג קובץ</td><td>פעולות</td></tr><tr><td>x.csv</td><td>עדכון</td><td>הסר</td></tr></tbody></table><div>${HIST}</div>`, [['x.csv', 'עדכון', 'הסר']], false],
  ];
  for (const [name, body, rows, empty] of C) {
    await page.setContent('<!doctype html><html dir="rtl"><body>' + body + '</body></html>');
    await page.addScriptTag({ content: SRC });
    const r = await page.evaluate(async () => {
      const S = window.CxSel;
      return { R: S.queueRows(document, { head: 'ממתין לטעינה' }), q: await S.runSteps([{ op: 'queueEmpty', head: 'ממתין לטעינה', ms: 300 }], { doc: document, win: window, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 30))) }) };
    });
    const q = r.q;
    assert.deepEqual(r.R, rows, name);
    assert.equal(q.ok, empty, name + ' ' + JSON.stringify(q));
    if (!empty) assert.equal(q.code, 'import-queue-not-empty', name);
  }
  // כותרת שקופה עם קובץ בתור: מחכים (לא עוצרים מיד); הקובץ הוסר בזמן ההמתנה → עובר
  await page.setContent(`<!doctype html><html dir="rtl"><body>${PICK}<h4 style="opacity:0">ממתין לטעינה</h4>${QT('<tr><td>x.csv</td><td>עדכון</td><td>הסר</td></tr>')}<div>${HIST}</div></body></html>`);
  await page.addScriptTag({ content: SRC });
  const w = await page.evaluate(async () => {
    setTimeout(() => document.querySelector('tbody tr').remove(), 150);
    return window.CxSel.runSteps([{ op: 'queueEmpty', head: 'ממתין לטעינה', ms: 3000 }], { doc: document, win: window, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 30))) });
  });
  assert.equal(w.ok, true, 'כותרת שקופה: חיכה עד שהתור התרוקן ' + JSON.stringify(w));
});

test('deniedLink (0.1.12): "מבצעים" מותר (למרות "בצע"), "הוספת מבצעים" / "ייבוא מבצעים" / "ביצוע" / "הגדרות"? – לפי DENY', () => {
  const X = require('../src/lib/selectors.js');
  for (const t of ['מבצעים', 'מבצע', 'רשימת מבצעים', 'דוח אמצעי תשלום', 'סיכום קופה יומי']) assert.equal(X.deniedLink(t), false, t);
  for (const t of ['הוספת מבצעים', 'ייבוא מבצעים', 'הוסף מבצע', 'ביצוע חיוב', 'מחיקת מבצע', 'הוסף אמצעי תשלום', 'ייבוא תקבולים']) assert.equal(X.deniedLink(t), true, t);
});

test('selectors.json v10 (0.1.21): hkSnap – רק #/hakafa-customers, לוחץ רק "יצוא לאקסל" (at), דגל hkSync פועל', () => {
  assert.equal(SEL.hkSync, true);
  const F = SEL.flows.hkSnap;
  assert.deepEqual(F.map((x) => x.op), ['nav', 'waitFor', 'click']);
  assert.equal(F[0].hash, '#/hakafa-customers');
  assert.ok(F.slice(1).every((x) => x.at === '#/hakafa-customers' && x.stop));
  const c = F[2];
  assert.ok(c.capture && c.safe && !c.submit);
  assert.ok(c.t.textAny.every((x) => /^(ייצוא|יצוא) לאקסל$/.test(x)), JSON.stringify(c.t));
  for (const t of c.t.textAny) assert.ok(!SEL_DENY.some((w) => t.includes(w)), t);
});

test('selectors.json v11 (0.1.24): importUpd – אותם צעדים כמו importNew, רק סוג הייבוא "עדכון פריטים" (בבחירה ובתור); שאר הזרימות לא השתנו', () => {
  const U = SEL.flows.importUpd, N = SEL.flows.importNew;
  assert.ok(Array.isArray(U));
  assert.deepEqual(U.map((x) => x.op), N.map((x) => x.op));
  assert.equal(U.find((x) => x.op === 'select').option, 'עדכון פריטים');
  assert.equal(U.find((x) => x.op === 'queue').type, 'עדכון פריטים');
  const strip = (F) => JSON.stringify(F.map((x) => Object.assign({}, x, { option: undefined, type: undefined })));
  assert.equal(strip(U), strip(N), 'כל השאר זהה (מסך, תור, קובץ, "העלה קבצים והרץ טעינה")');
  assert.equal(N.find((x) => x.op === 'select').option, 'טעינת פריטים חדשים');
  assert.equal(SEL.flows.importPrice.find((x) => x.op === 'select').option, 'עדכון מחיר לצרכן ו/או מחיר עלות לפריטים');
});

test('טופסי מבצע (0.1.28): promoRows / promoAdd (טקסט מדויק, לא ייבוא, לא submit, לא מחוץ ל-/bo) / promoEdit (טקסט או title) – לחיצה אחת בלבד', async () => {
  const X = require('../src/lib/selectors.js');
  assert.deepEqual(X.PROMO_ADD, ['הוסף מבצע', 'הוספת מבצע', 'מבצע חדש']);
  assert.equal(SEL.disc.find((p) => p.name === 'promos').form, true); assert.equal(SEL.disc.filter((p) => p.form).length, 1, 'רק דף המבצעים');
  const H = (body) => page.setContent('<!doctype html><html dir="rtl"><body>' + body + '<script>window.ev=[];document.addEventListener("click",(e)=>ev.push(e.target.id||e.target.tagName),true)</script></body></html>').then(() => page.addScriptTag({ content: SRC }));
  const row = (ed) => '<tr><td>301</td><td>קוקה</td><td>' + ed + '<button id="del">מחיקה</button></td></tr>';
  await H('<header><a id="mnu" href="#/promotions/new">הוסף מבצע</a></header><div id="app"><button id="imp">ייבוא מבצעים</button><button id="add2">הוסף מבצע חדש</button><button id="add" type="button">הוסף מבצע</button>'
    + '<table><tbody>' + row('<i title="עריכה" id="ed" style="display:inline-block;width:9px;height:9px"></i>') + row('<button id="ed2">עריכה</button>') + '</tbody></table></div>');
  assert.equal(await page.evaluate(() => CxSel.promoRows(document)), 2);
  let r = await page.evaluate(() => CxSel.promoAdd(document));
  assert.equal(r.done, true); assert.equal(r.el.where, 'page'); assert.equal(r.el.t, 'הוסף מבצע'); assert.equal(r.el.n, 2);
  r = await page.evaluate(() => CxSel.promoEdit(document));
  assert.equal(r.done, true); assert.equal(r.el.by, 'title');
  assert.deepEqual(await page.evaluate(() => ev), ['add', 'ed'], 'רק "הוסף מבצע" שבדף ו"עריכה" של השורה הראשונה');
  // "הוסף מבצע" רק בתפריט → נלחץ שם (where menu); אין בכלל / רק "ייבוא" → not found; כפתור submit בטופס / קישור החוצה → לא נלחץ
  await H('<header><a id="mnu" href="#/promotions/new">הוסף מבצע</a></header><div id="app"><button>ייבוא מבצעים</button></div>');
  r = await page.evaluate(() => CxSel.promoAdd(document)); assert.equal(r.el.where, 'menu'); assert.equal(r.el.h, '#/promotions/new');
  await H('<div id="app"><button>ייבוא מבצעים</button><button>הוסף מבצעים</button><table><tbody><tr><td>1</td><td><button>מחיקה</button></td></tr></tbody></table></div>');
  assert.equal((await page.evaluate(() => CxSel.promoAdd(document))).found, false);
  assert.equal((await page.evaluate(() => CxSel.promoEdit(document))).found, false);
  await H('<form><button id="s">הוסף מבצע</button></form>');
  r = await page.evaluate(() => CxSel.promoAdd(document)); assert.equal(r.done, false); assert.equal(r.err, 'submit');
  await H('<a id="x" href="https://example.com/promo">מבצע חדש</a><table><tbody><tr><td>1</td><td><a id="y" href="https://example.com/e" title="עריכה">✎</a></td></tr></tbody></table>');
  r = await page.evaluate(() => CxSel.promoAdd(document)); assert.equal(r.err, 'bad-href');
  r = await page.evaluate(() => CxSel.promoEdit(document)); assert.equal(r.err, 'bad-href');
  await H('<p>אין טבלה</p>');
  assert.equal(await page.evaluate(() => CxSel.promoRows(document)), -1);
  assert.deepEqual(await page.evaluate(() => ev), [], 'בשום מקרה מסוכן – לא נלחץ');
});

test('promoForm (0.1.28): צורת הטופס בחלון – בלי ערכים; רשימה נפתחת בפוקוס ונסגרת ב-Escape, בלי בחירה ובלי הקלדה; dateFmt', async () => {
  await page.setContent(`<!doctype html><html dir="rtl"><body><div id="app"><table><tbody><tr><td>1</td></tr></tbody></table></div>
<div class="modal show" role="dialog"><h5 class="modal-title">עריכת מבצע – קוקה קולה</h5><fieldset><legend>פרטי מבצע</legend>
<div class="form-group"><label for="n">שם מבצע *</label><input id="n" required value="קוקה קולה סודי" placeholder="שם המבצע"></div>
<div class="form-group"><label for="t">סוג מבצע</label><select id="t"><option value="">בחר סוג</option><option selected>כמות במחיר</option></select></div>
<div class="form-group"><label>סוג הטבה</label><div class="multiselect" id="k" tabindex="0"><div class="multiselect__select"></div><div class="multiselect__tags"><span class="multiselect__single">מחיר מבצע</span></div><div class="multiselect__content-wrapper" style="display:none"><ul><li><span class="multiselect__option">הנחה בשקלים</span></li><li><span class="multiselect__option">מחיר מבצע</span></li></ul></div></div></div>
<div class="form-group"><label for="p">מחיר מבצע</label><input id="p" type="number" value="13.90"></div>
<div class="form-group"><label for="f">מתאריך</label><div class="vdp-datepicker"><input id="f" readonly value="01/11/2026"></div></div>
<div class="form-group"><label for="d">עד תאריך</label><input id="d" type="date" value="2026-11-30"></div>
<div class="form-group"><label>מוצרים</label><div class="multiselect" id="it"><div class="multiselect__tags"><input class="multiselect__input" type="text" placeholder="הקלד לחיפוש פריט"></div><div class="multiselect__content-wrapper" style="display:none"><ul></ul></div></div></div>
</fieldset><button type="button" id="sv">שמור</button><button type="button" id="cn">ביטול</button></div>
<script>window.ev=[];const k=document.getElementById('k'),w=k.querySelector('.multiselect__content-wrapper');
k.addEventListener('focus',()=>{w.style.display='block';ev.push('open')});k.addEventListener('keyup',(e)=>{if(e.key==='Escape'){w.style.display='none';ev.push('esc')}});
for(const t of ['click','mousedown','input','change'])document.addEventListener(t,(e)=>ev.push(t+':'+(e.target.id||e.target.className)),true);
document.addEventListener('keydown',(e)=>{if(e.key!=='Escape')ev.push('key')},true);</script></body></html>`);
  await page.addScriptTag({ content: SRC });
  const r = await page.evaluate(() => CxSel.promoForm(document, { edit: true }));
  assert.equal(r.kind, 'modal');
  const by = Object.fromEntries(r.fields.map((f) => [f.lbl, f]));
  assert.deepEqual(Object.keys(by), ['שם מבצע', 'סוג מבצע', 'סוג הטבה', 'מחיר מבצע', 'מתאריך', 'עד תאריך', 'מוצרים']);
  assert.equal(by['שם מבצע'].req, true); assert.equal(by['שם מבצע'].filled, true); assert.equal(by['שם מבצע'].ph, 'שם המבצע');
  assert.equal(by['סוג מבצע'].kind, 'select'); assert.equal(by['סוג מבצע'].filled, true); assert.equal(by['סוג מבצע'].n, 2);
  assert.equal(by['סוג הטבה'].kind, 'multiselect'); assert.equal(by['סוג הטבה'].opened, true); assert.equal(by['סוג הטבה'].closed, true); assert.deepEqual(by['סוג הטבה'].opts, ['הנחה בשקלים', 'מחיר מבצע']);
  assert.equal(by['מתאריך'].kind, 'date'); assert.equal(by['מתאריך'].dp, 'vdp'); assert.equal(by['מתאריך'].fmt, 'dd/mm/yyyy');
  assert.equal(by['עד תאריך'].dp, 'native'); assert.equal(by['עד תאריך'].fmt, 'yyyy-mm-dd');
  assert.equal(by['מוצרים'].search, true); assert.equal(by['מוצרים'].async, true); assert.equal(by['מוצרים'].n, 0);
  assert.deepEqual(r.btns, ['שמור', 'ביטול']);
  const txt = JSON.stringify(r);
  for (const v of ['קוקה קולה סודי', '13.90', '01/11/2026', '2026-11-30']) assert.ok(!txt.includes(v), 'ערך נוכחי בתוצאה: ' + v);
  const ev = await page.evaluate(() => ev);
  assert.ok(ev.includes('open') && ev.includes('esc'), JSON.stringify(ev));
  assert.ok(!ev.some((e) => /^(click|input|change|key)/.test(e) || e === 'mousedown:multiselect__option'), 'בלי לחיצה, בחירה או הקלדה: ' + JSON.stringify(ev));
  const X = require('../src/lib/selectors.js');
  assert.equal(X.dateFmt('1/2/26'), 'dd/mm/yy'); assert.equal(X.dateFmt('2026-11-30 10:00'), 'yyyy-mm-dd HH:MM'); assert.equal(X.dateFmt('13.90'), null); assert.equal(X.dateFmt('קוקה'), null);
});

test('תיקוני בודק 0.1.28 (סבב 1): promoForm – תיבת סימון / רדיו בלי filled; כפתור עם form= / type=submit לא נלחץ; ספירה – מספר כולל ומחלק עמודים', async () => {
  const H = (body) => page.setContent('<!doctype html><html dir="rtl"><body>' + body + '<script>window.ev=[];document.addEventListener("click",(e)=>ev.push(e.target.id||e.target.tagName),true)</script></body></html>').then(() => page.addScriptTag({ content: SRC }));
  await H('<div id="app"><h3>עריכת מבצע</h3><div class="form-group"><input type="checkbox" id="a" checked><label for="a">פעיל</label></div><label><input type="radio" name="r" checked> כל הימים</label><input id="q" value="3"></div>');
  const r = await page.evaluate(() => CxSel.promoForm(document, {}));
  assert.deepEqual(r.fields.map((f) => [f.kind, f.filled]), [['checkbox', undefined], ['radio', undefined], ['text', true]]);
  await H('<form id="f1"></form><button id="b1" form="f1" type="button">הוסף מבצע</button>');
  let c = await page.evaluate(() => CxSel.promoAdd(document)); assert.deepEqual([c.done, c.err], [false, 'submit']);
  await H('<button id="b2" type="submit">הוסף מבצע</button>');
  c = await page.evaluate(() => CxSel.promoAdd(document)); assert.deepEqual([c.done, c.err], [false, 'submit']);
  assert.deepEqual(await page.evaluate(() => ev), []);
  await H('<table><tbody><tr><td>1</td></tr><tr><td>2</td></tr></tbody></table><div class="pagination"><span>מציג 1-2 מתוך 37</span></div>');
  assert.deepEqual(await page.evaluate(() => CxSel.promoCount(document)), { n: 2, total: 37, pager: true });
  await H('<table><tbody><tr><td>1</td></tr></tbody></table>');
  assert.deepEqual(await page.evaluate(() => CxSel.promoCount(document)), { n: 1, total: null, pager: false });
});

// ---------- 0.1.29: "כמה שיותר פרטים" בטופסי המבצע ----------
const H29 = (body) => page.setContent('<!doctype html><html dir="rtl"><body>' + body + '<script>window.ev=[];document.addEventListener("click",(e)=>ev.push(e.target.id||e.target.tagName),true);for(const t of ["input","change"])document.addEventListener(t,(e)=>ev.push(t),true);document.addEventListener("keydown",(e)=>{if(e.key!=="Escape")ev.push("key")},true)</script></body></html>').then(() => page.addScriptTag({ content: SRC }));
const agGrid = (acts, n) => '<div class="ag-root-wrapper"><div class="ag-root" role="grid"><div class="ag-header"><div class="ag-header-row" role="row"><div class="ag-header-cell" role="columnheader" col-id="id"><span class="ag-header-cell-text">מזהה</span></div><div class="ag-header-cell" role="columnheader" col-id="act"><span class="ag-header-cell-text">פעולות</span></div></div></div>'
  + '<div class="ag-center-cols-container">' + Array.from({ length: n || 2 }, (_, i) => '<div class="ag-row" role="row"><div class="ag-cell" role="gridcell" col-id="id">' + (301 + i) + '</div><div class="ag-cell" role="gridcell" col-id="act"><div class="ag-cell-wrapper"><span class="ag-cell-value"><div>' + acts.replace(/ID/g, 'r' + i) + '</div></span></div></div></div>').join('') + '</div></div>'
  + '<div class="ag-paging-panel"><span class="ag-paging-row-summary-panel"><span ref="lbFirstRowOnPage" class="ag-paging-row-summary-panel-number">1</span> עד <span ref="lbLastRowOnPage" class="ag-paging-row-summary-panel-number">2</span> מתוך <span ref="lbRecordCount" class="ag-paging-row-summary-panel-number">57</span></span><span class="ag-paging-page-summary-panel">עמוד <span data-ref="lbCurrent">1</span> מתוך <span data-ref="lbTotal">29</span></span></div></div>';

test('0.1.29 promoEdit ב-ag-grid: הכפתור (לא ה-span), רק עם סימן עריכה יחיד; מועמדים נרשמים; כמה כפתורים בלי סימן / שניים עם סימן – לא לוחצים', async () => {
  // כמו בכספית האמיתית: טקסט "עריכה" בכפתור בתוך span.ag-cell-value (ב-0.1.28 נלחץ ה-span) + מחיקה / שכפול עם title
  await H29(agGrid('<button id="edID" class="btn-primary btn"><i class="fa fa-pencil"></i> עריכה</button><button id="delID" class="btn-danger btn" title="מחיקה"><i class="fa fa-trash"></i></button><button id="cpID" class="btn" title="שכפול"><i class="fa fa-copy"></i></button>'));
  let r = await page.evaluate(() => CxSel.promoEdit(document));
  assert.deepEqual([r.found, r.done, r.el.tag, r.el.by], [true, true, 'button', 'text'], JSON.stringify(r));
  assert.deepEqual(r.cands.map((c) => [c.tag, c.col, c.sig || '', !!c.bad]), [['button', 'פעולות', 'text', false], ['button', 'פעולות', '', true], ['button', 'פעולות', '', true]]);
  assert.equal(r.cands[1].title, 'מחיקה'); assert.match(r.cands[1].icon, /fa-trash/);
  assert.deepEqual(await page.evaluate(() => ev), ['edr0'], 'רק כפתור העריכה של השורה הראשונה');
  // סמל עיפרון בלי טקסט / title – לפי class
  await H29(agGrid('<button id="edID" class="btn-primary btn"><i class="glyphicon glyphicon-pencil"></i></button><button id="delID" class="btn" title="מחיקה">x</button>'));
  r = await page.evaluate(() => CxSel.promoEdit(document)); assert.deepEqual([r.done, r.el.by], [true, 'icon']);
  // תיקון בודק 0.1.29 (סבב 1, ליקוי 6): כפתור יחיד btn-primary בתא ag-grid בלי סימן – לא נלחץ (אין מסלול 'only')
  await H29(agGrid('<button id="edID" class="btn-primary btn"><i class="fa fa-cog"></i></button>'));
  r = await page.evaluate(() => CxSel.promoEdit(document)); assert.deepEqual([r.found, r.done, r.cands.length], [false, undefined, 1]);
  // שני כפתורים בלי סימן עריכה – לא לוחצים (רק המועמדים); שניים עם סימן – ambiguous
  await H29(agGrid('<button id="aID" class="btn-primary btn"><i class="fa fa-cog"></i></button><button id="bID" class="btn"><i class="fa fa-eye"></i></button>'));
  r = await page.evaluate(() => CxSel.promoEdit(document)); assert.deepEqual([r.found, r.done, r.cands.length], [false, undefined, 2]);
  await H29(agGrid('<button id="aID" title="עריכה">1</button><button id="bID" aria-label="edit">2</button>'));
  r = await page.evaluate(() => CxSel.promoEdit(document)); assert.deepEqual([r.found, r.done, r.err], [true, false, 'ambiguous']);
  // "עריכה ומחיקה" – לא
  await H29(agGrid('<button id="aID">עריכה ומחיקה</button>'));
  r = await page.evaluate(() => CxSel.promoEdit(document)); assert.equal(r.found, false);
  assert.deepEqual(await page.evaluate(() => ev), [], 'במקרים הלא ברורים – לא נלחץ כלום');
});

test('0.1.29 רשימת המבצעים: כותרות ag-grid, סיכום (המספר הכולל → promoCount.total), תוויות מסננים; בלי תוכן שורות', async () => {
  await H29('<header><label>תפריט</label></header><div id="app"><div class="panel"><label class="filter-label">חיפוש לפי שם</label><input placeholder="הקלד שם"><div class="checkbox"><label><input type="checkbox"> הצג מבצעים לא פעילים</label></div></div>' + agGrid('<button class="btn-primary btn">עריכה</button>') + '</div>');
  const l = await page.evaluate(() => CxSel.promoList(document));
  assert.deepEqual(l.cols, ['מזהה', 'פעולות']); assert.equal(l.ag, true);
  assert.deepEqual([l.sum.first, l.sum.last, l.sum.total, l.sum.page, l.sum.pages], [1, 2, 57, 1, 29]);
  assert.deepEqual(l.filters.map((f) => [f.k, f.t]), [['lbl', 'חיפוש לפי שם'], ['ph', 'הקלד שם'], ['cb', 'הצג מבצעים לא פעילים']]);
  assert.ok(!JSON.stringify(l).includes('301'), 'בלי תוכן שורות');
  assert.deepEqual(await page.evaluate(() => CxSel.promoCount(document)), { n: 2, total: 57, pager: true });
});

test('0.1.29 לשוניות / מתגים בטופס: רק role=tab / nav-tabs / btn-group מסומן כמתג; שמירה / ביטול / X / submit / קישור החוצה – לא; לחיצה אחת לפי sig; בעריכה בלי on', async () => {
  await H29('<div id="app"><div class="card"><input name="a"><div class="btn-group" data-toggle="buttons"><button type="button" id="t1" class="btn active">כמות במחיר</button><button type="button" id="t2" class="btn">אחוז הנחה</button></div>'
    + '<ul class="nav nav-tabs"><li><a id="t3" href="#">מוצרים</a></li><li><a id="t4" href="#/other">קטגוריות</a></li></ul>'
    + '<div class="btn-group"><button type="button" id="c1" class="btn">ביטול</button><button type="button" id="s1" class="btn">שמור מבצע</button><button type="button" id="x1" class="btn">X</button><button type="button" id="x2" class="close btn" aria-label="Close">×</button></div>'
    + '<form><div class="btn-group"><button id="sb">הצג</button></div></form><button id="other" type="button">לא לשונית</button></div></div>');
  const L = await page.evaluate(() => CxSel.promoTabList(document, {}));
  assert.deepEqual(L.map((t) => [t.t, t.kind, t.bad || '', !!t.on]), [['כמות במחיר', 'toggle', '', true], ['אחוז הנחה', 'toggle', '', false], ['מוצרים', 'tab', '', false], ['קטגוריות', 'tab', 'href', false], ['ביטול', 'toggle', 'denied', false], ['שמור מבצע', 'toggle', 'denied', false], ['X', 'toggle', 'denied', false], ['×', 'toggle', 'denied', false], ['הצג', 'toggle', 'submit', false]]);
  assert.ok((await page.evaluate(() => CxSel.promoTabList(document, { edit: true }))).every((t) => !t.on), 'בעריכה – בלי הלשונית הפעילה');
  for (const t of L) await page.evaluate((sig) => CxSel.promoTabClick(document, sig, {}), t.sig);
  assert.deepEqual(await page.evaluate(() => ev), ['t1', 't2', 't3'], 'רק הלשוניות המותרות, פעם אחת כל אחת');
});

test('0.1.29 promoForm: הקשר לכל שדה (קבוצה, כותרת קרובה, עזרה, title, טקסט ההורה), סדר, name / id, min / max / step, ברירת מחדל רק בהוספה; עד 40 אפשרויות', async () => {
  const opts = Array.from({ length: 45 }, (_, i) => '<option>אפשרות ' + i + '</option>').join('');
  const body = '<div id="app"><div class="panel"><div class="panel-heading">מבצע חדש</div><div class="panel-body">'
    + '<div class="form-group"><label for="q" title="כמה יחידות">כמות</label><input id="q" name="qty" type="number" min="1" max="99" step="1" value="1"><small class="help-block">מספר יחידות למבצע</small></div>'
    + '<div class="days"><h4>ימים בשבוע</h4><div class="cb"><input type="checkbox" checked><span>ראשון</span></div><div class="cb"><input type="checkbox"><span>שני</span></div></div>'
    + '<div class="form-group"><label>רשימה</label><select name="s">' + opts + '</select></div></div></div></div>';
  await H29(body);
  let r = await page.evaluate(() => CxSel.promoForm(document, {}));
  const [q, d1, d2, s] = r.fields;
  assert.deepEqual([q.lbl, q.kind, q.name, q.id, q.min, q.max, q.step, q.def, q.help, q.title, q.grp, q.ord], ['כמות', 'number', 'qty', 'q', '1', '99', '1', '1', 'מספר יחידות למבצע', 'כמה יחידות', 'מבצע חדש', 0]);
  assert.deepEqual([d1.kind, d1.lbl, d1.ptxt, d1.near, d1.nearH, d1.ord, d1.filled], ['checkbox', '', 'ראשון', 'ימים בשבוע', true, 1, undefined]);
  assert.deepEqual([d2.ptxt, d2.near], ['שני', 'ימים בשבוע'], 'גם תיבה שנייה – הכותרת הקרובה שלפני הקבוצה');
  assert.deepEqual([s.n, s.opts.length, s.opts[39]], [45, 40, 'אפשרות 39']);
  r = await page.evaluate(() => CxSel.promoForm(document, { edit: true }));
  assert.equal(r.fields[0].def, undefined, 'בעריכה – בלי ערך');
  assert.ok(!JSON.stringify(r.fields.map((f) => [f.checked, f.on])).includes('true'));
  // כפתורים בלי מילים – title / aria-label / סמל; tooltip
  await H29('<div id="app"><input name="a"><span title="הסבר על המבצע">?</span><button type="button" title="עזרה"><i class="fa fa-question-circle"></i></button><button type="button" aria-label="Close">X</button><button type="button">שמור מבצע</button></div>');
  r = await page.evaluate(() => CxSel.promoForm(document, {}));
  assert.deepEqual(r.btns, ['עזרה', 'X', 'שמור מבצע']);
  assert.deepEqual(r.icons.map((b) => [b.t, b.title || '', b.aria || '', b.icon || '']), [['', 'עזרה', '', 'fa fa-question-circle'], ['X', '', 'Close', '']]);
  assert.deepEqual(r.tips, ['הסבר על המבצע']);
  assert.deepEqual(await page.evaluate(() => ev), [], 'קריאה בלבד');
});

// ---------- תיקוני בודק 0.1.29 (סבב 1) ----------
test('תיקון בודק 0.1.29 (ליקויים 1–3): בתוך .btn-group – רק מתג מובהק; מילים אסורות, תיבת סימון, צאצא של data-dismiss / submit – לא נלחצים', async () => {
  const forb = '<button type="button" id="dup" class="btn">שכפל מבצע</button><button type="button" id="ok" class="btn">OK</button><button type="button" id="fin" class="btn">סיום</button><button type="button" id="nx" class="btn">הבא</button>'
    + '<button type="button" id="cr" class="btn">צור מבצע</button><button type="button" id="flt" class="btn">סינון</button><button type="button" id="v" class="btn">✓</button><a class="btn" id="exp">יצוא לאקסל</a><button type="button" id="pr" class="btn">הדפס</button>';
  await H29('<div id="app"><div class="card"><input name="a">'
    + '<div class="btn-group">' + forb + '<button type="button" id="plain" class="btn">תצוגה</button></div>' // קבוצה רגילה (לא מתג): הכול אסור / מועמד
    + '<div class="btn-group" data-toggle="buttons">' + forb.replace(/id="/g, 'id="g') + '<label class="btn" id="lcb"><input type="checkbox" name="active"> פעיל</label><label class="btn" id="lrd"><input type="radio" name="ty"> כמות במחיר</label></div>'
    + '<div class="btn-group"><button type="button" id="ap" class="btn" aria-pressed="false">אחוז הנחה</button><label class="btn" id="apsub" aria-pressed="false">קנה <span><input type="submit" value="x"></span></label></div>'
    + '<div data-dismiss="modal"><ul class="nav nav-tabs"><li><a id="dz" href="#">כללי</a></li></ul></div>'
    + '<button type="submit" class="x"><span role="tab" id="insub">לשונית</span></button>'
    + '<button type="button"><span role="tab" id="innest">לשונית פנימית</span></button>'
    + '<div class="btn-group"><input type="checkbox" id="lcb2"><label class="btn" for="lcb2" id="lfor">מועדון</label></div>'
    + '<ul class="nav nav-tabs"><li><a id="tok" href="#">מוצרים</a></li></ul></div></div>');
  const L = await page.evaluate(() => CxSel.promoTabList(document, {}));
  const m = Object.fromEntries(L.map((t) => [t.t, t.bad || '']));
  for (const t of ['שכפל מבצע', 'OK', 'סיום', 'הבא', 'צור מבצע', 'סינון', '✓', 'יצוא לאקסל', 'הדפס']) assert.equal(m[t], 'denied', t + ': ' + JSON.stringify(m));
  assert.deepEqual([m['תצוגה'], m['פעיל'], m['כמות במחיר'], m['אחוז הנחה'], m['קנה'], m['כללי'], m['לשונית'], m['לשונית פנימית'], m['מועדון'], m['מוצרים']],
    ['cand', 'checkbox', '', '', 'submit', 'denied', 'submit', 'nested', 'checkbox', ''], JSON.stringify(L));
  for (const t of L) await page.evaluate((sig) => CxSel.promoTabClick(document, sig, {}), t.sig);
  const ev = await page.evaluate(() => ev);
  assert.deepEqual(ev.filter((x) => !['INPUT', 'input', 'change'].includes(x)), ['lrd', 'ap', 'tok'], 'רק המתגים המובהקים והלשונית: ' + JSON.stringify(ev));
});

test('תיקון בודק 0.1.29 (ליקוי 4): טופס במסך מלא – רק מכל הטופס (לא כל #app), בלי אזור סינון; בלי מכל ברור – בלי לשוניות', async () => {
  const tg = (id, t, n) => '<label class="btn" id="' + id + '"><input type="radio" name="' + n + '"> ' + t + '</label>';
  await H29('<div id="app"><div class="filters"><input placeholder="חיפוש"><div class="btn-group" data-toggle="buttons">' + tg('f1', 'פעילים', 'f') + tg('f2', 'כולם', 'f') + '</div></div>'
    + '<div class="btn-group" data-toggle="buttons">' + tg('out', 'מחוץ לטופס', 'o') + '</div>'
    + '<div class="card"><div class="form-group"><label>שם</label><input name="a"></div><div class="form-group"><label>כמות</label><input name="b" type="number"></div>'
    + '<div class="btn-group" data-toggle="buttons">' + tg('in1', 'כמות במחיר', 't') + tg('in2', 'אחוז הנחה', 't') + '</div><div class="btn-group" data-toggle="buttons">' + tg('in3', 'הצג הכול', 'v') + '</div></div></div>');
  const L = await page.evaluate(() => CxSel.promoTabList(document, {}));
  assert.deepEqual(L.map((t) => [t.t, t.bad || '']), [['כמות במחיר', ''], ['אחוז הנחה', ''], ['הצג הכול', 'filter']]);
  for (const t of L) await page.evaluate((sig) => CxSel.promoTabClick(document, sig, {}), t.sig);
  const ev = await page.evaluate(() => ev);
  assert.ok(!ev.some((x) => ['f1', 'f2', 'out', 'in3'].includes(x)) && ev.includes('in1') && ev.includes('in2'), JSON.stringify(ev));
  // השדות פזורים ישירות ב-#app (אין מכל) / רק שדה סינון – אין לשוניות בכלל
  await H29('<div id="app"><input name="a"><div class="btn-group" data-toggle="buttons">' + tg('x1', 'כמות במחיר', 't') + '</div><input name="b"></div>');
  assert.deepEqual(await page.evaluate(() => CxSel.promoTabList(document, {})), []);
  await H29('<div id="app"><div class="filter-bar"><input placeholder="חיפוש"></div><div class="btn-group" data-toggle="buttons">' + tg('x2', 'כמות במחיר', 't') + '</div></div>');
  assert.deepEqual(await page.evaluate(() => CxSel.promoTabList(document, {})), []);
  assert.deepEqual(await page.evaluate(() => ev), []);
});

test('תיקון בודק 0.1.29 (ליקויים 5–7): fa-credit-card אינו עריכה; btn-primary יחיד בלי סימן – לא; עמימות על כל הכפתורים בשורה (יותר מ-8)', async () => {
  await H29('<table><tbody><tr><td>x</td><td><button id="cc" title="תשלום"><i class="fa fa-credit-card"></i></button><button id="vw"><i class="fa fa-eye"></i></button></td></tr></tbody></table>');
  let r = await page.evaluate(() => CxSel.promoEdit(document));
  assert.deepEqual([r.found, r.done, r.cands.map((c) => c.sig || '')], [false, undefined, ['', '']], JSON.stringify(r));
  await H29('<div class="ag-root-wrapper"><table><tbody><tr><td class="ag-cell"><span class="ag-cell-value"><button id="act" class="btn btn-primary">הפעל</button></span></td></tr></tbody></table></div>');
  r = await page.evaluate(() => CxSel.promoEdit(document)); assert.deepEqual([r.found, r.done], [false, undefined]);
  // סימן עריכה כמילה שלמה בלבד: fa-pen / fa-edit / glyphicon-pencil / "ערוך" – כן; "credit" / "editor-x" / "מערוכה" – לא
  for (const [h, by] of [['<button><i class="fa fa-pen"></i></button>', 'icon'], ['<button><i class="fa fa-edit"></i></button>', 'icon'], ['<button><i class="far fa-pen-to-square"></i></button>', 'icon'], ['<button title="ערוך">x</button>', 'title'], ['<button>לעריכה</button>', 'text']]) {
    await H29('<table><tbody><tr><td>' + h + '</td></tr></tbody></table>');
    r = await page.evaluate(() => CxSel.promoEdit(document)); assert.deepEqual([r.done, r.el && r.el.by], [true, by], h + ' ' + JSON.stringify(r));
  }
  for (const h of ['<i class="fa fa-credit-card"></i>', '<i class="editor-x"></i>', 'creditedit', 'Credit']) {
    await H29('<table><tbody><tr><td><button id="b">' + h + '</button></td></tr></tbody></table>');
    r = await page.evaluate(() => CxSel.promoEdit(document)); assert.equal(r.done, undefined, h + ' ' + JSON.stringify(r));
  }
  // 10 כפתורים: הראשון "עריכה", העשירי עם עיפרון → עמימות (לא רק 8 הראשונים); המועמדים בדוח – עד 8
  const mid = Array.from({ length: 8 }, (_, i) => '<button id="m' + i + '"><i class="fa fa-cog"></i></button>').join('');
  await H29('<table><tbody><tr><td><button id="e1">עריכה</button>' + mid + '<button id="e2"><i class="fa fa-pencil"></i></button></td></tr></tbody></table>');
  r = await page.evaluate(() => CxSel.promoEdit(document)); assert.deepEqual([r.found, r.done, r.err, r.cands.length], [true, false, 'ambiguous', 8]);
  assert.deepEqual(await page.evaluate(() => ev), []);
});

test('תיקון בודק 0.1.29 (ליקויים 8–9, הערות 3–4): בטופס העריכה – בלי כפתורים / סמלים / title / שדות מתוך טבלה או רשימה, בלי class של מצב, בלי title / עזרה / כותרת קרובה של השדה', async () => {
  const names = ['משה כהנוביץ', 'רינה בלומנפלד', 'דוד לוינשטיין'];
  await H29('<div id="app"><div class="panel"><div class="panel-heading">עריכת מבצע</div>'
    + '<div class="form-group"><label for="nm" title="שם המבצע הסודי">שם</label><input id="nm" name="nm" title="ערך סודי"><small class="help-block">ערך סודי בעזרה</small></div>'
    + '<b>כותרת עם ערך סודי</b><div class="form-group"><input name="q" type="number"></div>'
    + '<h4>חברי מועדון</h4><table class="table"><tbody>' + names.map((n, i) => '<tr><td><input type="checkbox" checked> ' + n + '</td><td><button type="button" title="' + n + '">' + n + '</button><span title="' + n + '">i</span><i class="fa fa-user" title="' + n + '"></i></td></tr>').join('') + '</tbody></table>'
    + '<ul class="list-unstyled">' + names.map((n) => '<li><label><input type="checkbox"> ' + n + '</label><button type="button" aria-label="' + n + '">×</button></li>').join('') + '</ul>'
    + '<div class="tags"><span class="tag" title="' + names[0] + '">' + names[0] + '<button type="button">×</button></span></div>'
    + '<button type="button" class="btn btn-primary active" aria-pressed="true" title="מצב"><i class="fa fa-toggle-on"></i></button><button type="button" class="btn btn-default"><i class="fa fa-check-square checked"></i></button>'
    + '</div></div>');
  const r = await page.evaluate(() => CxSel.promoForm(document, { edit: true }));
  const txt = JSON.stringify(r);
  for (const n of names) assert.ok(!txt.includes(n), 'שם בדוח: ' + n + ' ' + txt);
  assert.equal(r.dataN, 3 + 3, 'שדות בתוך טבלה / רשימה – רק נספרים');
  assert.deepEqual(r.fields.map((f) => f.name), ['nm', 'q']);
  assert.ok(!/ערך סודי/.test(txt), 'title / עזרה / כותרת קרובה – לא בעריכה: ' + txt);
  assert.deepEqual(r.icons.map((b) => [b.icon || '', b.cls]), [['fa', 'btn'], ['fa', 'btn']], JSON.stringify(r.icons));
  // בהוספה – title / עזרה כן (ההגבלה רק בעריכה)
  const a = await page.evaluate(() => CxSel.promoForm(document, {}));
  assert.equal(a.fields[0].help, 'ערך סודי בעזרה'); assert.ok(a.fields[0].title);
  assert.ok(!JSON.stringify(a).includes(names[1]), 'גם בהוספה – לא מתוך טבלה / רשימה');
  assert.deepEqual(await page.evaluate(() => ev), []);
});

test('0.1.30 סוג המבצע (#promotionTypeId): רשימה בלי בחירה; בחירה רק באפשרות של הרשימה הזו, רק כשהטקסט תואם ולא נבחרת כבר; טבלאות בטופס – כותרות וכפתורים מחוץ לשורות', async () => {
  const ms = (id, inpId, L, sel) => '<div class="multiselect" tabindex="0" id="' + id + '"><div class="multiselect__select"></div><div class="multiselect__tags"><input id="' + inpId + '" class="multiselect__input" type="text"></div><div class="multiselect__content-wrapper" style="display:none"><ul class="multiselect__content">'
    + L.map((t, i) => '<li class="multiselect__element"><span class="multiselect__option' + (i === sel ? ' multiselect__option--selected' : '') + '" id="' + id + '-o' + i + '"><span>' + t + '</span></span></li>').join('') + '</ul></div></div>';
  await H29('<div id="app"><div class="panel"><div class="panel-body"><div class="form-group"><label>סוג מבצע</label>' + ms('ty', 'promotionTypeId', ['קנה X פריטים', 'קנה/קבל', 'הנחת חשבון'], 2) + '</div>'
    + '<div class="form-group"><label>סוג הנחה</label>' + ms('dt', 'discount_type', ['ש"ח הנחה', 'אחוז הנחה']) + '</div>'
    + '<div class="form-group"><label>ברקודים</label><table class="table"><thead><tr><th>ברקוד</th><th>שם פריט</th></tr></thead><tbody><tr><td>7290000000017</td><td>קוקה קולה</td><td><button type="button" id="rd">מחק</button></td></tr></tbody></table><button type="button" id="ab">הוסף ברקוד</button></div>'
    + '<div class="form-group"><label>פריטים</label><input type="text" placeholder="חיפוש פריט"></div></div></div></div>'
    + '<script>document.querySelectorAll(".multiselect").forEach((k)=>{const w=k.querySelector(".multiselect__content-wrapper");k.addEventListener("focus",()=>{w.style.display="block"});k.addEventListener("keyup",(e)=>{if(e.key==="Escape")w.style.display="none"});k.addEventListener("blur",()=>{w.style.display="none"})});</script>');
  const L = await page.evaluate(() => CxSel.promoTypeList(document));
  assert.deepEqual([L.found, L.kind, L.opened, L.opts], [true, 'multiselect', true, ['קנה X פריטים', 'קנה/קבל', 'הנחת חשבון']]);
  assert.deepEqual(await page.evaluate(() => ev), [], 'רשימה – בלי לחיצה');
  let r = await page.evaluate(() => CxSel.promoTypePick(document, 0, 'קנה/קבל'));
  assert.deepEqual([r.done, r.err], [false, 'mismatch']);
  r = await page.evaluate(() => CxSel.promoTypePick(document, 2, 'הנחת חשבון'));
  assert.deepEqual([r.done, r.err], [false, 'selected'], 'האפשרות הנבחרת – לא לוחצים (לחיצה מבטלת)');
  assert.deepEqual(await page.evaluate(() => ev), []);
  r = await page.evaluate(() => CxSel.promoTypePick(document, 1, 'קנה/קבל'));
  assert.equal(r.done, true);
  assert.deepEqual(await page.evaluate(() => ev), ['ty-o1'], 'לחיצה אחת – רק על האפשרות של #promotionTypeId');
  const P = await page.evaluate(() => CxSel.promoPickers(document, { edit: true }));
  assert.deepEqual(P, [{ kind: 'table', heads: ['ברקוד', 'שם פריט'], btns: ['הוסף ברקוד'] }], 'בעריכה: כותרות וכפתורים מחוץ לשורות, בלי תווית / בורר פריטים');
  const A = await page.evaluate(() => CxSel.promoPickers(document, {}));
  assert.deepEqual(A.map((p) => [p.kind, p.lbl]), [['table', 'ברקודים'], ['items', 'פריטים']]);
  assert.ok(!JSON.stringify(P.concat(A)).includes('7290000000017') && !JSON.stringify(A).includes('קוקה'), 'בלי תוכן שורות');
  // תיקון בודק 0.1.30 (ליקויים 1–2): tr ישירות תחת table (בלי tbody, נבנה ב-DOM); בלי thead – השורה הראשונה רק אם אין בה td
  await H29('<div id="app"><div class="panel"><div class="panel-body"><div class="form-group" id="g1"><button type="button">הוסף פריט</button></div><div class="form-group" id="g2"></div><div class="form-group" id="g3"></div></div></div></div>'
    + '<script>const mk=(t,x)=>{const e=document.createElement(t);if(x)e.textContent=x;return e};const row=(C)=>{const r=mk("tr");for(const [t,x,b] of C){const c=mk(t);if(b){const k=mk("button",x);k.type="button";c.appendChild(k)}else c.textContent=x;r.appendChild(c)}return r};'
    + 'const t1=mk("table");t1.createTHead().appendChild(row([["th","שם פריט"],["th","פעולות",1]]));t1.appendChild(row([["td","קוקה קולה 1.5 ליטר",1],["td","מחק",1]]));document.getElementById("g1").prepend(t1);'
    + 'const t2=mk("table");t2.appendChild(row([["th","קוקה קולה 1.5"],["td","13.90"]]));t2.appendChild(row([["th","ספרייט"],["td","12.40",1]]));document.getElementById("g2").appendChild(t2);'
    + 'const t3=mk("table");t3.appendChild(row([["th","ברקוד"],["th","שם פריט"]]));t3.appendChild(row([["td","7290000000017"],["td","x",1]]));document.getElementById("g3").appendChild(t3);</script>');
  assert.equal(await page.evaluate(() => document.querySelectorAll('tbody').length), 0, 'בלי tbody');
  for (const o of [{ edit: true }, {}]) {
    const T = (await page.evaluate((x) => CxSel.promoPickers(document, x), o)).filter((p) => p.kind === 'table');
    assert.deepEqual(T.map((p) => [p.heads, p.btns]), [[['שם פריט', 'פעולות'], ['פעולות', 'הוסף פריט']], [[], []], [['ברקוד', 'שם פריט'], []]], JSON.stringify(o) + ' ' + JSON.stringify(T));
    const j = JSON.stringify(T);
    for (const v of ['קוקה', 'ספרייט', 'מחק', '13.90', '7290000000017']) assert.ok(!j.includes(v), 'תוכן שורה: ' + v);
  }
  await H29('<div id="app"><select id="promotionTypeId"><option>א</option></select></div>');
  r = await page.evaluate(() => CxSel.promoTypePick(document, 0, 'א'));
  assert.deepEqual([r.done, r.err], [false, 'not-ms'], 'select רגיל – לא בוחרים');
});

test('0.1.31 pw*: בחלון "בחר פריטים למבצע" – בחירה רק בשורה שקוד הפריט שלה זהה בדיוק (0 / 2 → לא בוחרים); "בחר הכל" לעולם לא נלחץ; "שמור מבצע" רק מחוץ לחלון', async () => {
  await page.setContent(`<!doctype html><html dir="rtl"><body><div id="app"><div class="form-group"><label for="name">שם</label><input id="name"></div>
    <button type="button" id="sv">שמור מבצע</button>
    <div class="modal show" role="dialog"><h4>בחר פריטים למבצע</h4><button id="all">בחר הכל</button><span id="cnt">לא נבחרו פריטים</span>
    <input type="text" placeholder="הכנס שם פריט או קוד פריט או ברקוד">
    <div class="ag-header-cell" col-id="c"><span class="ag-header-cell-text">קוד פריט</span></div>
    <div class="ag-row" row-index="0"><input type="checkbox" class="ag-checkbox-input"><div col-id="c">101</div></div>
    <div class="ag-row" row-index="1"><input type="checkbox" class="ag-checkbox-input"><div col-id="c">1010</div></div>
    <div class="ag-row" row-index="2"><input type="checkbox" class="ag-checkbox-input"><div col-id="c">555</div></div>
    <div class="ag-row" row-index="3"><input type="checkbox" class="ag-checkbox-input"><div col-id="c">555</div></div>
    <button id="ps">שמור</button></div></div>
    <script>window.ev=[];document.getElementById('all').onclick=()=>ev.push('all');document.getElementById('sv').onclick=()=>ev.push('save');document.getElementById('ps').onclick=()=>ev.push('psave');</script></body></html>`);
  await page.addScriptTag({ content: SRC });
  const r = await page.evaluate(() => { const X = self.CxSel; return { k: X.pwPick(document), a: X.pwPickSel(document, '10'), b: X.pwPickSel(document, '555'), c: X.pwPickSel(document, '101'), sv: X.pwSave(document), ps: X.pwPickSave(document) }; });
  assert.deepEqual([r.k.open, r.k.cnt, r.k.search, r.k.rows.map((x) => x.code).join()], [true, 0, 1, '101,1010,555,555']);
  assert.deepEqual([r.a.ok, r.a.n, r.b.ok, r.b.n, r.c.ok, r.c.by], [false, 0, false, 2, true, 'cb']);
  assert.deepEqual([r.sv.ok, r.sv.err, r.ps.ok], [false, 'modal', true]);
  const ch = await page.evaluate(() => [...document.querySelectorAll('.ag-checkbox-input')].map((x) => x.checked));
  assert.deepEqual(ch, [true, false, false, false]);
  assert.deepEqual(await page.evaluate(() => window.ev), ['psave']);
});

// ---------- 0.1.51: ערכי האחסון של הסניף, למידת brIds, ההחלטה על שיטה 'ls', כתיבה ל-positive.bo.store_id, אבחון שורות העובדים ----------
const mkStore = (m) => ({ get length() { return Object.keys(m).length; }, key: (i) => Object.keys(m)[i], getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } });
test('0.1.51 brStoreVals: רק מספר שלם קצר יוצא; ערך לא מספרי / ארוך / JSON – רק סוג ואורך, בלי הערך', () => {
  const X = require('../src/lib/selectors.js');
  const L = { 'positive.bo.store_id': '12', 'Service.AutoEmployeeStore': '{"name":"ישראל ישראלי","tz":"012345678"}', storeNm: 'יהודה הנשיא', branchQ: '"7"', shopBig: '1234567890', shopTz: '012345678', other: '99' };
  const r = X.brStoreVals({ localStorage: mkStore(L), sessionStorage: mkStore({ storeX: '5' }) });
  assert.deepEqual(r, [
    { s: 'l', k: 'positive.bo.store_id', v: 12 },
    { s: 'l', k: 'Service.AutoEmployeeStore', t: 'json', len: L['Service.AutoEmployeeStore'].length },
    { s: 'l', k: 'storeNm', t: 'str', len: L.storeNm.length },
    { s: 'l', k: 'branchQ', v: 7 },
    { s: 'l', k: 'shopBig', t: 'json', len: 10 },
    { s: 'l', k: 'shopTz', t: 'str', len: 9 },
    { s: 's', k: 'storeX', v: 5 },
  ]);
  const txt = JSON.stringify(r);
  for (const w of ['ישראל', '012345678', '12345678', 'יהודה', '1234567890']) assert.ok(!txt.includes(w), 'ערך נחשף: ' + w);
  assert.deepEqual(X.brStoreVals({ localStorage: mkStore({ a: '1' }), sessionStorage: null }), []);
  assert.deepEqual(X.brStoreVals({ get localStorage() { throw new Error('denied'); } }), []);
  assert.equal(X.brIdCur(r), 12); assert.equal(X.brIdCur([{ s: 'l', k: 'positive.bo.store_id', t: 'str', len: 3 }]), null); assert.equal(X.brIdCur(null), null);
});
test('0.1.51 brIdLearn: רק שם מתוך names ורק ערך מספרי; עדכון כשהערך השתנה; בלי שינוי → null; שמות שלא ב-names נמחקים', () => {
  const X = require('../src/lib/selectors.js'), N = ['יהודה הנשיא', 'נחל לכיש'];
  const v = (x) => [{ s: 'l', k: 'positive.bo.store_id', v: x }];
  const a = X.brIdLearn(null, null, 'נחל לכיש', v(2), N, 100);
  assert.deepEqual(a, { brIds: { 'נחל לכיש': 2 }, brIdsAt: { 'נחל לכיש': 100 } });
  const b = X.brIdLearn(a.brIds, a.brIdsAt, 'יהודה הנשיא', v(1), N, 200);
  assert.deepEqual(b, { brIds: { 'נחל לכיש': 2, 'יהודה הנשיא': 1 }, brIdsAt: { 'נחל לכיש': 100, 'יהודה הנשיא': 200 } });
  assert.equal(X.brIdLearn(b.brIds, b.brIdsAt, 'יהודה הנשיא', v(1), N, 300), null, 'אותו ערך – בלי כתיבה');
  assert.deepEqual(X.brIdLearn(b.brIds, b.brIdsAt, 'יהודה הנשיא', v(3), N, 300).brIds['יהודה הנשיא'], 3);
  assert.equal(X.brIdLearn(b.brIds, b.brIdsAt, 'סניף אחר', v(9), N, 300), null, 'שם שלא ב-names');
  assert.equal(X.brIdLearn(b.brIds, b.brIdsAt, 'נחל לכיש', [{ s: 'l', k: 'positive.bo.store_id', t: 'str', len: 4 }], N, 300), null, 'ערך לא מספרי');
  assert.equal(X.brIdLearn(null, null, 'נחל לכיש', [{ s: 's', k: 'positive.bo.store_id', v: 2 }], N, 300), null, 'רק localStorage');
  assert.deepEqual(X.brIdLearn({ ישן: 5 }, { ישן: 1 }, 'נחל לכיש', v(2), N, 300), { brIds: { 'נחל לכיש': 2 }, brIdsAt: { 'נחל לכיש': 300 } });
});
test('0.1.51 brLsPlan: רק כשמופעל, הערך של היעד ידוע, הנוכחי מספרי ושונה, ואין סניף אחר עם אותו ערך', () => {
  const X = require('../src/lib/selectors.js'), ids = { 'יהודה הנשיא': 1, 'נחל לכיש': 2 };
  const v = (x) => [{ s: 'l', k: 'positive.bo.store_id', v: x }];
  assert.deepEqual(X.brLsPlan(ids, 'יהודה הנשיא', v(2), true), { go: true, id: 1, cur: 2 });
  assert.deepEqual(X.brLsPlan(ids, 'יהודה הנשיא', v(2), false), { go: false, why: 'off' });
  assert.deepEqual(X.brLsPlan({ 'נחל לכיש': 2 }, 'יהודה הנשיא', v(2), true), { go: false, why: 'unk' });
  assert.deepEqual(X.brLsPlan(null, 'יהודה הנשיא', v(2), true), { go: false, why: 'unk' });
  assert.deepEqual(X.brLsPlan(ids, 'יהודה הנשיא', [{ s: 'l', k: 'positive.bo.store_id', t: 'json', len: 9 }], true), { go: false, why: 'nocur' });
  assert.deepEqual(X.brLsPlan(ids, 'יהודה הנשיא', v(1), true), { go: false, why: 'same' });
  assert.deepEqual(X.brLsPlan({ 'יהודה הנשיא': 1, 'נחל לכיש': 1 }, 'יהודה הנשיא', v(2), true), { go: false, why: 'amb' });
});
// 0.1.57 (כספית האמיתית: brIds עם אותו ערך לשני הסניפים – המעבר נכשל ב-'same'): לא לומדים ערך שסניף אחר מחזיק; מיפוי כפול נמחק משני השמות
test('0.1.57 brIdLearn: ערך שסניף אחר מחזיק – לא נלמד; ערך כפול במיפוי – נמחק מכל השמות; למידה רגילה ללא שינוי', () => {
  const X = require('../src/lib/selectors.js'), N = ['יהודה הנשיא', 'נחל לכיש'];
  const v = (x) => [{ s: 'l', k: 'positive.bo.store_id', v: x }];
  const ok = { brIds: { 'יהודה הנשיא': 6, 'נחל לכיש': 4 }, brIdsAt: { 'יהודה הנשיא': 100, 'נחל לכיש': 200 } };
  // השם המוצג "יהודה הנשיא" והערך באחסון עדיין של נחל לכיש → בלי שינוי
  assert.equal(X.brIdLearn(ok.brIds, ok.brIdsAt, 'יהודה הנשיא', v(4), N, 300), null);
  assert.equal(X.brIdLearn({ 'נחל לכיש': 4 }, { 'נחל לכיש': 200 }, 'יהודה הנשיא', v(4), N, 300), null, 'גם כשליעד אין עדיין ערך');
  // מיפוי כפול (כמו בדוח) – נמחק משני השמות, גם בלי ערך באחסון / עם ערך שלא נלמד
  const dup = { 'יהודה הנשיא': 4, 'נחל לכיש': 4 }, dupAt = { 'יהודה הנשיא': 300, 'נחל לכיש': 200 };
  assert.deepEqual(X.brIdLearn(dup, dupAt, 'יהודה הנשיא', [], N, 400), { brIds: {}, brIdsAt: {} });
  assert.deepEqual(X.brIdLearn(dup, dupAt, 'סניף אחר', v(9), N, 400), { brIds: {}, brIdsAt: {} });
  assert.deepEqual(dup, { 'יהודה הנשיא': 4, 'נחל לכיש': 4 }, 'הקלט לא משתנה');
  // תיקון + למידה נכונה באותה קריאה
  assert.deepEqual(X.brIdLearn(dup, dupAt, 'נחל לכיש', v(4), N, 400), { brIds: { 'נחל לכיש': 4 }, brIdsAt: { 'נחל לכיש': 400 } });
  // ערך כפול רק בין שניים מתוך שלושה – השלישי נשאר
  assert.deepEqual(X.brIdLearn({ א: 1, ב: 1, ג: 2 }, { א: 1, ב: 1, ג: 1 }, 'ג', v(2), ['א', 'ב', 'ג'], 5), { brIds: { ג: 2 }, brIdsAt: { ג: 1 } });
  // למידה רגילה – כמו קודם
  assert.deepEqual(X.brIdLearn(ok.brIds, ok.brIdsAt, 'יהודה הנשיא', v(7), N, 500), { brIds: { 'יהודה הנשיא': 7, 'נחל לכיש': 4 }, brIdsAt: { 'יהודה הנשיא': 500, 'נחל לכיש': 200 } });
  assert.equal(X.brIdLearn(ok.brIds, ok.brIdsAt, 'נחל לכיש', v(4), N, 500), null);
  assert.deepEqual(X.brIdLearn({ 'נחל לכיש': 4 }, { 'נחל לכיש': 200 }, 'יהודה הנשיא', v(6), N, 500), { brIds: { 'נחל לכיש': 4, 'יהודה הנשיא': 6 }, brIdsAt: { 'נחל לכיש': 200, 'יהודה הנשיא': 500 } });
});
test('0.1.57 brLsPlan: מיפוי כפול → amb לפני same / nocur', () => {
  const X = require('../src/lib/selectors.js'), dup = { 'יהודה הנשיא': 4, 'נחל לכיש': 4 };
  const v = (x) => [{ s: 'l', k: 'positive.bo.store_id', v: x }];
  assert.deepEqual(X.brLsPlan(dup, 'יהודה הנשיא', v(4), true), { go: false, why: 'amb' }, 'הערך הנוכחי שווה למיפוי הכפול – amb, לא same');
  assert.deepEqual(X.brLsPlan(dup, 'יהודה הנשיא', [], true), { go: false, why: 'amb' });
  assert.deepEqual(X.brLsPlan({ 'יהודה הנשיא': 6, 'נחל לכיש': 4 }, 'יהודה הנשיא', v(6), true), { go: false, why: 'same' });
  assert.deepEqual(X.brLsPlan({ 'יהודה הנשיא': 6, 'נחל לכיש': 4 }, 'יהודה הנשיא', v(4), true), { go: true, id: 6, cur: 4 });
  assert.deepEqual(X.brLsPlan(dup, 'יהודה הנשיא', v(4), false), { go: false, why: 'off' });
});
// 0.1.57 סבב בדיקה 1: "הקודם" (רק לציור מחדש של עמוד ברשימת העובדים) – רק לפי ref / data-ref="btPrevious"; ב-RTL הסמלים מוחלפים
test('0.1.57 pvNext(doc, "prev"): רק btPrevious; מושבת → disabled; בלי ref → not-found בלי לחיצה; "הבא" ללא שינוי', async () => {
  const H = (body) => page.setContent('<!doctype html><html dir="rtl"><body>' + body + '<script>window.ev=[];document.addEventListener("click",(e)=>ev.push(e.target.id||e.target.tagName),true)</script></body></html>').then(() => page.addScriptTag({ content: SRC }));
  const b = (id, ref, ic, dis, al) => '<div id="' + id + '" class="ag-button ag-paging-button' + (dis ? ' ag-disabled' : '') + '"' + (ref ? ' ref="' + ref + '"' : '') + ' role="button" aria-label="' + (al || '') + '"><span class="ag-icon ag-icon-' + ic + '"></span></div>';
  const P = (prev) => '<div class="ag-paging-panel"><span class="ag-paging-page-summary-panel">' + b('f', 'btFirst', 'last') + prev + b('n', 'btNext', 'previous') + b('l', 'btLast', 'first') + '</span></div>';
  await H(P(b('p', 'btPrevious', 'next')));
  assert.deepEqual(await page.evaluate(() => CxSel.pvNext(document, 'prev')), { found: true, done: true });
  assert.deepEqual(await page.evaluate(() => ev), ['p']);
  await H(P(b('p', 'btPrevious', 'next')));
  assert.deepEqual(await page.evaluate(() => CxSel.pvNext(document)), { found: true, done: true });
  assert.deepEqual(await page.evaluate(() => ev), ['n'], '"הבא" – רק btNext');
  await H(P(b('p', 'btPrevious', 'next', true)));
  assert.deepEqual(await page.evaluate(() => CxSel.pvNext(document, 'prev')), { found: true, done: false, err: 'disabled' });
  await H(P(b('p', '', 'previous', false, 'Previous Page')));
  const r = await page.evaluate(() => CxSel.pvNext(document, 'prev'));
  assert.equal(r.found, false);
  assert.deepEqual(await page.evaluate(() => ev), [], 'בלי ref – לא לוחצים (גם לא לפי סמל / aria-label)');
});
test('0.1.51 brStoreSet: כותב רק את positive.bo.store_id באותה צורה; ערך נוכחי לא מספרי – לא נוגע; החזרה מדויקת של הערך הקודם', () => {
  const X = require('../src/lib/selectors.js');
  const m = { 'positive.bo.store_id': '2', 'Service.AutoEmployeeStore': '{"a":1}' }, w = { localStorage: mkStore(m) };
  const a = X.brStoreSet(w, 1, null);
  assert.deepEqual(a, { ok: true, prev: '2' });
  assert.deepEqual(m, { 'positive.bo.store_id': '1', 'Service.AutoEmployeeStore': '{"a":1}' });
  assert.deepEqual(X.brStoreSet(w, null, a.prev), { ok: true, prev: '1' }); assert.equal(m['positive.bo.store_id'], '2');
  const q = { 'positive.bo.store_id': '"2"' };
  assert.equal(X.brStoreSet({ localStorage: mkStore(q) }, 1, null).ok, true); assert.equal(q['positive.bo.store_id'], '"1"', 'אותה צורה (מירכאות)');
  const t = { 'positive.bo.store_id': '{"id":2}' };
  assert.deepEqual(X.brStoreSet({ localStorage: mkStore(t) }, 1, null), { ok: false, why: 'cur' }); assert.equal(t['positive.bo.store_id'], '{"id":2}');
  const n = {};
  assert.deepEqual(X.brStoreSet({ localStorage: mkStore(n) }, 1, null), { ok: false, why: 'cur' }); assert.deepEqual(n, {}, 'אין מפתח – לא יוצרים');
  assert.deepEqual(X.brStoreSet(w, 1.5, null), { ok: false, why: 'cur' });
  assert.deepEqual(X.brStoreSet(w, null, 'abc'), { ok: false, why: 'val' }); assert.equal(m['positive.bo.store_id'], '2');
});
test('0.1.51 empRowDiag: סוגי פקדים רק דרך הרשימה הלבנה, "שעות לעובד" מוסתר / ב-title, תאים לא ריקים – בלי שמות', async () => {
  await page.setContent(`<div id="g">
    <div class="ag-row" row-index="0"><div col-id="nm">ישראל ישראלי</div><div col-id="tz">012345678</div><div col-id="x"></div><div col-id="act"><button>עריכה</button><button>שעות לעובד</button></div></div>
    <div class="ag-row" row-index="1"><div col-id="nm">משה כהן</div><div col-id="act"><button>עריכה</button><a style="display:none">שעות לעובד</a><button>הצג משה</button></div></div>
    <div class="ag-row" row-index="2"><div col-id="nm">דנה לוי</div><div col-id="act"><i title="שעות לעובד" class="fa fa-clock"></i><span title="פרטי דנה לוי">i</span></div></div>
  </div>`);
  await page.addScriptTag({ content: SRC });
  const r = await page.evaluate(() => [0, 1, 2].map((k) => self.CxSel.empRowDiag([document.querySelector('[row-index="' + k + '"]')])));
  assert.deepEqual(r[0], { k: ['button', 'button:hrs'], c: 3 });
  assert.deepEqual(r[1], { k: ['button', 'a:hrs-hid', 'button:הצג'], c: 2 });
  assert.deepEqual(r[2], { k: ['i:hrs-ttl', 'span'], c: 2 });
  const txt = JSON.stringify(r);
  for (const w of ['ישראל', '012345678', 'משה', 'דנה', 'לוי', 'עריכה', 'פרטי']) assert.ok(!txt.includes(w), 'נחשף: ' + w);
});
test('0.1.51 (סבב בדיקה 1): החזרה בצורה עם מירכאות מדויקת; brStoreRaw; brLsPlan – rd1 כשהסבב השני לא רץ ו-off כש-lsSet כבוי; selectors.json branch.lsSet', () => {
  const X = require('../src/lib/selectors.js');
  const q = { 'positive.bo.store_id': '"2"' }, w = { localStorage: mkStore(q) };
  assert.deepEqual(X.brStoreRaw(w), { raw: '"2"', v: 2 });
  const a = X.brStoreSet(w, 1, null);
  assert.deepEqual([a, q['positive.bo.store_id']], [{ ok: true, prev: '"2"' }, '"1"']);
  assert.deepEqual(X.brStoreSet(w, null, a.prev), { ok: true, prev: '"1"' });
  assert.equal(q['positive.bo.store_id'], '"2"', 'בדיוק כמו שהיה, עם המירכאות');
  assert.equal(X.brStoreRaw({ localStorage: mkStore({ 'positive.bo.store_id': '{"id":2}' }) }), null);
  assert.equal(X.brStoreRaw({ localStorage: mkStore({ 'positive.bo.store_id': '1234567' }) }), null, 'יותר מ-6 ספרות');
  assert.equal(X.brStoreRaw({ localStorage: mkStore({}) }), null);
  const ids = { 'יהודה הנשיא': 1, 'נחל לכיש': 2 }, v = [{ s: 'l', k: 'positive.bo.store_id', v: 2 }];
  assert.deepEqual(X.brLsPlan(ids, 'יהודה הנשיא', v, { on: true, rd2: true }), { go: true, id: 1, cur: 2 });
  assert.deepEqual(X.brLsPlan(ids, 'יהודה הנשיא', v, { on: true, rd2: false }), { go: false, why: 'rd1' });
  assert.deepEqual(X.brLsPlan(ids, 'יהודה הנשיא', v, { on: false, rd2: true }), { go: false, why: 'off' });
  assert.equal(SEL.branch.lsSet, true, 'מופעל במשלוח; false מכבה (brCfg: lsSet === true בלבד)');
});
