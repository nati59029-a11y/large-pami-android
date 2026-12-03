// גיטי כסוכנת כללית – שלב 4 (2.12.2026): כרטיס "הצגה" לקובץ Excel (makeDocument) ול-PDF. רשת מדומה (בלי שרת), ברוחב 360px.
//  - xlsx (השרת מחזיר mime של xlsx): בלי תצוגת PDF; בדפדפן – navigator.share עם קובץ .xlsx מהסוג הנכון; באפליקציה (Capacitor) – Filesystem.writeFile ל-CACHE
//    ואז Share.share (חלון "פתיחה או שיתוף"). שם קובץ נקי עם סיומת .xlsx.
//  - PDF עם mime, ו-PDF בלי mime (שרת ישן) – נפתחים בתצוגה כמו קודם.
//  - RTL, בלי גלילה לרוחב, בלי שגיאות JS. צילום אחד (רק אם ניתנה תיקייה).
// שימוש: node sec-agent-doc-ui.js <www-dir> [shots-dir]
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const XL = require('../../functions/lib/sec-agent-xlsx');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-o';
const FEAT = { scan: true, tasks: true, orders: true, suppliers: true, cashClose: true, secretary: true };
const NT = { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} };
const AX = 'a' + '5'.repeat(20), AP = 'a' + '6'.repeat(20), AO = 'a' + '7'.repeat(20);
const XMIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const XLSX_B64 = XL.build({ sheet: 'הזמנות', rows: [[{ t: 's', v: 'לקוח' }, { t: 's', v: 'סכום' }], [{ t: 's', v: 'כהן' }, { t: 'n', v: 1850 }]] }).toString('base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 279 78]>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n164\n%%EOF\n', 'latin1').toString('base64');

