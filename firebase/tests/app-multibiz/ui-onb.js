'use strict';
// שאלון לקוח חדש (onb.html, שלב 2א, 19.12.2026): רשת מדומה (Playwright route), כמו ui-welcome.js.
// השרת המדומה משתמש באותה ליבה של השרת (functions/lib/onb-core.js) כדי לחשב את הסיכום.
// בודק: שאלה ראשונה ושם העסק, שמירה מיידית, הסתעפות (סלולר פותח שאלות), "לא יודע", המשך מהשאלה הפתוחה, סיכום עם מחיר לפני מע"מ ואישור,
// קישור פג / חסר, מסך טלפון בלי גלילה אופקית, עותק השאלות זהה לשרת, ומיזוג הקטגוריות במכשיר המנהל (onb-admin.js) – רק מה שחסר.
// שימוש: node ui-onb.js <www-dir>
const fs = require('fs'), path = require('path'), http = require('http'), vm = require('vm');
const { chromium } = require('playwright');
const C = require('../../functions/lib/onb-core');
let fail = 0;
const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const TOK = 'A'.repeat(32);
(async () => {
  const www = path.resolve(process.argv[2]);
  const FNS = path.join(__dirname, '..', '..', 'functions', 'onb');
  for (const f of ['general.json', 'type.json']) check('עותק השאלות בדף זהה לשרת: ' + f, fs.readFileSync(path.join(www, 'onb', f), 'utf8') === fs.readFileSync(path.join(FNS, f), 'utf8'));
  const I = C.index(C.load(FNS));
  const types = { '.html': 'text/html; charset=utf-8', '.json': 'application/json' };
  const srv = http.createServer((q, r) => {
    const p = decodeURIComponent(q.url.split(/[?#]/)[0]).replace(/^\/+/, '');
    const f = path.join(www, p);
    if (!f.startsWith(path.resolve(www)) || !/^(onb\.html|onb\/(general|type)\.json)$/.test(p) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
    r.setHeader('Content-Type', types[path.extname(f)]); r.end(fs.readFileSync(f));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.on('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}/onb.html`;
  const br = await chromium.launch({ executablePath: fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined });
  const price = { base: 199, items: { pos: 120 } };
  async function open(st) {
    const pg = await br.newPage({ viewport: { width: 360, height: 740 } });
    const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
    st.saves = []; st.submits = [];
    await pg.route('**/api/onb*', async (r) => {
      const fn = r.request().url().split('/api/')[1];
      const d = (JSON.parse(r.request().postData() || '{}').data) || {};
      const ok = (v) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: v }) });
      const er = (reason, message) => r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'FAILED_PRECONDITION', message, details: { reason } } }) });
      if (st.expired) return er('expired', 'תוקף הקישור פג. בקשו קישור חדש.');
      if (d.t !== TOK) return er('no-token', 'הקישור לא תקין');
      if (fn === 'onbLoad') return ok({ ok: true, st: st.done ? 'submitted' : 'started', mode: st.mode || 'new', name: 'מאפיית דוד', A: st.A, price, sum: st.done ? st.sum : null });
      if (fn === 'onbSave') { for (const [k, v] of Object.entries(d.a)) { C.cleanVal(I, k, v); if (v === null) delete st.A[k]; else st.A[k] = v; } st.saves.push(d.a); return ok({ ok: true }); }
      if (fn === 'onbSubmit') {
        st.submits.push(d);
        const res = C.result(I, st.A, {});
        const sum = { mode: st.mode || 'new', on: res.std.map((x) => ({ k: x.k, label: C.FN[x.k] })), paid: res.paid.map((x) => ({ key: x.key, label: x.label, price: x.feat ? price.items[x.feat] ?? null : null })), handle: res.handle.map((x) => x.label), cats: res.cats, base: price.base };
        if (!d.preview) { st.done = true; st.sum = sum; }
        return ok({ ok: true, done: false, sum });
      }
      return r.fulfill({ status: 404, body: '{}' });
    });
    await pg.goto(base + (st.hash === undefined ? '#t=' + TOK : st.hash)); await pg.waitForTimeout(600);
    pg.errs = errs; return pg;
  }
  // 1. התחלה: שאלה ראשונה, שם העסק, שמירה מיידית
  let st = { A: {} };
  let pg = await open(st);
  check('שם העסק מוצג', (await pg.textContent('#biz')) === 'מאפיית דוד');
  check('שאלה ראשונה: שם העסק', (await pg.textContent('.q')).includes('מה שם העסק'));
  check('אין "לארג׳ פעמי" בדף', !/לארג/.test(await pg.content()));
  await pg.fill('#inp', 'מאפיית דוד בע"מ'); await pg.waitForTimeout(900);
  check('שמירה מיידית של טקסט', st.saves.some((s) => s['g.001'] === 'מאפיית דוד בע"מ'), st.saves);
  await pg.click('#next'); await pg.waitForTimeout(300);
  check('מעבר לשאלה הבאה', (await pg.textContent('.q')).includes(I.Q[1].q.slice(0, 10)));
  await pg.click('.opt.dk'); await pg.waitForTimeout(900);
  check('"לא יודע" נשמר (dk)', st.saves.some((s) => s['g.002'] === 'dk'));
  check('מסך טלפון בלי גלילה אופקית', await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await pg.close();
  // 2. הסתעפות: סלולר פותח שאלות; המשך מהשאלה הפתוחה
  const A0 = {}; for (const q of I.Q) { if (q.id === 't.001') break; A0[q.id] = q.type === 'multi' ? ['dk'] : 'dk'; }
  st = { A: Object.assign({}, A0) };
  pg = await open(st);
  check('ממשיך מהשאלה הפתוחה הראשונה (סוג העסק)', (await pg.textContent('.q')).includes('מה סוג העסק'), await pg.textContent('.q'));
  const total = async () => +/מתוך (\d+)/.exec(await pg.textContent('#cnt'))[1];
  const t0 = await total();
  await pg.click('.opt[data-v="cell"]'); await pg.waitForTimeout(300);
  const t1 = await total();
  check('בחירת סלולר פותחת שאלות נוספות', t1 > t0, { t0, t1 });
  check('בחירה מסומנת', (await pg.getAttribute('.opt[data-v="cell"]', 'class')).includes('on'));
  await pg.click('#next'); await pg.waitForTimeout(900);
  check('בחירה מרובה נשמרה', st.saves.some((s) => JSON.stringify(s['t.001']) === '["cell"]'), st.saves);
  check('בלי שגיאות JavaScript', !pg.errs.length, pg.errs);
  await pg.close();
  // 3. סיכום ואישור: כל השאלות המוצגות נענו → מסך סיכום
  const A = { 't.001': ['cell', 'groc'], 't.209': 'yes' };
  for (let k = 0; k < 20; k++) { const { vis } = C.visible(I, A); let add = 0; for (const q of vis) if (A[q.id] == null) { A[q.id] = q.type === 'multi' ? ['dk'] : 'dk'; add++; } if (!add) break; }
  st = { A };
  pg = await open(st); await pg.waitForTimeout(400);
  const sm = await pg.textContent('#sum');
  check('סיכום: ייפתח מיד – משימות וספקים', sm.includes('ייפתח מיד') && sm.includes('משימות') && sm.includes('ספקים'), sm.slice(0, 300));
  check('סיכום: קופה בתשלום עם מחיר לפני מע"מ', /קופה – 120 ₪ לפני מע"מ/.test(sm), sm);
  check('סיכום: יועבר לבדיקה', sm.includes('יועבר לבדיקה') && sm.includes('לא יודע'));
  check('הסיכום ב-preview בלבד עד "מאשר"', st.submits.length === 1 && st.submits[0].preview === true && !st.done);
  await pg.click('#ok'); await pg.waitForTimeout(500);
  check('אחרי "מאשר": נשלח, ומסך תודה', st.done && (await pg.textContent('#end')).includes('תודה'));
  await pg.close();
  pg = await open(st);
  check('קישור אחרי הגשה – מסך תודה, בלי שאלות', (await pg.textContent('#end')).includes('תודה') && !(await pg.isVisible('#qs')));
  await pg.close();
  // 4. קישור פג / חסר
  pg = await open({ A: {}, expired: true });
  check('קישור פג – הודעה ברורה', (await pg.textContent('#load')).includes('תוקף'));
  await pg.close();
  pg = await open({ A: {}, hash: '' });
  check('בלי אסימון – "הקישור לא שלם"', (await pg.textContent('#load')).includes('לא שלם'));
  await pg.close();
  // 5. שלב 2ב: בתוך האפליקציה (localhost) – כתובת השרת מ-#api= (רק cloudfunctions / אמולטור); כתובת זרה – מתעלמים (נשאר /api)
  const fnHits = [];
  st = { A: {}, hash: '#t=' + TOK + '&api=' + encodeURIComponent('http://127.0.0.1:5001/demo-largpeami/europe-west1') };
  const pre = async (pgx) => pgx.route('http://127.0.0.1:5001/**', (r) => { fnHits.push(r.request().url()); r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: { ok: true, st: 'sent', mode: 'new', name: 'עסק מהאפליקציה', A: {}, price, sum: null } }) }); });
  const o0 = open;
  pg = await br.newPage({ viewport: { width: 360, height: 740 } }); await pre(pg);
  await pg.goto(base + st.hash); await pg.waitForTimeout(600);
  check('באפליקציה: הקריאה הולכת לכתובת השרת שב-#api', fnHits.some((u) => u.endsWith('/europe-west1/onbLoad')) && (await pg.textContent('#biz')) === 'עסק מהאפליקציה', fnHits);
  await pg.close();
  const evil = [];
  pg = await o0({ A: {}, hash: '#t=' + TOK + '&api=' + encodeURIComponent('https://evil.example.com') });
  pg.on('request', (q) => { if (/evil/.test(q.url())) evil.push(q.url()); });
  check('כתובת זרה ב-#api – מתעלמים (נשאר /api)', (await pg.textContent('#biz')) === 'מאפיית דוד' && !evil.length, evil);
  await pg.close();
  await br.close(); srv.close();
  // 5. מיזוג הקטגוריות במכשיר המנהל (onb-admin.js, בלי דפדפן)
  const ctx = { V: {}, ACT: {}, FRM: {}, window: {}, uid: () => 'u' + Math.random().toString(36).slice(2, 8) };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(www, 'onb-admin.js'), 'utf8'), ctx);
  const merge = ctx.window.onbCatsMerge;
  const S = { cats: [{ id: 'e_sup', kind: 'exp', name: 'ספקים', beh: 'sup' }, { id: 'x', kind: 'inc', name: 'אביזרים', beh: 'simple', hid: true }], tx: [{ cat: 'e_sup' }] };
  const before = JSON.stringify(S.cats);
  const n = merge(S, { id: 'L1', add: [{ k: 'exp', n: 'ספקים' }, { k: 'inc', n: 'אביזרים' }, { k: 'exp', n: 'חשמל' }, { k: 'bad', n: 'x' }, { k: 'inc', n: '' }] });
  check('מיזוג קטגוריות: רק מה שחסר נוסף', n === 1 && S.cats.length === 3 && S.cats[2].name === 'חשמל' && S.cats[2].kind === 'exp', S.cats);
  check('מיזוג קטגוריות: קיימות לא השתנו ולא נמחקו', JSON.stringify(S.cats.slice(0, 2)) === before);
  check('מיזוג קטגוריות: פעם אחת לכל רשימה', merge(S, { id: 'L1', add: [{ k: 'exp', n: 'מים' }] }) === -1 && S.cats.length === 3 && S.onbC === 'L1');
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
