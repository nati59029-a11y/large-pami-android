'use strict';
// משימות וחוסרים בלי אינטרנט (22.12.2026, offline-q.js): ענן מדומה עם זיכרון וחוקים עיקריים (תפיסה רק כשפנוי, זמן קרוב לשרת, היסטוריה רציפה).
// שימוש: node ui-offline-q.js <www-dir> [shots-dir]
const H = require('./harness'); const fs = require('fs');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined && !ok ? ' | ' + JSON.stringify(info).slice(0, 700) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const S = (v) => ({ stringValue: v }), I = (v) => ({ integerValue: String(v) }), A = (a) => ({ arrayValue: { values: a } }), M = (o) => ({ mapValue: { fields: o } });
const val = (v) => (v ? (v.stringValue !== undefined ? v.stringValue : v.integerValue !== undefined ? +v.integerValue : v) : undefined);
const T0 = Date.UTC(2026, 10, 3, 9, 0, 0), HR = 3600e3; const PRE = 'projects/demo-largpeami/databases/(default)/documents';
let NOW = T0, seq = 1; const DB = new Map(), LOG = [];
const setD = (p, f) => DB.set(p, { f, u: new Date(T0 + seq++).toISOString() });
const task = (o) => Object.assign({ owner: S('m'), by: S('m'), role: S('a'), txt: S('x'), cr: I(T0 - HR), due: I(T0 + 71 * HR), st: S('open'), open: S('1'), pr: S(''), img: S(''), sub: I(0), doneBy: S(''), note: S(''), ok: I(0), late: S(''), to: A([S('w1')]), toN: A([S('w1')]), ow: S('w1'), owN: S('w1'), clt: I(1), np: I(0), wp: I(0), mi: I(0) }, o);
function seed() { DB.clear(); setD('/tasks/t1', task({ txt: S('לסדר מדף') })); setD('/tasks/t2', task({ txt: S('לנקות מקרר'), to: A([S('w1'), S('w2')]), toN: A([S('w1'), S('w2')]), ow: S(''), owN: S('') })); setD('/tasks/t3', task({ txt: S('לצלם ויטרינה'), np: I(1) }));
  setD('/tasks/t4', task({ txt: S('יעד קרוב'), dl: I(T0 + HR) }));
  setD('/hsr/h1', { n: S('חלב'), nk: S('חלב'), st: S('open'), by: S('m'), byN: S('m'), t: I(T0 - HR), ut: I(T0 - HR + 5), h: A([M({ k: S('ok'), t: I(T0 - HR + 5), byN: S('m'), u: S('m') })]), sups: A([]), supN: A([]), np: I(0), why: S('store') }); setD('/hsr/h2', { n: S('קמח'), nk: S('קמח'), st: S('open'), by: S('m'), byN: S('m'), t: I(T0 - HR), sups: A([]), supN: A([]), np: I(0), why: S('store') }); }
