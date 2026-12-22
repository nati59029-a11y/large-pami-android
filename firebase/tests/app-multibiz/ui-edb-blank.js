'use strict';
// הדפסת דף אכיל – תקלה בשטח (28.11.2026): דף ריק בהדפסה, תצוגה לבנה ו"אין חיבור לאינטרנט" באלבום בטלפון.
// בדפדפן, ברוחב מחשב (1366×768) וטלפון (360px), עם רשת ועוזר הדפסה מדומים (בלי אמולטור):
//  1. 24 עיגולים מתמונת JPEG: תמונה חדשה · אחרי טעינה מחדש ו"להמשיך?" · תמונה נפרדת למשבצת – עמוד ה-PNG (pageBlob) לא ריק.
//  2. במחשב – הדפסה דרך עוזר ההדפסה המקומי: ה-PNG שהגיע לעוזר לא ריק.
//  3. שמירה לאלבום: page.png ו-thumb.jpg לא ריקים; תצוגה מקדימה נטענת; "פתח לעריכה" עובד.
//  4. WebView שחוסם את ההורדה (Failed to fetch): albGet עובר ל-CapacitorHttp; בלי Capacitor – "אין חיבור לאינטרנט".
//  5. בדיקת הבטיחות: משבצות שיצאו ריקות – ההדפסה והשמירה לאלבום נעצרות עם הודעה בעברית, ושום דבר לא נשלח / עולה.
// שימוש: NODE_PATH=/opt/node-tools/node_modules node ui-edb-blank.js <www-dir>
const H = require('./harness');
const www = process.argv[2];
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const F = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'orders'].map((k) => [k, true]));
const cfg = { mode: 'new', users: { m: 'biz-o', w: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: F, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, staff: { 'b/biz-o/|w': { perms: { edb: true } } } };
const enc = (o) => { const f = {}; for (const k in o) { const v = o[k]; f[k] = typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) }; } return f; };
const decF = (f) => { const o = {}; for (const k in f || {}) { const v = f[k]; o[k] = 'integerValue' in v ? +v.integerValue : v.stringValue; } return o; };
const pfx = 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/';

