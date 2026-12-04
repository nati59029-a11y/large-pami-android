// גיטי כסוכנת כללית – שלב 8 חלק א' (גיטי לעובדים, 3.12.2026): מסכי עובד ומנהל. רשת מדומה (בלי שרת), ברוחב 360px.
//  - עובד, השרת מחזיר staff:true: כפתור צף "גיטי" → מסך הסכמה (נוסח מהשרת) → secConsent → צ'אט; שליחה → secChat עם text בלבד (בלי נתוני כספים מהמכשיר).
//  - עובד, "גיטי לעובדים" כבויה (not-manager): אין כפתור ואין מסך; secState נקרא פעם אחת בלבד (ואז נשמר "כבוי" במכשיר ל-12 שעות).
//  - מנהל עם stf: מתג "גיטי לעובדים" בהגדרות → stfOn; ניצול → stfUse, טבלה בלי תוכן. מנהל בלי stf – אין כרטיס.
//  - בדיקת עשן (לקח 3.11): בלי שגיאות JS ויש תוכן, אצל עובד ואצל מנהל; RTL ובלי גלילה לרוחב. צילום אחד לכל מסך (רק אם ניתנה תיקייה).
// חלק ב': כרטיס פעולה (k:'act') בצ'אט של עובד – כרטיס רגיל, "פתח את המסך" → actDone על ההודעה שלו; העובד לא קורא ל-actQ / actClaim. רוחב: ארגומנט שלישי (ברירת מחדל 360).
// שימוש: node sec-agent-staff-ui.js <www-dir> [shots-dir] [width]
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-stf';
const FEAT = { scan: true, tasks: true, secretary: true };
const NT = { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} };
const CONSENT = { ver: 'sec-staff-2026-12-v1', title: 'לפני שמתחילים לעבוד עם גיטי', items: ['פריט א', 'מנהל העסק לא רואה את תוכן השיחות שלך'], ok: 'קראתי ואני מסכים/ה' };
const errBody = (status, message, reason) => JSON.stringify({ error: { status, message, details: { reason } } });

let W = 360;
async function base(browser, www, who, isMgr, route, feat) {
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: feat || FEAT, name: 'עסק בדיקה' } },
    admins: isMgr ? { [`b/${BIZ}/|${who}`]: 1 } : {}, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: W, height: 740 } } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  await ctx.route(/:5001\/.*/, async (r) => {
    const n = new URL(r.request().url()).pathname.split('/').pop();
    const data = (JSON.parse(r.request().postData() || '{}') || {}).data || {};
    const ok = (x) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: x }) });
    const v = route(n, data, ok, r);
    if (v !== undefined) return v; // הבטחה של fulfill – כבר טופל
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : n === 'cxBotTok' ? { dev: null, runs: [] } : {});
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 800);
  return { ctx, page };
}
const noHScroll = (page) => page.evaluate(() => (document.documentElement.dir === 'rtl' || getComputedStyle(document.body).direction === 'rtl') && document.documentElement.scrollWidth - window.innerWidth <= 1);
const hasContent = (page) => page.evaluate(() => { const m = document.getElementById('main') || document.body; return m.innerText.trim().length > 20; });

