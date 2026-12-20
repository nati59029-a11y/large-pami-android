'use strict';
// איחוד הגיבויים (שלב 5א, 20.12.2026): מסך גיבוי אחד – גיבוי אחרון ומצב, "גבה עכשיו", "שמור קובץ לטלפון", "שחזור מגיבוי בענן" (אישור כפול).
// נבדק: המסך הכפול הישן ("גיבוי אוטומטי ל-Firebase", מתג יומי, "שחזור מהענן", "שיתוף או שמירה ב-Google Drive") לא מוצג; עובד – בלי כפתורים;
// המנגנון הישן (bk) לא כותב לבד; הטלפון לא מוחק גיבויים בענן (גם כשיש יותר מ-30); "גבה עכשיו" = הקובץ המוצפן + גיבוי השרת (bizBk now);
// רשימת השחזור: גיבויים מוצפנים, הגיבוי הישן (bk) ונתוני השרת; כל שחזור – שני אישורים, ושום דבר לא משתנה לפני האישור השני.
// רשת מדומה, נתונים מומצאים. שימוש: node ui-bk-uni.js <www-dir> [out.json] [shots-dir]. מסך 360×740.
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const out = {}; let fail = 0;
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };

const DIR = 'b/biz-a/app_backups/m/';
const NAMES = Array.from({ length: 35 }, (_, i) => DIR + 'bk-202610' + String(i % 28 + 1).padStart(2, '0') + 'T08' + String(i).padStart(2, '0') + '00Z-ab' + String(i).padStart(2, '0') + '.lpb').sort();
async function open(browser, www, who, st) {
  const cfg = { mode: 'new', users: { m: 'biz-a', w: 'biz-a' }, biz: { 'biz-a': { dataRoot: 'b', features: {}, name: 'עסק בדיקה' } }, admins: { 'b/biz-a/|m': 1 }, staff: { 'b/biz-a/|w': 1 }, ctx: { hasTouch: true, isMobile: true } };
  const log = [];
  const { ctx, page } = await H.newPage(browser, www, cfg, log, who);
  await ctx.route(/:9199\/.*/, async (route) => {
    const r = route.request(), u = new URL(r.url()), m = r.method();
    st.storage.push({ m, u: decodeURIComponent(u.pathname + u.search) });
    if (m === 'GET' && u.searchParams.get('prefix')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: NAMES.map((name) => ({ name, bucket: 'demo-largpeami' })) }) });
    if (m === 'GET' && u.searchParams.get('alt') === 'media') return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: st.enc || Buffer.alloc(0) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'x' }) });
  });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ }
    st.calls.push({ n, d });
    let R = {};
    if (n === 'getBackupKey') R = { key: Buffer.alloc(32, 7).toString('base64') };
    if (n === 'bizBk' && d.op === 'st') R = { ok: true, srv: [{ id: 's1766000000000', at: 1766000000000, n: 4, kind: 'auto' }], last: { srv: 1766000000000, app: 0 }, old: { at: Date.parse('2026-10-20T10:00:00Z') }, keepDays: 90 };
    if (n === 'bizBk' && d.op === 'now') R = { ok: true, id: 's1766000000001', n: 4 };
    if (n === 'bizBk' && d.op === 'restore') R = { ok: true, n: 2, skipped: 1 };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: R }) });
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); });
  await H.settle(page, 500);
  await page.setViewportSize({ width: 360, height: 740 });
  return { ctx, page, log };
}
const view = (page) => page.evaluate(() => { const R = document.querySelector('#dlg[open]') || document.querySelector('#main');
  const acts = [...R.querySelectorAll('[data-a]')].filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.dataset.a);
  const small = [...R.querySelectorAll('button, label.btn')].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.height < 44; }).map((e) => (e.dataset.a || e.tagName) + ':' + Math.round(e.getBoundingClientRect().height));
  return { acts, small, text: R.innerText.replace(/[\u200e\u200f\u2066-\u2069]/g, ''), sw: document.documentElement.scrollWidth, iw: innerWidth, dir: getComputedStyle(R).direction }; });