async function open(browser, www) {
  const who = 'm';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const now = H.T0, bodies = [];
  const st = { ok: true, consented: true, setupDone: true, name: 'גיטי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, mirrorAt: null, cfTh: null, pct: 10, saving: '', nt: NT, types: {}, unseen: 0, learn: true, brLimited: false };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop();
    let body = {}; try { body = JSON.parse(route.request().postData() || '{}').data || {}; } catch (e) { /* */ }
    bodies.push([n, body]);
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok(st);
    if (n === 'secGoogle') return ok({ ok: true, configured: false, max: 0, boxes: [], cal: { connected: false } });
    if (n === 'secWaCfg') return ok({ ok: true, connected: false });
    if (n === 'cxBotTok') return ok({ dev: null, runs: [] });
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [], more: false });
    if (n === 'secLearn') return ok(body.op === 'eyes' ? { ok: true, since: now - 864e5, now, today: '2026-11-03', open: [], openN: 0, did: [], didN: 0, hold: [], holdOn: false, routes: {} } : { ok: true, items: [], rules: [] });
    if (n === 'secMail') return ok(body.op === 'list' ? { ok: true, mails: [], boxes: [], max: 1, cleanN: 0 } : { ok: true });
    if (n === 'secPrefs' && body.op === 'attGet') {
      if (body.id === AX) return ok({ ok: true, fn: 'הזמנות נובמבר.xlsx', mime: XMIME, b64: XLSX_B64 });
      if (body.id === AP) return ok({ ok: true, fn: 'סיכום.pdf', mime: 'application/pdf', b64: PDF });
      return ok({ ok: true, fn: 'ישן.pdf', b64: PDF }); // שרת ישן – בלי mime
    }
    if (n === 'secPrefs') return ok({ ok: true });
    if (n === 'secChat') return ok({ ok: true, id: 'a9', reply: 'הכנתי טבלה של ההזמנות של נובמבר.', mode: 'ok', src: [], cards: [], files: [{ id: AX, fn: 'הזמנות נובמבר.xlsx' }, { id: AP, fn: 'סיכום.pdf' }, { id: AO, fn: 'ישן.pdf' }], pct: 10, saving: false });
    if (n === 'secAppQ') return ok({ ok: true, L: [] });
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : {});
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 500);
  return { ctx, page, bodies };
}
const last = (bodies, n, f) => bodies.filter((b) => b[0] === n && (!f || f(b[1]))).pop();
const noHs = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 1);
const closeViewer = (page) => page.evaluate(() => { if (typeof vwClose === 'function') vwClose(); const v = document.getElementById('viewer'); if (v) v.remove(); });

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const { ctx, page, bodies } = await open(browser, www);
  await page.evaluate(() => go('sec')); await H.settle(page, 800);
  await page.evaluate(() => { window.__sec.tab = 'chat'; window.__sec.set = 0; window.__sec.msgs = []; rerender(); }); await H.settle(page, 300);
  await page.evaluate(() => window.__secAsk('תכיני לי טבלה של ההזמנות של נובמבר באקסל', false)); await H.settle(page, 900);
  const fc = await page.evaluate(() => [...document.querySelectorAll('#secChat .secmsg.a [data-a=secAtt]')].map((b) => [b.dataset.id, b.closest('.card').innerText]));
  check('תשובה עם 3 קבצים: כרטיס "הצגה" לכל אחד (xlsx, PDF, PDF ישן)', fc.length === 3 && /הזמנות נובמבר\.xlsx/.test(fc[0][1]), fc);
  check('RTL, בלי גלילה לרוחב ב-360px', await page.evaluate(() => getComputedStyle(document.body).direction === 'rtl') && await noHs(page));
  if (shots) await page.screenshot({ path: path.join(shots, 'sec-agent-doc-cards-360.png'), fullPage: true });

  // ---- xlsx בדפדפן: navigator.share עם קובץ ----
  await page.evaluate(() => { window.__shared = null; navigator.canShare = () => true; navigator.share = async (d) => { const f = d.files[0]; window.__shared = { name: f.name, type: f.type, size: f.size, head: Array.from(new Uint8Array(await f.slice(0, 2).arrayBuffer())) }; }; });
  await page.click(`[data-a=secAtt][data-id="${AX}"]`); await H.settle(page, 1000);
  const sh = await page.evaluate(() => window.__shared);
  const g = last(bodies, 'secPrefs', (b) => b.op === 'attGet');
  check('xlsx: attGet עם מזהה הקובץ בלבד', g && g[1].id === AX && Object.keys(g[1]).sort().join() === 'id,op', g && g[1]);
  check('xlsx בדפדפן: שיתוף קובץ .xlsx מהסוג הנכון ובגודל המלא (zip – PK)', sh && sh.name === 'הזמנות נובמבר.xlsx' && sh.type === XMIME && sh.size === Buffer.from(XLSX_B64, 'base64').length && sh.head[0] === 0x50 && sh.head[1] === 0x4b, sh);
  check('xlsx: לא נפתחה תצוגת PDF', await page.evaluate(() => !document.getElementById('viewer')));

  // ---- xlsx באפליקציה: Filesystem (CACHE) ואז Share ----
  await page.evaluate(() => {
    window.__cap0 = window.Capacitor; window.__nat = [];
    window.Capacitor = Object.assign({}, window.__cap0 || {}, { isNativePlatform: () => true, Plugins: Object.assign({}, (window.__cap0 && window.__cap0.Plugins) || {}, {
      Filesystem: { writeFile: async (o) => { window.__nat.push(['write', o.path, o.directory, o.data.length]); return { uri: 'file:///cache/' + o.path }; } },
      Share: { share: async (o) => { window.__nat.push(['share', o.url, o.title, o.dialogTitle]); } } }) });
  });
  await page.click(`[data-a=secAtt][data-id="${AX}"]`); await H.settle(page, 800);
  const nat = await page.evaluate(() => { const r = window.__nat; window.Capacitor = window.__cap0; return r; });
  check('xlsx באפליקציה: writeFile ל-CACHE ואז Share עם הקובץ (חלון "פתיחה או שיתוף")', nat.length === 2 && nat[0][0] === 'write' && nat[0][1] === 'הזמנות נובמבר.xlsx' && nat[0][2] === 'CACHE' && nat[0][3] === XLSX_B64.length && nat[1][0] === 'share' && nat[1][1] === 'file:///cache/הזמנות נובמבר.xlsx' && /פתיחה או שיתוף/.test(nat[1][3]), nat);

  // ---- PDF עם mime ו-PDF בלי mime – כמו קודם ----
  await page.click(`[data-a=secAtt][data-id="${AP}"]`); await H.settle(page, 1500);
  check('PDF (mime PDF): נפתח בתצוגה כמו קודם', await page.evaluate(() => !!document.getElementById('viewer')));
  await closeViewer(page); await H.settle(page, 300);
  await page.click(`[data-a=secAtt][data-id="${AO}"]`); await H.settle(page, 1500);
  check('PDF משרת ישן (בלי mime): נפתח בתצוגה כמו קודם', await page.evaluate(() => !!document.getElementById('viewer')));
  await closeViewer(page);
  check('בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
