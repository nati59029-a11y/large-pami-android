'use strict';
// 23.12.2026 (בעל העסק): הוצאה מקופה שכבר נסגרה – שאלה במקום חסימה. מנהל: נרשמת אחרי אישור; עובד: נשלחת למנהל אחרי אישור.
// שימוש: node ui-co-old.js <www-dir>
const H = require('./harness');
const BZ0 = ['larg', 'peami'].join('');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + ' | ' + JSON.stringify(info).slice(0, 600)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const www = process.argv[2], browser = await H.launch(), log = [];
  const cfg = { mode: 'new', biz: { [BZ0]: { dataRoot: 'legacy', features: { scan: true, cashClose: true, suppliers: true } } }, admins: { '|m': 1 }, staff: { '|w': 1 } };
  const m = await H.newPage(browser, www, cfg, log, 'm'); await H.login(m.page, 'm@x.co'); await sleep(600);
  const r = await m.page.evaluate(async () => {
    const W = (ms) => new Promise((r) => setTimeout(r, ms || 200)), D = () => document.getElementById('dlg');
    S.zc = [{ id: 'zA', reg: 'i_yh', d: '2026-12-22', tm: '23:50', od: '2026-12-23', otm: '00:30' }]; const zc0 = JSON.stringify(S.zc);
    if (!S.cats.some((c) => c.id === 'dSim')) S.cats.push({ id: 'dSim', kind: 'exp', name: 'כללי בדיקה', beh: 'simple' });
    A = { cat: 'dSim', sub: '' };
    const form = document.createElement('form'); form.dataset.f = 'addsave';
    const set = (o) => { form.innerHTML = ''; for (const k in o) { const i = document.createElement('input'); i.name = k; i.value = o[k]; form.append(i); } };
    document.body.append(form);
    const F = { amt: '250', date: '2026-12-22', co: '1', creg: 'i_yh', cotm: '12:37', cowhy: 'חלב', why: 'חלב', note: 'חלב' };
    set(F); const n0 = S.tx.length, o = {};
    FRM.addsave(form, {}); await W(); o.q = D().open && D().innerText; o.n1 = S.tx.length - n0;
    D().querySelector('[data-a=closeDlg]').click(); await W(); o.n2 = S.tx.length - n0;
    FRM.addsave(form, {}); await W(); D().querySelector('[data-a=yes]').click(); await W(400); o.n3 = S.tx.length - n0; const t = S.tx[S.tx.length - 1];
    o.t = { d: t.date, a: t.amt, co: t.co }; o.zc = JSON.stringify(S.zc) === zc0; o.left = D().open ? D().innerText.slice(0, 200) : '';
    // הסגירה הבאה לא סופרת אותה; סיכום הסגירות כן מציג אותה
    const x = { id: 'm' + t.id, reg: 'i_yh', d: t.date, tm: '12:37', a: 250, zc: '', t: 1 };
    o.next = coIn(x, zcB(zcPrev('i_yh', '2026-12-23', '22:00', 'zB')), '2026-12-23', '22:00'); o.lost = coLost([x]).length;
    return o;
  });
  check('מנהל: שאלה, "חזרה" לא רושמת, "רשום בכל זאת" רושמת פעם אחת בתאריך המקורי', /כבר נסגרה/.test(r.q || '') && r.n1 === 0 && r.n2 === 0 && r.n3 === 1 && r.t.d === '2026-12-22' && r.t.co && r.t.co.tm === '12:37', r);
  check('הסגירות לא השתנו, לא נספרת בסגירה הבאה, מופיעה ב"לא נבדקו"', r.zc && r.next === 'out' && r.lost === 1, r);
  await m.ctx.close();
  const w = await H.newPage(browser, www, cfg, log, 'w'); await H.login(w.page, 'w@x.co'); await sleep(600);
  const e = await w.page.evaluate(async () => {
    const W = (ms) => new Promise((r) => setTimeout(r, ms || 300)), D = () => document.getElementById('dlg'), o = {};
    const of = window.flush; window.flush = async () => {}; window.wkLoad = async () => {}; ZL.i_yh = { id: 'zA', d: '2026-12-22', tm: '23:50', od: '2026-12-23', otm: '00:30' };
    const ob = window.coOldB; window.coOldB = async () => zcB(ZL.i_yh);
    WK.pages = ['data:image/png;base64,iVBORw0KGgo=']; const n0 = obGet().length, x = { reg: true, creg: 'i_yh', amt: '250', date: '2026-12-22', note: 'חלב', ctm: '12:37' };
    await wkSubmit(x); await W(); o.q = D().open && D().innerText; o.n1 = obGet().length - n0;
    D().querySelector('[data-a=yes]').click(); await W(600); o.n2 = obGet().length - n0; const L = obGet(); o.d = L.length && L[L.length - 1].data; window.flush = of; window.coOldB = ob; return o;
  });
  check('עובד: שאלה, ואחרי "שלח למנהל" נכנסת לתור פעם אחת', /אישור המנהל/.test(e.q || '') && e.n1 === 0 && e.n2 === 1 && e.d.date === '2026-12-22', e);
  await browser.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