async function routes(page, B) {
  const dj = (id) => ({ name: pfx + 'edba/' + id, fields: enc(B.edba[id]), updateTime: 'u', createTime: 'c' });
  await page.route(/:8080\/.*\/documents\/b\/biz-o\/edba/, async (route) => {
    const r = route.request(), u = new URL(r.url()), m = r.method(), id = u.pathname.split('/edba')[1].replace(/^\//, '');
    const J = (s, j) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(j) });
    if (m === 'POST') { const nid = u.searchParams.get('documentId'); B.edba[nid] = decF(JSON.parse(r.postData()).fields); return J(200, dj(nid)); }
    if (!B.edba[id]) return J(404, { error: { code: 404 } });
    if (m === 'PATCH') { Object.assign(B.edba[id], decF(JSON.parse(r.postData()).fields)); return J(200, dj(id)); }
    return J(200, dj(id));
  });
  await page.route(/:8080\/.*\/documents\/b\/biz-o:runQuery/, async (route) => {
    const q = JSON.parse(route.request().postData()).structuredQuery; if (q.from[0].collectionId !== 'edba') return route.fallback();
    const L = Object.keys(B.edba).map((id) => ({ document: dj(id), readTime: 'x' }));
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(L.length ? L : [{ readTime: 'x' }]) });
  });
  await page.route(/:9199\/v0\/b\//, async (route) => {
    const r = route.request(), u = new URL(r.url()), m = r.method();
    if (m === 'POST') { const n = u.searchParams.get('name'); B.files[n] = { b: r.postDataBuffer(), t: r.headers()['content-type'] }; B.up.push(n); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: n }) }); }
    const n = decodeURIComponent(u.pathname.split('/o/')[1]);
    if (m === 'GET' && B.block && B.block.test(n)) return route.abort('failed'); // WebView שחוסם את התשובה
    if (m === 'GET') return B.files[n] ? route.fulfill({ status: 200, contentType: B.files[n].t, body: B.files[n].b }) : route.fulfill({ status: 404, body: '' });
    route.fulfill({ status: 405, body: '' });
  });
  await page.route(/127\.0\.0\.1:17891\//, async (route) => {
    const r = route.request(), u = new URL(r.url()), h = r.headers(), cors = { 'Access-Control-Allow-Origin': h.origin || '*' };
    const JS = (o) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(o) });
    if (u.pathname === '/status') return JS({ ok: true, v: 1, printers: ['EPSON L130 Series'], chosen: 'EPSON L130 Series', saved: true, port: 17891 });
    if (u.pathname === '/print') { B.printed.push(r.postDataBuffer()); return JS({ ok: true, job: 'a'.repeat(17) + B.printed.length, printer: 'EPSON L130 Series', pages: 1 }); }
    if (/^\/job\//.test(u.pathname)) return JS({ ok: true, state: 'done', code: 'done', printer: 'EPSON L130 Series', pages: 1 });
    route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
}
// כמה מהדף אינו לבן (0..1) – PNG / JPEG כ-base64, מפוענח בדפדפן ומוקטן ל-210×297
const inkB64 = (page, b64, type) => page.evaluate(async ([b64, type]) => {
  const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  const bm = await createImageBitmap(new Blob([a], { type })), c = document.createElement('canvas'); c.width = 210; c.height = 297; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 210, 297); g.drawImage(bm, 0, 0, 210, 297); return { ink: EdbCore.inkFrac(g.getImageData(0, 0, 210, 297).data), w: bm.width, h: bm.height };
}, [b64, type]);
// עמוד ההדפסה כמו שהוא נשלח לתחנה / לעוזר (build → pageBlob עם הבדיקה)
const pageInk = (page) => page.evaluate(async () => {
  const r = await EdbPrint.build(); try { const b = await EdbPrint.pageBlob(r.pg, r.cvs, true), bm = await createImageBitmap(b), c = document.createElement('canvas'); c.width = 210; c.height = 297; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 210, 297); g.drawImage(bm, 0, 0, 210, 297);
    return { ink: EdbCore.inkFrac(g.getImageData(0, 0, 210, 297).data), w: bm.width, h: bm.height, draws: r.pg.draws.length, imgs: r.cvs.length, size: b.size }; // 28.11: תמונות ה-PDF נוצרות רק להדפסה מהטלפון – סופרים את הקנבסים של העיצובים
  } catch (e) { return { err: String(e && e.message || e) }; } finally { r.cvs.forEach((c) => { c.width = 0; c.height = 0; }); }
});
// תמונה "כמו צילום" (מעברי צבע, עיגולים, רעש) – JPEG
const photo = (page, seed) => page.evaluate(async (seed) => {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 1600, 1200);
  gr.addColorStop(0, seed ? '#1d3b8f' : '#f2c14e'); gr.addColorStop(1, seed ? '#e8eef9' : '#7a2e0e'); g.fillStyle = gr; g.fillRect(0, 0, 1600, 1200);
  for (let i = 0; i < 9; i++) { g.fillStyle = `hsl(${(i * 40 + seed * 90) % 360},70%,50%)`; g.beginPath(); g.arc(200 + i * 150, 600 + Math.sin(i) * 300, 80, 0, 7); g.fill(); }
  const d = g.getImageData(0, 0, 1600, 1200); let s = 7; for (let i = 0; i < d.data.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; const n = (s % 31) - 15; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } g.putImageData(d, 0, 0);
  const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9)); const a = new Uint8Array(await b.arrayBuffer()); let x = ''; for (let i = 0; i < a.length; i += 0x8000) x += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(x);
}, seed);
const until = async (pg, fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await pg.waitForTimeout(250); } return false; };
const toasts = (page) => page.evaluate(() => (window.__T || []).slice());
const hookToast = (page) => page.evaluate(() => { window.__T = []; const o = window.toast; window.toast = (t) => { window.__T.push(String(t)); return o(t); }; });