const near = (v) => Math.abs(+val(v) - NOW) < 120000;
function hit(w, f) { if (!w) return true; if (w.compositeFilter) return w.compositeFilter.filters.every((x) => hit(x, f)); return val(f[w.fieldFilter.field.fieldPath]) === val(w.fieldFilter.value); }
function rule(p, o, n, mask) { // החוקים העיקריים של עובד
  if (/^\/tasks\/[^/]+$/.test(p) && o) { if (mask.includes('ow')) return val(o.ow) === '' && near(n.clt); if (mask.includes('st')) return val(o.st) === 'open' && val(o.ow) === 'w1' && near(n.sub) && (val(n.st) !== 'done' || (val(o.nc) !== '1' && val(n.late) === (NOW > (val(o.dl) || val(o.due)) ? '1' : ''))); if (mask.includes('wp')) return val(o.ow) === 'w1'; if (mask.includes('cAt')) return near(n.cAt); }
  if (/^\/tasks\/[^/]+\/c\//.test(p)) return near(n.t);
  if (/^\/rq\/[^/]+$/.test(p)) return o ? near(n.cAt) : near(n.t); if (/^\/rq\/.*\/c\/[^/]+$/.test(p)) return near(n.t);
  if (/^\/ptk\//.test(p) && !o) return near(n.cr);
  if (/^\/hsr\/[^/]+$/.test(p)) { if (!o) return near(n.t); if (!near(n.ut)) return false; if (mask.includes('h')) { const a = (o.h && o.h.arrayValue.values) || [], b = n.h.arrayValue.values; return b.length === a.length + 1 && JSON.stringify(b.slice(0, -1)) === JSON.stringify(a) && val(b[b.length - 1].mapValue.fields.t) === val(n.ut); } }
  return true; }
async function open(br, www, uid) {
  const cfg = { mode: 'new', users: { w1: 'biz-o', w2: 'biz-o', m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: { tasks: true, suppliers: true, feedback: true } } }, admins: { 'b/biz-o/|m': 1 }, staff: { 'b/biz-o/|w1': { perms: { hsD: true } }, 'b/biz-o/|w2': 1 } };
  const x = await H.newPage(br, www, cfg, [], uid), p = x.page; x.off = false; await p.setViewportSize({ width: 390, height: 844 });
  await x.ctx.route((u) => ['8080', '5001', '9099'].includes(new URL(u).port), async (r) => { if (x.off) return r.abort('internetdisconnected'); const q = r.request(), u = new URL(q.url()), m = q.method(); if (u.port !== '8080') return r.fallback();
    const i = u.pathname.indexOf('/documents'); let R = decodeURIComponent(u.pathname.slice(i + 10)).replace(/^\/b\/biz-o/, ''); const B = q.postData() ? JSON.parse(q.postData()) : {};
    const ok = (o) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) }), er = (c) => r.fulfill({ status: c, contentType: 'application/json', body: JSON.stringify({ error: { code: c, message: 'E' + c } }) }); const D = (k) => ({ name: PRE + '/b/biz-o' + k, fields: DB.get(k).f, updateTime: DB.get(k).u });
    if (R === ':runQuery') { const sq = B.structuredQuery, c = sq.from[0].collectionId; if (!/^(tasks|ptk|hsr|rq)$/.test(c)) return r.fallback(); return ok([...DB.keys()].filter((k) => k.split('/')[1] === c && k.split('/').length === 3 && hit(sq.where, DB.get(k).f)).map((k) => ({ document: D(k) }))); }
    if (!/^\/(tasks|ptk|hsr|rq)(\/|$)/.test(R)) return r.fallback(); const did = u.searchParams.get('documentId'); if (did) R += '/' + did;
    if (m === 'GET') { if (DB.has(R)) return ok(D(R)); if (R.split('/').length % 2 === 0) return ok({ documents: [...DB.keys()].filter((k) => k.startsWith(R + '/') && k.split('/').length === R.split('/').length + 1).map(D) }); return er(404); }
    if (m === 'DELETE') { DB.delete(R); return ok({}); }
    const o = DB.get(R), mask = u.searchParams.getAll('updateMask.fieldPaths'), n = o ? Object.assign({}, o.f) : {}; if (did && o) return er(409); if (u.searchParams.get('currentDocument.exists') === 'true' && !o) return er(404); const pt = u.searchParams.get('currentDocument.updateTime'); if (pt && o && pt !== o.u) return er(400);
    (mask.length ? mask : Object.keys(B.fields)).forEach((k) => { if (/^rd\./.test(k)) return; if (k in B.fields) n[k] = B.fields[k]; else delete n[k]; }); LOG.push(m + ' ' + R + ' ' + mask.join(','));
    if (uid !== 'm' && !rule(R, o && o.f, n, mask)) { LOG.push('403 ' + R); return er(403); } setD(R, n); return ok(D(R)); });
  await H.login(p, uid + '@x.co'); await sleep(700); x.net = async (on) => { x.off = !on; await x.ctx.setOffline(!on); await sleep(250); }; x.time = async (ms) => { NOW = T0 + ms; await p.clock.setFixedTime(NOW); };
  x.act = (a, id) => p.evaluate(async ([a, id]) => { const b = document.createElement('button'); b.dataset.id = id; document.body.append(b); await ACT[a](b); b.remove(); }, [a, id]); x.yes = async () => { await p.locator('#dlg[open] button').first().click(); await sleep(350); };
  x.go = async (v) => { await p.evaluate((v) => { NAV = [{ v: 'home' }]; go(v); }, v); await sleep(700); }; x.t = (id) => p.evaluate((i) => { const t = tkGet(i); return t && { st: t.st, ow: t.ow, wp: t.wp }; }, id); return x; }
