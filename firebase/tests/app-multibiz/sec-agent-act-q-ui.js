// גיטי כסוכנת כללית – שלב 7ב ("לבד" עובד כל הזמן, 3.12.2026): הרישום נשמר בתור בענן (sec_actq), והמכשיר קולט אותו לבד ל-S.tx. רשת מדומה, רוחב 360.
//  - תשובה של גיטי עם כרטיס q → נקלט מיד, בלי לחיצה; מופיע ברשימת ההוצאות; במבנה של רישום ידני (readTx) ובמזהה הקבוע.
//  - קליטה שנייה (ריצה חוזרת / טעינה מחדש של האפליקציה / actFin שנכשל) – לא מכפילה.
//  - רישום שנעשה בזמן שהאפליקציה פתוחה (טאב / מכשיר אחר) – מופיע ברשימה בלי רענון ובלי מעבר מסך.
//  - פתיחת האפליקציה (טעינה מחדש) – קליטה מיד; מעבר למסך הדוחות/הרשימה – בדיקה.
//  - חסר פרט (מספר חשבונית לספק) → actMan, הכרטיס "חסר פרט – פתח טופס", שום רשומה לא נוספה.
//  - "בטל רישום": לפני קליטה → actCancel, לא נקלט; אחרי קליטה → פרטי הרשומה עם כפתור המחיקה הקיים.
//  - בלי רמז (הדגל לא נראה במכשיר) – אין שום קריאת actQ. RTL, בלי גלילה לרוחב, בלי שגיאות JS.
// שימוש: node sec-agent-act-q-ui.js <www-dir> [shots-dir]
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const ALL = Object.fromEntries(['scan', 'tasks', 'suppliers', 'orders', 'secretary'].map((k) => [k, true]));
const id = (n) => 'ac' + String(n).repeat(16).slice(0, 16);