(async () => {
  const [www, outFile, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const shot = async (page, n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  const browser = await H.launch();
  const st = { storage: [], calls: [], enc: null };
  const { page, log } = await open(browser, www, 'm', st);
  const errs0 = page.__errors.length;
  // נתונים מומצאים + קובץ מוצפן אמיתי (abkEnc של mkBackup) לשחזור
  const b64 = await page.evaluate(async () => {
    S.tx = S.tx.filter((t) => !String(t.id).startsWith('bu')); S.tx.push({ id: 'bu1', t: 'inc', cat: (S.cats.find((c) => c.kind === 'inc') || {}).id, date: '2026-11-02', amt: 777 }); save();
    const e = await abkEnc(await mkBackup(0)); let s = ''; for (let i = 0; i < e.length; i += 8192) s += String.fromCharCode.apply(null, e.subarray(i, i + 8192)); return btoa(s); });
  st.enc = Buffer.from(b64, 'base64');
  // התקנה חדשה בלי נתונים: abkOffer מציע לשחזר את הגיבוי האחרון (אישור ראשון) – סוגרים
  const offer = await page.evaluate(() => { const d = document.querySelector('#dlg[open]'); const t = d ? d.innerText : ''; if (d) closeDlg(); return t; });
  check('0 התקנה חדשה: הצעה לשחזר את הגיבוי האחרון, עם "המשך" (ואז חלון השחזור – אישור שני)', /לשחזר את הגיבוי מ-/.test(offer) && /המשך/.test(offer), offer.slice(0, 100));

  // 1. המסך – מנהל
  await page.evaluate(() => go('data')); await H.settle(page, 800);
  let v = await view(page);
  await shot(page, '1-screen');
  check('1 מסך אחד: גיבוי אחרון, מצב, "גבה עכשיו", "שמור קובץ לטלפון", "שחזור מגיבוי בענן", "שחזור מקובץ בטלפון"',
    /גיבוי אחרון:/.test(v.text) && /מצב:/.test(v.text) && v.acts.includes('abkNow') && v.acts.includes('bkDevice') && v.acts.includes('bkRestoreList') && /שמור קובץ לטלפון/.test(v.text) && /שחזור מקובץ בטלפון/.test(v.text), v.acts);
  check('2 המסך הכפול הישן הוסר מהממשק (אין "גיבוי אוטומטי ל-Firebase", מתג יומי, "שחזור מהענן", Google Drive)',
    !/גיבוי אוטומטי ל-Firebase|Google Drive|שחזור מהענן/.test(v.text) && !['bkAutoTg', 'bkNow', 'bkCloudRestore', 'bkShare'].some((a) => v.acts.includes(a)), v.acts);
  check('3 "נשמר 90 יום" ונתוני השרת (מ-bizBk st) מוצגים', /נשמר 90 יום/.test(v.text) && /נתוני השרת/.test(v.text), v.text.slice(0, 300));
  check('4 טלפון 360: בלי גלילה לרוחב, RTL, כפתורים בגובה 44 לפחות', v.sw <= v.iw && v.dir === 'rtl' && !v.small.length, { sw: v.sw, small: v.small });

  // 2. המנגנון הישן לא כותב; הטלפון לא מוחק גיבויים
  const nBk0 = log.filter((r) => /\/documents\/b\/biz-a\/bk\//.test(decodeURIComponent(r.url)) && r.method !== 'GET').length;
  st.storage.length = 0; st.calls.length = 0;
  await page.evaluate(async () => { try { bkAuto(); } catch (e) { /* */ } document.dispatchEvent(new Event('visibilitychange')); });
  await page.click('[data-a=abkNow]'); await H.settle(page, 3000);
  const nBk1 = log.filter((r) => /\/documents\/b\/biz-a\/bk\//.test(decodeURIComponent(r.url)) && r.method !== 'GET').length;
  const ups = st.storage.filter((x) => x.m === 'POST' && /uploadType=media/.test(x.u)), dels = st.storage.filter((x) => x.m === 'DELETE');
  check('5 "גבה עכשיו": קובץ מוצפן אחד הועלה + גיבוי שרת (bizBk now); אין כתיבה ל-bk הישן', ups.length === 1 && st.calls.some((c) => c.n === 'bizBk' && c.d.op === 'now') && nBk1 === nBk0, { ups: ups.length, calls: st.calls.map((c) => c.n + ':' + (c.d.op || '')), nBk0, nBk1 });
  check('6 הטלפון לא מוחק גיבויים בענן (35 קבצים ברשימה – אף DELETE)', dels.length === 0, dels);

  // 3. שחזור מגיבוי מוצפן – שני אישורים
  await page.evaluate(() => go('data')); await H.settle(page, 500);
  await page.click('[data-a=bkRestoreList]'); await H.settle(page, 1500);
  v = await view(page);
  await shot(page, '2-list');
  check('7 רשימת השחזור: גיבויים מוצפנים (40 לכל היותר, החדש ראשון), הגיבוי הישן (המנגנון הקודם), נתוני השרת',
    v.acts.filter((a) => a === 'bkPickA').length === 35 && v.acts.includes('bkPickOld') && v.acts.includes('bkPickSrv') && /המנגנון הקודם/.test(v.text) && /90 יום/.test(v.text), v.acts.length);
  const before = await page.evaluate(() => S.tx.length);
  await page.evaluate(() => { S.tx = S.tx.filter((t) => t.id !== 'bu1'); save(); });
  await page.click('[data-a=bkPickA] >> nth=0'); await H.settle(page, 400);
  v = await view(page);
  check('8 אישור ראשון: "לשחזר את הגיבוי מ-…?" עם "המשך"/"ביטול"', /לשחזר את הגיבוי מ-/.test(v.text) && v.acts.includes('yes') && v.acts.includes('closeDlg'), v.text.slice(0, 120));
  await page.click('#dlg [data-a=yes]'); await H.settle(page, 1500);
  v = await view(page);
  const mid = await page.evaluate(() => S.tx.some((t) => t.id === 'bu1'));
  check('9 אישור שני: חלון "שחזור מגיבוי" עם "שחזר" – והנתונים עוד לא הוחלפו', /שחזור מגיבוי/.test(v.text) && v.acts.includes('doRestore') && !mid, { t: v.text.slice(0, 160), mid });
  await shot(page, '3-confirm2');
  await page.click('#dlg [data-a=doRestore]'); await H.settle(page, 1500);
  const after = await page.evaluate(() => ({ has: S.tx.some((t) => t.id === 'bu1'), n: S.tx.length, last: abkGet().last }));
  check('10 אחרי האישור השני: הנתונים מהגיבוי חזרו, ו"גיבוי אחרון" = הגיבוי ששוחזר', after.has && after.n === before && /^2026-10-/.test(after.last || ''), after);

  // 4. שחזור נתוני השרת – שני אישורים, confirm:'שחזור'
  st.calls.length = 0;
  await page.evaluate(() => go('data')); await H.settle(page, 400);
  await page.click('[data-a=bkRestoreList]'); await H.settle(page, 1200);
  await page.click('[data-a=bkPickSrv] >> nth=0'); await H.settle(page, 300);
  await page.click('#dlg [data-a=yes]'); await H.settle(page, 300);
  v = await view(page);
  const noCall = !st.calls.some((c) => c.n === 'bizBk' && c.d.op === 'restore');
  check('11 נתוני השרת: אישור שני מסביר "רשומות קיימות לא ישתנו ולא יימחקו", ועוד לא נשלח שחזור', /לא ישתנו ולא יימחקו/.test(v.text) && v.acts.includes('bkSrvGo') && noCall, v.text.slice(0, 160));
  await page.click('#dlg [data-a=bkSrvGo]'); await H.settle(page, 800);
  const rc = st.calls.find((c) => c.n === 'bizBk' && c.d.op === 'restore');
  check('12 השחזור נשלח עם id ו-confirm:"שחזור" בלבד (בלי bizId מהמסך)', rc && rc.d.id === 's1766000000000' && rc.d.confirm === 'שחזור' && !('bizId' in rc.d), rc);

  // 5. הגיבוי הישן – אישור ראשון, ואז טעינה (bkCloudGet) וחלון השחזור הרגיל
  await page.evaluate(() => go('data')); await H.settle(page, 400);
  await page.click('[data-a=bkRestoreList]'); await H.settle(page, 1200);
  await page.click('[data-a=bkPickOld]'); await H.settle(page, 300);
  v = await view(page);
  check('13 הגיבוי הישן: אישור ראשון לפני טעינה', /הגיבוי הישן/.test(v.text) && v.acts.includes('yes'), v.text.slice(0, 120));
  await page.click('#dlg [data-a=closeDlg]'); await H.settle(page, 200);
  // סבב 2: מנהל עם הגבלת סניפים – הודעה במקום כפתורים; עסק ההדגמה – בלי גיבוי (גם לא אוטומטי / ידני)
  const br = await page.evaluate(() => { const b0 = SY.br; SY.br = ['north']; go('data'); const t = document.querySelector('#main').innerText; const a = [...document.querySelectorAll('#main [data-a]')].map((e) => e.dataset.a); SY.br = b0; return { t, a }; });
  check('14א מנהל עם הגבלת סניפים: "רק למנהל העסק בלי הגבלת סניפים", בלי כפתורים', /בלי הגבלת סניפים/.test(br.t) && !br.a.some((a) => ['abkNow', 'bkRestoreList', 'bkDevice'].includes(a)), br.a);
  st.storage.length = 0;
  const dm = await page.evaluate(async () => { const z = SY.bizId; SY.bizId = 'demo-shop'; go('data'); const t = document.querySelector('#main').innerText; abkPut({ tryAt: 0, last: '' }); abkTick(); const r = await abkRun('manual'); SY.bizId = z; return { t, r }; });
  await H.settle(page, 1500);
  check('14ב עסק ההדגמה: אין גיבוי לענן (הודעה), abkRun/abkTick לא מעלים כלום', /בעסק ההדגמה אין גיבוי/.test(dm.t) && dm.r === false && !st.storage.some((x) => x.m === 'POST'), { r: dm.r, n: st.storage.length });
  await page.evaluate(() => go('data'));
  check('14 בלי שגיאות JS (מנהל)', page.__errors.length === errs0, page.__errors);

  // 6. עובד – בלי כפתורי גיבוי ושחזור
  const st2 = { storage: [], calls: [], enc: null };
  const w = await open(browser, www, 'w', st2);
  await w.page.evaluate(() => go('data')); await H.settle(w.page, 600);
  const wv = await view(w.page);
  await shot(w.page, '4-worker');
  check('15 עובד: "למנהל העסק בלבד", בלי גבה/שמור/שחזור', /למנהל העסק בלבד/.test(wv.text) && !['abkNow', 'bkDevice', 'bkRestoreList'].some((a) => wv.acts.includes(a)), wv.acts);
  check('16 בלי שגיאות JS (עובד)', !w.page.__errors.length, w.page.__errors);

  await browser.close();
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
