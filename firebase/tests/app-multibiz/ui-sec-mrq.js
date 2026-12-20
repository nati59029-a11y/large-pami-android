'use strict';
// בקשות מנהלים לעדכון האפליקציה, שלבים 3-4 (29.11.2026, index.html + secretary.js) – רשת מדומה (בלי שרת), כמו ui-sec-mrq-btn.js:
//  - מסך התור של בעל העסק (saq): list עם mr:true; כרטיס k:'mr' לכל סטטוס – הכפתורים הנכונים בלבד; "ממתין לך" למעלה; הפרטים נטענים ב"פתח", ההיסטוריה רק בלחיצה.
//  - own: תשובה (טקסט + סוג) → "תצוגה מקדימה" (preview) → "שלח למנהל" → אישור → ownReply עם אותו טקסט וסוג. שינוי טקסט אחרי התצוגה – התצוגה נמחקת.
//  - wait: "העתק ל-Claude" מעתיק את docTxt; "אשר לבנייה" → אישור → approve עם הגרסה. back בלי הערה – לא נשלח.
//  - "בקשות לעדכון האפליקציה": בקשת מנהל (src:'mgr') עם תגית לפי ms, בלי "שלח למפתח האפליקציה", מסנן "בקשות מנהלים"; בקשה ישנה – כמו קודם.
//  - הגדרות המזכירה: מתג "בקשות מנהלים" (secPrefs op:'mrqOn'); שרת ישן (בלי mrq ב-secState) – בלי הכרטיס.
//  - 360px: בלי גלילה לרוחב, מטרות לחיצה 44px, בלי שגיאות JS.
// שימוש: node ui-sec-mrq.js <www-dir> [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-o';
const FEAT = { scan: true, tasks: true, orders: true, suppliers: true, cashClose: true, secretary: true, requests: true };
const now = H.T0;
const small = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h < 44), sel);
const noHs = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 1);
const rid = (c) => 'm' + c.repeat(32);
const ST = ['own', 'wait', 'build', 'fix', 'stop', 'clar', 'spec', 'conf', 'done', 'rej'];
const CH = 'abcdef0123';
const DOC = '# בקשת שינוי: שדה מחיר לפריט\nעסק: עסק בדיקה · מבקש: רותי (מנהל)\n## 1. מטרה\nלהציג מחיר';
// פריטי התור: פריט mr לכל סטטוס + שאלה רגילה
const items = () => ST.map((st, i) => ({ id: 'mr_' + BIZ + '_' + rid(CH[i]), k: 'mr', mr: rid(CH[i]), biz: BIZ, bizName: 'עסק בדיקה', ch: i % 2 ? 'wa' : 'mail', to: i % 2 ? '050-111-0019' : 'm1@x.example', name: 'רותי',
  role: 'admin', txt: 'שדה מחיר בפריט ' + (i + 1), mrSt: st, typ: st === 'fix' ? 'bug' : 'feat', st: ['done', 'rej'].includes(st) ? 'closed' : 'open', t: now - (i + 1) * 3600e3, upd: now, more: [], ni: 0 }))
  .concat([{ id: 'q1234567890ab', k: 'q', biz: BIZ, bizName: 'עסק בדיקה', ch: 'mail', to: 'e@x.example', name: 'דנה', role: 'worker', txt: 'איך מוסיפים ספק?', more: [], ni: 0, st: 'open', t: now, upd: now }]);
const detail = (st, i) => ({ id: rid(CH[i]), st, typ: st === 'fix' ? 'bug' : 'feat', v: 5, name: 'רותי', subj: 'בקשה ' + st, ch: 'mail', brief: 'מנהל רוצה שדה מחיר בפריט', docTxt: ['wait', 'build', 'fix', 'done'].includes(st) ? DOC : '',
  own: ['spec', 'conf', 'wait', 'build', 'done'].includes(st) ? { kind: 'price', text: 'אפשרי, 300 ₪' } : null, sent: st === 'build' ? 'window' : 'sent', stopWhy: st === 'stop' ? 'idle' : '', prev: st === 'stop' ? 'spec' : '',
  ph: ['wait', 'build', 'spec', 'conf'].includes(st) ? 'spec' : 'clar', note: '', rdy: null, t: now, upd: now, open: [], resend: st === 'build', whyHe: st === 'stop' ? 'אין מענה מהמנהל 7 ימים' : '' });
