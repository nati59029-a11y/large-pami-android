'use strict';
// דף אכיל, שלב ד' (7.12.2026) – "גיטי המזכירה AI": חלון "לטיפול" והגדרות גיטי במסך "דפים אכילים מהמייל". בדפדפן (360px), עם רשת מדומה (בלי אמולטור):
//  1. מנהל: "לטיפול (N)" ברשימה; בחלון – "ממתין לנציג" למעלה, ואז כל הלקוחות לפי כתובת, עם סטטוס בעברית לכל פריט (אצל נציג / נשאלה / ממתין לאישור / הודפס / תקלה / חדש).
//  2. "מענה" – שולח op rep עם הטקסט; "הדפסה" (באישור) – op print; "החזר לגיטי" – רק מנהל (op resume).
//  3. "הגדרות גיטי" – נטען מהשרת (op cfg), שינוי שעת הסגירה ביום שישי נשמר; שעות לא תקינות – לא נשלח.
//  2א. (8.12.2026, שלב ד' חלק ב') "לשמור לפעם הבאה" – מסומן כברירת מחדל; לפני השליחה חלון עם השאלה (מתוך "לטיפול") והתשובה לעריכה → op rep עם kn:{q,a};
//      דחייה של השרת (kn-*) – החלון נשאר; בלי הסימון – נשלח בלי kn.
//  5. (8.12.2026, החלטת בעל העסק) "מה גיטי למדה" – קטע מתקפל בהגדרות גיטי, רק למנהל-על: רשימת פריטי הלקוחות (secAdminKn list aud:'cust'), עריכה,
//     כיבוי / הדלקה ומחיקה (באישור). מנהל העסק – בלי הקטע. 360px, מימין לשמאל.
//  4. עובד עם edb רואה את החלון בלי "החזר לגיטי" ובלי "הגדרות גיטי"; עובד בלי edb – לא רואה כלום. רוחב 360px בלי גלילה לצד, מימין לשמאל.
// שימוש: NODE_PATH=/opt/node-tools/node_modules node ui-edbm-todo.js <www-dir> [<screens-dir>]
const H = require('./harness');
const www = process.argv[2], shots = process.argv[3] || '';
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const F = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'orders'].map((k) => [k, true]));
const cfg = { mode: 'new', users: { m: 'biz-o', w: 'biz-o', x: 'biz-o', s: 'biz-o' }, sa: { s: 1 }, biz: { 'biz-o': { dataRoot: 'b', features: F, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1, 'b/biz-o/|s': 1 }, staff: { 'b/biz-o/|w': { perms: { edb: true } }, 'b/biz-o/|x': { perms: {} } } };
const pfx = 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/';
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
const enc = (v) => typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : v && typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } } : { stringValue: String(v) };
const id = (c) => 'm' + c.repeat(32);
const P = (m) => 'b/biz-o/edb_mail/' + m + '/0';
const IMG = (m) => [{ path: P(m), type: 'image/jpeg', name: 'cake.jpg', w: 1600, h: 1200 }];
const T0 = H.T0;
const B = { m: {
  [id('1')]: { from: 'dana@cust.example', subj: 'דף אכיל', txt: 'להדפיס', at: T0 - 60000, st: 'new', ua: false, ai: 'ok', files: IMG(id('1')), ack: { st: 'sent' }, hu: true, td: { why: 'human', at: T0, txt: 'אני רוצה נציג אנושי' }, hx: [{ w: 'b', t: 'שלום וברכה\nקיבלנו את ההזמנה של הדף האכיל.', at: T0 - 50000 }, { w: 'c', t: 'להוריד את השורה למטה', at: T0 - 40000 }], pv: { st: 'printed', src: 'direct', n: 0, alb: ['AAAAAAAAAA'], jobs: ['j1'] } },
  [id('2')]: { from: 'dana@cust.example', subj: 'עוד הזמנה', txt: 'עד מתי אתם פתוחים?', at: T0 - 120000, st: 'new', ua: false, ai: 'ok', files: IMG(id('2')), ack: { st: 'sent' }, td: { why: 'q', at: T0, txt: 'עד מתי אתם פתוחים?', kn: { id: 'kn' + 'a'.repeat(16), a: 'עד 22:00, ואם צריך – שאלו את יעל.' } } },
  [id('3')]: { from: 'eli@cust.example', subj: 'יום הולדת', txt: '10 עיגולים', at: T0 - 180000, st: 'new', ua: false, ai: 'ok', files: IMG(id('3')), pv: { st: 'sent', n: 1, alb: ['BBBBBBBBBB'], rv: 1 } },
  [id('4')]: { from: 'noa@cust.example', subj: '', txt: '', at: T0 - 240000, st: 'new', ua: false, ai: 'ok', files: IMG(id('4')), ask: { st: 'sent', k: 'print', r: 1, text: 'להדפיס?' } },
  [id('5')]: { from: 'noa@cust.example', subj: 'בר מצווה', txt: 'להדפיס', at: T0 - 300000, st: 'new', ua: false, ai: 'ok', files: IMG(id('5')), pv: { st: 'done', src: 'direct', n: 0, alb: [] }, okm: { st: 'sent' } },
  [id('6')]: { from: 'avi@cust.example', subj: 'חתונה', txt: 'להדפיס', at: T0 - 360000, st: 'new', ua: true, ai: 'ok', files: IMG(id('6')), pv: { st: 'perr', why: 'print', n: 0, alb: ['CCCCCCCCCC'] } },
}, kn: [
  { id: 'kn' + 'a'.repeat(16), t: T0 - 864e5, tu: T0, text: 'ש: עד מתי אתם פתוחים? ת: בימים ראשון עד חמישי עד 22:00, ובשישי עד 13:30.', kind: 'biz', st: 'on', aud: 'cust', ok: false, tl: [], src: { role: 'emp', ch: 'mail', t: 1 } },
  { id: 'kn' + 'b'.repeat(16), t: T0 - 2 * 864e5, tu: T0, text: 'ש: יש חניה? ת: יש חניה ברחוב, ליד הכניסה לחנות ממול לתחנת האוטובוס, בחינם אחרי שש בערב.', kind: 'biz', st: 'off', aud: 'cust', tl: [], src: { role: 'mgr', ch: 'mail', t: 1 } },
], calls: [], cfg: { on: false, sig: 'גיטי – המזכירה (AI)', pick: "מחכים לכם בלארג' פעמי, יהודה הנשיא 2", hrs: { 0: '10:00-22:00', 1: '10:00-22:00', 2: '10:00-22:00', 3: '10:00-22:00', 4: '10:00-22:00', 5: '09:00-13:30', 6: '' }, pq: true, price: 24.9, info: 'כתובת: יהודה הנשיא 2, בית שמש.\nמשלוחים: רק איסוף מהחנות.' } };
async function routes(page) {
  const dm = (k) => ({ name: pfx + 'edbm/' + k, fields: Object.fromEntries(Object.entries(B.m[k]).map(([a, v]) => [a, enc(v)])), updateTime: 'u', createTime: 'c' });
  await page.route(/:8080\/.*\/documents\/b\/biz-o:runQuery/, async (route) => {
    const q = JSON.parse(route.request().postData()).structuredQuery; if (q.from[0].collectionId !== 'edbm') return route.fallback();
    const L = Object.keys(B.m).filter((k) => B.m[k].st === 'new').map((k) => ({ document: dm(k), readTime: 'x' }));
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(L.length ? L : [{ readTime: 'x' }]) });
  });
  await page.route(/:8080\/.*\/documents\/b\/biz-o\/edbc\/_cfg/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: pfx + 'edbc/_cfg', fields: { on: { booleanValue: !!B.cfg.on } } }) }));
  await page.route(/:9199\/v0\/b\//, (route) => route.fulfill({ status: 404, body: '' }));
  await page.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ }
    B.calls.push({ n, d });
    let R = { ok: true };
    if (n === 'secEdbmPv' && d.op === 'rep' && d.kn && /0521234567/.test(d.kn.a)) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'לא נשלח: יש בנוסח טלפון', details: { reason: 'kn-phone' } } }) });
    if (n === 'secEdbmPv' && d.op === 'rep' && d.kn) R = B.privNo ? { ok: true, kn: 'priv-name', knMsg: 'לא נשמר: נראה שיש שם – נסחו בלי שמות' } : { ok: true, kn: 'saved' };
    if (n === 'secEdbmPv' && d.op === 'knsend') R = { ok: true, ask: true };
    if (n === 'secAdminKn') {
      const K = B.kn, it = K.find((i) => i.id === d.id);
      if (d.op === 'list') R = { ok: true, bizId: d.bizId, flag: { on: false }, kn: { items: K.filter((i) => d.aud !== 'cust' || i.aud === 'cust'), max: 300, tomb: 0, cust: K.filter((i) => i.aud === 'cust').length, custMax: 100 }, gk: { items: [] } };
      else if (d.op === 'edit' && it) { it.text = d.text; it.by = 'sa'; R = { ok: true, pool: 'kn', id: d.id, edited: true, text: d.text }; }
      else if ((d.op === 'on' || d.op === 'off') && it) { it.st = d.op; R = { ok: true, pool: 'kn', id: d.id, st: d.op }; }
      else if (d.op === 'auto' && it) { it.ok = d.on; R = { ok: true, pool: 'kn', id: d.id, auto: d.on }; }
      else if (d.op === 'del' && it) { B.kn = K.filter((i) => i.id !== d.id); R = { ok: true, pool: 'kn', id: d.id, deleted: true }; }
    }
    if (n === 'secEdbmPv' && d.op === 'cfg') { if (d.cfg) B.cfg = Object.assign({}, d.cfg); R = { ok: true, cfg: B.cfg, lp: true }; }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: R }) });
  });
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: require('path').join(shots, name) }); };
const txt = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
const click = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (e) e.click(); return !!e; }, sel);
// גם בתוך אזור הגלילה: אף רכיב לא יוצא מהצד של החלון
const wide = (page) => page.evaluate(() => { const d = document.getElementById('dlg'), r = d.getBoundingClientRect(), out = [...d.querySelectorAll('input,button,textarea,b,span,div')].filter((e) => { const q = e.getBoundingClientRect(); return q.width && (q.left < r.left - 1 || q.right > r.right + 1); }).length;
  return { sw: d.scrollWidth, cw: d.clientWidth + (out ? -999 : 0), out, dir: getComputedStyle(d).direction, doc: document.documentElement.scrollWidth, vw: window.innerWidth }; });