async function staffOn(browser, www, shots) {
  const calls = [];
  let consented = false;
  const { ctx, page } = await base(browser, www, 'w', false, (n, data, ok) => {
    calls.push(Object.assign({ n }, data));
    if (n === 'secState') return ok(Object.assign({ ok: true, staff: true, bizId: BIZ, consented, consentVer: CONSENT.ver, name: 'גיטי', rate: 30 }, consented ? {} : { consent: CONSENT }));
    if (n === 'secConsent') { consented = true; return ok({ ok: true, ver: data.ver }); }
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [], more: false });
    if (n === 'secChat') return ok({ ok: true, id: 'a1', reply: 'שלום! **ידע כללי, לא מהנתונים שלך**: ירושלים היא בירת ישראל.', mode: 'ok', src: [], cards: [], files: [], pct: 0, saving: false });
    if (n === 'secPrefs' && data.op === 'jobList') return ok({ ok: true, on: true, items: [], active: 0, max: 2 });
    return undefined;
  });
  await page.evaluate(() => { if (typeof rerender === 'function') rerender(); }); await H.settle(page, 800);
  check('[עובד, דלוק] בדיקת עשן: יש תוכן בבית', await hasContent(page));
  const fab = await page.evaluate(() => { const b = document.getElementById('secfabw'); return b ? b.innerText : null; });
  check('[עובד, דלוק] כפתור צף "גיטי"', fab === 'גיטי', fab);
  check('[עובד, דלוק] אין כפתור המזכירה של מנהל', await page.evaluate(() => !document.getElementById('secfab')));
  await page.click('#secfabw'); await H.settle(page, 800);
  const ct = await page.evaluate(() => { const f = document.querySelector('[data-f="gstfConsF"]'); return f ? f.innerText : ''; });
  check('[עובד] מסך הסכמה עם הנוסח מהשרת', /לפני שמתחילים לעבוד עם גיטי/.test(ct) && /לא רואה את תוכן השיחות/.test(ct), ct.slice(0, 120));
  if (shots) await page.screenshot({ path: path.join(shots, 'sec-staff-consent-' + W + '.png') });
  await page.check('[data-f="gstfConsF"] input[name=ok]'); await page.click('[data-f="gstfConsF"] button'); await H.settle(page, 1200);
  const cs = calls.find((c) => c.n === 'secConsent');
  check('[עובד] secConsent עם הנוסח של עובדים', cs && cs.ver === CONSENT.ver && cs.ok === true, cs);
  check('[עובד] אחרי הסכמה – צ\'אט', await page.evaluate(() => !!document.querySelector('#gstfForm textarea') && !document.querySelector('#secTabs') && !document.getElementById('secBar')));
  await page.fill('#gstfForm textarea', 'מה בירת ישראל?'); await page.click('#gstfForm button'); await H.settle(page, 1200);
  const sc = calls.find((c) => c.n === 'secChat');
  check('[עובד] secChat עם text בלבד (בלי fin, בלי deep)', sc && sc.text === 'מה בירת ישראל?' && sc.fin === undefined && sc.deep === undefined, sc);
  const msgs = await page.evaluate(() => [...document.querySelectorAll('#secChat .secmsg')].map((x) => x.className + ':' + x.innerText));
  check('[עובד] השאלה והתשובה מוצגות', msgs.length === 2 && /u:מה בירת/.test(msgs[0]) && /a:.*ירושלים/.test(msgs[1]), msgs);
  check('[עובד] בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  check('[עובד] RTL ובלי גלילה לרוחב', await noHScroll(page));
  if (shots) await page.screenshot({ path: path.join(shots, 'sec-staff-chat-' + W + '.png') });
  await ctx.close();
}

