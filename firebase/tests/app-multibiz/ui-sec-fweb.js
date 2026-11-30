'use strict';
// המזכירה ממלאת טפסים – טופס באתר (W1/W2, 29.11.2026): לוח "מילוי טופס באתר" (sec-form.js webH) וצעד web (sec-th.js). רשת מדומה. רוחב 360px:
//  - אישור האתר ("לשמור לפעם הבאה") → fOpt {web:'go', ver, save}; צילום הטופס הממולא במקום PDF; שאלה → fSet; "לבצע" רק כשמוכן, עם fver.
//  - עצירה (captcha) → תשובות להעתקה + קישור ממולא; "לבצע" מושבת. אחרי שליחה – צילום עמוד התוצאה. שרת ישן (bad-op) – לא מוצג ולא שובר.
//  - מטרות לחיצה 44px, בלי גלילה לרוחב, RTL. צילום אחד (רק אם ניתנה תיקייה).
// שימוש: node ui-sec-fweb.js <www-dir> [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-o';
const FEAT = { scan: true, tasks: true, orders: true, suppliers: true, cashClose: true, secretary: true };
const MID = 'g' + '8'.repeat(40);
const now = H.T0;
// JPEG 1x1 (צילום מדומה)
const JPG = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=';
const small = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h < 44), sel);
const noHs = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 1);
const txt = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
const URL1 = 'https://forms.example.com/join/supplier-registration-very-long-path-that-should-wrap-nicely-on-small-screens?ref=mail';
const mkTh = (o) => Object.assign({ id: MID, st: 'plan', ver: 1, note: 'למלא את הטופס שבקישור במייל', q: '', qa: [], cust: '', custN: '', idBy: '', cands: [], to: [], warn: [], miss: [], pick: null, facts: {}, doc: '', hist: [], at: now, upd: now,
  steps: [{ k: 'form', a: { src: { t: 'url', u: URL1 } }, st: 'new' }, { k: 'web', a: {}, st: 'new' }, { k: 'done', a: {}, st: 'new' }] }, o || {});
