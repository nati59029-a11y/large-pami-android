'use strict';
// ספיישל פרינט, שלב 7ב: ממשק sp.js מול אמולטורים אמיתיים (Auth, Firestore, Functions) עם החוקים והפונקציות של הענף. מסך 360px.
// Google ושליחת מייל בפועל מדומים בצד הדפדפן בלבד (page.route על spSend / חלון חיבור Gmail); כל השאר – השרת האמיתי באמולטור.
// שימוש: node ui-sp.js <www-dir> [out.json] [shots-dir]   (בתוך emulators:exec, כמו ui-admin.js)
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const FS = process.env.FIRESTORE_EMULATOR_HOST, AU = process.env.FIREBASE_AUTH_EMULATOR_HOST, ST = process.env.FIREBASE_STORAGE_EMULATOR_HOST, FN = process.env.FUNCTIONS_EMULATOR_HOST;
const port = (h) => +h.split(':')[1];
const P = 'demo-largpeami';
const sv = (v) => ({ stringValue: v }), bv = (v) => ({ booleanValue: v }), iv = (v) => ({ integerValue: String(v) });
const out = {}; let fail = 0;
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const DOCS = `http://${FS}/v1/projects/${P}/databases/(default)/documents/`;
async function put(p, fields) {
  const r = await fetch(DOCS + p, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed ' + p + ' ' + r.status + ' ' + await r.text());
}
const flat = (v) => v.stringValue !== undefined ? v.stringValue : v.booleanValue !== undefined ? v.booleanValue : v.integerValue !== undefined ? +v.integerValue : v.doubleValue !== undefined ? v.doubleValue : v.arrayValue ? (v.arrayValue.values || []).map(flat) : v.mapValue ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, flat(x)])) : null;
async function getDoc(p) { const r = await fetch(DOCS + p, { headers: { Authorization: 'Bearer owner' } }); if (r.status === 404) return null; const j = await r.json(); return Object.fromEntries(Object.entries(j.fields || {}).map(([k, v]) => [k, flat(v)])); }
async function list(p) { const r = await fetch(DOCS + p + '?pageSize=300', { headers: { Authorization: 'Bearer owner' } }); const j = await r.json(); return (j.documents || []).map((d) => ({ id: d.name.split('/').pop(), d: Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, flat(v)])) })); }
async function signUp(email) {
  const r = await fetch(`http://${AU}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'pw-123456', returnSecureToken: true }) });
  const j = await r.json(); if (!j.localId) throw new Error('signUp ' + JSON.stringify(j)); return j.localId;
}
const ft = (o) => ({ mapValue: { fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, bv(v)])) } });
async function seedBiz(id, features) {
  await put('b/' + id, { name: sv('עסק ' + id), status: sv('active'), dataRoot: sv('b'), schemaVersion: iv(1), features: ft(features || {}), brand: { mapValue: { fields: { name: sv('עסק ' + id), logoPath: sv(''), base: sv('dark-gold'), colors: { mapValue: { fields: {} } } } } } });
}
async function seedMember(biz, email, role, perms) {
  const uid = await signUp(email);
  await put('users/' + uid, { bizId: sv(biz), role: sv(role), active: bv(true), bizStatus: sv('active'), email: sv(email) });
  if (role === 'admin') await put(`b/${biz}/admins/${uid}`, { email: sv(email) });
  else await put(`b/${biz}/staff/${uid}`, Object.assign({ active: bv(true), email: sv(email), name: sv(email.split('@')[0]), role: sv('employee') }, perms ? { perms: ft(perms) } : {}));
  return uid;
}
const R = process.env.RUN || ''; // אמולטור מתמשך (פיתוח): סיומת ייחודית לכל הרצה
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const [www, outFile, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const cfg = { fwd: { 8080: port(FS), 9099: port(AU), 9199: port(ST), 5001: port(FN) } };
  const browser = await H.launch();
  const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: true }); };
  const logs = [];
  const open = async (email, label) => {
    const { ctx, page } = await H.newPage(browser, www, cfg, logs, label);
    await page.setViewportSize({ width: 360, height: 740 });
    page.__con = [];
    page.on('console', (m) => { if (m.type() === 'error') page.__con.push(m.text()); });
    await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; window.__toasts = []; const ob = () => new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.classList && n.classList.contains('toast')) window.__toasts.push(n.textContent); }))).observe(document.documentElement, { childList: true, subtree: true }); if (document.documentElement) ob(); else document.addEventListener('DOMContentLoaded', ob); });
    await H.login(page, email);
    await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
    return { ctx, page };
  };
  const wait = (page, ms) => H.settle(page, ms || 1200);
  const toasts = (page) => page.evaluate(() => window.__toasts.slice());
  const lastToast = async (page) => { const t = await toasts(page); return t[t.length - 1] || ''; };
  const body = (page) => page.evaluate(() => document.body.innerText);
  const view = (page, v) => page.evaluate((x) => { NAV = [{ v: x }]; render(0); }, v);
  const tab = async (page, k) => { await page.click(`[data-a=spTab][data-k=${k}]`); await wait(page, 700); };
  const until = async (page, fn, ms) => { for (let i = 0; i < (ms || 40); i++) { if (await page.evaluate(fn).catch(() => false)) return true; await sleep(250); } return false; };
  const dlgTxt = (page) => page.evaluate(() => (document.querySelector('#dlg[open]') || { innerText: '' }).innerText);

  // ---------- הכנה ----------
  await seedBiz('spb'+R, { sp: true });
  await seedBiz('plain'+R, {});
  await seedMember('spb'+R, `mgr${R}@x.co`, 'admin');
  await seedMember('spb'+R, `emp${R}@x.co`, 'worker', { sp: true });
  await seedMember('spb'+R, `nop${R}@x.co`, 'worker', {});
  await seedMember('plain'+R, `pm${R}@x.co`, 'admin');
  const SHOP = 'shop@sp-biz.example';

  // ---------- עסק בלי sp: אין שינוי ----------
  let { ctx: c0, page: p0 } = await open(`pm${R}@x.co`, 'plain');
  await view(p0, 'more'); await wait(p0, 1200);
  let st = await p0.evaluate(() => ({ menu: document.body.innerHTML.includes('data-v="sp"'), on: SP.on(), V: typeof V.sp }));
  check('1 עסק בלי sp: אין כפתור בתפריט, SP.on() כבוי', !st.menu && !st.on, st);
  await c0.close();

  // ---------- עובד בלי הרשאת sp ----------
  let { ctx: cn, page: pn } = await open(`nop${R}@x.co`, 'nop');
  await view(pn, 'wkMore'); await wait(pn, 1200);
  st = await pn.evaluate(() => ({ menu: document.body.innerHTML.includes('data-v="sp"'), on: SP.on() }));
  check('2 עובד בלי sp: אין כפתור, SP.on() כבוי', !st.menu && !st.on, st);
  await cn.close();

  // ---------- מנהל ----------
  let { ctx: cm, page: pm } = await open(`mgr${R}@x.co`, 'mgr');
  // spSend מדומה (שליחה בפועל מחוץ לטווח): התשובה נקבעת בבדיקה
  let sendMode = 'sent'; const sendReqs = [];
  await pm.route('**/spSend', async (route) => { const b = JSON.parse(route.request().postData() || '{}').data || {}; sendReqs.push(b); const r = sendMode === 'fail' ? { st: 'fail' } : sendMode === 'text' ? { st: 'text', kind: b.kind, text: 'שלום, בדיקה', wa: '972501234567', ch: 'wa' } : sendMode === 'wafb' ? { st: 'sent', via: 'smtp', fb: true, wa: { ok: false, why: 'no-tpl' } } : { st: sendMode }; await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: Object.assign({ ok: true }, r) }) }); });
  await view(pm, 'more'); await wait(pm, 1200);
  st = await pm.evaluate(() => ({ menu: document.body.innerHTML.includes('data-v="sp"'), on: SP.on() }));
  check('3 מנהל: כפתור "ספיישל פרינט" בתפריט "עוד"', st.menu && st.on, st);
  await pm.click('[data-v=sp]'); await wait(pm, 2500);
  let t = await body(pm);
  check('4 מסך ראשי: לשוניות (כולל מייל וניהול) ואריחי סוגי חבילות מהמקור', ['ראשי', 'לקוחות', 'חבילות', 'ניהול', 'הדפסה', 'יומן', 'מייל', 'בסיס A4', 'מוסדית A4'].every((w) => t.includes(w)), t.slice(0, 200));
  await shot(pm, '01-ראשי-360');

  // מכירה ללקוח חדש (spLoad עם cust), מצב ברירת מחדל "לשאול" => טיוטה
  await pm.click('[data-a=spPickT][data-id=basic]'); await wait(pm, 500);
  await pm.fill('form[data-f=spSell] [name=n]', 'דנה כהן'); await pm.fill('form[data-f=spSell] [name=ph]', '050-1234567'); await pm.fill('form[data-f=spSell] [name=em]', 'dana@cust.example');
  await pm.click('form[data-f=spSell] button.btn.w');
  const draftOk = await until(pm, () => !!document.querySelector('#dlg[open] .sp-draft'));
  let dt = await dlgTxt(pm);
  check('5 מכירה: חבילה נוצרה, ומצב "לשאול" מציג טיוטת מייל לאישור', draftOk && /אישור לפני שליחה/.test(dt) && /דנה/.test(dt), dt.slice(0, 160));
  const packs = await list(`b/spb${R}/spp`), custs = await list(`b/spb${R}/spc`);
  check('6 בשרת: כרטיסייה אחת ביתרה 800 ₪ (80000 אגורות), לקוח אחד', packs.length === 1 && packs[0].d.bal === 80000 && custs.length === 1 && custs[0].d.em === 'dana@cust.example', { packs: packs.map((x) => x.d.bal), custs: custs.length });
  await shot(pm, '02-טיוטת-מייל-360');
  // "שלח" – שליחה מדומה נכשלה, אחר כך הצליחה (אותו חלון, מצב לכל פעולה)
  sendMode = 'fail';
  await pm.click('[data-a=spDraftSend]'); await until(pm, () => /נכשלה/.test((document.querySelector('#dlg[open]') || { innerText: '' }).innerText));
  dt = await dlgTxt(pm);
  check('7 שליחה שנכשלה: הודעת כשל בחלון, אפשר לנסות שוב', /נכשלה/.test(dt) && !!(await pm.$('[data-a=spDraftSend]')), dt.slice(-80));
  sendMode = 'sent';
  await pm.click('[data-a=spDraftSend]'); await until(pm, () => !document.querySelector('#dlg[open]'));
  check('8 שליחה שהצליחה: החלון נסגר וההודעה "נשלח"', /נשלח/.test(await lastToast(pm)) && sendReqs.length === 2 && sendReqs[0].kind === 'load' && /^[A-Za-z0-9_-]{8,64}$/.test(sendReqs[0].reqId) && sendReqs[0].reqId !== sendReqs[1].reqId, { toast: await lastToast(pm), n: sendReqs.length, k: sendReqs[0] && sendReqs[0].kind, same: sendReqs[0] && sendReqs[1] && sendReqs[0].reqId === sendReqs[1].reqId });

  // הדפסה: הערכת עלות מ-SpCalc = החיוב בשרת
  await tab(pm, 'print');
  await pm.fill('#sp-pf [name=qty]', '100'); await wait(pm, 400);
  const pv = await pm.evaluate(() => document.querySelector('#sp-pv').innerText); console.log('DBG qty', await pm.inputValue('#sp-pf [name=qty]'), await pm.evaluate(()=>document.activeElement&&document.activeElement.name));
  check('9 תצוגה מקדימה: 100 דפי A4 צבע = ₪80.00 ויתרה אחרי ₪720.00', /80\.00/.test(pv) && /720\.00/.test(pv), pv);
  await pm.evaluate(() => rerender()); await wait(pm, 300);
  check('9ב הצגה מחדש של המסך לא מוחקת את מה שהוקלד בטופס ההדפסה', (await pm.inputValue('#sp-pf [name=qty]')) === '100' && /80\.00/.test(await pm.evaluate(() => document.querySelector('#sp-pv').innerText)), await pm.inputValue('#sp-pf [name=qty]'));
  await shot(pm, '03-הדפסה-360');
  // מצב "אוטומטי" לשימוש: ראו להלן; קודם בלי שליחה (mail:skip לא נחוץ – מצב "לשאול" יחזיר טיוטה, נדלג)
  await pm.click('#sp-pf button.btn.w'); await until(pm, () => !!document.querySelector('#dlg[open] .sp-draft'));
  await pm.click('[data-a=spDraftSkip]'); await wait(pm, 600);
  const pk = (await list(`b/spb${R}/spp`))[0], logs1 = await list(`b/spb${R}/spl`);
  check('10 הדפסה נרשמה בשרת: יתרה 72000, שורת use בעלות 8000', pk.d.bal === 72000 && logs1.some((x) => x.d.k === 'use' && x.d.cost === 8000), { bal: pk.d.bal, ks: logs1.map((x) => x.d.k) });
  // שני דפדפנים רואים אותה יתרה
  let { ctx: ce, page: pe } = await open(`emp${R}@x.co`, 'emp');
  await view(pe, 'wkMore'); await wait(pe, 1200);
  const empMenu = await pe.evaluate(() => document.body.innerHTML.includes('data-v="sp"'));
  await pe.click('[data-v=sp]'); await wait(pe, 2500); await tab(pe, 'packs');
  const balE = await pe.evaluate(() => (document.querySelector('.sp-pc .big') || {}).innerText), balM = await (async () => { await tab(pm, 'packs'); return pm.evaluate(() => (document.querySelector('.sp-pc .big') || {}).innerText); })();
  const tabsE = await pe.evaluate(() => [...document.querySelectorAll('.sp-tabs .chip')].map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
  check('11 עובד עם sp: כפתור בתפריט; אותה יתרה כמו המנהל (₪720.00); בלי לשוניות ניהול/מייל', empMenu && balE === balM && /720\.00/.test(balE) && !tabsE.some((x) => /ניהול|מייל/.test(x)), { balE, balM, tabsE });
  check('12 עובד: בלי כפתורי תיקון יתרה', !(await pe.$('[data-a=spAdjDlg]')), null);
  await ce.close();

  // ביטול הדפסה (spVoid) וטיוטה
  await tab(pm, 'log');
  await pm.click('[data-a=spVoid]'); await pm.click('[data-a=yes]'); await until(pm, () => !!document.querySelector('#dlg[open] .sp-draft') || window.__toasts.some((x) => /בוטלה/.test(x)));
  if (await pm.$('#dlg[open] .sp-draft')) await pm.click('[data-a=spDraftSkip]');
  await wait(pm, 800);
  const pk2 = (await list(`b/spb${R}/spp`))[0];
  check('13 ביטול הדפסה: היתרה חזרה ל-80000', pk2.d.bal === 80000, pk2.d.bal);

  // תיקון יתרה והעברה
  await tab(pm, 'packs');
  await pm.click('[data-a=spAdjDlg]'); await wait(pm, 400);
  await pm.fill('form[data-f=spAdj] [name=bal]', '700'); await pm.fill('form[data-f=spAdj] [name=note]', 'תיקון בדיקה');
  await pm.click('form[data-f=spAdj] button.btn.w'); await until(pm, () => !!document.querySelector('#dlg[open] .sp-draft') || window.__toasts.some((x) => /עודכנה/.test(x)));
  if (await pm.$('#dlg[open] .sp-draft')) await pm.click('[data-a=spDraftSkip]');
  await wait(pm, 800);
  const pk3 = (await list(`b/spb${R}/spp`))[0];
  check('14 תיקון יתרה ל-₪700: delta נשלח כהפרש, בשרת 70000', pk3.d.bal === 70000, pk3.d.bal);

  // לקוח שני + העברה
  await tab(pm, 'cust');
  await pm.fill('form[data-f=spCustAdd] [name=n]', 'יוסי לוי'); await pm.click('form[data-f=spCustAdd] button.btn.w'); await wait(pm, 1200);
  await tab(pm, 'packs'); await pm.click('[data-a=spAdjDlg]'); await wait(pm, 400);
  check('15 העברה: חלון התיקון כולל טופס "העברה ללקוח אחר"', !!(await pm.$('form[data-f=spXfer]')), null);
  const yossi = (await list(`b/spb${R}/spc`)).find((x) => x.d.n === 'יוסי לוי');
  await pm.selectOption('form[data-f=spXfer] [name=to]', yossi.id); await pm.click('form[data-f=spXfer] button.btn.w');
  await until(pm, () => !!document.querySelector('#dlg[open] .sp-draft') || window.__toasts.some((x) => /הועברה/.test(x)));
  if (await pm.$('#dlg[open] .sp-draft')) await pm.click('[data-a=spDraftSkip]');
  await wait(pm, 800);
  const pk4 = (await list(`b/spb${R}/spp`))[0];
  check('16 הכרטיסייה עברה ללקוח השני (ללא שינוי יתרה)', pk4.d.c === yossi.id && pk4.d.bal === 70000, { c: pk4.d.c === yossi.id, bal: pk4.d.bal });

  // חבילה פגה: מחיקה בתום תוקף – מוצגת בכרטיסייה וביומן
  const exId = 'p_expseed01';
  await put(`b/spb${R}/spp/` + exId, { c: sv(custs[0].id), t: sv('basic'), tn: sv('בסיס A4'), start: sv('2020-01-01'), exp: sv('2025-01-01'), price: iv(80000), bal: iv(0), wiped: iv(12345), wipedOn: sv('2025-01-02'), pay: iv(1), at: iv(Date.now() - 1e6), by: sv('x') });
  await put(`b/spb${R}/spl/x_` + exId, { p: sv(exId), c: sv(custs[0].id), k: sv('exp'), amt: iv(-12345), bal: iv(0), wiped: iv(12345), at: iv(Date.now() - 5e5), by: sv(''), reqId: sv('x_' + exId) });
  await pm.evaluate(() => SP.load(1)); await wait(pm, 1500); await tab(pm, 'cust'); await tab(pm, 'packs');
  t = await body(pm);
  check('17 כרטיסייה שפגה: "היתרה (₪123.45) נמחקה בתום התוקף"', /היתרה \(₪123\.45\) נמחקה בתום התוקף/.test(t), t.match(/היתרה[^\n]*נמחקה[^\n]*/g));
  await tab(pm, 'log'); t = await body(pm);
  check('18 יומן: שורת k:exp "נמחקה בתום התוקף" בסכום ₪123.45', /נמחקה בתום התוקף/.test(t) && /123\.45/.test(t), null);

  // הגדרות מייל
  await tab(pm, 'mail'); await until(pm, () => !document.querySelector('#sp-gmb'), 30); t = await body(pm);
  check('19 מסך מייל: מצב Gmail "לא מחובר" (או "לא הוגדר בשרת"), מצבים לכל פעולה ותוכן כולל מתג קישור', /לא מחובר|עדיין לא הוגדר/.test(t) && /הודעות ללקוח/.test(t) && /קישור לאזור האישי/.test(t), t.slice(0, 300));
  await shot(pm, '04-הגדרות-מייל-360');
  await pm.click('[data-a=spGmCon]'); await until(pm, () => !!(window.__opened || []).length || !!document.querySelector('#sp-gmm'), 40); await wait(pm, 400);
  const op = await pm.evaluate(() => ({ opened: window.__opened || [], msg: (document.querySelector('#sp-gmm') || {}).innerText, href: location.href, ow: String(window.open).slice(0, 60) })); console.log('DBG', JSON.stringify(op));
  check('20 "חבר Gmail": נפתחת כתובת Google בדפדפן חיצוני (או הודעת שגיאה ברורה אם השרת לא מוגדר)', (op.opened.length === 1 && /^https?:\/\/.+client_id=/.test(op.opened[0])) || /נכשל|לא הוגדר/.test(op.msg || ''), op);
  // "מחובר" – מדמים את חזרת ההרשאה (spcfg/main.gm נכתב בשרת על ידי spOAuthCb בפועל)
  await put(`b/spb${R}/spcfg/main`, { gm: { mapValue: { fields: { addr: sv(SHOP), st: sv('ok'), at: iv(Date.now()), by: sv('x') } } } });
  await pm.click('[data-a=spGmRef]'); await until(pm, () => /מחובר/.test(document.body.innerText) && !/לא מחובר/.test(document.body.innerText), 40); t = await body(pm);
  check('21 אחרי חזרה מ-Google ורענון: "מחובר" עם הכתובת, כפתורי בדיקה וניתוק', /מחובר/.test(t) && t.includes(SHOP) && !!(await pm.$('[data-a=spGmTest]:not([disabled])')) && !!(await pm.$('[data-a=spGmOff]')), t.slice(0, 160));
  // שינוי מצב: הדפסה = אוטומטי, תוכן בלי היסטוריה, שם שולח
  await pm.selectOption('form[data-f=spMailSave] [name=m_use]', 'auto'); await pm.uncheck('form[data-f=spMailSave] [name=i_hist]'); await pm.fill('form[data-f=spMailSave] [name=name]', 'ספיישל בדיקה');
  await pm.click('form[data-f=spMailSave] button.btn.w'); await until(pm, () => window.__toasts.some((x) => /נשמרו/.test(x)));
  const cf = await getDoc(`b/spb${R}/spcfg/main`);
  check('22 שמירת הגדרות מייל: modes.use=auto, inc.hist=false, name, והחיבור (gm) לא נפגע', cf && cf.mail && cf.mail.modes.use === 'auto' && cf.mail.modes.load === 'auto' && cf.mail.inc.hist === false && cf.mail.inc.link === true && cf.mail.name === 'ספיישל בדיקה' && cf.gm && cf.gm.addr === SHOP, cf && { mail: cf.mail, gm: cf.gm && cf.gm.addr });
  // "מייל בדיקה" ו"נתק"
  await pm.click('[data-a=spGmOff]'); await pm.click('[data-a=yes]'); await until(pm, () => /לא מחובר/.test(document.body.innerText), 40);
  const cf2 = await getDoc(`b/spb${R}/spcfg/main`);
  check('23 ניתוק: gm נמחק ממסמך ההגדרות, ההגדרות האחרות נשארו', cf2 && !cf2.gm && cf2.mail && cf2.mail.modes.use === 'auto', cf2 && Object.keys(cf2));

  // מצב "אוטומטי": התשובה כוללת mail (מדומה במקור השרת בפועל – כאן רק ההצגה): הדפסה חדשה, mail.st
  await tab(pm, 'print'); await pm.selectOption('#sp-pf [name=p]', { index: 0 }).catch(() => {});
  await pm.route('**/spUse', async (route) => { const resp = await route.fetch({ url: route.request().url().replace(':5001', ':' + port(FN)) }); const j = await resp.json(); j.result = Object.assign({}, j.result, { mail: { st: 'sent', via: 'gmail' } }); await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j) }); });
  await pm.fill('#sp-pf [name=qty]', '20'); await pm.click('#sp-pf button.btn.w'); await until(pm, () => window.__toasts.some((x) => /נשלח מייל ללקוח/.test(x)));
  check('24 מצב אוטומטי: ההדפסה נרשמה וההודעה כוללת "נשלח מייל ללקוח" (ללא חלון)', window_ok(await toasts(pm), /נשלח מייל ללקוח/) && !(await pm.$('#dlg[open] .sp-draft')), (await toasts(pm)).slice(-4));
  await pm.unroute('**/spUse');

  // קישור לאזור אישי
  await tab(pm, 'cust');
  await pm.click('[data-a=spLinkDlg]'); await until(pm, () => /אין קישור פעיל|קישורים פעילים/.test((document.querySelector('#dlg[open]') || { innerText: '' }).innerText));
  await pm.click('[data-a=spLkDo][data-op=make]'); await until(pm, () => !!document.querySelector('#dlg[open] .sp-url'));
  const url1 = await pm.evaluate(() => (document.querySelector('#dlg[open] .sp-url') || {}).value);
  check('25 "צור קישור": מוצג קישור לאזור האישי + העתקה/וואטסאפ', /^https?:\/\/.+/.test(url1 || '') && !!(await pm.$('#dlg[open] [data-a=spCopy]')), url1);
  await shot(pm, '05-קישור-360');
  const spl = (await list('splink')).filter((x) => x.d.biz === 'spb' + R);
  check('26 בשרת: splink נשמר עם גיבוב בלבד (האסימון לא נשמר גלוי)', spl.length === 1 && !JSON.stringify(spl[0]).includes((url1 || '').split('t=').pop()), spl.length);
  sendMode = 'sent';
  await pm.click('[data-a=spLkDo][data-op=mk-send]'); await until(pm, () => /המייל נשלח|לא נשלח|נכשלה/.test((document.querySelector('#dlg[open]') || { innerText: '' }).innerText));
  dt = await dlgTxt(pm);
  check('27 "צור קישור ושלח במייל": נוצר קישור חדש ונשלח דו"ח (spSend kind=rep)', /המייל נשלח/.test(dt) && sendReqs.some((r) => r.kind === 'rep' && r.c), { dt: dt.slice(0, 120), kinds: sendReqs.map((r) => r.kind) });
  await pm.click('[data-a=spLkDo][data-op=void]'); await pm.click('[data-a=yes]'); await until(pm, () => /בוטלו/.test((document.querySelector('#dlg[open]') || { innerText: '' }).innerText));
  dt = await dlgTxt(pm);
  check('28 ביטול כל הקישורים: "אין קישור פעיל", הקישור הישן לא מוצג', /אין קישור פעיל/.test(dt) && !(await pm.$('#dlg[open] .sp-url')) && (await list('splink')).filter((x) => x.d.biz === 'spb' + R && !x.d.void).length === 0, dt.slice(0, 100));
  await pm.click('[data-a=closeDlg]');

  // ייבוא לקוחות (קבוצה עם שם שמתחיל ב"שם") + ניהול מחירון (מפה מלאה)
  await tab(pm, 'types');
  await pm.fill('#sp-impt', 'שם,טלפון,אימייל\nשמעון בר,052-1111111,sh@x.example\nרות,052-2222222,'); await pm.click('[data-a=spImp]'); await until(pm, () => window.__toasts.some((x) => /הייבוא הסתיים/.test(x)));
  const cs = (await list(`b/spb${R}/spc`)).map((x) => x.d.n);
  check('29 ייבוא CSV: שני לקוחות נוספו, כולל "שמעון" (שם שמתחיל ב"שם" לא נדלג)', cs.includes('שמעון בר') && cs.includes('רות'), cs);
  await pm.fill('form[data-f=spItem] [name=n]', 'כרטיס ביקור'); await pm.fill('form[data-f=spItem] [name=price]', '0.5'); await pm.click('form[data-f=spItem] button.btn.w');
  let cf3 = null; for (let i = 0; i < 40 && !(cf3 && cf3.items); i++) { await sleep(250); cf3 = await getDoc(`b/spb${R}/spcfg/main`); }
  const it0 = cf3 && cf3.items && Object.values(cf3.items)[0];
  check('30 הוספת מוצר: items בשרת עם name ו-price (שקלים); mail לא נפגע', !!it0 && it0.name === 'כרטיס ביקור' && it0.price === 0.5 && it0.mode === 'page' && cf3.mail && cf3.mail.modes.use === 'auto', { items: cf3 && cf3.items, toasts: (await toasts(pm)).slice(-3) });
  await wait(pm, 800);
  const tf = 'form[data-f=spType][data-f] >> nth=0';
  await pm.fill('form[data-f=spType]:has(input[name=key][value=basic]) [name=price]', '810'); await pm.click('form[data-f=spType]:has(input[name=key][value=basic]) button.btn:not(.r)');
  let cf4 = null; for (let i = 0; i < 40 && !(cf4 && cf4.types); i++) { await sleep(250); cf4 = await getDoc(`b/spb${R}/spcfg/main`); }
  check('31א עריכת סוג חבילה: מפת הסוגים המלאה נשמרה (4 סוגים, basic=810), המוצר והמייל נשארו', !!cf4 && !!cf4.types && Object.keys(cf4.types).length === 4 && cf4.types.basic.price === 810 && cf4.types.inst.price === 4800 && !!cf4.items && cf4.mail.modes.use === 'auto', cf4 && cf4.types && Object.keys(cf4.types));

  // ערוץ לקוח, שליחה ידנית, מחירון, תבניות וואטסאפ
  await tab(pm, 'cust');
  check('40 כרטיס לקוח: בחירת ערוץ (ברירת מחדל/מייל/וואטסאפ/שניהם/בלי) בהוספה', !!(await pm.$('form[data-f=spCustAdd] [name=ch]')) && (await pm.$$('form[data-f=spCustAdd] [name=ch] option')).length === 5, null);
  await pm.fill('form[data-f=spCustAdd] [name=n]', 'דנה ערוץ'); await pm.fill('form[data-f=spCustAdd] [name=ph]', '050-1234567'); await pm.selectOption('form[data-f=spCustAdd] [name=ch]', 'wa'); await pm.click('form[data-f=spCustAdd] button.btn.w'); await wait(pm, 1500);
  const dana = (await list(`b/spb${R}/spc`)).find((x) => x.d.n === 'דנה ערוץ');
  check('41 לקוח חדש עם ערוץ וואטסאפ: ch נשמר בשרת', !!dana && dana.d.ch === 'wa', dana && dana.d);
  await pm.click(`[data-a=spCustEd][data-id="${dana.id}"]`); await wait(pm, 400);
  check('42 עריכת לקוח: הערוץ הנוכחי נבחר', (await pm.$eval('#dlg[open] [name=ch]', (e) => e.value)) === 'wa', null);
  await pm.selectOption('#dlg[open] [name=ch]', 'both'); await pm.click('#dlg[open] form[data-f=spCustSave] button.btn.w'); await wait(pm, 1500);
  check('43 עריכה: ch השתנה ל-both', ((await list(`b/spb${R}/spc`)).find((x) => x.id === dana.id) || { d: {} }).d.ch === 'both', null);
  sendReqs.length = 0; sendMode = 'sent';
  await pm.click(`[data-a=spSendMail][data-k=rep][data-id="${dana.id}"]`); await wait(pm, 800);
  check('44 "שלח במייל": spSend kind=rep, ch=mail', sendReqs.some((r) => r.kind === 'rep' && r.c === dana.id && r.ch === 'mail' && !r.op), sendReqs);
  sendMode = 'wafb'; await pm.click(`[data-a=spSendMail][data-k=rep][data-id="${dana.id}"]`); await wait(pm, 800);
  const fbT = await lastToast(pm);
  check('45 תשובת נפילה: מוצג שנשלח מייל והסיבה לווצאפ', /במייל/.test(fbT) && /תבנית/.test(fbT), fbT);
  sendMode = 'text'; sendReqs.length = 0; await pm.evaluate(() => { window.__opened.length = 0; });
  await pm.click(`[data-a=spSendWa][data-k=rep][data-id="${dana.id}"]`); await wait(pm, 800);
  const wo = await pm.evaluate(() => window.__opened.slice());
  check('46 "שלח בוואטסאפ": spSend op=text ונפתח wa.me עם המספר והטקסט', sendReqs.some((r) => r.op === 'text' && r.kind === 'rep' && r.c === dana.id && !r.ch) && wo.some((u) => u.startsWith('https://wa.me/972501234567?text=' + encodeURIComponent('שלום, בדיקה'))), { sendReqs, wo });
  if (await pm.$('#dlg[open]')) await pm.click('[data-a=closeDlg]');
  await tab(pm, 'log');
  check('47 יומן: שני כפתורי שליחה בשורה', !!(await pm.$('table.sp-h [data-a=spSendMail]')) && !!(await pm.$('table.sp-h [data-a=spSendWa]')), null);
  await tab(pm, 'types'); sendReqs.length = 0; sendMode = 'sent';
  await pm.selectOption('#sp-plc', dana.id); await pm.fill('#sp-pld', '10'); await pm.click('[data-a=spPlSend][data-ch=mail]'); await wait(pm, 800);
  check('48 מחירון: spSend kind=pl עם לקוח, ch=mail והנחה', sendReqs.some((r) => r.kind === 'pl' && r.c === dana.id && r.ch === 'mail' && r.d === 10 && r.t === ''), sendReqs);
  sendMode = 'text'; sendReqs.length = 0; await pm.click('[data-a=spPlSend][data-ch=wa]'); await wait(pm, 800);
  check('49 מחירון בוואטסאפ: op=text', sendReqs.some((r) => r.kind === 'pl' && r.op === 'text'), sendReqs);
  if (await pm.$('#dlg[open]')) await pm.click('[data-a=closeDlg]');
  sendMode = 'sent';
  await tab(pm, 'cust'); await pm.click(`[data-a=spLinkDlg][data-id="${dana.id}"]`); await wait(pm, 800);
  check('50 קישור לאזור אישי: שני כפתורי שליחה ידנית', !!(await pm.$('#dlg[open] [data-a=spSendMail][data-k=link]')) && !!(await pm.$('#dlg[open] [data-a=spSendWa][data-k=link]')), null);
  await pm.click('[data-a=closeDlg]');
  await tab(pm, 'mail'); await until(pm, () => !document.querySelector('#sp-gmb'), 30);
  await pm.fill('form[data-f=spMailSave] [name=wn_use]', 'sp_print'); await pm.fill('form[data-f=spMailSave] [name=wp_use]', 'n,what,amt,bal,exp,biz');
  await pm.evaluate(() => { window.__toasts.length = 0; });
  await pm.click('form[data-f=spMailSave] button.btn.w'); await until(pm, () => window.__toasts.some((x) => /הגדרות ההודעות נשמרו/.test(x)));
  const cfw = await getDoc(`b/spb${R}/spcfg/main`);
  check('51 הגדרות: תבנית וואטסאפ נשמרה (שם ופרמטרים), והמצבים נשארו', !!cfw && !!cfw.wa && cfw.wa.tpl.use.n === 'sp_print' && Object.keys(cfw.wa.tpl.use.p || {}).length === 6 && cfw.mail && cfw.mail.modes.use === 'auto', cfw && cfw.wa);
  await pm.fill('form[data-f=spMailSave] [name=wn_use]', 'Bad Name'); await pm.click('form[data-f=spMailSave] button.btn.w'); await wait(pm, 500);
  check('52 שם תבנית לא תקין נדחה בלקוח', /שם תבנית לא תקין/.test(await lastToast(pm)), await lastToast(pm));
  await pm.fill('form[data-f=spMailSave] [name=wn_use]', 'sp_print');
  await shot(pm, '10-הודעות-ללקוח-360');
  await tab(pm, 'types'); await shot(pm, '10-מחירון-שליחה-360');

  // בלי חיבור: פעולות כסף חסומות, הנתונים לא משתנים
  const before = (await list(`b/spb${R}/spl`)).length;
  await tab(pm, 'print');
  await cm.setOffline(true); await pm.evaluate(() => window.dispatchEvent(new Event('offline')));
  await pm.fill('#sp-pf [name=qty]', '20'); await pm.click('#sp-pf button.btn.w'); await wait(pm, 800);
  const offT = await lastToast(pm); await cm.setOffline(false);
  check('31ב בלי חיבור: הדפסה לא נרשמת, הודעה ברורה', /אין חיבור/.test(offT) && (await list(`b/spb${R}/spl`)).length === before, offT);

  // PDF מקומי נטען לפי צורך
  await tab(pm, 'cust'); await pm.click('[data-a=spRep]'); await wait(pm, 800);
  const hadBefore = await pm.evaluate(() => typeof window.html2pdf);
  await pm.evaluate(() => { window.__pdf = null; window.saveFile = async (n, d, ty) => { window.__pdf = { n, ty, head: String.fromCharCode(...new Uint8Array(d).slice(0, 5)), len: d.byteLength }; }; });
  await pm.click('[data-a=spPdf]'); await until(pm, () => !!window.__pdf, 80);
  const pdf = await pm.evaluate(() => window.__pdf), has = await pm.evaluate(() => typeof window.html2pdf);
  check('32 PDF: הרכיב לא היה טעון לפני כן, נטען מ-vendor, והקובץ הוא PDF אמיתי', hadBefore === 'undefined' && has === 'function' && pdf && pdf.head === '%PDF-' && pdf.len > 1000, { hadBefore, has, pdf });
  await shot(pm, '06-דוח-360');

  // שגיאות
  const perr = pm.__errors.concat(pm.__con).filter((e) => !/Failed to load resource|favicon|net::ERR/.test(e));
  check('33 בלי שגיאות JavaScript בדפדפן המנהל', perr.length === 0, perr.slice(0, 5));
  const w = await pm.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  check('34 360px: בלי גלישה אופקית', w.sw <= w.cw + 1, w);
  // ---------- 7ג: מסך מחשב (1366px / 1920px) ----------
  const noHs = (page) => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  await pm.setViewportSize({ width: 1366, height: 800 }); await wait(pm, 500);
  for (const [k, nm] of [['home', 'ראשי'], ['cust', 'לקוחות'], ['packs', 'חבילות'], ['print', 'הדפסה'], ['log', 'יומן'], ['types', 'ניהול'], ['mail', 'מייל']]) {
    await tab(pm, k); await shot(pm, '07-' + nm + '-1366');
    const dw = await noHs(pm); check('35 1366px ' + nm + ': בלי גלישה אופקית', dw.sw <= dw.cw + 1, dw);
  }
  await tab(pm, 'cust'); await pm.click('[data-a=spRep]'); await wait(pm, 800); await shot(pm, '07-דוח-1366');
  await tab(pm, 'print'); await pm.fill('#sp-pf [name=qty]', '50'); await wait(pm, 400);
  const lay = await pm.evaluate(() => { const f = document.querySelector('#sp-pf').getBoundingClientRect(), p = document.querySelector('#sp-pv').getBoundingClientRect(), q = document.querySelector('#sp-pf [name=qty]').getBoundingClientRect(); return { fw: f.width, sideBySide: p.right <= q.left + 2 || p.left >= q.right - 2, top: Math.abs(p.top - q.top) < 700 }; });
  check('36 1366px הדפסה: טופס ותצוגה מקדימה זה לצד זה, רוחב תוכן מוגבל', lay.sideBySide && lay.fw <= 1400, lay); // תצוגת מחשב (main #271): רוחב התוכן במחשב עד 1400px
  await pm.setViewportSize({ width: 1920, height: 1000 }); await wait(pm, 400); await shot(pm, '08-הדפסה-1920');
  await tab(pm, 'cust'); await shot(pm, '08-לקוחות-1920');
  const d19 = await noHs(pm); check('37 1920px: בלי גלישה אופקית ורוחב תוכן מוגבל', d19.sw <= d19.cw + 1 && (await pm.evaluate(() => document.querySelector('main').getBoundingClientRect().width)) <= 1400, d19); // תצוגת מחשב (main #271): main עד 1400px + תפריט צד
  await pm.setViewportSize({ width: 360, height: 740 }); await wait(pm, 500);
  for (const k of ['cust', 'packs', 'print', 'log']) { await tab(pm, k); const d3 = await noHs(pm); check('38 חזרה ל-360px ' + k + ': בלי גלישה אופקית', d3.sw <= d3.cw + 1, d3); }
  await shot(pm, '09-יומן-360');
  const perr2 = pm.__errors.concat(pm.__con).filter((e) => !/Failed to load resource|favicon|net::ERR/.test(e));
  check('39 בלי שגיאות JavaScript גם ברוחב מחשב', perr2.length === 0, perr2.slice(0, 5));
  await cm.close();

  await browser.close();
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(fail ? 'נכשלו: ' + fail : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
function window_ok(arr, re) { return arr.some((x) => re.test(x)); }