async function run(browser, www, shots, W) {
  const cfg = { mode: 'new', biz: { largpeami: { dataRoot: 'legacy', features: ALL } }, admins: { '|m': 1 }, staff: { '|w': 1 } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'm'); await page.setViewportSize({ width: W, height: 740 });
  const calls = [], hist = [];
  const Q = {}; // התור בשרת המדומה – אותה לוגיקה של תפיסה אטומית (JS בתהליך אחד)
  let reply = { cards: [] }, failFin = 0, HOME = false, OLDSRV = false; // HOME – לאותו מנהל יש אפליקציית Android פעילה (תיקון סבב 1, ליקוי 6)
  const chats = [];
  const out = (k, x, dev) => ({ id: k, a: x.a, f: x.f, t: x.t, st: x.st, mine: !!dev && x.dev === dev, stale: !!x.stale, tid: x.st === 'ok' ? x.tid || '' : '', why: x.why || '' });
  const PEND = ['new', 'man', 'cl'];
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop();
    const data = (JSON.parse(route.request().postData() || '{}') || {}).data || {};
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: Object.assign({ ok: true }, r) }) });
    if (n === 'secState') return ok({ ok: true, consented: true, setupDone: true, name: 'גיטי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, pct: 10, saving: '', nt: { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} }, types: {}, unseen: 0, learn: true, brLimited: false });
    if (n === 'secChatLoad') return ok({ msgs: JSON.parse(JSON.stringify(hist)), more: false });
    if (n === 'secLearn') return ok({ since: H.T0, now: H.T0, today: '2026-11-03', open: [], openN: 0, did: [], didN: 0, hold: [], holdOn: false, routes: {}, items: [], rules: [] });
    if (n === 'secGoogle') return ok({ configured: true, max: 3, boxes: [], cal: { connected: false } });
    if (n === 'secChat') {
      chats.push(data);
      const mid = 'a' + (hist.length + 1);
      for (const c of reply.cards) if (c.q) Q[c.id] = { a: c.a, f: c.f, st: 'new', t: Date.now() }; // כמו בשרת: התור נכתב יחד עם התשובה
      hist.push({ id: mid, t: Date.now(), role: 'a', text: 'נרשם.', mode: 'ok', cards: JSON.parse(JSON.stringify(reply.cards)) });
      return ok({ id: mid, reply: 'נרשם.', mode: 'ok', src: [], cards: reply.cards, files: [], nums: [], unverified: [], asOf: null, asOfText: '', finFrom: '', stale: false, pct: 10, saving: false, offered: [], tools: [], denied: [] });
    }
    if (n === 'secPrefs') {
      calls.push(data); const x = Q[data.id];
      if (OLDSRV && data.op === 'actQ') return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'פעולה לא מוכרת', details: { reason: 'bad-op' } } }) });
      if (data.op === 'actQ') { // כמו בשרת אחרי סבב 1: רק פתוחים ב-items; מצב של ids ב-known / gone; may לפי סוג המכשיר
        const ids = Array.isArray(data.ids) ? data.ids : [];
        return ok({ on: true, items: Object.entries(Q).filter(([, v]) => PEND.includes(v.st)).map(([k, v]) => out(k, v, data.dev)), known: ids.filter((k) => Q[k] && !PEND.includes(Q[k].st)).map((k) => out(k, Q[k], data.dev)), gone: ids.filter((k) => !Q[k]), may: data.k === 'and' || (data.k === 'web' && !HOME) });
      }
      if (data.op === 'actClaim' && HOME && data.k === 'web' && x && x.st === 'new') return ok({ id: data.id, home: true });
      if (data.op === 'actClaim') { if (!x) return ok({ id: data.id, st: 'gone' }); if (x.st === 'cl' && x.stale && x.dev !== data.dev) { x.st = 'man'; x.why = 'rel'; x.stale = false; return ok({ id: data.id, st: 'man', why: 'rel' }); } if (x.st === 'new') { x.st = 'cl'; x.dev = data.dev; return ok({ id: data.id, claimed: true, item: out(data.id, x, data.dev) }); } if (x.st === 'cl' && x.dev === data.dev) return ok({ id: data.id, claimed: true, again: true, item: out(data.id, x, data.dev) }); if (x.st === 'cl') return ok({ id: data.id, taken: true }); if (x.st === 'ok') return ok({ id: data.id, already: true, mine: x.dev === data.dev }); return ok({ id: data.id, st: x.st }); }
      if (data.op === 'actFin') { if (failFin > 0) { failFin--; return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { status: 'UNAVAILABLE', message: 'offline' } }) }); } if (x && x.st === 'ok' && x.dev === data.dev) return ok({ id: data.id, st: 'ok', again: true }); if (!x || x.st !== 'cl' || x.dev !== data.dev) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'FAILED_PRECONDITION', message: 'not-mine' } }) }); x.st = 'ok'; x.tid = data.tid; return ok({ id: data.id, st: 'ok', auto: true }); }
      if (data.op === 'actMan') { if (x && (x.st === 'new' || (x.st === 'cl' && x.dev === data.dev))) { x.st = 'man'; x.why = data.why; } return ok({ id: data.id, st: x && x.st }); }
      if (data.op === 'actCancel') { if (x && (x.st === 'new' || x.st === 'man' || (x.st === 'cl' && x.stale))) { x.st = 'can'; return ok({ id: data.id, st: 'can', cancelled: true }); } if (x && x.st === 'cl') return ok({ id: data.id, absorbing: true, mine: x.dev === data.dev }); return ok({ id: data.id, st: x && x.st, absorbed: true, mine: !!x && x.dev === data.dev, tid: x && x.tid }); }
      if (data.op === 'jobList' || data.op === 'memList') return ok({ on: true, items: [] });
      return ok({});
    }
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : {});
  });
  const T = `[${W}] `;
  const nQ = () => calls.filter((c) => c.op === 'actQ').length;
  const cnt = (cid) => page.evaluate((c) => S.tx.filter((t) => t.id === c).length, cid);
  const cardT = (cid) => page.evaluate((c) => { const e = document.querySelector(`#secChat [data-card="${c}"]`) || document.querySelector(`[data-card="${c}"]`); return e ? { t: e.innerText, b: [...e.querySelectorAll('button')].map((x) => x.innerText), q: e.dataset.q } : null; }, cid);
  const ask1 = async (txt, cards) => { reply = { cards }; await page.evaluate(() => { if (!document.getElementById('sheet').hidden) sheetClose(); closeDlg(); go('sec'); window.__sec.tab = 'chat'; rerender(); }); await H.settle(page, 400); await page.fill('#secForm textarea', txt); await page.click('#secForm button[value=n]'); };

  await H.login(page, 'm@x.co'); await H.settle(page, 600);
  await page.evaluate(() => { if (!document.getElementById('sheet').hidden) sheetClose(); S.subs.push({ id: 'sX', cat: 'e_sup', name: 'ספק X' }); save(); localStorage.removeItem('lp-gactq:' + (SY.bizId || '') + '|' + SY.uid); });
  // בלי רמז – אין קריאה (דגל כבוי = כמו main). jobList מחזיר on:true רק במסך גיטי – לכן בודקים לפני
  await page.evaluate(() => { go('exp'); }); await H.settle(page, 400); await page.evaluate(() => { go('home'); }); await H.settle(page, 400);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await H.settle(page, 300);
  check(T + 'בלי רמז (הדגל לא נראה במכשיר) – אין קריאת actQ במעבר מסך / חזרה מרקע', nQ() === 0, nQ());
  check(T + 'sec-agent-act.js (7ב) נטען', await page.evaluate(() => !!window.__secActQf && typeof ACT.secQUndo === 'function'));

  // 1. תשובה עם כרטיס q – נקלט מיד, בלי לחיצה
  const C1 = { k: 'act', id: id(1), a: 'exp', f: { amt: 5000, cat: 'שונות', desc: 'מונית', note: 'לפגישה' }, q: true };
  const n0 = await page.evaluate(() => S.tx.length);
  await ask1('תרשמי הוצאה 50 על מונית', [C1]); await H.settle(page, 2500);
  const t1 = await page.evaluate((c) => S.tx.find((t) => t.id === c) || null, C1.id);
  check(T + 'נקלט מיד אחרי התשובה: רשומה אחת במזהה הקבוע, ₪50, שונות, תיאור והערה', (await cnt(C1.id)) === 1 && t1 && t1.amt === 50 && t1.cat === 'e_misc' && t1.desc === 'מונית' && t1.note === 'לפגישה' && t1.t === 'exp' && (await page.evaluate(() => S.tx.length)) === n0 + 1, t1);
  // מבנה זהה לרישום ידני: אותם שדות ש-readTx בונה מאותו טופס
  // הרישום הידני: readTx מהטופס + push + save() (save מוסיף ts/eu לרשומה חדשה), ואז מוחקים אותו
  const man = await page.evaluate(() => { const c = cat('e_misc'); const f = { amt: '50', date: today(), desc: 'מונית ידנית', note: 'לפגישה' }; const r = readTx(f, c, null, null); if (!r.t) return null; S.tx.push(r.t); save(); const k = Object.keys(S.tx.find((t) => t.id === r.t.id)).sort(); S.tx = S.tx.filter((t) => t.id !== r.t.id); save(); return k; });
  check(T + 'מבנה כמו רישום ידני (אותם שדות כמו readTx מהטופס)', t1 && JSON.stringify(Object.keys(t1).sort()) === JSON.stringify(man), { auto: t1 && Object.keys(t1).sort(), man });
  const seq = calls.map((c) => c.op).filter((o) => o.startsWith('act'));
  check(T + 'actQ → actClaim → actFin (בלי actAuto / actDone), תפיסה אחת', seq.indexOf('actClaim') > seq.indexOf('actQ') && seq.indexOf('actFin') > seq.indexOf('actClaim') && seq.filter((o) => o === 'actClaim').length === 1 && !seq.includes('actAuto') && !seq.includes('actDone'), seq);
  const k1 = await cardT(C1.id);
  check(T + 'הכרטיס: "נרשם לבד ✓", נכנס לרשימה, כפתור "בטל רישום"', k1 && /נרשם לבד ✓/.test(k1.t) && /נכנס לרשימת ההוצאות/.test(k1.t) && k1.b.join() === 'בטל רישום', k1);
  if (shots && W === 360) await page.screenshot({ path: path.join(shots, 'sec-actq-card-360.png') });
  await page.evaluate(() => go('exp')); await H.settle(page, 700);
  // מסך ההוצאות מציג סכום ומספר רישומים לכל קטגוריה; פרטי הקטגוריה – ברשימה שלה
  const misc = () => page.evaluate(() => { const m = /שונות\n(\d+) רישומים\n\u200f([\d.,]+)/.exec(document.body.innerText); return m ? { n: +m[1], sum: m[2] } : null; });
  const l1 = await misc();
  check(T + 'מופיע ברשימת ההוצאות (שונות: רישום אחד, ₪50)', l1 && l1.n === 1 && l1.sum === '50.00', l1);
  if (shots && W === 360) await page.screenshot({ path: path.join(shots, 'sec-actq-list-360.png') });

  // 2. קליטה שנייה – לא מכפילה: ריצה חוזרת, actFin שנכשל ואז הצליח, וטעינה מחדש של האפליקציה
  await page.evaluate(() => window.__secActQf.gqRun()); await H.settle(page, 800);
  check(T + 'ריצה חוזרת – עדיין רשומה אחת', (await cnt(C1.id)) === 1);
  const C2 = { k: 'act', id: id(2), a: 'exp', f: { amt: 2200, cat: 'שונות', desc: 'חניה' }, q: true };
  failFin = 1;
  await ask1('תרשמי 22 חניה', [C2]); await H.settle(page, 2500);
  check(T + 'actFin נכשל – נקלט פעם אחת, והתור נשאר "נתפס במכשיר הזה"', (await cnt(C2.id)) === 1 && Q[C2.id].st === 'cl', Q[C2.id]);
  await page.reload(); await H.settle(page, 3500);
  check(T + 'טעינה מחדש (פתיחת האפליקציה) – קליטה מיד: הסימון נשלח, בלי רשומה שנייה', (await cnt(C2.id)) === 1 && (await cnt(C1.id)) === 1 && Q[C2.id].st === 'ok', Q[C2.id]);

  // 3. רישום שנעשה בזמן שהאפליקציה פתוחה (טאב / מכשיר אחר) – מופיע ברשימה בלי רענון
  await page.evaluate(() => { go('exp'); window.__secActQ.ms = 1500; }); await H.settle(page, 500);
  const C3 = id(3); Q[C3] = { a: 'exp', f: { amt: 3300, cat: 'שונות', desc: 'דמי משלוח מטאב אחר' }, st: 'new', t: Date.now() };
  await page.waitForTimeout(7000);
  const live = Object.assign({ v: await page.evaluate(() => cur().v) }, await misc());
  check(T + 'נוצר בזמן שהאפליקציה פתוחה – מופיע ברשימה בלי רענון ובלי מעבר מסך (שונות: 3 רישומים, ₪105)', live.v === 'exp' && live.n === 3 && live.sum === '105.00' && (await cnt(C3)) === 1, live);
  await page.evaluate(() => { window.__secActQ.ms = 30000; });
  // מעבר למסך הדוחות – בדיקה
  const q0 = nQ(); await page.waitForTimeout(5200); await page.evaluate(() => go('rep')); await H.settle(page, 800);
  check(T + 'מעבר למסך הדוחות – בדיקת התור', nQ() > q0, { before: q0, after: nQ() });
  // שני "מכשירים": התור כבר נתפס במכשיר אחר → לא נקלט כאן
  const C4 = id(4); Q[C4] = { a: 'exp', f: { amt: 4400, cat: 'שונות', desc: 'אחר' }, st: 'cl', dev: 'dOTHER00001', t: Date.now() };
  await page.evaluate(() => window.__secActQf.gqRun()); await H.settle(page, 800);
  check(T + 'נתפס במכשיר אחר – לא נקלט כאן', (await cnt(C4)) === 0);

  // 4. חסר פרט: ספק עם חשבונית חובה, בלי מספר חשבונית → actMan, כרטיס "חסר פרט"
  const C5 = { k: 'act', id: id(5), a: 'exp', f: { amt: 12000, sup: 'ספק X' }, q: true };
  const nb = await page.evaluate(() => S.tx.length);
  await ask1('תרשמי 120 לספק X', [C5]); await H.settle(page, 2500);
  const k5 = await cardT(C5.id), m5 = calls.filter((c) => c.op === 'actMan' && c.id === C5.id);
  check(T + 'חסר מספר חשבונית – לא נקלט, actMan(req), כרטיס "נרשם – חסר פרט" עם "פתח טופס"', (await page.evaluate(() => S.tx.length)) === nb && m5.length === 1 && m5[0].why === 'req' && k5 && /חסר פרט/.test(k5.t) && k5.b.includes('פתח טופס'), { m5, k5 });
  if (shots && W === 360) await page.screenshot({ path: path.join(shots, 'sec-actq-man-360.png') });

  // 5. "בטל רישום" לפני קליטה (הטופס פתוח – הקליטה מחכה) → בוטל ולא נקלט
  const C6 = { k: 'act', id: id(6), a: 'exp', f: { amt: 600, cat: 'שונות', desc: 'קפה' }, q: true };
  await ask1('תרשמי 6 קפה', [C6]);
  await page.evaluate(() => openAdd({ type: 'exp', cat: 'e_misc' })); await H.settle(page, 1500); // טופס פתוח – הקליטה ממתינה
  await page.evaluate(() => sheetClose()); await page.evaluate(() => ACT.secQUndo({ dataset: { id: 'ac6666666666666666' } })); await H.settle(page, 800);
  await page.evaluate(() => window.__secActQf.gqRun()); await H.settle(page, 800);
  check(T + '"בטל רישום" לפני קליטה – actCancel, התור "בוטל", אין רשומה', Q[C6.id].st === 'can' && (await cnt(C6.id)) === 0 && calls.some((c) => c.op === 'actCancel' && c.id === C6.id), Q[C6.id]);
  await page.evaluate(() => { go('sec'); window.__sec.tab = 'chat'; rerender(); }); await H.settle(page, 400);
  // 6. "בטל רישום" אחרי קליטה → פרטי הרשומה עם כפתור המחיקה הקיים
  await page.evaluate((c) => ACT.secQUndo({ dataset: { id: c } }), C1.id); await H.settle(page, 600);
  const dlg = await page.evaluate(() => { const d = document.getElementById('dlg'); return d && d.open ? { t: d.innerText.slice(0, 200), del: !!d.querySelector('[data-a*="del" i],[data-a*="Del"]') } : null; });
  check(T + '"בטל רישום" אחרי קליטה – נפתחים פרטי הרשומה עם מחיקה', dlg && /50/.test(dlg.t) && dlg.del, dlg);
  await page.evaluate(() => closeDlg()); await H.settle(page, 200);

  // ---------- תיקוני סבב 1 ----------
  check(T + 'ליקוי 4: כל secChat נשלח עם aq:1 (האפליקציה מכירה את התור)', chats.length >= 4 && chats.every((d) => d.aq === 1), chats.map((d) => d.aq));
  const qs = calls.filter((c) => c.op === 'actQ');
  check(T + 'ליקוי 6: actQ נשלח עם סוג המכשיר (web בדפדפן); purge רק פעם אחת בכל פתיחה', qs.every((c) => c.k === 'web') && qs.filter((c) => c.purge === true).length === 2, qs.map((c) => (c.purge ? 'P' : '.') + c.k).join(''));
  // ליקוי 2: כרטיסים ישנים (8 ימים) – בוטל (qst בכרטיס, הרשומה כבר נמחקה), ובלי qst (נמחקה) – בלי לולאת קליטה
  const OLD = Date.now() - 8 * 864e5, C8 = id(8), C9 = id(9);
  hist.unshift({ id: 'a0', t: OLD, role: 'a', text: 'נרשם.', mode: 'ok', cards: [{ k: 'act', id: C8, a: 'exp', f: { amt: 800, cat: 'שונות' }, q: true, qst: 'can' }, { k: 'act', id: C9, a: 'exp', f: { amt: 900, cat: 'שונות' }, q: true }] });
  // ליקוי 5: תפיסה תקועה של מכשיר אחר (יותר מ-24 שעות)
  const C7 = { k: 'act', id: id(7), a: 'exp', f: { amt: 700, cat: 'שונות', desc: 'תקוע' }, q: true };
  Q[C7.id] = { a: 'exp', f: C7.f, st: 'cl', dev: 'dOTHER00001', stale: true, t: OLD };
  // סבב 2, ליקוי 2: תפיסה תקועה של המכשיר הזה עצמו – לא "תקוע – מכשיר אחר", בלי ביטול
  const C14 = { k: 'act', id: 'ac' + 'e'.repeat(16), a: 'exp', f: { amt: 1400, cat: 'שונות', desc: 'שלי' }, q: true };
  Q[C14.id] = { a: 'exp', f: C14.f, st: 'cl', dev: await page.evaluate(() => localStorage.getItem('lp-secdev')), stale: true, t: OLD };
  hist.push({ id: 'a99', t: Date.now() - 2 * 864e5, role: 'a', text: 'נרשם.', mode: 'ok', cards: [C7, C14] });
  HOME = true; // הדפדפן לא קולט (may:false) – כך רואים את "תקוע" כמו במכשיר שאינו קולט, ואת התפיסה של המכשיר עצמו בלי שתיקלט
  await page.reload(); await H.settle(page, 3000);
  await page.evaluate(() => { if (!document.getElementById('sheet').hidden) sheetClose(); go('sec'); window.__sec.tab = 'chat'; rerender(); ACT.secTab({ dataset: { v: 'prev' } }); }); await H.settle(page, 1500); // כרטיסים ישנים – בלשונית "צ'אט קודם"
  const c0 = calls.length;
  await page.evaluate(() => { window.__secActQ.ms = 1500; }); await page.waitForTimeout(7000); await page.evaluate(() => { window.__secActQ.ms = 30000; });
  const k8 = await cardT(C8), k9 = await cardT(C9), late = calls.slice(c0);
  check(T + 'ליקוי 2: כרטיס ישן שבוטל – "בוטל" (מהכרטיס עצמו, גם כשהרשומה כבר לא בתור)', k8 && /בוטל/.test(k8.t) && !k8.b.length, k8);
  check(T + 'ליקוי 2 + סבב 2 הערה 2: כרטיס ישן שהרשומה שלו נמחקה – טקסט ברור, בלי "נכנס…" ובלי "בטל רישום"', k9 && /כבר לא בתור/.test(k9.t) && /לפרטים ראו את רשימת ההוצאות/.test(k9.t) && !/באפליקציה…/.test(k9.t) && !k9.b.length, k9);
  const k14 = await cardT(C14.id);
  check(T + 'סבב 2, ליקוי 2: תפיסה תקועה של המכשיר עצמו – "נכנס לרשימה…", לא "תקוע", בלי ביטול', k14 && /נכנס לרשימת ההוצאות באפליקציה…/.test(k14.t) && !/תקוע|מכשיר אחר/.test(k14.t.replace(C14.f.desc, '')) && !k14.b.length && k14.q === 'cl', k14);
  check(T + 'ליקוי 2: אין לולאת קליטה לכרטיסים ישנים – אין actClaim, והמזהים שלהם לא נשלחים שוב ושוב', !late.some((c) => c.op === 'actClaim' && [C8, C9].includes(c.id)) && late.filter((c) => c.op === 'actQ' && (c.ids || []).includes(C9)).length <= 1 && !late.some((c) => (c.ids || []).includes(C8)), late.map((c) => c.op + ':' + (c.ids || []).length));
  const k7 = await cardT(C7.id);
  check(T + 'ליקוי 5: תפיסה תקועה – "תקוע", לא נקלט כאן, אפשר לבטל', k7 && /תקוע/.test(k7.t) && k7.b.join() === 'בטל רישום' && (await cnt(C7.id)) === 0, k7);
  await page.click(`[data-card="${C7.id}"] [data-a="secQUndo"]`); await H.settle(page, 400);
  const k7b = await cardT(C7.id), can1 = calls.filter((c) => c.op === 'actCancel' && c.id === C7.id).length;
  await page.click(`[data-card="${C7.id}"] [data-a="secQUndo"]`); await H.settle(page, 800);
  check(T + 'ליקוי 5: ביטול של תקוע – לחיצה ראשונה מבקשת אישור, השנייה מבטלת', can1 === 0 && k7b && /לחצו שוב/.test(k7b.b.join()) && Q[C7.id].st === 'can' && /בוטל/.test((await cardT(C7.id)).t), { can1, k7b, st: Q[C7.id].st });
  HOME = false;
  // ליקוי 5: בטיפול במכשיר אחר (לא תקוע) – סטטוס נכון
  const C10 = { k: 'act', id: 'ac' + 'b'.repeat(16), a: 'exp', f: { amt: 1000, cat: 'שונות' }, q: true };
  Q[C10.id] = { a: 'exp', f: C10.f, st: 'cl', dev: 'dOTHER00001', t: Date.now() };
  reply = { cards: [] }; hist.push({ id: 'a100', t: Date.now(), role: 'a', text: 'נרשם.', mode: 'ok', cards: [C10] });
  await page.reload(); await H.settle(page, 3000); await page.evaluate(() => { if (!document.getElementById('sheet').hidden) sheetClose(); go('sec'); window.__sec.tab = 'chat'; rerender(); ACT.secTab({ dataset: { v: 'prev' } }); }); await H.settle(page, 2500);
  const k10 = await cardT(C10.id);
  check(T + 'ליקוי 5: נתפס במכשיר אחר – "בטיפול במכשיר אחר", עוד לא אושר שנקלט', k10 && /בטיפול במכשיר אחר/.test(k10.t) && /עוד לא אושר/.test(k10.t) && !/נקלט ברשימה במכשיר אחר/.test(k10.t), k10);
  // סבב 2, ליקוי 1: המסלול האמיתי – המכשיר הקולט (may:true) מבקש לשחרר תפיסה תקועה של מכשיר אחר → "חסר פרט" עם אזהרה ו"פתח טופס"
  const C13 = { k: 'act', id: 'ac' + 'f'.repeat(16), a: 'exp', f: { amt: 1300, cat: 'שונות', desc: 'שוחרר' }, q: true };
  Q[C13.id] = { a: 'exp', f: C13.f, st: 'cl', dev: 'dOTHER00001', stale: true, t: OLD };
  hist.push({ id: 'a101', t: Date.now() - 2 * 864e5, role: 'a', text: 'נרשם.', mode: 'ok', cards: [C13] });
  const c13 = calls.length;
  await page.reload(); await H.settle(page, 3000); await page.evaluate(() => { if (!document.getElementById('sheet').hidden) sheetClose(); go('sec'); window.__sec.tab = 'chat'; rerender(); ACT.secTab({ dataset: { v: 'prev' } }); }); await H.settle(page, 2500);
  const k13 = await cardT(C13.id), cl13 = calls.slice(c13).filter((c) => c.op === 'actClaim' && c.id === C13.id);
  check(T + 'סבב 2, ליקוי 1: תקוע של מכשיר אחר – המכשיר הקולט שולח actClaim, הרישום עובר ל"חסר פרט" (rel) עם אזהרה ו"פתח טופס", ולא נקלט לבד', cl13.length === 1 && cl13[0].k === 'web' && Q[C13.id].st === 'man' && Q[C13.id].why === 'rel' && (await cnt(C13.id)) === 0 && k13 && /חסר פרט/.test(k13.t) && /מכשיר אחר התחיל לקלוט/.test(k13.t) && k13.b.includes('פתח טופס'), { cl13, st: Q[C13.id], k13 });
  // ליקוי 6: למנהל יש Android פעיל – הדפדפן לא קולט ולא מסמן man
  HOME = true; const c6 = calls.length;
  const C11 = { k: 'act', id: 'ac' + 'c'.repeat(16), a: 'exp', f: { amt: 1100, cat: 'שונות', desc: 'בטלפון' }, q: true };
  await ask1('תרשמי 11', [C11]); await H.settle(page, 3000);
  const k11 = await cardT(C11.id), a6 = calls.slice(c6).map((c) => c.op);
  check(T + 'ליקוי 6: Android פעיל – הדפדפן לא קולט (אין actClaim / actMan), הכרטיס: ייקלט באפליקציה בטלפון', (await cnt(C11.id)) === 0 && !a6.includes('actClaim') && !a6.includes('actMan') && Q[C11.id].st === 'new' && k11 && /בטלפון Android/.test(k11.t), { a6, k11 });
  HOME = false;
  // הערה 3: זיכוי (סכום שלילי) – לא נקלט לבד, עובר לטופס (שם רצה התאמת הזיכוי)
  const C12 = { k: 'act', id: 'ac' + 'd'.repeat(16), a: 'exp', f: { amt: -5000, sup: 'ספק X' }, q: true };
  await ask1('זיכוי 50 מספק X', [C12]); await H.settle(page, 3000);
  const m12 = calls.filter((c) => c.op === 'actMan' && c.id === C12.id);
  check(T + 'הערה 3: זיכוי – actMan(credit), לא נקלט לבד', (await cnt(C12.id)) === 0 && m12.length === 1 && m12[0].why === 'credit', m12);
  // ליקוי 4 (סדר עדכון): APK חדש מול שרת ישן – actQ נדחה (bad-op, ושם כל קריאה נספרת במונה) → המכשיר מפסיק לבדוק עד הפתיחה הבאה
  OLDSRV = true; const o0 = nQ(); await page.reload(); await H.settle(page, 3000);
  await page.evaluate(() => { window.__secActQ.ms = 1500; go('exp'); }); await page.waitForTimeout(7000); await page.evaluate(() => { go('rep'); }); await H.settle(page, 600);
  check(T + 'ליקוי 4: שרת ישן (bad-op) – קריאת actQ אחת ואז הפסקה', nQ() - o0 === 1, nQ() - o0);
  OLDSRV = false;

  const lay = await page.evaluate(() => ({ dir: document.documentElement.dir || document.body.dir || getComputedStyle(document.body).direction, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  check(T + 'RTL, בלי גלילה לרוחב', lay.dir === 'rtl' && lay.sw <= lay.cw + 1, lay);
  check(T + 'בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
}

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  await run(browser, www, shots, 360);
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
