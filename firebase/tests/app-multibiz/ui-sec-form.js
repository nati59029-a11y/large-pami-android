'use strict';
// המזכירה ממלאת טפסים – מסכי האפליקציה (29.11.2026, שלב 5: sec-form.js + sec-th.js). רשת מדומה (בלי שרת). רוחב 360px:
//  - כרטיס "פרטי עסק לטפסים": עריכה חלקית (רק שדות ששונו + ver, בלי ext/doms), ver ישן → הודעה וטעינה מחדש, בנק – רק "קיים · 4 ספרות", העלאת חתימה PNG.
//  - צעד "מילוי טופס": תצוגה מקדימה (pdf.js), שאלה + "לשמור בכרטיס", מתגי חתימה/בנק, "לבצע" עם fver, busy → "עסוק, נסו שוב".
//  - שרת ישן (bad-op): לא מוצג ולא שובר. מטרות לחיצה 44px, בלי גלילה לרוחב. צילום אחד (רק אם ניתנה תיקייה).
// שימוש: node ui-sec-form.js <www-dir> [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-o';
const FEAT = { scan: true, tasks: true, orders: true, suppliers: true, cashClose: true, secretary: true };
const MID = 'g' + '7'.repeat(40);
const now = H.T0;
const PDF = 'JVBERi0xLjQKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9iago8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCAzMDAgMjAwXS9Db250ZW50cyA0IDAgUi9SZXNvdXJjZXM8PC9Gb250PDwvRjEgNSAwIFI+Pj4+Pj4KZW5kb2JqCjQgMCBvYmoKPDwvTGVuZ3RoIDY5Pj4Kc3RyZWFtCkJUIC9GMSAxOCBUZiAyMCAxNTAgVGQgKEZvcm0gTmFtZTogX19fXykgVGogMCAtNDAgVGQgKElEOiBfX19fKSBUaiBFVAplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmoKPDwvVHlwZS9Gb250L1N1YnR5cGUvVHlwZTEvQmFzZUZvbnQvSGVsdmV0aWNhPj4KZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU0IDAwMDAwIG4gCjAwMDAwMDAxMDUgMDAwMDAgbiAKMDAwMDAwMDIxNyAwMDAwMCBuIAowMDAwMDAwMzM0IDAwMDAwIG4gCnRyYWlsZXI8PC9TaXplIDYvUm9vdCAxIDAgUj4+CnN0YXJ0eHJlZgozOTcKJSVFT0Y=';
const small = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h < 44), sel);
const noHs = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 1);
const txt = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
const mkTh = (o) => Object.assign({ id: MID, st: 'plan', ver: 1, note: 'לטפל במייל לפי הבקשה של הלקוח', q: '', qa: [], cust: '', custN: '', idBy: '', cands: [], to: ['dana@firm.example'], warn: ['method-other'], miss: [], pick: { t: 'ir' }, facts: {}, doc: '', hist: [], at: now, upd: now,
  steps: [{ k: 'cust', a: { card: { bn: 'דנה שיווק בע"מ', vat: '515151515', phone: '0501234567', mail: 'dana@firm.example' } }, st: 'new' },
    { k: 'doc', a: { t: 'ir', vm: 'inc', lines: [{ n: 'תשלום לפי פנייה במייל', q: 1, p: 1170 }], pay: { method: 'other' } }, st: 'new' },
    { k: 'send', a: { to: 'dana@firm.example' }, st: 'new' }, { k: 'done', a: {}, st: 'new' }] }, o || {});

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
        if (S.old) return bad(route, 'bad-op');
        if (op === 'thPlan') { S.th = mkTh({ warn: [], steps: [{ k: 'form', a: { src: { t: 'att', i: 0 }, fn: 'טופס_הצטרפות.pdf' }, st: 'new' }, { k: 'fsend', a: { to: 'dana@firm.example', text: 'מצורף הטופס ממולא' }, st: 'new' }, { k: 'done', a: {}, st: 'new' }] }); return ok({ ok: true, th: S.th }); }
        if (op === 'thGo') { if (S.form.st === 'ask') return bad(route, 'form-ask'); if (body.fver !== S.form.ver) return bad(route, 'form-stale'); S.th = mkTh({ st: 'done', warn: [], steps: S.th.steps.map((s) => Object.assign({}, s, { st: 'ok' })) }); return ok({ ok: true, th: S.th }); }
        return ok({ ok: true, th: S.th });
      }
      if (op === 'fGet' || op === 'fSet' || op === 'fOpt') {
        if (S.old) return bad(route, 'bad-op');
        if (S.busy) return bad(route, 'busy');
        const F = S.form;
        if (op === 'fSet') { if (body.ver !== F.ver) return bad(route, 'form-stale'); S.fset = body; F.ver++; F.st = 'ready'; F.ask = []; F.askN = 0; F.fields.forEach((f) => { if (body.vals[f.id] != null) { f.val = body.vals[f.id]; f.ok = true; f.from = 'qa'; delete f.sug; } }); }
        if (op === 'fOpt') { S.fopt = body; F.ver++; F.sig = body.sig === true; F.bank = body.bank === true; }
        const out = Object.assign({}, F, { has: { sig: S.fc.sig.has, bank: S.fc.bank.has } });
        if (op === 'fGet') out.pdf = PDF;
        return ok({ ok: true, form: out });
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
const mkS = (o) => Object.assign({ fcSets: [],
  fc: { f: { name: 'לארג׳ פעמי', vat: '514000000', city: 'חיפה' }, ext: [{ k: 'lic', lab: 'מספר רישיון', v: 'A-17' }], doms: ['a.example.com'], ver: 3, bank: { has: true, last4: '4321' }, sig: { has: false } },
  form: { id: MID, ver: 1, st: 'ask', kind: 'pdf', mode: 'fill', fn: 'טופס_הצטרפות.pdf', outFn: 'טופס_הצטרפות_ממולא.pdf', ask: ['f2'], askN: 1, sig: false, bank: false,
    fields: [{ id: 'f1', lab: 'שם העסק', t: 'txt', val: 'לארג׳ פעמי', from: 'card', ok: true, conf: 1 }, { id: 'f2', lab: 'מספר ת.ז. של המנהל', t: 'txt', val: '', from: 'ai', ok: false, sug: '012345678' }, { id: 'f3', lab: 'חתימה', t: 'sig', sens: 'sig', from: 'card', ok: false }, { id: 'f4', lab: 'מספר חשבון', t: 'txt', sens: 'bank', from: 'card', ok: false }] } }, o || {});
const tst = (page) => page.evaluate(() => { window.__toasts = []; const t0 = window.toast; window.toast = (t) => { window.__toasts.push(t); t0(t); }; });
const toasts = (page) => page.evaluate(() => (window.__toasts || []).join(' | '));
const goFacts = async (page) => { await page.evaluate(() => go('sec')); await H.settle(page, 700); await page.click('#secTabs [data-v=facts]'); await H.settle(page, 1000); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PNGP = Buffer.concat([PNG, Buffer.alloc(80)]);

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  // ---- שרת ישן ----
  {
    const S = mkS({ old: true });
    const { ctx, page, errs } = await open(browser, www, S);
    await goFacts(page);
    check('שרת ישן: לשונית "מידע על העסק" נטענת בלי כרטיס הטפסים', !!(await page.$('#secFacts, [data-f=secFxF]')) && !(await page.$('#secFc')));
    await page.click('#secTabs [data-v=mail]'); await H.settle(page, 600);
    await page.click(`[data-a=secMlOpen][data-id=${MID}]`); await H.settle(page, 600);
    check('שרת ישן: אין לוח מילוי טופס', !(await page.$('#secFm')));
    check('שרת ישן: בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- כרטיס פרטי עסק ----
  {
    const S = mkS();
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goFacts(page); await tst(page);
    check('הכרטיס מוצג עם השדות והערכים', !!(await page.$('#secFc')) && (await page.inputValue('#secFc [name=city]')) === 'חיפה' && (await page.inputValue('#secFc [name=x_lic]')) === 'A-17');
    const t = await txt(page, '#secFc');
    check('בנק: מוצג "קיים · 4 ספרות אחרונות" בלבד', /קיים · 4 ספרות אחרונות: 4321/.test(t) && !/514000000.*4321.*acct/.test(t));
    check('חתימה: "לא הועלתה" + כפתור העלאה', /לא הועלתה/.test(t) && !!(await page.$('#secFc [data-c=secFcSig]')));
    check('מטרות לחיצה 44px', (await small(page, '#secFc button, #secFc input:not([type=file]), #secFc label.btn')).length === 0, await small(page, '#secFc button, #secFc input:not([type=file]), #secFc label.btn'));
    check('בלי גלילה לרוחב', await noHs(page));
    await page.evaluate(() => document.getElementById('secFc').scrollIntoView());
    if (shots) await page.screenshot({ path: path.join(shots, 'card-360.png') });
    // עריכה: שדה אחד בלבד
    await page.fill('#secFc [name=city]', 'עכו'); await page.click('#secFc form > button:last-of-type'); await H.settle(page, 700);
    const s1 = S.fcSets[0];
    check('שמירה: fcSet עם patch, ver וה-city בלבד (בלי ext/doms/שדות אחרים)', !!s1 && s1.patch === true && s1.ver === 3 && JSON.stringify(s1.f) === '{"city":"עכו"}' && s1.ext === undefined && s1.doms === undefined, s1);
    check('אחרי שמירה: הכרטיס מציג את הערך החדש, והשדות האחרים נשארו', S.fc.f.city === 'עכו' && S.fc.f.name === 'לארג׳ פעמי' && (await page.inputValue('#secFc [name=vat]')) === '514000000');
    // ver ישן
    S.fc.ver = 9; await page.fill('#secFc [name=name]', 'שם אחר'); await page.click('#secFc form > button:last-of-type'); await H.settle(page, 900);
    check('ver ישן: הודעה "הכרטיס השתנה" ולא נדרס', /הכרטיס השתנה/.test(await toasts(page)) && S.fc.f.name === 'לארג׳ פעמי');
    check('ver ישן: נטען מחדש עם ver חדש', (await page.inputValue('#secFc [name=name]')) === 'לארג׳ פעמי');
    // שדה נוסף
    await page.fill('#secFc [name=nl]', 'מספר ספק'); await page.fill('#secFc [name=nv]', '777'); await page.click('#secFc form > button:last-of-type'); await H.settle(page, 700);
    const s2 = S.fcSets[S.fcSets.length - 1];
    check('שדה נוסף: נשלח ext מלא (עם הקיים) ו-ver', !!s2 && s2.ext.length === 2 && s2.ext[0].k === 'lic' && s2.ext[1].lab === 'מספר ספק' && /^[a-z0-9_]{1,30}$/.test(s2.ext[1].k) && s2.f === undefined, s2);
    // חתימה
    await page.setInputFiles('#secFc [data-c=secFcSig]', { name: 'sig.png', mimeType: 'image/png', buffer: PNGP }); await H.settle(page, 900);
    check('חתימה: fcSig נשלח עם PNG ומידות, והכרטיס מציג "קיימת"', !!S.sigBody && S.sigBody.w === 1 && S.sigBody.h === 1 && /^data:image\/png/.test(S.sigBody.png) && /קיימת/.test(await txt(page, '#secFc')), S.sigBody && Object.keys(S.sigBody));
    await tst(page);
    await page.setInputFiles('#secFc [data-c=secFcSig]', { name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('abc') }); await H.settle(page, 300);
    check('חתימה שאינה PNG נדחית בצד הלקוח', /PNG/.test(await toasts(page)));
    // בנק
    await page.click('#secFc [data-a=secFcBank]'); await H.settle(page, 400);
    check('דיאלוג בנק: מטרות לחיצה 44px', (await small(page, '#dlg input, #dlg button')).length === 0, await small(page, '#dlg input, #dlg button'));
    await page.fill('#dlg [name=bank]', '12'); await page.fill('#dlg [name=br]', '600'); await page.fill('#dlg [name=acct]', '123456789'); await page.click('#dlg form button'); await H.settle(page, 800);
    check('בנק: fcBank נשלח, ומוצגות רק 4 ספרות אחרונות', !!S.bankBody && /6789/.test(await txt(page, '#secFc')) && !/123456789/.test(await txt(page, '#secFc')));
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- צעד מילוי טופס ----
  {
    const S = mkS();
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await page.evaluate(() => go('sec')); await H.settle(page, 700);
    await page.click('#secTabs [data-v=mail]'); await H.settle(page, 600);
    await page.click(`[data-a=secMlOpen][data-id=${MID}]`); await H.settle(page, 700); await tst(page);
    await page.click('[data-a=secThCard]'); await H.settle(page, 1800);
    const p = await txt(page, '#secThBox');
    check('התוכנית: צעדי "למלא את הטופס" ו"לשלוח את הטופס הממולא"', /למלא את הטופס: טופס_הצטרפות\.pdf/.test(p) && /לשלוח את הטופס הממולא אל dana@firm\.example/.test(p), p.slice(0, 200));
    check('לוח הטופס: תצוגה מקדימה (תמונת עמוד מ-pdf.js)', (await page.$$('#secFmPv img')).length >= 1);
    check('לוח הטופס: שאלה עם הצעה ו"לשמור בכרטיס"', !!(await page.$('#secFm [data-q=f2]')) && !!(await page.$('#secFm [data-sv=f2]')) && !!(await page.$('#secFm [data-a=secFmSug]')));
    check('לוח הטופס: מתגי חתימה ובנק (מושבתים כשאין בכרטיס – כאן בנק קיים, חתימה לא)', !!(await page.$('#secFm [data-opt=bank]:not([disabled])')) && !!(await page.$('#secFm [data-opt=sig][disabled]')));
    check('"לבצע" מושבת כשיש שאלות פתוחות', !!(await page.$('#secThBox [data-a=secThGo][disabled]')));
    check('מטרות לחיצה 44px', (await small(page, '#secThBox button, #secThBox input[data-q], #secThBox label.chip')).length === 0, await small(page, '#secThBox button, #secThBox input[data-q], #secThBox label.chip'));
    check('בלי גלילה לרוחב', await noHs(page));
    await page.evaluate(() => document.getElementById('secFm').scrollIntoView());
    if (shots) await page.screenshot({ path: path.join(shots, 'fill-360.png') });
    await page.click('#secFm [data-a=secFmSug]'); await H.settle(page, 200);
    check('לחיצה על הצעה ממלאת את השדה', (await page.inputValue('#secFm [data-q=f2]')) === '012345678');
    await page.check('#secFm [data-sv=f2]'); await page.click('#secFm [data-a=secFmAns]'); await H.settle(page, 1500);
    check('fSet: ver, ערך ו-save', !!S.fset && S.fset.ver === 1 && S.fset.vals.f2 === '012345678' && JSON.stringify(S.fset.save) === '["f2"]', S.fset);
    check('אחרי התשובה: אין שאלות ו"לבצע" פעיל', !(await page.$('#secFm [data-q]')) && !!(await page.$('#secThBox [data-a=secThGo]:not([disabled])')));
    await page.check('#secFm [data-opt=bank]'); await H.settle(page, 1500);
    check('fOpt: בנק פעיל וחתימה כבויה, עם ver עדכני', !!S.fopt && S.fopt.bank === true && S.fopt.sig === false && S.fopt.ver === 2, S.fopt);
    S.busy = true; await page.click('#secFm [data-opt=bank]'); await H.settle(page, 900);
    check('busy: הודעה "עסוק, נסו שוב"', /עסוק, נסו שוב/.test(await toasts(page)), await toasts(page));
    S.busy = false; await page.click('#secThBox [data-a=secThGo]'); await H.settle(page, 400); await page.click('#dlg [data-a=yes]'); await H.settle(page, 1000);
    const g = all(bodies, (b) => b.op === 'thGo').pop();
    check('thGo נשלח עם fver של הגרסה שנצפתה', !!g && g[1].fver === S.form.ver && g[1].fver >= 3, g && g[1]);
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- שלב 6: התראת "יש טופס במייל – למלא?" ----
  const goNotes = async (page) => { await page.evaluate(() => { if (document.getElementById('dlg').open) closeDlg(); go('sec'); }); await H.settle(page, 700); await page.click('#secTabs [data-v=notes]'); await H.settle(page, 700); };
  {
    const S = mkS();
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page);
    await page.click('[data-a=secNOpen][data-id=n4]'); await H.settle(page, 700);
    const t = await txt(page, '#secThFm');
    check('התראת טופס: "כן, למלא" ו"לא", עם הסבר שלא יישלח בלי אישור', !!(await page.$('#secThFm [data-a=secThFmYes]')) && !!(await page.$('#secThFm [data-a=secThFmNo]')) && /בלי אישור/.test(t) && /קובץ טופס/.test(t), t);
    check('התראת טופס: מטרות לחיצה 44px', (await small(page, '#dlg button')).length === 0, await small(page, '#dlg button'));
    check('התראת טופס: בלי גלילה לרוחב (שם קובץ ארוך)', await noHs(page));
    check('התראת טופס: כיוון RTL', await page.evaluate(() => getComputedStyle(document.getElementById('secThFm')).direction === 'rtl'));
    check('לפני "כן": שום thPlan', !all(bodies, (b) => b.op === 'thPlan').length);
    if (shots) await page.screenshot({ path: path.join(shots, 'form-ask-360.png') });
    await page.click('#secThFm [data-a=secThFmYes]'); await H.settle(page, 1800);
    const tp = all(bodies, (b) => b.op === 'thPlan');
    check('"כן, למלא" → thPlan אחד עם מזהה המייל וההוראה הקבועה', tp.length === 1 && tp[0][1].id === MID && tp[0][1].note === 'למלא את הטופס שמצורף למייל', tp.map((b) => b[1]));
    const p = await txt(page, '#dlg #secThBox');
    check('אחרי "כן": התוכנית מוצגת בחלון (מילוי + שליחה), בלי ביצוע', /למלא את הטופס/.test(p) && !all(bodies, (b) => b.op === 'thGo').length && !(await page.$('#secThFm')), p.slice(0, 160));
    check('אחרי "כן": מטרות לחיצה 44px ובלי גלילה לרוחב', (await small(page, '#dlg #secThBox button')).length === 0 && await noHs(page), await small(page, '#dlg #secThBox button'));
    // "לא" על התראת הקישור
    await goNotes(page);
    await page.click('[data-a=secNOpen][data-id=n5]'); await H.settle(page, 700);
    check('התראת קישור: "במייל יש קישור לטופס באתר"', /קישור לטופס באתר/.test(await txt(page, '#secThFm')));
    await page.click('#secThFm [data-a=secThFmNo]'); await H.settle(page, 700);
    check('"לא" → ההתראה סומנה כטופלה, בלי thPlan נוסף ובלי שינוי במייל', bodies.some((b) => b[0] === 'secNotes' && b[1].op === 'done' && b[1].id === 'n5') && all(bodies, (b) => b.op === 'thPlan').length === 1 && !all(bodies, (b) => b.op === 'done' || b.op === 'thNo').length);
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const S = mkS({ noFm: true });
    const { ctx, page, errs } = await open(browser, www, S);
    await goNotes(page);
    await page.click('[data-a=secNOpen][data-id=n4]'); await H.settle(page, 700);
    check('שרת ישן (בלי fmail): ההתראה מוצגת כרגיל, בלי כפתורי טופס', !(await page.$('#secThFm')) && /יש טופס במייל/.test(await txt(page, '#dlg')));
    check('שרת ישן: בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const S = mkS({ old: true });
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await tst(page);
    await page.click('[data-a=secNOpen][data-id=n4]'); await H.settle(page, 700);
    await page.click('#secThFm [data-a=secThFmYes]'); await H.settle(page, 900);
    check('thPlan לא מוכר (bad-op): הודעה ברורה, הכפתור חוזר, בלי שגיאות', /עוד לא זמינה/.test(await toasts(page)) && !!(await page.$('#secThFm [data-a=secThFmYes]:not([disabled])')) && errs.length === 0, [await toasts(page), errs]);
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})();