(async () => {
  const browser = await H.launch();
  const vp = { width: 360, height: 740 };
  const open = async (who) => {
    const S = await H.newPage(browser, www, cfg, [], who); const pg = S.page;
    await pg.clock.setSystemTime(T0); await pg.clock.resume();
    await routes(pg); await pg.setViewportSize(vp); await H.login(pg, who + '@x.co');
    await pg.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
    return S;
  };
  // 1. מנהל
  const Sm = await open('m'), pm = Sm.page;
  await pm.evaluate(() => go('edb')); await H.settle(pm, 600);
  await pm.evaluate(() => EdbMail.list()); await until(() => pm.evaluate(() => !!document.querySelector('[data-a=edbmTodo]')), 15000);
  const bar = await txt(pm, '[data-a=edbmTodo]');
  check('1 ברשימה: כפתור "לטיפול (3)" (ביקשה נציג, שאלה, תקלה בהדפסה) ו"הגדרות גיטי" למנהל', /לטיפול \(3\)/.test(bar) && !!(await pm.$('[data-a=edbmCfg]')), bar);
  // 11.12.2026 (בעל העסק): פריט "חדש" (אף אחד עוד לא טיפל בו) – נספר גם הוא, והכפתור מסומן
  const nw = await pm.evaluate(() => { const M = EdbMail.M, n0 = EdbMail.nTodo(); M.L.push({ id: 'mz', from: 'x@cust.example', files: [], at: Date.now() }); const n1 = EdbMail.nTodo(); M.L.pop(); return { n0, n1, st: EdbMail.gst({ files: [] }).t }; });
  check('1א פריט "חדש" נספר ב"לטיפול"', nw.n0 === 3 && nw.n1 === 4 && nw.st === 'חדש', nw);
  await until(() => pm.evaluate(() => !!document.getElementById('gitiSt')), 8000);
  const gs0 = await txt(pm, '#gitiSt');
  check('1ב שורת "גיטי: כבויה" למעלה (המתג כבוי)', /גיטי: כבויה/.test(gs0), gs0);
  const L0 = await txt(pm, '#dlg');
  check('1 בכרטיס: "ביקשה נציג אנושי" ו"לטיפול: הלקוחה שאלה שאלה"', /הלקוחה ביקשה נציג אנושי – גיטי לא עונה/.test(L0) && /לטיפול: הלקוחה שאלה שאלה/.test(L0) && /גיטי שלחה להדפסה ישירה/.test(L0), L0.slice(0, 400));
  await click(pm, '[data-a=edbmTodo]'); await until(() => pm.evaluate(() => !!document.getElementById('edbmT')), 10000); await H.settle(pm, 300);
  const T = await txt(pm, '#dlg');
  const iWait = T.indexOf('ממתין לנציג (3)'), iAll = T.indexOf('כל הלקוחות');
  check('1 "ממתין לנציג (3)" למעלה, ואחריו "כל הלקוחות"', iWait >= 0 && iAll > iWait, T.slice(0, 300));
  { const cv = await pm.evaluate(() => { const d = document.querySelector('#edbmT details'); return d ? { open: d.open, t: d.innerText } : null; });
    check('7 (11.12) "לטיפול": ההתכתבות עם הלקוחה – המייל המקורי, ההודעה שלנו והתשובה שלה', !!cv && cv.open && /ההתכתבות עם הלקוחה \(3\)/.test(cv.t) && /להדפיס/.test(cv.t) && /קיבלנו את ההזמנה של הדף האכיל/.test(cv.t) && /להוריד את השורה למטה/.test(cv.t), cv);
    const W7 = await wide(pm); check('7 360px: ההתכתבות בלי גלילה לצד', W7.sw <= W7.cw + 1 && W7.doc <= W7.vw + 1, W7); await shot(pm, '10-7-conv.png'); }
  const top = T.slice(iWait, iAll);
  check('1 "ממתין לנציג" – שלושת הפריטים עם הסיבה', /dana@cust\.example – הלקוחה ביקשה נציג אנושי/.test(top) && /dana@cust\.example – הלקוחה שאלה שאלה/.test(top) && /avi@cust\.example – ההדפסה בתחנה נכשלה/.test(top) && !/eli@|noa@/.test(top), top);
  const groups = await pm.evaluate(() => [...document.querySelectorAll('#edbmT h4[dir=ltr]')].map((h) => h.innerText.replace(/\s+/g, ' ').trim()));
  check('1 כל הלקוחות לפי כתובת (עם מספר הפריטים)', JSON.stringify(groups) === JSON.stringify(['dana@cust.example (2)', 'eli@cust.example (1)', 'noa@cust.example (2)', 'avi@cust.example (1)']), groups);
  const badges = await pm.evaluate(() => [...document.querySelectorAll('#edbmT .card')].map((c) => c.querySelector('b').innerText));
  check('1 סטטוס בעברית לכל פריט: אצל נציג ×2, ממתין לאישור, נשאלה, הודפס, תקלה', JSON.stringify(badges) === JSON.stringify(['אצל נציג', 'אצל נציג', 'ממתין לאישור', 'נשאלה', 'הודפס', 'תקלה']), badges);
  check('1 "הודפס" – "נשלחה הודעה ללקוחה"; "נשאלה" – "להדפיס?"; הטקסט של הלקוחה מוצג', /נשלחה הודעה ללקוחה/.test(T) && /"להדפיס\?"/.test(T) && /"עד מתי אתם פתוחים\?"/.test(T), T.slice(iAll, iAll + 600));
  const W = await wide(pm);
  check('1 360px: בלי גלילה לצד, מימין לשמאל', W.sw <= W.cw + 1 && W.doc <= W.vw + 1 && W.dir === 'rtl', W);
  check('1 מנהל: "החזר לגיטי" לפריטים שאצל נציג (2), "הדפסה" רק כשאפשר (לא אחרי שנשלח להדפסה)', (await pm.$$('#edbmT [data-a=edbmRes]')).length === 2 && !(await pm.$(`#edbmT [data-a=edbmPr][data-v="${id('1')}"]`)) && !!(await pm.$(`#edbmT [data-a=edbmPr][data-v="${id('3')}"]`)));
  await shot(pm, '10-1-todo.png');
  // 2. מענה
  await click(pm, `#edbmT [data-a=edbmRep][data-v="${id('2')}"]`); await H.settle(pm, 200);
  check('2 "מענה" – תיבת טקסט, ונשלח רק לכתובת המקורית', /רק לכתובת: dana@cust\.example/.test(await txt(pm, '#dlg')) && !!(await pm.$('#edbmRepT')));
  check('2 שולח מאומת – בלי אזהרה בחלון המענה', !/Gmail לא אישר/.test(await txt(pm, '#dlg')));
  check('2א "לשמור לפעם הבאה" מסומן כברירת מחדל', await pm.evaluate(() => { const c = document.getElementById('edbmRepK'); return !!c && c.checked; }));
  const RT = 'היי דנה,\nאנחנו פתוחים עד 22:00. מחכים לך!';
  await pm.fill('#edbmRepT', RT);
  await click(pm, '[data-a=edbmRep2]'); await H.settle(pm, 200);
  check('2א שורת הפנייה ("היי דנה,") לא נכנסת לתשובה השמורה; אזהרה: שם / כתובת / הזמנה מסוימת – גיטי תבקש אישור', /גיטי תבקש מכם אישור בכל פעם/.test(await txt(pm, '#dlg')) && /בלי טלפונים, קישורים, מחירים ומספרים/.test(await txt(pm, '#dlg')));
  check('2א "גיטי תבדוק שאין פרטים אישיים לפני שמירה"', /גיטי תבדוק שאין פרטים אישיים לפני שמירה/.test(await txt(pm, '#dlg')) && !/רק פנייה/.test(await txt(pm, '#dlg')));
  check('2א לפני השליחה – השאלה והתשובה לעריכה (השאלה מתוך "לטיפול")', await pm.evaluate(() => (document.getElementById('edbmKq') || {}).value === 'עד מתי אתם פתוחים?' && (document.getElementById('edbmKa') || {}).value === 'אנחנו פתוחים עד 22:00. מחכים לך!'));
  check('2א עדיין לא נשלח', !B.calls.some((c) => c.d.op === 'rep'));
  const W3 = await wide(pm);
  check('2א 360px: חלון השמירה בלי גלילה לצד', W3.sw <= W3.cw + 1 && W3.doc <= W3.vw + 1 && W3.dir === 'rtl', W3);
  await shot(pm, '10-2-kn-save.png');
  await pm.fill('#edbmKa', 'אפשר להתקשר 0521234567');
  await click(pm, '[data-a=edbmRep3][data-k="1"]');
  await until(() => B.calls.some((c) => c.d.op === 'rep'), 5000); await H.settle(pm, 300);
  check('2א דחייה של השרת – חלון השמירה נשאר לתיקון', !!(await pm.$('#edbmKq')) && !(await pm.$('#edbmT')));
  // חזרה לעריכת המענה – הטקסט נשמר
  await click(pm, '#dlg [data-a=edbmRep]'); await H.settle(pm, 200);
  check('2א "חזרה" – המענה נשאר', await pm.evaluate((v) => (document.getElementById('edbmRepT') || {}).value === v, RT));
  await click(pm, '[data-a=edbmRep2]'); await H.settle(pm, 200);
  await pm.fill('#edbmKa', 'בימים ראשון עד חמישי עד 22:00.');
  B.calls.length = 0;
  await click(pm, '[data-a=edbmRep3][data-k="1"]');
  await until(() => B.calls.some((c) => c.d.op === 'rep'), 5000);
  const cr = B.calls.find((c) => c.d.op === 'rep');
  check('2 op rep עם המזהה והטקסט', cr && cr.n === 'secEdbmPv' && cr.d.mid === id('2') && cr.d.text === RT, cr);
  check('2א kn – השאלה והתשובה כפי שנערכו', cr && cr.d.kn && cr.d.kn.q === 'עד מתי אתם פתוחים?' && cr.d.kn.a === 'בימים ראשון עד חמישי עד 22:00.', cr);
  await until(() => pm.evaluate(() => !!document.getElementById('edbmT')), 5000);
  // בלי הסימון – נשלח בלי kn
  await click(pm, `#edbmT [data-a=edbmRep][data-v="${id('1')}"]`); await H.settle(pm, 200);
  await pm.fill('#edbmRepT', 'נציג יחזור אלייך היום.');
  await pm.evaluate(() => { document.getElementById('edbmRepK').checked = false; });
  B.calls.length = 0;
  await click(pm, '[data-a=edbmRep2]');
  await until(() => B.calls.some((c) => c.d.op === 'rep'), 5000);
  const cr2 = B.calls.find((c) => c.d.op === 'rep');
  check('2א בלי "לשמור" – נשלח מיד, בלי kn', cr2 && cr2.d.mid === id('1') && cr2.d.kn === undefined, cr2);
  await until(() => pm.evaluate(() => !!document.getElementById('edbmT')), 5000);
  // פנייה בלי פסיק / באנגלית / "תודה <שם>" – לא נכנסת למילוי מראש; טקסט שהוא רק פנייה – נשאר כמו שהוא, עם אזהרה
  for (const [t, want, warn] of [['Hi Dana,\nאנחנו פתוחים עד 22:00.', 'אנחנו פתוחים עד 22:00.', false], ['שלום רב לדנה,\nפתוחים עד 22:00.', 'פתוחים עד 22:00.', false],
    ['תודה דנה, פתוחים עד 22:00.', 'פתוחים עד 22:00.', false], ['דנה היקרה,\nעד 22:00.', 'עד 22:00.', false], ['היי דנה', 'היי דנה', true]]) {
    await click(pm, `#edbmT [data-a=edbmRep][data-v="${id('2')}"]`); await H.settle(pm, 200);
    await pm.fill('#edbmRepT', t); await click(pm, '[data-a=edbmRep2]'); await H.settle(pm, 200);
    const v = await pm.evaluate(() => (document.getElementById('edbmKa') || {}).value), wt = /רק פנייה/.test(await txt(pm, '#dlg'));
    check('2א מילוי מראש בלי פנייה: ' + JSON.stringify(t), v === want && wt === warn, { v, wt });
    await pm.evaluate(() => ACT.edbmTodo()); await until(() => pm.evaluate(() => !!document.getElementById('edbmT')), 5000);
  }
  // הודעת השרת כשבדיקת הפרטיות לא אישרה
  B.privNo = true;
  await click(pm, `#edbmT [data-a=edbmRep][data-v="${id('2')}"]`); await H.settle(pm, 200);
  await pm.fill('#edbmRepT', 'פתוחים עד 22:00.'); await click(pm, '[data-a=edbmRep2]'); await H.settle(pm, 200);
  await click(pm, '[data-a=edbmRep3][data-k="1"]');
  check('2א בדיקת הפרטיות לא אישרה – הנציג מקבל את ההודעה בעברית', await until(() => pm.evaluate(() => /התשובה נשלחה\. לא נשמר: נראה שיש שם/.test(document.body.innerText)), 5000));
  B.privNo = false;
  await until(() => pm.evaluate(() => !!document.getElementById('edbmT')), 5000);
  // תיקון בודק: שולח לא מאומת (ua) – אזהרה בחלון המענה
  await click(pm, `#edbmT [data-a=edbmRep][data-v="${id('6')}"]`); await H.settle(pm, 200);
  check('2 שולח לא מאומת – אזהרה בחלון המענה', /Gmail לא אישר.*אל תשלחו פרטים אישיים/.test(await txt(pm, '#dlg')));
  await shot(pm, '10-2-reply-ua.png');
  await click(pm, '#dlg [data-a=edbmTodo]'); await until(() => pm.evaluate(() => !!document.getElementById('edbmT')), 5000);
  // 8.12.2026 (החלטת בעל העסק): תשובה שמורה שמבקשת אישור – הצעה + "לשלוח את התשובה הזו" → "בכל פעם – לענות לבד?" → כן: op knok
  check('6 "לטיפול": התשובה השמורה כהצעה, עם "לשלוח את התשובה הזו"', /תשובה שמורה \(מבקשת אישור\)/.test(await txt(pm, '#edbmT')) && /שאלו את יעל/.test(await txt(pm, '#edbmT')) && !!(await pm.$(`#edbmT [data-a=edbmKnSend][data-v="${id('2')}"]`)) && (await pm.$$('#edbmT [data-a=edbmKnSend]')).length === 1);
  const W6 = await wide(pm);
  check('6 360px: בלי גלילה לצד', W6.sw <= W6.cw + 1 && W6.doc <= W6.vw + 1, W6);
  await click(pm, `#edbmT [data-a=edbmKnSend][data-v="${id('2')}"]`);
  await until(() => pm.evaluate(() => !!document.querySelector('[data-a=edbmKnOk]')), 5000);
  const kc = B.calls.find((c) => c.d.op === 'knsend');
  check('6 op knsend עם הפריט והתשובה השמורה', kc && kc.d.mid === id('2') && kc.d.id === 'kn' + 'a'.repeat(16), kc);
  check('6 אחרי השליחה: "בכל פעם שתגיע שאלה כזו – לענות לבד את התשובה הזו?"', /בכל פעם שתגיע שאלה כזו – לענות לבד את התשובה הזו\?/.test(await txt(pm, '#dlg')));
  await shot(pm, '10-6-kn-ok.png');
  await click(pm, '[data-a=edbmKnOk]');
  await until(() => B.calls.some((c) => c.d.op === 'knok'), 5000);
  const ko = B.calls.find((c) => c.d.op === 'knok');
  check('6 "כן" – op knok on:true', ko && ko.d.id === 'kn' + 'a'.repeat(16) && ko.d.on === true, ko);
  await until(() => pm.evaluate(() => !!document.getElementById('edbmT')), 5000);
  // הדפסה במקום הלקוחה
  await click(pm, `#edbmT [data-a=edbmPr][data-v="${id('3')}"]`); await H.settle(pm, 200);
  check('2 "הדפסה" מבקש אישור (דף הטיוטה, נרשם ביומן)', /להדפיס במקום הלקוחה\?/.test(await txt(pm, '#dlg')) && /נרשמת ביומן/.test(await txt(pm, '#dlg')));
  await shot(pm, '10-2-print-confirm.png');
  await click(pm, '[data-a=edbmPr2]'); await until(() => B.calls.some((c) => c.d.op === 'print'), 5000);
  check('2 op print', B.calls.some((c) => c.d.op === 'print' && c.d.mid === id('3')));
  await until(() => pm.evaluate(() => !!document.getElementById('edbmT')), 5000);
  await click(pm, `#edbmT [data-a=edbmRes][data-v="${id('1')}"]`); await until(() => B.calls.some((c) => c.d.op === 'resume'), 5000);
  check('2 "החזר לגיטי" – op resume', B.calls.some((c) => c.d.op === 'resume' && c.d.mid === id('1')));
  // 3. הגדרות
  await pm.evaluate(() => EdbMail.list()); await until(() => pm.evaluate(() => !!document.querySelector('[data-a=edbmCfg]')), 10000);
  await click(pm, '[data-a=edbmCfg]'); await until(() => pm.evaluate(() => !!document.getElementById('gcSig')), 10000);
  const f = await pm.evaluate(() => ({ on: document.getElementById('gcOn').checked, sig: document.getElementById('gcSig').value, pick: document.getElementById('gcPick').value, o5: document.getElementById('gcO5').value, c5: document.getElementById('gcC5').value, o6: document.getElementById('gcO6').value, pq: document.getElementById('gcPq').checked, pr: document.getElementById('gcPrice').value }));
  check('3 ההגדרות נטענו מהשרת (ברירות המחדל של לארג\' פעמי)', !f.on && f.sig === 'גיטי – המזכירה (AI)' && /יהודה הנשיא 2/.test(f.pick) && f.o5 === '09:00' && f.c5 === '13:30' && f.o6 === '' && f.pq && f.pr === '24.9', f);
  const W2 = await wide(pm);
  check('3 360px: בלי גלילה לצד', W2.sw <= W2.cw + 1 && W2.doc <= W2.vw + 1, W2);
  // 11.12.2026 (בעל העסק): "מידע על העסק" – תיבת טקסט מימין לשמאל, ממולאת מהשרת (ברירת המחדל / מה שנשמר), עד 3000 תווים
  const inf = await pm.evaluate(() => { const t = document.getElementById('gcInfo'); const r = t && t.getBoundingClientRect(); return t && { v: t.value, dir: t.dir, max: t.maxLength, w: r.width, lab: (document.querySelector('label[for=gcInfo]') || {}).textContent || '' }; });
  check('3ד (11.12) "מידע על העסק" – ממולא, RTL, עד 3000, נכנס ב-360px', inf && /יהודה הנשיא 2/.test(inf.v) && inf.dir === 'rtl' && inf.max === 3000 && inf.w <= 360 && /גיטי עונה ממנו על שאלות/.test(inf.lab), inf);
  await shot(pm, '10-3-settings.png');
  // 3א (11.12.2026, תקלה אצל בעל העסק): סימון "גיטי מנהלת…" ← "נוסחי הודעות" ← חזרה – הסימון והשינויים נשארים (עם הודעה שעוד לא נשמר)
  await pm.evaluate(() => { document.getElementById('gcOn').checked = true; }); await pm.fill('#gcSig', 'בדיקה');
  await click(pm, '[data-a=edbmTpl]'); await until(() => pm.evaluate(() => /נוסחי הודעות/.test(document.querySelector('#dlg')?.innerText || '') && !document.getElementById('gcOn')), 10000);
  await H.settle(pm, 400);
  await click(pm, '#dlg [data-a=edbmCfg]'); await until(() => pm.evaluate(() => !!document.getElementById('gcOn')), 10000);
  const kp = await pm.evaluate(() => ({ on: document.getElementById('gcOn').checked, sig: document.getElementById('gcSig').value, warn: !!document.getElementById('gcKept'), o5: document.getElementById('gcO5').value }));
  check('3א חזרה מ"נוסחי הודעות" – הסימון והחתימה נשארו, עם "עוד לא נשמרו"', kp.on && kp.sig === 'בדיקה' && kp.warn && kp.o5 === '09:00', kp);
  check('3א עוד לא נשלחה שמירה', !B.calls.some((c) => c.d.op === 'cfg' && c.d.cfg));
  await pm.fill('#gcSig', 'גיטי – המזכירה (AI)'); await pm.evaluate(() => { document.getElementById('gcOn').checked = false; });
  await pm.fill('#gcC5', '08:00'); const n0 = B.calls.length;
  await click(pm, '[data-a=edbmCfg2]'); await H.settle(pm, 400);
  check('3 שעות לא תקינות (סגירה לפני פתיחה) – לא נשלח', B.calls.length === n0);
  await pm.fill('#gcInfo', 'כתובת: יהודה הנשיא 2, בית שמש.\nמשלוחים: אין.'); await pm.fill('#gcC5', '14:00'); await pm.evaluate(() => { document.getElementById('gcOn').checked = true; document.getElementById('gcNoSig').checked = true; });
  await click(pm, '[data-a=edbmCfg2]'); await until(() => B.calls.some((c) => c.d.op === 'cfg' && c.d.cfg), 5000);
  const cs = B.calls.find((c) => c.d.op === 'cfg' && c.d.cfg);
  check('3 נשמר: שישי 09:00-14:00, המתג דלוק, המחיר מספר, שבת ריק', cs && cs.d.cfg.hrs[5] === '09:00-14:00' && cs.d.cfg.on === true && cs.d.cfg.price === 24.9 && cs.d.cfg.hrs[6] === '' && cs.d.cfg.hrs[0] === '10:00-22:00', cs && cs.d);
  check('3ג (11.12) "בלי חתימה" נשלח בשמירה (nosig)', cs && cs.d.cfg.nosig === true, cs && cs.d);
  check('3ד (11.12) "מידע על העסק" נשלח בשמירה כמו שנכתב', cs && cs.d.cfg.info === 'כתובת: יהודה הנשיא 2, בית שמש.\nמשלוחים: אין.', cs && cs.d);
  check('3 תקרת דפים יומית לעסק (pday): ריק = ללא הגבלה (null) – ברירת המחדל', cs && cs.d.cfg.pday === null && !(await pm.evaluate(() => document.getElementById('gcPday')?.value || '')), cs && cs.d);
  await until(() => pm.evaluate(() => /פעילה/.test(document.getElementById('gitiSt')?.innerText || '')), 8000);
  const gs1 = await txt(pm, '#gitiSt');
  check('3ב אחרי שמירה עם המתג דלוק – "גיטי: פעילה"', /גיטי: פעילה/.test(gs1), gs1);
  check('5 מנהל העסק (לא מנהל-על) – בלי "מה גיטי למדה"', !(await pm.$('#gkL')));
  // 5. מנהל-על: "מה גיטי למדה" בהגדרות גיטי
  const Ss = await open('s'), ps = Ss.page;
  await ps.evaluate(() => go('edb')); await H.settle(ps, 600);
  await ps.evaluate(() => EdbMail.list()); await until(() => ps.evaluate(() => !!document.querySelector('[data-a=edbmCfg]')), 15000);
  await click(ps, '[data-a=edbmCfg]'); await until(() => ps.evaluate(() => !!document.getElementById('gcOn')), 10000);
  check('5 מנהל-על: הקטע "מה גיטי למדה" סגור, ובלי קריאה לשרת עד שפותחים', !!(await ps.$('#gkL')) && (await ps.evaluate(() => !document.getElementById('gkL').open)) && !B.calls.some((c) => c.n === 'secAdminKn'));
  await ps.evaluate(() => { const d = document.getElementById('gkL'); d.open = true; d.scrollIntoView(); });
  await until(() => ps.evaluate(() => document.querySelectorAll('#gkLB .card').length === 2), 5000);
  const lc = B.calls.find((c) => c.n === 'secAdminKn');
  check('5 נטען דרך secAdminKn list aud:cust בעסק הנוכחי', lc && lc.d.op === 'list' && lc.d.aud === 'cust' && lc.d.bizId === 'biz-o', lc);
  const lt = await txt(ps, '#gkLB');
  check('5 הרשימה: שאלה ותשובה, פעיל / כבוי, מונה מתוך 100, אזהרה שהמענה כבוי', /ש: עד מתי אתם פתוחים\?/.test(lt) && /ת: בימים ראשון/.test(lt) && /פעיל/.test(lt) && /כבוי/.test(lt) && /\(2 מתוך 100\)/.test(lt) && /המענה ללקוחות מתוך הידע כבוי/.test(lt), lt.slice(0, 300));
  const W5 = await wide(ps);
  check('5 360px: בלי גלילה לצד, מימין לשמאל', W5.sw <= W5.cw + 1 && W5.doc <= W5.vw + 1 && W5.dir === 'rtl', W5);
  await shot(ps, '10-5-kn-list.png');
  const KA = 'kn' + 'a'.repeat(16), KB = 'kn' + 'b'.repeat(16);
  await ps.fill('#gcSig', 'שינוי שלא נשמר'); // שדות ההגדרות לא נמחקים כשהרשימה מתרעננת
  await click(ps, `#gkLB [data-a=edbmKnE][data-v="${KA}"]`); await H.settle(ps, 150);
  check('5 עריכה: השאלה והתשובה בשדות נפרדים', await ps.evaluate(() => (document.getElementById('gkQ') || {}).value === 'עד מתי אתם פתוחים?' && /^בימים ראשון/.test((document.getElementById('gkA') || {}).value || '')));
  await ps.fill('#gkA', 'עד 22:00.');
  await click(ps, `#gkLB [data-a=edbmKnS][data-v="${KA}"]`);
  await until(() => B.calls.some((c) => c.n === 'secAdminKn' && c.d.op === 'edit'), 5000); await H.settle(ps, 200);
  const ec = B.calls.find((c) => c.n === 'secAdminKn' && c.d.op === 'edit');
  check('5 עריכה נשלחת כ-"ש: … ת: …" (pool kn)', ec && ec.d.text === 'ש: עד מתי אתם פתוחים? ת: עד 22:00.' && ec.d.pool === 'kn' && ec.d.id === KA, ec && ec.d);
  check('5 אחרי העריכה – הנוסח החדש ברשימה, ושדה ההגדרות נשאר', /ת: עד 22:00\./.test(await txt(ps, '#gkLB')) && (await ps.evaluate(() => document.getElementById('gcSig').value)) === 'שינוי שלא נשמר');
  await click(ps, `#gkLB [data-a=edbmKnT][data-v="${KB}"]`);
  await until(() => B.calls.some((c) => c.n === 'secAdminKn' && c.d.op === 'on'), 5000); await H.settle(ps, 200);
  const cardT = (i) => ps.evaluate((k) => (document.querySelectorAll('#gkLB .card')[k] || {}).innerText || '', i);
  check('5 "מבקש אישור" / "עונה לבד" לכל פריט', /מבקש אישור/.test(await cardT(0)) && /עונה לבד/.test(await cardT(1)), [await cardT(0), await cardT(1)]);
  await click(ps, `#gkLB [data-a=edbmKnA][data-v="${KA}"]`);
  await until(() => B.calls.some((c) => c.n === 'secAdminKn' && c.d.op === 'auto'), 5000); await H.settle(ps, 200);
  const ac = B.calls.find((c) => c.n === 'secAdminKn' && c.d.op === 'auto');
  check('5 החלפה ל"עונה לבד" – op auto on:true', ac && ac.d.id === KA && ac.d.on === true && ac.d.pool === 'kn' && /עונה לבד/.test(await cardT(0)) && !/מבקש אישור/.test(await cardT(0)), ac && ac.d);
  check('5 הדלקה של פריט כבוי – op on', B.kn.find((i) => i.id === KB).st === 'on' && !/כבוי/.test(await txt(ps, '#gkLB .card:nth-of-type(2)')));
  await click(ps, `#gkLB [data-a=edbmKnT][data-v="${KA}"]`);
  await until(() => B.calls.some((c) => c.n === 'secAdminKn' && c.d.op === 'off'), 5000);
  await click(ps, `#gkLB [data-a=edbmKnD][data-v="${KA}"]`); await H.settle(ps, 150);
  check('5 מחיקה: לחיצה ראשונה רק מבקשת אישור', !B.calls.some((c) => c.n === 'secAdminKn' && c.d.op === 'del') && /בטוח\? למחוק/.test(await txt(ps, '#gkLB')));
  await click(ps, `#gkLB [data-a=edbmKnD][data-v="${KA}"]`);
  await until(() => B.calls.some((c) => c.n === 'secAdminKn' && c.d.op === 'del'), 5000); await H.settle(ps, 200);
  check('5 מחיקה: op del, והפריט יצא מהרשימה', (await ps.$$('#gkLB .card')).length === 1 && /\(1 מתוך 100\)/.test(await txt(ps, '#gkLB')));
  check('5 בלי שגיאות JS אצל מנהל-העל', ps.__errors.length === 0, ps.__errors);
  await Ss.ctx.close();
  // 4. עובדים
  const Sw = await open('w'), pw = Sw.page;
  await pw.evaluate(() => go('edb')); await H.settle(pw, 600);
  await pw.evaluate(() => EdbMail.list()); await until(() => pw.evaluate(() => !!document.querySelector('[data-a=edbmTodo]')), 15000);
  await click(pw, '[data-a=edbmTodo]'); await until(() => pw.evaluate(() => !!document.getElementById('edbmT')), 10000);
  check('4 עובד עם edb: רואה "לטיפול", בלי "החזר לגיטי" ובלי "הגדרות גיטי"', (await pw.$$('#edbmT .card')).length === 6 && !(await pw.$('[data-a=edbmRes]')) && !(await pw.$('[data-a=edbmCfg]')));
  const Sx = await open('x'), px = Sx.page;
  await H.settle(px, 600);
  const xs = await px.evaluate(() => { ACT.edbmTodo && ACT.edbmTodo(); return new Promise((r) => setTimeout(() => r({ ok: EdbMail.ok(), t: !!document.getElementById('edbmT') }), 800)); });
  check('4 עובד בלי edb: לא רואה את החלון', xs.ok === false && xs.t === false, xs);
  check('בלי שגיאות JS', pm.__errors.length === 0 && pw.__errors.length === 0 && px.__errors.length === 0, [pm.__errors, pw.__errors, px.__errors]);
  await Sm.ctx.close(); await Sw.ctx.close(); await Sx.ctx.close(); await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
