'use strict';
// 22.12.2026: שיתוף תמונה מהטלפון ל"בקשות לעדכון האפליקציה" (index.html arShGo, groups.js grShAr), וחיפוש "צלחות פרח" בהזמנה חדשה. רשת ותוסף שיתוף מדומים.
// שימוש: node ui-share-ar.js <www-dir> [תיקייה לצילומי מסך]
const H = require('./harness');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined && !ok ? ' | ' + JSON.stringify(info).slice(0, 500) : '')); };
const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 6000)) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 60)); } return false; };
const PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
(async () => {
  const [www, shots] = process.argv.slice(2); const browser = await H.launch();
  const cfg = { mode: 'new', users: { ma: 'acme' }, biz: { acme: { dataRoot: 'b', features: { orders: true, requests: true, groups: true } } }, admins: { 'b/acme/|ma': 1 } };
  const log = [], x = await H.newPage(browser, www, cfg, log, 'share'), pg = x.page; await pg.setViewportSize({ width: 412, height: 900 }); await H.login(pg, 'ma@x.co');
  await pg.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); if ($('#dlg').open) closeDlg(); });
  const share = (items, grp) => pg.evaluate(([items, PX, grp]) => {
    window.__disc = []; let L = items; window.Capacitor = Object.assign(window.Capacitor || {}, { Plugins: { ShareIn: { addListener() {}, getPending: async () => { const r = { items: L }; L = []; return r; }, read: async () => ({ dataURL: PX, mime: 'image/png' }), discard: async (o) => { window.__disc.push(o.id); } } } });
    const f = GRP.shareIn; if (!window.__f) window.__f = f; void grp; siPull();
  }, [items, PX, grp]);
  const dlgT = () => pg.evaluate(() => $('#dlg').open ? $('#dlg').innerText : ''), click = (s) => pg.evaluate((s) => { const b = document.querySelector(s); if (b) b.click(); return !!b; }, s);
  const img = (i) => ({ id: 'a' + i, name: 'Screenshot_' + i + '.jpg', mime: 'image/jpeg', kind: 'doc' });
  // בלי קבוצה לשלוח אליה
  await share([img(1), img(2)]); await waitFor(async () => /מה לעשות/.test(await dlgT()));
  check('1 שיתוף תמונות: יש "לתקלה / עדכון באפליקציה"', /לתקלה/.test(await dlgT()) && /לסריקה/.test(await dlgT()), await dlgT());
  await click('#dlg [data-a=siEAr]'); await waitFor(() => pg.evaluate(() => cur().v === 'ar' && AR.pics.length === 2));
  check('1א נפתח טופס הבקשה עם התמונות', await pg.evaluate(() => cur().v === 'ar' && document.querySelectorAll('#main form img').length === 2));
  log.length = 0; await pg.fill('#main textarea[name=txt]', 'הכפתור לא נפתח'); await click('#main form .btn.w'); await waitFor(() => log.some((r) => /appreq\/[^/]+\/p/.test(r.url)));
  check('1ב הבקשה והתמונות נשלחות', log.some((r) => /\/appreq\?/.test(r.url) && r.method === 'POST') && log.some((r) => /appreq\/[^/]+\/p/.test(r.url)), log.map((r) => r.url).slice(-5));
  // עם קבוצה – החלון מהצילום (לסריקה / לקבוצה)
  await x.ctx.route((u) => new URL(u).port === '8080' && /\/b\/acme\/grp$/.test(decodeURIComponent(new URL(u).pathname)), (route) => {
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ documents: [{ name: 'projects/p/databases/(default)/documents/b/acme/grp/g1', fields: { name: { stringValue: 'צוות' }, mem: { arrayValue: { values: [{ stringValue: 'ma' }] } }, md: { booleanValue: true }, mode: { stringValue: 'all' }, t: { integerValue: '5' } } }] }) }); });
  await pg.reload(); await pg.waitForFunction(() => typeof SY !== 'undefined' && SY.uid && window.GRP); await pg.evaluate(() => { if ($('#dlg').open) closeDlg(); go('home'); });
  await share([img(3)]); await waitFor(async () => /מה לעשות/.test(await dlgT())); const t2 = await dlgT(); if (shots) await pg.screenshot({ path: shots + '/7-share.png' });
  check('2 גם בחלון עם "לקבוצה" הכפתור מופיע', /לתקלה/.test(t2) && /לקבוצה/.test(t2), t2); await click('#dlg [data-a=grShAr],#dlg [data-a=siEAr]'); check('2א התמונה מצורפת', await waitFor(() => pg.evaluate(() => cur().v === 'ar' && AR.pics.length === 1)));
  // PDF – בלי הכפתור
  await pg.evaluate(() => { AR.pics = []; go('home'); }); await pg.evaluate(() => { window.__no = arShOk([{ id: 'p', name: 'a.pdf', mime: 'application/pdf', kind: 'doc' }]); }); check('3 PDF לא מוצע לתקלה', await pg.evaluate(() => window.__no === false));
  // חיפוש
  const R = await pg.evaluate(() => { const O = window.__ox, P = []; for (let i = 0; i < 12; i++) P.push({ id: 'x' + i, name: 'צלחות מרק ' + (20 + i) + ' פאלאס', price: 4, on: true, sup: 'פרחי השקד', q: { _: 99 } }); ['צלחות פרח ארוז 20', 'סט צלחות פרח ארוז 24', 'צלחות פרח גדול (לפיד)', 'צלחות פרח גדול ארוז 20'].forEach((n, i) => P.push({ id: 'f' + i, name: n, price: 5, on: true, q: {} })); O.P = P; O.L = [{ id: 'o', custId: 'c', items: P.slice(0, 12).map((p) => ({ pid: p.id })) }]; return window.__osHits({ custId: 'c', br: '' }, 'צלחות פרח').map((r) => r.p.name); });
  check('4 "צלחות פרח" – ארבעת מוצרי הפרח ראשונים, גם כשהלקוח קנה צלחות אחרות וגם כשיש ספק בשם דומה', R.slice(0, 4).every((n) => /פרח/.test(n)), R);
  check('5 אין שגיאות JS', pg.__errors.length === 0, pg.__errors); await browser.close(); console.log(fail ? fail + ' נכשלו' : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