async function run(browser, vp, label, station) {
  const B = { edba: {}, files: {}, up: [], printed: [], block: null };
  const T = label + ': ';
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'edbbl-' + label);
  await routes(page, B);
  if (station) await page.addInitScript(() => localStorage.setItem('lp-edb-prn', JSON.stringify({ on: true, name: 'L130', port: 17891 })));
  await page.setViewportSize(vp);
  const enter = async (again) => {
    if (again) { await page.reload(); await page.waitForFunction(() => typeof SY !== 'undefined' && SY && SY.uid && typeof EdbPrint !== 'undefined', null, { timeout: 20000 }); }
    else await H.login(page, station ? 'm@x.co' : 'w@x.co');
    await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); }); await H.settle(page, 400);
    await page.evaluate(() => go('edb')); await H.settle(page, 500); await hookToast(page);
  };
  await enter();
  await page.setInputFiles('input[data-c=edbImg]:not([capture])', { name: 'menorah.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await photo(page, 0), 'base64') });
  await page.waitForFunction(() => EdbPrint.S.img && EdbPrint.S.st === 2, null, { timeout: 15000 }); await H.settle(page, 600);
  await page.evaluate(() => { if (!document.querySelector('[data-a=edbLay]')) ACT.edbSec({ dataset: { v: 'lay' } }); }); await H.settle(page, 400); // 11.12.2026: "פריסה" נפתחת בלחיצה
  await page.click('[data-a=edbLay][data-v=c24]'); await H.settle(page, 600);
  const L = await page.evaluate(() => ({ k: EdbPrint.S.k, n: EdbPrint.lay().n }));
  check(T + 'פריסת 24 עיגולים', L.k === 'c24' && L.n === 24, L);
  let p = await pageInk(page);
  check(T + '1 תמונה חדשה: עמוד ה-PNG לא ריק (24 משבצות)', !p.err && p.ink > 0.3 && p.draws === 24 && p.w === 2480 && p.h === 3508, p);

  // יציאה, טעינה מחדש של הדף, "להמשיך?" – הפרויקט נטען מ-IndexedDB
  await page.evaluate(() => { EdbPrint.commit(); return EdbPrint.save(); }); await H.settle(page, 800);
  await page.evaluate(() => go('home')); await until(page, () => page.evaluate(() => !EdbPrint.S.img), 8000); await H.settle(page, 2500);
  await enter(true);
  const bar = await until(page, () => page.evaluate(() => !!document.querySelector('#edbRb [data-a=edbResume]')), 6000);
  check(T + 'אחרי טעינה מחדש: הפס "להמשיך?" מופיע', bar);
  if (bar) { await page.click('#edbRb [data-a=edbResume]'); await page.waitForFunction(() => EdbPrint.S.img && EdbPrint.S.st === 2, null, { timeout: 15000 }); await H.settle(page, 600); }
  p = await pageInk(page);
  check(T + '2 פרויקט ששוחזר: עמוד ה-PNG לא ריק', !p.err && p.ink > 0.3 && p.draws === 24 && (await page.evaluate(() => EdbPrint.S.k)) === 'c24', p);

  // תמונה נפרדת למשבצת 4
  await page.evaluate(() => { EdbPrint.S.selS = 3; EdbPrint.S.mode = 'one'; EdbPrint.redraw(); }); await H.settle(page, 500);
  await page.setInputFiles('input[data-c=edbImg][data-t=s]:not([capture])', { name: 'slot.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await photo(page, 1), 'base64') });
  await until(page, () => page.evaluate(() => EdbPrint.S.slots.some((s) => s.d !== 0)), 10000); await H.settle(page, 600);
  p = await pageInk(page);
  check(T + '3 תמונה נפרדת למשבצת: שתי תמונות בעמוד, לא ריק', !p.err && p.ink > 0.3 && p.imgs === 2, p);

  // עוזר ההדפסה המקומי (המחשב הוא התחנה): ה-PNG שהגיע לעוזר
  if (station) {
    await page.click('[data-a=edbSt][data-v="3"]'); await H.settle(page, 600);
    await page.click('[data-a=edbPrint]'); await until(page, async () => B.printed.length > 0, 30000);
    const pr = B.printed[0] ? await inkB64(page, B.printed[0].toString('base64'), 'image/png') : null;
    check(T + '4 הדפסה דרך עוזר ההדפסה: PNG של A4 לא ריק, 600 DPI (28.11)', !!pr && pr.ink > 0.3 && pr.w === 4961 && pr.h === 7016, pr);
    await H.settle(page, 1500);
    const t4 = await toasts(page); // 28.11 (תור): הדפסה ישירה כשהמדפסת פנויה – "נשלח", בלי שגיאה
    check(T + '4 הדפסה ישירה כשהמדפסת פנויה: "נשלח למדפסת", בלי שגיאה', t4.some((x) => /נשלח למדפסת הדף האכיל/.test(x)) && !t4.some((x) => /נכשלה/.test(x)), t4);
  }

  // שמירה לאלבום
  await page.click('[data-a=edbSt][data-v="3"]'); await H.settle(page, 600);
  await page.click('[data-a=edbAlbSave]'); await H.settle(page, 300);
  await page.fill('#dlg input[name=n]', 'חנוכה שמח 24 עיגול 1'); await page.click('#dlg button[type=submit]');
  await until(page, async () => Object.values(B.edba).some((x) => x.st === 'ok'), 30000);
  const aid = Object.keys(B.edba)[0], pf = aid && B.files['b/biz-o/edb_album/' + aid + '/page.png'], tf = aid && B.files['b/biz-o/edb_album/' + aid + '/thumb.jpg'];
  const pi = pf ? await inkB64(page, pf.b.toString('base64'), 'image/png') : null, ti = tf ? await inkB64(page, tf.b.toString('base64'), 'image/jpeg') : null;
  check(T + '5 אלבום: page.png לא ריק, thumb.jpg לא ריק; רוחב לפי ה-DPI (600 / 450 / 300) ותואם למסמך', !!pi && !!ti && pi.ink > 0.3 && ti.ink > 0.3 && [4961, 3720, 2480].includes(pi.w) && B.edba[aid].w === pi.w && B.edba[aid].h === pi.h && pf.b.length <= 30 * 1048576, { pi, ti, st: aid && B.edba[aid].st, w: aid && B.edba[aid].w, size: pf && pf.b.length });

  // תצוגה מקדימה באלבום + פתיחה לעריכה
  await page.evaluate(() => { EdbPrint.S.st = 1; EdbPrint.redraw(); }); await H.settle(page, 400);
  await page.evaluate(() => ACT.edbAlb()); await until(page, () => page.evaluate(() => !!document.querySelector('#edbAlbG [data-a=edbAlbOpen]')), 8000);
  await page.click('#edbAlbG [data-a=edbAlbOpen]');
  const pv = await until(page, () => page.evaluate(() => { const i = document.querySelector('#dlg img[data-th]'); return !!(i && i.complete && i.naturalWidth > 0); }), 8000);
  check(T + '6 תצוגה מקדימה של דף מהאלבום נטענת', pv);
  await page.click('#dlg [data-a=edbAlbEdit]'); await until(page, () => page.evaluate(() => EdbPrint.S.st === 2 && !!EdbPrint.S.img), 15000);
  check(T + '7 "פתח לעריכה" פותח את הדף', await page.evaluate(() => EdbPrint.S.st === 2 && !!EdbPrint.S.img && EdbPrint.S.k === 'full'));

  // WebView שחוסם את ההורדה: בלי Capacitor – הודעה; עם CapacitorHttp – הקובץ יורד בכל זאת
  B.block = /edb_album\//;
  const off = await page.evaluate(async (id) => { try { await EdbPrint.albGet(id, 'page.png'); return 'ok'; } catch (e) { return e.message; } }, aid);
  check(T + '8 הורדה חסומה בלי Capacitor: "אין חיבור לאינטרנט"', off === 'אין חיבור לאינטרנט', off);
  await page.exposeFunction('__natGet', (url) => { const n = decodeURIComponent(new URL(url).pathname.split('/o/')[1]); const f = B.files[n]; return f ? { status: 200, data: f.b.toString('base64') } : { status: 404, data: '' }; });
  const nat = await page.evaluate(async (id) => {
    const had = window.Capacitor; window.Capacitor = { isNativePlatform: () => true, Plugins: { CapacitorHttp: { request: (o) => window.__natGet(o.url) } } };
    try { const b = await EdbPrint.albGet(id, 'page.png'); return { size: b.size, type: b.type }; } catch (e) { return { err: e.message }; } finally { window.Capacitor = had; }
  }, aid);
  check(T + '9 הורדה חסומה בטלפון: עוברת ל-CapacitorHttp, אותו PNG', nat.size === pf.b.length && nat.type === 'image/png', nat);
  B.block = null;

  // בדיקת הבטיחות: המשבצות יוצאות ריקות (העורך לא צייר) – לא מדפיסים ולא שומרים
  await page.evaluate(() => { EdbPrint.S.st = 3; EdbPrint.redraw(); }); await H.settle(page, 500);
  const n0 = B.printed.length, u0 = B.up.length;
  await page.evaluate(async () => { const E = window.EdbEdit, o = E.draw; E.draw = () => {}; window.__T = []; try { await ACT.edbPrint(); } finally { E.draw = o; } });
  let t = await toasts(page);
  check(T + '10 עמוד ריק: ההדפסה נעצרת עם הודעה בעברית, שום דבר לא נשלח', t.some((x) => /הדף יצא ריק/.test(x)) && B.printed.length === n0 && B.up.length === u0 && !(await page.evaluate(() => !!document.getElementById('edbPf'))), t);
  await page.evaluate(async () => { const E = window.EdbEdit, o = E.draw; E.draw = () => {}; window.__T = []; try { ACT.edbAlbSave(); await new Promise((r) => setTimeout(r, 50)); document.querySelector('#dlg input[name=n]').value = 'ריק'; document.querySelector('#dlg button[type=submit]').click(); await new Promise((r) => setTimeout(r, 1500)); } finally { E.draw = o; } });
  t = await toasts(page);
  check(T + '11 עמוד ריק: השמירה לאלבום נעצרת עם הודעה, שום קובץ לא עלה', t.some((x) => /השמירה לאלבום נכשלה: הדף יצא ריק/.test(x)) && B.up.length === u0 && Object.keys(B.edba).length === 1, t);
  check(T + 'בלי שגיאות JS', page.__errors.length === 0, page.__errors);
  await ctx.close();
}

(async () => {
  const browser = await H.launch();
  await run(browser, { width: 1366, height: 768 }, 'מחשב', true);
  await run(browser, { width: 360, height: 740 }, 'טלפון', false);
  await browser.close(); console.log(fail ? 'נכשלו ' + fail : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