const f = (p) => (DB.get(p) || { f: {} }).f;
(async () => {
  const [www, shots] = process.argv.slice(2); if (shots) fs.mkdirSync(shots, { recursive: true }); const br = await H.launch(); seed();
  const x = await open(br, www, 'w1'), p = x.page; await p.evaluate(() => tkLoad()); await x.go('hs'); await x.go('tk');
  check('0 נטענו 4 משימות', (await p.evaluate(() => TK.L.length)) === 4);
  await x.net(0); LOG.length = 0;
  await x.act('tkDone', 't1'); await x.yes(); check('1 בלי אינטרנט: משימה סומנה כבוצעה ויצאה מהרשימה', !(await x.t('t1')), await x.t('t1'));
  await x.act('tkTake', 't2'); await sleep(400); check('2 תפיסת משימה מוצגת מיד', (await x.t('t2') || {}).ow === 'w1', await x.t('t2'));
  await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = c.height = 500; const g = c.getContext('2d'); for (let i = 0; i < 900; i++) { g.fillStyle = 'hsl(' + i * 7 + ',90%,50%)'; g.fillRect(i * 37 % 500, i * 53 % 500, 30, 30); } const b = await new Promise((r) => c.toBlob(r, 'image/jpeg')); const i = document.createElement('input'); i.type = 'file'; i.dataset.id = 't3'; const dt = new DataTransfer(); dt.items.add(new File([b], 'a.jpg', { type: 'image/jpeg' })); i.files = dt.files; CHG.tkwimg(i); }); await sleep(1200);
  check('3 תמונת ביצוע נשמרה ונספרה', (await x.t('t3') || {}).wp === 1, await x.t('t3'));
  await x.act('tkDone', 't3'); await x.yes(); check('3א סיום עם תמונה: ממתין לאישור', (await x.t('t3') || {}).st === 'wait', await x.t('t3'));
  await x.act('tkDone', 't4'); await x.yes();
  await x.act('tkCm', 't2'); await sleep(500); await p.fill('#dlg textarea[name=txt]', 'חסר לי חומר ניקוי'); await p.locator('#dlg form[data-f=tkCm] button.grow').first().click(); await sleep(700);
  check('4 תגובה נשמרה ומוצגת בשרשור', /חסר לי חומר ניקוי/.test(await p.innerText('#dlg')), await p.innerText('#dlg')); await p.evaluate(() => closeDlg());
  await x.go('tk'); check('5 מוצג כמה ממתין לשליחה', /4 פריטים ממתינים לשליחה/.test(await p.innerText('#main')), (await p.innerText('#main')).slice(0, 200)); if (shots) await p.screenshot({ path: shots + '/tasks.png' });
  await x.go('hs'); await x.act('hsArr', 'h1'); await sleep(300); await p.evaluate(() => { const d = document.querySelector('#dlg[open]'); if (d) closeDlg(); }); await x.go('hs');
  check('6 חוסר סומן "הגיע" ויצא מהפתוחים', !(await p.locator('#main', { hasText: 'חלב' }).locator('[data-id=h1][data-a=hsArr]').count()));
  await p.evaluate(async () => { ACT.hsNew({ dataset: {} }); }); await sleep(400); const nf = await p.evaluate(() => [...document.querySelectorAll('#main input')].map((i) => i.dataset.i || i.name)); await p.locator('#main input').first().fill('סוכר חום'); await p.evaluate(() => { const g = document.querySelector('[data-a=hsGen]'); if (g) g.click(); }); await sleep(300); await p.evaluate(() => FRM.hsSave(document.querySelector('form[data-f=hsSave]'))); await sleep(700); await x.go('hs');
  check('7 חוסר חדש מופיע ברשימה', /סוכר חום/.test(await p.innerText('#main')), [nf, (await p.innerText('#main')).slice(0, 300)]); if (shots) await p.screenshot({ path: shots + '/hs.png' });
  check('8 שום דבר לא נשלח', LOG.length === 0, LOG);
  await p.reload(); await sleep(1500); check('9 נשאר אחרי סגירה ופתיחה בלי אינטרנט', (await p.evaluate(() => OQ.n())) === 6, await p.evaluate(() => OQ.mine().map((z) => z.c + z.id + ':' + z.S.length)));
  await p.evaluate(() => tkLoad()); check('9א גם התצוגה', !(await x.t('t1')) && (await x.t('t2') || {}).ow === 'w1', [await x.t('t1'), await x.t('t2')]);
  // בינתיים: עובד אחר תפס את t2; עברו 3 שעות (היעד של t4 עבר)
  Object.assign(f('/tasks/t2'), { ow: S('w2'), owN: S('דנה') }); await x.time(3 * HR); await x.net(1); await sleep(4000);
  check('10 החיבור חזר: התור התרוקן', (await p.evaluate(() => OQ.n())) === 0, [await p.evaluate(() => OQ.mine()), LOG]);
  check('11 המשימה נסגרה בשרת, לא באיחור', val(f('/tasks/t1').st) === 'done' && val(f('/tasks/t1').late) === '' && +val(f('/tasks/t1').sub) >= T0 + 3 * HR, f('/tasks/t1'));
  check('12 היעד עבר עד השליחה – נרשם באיחור, כמו שהשרת דורש', val(f('/tasks/t4').st) === 'done' && val(f('/tasks/t4').late) === '1', f('/tasks/t4'));
  check('13 תמונה ואז סיום', val(f('/tasks/t3').st) === 'wait' && DB.has('/tasks/t3/p/w1') && val(f('/tasks/t3/p/w1').img).length > 3000);
  check('14 מי שנשלח ראשון: המשימה נשארה אצל דנה', val(f('/tasks/t2').ow) === 'w2' && ![...DB.keys()].some((k) => /t2\/c/.test(k)), f('/tasks/t2'));
  const d = await p.innerText('#dlg'); check('15 הודעה למי שהגיע שני, כולל התגובה שכתב', /נלקחה על ידי דנה/.test(d) && /חסר לי חומר ניקוי/.test(d), d); if (shots) await p.screenshot({ path: shots + '/note.png' });
  check('16 חוסר: הגיע, עם היסטוריה רציפה; החדש נוצר', val(f('/hsr/h1').st) === 'arr' && f('/hsr/h1').h.arrayValue.values.length === 2 && [...DB.values()].some((z) => val(z.f.n) === 'סוכר חום'), f('/hsr/h1'));
  check('17 אף בקשה מותרת לא נדחתה חוץ מהתפיסה', LOG.filter((l) => /^403/.test(l)).join() === '403 /tasks/t2', LOG); await p.evaluate(() => ACT.oqOk());
  // חוסר שנסגר בינתיים; תשובה שאבדה; שני שינויים ברצף
  await x.go('hs'); await p.evaluate(() => ACT.hsTab({ dataset: { v: 'arr' } })); await sleep(500); await x.net(0); await x.act('hsArr', 'h2'); await sleep(200); await x.act('hsUndo', 'h1'); await sleep(200); await x.act('hsArr', 'h1'); await sleep(300); Object.assign(f('/hsr/h2'), { st: S('del'), ut: I(NOW + 1) }); await x.net(1); await sleep(3000);
  const d2 = await p.innerText('#dlg').catch(() => ''); check('18 פריט שהשתנה אצל אחר לא נדרס, ויש הודעה', val(f('/hsr/h2').st) === 'del' && /קמח/.test(d2) && /עודכן בינתיים/.test(d2), [f('/hsr/h2'), d2]);
  check('19 שני שינויים ברצף באותו חוסר נשלחו לפי הסדר', val(f('/hsr/h1').st) === 'arr' && f('/hsr/h1').h.arrayValue.values.length === 4, f('/hsr/h1').h);
  // שלב 4: בקשות למנהל
  await p.evaluate(() => { const d = document.querySelector('#dlg[open]'); if (d) closeDlg(); wr0(); function wr0() { ACT.oqOk(); } }); await x.go('rq'); await x.net(0); LOG.length = 0; const big = 'data:image/jpeg;base64,' + 'A'.repeat(5000);
  await p.evaluate((u) => { RQI.n = [u]; }, big); await p.fill('form[data-f=rqNew] textarea', 'צריך מדפסת חדשה'); await p.evaluate(() => FRM.rqNew(document.querySelector('form[data-f=rqNew]'))); await sleep(700); const rid = await p.evaluate(() => RQ.mine[0] && RQ.mine[0].id);
  check('22 בקשה בלי אינטרנט מופיעה ברשימה', rid && /צריך מדפסת חדשה/.test(await p.innerText('#main')) && /פריט אחד ממתין לשליחה/.test(await p.innerText('#main')), (await p.innerText('#main')).slice(0, 400)); if (shots) await p.screenshot({ path: shots + '/rq.png' });
  await p.evaluate((i) => rqThreadOpen(i), rid); await sleep(400); await p.evaluate((u) => { RQI.c = [u]; }, big); await p.fill('#dlg textarea[name=txt]', 'וגם דיו'); await p.evaluate(() => FRM.rqCm(document.querySelector('#dlg form[data-f=rqCm]'))); await sleep(700);
  check('23 תגובה עם תמונה מוצגת בשרשור', /וגם דיו/.test(await p.innerText('#dlg')) && (await p.locator('#dlg .rqim').count()) === 2, [await p.innerText('#dlg'), await p.locator('#dlg .rqim').count()]); await p.evaluate(() => closeDlg()); check('24 לא נשלח', !LOG.length, LOG);
  await x.time(6 * HR); await x.net(1); await sleep(3500); const rk = [...DB.keys()].filter((k) => k.startsWith('/rq/'));
  check('25 נשלחו פעם אחת: בקשה, תמונה, תגובה ותמונת התגובה', (await p.evaluate(() => OQ.n())) === 0 && rk.length === 4 && rk.some((k) => /\/c\/[^/]+\/p\/1$/.test(k)) && rk.some((k) => /\/p\/r1$/.test(k)) && !LOG.some((l) => /^403/.test(l)), [rk, LOG, await p.evaluate(() => OQ.mine())]);
  const b = await p.evaluate(() => { const it = { c: 'tasks', id: 'z', b: { fields: { dl: { integerValue: '5' } } }, S: [{ k: 'a', m: 'PATCH', t: Date.now(), x: ['st', 'sub', 'ok', 'late'], f: { st: { stringValue: 'done' }, sub: { integerValue: String(Date.now()) }, ok: { integerValue: String(Date.now()) }, late: { stringValue: '' } } }] }; return OQ.build(it, it.S[0], null); });
  check('20 לאנדרואיד: סימוני זמן ואיחור', b.sub.integerValue === '__LP_NOW__' && b.late.stringValue === '__LP_LATE:5__', b);
  // מנהל: מחיקה, העברה וביטול תפיסה בלי אינטרנט
  { seed(); setD('/tasks/t3/p/w1', { img: S('x'), t: I(NOW), uid: S('w1') }); setD('/tasks/t5', task({ txt: S('להעביר') })); const y = await open(br, www, 'm'), q = y.page; await q.clock.setFixedTime(NOW); await q.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden) ACT.startBlank(); }); await q.evaluate(() => tkLoad()); await y.go('tk'); await q.evaluate(() => { TKST.L = [{ uid: 'w1', name: 'w1' }, { uid: 'w2', name: 'דנה' }]; }); await y.net(0); LOG.length = 0;
    await y.act('tkDel', 't1'); await y.yes(); check('30 מחיקת משימה בלי אינטרנט: יצאה מהרשימה', !(await y.t('t1')), await y.t('t1'));
    const mv = (id, u) => q.evaluate(async ([id, u]) => { const b = document.createElement('button'); b.dataset.id = id; ACT.tkMv(b); const f = document.querySelector('#dlg form[data-f=tkMv]'); f.u.value = u; FRM.tkMv(f); await new Promise((r) => setTimeout(r, 700)); }, [id, u]);
    await mv('t3', 'w2'); await mv('t5', 'w2'); check('31 העברה לעובד אחר מוצגת מיד', (await y.t('t3') || {}).ow === 'w2' && (await y.t('t5') || {}).ow === 'w2', [await y.t('t3'), LOG]); check('32 לא נשלח', !LOG.length, LOG);
    const nt = await q.evaluate(async () => { const v = LPS.v; LPS.v = () => 2; const i = LPS.exts.find((z) => z.re.test('oq-x')).items().find((z) => /t3$/.test(z.id)); const r = (await i.make()).map((s) => [s[0], s[2].replace(/^.*documents/, '')]); LPS.v = v; return r; });
    check('33 לאנדרואיד: קודם ההעברה (עם תנאי שלא השתנתה) ואז מחיקת התמונות', nt.length === 4 && nt[0][0] === 'PATCH' && /currentDocument.updateTime/.test(nt[0][1]) && nt.slice(1).every((s) => s[0] === 'DELETE'), nt);
    Object.assign(f('/tasks/t5'), { st: S('done'), open: S('') }); await y.net(1); await sleep(3500);
    check('34 נשלחו: נמחקה, הועברה, תמונות הביצוע הישנות נמחקו', !DB.has('/tasks/t1') && val(f('/tasks/t3').ow) === 'w2' && !DB.has('/tasks/t3/p/w1') && (await q.evaluate(() => OQ.n())) === 0, [f('/tasks/t3'), LOG, await q.evaluate(() => OQ.mine())]);
    const dd = await q.innerText('#dlg').catch(() => ''); check('35 משימה שבוצעה בינתיים לא הועברה, ויש הודעה', val(f('/tasks/t5').ow) === 'w1' && /להעביר/.test(dd) && /בוצעה/.test(dd), [f('/tasks/t5').ow, dd]); check('36 אין שגיאות JS אצל המנהל', !q.__errors.length, q.__errors); }
  check('21 אין שגיאות JS', !p.__errors.length, p.__errors); await br.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