// הכפתורים הצפויים לכל סטטוס (data-a)
const WANT = {
  own: ['saqMrBack', 'saqMrRej', 'saqMrStop', 'saqMrTyp', 'saqMrConv'],
  wait: ['saqMrCopy', 'saqMrAppr', 'saqMrBack', 'saqMrRej', 'saqMrStop', 'saqMrTyp', 'saqMrConv'],
  build: ['saqMrCopy', 'saqMrReady', 'saqMrBack', 'saqMrRej', 'saqMrStop', 'saqMrResend', 'saqMrConv'],
  fix: ['saqMrCopy', 'saqMrReady', 'saqMrBack', 'saqMrRej', 'saqMrStop', 'saqMrTyp', 'saqMrConv'],
  stop: ['saqMrResume', 'saqMrRej', 'saqMrQuiet', 'saqMrConv'],
  clar: ['saqMrRej', 'saqMrStop', 'saqMrTyp', 'saqMrConv'], spec: ['saqMrRej', 'saqMrStop', 'saqMrTyp', 'saqMrConv'], conf: ['saqMrRej', 'saqMrStop', 'saqMrTyp', 'saqMrConv'],
  done: ['saqMrCopy', 'saqMrConv'], rej: ['saqMrConv'],
};

async function open(browser, www, S) {
  const who = 'sa1';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: S.sa === false || S.worker ? {} : { [who]: 1 }, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: S.worker ? {} : { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const bodies = [], errs = [];
  const st = { ok: true, consented: true, setupDone: true, name: 'רותי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, mirrorAt: null, cfTh: null, pct: 10, saving: '', types: { mq: 'שאלה' }, unseen: 0, nt: { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} } };
  if (!S.old) st.mrq = { on: false, edit: S.ro ? false : true };
  const wc = { ok: true, connected: false, num: '', link: '', stop: { on: false, auto: false, why: '', at: 0, by: '' }, ack: { on: false, text: '' }, open: { on: false, text: '' }, ackH: { f: '08:00', t: '18:00' }, hour: 30, myNum: '', myReq: '', tpls: [], appr: [] };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
  await page.addInitScript(() => { window.__clip = null; try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__clip = t; return Promise.resolve(); } } }); } catch (e) { /* */ } });
  const bad = (route, reason, message) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'FAILED_PRECONDITION', message: message || 'x', details: { reason } } }) });
  // appreq: בקשת מנהל (src:'mgr', ms:'own') + בקשה ישנה
  const S_ = (v) => ({ stringValue: v }), I_ = (v) => ({ integerValue: String(v) });
  const AR = [['ar1mgr000001', { uid: S_('m1'), by: S_('מנהל'), txt: S_('בקשה ממנהל'), t: I_(now), st: S_('new'), np: I_(0), src: S_('mgr'), ms: S_('own'), ttl: S_('בקשה ממנהל') }],
    ['ar2old000002', { uid: S_('e1'), by: S_('דנה'), txt: S_('לתקן את הכפתור'), t: I_(now - 1e6), st: S_('new'), np: I_(0) }]];
  await ctx.route(/:8080\/.*:runQuery/, async (route) => {
    let c = ''; try { c = JSON.parse(route.request().postData()).structuredQuery.from[0].collectionId; } catch (e) { /* */ }
    if (c !== 'appreq') return route.fallback();
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(AR.map(([id, f]) => ({ document: { name: `projects/demo-largpeami/databases/(default)/documents/b/${BIZ}/appreq/${id}`, fields: f, createTime: '2026-11-03T09:00:00Z', updateTime: '2026-11-03T09:00:00Z' }, readTime: '2026-11-03T09:00:00Z' }))) });
  });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop();
    let body = {}; try { body = JSON.parse(route.request().postData() || '{}').data || {}; } catch (e) { /* */ }
    bodies.push([n, body]);
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok(st);
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [] });
    if (n === 'secNotes') return ok(body.op === 'list' ? { ok: true, notes: [], unseen: 0, types: st.types } : { ok: true });
    if (n === 'secWaCfg') return ok(wc);
    if (n === 'secLearn') return ok({ ok: true, open: [], did: [], hold: [], items: [], rules: [] });
    if (n === 'secPrefs') { if (S.old) return bad(route, 'bad-op', 'פעולה לא מוכרת'); return ok({ ok: true, mrq: body.on }); }
    if (n === 'secAppQ') {
      if (body.op === 'list') return ok({ ok: true, L: S.old || body.mr !== true ? items().filter((x) => x.k !== 'mr') : items() });
      if (body.op === 'mr') {
        if (S.old) return bad(route, 'bad-op', 'פעולה לא מוכרת');
        const i = CH.indexOf(String(body.id || '').slice(1, 2)), stt = ST[i];
        if (body.act === 'get') return ok({ ok: true, mr: detail(stt, i) });
        if (body.act === 'conv') return ok({ ok: true, L: [{ r: 'm', t: now - 9e5, text: 'אפשר שדה מחיר?', sent: '', sus: false, rel: true }, { r: 'g', t: now - 8e5, text: 'באיזה מסך?', sent: 'sent', sus: false, rel: true }] });
        if (body.act === 'preview') return ok({ ok: true, text: 'היי, כאן גיטי, המזכירה של נתי\n\nקיבלתי תשובה ממפתח האפליקציה:\n«' + body.text + '»' });
        return ok({ ok: true, st: stt, v: 6, sent: 'sent', text: '' });
      }
      return ok({ ok: true });
    }
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : {});
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 500);
  return { ctx, page, bodies, errs };
}
const calls = (bodies, f) => bodies.filter((b) => b[0] === 'secAppQ' && f(b[1])).map((b) => b[1]);
const card = (page, id) => `#main .card:has([data-id="${id}"])`;
const acts = (page, id) => page.evaluate((s) => { const c = document.querySelector(s); return c ? [...c.querySelectorAll('[data-a^=saqMr]')].map((b) => b.dataset.a).filter((a) => a !== 'saqMrOpen' && a !== 'saqMrSend') : null; }, card(page, id));

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  // ---- מסך התור (שרת חדש) ----
  {
    const { ctx, page, bodies, errs } = await open(browser, www, {});
    await page.evaluate(() => go('saq')); await H.settle(page, 900);
    check('list נשלח עם mr:true', !!calls(bodies, (b) => b.op === 'list' && b.mr === true).length);
    const order = await page.evaluate(() => [...document.querySelectorAll('#main .card')].map((c) => (c.querySelector('[data-a=saqMrOpen]') || {}).dataset ? c.querySelector('[data-a=saqMrOpen]').dataset.id : 'q'));
    const me = order.slice(0, 5).map((id) => ST[CH.indexOf(id.slice(-32, -31))]);
    check('"ממתין לך" למעלה (own/wait/build/fix/stop), אחריהם השאר; done/rej לא בסינון "פתוחות"', me.every((s) => ['own', 'wait', 'build', 'fix', 'stop'].includes(s)) && order.length === 9, order);
    check('בקשה מושהית (stop) מופיעה במסנן "פתוחות"', !!(await page.$(`[data-a=saqMrOpen][data-id="${items()[4].id}"]`)));
    check('שום פרט לא נטען לפני "פתח"', !calls(bodies, (b) => b.op === 'mr').length);
    check('תגית "תקלה ממנהל" לתקלה ו"ממתין לתשובה שלך" ל-own', /תקלה ממנהל/.test(await page.innerText(card(page, items()[3].id))) && /ממתין לתשובתך/.test(await page.innerText(card(page, items()[0].id))));
    // תווית בעברית לכל סטטוס, בלי קוד גולמי (29.11.2026)
    const LBL = { clar: 'בבירור', own: 'ממתין לתשובתך', spec: 'באפיון', conf: 'מוודאת עם המנהל', wait: 'ממתין לאישורך', build: 'בבנייה', done: 'הושלם', rej: 'נדחה', stop: 'הופסק', fix: 'תקלה: לטיפול מיידי' };
    await page.click('[data-a=saqF][data-v=all]'); await H.settle(page, 300);
    for (const [i, s] of ST.entries()) { const tx = await page.innerText(card(page, items()[i].id)); check('תווית בעברית לסטטוס ' + s, tx.includes(LBL[s]) && !new RegExp('(^|[^a-z])' + s + '([^a-z]|$)').test(tx), tx.slice(0, 80)); }
    // פתיחת כל הכרטיסים: הכפתורים הנכונים לכל סטטוס
    for (const [i, s] of ST.entries()) {
      const id = items()[i].id;
      await page.click(`[data-a=saqMrOpen][data-id="${id}"]`); await H.settle(page, 350);
      const a = await acts(page, id);
      check('סטטוס ' + s + ': הכפתורים הנכונים בלבד', JSON.stringify(a) === JSON.stringify(WANT[s]), a);
    }
    check('get נשלח לכל כרטיס עם biz ו-id של sec_mrq', calls(bodies, (b) => b.op === 'mr' && b.act === 'get').length === ST.length && calls(bodies, (b) => b.op === 'mr' && b.act === 'get' && b.biz === BIZ && /^m[0-9a-f]{32}$/.test(b.id)).length === ST.length);
    check('ההיסטוריה לא נטענה בלי לחיצה', !calls(bodies, (b) => b.act === 'conv').length);
    check('build: מצב ההודעה "לא נשלח – 24 שעות" ו"שלח שוב"', /עברו 24 שעות/.test(await page.innerText(card(page, items()[2].id))));
    check('stop: הסיבה מוצגת', /אין מענה מהמנהל 7 ימים/.test(await page.innerText(card(page, items()[4].id))));
    check('wait: המסמך מוצג', /# בקשת שינוי: שדה מחיר לפריט/.test(await page.innerText(card(page, items()[1].id))));
    check('360px: בלי גלילה לרוחב', await noHs(page));
    check('360px: מטרות לחיצה 44px', (await small(page, '#main button, #main .chip')).length === 0, await small(page, '#main button, #main .chip'));
    // own: תצוגה מקדימה → שליחה
    const o = items()[0];
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.fill(`${card(page, o.id)} textarea[name=text]`, 'אפשרי, 300 ₪');
    await page.click(`${card(page, o.id)} input[name=kind][value=price]`);
    if (shots) await page.locator(card(page, o.id)).screenshot({ path: path.join(shots, 'saq-mr-own-360.png') });
    await page.click(`${card(page, o.id)} form button:not([type=button])`); await H.settle(page, 400);
    const pv = calls(bodies, (b) => b.act === 'preview')[0];
    check('תצוגה מקדימה: preview עם הטקסט, הסוג והגרסה', !!pv && pv.text === 'אפשרי, 300 ₪' && pv.kind === 'price' && pv.v === 5, pv);
    check('הנוסח שיישלח מוצג + כפתור "שלח למנהל"', /«אפשרי, 300 ₪»/.test(await page.innerText(card(page, o.id))) && !!(await page.$(`${card(page, o.id)} [data-a=saqMrSend]`)));
    check('אין ownReply לפני "שלח"', !calls(bodies, (b) => b.act === 'ownReply').length);
    await page.fill(`${card(page, o.id)} textarea[name=text]`, 'אפשרי, 350 ₪');
    check('שינוי הטקסט אחרי התצוגה – התצוגה והכפתור נמחקים', !(await page.$(`${card(page, o.id)} [data-a=saqMrSend]`)));
    await page.click(`${card(page, o.id)} form button:not([type=button])`); await H.settle(page, 400);
    await page.click(`${card(page, o.id)} [data-a=saqMrSend]`); await H.settle(page, 300);
    check('אישור לפני שליחה', /לשלוח את התשובה למנהל/.test(await page.innerText('#dlg')));
    await page.click('#dlg [data-a=yes]'); await H.settle(page, 600);
    const or = calls(bodies, (b) => b.act === 'ownReply')[0];
    check('ownReply עם הטקסט והסוג שבתצוגה המקדימה', !!or && or.text === 'אפשרי, 350 ₪' && or.kind === 'price' && or.v === 5, or);
    // wait: העתקה ל-Claude ואישור לבנייה
    const w = items()[1];
    await page.click(`${card(page, w.id)} [data-a=saqMrCopy]`); await H.settle(page, 300);
    check('"העתק ל-Claude" מעתיק את docTxt', (await page.evaluate(() => window.__clip)) === DOC);
    await page.click(`${card(page, w.id)} [data-a=saqMrAppr]`); await H.settle(page, 300);
    check('אשר לבנייה: חלון אישור, עוד בלי קריאה', /לאשר לבנייה/.test(await page.innerText('#dlg')) && !calls(bodies, (b) => b.act === 'approve').length);
    await page.click('#dlg [data-a=yes]'); await H.settle(page, 500);
    check('approve עם הגרסה', calls(bodies, (b) => b.act === 'approve' && b.v === 5 && b.id === w.mr).length === 1);
    // back: בלי הערה לא נשלח; עם הערה – back
    await page.click(`${card(page, items()[2].id)} [data-a=saqMrBack]`); await H.settle(page, 300);
    await page.click('#dlg form button:not([type=button])'); await H.settle(page, 300);
    check('back בלי הערה – לא נשלח', !calls(bodies, (b) => b.act === 'back').length);
    await page.fill('#dlg textarea[name=note]', 'גם במסך ההזמנות?'); await page.click('#dlg form button:not([type=button])'); await H.settle(page, 500);
    check('back עם ההערה', calls(bodies, (b) => b.act === 'back' && b.note === 'גם במסך ההזמנות?').length === 1);
    // rej עם tell; היסטוריה בלחיצה
    await page.click(`${card(page, items()[5].id)} [data-a=saqMrRej]`); await H.settle(page, 300);
    await page.fill('#dlg textarea[name=note]', 'לא כרגע'); await page.click('#dlg input[name=tell]'); await page.click('#dlg form button:not([type=button])'); await H.settle(page, 500);
    check('rej עם הערה ו-tell', calls(bodies, (b) => b.act === 'rej' && b.note === 'לא כרגע' && b.tell === true).length === 1);
    await page.click(`${card(page, items()[5].id)} [data-a=saqMrConv]`); await H.settle(page, 400);
    check('היסטוריית השיחה נטענת בלחיצה ומוצגת', calls(bodies, (b) => b.act === 'conv').length === 1 && /באיזה מסך\?/.test(await page.innerText('#dlg')));
    await page.evaluate(() => closeDlg());
    check('בלי שגיאות JS (תור)', errs.length === 0, errs);
    // ---- "בקשות לעדכון האפליקציה" ----
    // מאז שלב 1 (8730f509) המסך הזה קיים רק בלארג' פעמי: בעסק אחר – הודעה בלבד; בהמשך בודקים אותו כשהעסק הוא לארג' פעמי
    await page.evaluate(() => go('ar')); await H.settle(page, 600);
    check('בעסק שאינו לארג\' פעמי: "בקשות לעדכון" לא זמין', !(await page.$('#arList')) && /לא זמין בעסק הזה/.test(await page.innerText('body')));
    await page.evaluate(() => { window.__bz = SY.bizId; SY.bizId = BZ0; rerender(); }); await H.settle(page, 1200);
    const arT = await page.innerText('#arList');
    check('בקשת מנהל: תגית "ממתין לתשובת בעל העסק" ו"בקשת מנהל – גיטי מבררת"', /ממתין לתשובת בעל העסק/.test(arT) && /בקשת מנהל – גיטי מבררת/.test(arT), arT.slice(0, 300));
    check('בקשת מנהל: בלי "שלח למפתח האפליקציה"; בקשה ישנה – עם הכפתור', !(await page.$('[data-a=arFwd][data-id=ar1mgr000001]')) && !!(await page.$('[data-a=arFwd][data-id=ar2old000002]')));
    await page.click('[data-a=arF][data-v=mgr]'); await H.settle(page, 300);
    check('מסנן "בקשות מנהלים" מציג רק את בקשת המנהל', (await page.$$('#arList .card')).length === 1 && /בקשה ממנהל/.test(await page.innerText('#arList')));
    check('ar: בלי גלילה לרוחב', await noHs(page));
    check('בלי שגיאות JS (בקשות)', errs.length === 0, errs);
    await page.evaluate(() => { SY.bizId = window.__bz; });
    // ---- הגדרות המזכירה: המתג ----
    await page.evaluate(() => go('sec')); await H.settle(page, 900);
    await page.click('[data-a=secSet]'); await H.settle(page, 700);
    check('הגדרות: כרטיס "בקשות מנהלים לעדכון האפליקציה" עם מתג כבוי', !!(await page.$('#secMrqSet input[data-c=mrqOn]:not(:checked)')));
    await page.click('#secMrqSet input[data-c=mrqOn]'); await H.settle(page, 500);
    check('הדלקה: secPrefs op:mrqOn on:true', bodies.some((b) => b[0] === 'secPrefs' && b[1].op === 'mrqOn' && b[1].on === true));
    check('בלי שגיאות JS (הגדרות)', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- סבב 4: מנהל עסק רגיל (לא מנהל-על, edit:false) – המתג לקריאה בלבד ----
  {
    const { ctx, page, errs } = await open(browser, www, { ro: true });
    await page.evaluate(() => go('sec')); await H.settle(page, 900);
    await page.click('[data-a=secSet]'); await H.settle(page, 700);
    check('מנהל רגיל: המתג מושבת וההסבר "רק מנהל-על"', !!(await page.$('#secMrqSet input[data-c=mrqOn][disabled]')) && /רק מנהל-על/.test(await page.innerText('#secMrqSet')));
    check('מנהל רגיל: בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- עובד (לא מנהל): בקשות מנהלים לא מוצגות במסך הבקשות (ש8) ----
  {
    const { ctx, page, errs } = await open(browser, www, { worker: true });
    await page.evaluate(() => { SY.bizId = BZ0; go('ar'); }); await H.settle(page, 1200);
    const t = await page.innerText('#arList').catch(() => '');
    check('עובד: בלי בקשת המנהל, בלי מסנן "בקשות מנהלים"; הבקשה הרגילה מוצגת', !/בקשה ממנהל/.test(t) && !/בקשות מנהלים/.test(t) && /לתקן את הכפתור/.test(t) && !(await page.$('[data-a=arF][data-v=mgr]')), t.slice(0, 200));
    check('עובד: המונה "הכול" סופר רק את מה שמוצג', /הכול \(1\)/.test(t), t.slice(0, 60));
    check('עובד: בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- שרת ישן: בלי פריטי mr, בלי כרטיס המתג ----
  {
    const { ctx, page, bodies, errs } = await open(browser, www, { old: true });
    await page.evaluate(() => go('saq')); await H.settle(page, 900);
    check('שרת ישן: התור מציג את השאלה הרגילה, בלי כרטיסי mr', !(await page.$('[data-a=saqMrOpen]')) && /איך מוסיפים ספק/.test(await page.innerText('#main')));
    await page.evaluate(() => go('sec')); await H.settle(page, 900);
    await page.click('[data-a=secSet]'); await H.settle(page, 700);
    check('שרת ישן: בלי כרטיס המתג', !(await page.$('#secMrqSet')));
    check('שרת ישן: בלי שגיאות JS', errs.length === 0, errs);
    void bodies;
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})();