async function open(browser, www, S) {
  const who = 'm';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const bodies = [], errs = [];
  const st = { ok: true, consented: true, setupDone: true, name: 'רותי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, mirrorAt: null, cfTh: null, pct: 10, saving: '', types: { mq: 'שאלה' }, unseen: 0, nt: { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} } };
  const wc = { ok: true, connected: false, num: '', link: '', stop: { on: false, auto: false, why: '', at: 0, by: '' }, ack: { on: false, text: '' }, open: { on: false, text: '' }, ackH: { f: '08:00', t: '18:00' }, hour: 30, myNum: '', myReq: '', tpls: [], appr: [] };
  const boxes = [{ id: 'gm0123456789abcdef', addr: 'office@a-business.example', st: 'ok', clean: false, at: now }];
  const mail = { id: MID, from: 'dana@firm.example', name: 'דנה', subj: 'העברה', snip: 'עשיתי העברה של 1,170 ₪, לשלוח קבלה?', t: now - 3600e3, st: 'new', flags: [], box: boxes[0].id, draft: null };
  const notes = [{ id: 'n1', k: 'rem', typ: 'mq', title: 'המזכירה שואלת לגבי מייל', body: 'שאלה לגבי המייל מ-dana@firm.example: לשלוח קבלה?', mail: MID, at: now - 4e5, t: now - 4e5, seen: true, st: 'open', rep: 0, n: 1 },
    { id: 'n2', k: 'wa', typ: 'wa', title: 'המזכירה טיפלה לבד לפי כלל', body: 'הופקה חשבונית מס קבלה #1043 ללקוח דנה כהן על ₪1,170. אפשר לבטל את הכלל.', crule: 'c1', at: now - 3e5, t: now - 3e5, seen: true, st: 'open', rep: 0, n: 1 },
    { id: 'n3', k: 'wa', typ: 'wa', title: 'המזכירה לא הצליחה לטפל לבד', body: 'לא בוצע לבד: מצב חיסכון.', cmail: MID, at: now - 2e5, t: now - 2e5, seen: true, st: 'open', rep: 0, n: 1 }];
  // שלב 6: "יש טופס במייל – למלא?" (שרת חדש בלבד: fmail / fk). S.noFm – שרת שלא שולח את השדות
  const FB = 'במייל מ-דנה <dana@firm.example> בנושא "טופס הצטרפות לספקים – נא למלא ולהחזיר עד סוף השבוע" יש קובץ טופס (טופס_הצטרפות_לספקים_2026_גרסה_סופית.pdf).\nאם תבחרו "כן, למלא", המזכירה תכין את הטופס ותראה לכם אותו. שום דבר לא יישלח בלי אישור שלכם.';
  notes.push(Object.assign({ id: 'n4', k: 'wa', typ: 'wa', title: 'יש טופס במייל – למלא?', body: FB, at: now - 1e5, t: now - 1e5, seen: false, st: 'open', rep: 0, n: 1, src: 'mail' }, S.noFm ? {} : { fmail: MID, fk: 'att' }),
    Object.assign({ id: 'n5', k: 'wa', typ: 'wa', title: 'יש טופס במייל – למלא?', body: 'במייל יש קישור לטופס באתר docs.google.com.', at: now - 5e4, t: now - 5e4, seen: false, st: 'open', rep: 0, n: 1, src: 'mail' }, S.noFm ? {} : { fmail: MID, fk: 'url' }));
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
  const bad = (route, reason) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'x', details: { reason } } }) });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop();
    let body = {}; try { body = JSON.parse(route.request().postData() || '{}').data || {}; } catch (e) { /* */ }
    bodies.push([n, body]);
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok(st);
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [] });
    if (n === 'secNotes') return ok(body.op === 'list' ? { ok: true, notes, unseen: 0, types: st.types } : { ok: true });
    if (n === 'secWaCfg') return ok(wc);
    if (n === 'secLearn') return ok({ ok: true, open: [], did: [], hold: [], items: [], rules: [] });
    if (n === 'secFacts') return ok({ ok: true, facts: [], topics: { gen: 'כללי' }, fixed: {}, price: null });
    if (n === 'secSens') {
      if (S.old) return bad(route, 'bad-op');
      const C = S.fc;
      if (body.op === 'fcSet') { S.fcSets.push(body); if (body.ver != null && body.ver !== C.ver) return bad(route, 'fc-stale'); if (body.patch) { Object.entries(body.f || {}).forEach(([k, v]) => { if (v === '') delete C.f[k]; else C.f[k] = v; }); if (body.ext) C.ext = body.ext; C.ver++; } }
      if (body.op === 'fcBank') { if (body.del) C.bank = { has: false }; else { C.bank = { has: true, last4: body.acct.replace(/\D/g, '').slice(-4) }; S.bankBody = body; } }
      if (body.op === 'fcSig') { if (body.del) C.sig = { has: false }; else { C.sig = { has: true, w: body.w, h: body.h }; S.sigBody = body; } }
      return ok(Object.assign({ ok: true }, C));
    }
    if (n === 'secMail') {
      const op = body.op || '';
      if (op === 'list') return ok({ ok: true, mails: [mail], boxes, max: 2, cleanN: 0 });
      if (op === 'repGet') return ok({ ok: true, auto: true, cap: 100, drafts: 0, sent: 0, autoDay: 100, held: null });
      if (op === 'get') return ok(Object.assign({ ok: true, mail: Object.assign({}, mail, { text: mail.snip, files: [], rto: '' }), draft: null }, S.old ? {} : { th: S.th || null }));
      if (/^crule/.test(op)) {
        if (S.old || S.badOp) return bad(route, 'bad-op');
        if (op === 'cruleSet') { if (!body.line) return bad(route, 'bad-line'); S.rule = { id: body.cust, cust: body.cust, custN: 'דנה כהן', mails: ['dana@firm.example'], t: body.t, line: body.line, mode: body.mode, on: true, n: 0 }; return ok({ ok: true, rule: S.rule }); }
        if (op === 'cruleOff') { if (S.rule) S.rule.on = false; return ok({ ok: true, rule: S.rule || {} }); }
        if (op === 'cruleList') return ok({ ok: true, rules: S.rule ? [S.rule] : [] });
      }
      if (/^th/.test(op)) {
        if (op === 'thPlan') { S.th = S.th0; return ok({ ok: true, th: S.th }); }
        if (op === 'thGo') { if (S.form.st !== 'ready') return bad(route, 'form-web'); if (body.fver !== S.form.ver) return bad(route, 'form-stale'); S.go = body; S.th = mkTh({ st: 'done', warn: [], to: [], steps: S.th.steps.map((s) => Object.assign({}, s, { st: 'ok', res: s.k === 'web' ? { sent: true, res: 'sent' } : {} })) }); S.form.st = 'sent'; S.form.web.res = { st: 'sent', text: 'תודה! הטופס התקבל' }; S.form.web.rshot = JPG; return ok({ ok: true, th: S.th }); }
        return ok({ ok: true, th: S.th });
      }
      if (op === 'fGet' || op === 'fSet' || op === 'fOpt') {
        if (S.old) return bad(route, 'bad-op');
        const F = S.form;
        if (op === 'fOpt' && body.web) { S.webGo = body; if (body.ver !== F.ver) return bad(route, 'form-stale'); Object.assign(F, S.after || {}); F.ver++; }
        else if (op === 'fOpt') { S.fopt = body; F.ver++; F.bank = body.bank === true; }
        if (op === 'fSet') { if (body.ver !== F.ver) return bad(route, 'form-stale'); S.fset = body; F.ver++; F.st = 'ready'; F.ask = []; F.askN = 0; F.fields.forEach((f) => { if (body.vals[f.id] != null) { f.val = body.vals[f.id]; f.ok = true; f.from = 'qa'; delete f.sug; } }); }
        return ok({ ok: true, form: JSON.parse(JSON.stringify(Object.assign({}, F, { has: { sig: false, bank: true } }))) });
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
const all = (bodies, f) => bodies.filter((b) => b[0] === 'secMail' && f(b[1]));
const FIELDS = () => [{ id: 'w1', lab: 'שם העסק', t: 'txt', val: 'לארג׳ פעמי', from: 'card', ok: true, conf: 1 }, { id: 'w2', lab: 'תחום עיסוק', t: 'txt', val: '', from: 'ai', ok: false, sug: 'מסעדה' },
  { id: 'w3', lab: 'מספר חשבון בנק', t: 'txt', sens: 'bank', from: 'card', ok: false }];
const mkS = (o) => Object.assign({ fcSets: [], th: null, th0: mkTh(),
  fc: { f: { name: 'לארג׳ פעמי' }, ext: [], doms: [], ver: 1, bank: { has: true, last4: '4321' }, sig: { has: false } },
  form: { id: MID, ver: 0, st: 'dom', kind: 'web', mode: 'web', fn: 'forms.example.com', fields: [], ask: [], askN: 0, sig: false, bank: false, web: { u: URL1, host: 'forms.example.com', domOk: false, why: '', link: '' } },
  after: { st: 'ask', fields: FIELDS(), ask: ['w2'], askN: 1, web: { u: URL1, host: 'forms.example.com', domOk: true, why: '', link: '', shot: JPG } } }, o || {});
const tst = (page) => page.evaluate(() => { window.__toasts = []; const t0 = window.toast; window.toast = (t) => { window.__toasts.push(t); t0(t); }; });
async function openTh(page) {
  await page.evaluate(() => go('sec')); await H.settle(page, 700);
  await page.click('#secTabs [data-v=mail]'); await H.settle(page, 600);
  await page.click(`[data-a=secMlOpen][data-id=${MID}]`); await H.settle(page, 700); await tst(page);
  await page.click('[data-a=secThCard]'); await H.settle(page, 1500);
}

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  // ---- הזרימה: אישור אתר → צילום → שאלה → לבצע ----
  {
    const S = mkS();
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await openTh(page);
    const p = await txt(page, '#secThBox');
    check('התוכנית: "למלא את הטופס באתר forms.example.com" ו"לשלוח את הטופס באתר – רק אחרי… צילום"', /למלא את הטופס באתר forms\.example\.com/.test(p) && /לשלוח את הטופס באתר/.test(p) && /צילום/.test(p), p.slice(0, 300));
    const t = await txt(page, '#secFm');
    check('מצב אישור אתר: שם האתר, "בלי לשלוח", תיבת "לפעם הבאה" וכפתור', /forms\.example\.com/.test(t) && /בלי לשלוח/.test(t) && !!(await page.$('#secFwSave')) && !!(await page.$('#secFm [data-a=secFwGo]')), t.slice(0, 300));
    check('לפני טעינה: "לבצע" מושבת', !!(await page.$('#secThBox [data-a=secThGo][disabled]')));
    check('מטרות לחיצה 44px (אישור אתר)', (await small(page, '#secFm button, #secFm label.chip')).length === 0, await small(page, '#secFm button, #secFm label.chip'));
    check('בלי גלילה לרוחב (כתובת ארוכה)', await noHs(page));
    check('RTL', await page.evaluate(() => getComputedStyle(document.getElementById('secFm')).direction === 'rtl'));
    check('לפני לחיצה: שום fOpt web', !S.webGo);
    await page.check('#secFwSave'); await page.click('#secFm [data-a=secFwGo]'); await H.settle(page, 1500);
    check('לחיצה → fOpt {web:"go", ver:0, save:true}', !!S.webGo && S.webGo.web === 'go' && S.webGo.ver === 0 && S.webGo.save === true, S.webGo);
    check('אחרי טעינה: צילום הטופס הממולא (תמונה) + "עוד לא נשלח"', !!(await page.$('#secFm img[src^="data:image/jpeg;base64,"]')) && /עוד לא נשלח/.test(await txt(page, '#secFm')));
    check('שאלה עם הצעה ו"לשמור בכרטיס"; אין מתג חתימה; יש מתג בנק', !!(await page.$('#secFm [data-q=w2]')) && !!(await page.$('#secFm [data-sv=w2]')) && !(await page.$('#secFm [data-opt=sig]')) && !!(await page.$('#secFm [data-opt=bank]')));
    check('יש שאלות → "לבצע" מושבת', !!(await page.$('#secThBox [data-a=secThGo][disabled]')));
    check('מטרות לחיצה 44px ובלי גלילה לרוחב (צילום)', (await small(page, '#secFm button, #secFm input[data-q], #secFm label.chip')).length === 0 && await noHs(page), await small(page, '#secFm button, #secFm input[data-q], #secFm label.chip'));
    await page.evaluate(() => document.getElementById('secFm').scrollIntoView());
    if (shots) await page.screenshot({ path: path.join(shots, 'web-360.png') });
    await page.click('#secFm [data-a=secFmSug]'); await H.settle(page, 200);
    await page.click('#secFm [data-a=secFmAns]'); await H.settle(page, 1500);
    check('fSet עם ver וערך', !!S.fset && S.fset.ver === 1 && S.fset.vals.w2 === 'מסעדה', S.fset);
    check('מוכן → "לבצע" פעיל', !!(await page.$('#secThBox [data-a=secThGo]:not([disabled])')));
    await page.click('#secThBox [data-a=secThGo]'); await H.settle(page, 400);
    const cq = await txt(page, '#dlg');
    check('אישור: "לשלוח עכשיו את הטופס באתר forms.example.com? … עם הערכים שבצילום"', /לשלוח עכשיו את הטופס באתר forms\.example\.com/.test(cq) && /שבצילום/.test(cq) && !/מסמך/.test(cq), cq.slice(0, 200));
    await page.click('#dlg [data-a=yes]'); await H.settle(page, 1200);
    check('thGo עם fver של הצילום שנצפה', !!S.go && S.go.fver === 2, S.go);
    const d = await txt(page, '#secThBox');
    check('אחרי שליחה: "✓ נשלח באתר" + צילום עמוד התוצאה', /נשלח באתר/.test(d), d.slice(0, 300));
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- עצירה: captcha → תשובות להעתקה ----
  {
    const S = mkS({ form: { id: MID, ver: 1, st: 'no', kind: 'web', mode: 'web', fn: 'docs.google.com', fields: FIELDS().slice(0, 1), ask: [], askN: 0, sig: false, bank: false,
      web: { u: 'https://docs.google.com/forms/d/e/x/viewform', host: 'docs.google.com', domOk: true, why: 'captcha', whyT: 'בטופס יש אימות "אני לא רובוט"', link: 'https://docs.google.com/forms/d/e/x/viewform?usp=pp_url&entry.1=a' } } });
    const { ctx, page, errs } = await open(browser, www, S);
    await openTh(page);
    const t = await txt(page, '#secFm');
    check('עצירה: הסבר + "התשובות מוכנות" + העתקה + קישור ממולא', /לא שולחת לבד/.test(t) && /אני לא רובוט/.test(t) && /התשובות מוכנות/.test(t) && !!(await page.$('#secFm [data-a=secFwCopy]')) && !!(await page.$('#secFm [data-a=secFwLink]')), t.slice(0, 300));
    check('עצירה: "לבצע" מושבת ואין צילום', !!(await page.$('#secThBox [data-a=secThGo][disabled]')) && !(await page.$('#secFm img')));
    check('עצירה: מטרות לחיצה 44px ובלי גלילה לרוחב', (await small(page, '#secFm button')).length === 0 && await noHs(page));
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- נשלח, אבל לא ברור ----
  {
    const S = mkS({ th0: mkTh({ st: 'done', steps: [{ k: 'form', a: { src: { t: 'url', u: URL1 } }, st: 'ok' }, { k: 'web', a: {}, st: 'ok', res: { sent: true, res: 'unsure' } }, { k: 'done', a: {}, st: 'ok' }] }),
      form: { id: MID, ver: 2, st: 'sent', kind: 'web', mode: 'web', fields: FIELDS(), ask: [], askN: 0, web: { u: URL1, host: 'forms.example.com', res: { st: 'unsure', text: 'שגיאה בטופס' }, rshot: JPG } } });
    const { ctx, page, errs } = await open(browser, www, S);
    await openTh(page);
    const p = await txt(page, '#secThBox');
    check('לא ברור אם נשלח: אזהרה "לבדוק באתר" (בצעד ובלוח)', /לבדוק באתר/.test(p), p.slice(0, 400));
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- שרת ישן ----
  {
    const S = mkS({ old: true });
    const { ctx, page, errs } = await open(browser, www, S);
    await page.evaluate(() => go('sec')); await H.settle(page, 700);
    await page.click('#secTabs [data-v=mail]'); await H.settle(page, 600);
    await page.click(`[data-a=secMlOpen][data-id=${MID}]`); await H.settle(page, 700);
    check('שרת ישן: אין לוח טופס באתר, בלי שגיאות JS', !(await page.$('#secFm')) && errs.length === 0, errs);
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})();