async function staffOff(browser, www, shots) {
  const calls = [];
  const { ctx, page } = await base(browser, www, 'w2', false, (n, data, ok, r) => {
    calls.push(n);
    if (n === 'secState') return r.fulfill({ status: 403, contentType: 'application/json', body: errBody('PERMISSION_DENIED', 'המזכירה זמינה למנהלי העסק בלבד', 'not-manager') });
    return undefined;
  });
  for (let i = 0; i < 3; i++) { await page.evaluate(() => { if (typeof rerender === 'function') rerender(); }); await H.settle(page, 400); }
  check('[עובד, כבוי] בדיקת עשן: יש תוכן', await hasContent(page));
  check('[עובד, כבוי] אין כפתור גיטי', await page.evaluate(() => !document.getElementById('secfabw') && !document.getElementById('secfab')));
  check('[עובד, כבוי] secState נקרא פעם אחת בלבד (ואז "כבוי" נשמר במכשיר)', calls.filter((n) => n === 'secState').length === 1, calls.filter((n) => /^sec/.test(n)));
  check('[עובד, כבוי] אין קריאה אחרת לגיטי', !calls.some((n) => ['secChat', 'secChatLoad', 'secConsent', 'secPrefs'].includes(n)));
  check('[עובד, כבוי] בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  if (shots) await page.screenshot({ path: path.join(shots, 'sec-staff-off-' + W + '.png') });
  await ctx.close();
}

async function manager(browser, www, shots, withStf) {
  const calls = [];
  const st = { ok: true, consented: true, setupDone: true, name: 'גיטי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, mirrorAt: null, cfTh: null, pct: 10, saving: '', nt: NT, types: {}, unseen: 0,
    media: { aud: 0, img: false, vid: 0 }, grp: { on: false, n: 0, edit: false }, idn: { nm: 'גיטי', of: 'נתי', def: true, max: 20, edit: true }, cmt: { on: false, edit: true }, mrq: { on: false, edit: false }, perm: { types: [] }, stop: false, learn: true, brLimited: false };
  if (withStf) st.stf = { on: false, edit: true };
  let on = false;
  const { ctx, page } = await base(browser, www, 'm', true, (n, data, ok) => {
    if (n === 'secPrefs') calls.push(data);
    if (n === 'secState') return ok(st);
    if (n === 'secGoogle') return ok({ ok: true, configured: true, max: 3, boxes: [], cal: { connected: false } });
    if (n === 'secWaCfg') return ok({ ok: true, connected: false });
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [], more: false });
    if (n === 'secLearn') return ok({ ok: true, since: H.T0 - 864e5, now: H.T0, today: '2026-12-02', open: [], openN: 0, did: [], didN: 0, hold: [], holdOn: false, routes: {}, items: [], rules: [] });
    if (n === 'secPrefs' && data.op === 'stfOn') { on = data.on; return ok({ ok: true, stf: on }); }
    if (n === 'secPrefs' && data.op === 'stfUse') return ok({ ok: true, month: '2026-11', items: [{ name: 'רחל', n: 12, usd: 2.5, pct: 25 }, { name: 'דוד', n: 3, usd: 0.01, pct: 0.1 }] });
    if (n === 'secPrefs') return ok({ ok: true, on: false });
    return undefined;
  });
  const L = withStf ? '[מנהל, דלוק] ' : '[מנהל, בלי גיטי החדשה] ';
  await page.evaluate(() => go('sec')); await H.settle(page, 800);
  check(L + 'בדיקת עשן: יש תוכן', await hasContent(page));
  check(L + 'אין כפתור עובד', await page.evaluate(() => !document.getElementById('secfabw')));
  await page.evaluate(() => { window.__sec.set = 1; rerender(); }); await H.settle(page, 1000);
  const has = await page.evaluate(() => !!document.getElementById('gstfSet'));
  check(L + 'כרטיס "גיטי לעובדים" בהגדרות ' + (withStf ? 'מוצג' : 'לא מוצג'), has === withStf);
  if (withStf) {
    const t0 = await page.evaluate(() => document.getElementById('gstfSet').innerText);
    check(L + 'כבוי כברירת מחדל', /גיטי לעובדים – כבוי/.test(t0) && !(await page.evaluate(() => document.querySelector('#gstfSet input[data-c="gstfTg"]').checked)), t0.slice(0, 200));
    await page.click('#gstfSet input[data-c="gstfTg"]'); await H.settle(page, 800);
    check(L + 'הדלקה → stfOn on:true', calls.some((c) => c.op === 'stfOn' && c.on === true) && /גיטי לעובדים – פעיל/.test(await page.evaluate(() => document.getElementById('gstfSet').innerText)));
    await page.click('#gstfSet [data-a="gstfUse"]'); await H.settle(page, 800);
    const rows = await page.evaluate(() => [...document.querySelectorAll('#gstfSet .secli')].map((x) => x.innerText.replace(/\s+/g, ' ')));
    check(L + 'ניצול: שם, הודעות ועלות לכל עובד', rows.length === 2 && /רחל/.test(rows[0]) && /12/.test(rows[0]) && /\$2\.50/.test(rows[0]), rows);
    check(L + 'stfUse נשלח בלי פרמטרים נוספים', calls.some((c) => c.op === 'stfUse' && Object.keys(c).length === 1));
    if (shots) { await page.evaluate(() => document.getElementById('gstfSet').scrollIntoView({ block: 'start' })); await H.settle(page, 200); await page.screenshot({ path: path.join(shots, 'sec-staff-mgr-set-' + W + '.png') }); }
    check(L + 'RTL ובלי גלילה לרוחב', await noHScroll(page));
  }
  check(L + 'בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
}

