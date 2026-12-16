'use strict';
// מיזוג שני כרטיסי ספק (sup-merge.js). שימוש: node ui-sup-merge.js <www-dir> [shots-dir]
const H = require('./harness');
const BZ0 = ['larg', 'peami'].join('');
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 500) : '')); };
(async () => {
  const [www, shots] = process.argv.slice(2); const browser = await H.launch();
  const cfg = { mode: 'new', biz: { [BZ0]: { dataRoot: 'legacy', features: ALL } }, admins: { '|m': 1 }, staff: {} };
  const m = await H.newPage(browser, www, cfg, [], 'm'); const p = m.page; await p.setViewportSize({ width: 400, height: 800 }); await H.login(p, 'm@x.co');
  const shot = async (n) => { if (shots) await p.screenshot({ path: `${shots}/${n}.png` }); };
  const before = await p.evaluate(() => {
    try { sheetClose(); } catch (e) {}
    S.subs.push({ id: 'sA1', cat: 'e_sup', name: 'ר שמאי' }, { id: 'sB1', cat: 'e_sup', name: 'שמאי', hp: '512345678', al: ['שמאי בע"מ'], ext: { phone: '0501234567' } }, { id: 'sC1', cat: 'e_sup', name: 'ספק אחר' });
    const T = (id, sub, amt, inv, o) => Object.assign({ id, t: 'exp', cat: 'e_sup', sub, date: today(), amt, kind: 'inv', plan: today().slice(0, 7), inv, note: '', pays: [] }, o);
    S.tx.push(T('a1', 'sA1', 100, '11'), T('a2', 'sA1', 200, '12', { pays: [{ id: 'p1', d: today(), a: 50, m: 'מזומן' }] }), T('b1', 'sB1', 70, '13'), T('b2', 'sB1', 100, '11'), T('c1', 'sC1', 5, '11'));
    S.tx.push({ id: 'i1', t: 'inc', cat: catsOf('inc')[0].id, sub: null, date: today(), amt: 9, off: { sub: 'sB1' }, note: '' });
    S.inbox.push({ id: 'q1', at: new Date().toISOString(), by: 'עובד', d: { cat: 'e_sup', sub: 'sB1', amt: 5, date: today() } });
    S.imp = { ids: [], subs: ['sB1', 'sA1'], cats: [], fills: [] };
    save(); NAV.length = 1; go('card', 'sB1');
    return { n: S.tx.length, tot: rnd(sum(S.tx, (t) => +t.amt || 0)), open: rnd(bsum('sA1') + bsum('sB1')) };
  }); await H.settle(p, 400);
  await p.click('#main [data-a=subMenu]'); await H.settle(p, 300); await shot('1-menu');
  check('1 כפתור המיזוג בהגדרות הכרטיס', await p.locator('#dlg [data-a=smPick]').count() === 1);
  await p.click('#dlg [data-a=smPick]'); await H.settle(p, 300);
  const g = await p.evaluate(() => [...document.querySelectorAll('#dlg optgroup')].map((x) => [x.label, [...x.children].map((o) => o.value)]));
  check('2 "ר שמאי" מוצע ראשון כשם דומה', g[0][0] === 'שמות דומים' && g[0][1].includes('sA1') && !g[0][1].includes('sC1'), g[0]); await shot('2-pick');
  await p.selectOption('#dlg select[name=b]', 'sA1'); await p.click('#dlg form button.btn:not([type=button])'); await H.settle(p, 300); await shot('3-keep');
  const w = await p.locator('#dlg').innerText();
  check('3 אזהרה על חשבונית 11 שרשומה בשניהם, ורק עליה', /חשבונית אחת נראית רשומה/.test(w) && /חשבונית 11/.test(w) && !/חשבונית 13/.test(w), w);
  check('3א עד האישור שום דבר לא השתנה', await p.evaluate(() => txOfSub('sB1').length === 2 && txOfSub('sA1').length === 2));
  await p.check('#dlg input[name=keep][value=sA1]'); await p.click('#dlg form button.btn:not([type=button])'); await H.settle(p, 500); await shot('4-done');
  const a = await p.evaluate(() => { const s = S.subs.find((x) => x.id === 'sA1'); const saved = JSON.parse(localStorage.getItem(KEY));
    return { v: cur(), ids: txOfSub('sA1').map((t) => t.id).sort(), gone: !S.subs.some((x) => x.id === 'sB1'), s, off: S.tx.find((t) => t.id === 'i1').off.sub, inb: S.inbox.find((x) => x.id === 'q1').d.sub, c: txOfSub('sC1').length, imp: S.imp.subs, n: S.tx.length, tot: rnd(sum(S.tx, (t) => +t.amt || 0)), open: bsum('sA1'), pay: S.tx.find((t) => t.id === 'a2').pays.length, sv: saved.subs.some((x) => x.id === 'sB1'), svn: saved.tx.filter((t) => t.sub === 'sA1').length }; });
  check('4 כל החשבוניות בכרטיס אחד, השני נמחק, ונשמר במכשיר', a.ids.join() === 'a1,a2,b1,b2' && a.gone && !a.sv && a.svn === 4, a);
  check('5 מספר התנועות, הסכום הכולל, החוב הפתוח והתשלומים לא השתנו', a.n === before.n && a.tot === before.tot && a.open === before.open && a.pay === 1, before);
  check('6 קיזוז וממתין לאישור עברו; ספק אחר לא נגע; ביטול ייבוא לא ימחק', a.off === 'sA1' && a.inb === 'sA1' && a.c === 1 && a.imp.length === 0);
  check('7 השם הישן, הח.פ והטלפון נשמרו', a.s.al.includes('שמאי') && a.s.hp === '512345678' && a.s.ext.phone === '0501234567', a.s);
  const l = await p.evaluate(() => { S.tx.push({ id: 'z1', t: 'exp', cat: 'e_sup', sub: 'sB1', date: today(), amt: 1, kind: 'inv', inv: '99', pays: [] }); const nm = subName(S.tx[S.tx.length - 1]); save();
    const n0 = S.subs.length; if (window.supSyncNames) window.supSyncNames(['שמאי']); return { nm, sub: S.tx.find((t) => t.id === 'z1').sub, add: S.subs.length - n0 }; });
  check('8 מסמך מאוחר עם המזהה הישן עובר לכרטיס שנשאר; סנכרון ספקים לא יוצר אותו שוב', l.nm === 'ר שמאי' && l.sub === 'sA1' && l.add === 0, l);
  const errs = (p.__errors || []).filter((x) => !/favicon/.test(x)); check('9 בלי שגיאות JS', errs.length === 0, errs);
  await browser.close(); console.log(fail ? 'תוצאה: נכשל' : 'תוצאה: הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