async function staffAct(browser, www, shots) {
  const calls = [];
  const CID = 'ac0123456789abcdef';
  const { ctx, page } = await base(browser, www, 'w', false, (n, data, ok) => {
    calls.push(Object.assign({ n }, data));
    if (n === 'secState') return ok({ ok: true, staff: true, bizId: BIZ, consented: true, consentVer: CONSENT.ver, name: 'גיטי', rate: 30 });
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [], more: false });
    if (n === 'secChat') return ok({ ok: true, id: 'a1', reply: 'הכנתי כרטיס.', mode: 'ok', src: [], cards: [{ k: 'act', id: CID, a: 'open', f: { scr: 'ocList' } }], files: [], pct: 0, saving: false });
    if (n === 'secPrefs' && data.op === 'actDone') return ok({ ok: true, id: CID, st: 'ok', auto: false });
    if (n === 'secPrefs' && data.op === 'jobList') return ok({ ok: true, on: true, items: [], active: 0, max: 2 });
    return undefined;
  }, Object.assign({}, FEAT, { orders: true }));
  const L = '[עובד, כרטיס פעולה] ';
  await page.evaluate(() => { if (typeof rerender === 'function') rerender(); }); await H.settle(page, 800);
  await page.click('#secfabw'); await H.settle(page, 800);
  await page.fill('#gstfForm textarea', 'תפתחי לי את רשימת הלקוחות'); await page.click('#gstfForm button'); await H.settle(page, 1200);
  const card = await page.evaluate((id) => { const c = document.querySelector('#secChat [data-card="' + id + '"]'); return c ? { t: c.innerText, b: [...c.querySelectorAll('button')].map((x) => x.innerText + (x.disabled ? '(disabled)' : '')) } : null; }, CID);
  check(L + 'כרטיס רגיל מוצג בצ\'אט', !!card && /פתיחת מסך/.test(card.t) && /לקוחות/.test(card.t) && !/נרשם לבד/.test(card.t), card);
  check(L + 'כפתורים "פתח את המסך" ו"בטל"', !!card && card.b.includes('פתח את המסך') && card.b.includes('בטל'), card && card.b);
  check(L + 'RTL ובלי גלילה לרוחב', await noHScroll(page));
  if (shots) await page.screenshot({ path: path.join(shots, 'sec-staff-act-' + W + '.png') });
  await page.click('#secChat [data-card="' + CID + '"] [data-a="secActGo"]'); await H.settle(page, 1500);
  const d = calls.find((c) => c.n === 'secPrefs' && c.op === 'actDone');
  check(L + 'actDone נשלח על ההודעה והכרטיס שלו', !!d && d.mid === 'a1' && d.id === CID, d);
  check(L + 'אין קריאה לתור (actQ / actClaim / actAuto)', !calls.some((c) => c.n === 'secPrefs' && ['actQ', 'actClaim', 'actAuto', 'actFin', 'actMan'].includes(c.op)), calls.filter((c) => c.n === 'secPrefs').map((c) => c.op));
  check(L + 'בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
}

// שלב 8ב: כרטיס "רישום הוצאה" לעובד → טופס ההוצאה של העובד (V.wk, הכנסה ידנית) ממולא; בלי צילום – לא נשלח ולא "בוצע";
// עם צילום ו"שלח" – נכנס לתור השליחה שלו (wkSubmit) ורק אז actDone עם מזהה הטופס; אין קריאה לתור של גיטי. כרטיס "רישום הכנסה" (עם סגירת קופה) → מסך סגירת הקופה.
async function staffExp(browser, www, shots) {
  const calls = [];
  const CID = 'ac00112233445566ee', CID2 = 'ac00112233445566ff';
  let cards = [{ k: 'act', id: CID, a: 'exp', f: { amt: 5000, sup: 'ספק החלב', inv: 'A123', date: '2026-12-01', desc: 'חלב' } }];
  const { ctx, page } = await base(browser, www, 'w', false, (n, data, ok) => {
    calls.push(Object.assign({ n }, data));
    if (n === 'secState') return ok({ ok: true, staff: true, bizId: BIZ, consented: true, consentVer: CONSENT.ver, name: 'גיטי', rate: 30 });
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [], more: false });
    if (n === 'secChat') return ok({ ok: true, id: cards[0].id === CID ? 'a1' : 'a2', reply: 'הכנתי כרטיס.', mode: 'ok', src: [], cards, files: [], pct: 0, saving: false });
    if (n === 'secPrefs' && data.op === 'actDone') return ok({ ok: true, id: data.id, st: 'ok', auto: false });
    if (n === 'secPrefs' && data.op === 'jobList') return ok({ ok: true, on: true, items: [], active: 0, max: 2 });
    return undefined;
  }, Object.assign({}, FEAT, { orders: true, cashClose: true }));
  const L = '[עובד, כרטיס הוצאה] ';
  await page.evaluate(() => { localStorage.setItem(CK, JSON.stringify(Object.assign(cfgLocal(), { cats: [{ id: 'c1', name: 'חומרי גלם', beh: 'sup', subs: [{ id: 's1', name: 'ספק החלב' }] }] }))); if (typeof rerender === 'function') rerender(); });
  await H.settle(page, 800);
  await page.click('#secfabw'); await H.settle(page, 800);
  await page.fill('#gstfForm textarea', 'תרשמי הוצאה 50 לספק החלב'); await page.click('#gstfForm button'); await H.settle(page, 1200);
  const card = await page.evaluate((id) => { const c = document.querySelector('#secChat [data-card="' + id + '"]'); return c ? { t: c.innerText, b: [...c.querySelectorAll('button')].map((x) => x.innerText) } : null; }, CID);
  check(L + 'כרטיס: טופס ההוצאה של העובד, צילום, נשלח למנהל; בלי "לבד"', !!card && /צילום/.test(card.t) && /למנהל/.test(card.t) && !/נרשם לבד/.test(card.t) && card.b.includes('פתח את טופס ההוצאה') && card.b.includes('בטל'), card);
  if (shots) await page.screenshot({ path: path.join(shots, 'sec-staff-exp-card-' + W + '.png') });
  // תיקון 8ב סבב 1, ליקוי 1: האפליקציה מצהירה שהיא מכירה את המסלול של העובד – secChat עם ew:1
  const sc = calls.find((c) => c.n === 'secChat');
  check(L + 'secChat של עובד נשלח עם ew:1', !!sc && sc.ew === 1, sc);
  // תיקון 8ב סבב 1, ליקוי 2: הוצאה שהעובד התחיל למלא – אותה שאלה כמו "צלם מחדש"; ביטול – הטיוטה לא נגעה
  await page.evaluate(() => { WK = { cat: '', sub: '', amt: '77', date: '2026-11-30', note: 'טיוטה שלי', pages: [], inv: '', dn: false }; });
  await page.click('#secChat [data-card="' + CID + '"] [data-a="secActGo"]'); await H.settle(page, 600);
  const dq = await page.evaluate(() => { const h = document.querySelector('#dlg h3, .dlg h3, dialog h3'); return h ? h.innerText : (document.body.innerText.match(/יש הוצאה שהתחלת למלא[^\n]*/) || [''])[0]; });
  check(L + 'טיוטה קיימת – שאלה לפני דריסה', /יש הוצאה שהתחלת למלא ועוד לא שלחת/.test(dq), dq);
  await page.click('[data-a="closeDlg"]'); await H.settle(page, 500);
  const dr = await page.evaluate(() => ({ amt: WK.amt, note: WK.note, date: WK.date, id: WK.id, v: cur().v }));
  check(L + 'ביטול – הטיוטה לא נגעה והטופס לא נפתח', dr.amt === '77' && dr.note === 'טיוטה שלי' && dr.date === '2026-11-30' && dr.id === undefined && dr.v !== 'wk', dr);
  check(L + 'ביטול – אין actDone', !calls.some((c) => c.op === 'actDone'));
  await page.click('#secChat [data-card="' + CID + '"] [data-a="secActGo"]'); await H.settle(page, 600);
  await page.click('[data-a="yes"]'); await H.settle(page, 1200);
  const st = await page.evaluate(() => ({ v: cur().v, ws: WS, cat: WK.cat, sub: WK.sub, amt: WK.amt, inv: WK.inv, date: WK.date, note: WK.note, id: WK.id, fa: (document.querySelector('[data-f="wksave"] [name="amt"]') || {}).value, fi: (document.querySelector('[data-f="wksave"] [name="inv"]') || {}).value }));
  check(L + 'נפתח טופס ההוצאה של העובד (הכנסה ידנית) ממולא', st.v === 'wk' && st.ws === 'manual' && st.cat === 'c1' && st.sub === 's1' && st.amt === '50' && st.inv === 'A123' && st.date === '2026-12-01' && st.note === 'חלב' && st.fa === '50' && st.fi === 'A123', st);
  check(L + 'RTL ובלי גלילה לרוחב (טופס)', await noHScroll(page));
  if (shots) await page.screenshot({ path: path.join(shots, 'sec-staff-exp-form-' + W + '.png') });
  check(L + 'לפני שליחה – אין actDone', !calls.some((c) => c.op === 'actDone'));
  await page.click('[data-f="wksave"] button:not([type="button"])'); await H.settle(page, 800);
  check(L + 'בלי צילום – לא נשלח ולא "בוצע" (הטופס נשאר)', await page.evaluate((id) => WK.id === id && WS === 'manual', st.id) && !calls.some((c) => c.op === 'actDone'));
  await page.evaluate(() => { WK.pages = ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==']; rerender(); });
  await H.settle(page, 600);
  await page.click('[data-f="wksave"] button:not([type="button"])'); await H.settle(page, 1500);
  const ob = await page.evaluate((id) => ({ q: obGet().some((z) => z.id === id), ws: WS }), st.id);
  check(L + 'עם צילום – נכנס לתור השליחה של העובד (wkSubmit) וחוזר לבית', ob.q || ob.ws === 'home', ob);
  const d = calls.find((c) => c.n === 'secPrefs' && c.op === 'actDone');
  check(L + 'actDone אחרי שליחה מוצלחת, על ההודעה והכרטיס שלו, עם מזהה הטופס', !!d && d.mid === 'a1' && d.id === CID && d.tid === st.id, d);
  // הכנסה → סגירת קופה
  cards = [{ k: 'act', id: CID2, a: 'inc', f: { amt: 120000, cat: 'מכירות' } }];
  await page.evaluate(() => { WS = 'home'; NAV = [{ v: 'wk' }]; render(0); }); await H.settle(page, 600);
  await page.click('#secfabw'); await H.settle(page, 800);
  await page.fill('#gstfForm textarea', 'תרשמי הכנסה 1200'); await page.click('#gstfForm button'); await H.settle(page, 1200);
  const c2 = await page.evaluate((id) => { const c = document.querySelector('#secChat [data-card="' + id + '"]'); return c ? { t: c.innerText, b: [...c.querySelectorAll('button')].map((x) => x.innerText) } : null; }, CID2);
  check(L + 'כרטיס הכנסה: סגירת הקופה', !!c2 && /סגירת הקופה/.test(c2.t) && c2.b.includes('פתח את סגירת הקופה'), c2);
  await page.click('#secChat [data-card="' + CID2 + '"] [data-a="secActGo"]'); await H.settle(page, 1200);
  check(L + 'נפתח מסך סגירת הקופה', await page.evaluate(() => cur().v === 'zc'));
  check(L + 'אין קריאה לתור (actQ / actClaim / actAuto)', !calls.some((c) => c.n === 'secPrefs' && ['actQ', 'actClaim', 'actAuto', 'actFin', 'actMan'].includes(c.op)), calls.filter((c) => c.n === 'secPrefs').map((c) => c.op));
  check(L + 'בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
}

// תיקון 8ב סבב 1, ליקוי 1: בטלפון של עובד, כשהמסלול שלו (window.__secActW) חסר או זורק – exp / inc / sup / ordS חסומות עם הסבר,
// ובשום מקרה לא נפתח טופס המנהל (finOpen / openAdd) ולא נשלח actDone. פעולה אחרת (פתיחת מסך) – כרגיל
async function staffNoW(browser, www, mode) {
  const calls = [];
  const C = { exp: 'ac00aa0000000000e1', inc: 'ac00aa0000000000e2', sup: 'ac00aa0000000000e3', ordS: 'ac00aa0000000000e4' };
  const cards = [{ k: 'act', id: C.exp, a: 'exp', f: { amt: 5000, sup: 'ספק החלב' } }, { k: 'act', id: C.inc, a: 'inc', f: { amt: 1000, cat: 'מכירות' } }, { k: 'act', id: C.sup, a: 'sup', f: { name: 'ספק' } }, { k: 'act', id: C.ordS, a: 'ordS', f: { sup: 'ספק' } }];
  const { ctx, page } = await base(browser, www, 'w', false, (n, data, ok) => {
    calls.push(Object.assign({ n }, data));
    if (n === 'secState') return ok({ ok: true, staff: true, bizId: BIZ, consented: true, consentVer: CONSENT.ver, name: 'גיטי', rate: 30 });
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [], more: false });
    if (n === 'secChat') return ok({ ok: true, id: 'a1', reply: 'הכנתי כרטיסים.', mode: 'ok', src: [], cards, files: [], pct: 0, saving: false });
    if (n === 'secPrefs' && data.op === 'actDone') return ok({ ok: true, id: data.id, st: 'ok', auto: false });
    if (n === 'secPrefs' && data.op === 'jobList') return ok({ ok: true, on: true, items: [], active: 0, max: 2 });
    return undefined;
  }, Object.assign({}, FEAT, { orders: true, cashClose: true }));
  const L = '[עובד, ' + (mode === 'throw' ? '__secActW זורק' : 'בלי __secActW') + '] ';
  await page.evaluate((m) => { if (m === 'throw') window.__secActW = { of() { throw new Error('x'); } }; else delete window.__secActW; if (typeof rerender === 'function') rerender(); }, mode);
  await H.settle(page, 800);
  await page.click('#secfabw'); await H.settle(page, 800);
  const tx0 = await page.evaluate(() => (S.tx || []).length);
  await page.fill('#gstfForm textarea', 'תרשמי הוצאה'); await page.click('#gstfForm button'); await H.settle(page, 1200);
  for (const a of Object.keys(C)) {
    const card = await page.evaluate((id) => { const c = document.querySelector('#secChat [data-card="' + id + '"]'); const b = c && c.querySelector('[data-a="secActGo"]'); return c ? { t: c.innerText, dis: !!(b && b.disabled) } : null; }, C[a]);
    check(L + a + ': כרטיס עם הסבר והכפתור מושבת', !!card && card.dis && /לא נטען/.test(card.t), card);
    // גם אם הלחיצה מגיעה (למשל כפתור שלא הושבת) – openFor חוסם
    await page.evaluate((id) => ACT.secActGo({ dataset: { id, mid: 'a1' } }), C[a]); await H.settle(page, 700);
    const st = await page.evaluate(() => ({ v: cur().v, add: !!document.querySelector('[data-f="addsave"]'), wk: typeof WK !== 'undefined' && !!WK.id }));
    check(L + a + ': לא נפתח טופס המנהל ולא טופס העובד', st.v !== 'add' && !st.add && !st.wk && st.v !== 'zc', st);
  }
  check(L + 'לא נוספה רשומה ל-S.tx', await page.evaluate((n) => (S.tx || []).length === n, tx0));
  check(L + 'אין actDone ואין קריאה לתור', !calls.some((c) => c.n === 'secPrefs' && ['actDone', 'actQ', 'actClaim', 'actAuto', 'actFin', 'actMan'].includes(c.op)), calls.filter((c) => c.n === 'secPrefs').map((c) => c.op));
  check(L + 'RTL ובלי גלילה לרוחב', await noHScroll(page));
  check(L + 'בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
}

(async () => {
  const [www, shots, w] = process.argv.slice(2);
  if (Number(w) > 0) W = Number(w);
  console.log('רוחב ' + W);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  await staffOn(browser, www, shots);
  await staffOff(browser, www, shots);
  await staffAct(browser, www, shots);
  await staffExp(browser, www, shots);
  await staffNoW(browser, www, 'none');
  await staffNoW(browser, www, 'throw');
  await manager(browser, www, shots, true);
  await manager(browser, www, null, false);
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
