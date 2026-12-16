'use strict';
// 16.12.2026: כל כפתור "שיתוף" באפליקציה (אנדרואיד) פותח את חלון השיתוף (Share.share) ולא "שמירה בשם" (SaveFile.save).
// הרצה: node firebase/tests/share-sheet.e2e.js   (צריך playwright; CHROME = נתיב לדפדפן; APP_INDEX = index.html אחר לבדיקה)
const { chromium } = require('playwright');
const path = require('node:path');
const URL = 'file://' + (process.env.APP_INDEX || path.join(__dirname, '../../app-source/www/index.html'));
(async () => {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const page = await browser.newPage({ viewport: { width: 800, height: 1280 }, locale: 'he-IL' });
  await page.goto(URL);
  await page.waitForFunction(() => typeof viewImg === 'function' && !!window.PayOut && !!document.head.textContent.includes('#viewer .vzw'));
  const R = await page.evaluate(async () => {
    const calls = []; let cancel = false;
    const P = {
      Filesystem: { writeFile: async (o) => { calls.push(['write', o.path, o.data.length]); return { uri: 'file:///cache/' + o.path }; } },
      Share: { share: async (o) => { calls.push(['share', o.url || (o.files || []).join() || o.text]); if (cancel) throw new Error('Share canceled'); return {}; } },
      SaveFile: { save: async (o) => { calls.push(['save', o.filename]); return {}; }, gallery: async (o) => { calls.push(['gallery', o.filename]); return {}; } },
    };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: P };
    const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 20, 20);
    const jpg = c.toDataURL('image/jpeg'), pdf = 'data:application/pdf;base64,' + btoa(String.fromCharCode(...mkPdf([jpg])));
    if (!S) S = ensure(defaults());
    const id = 'tst1', t = { id, file: 'ftst1', date: today(), cat: 'e_sup', amt: 1, inv: '785913' };
    S.tx.push(t);
    const res = [];
    const go = async (name, want, f) => { calls.length = 0; let err = ''; try { await f(); } catch (e) { err = String(e); } await new Promise((r) => setTimeout(r, 400)); const k = calls.map((x) => x[0]).filter((x) => x !== 'write'); res.push({ name, ok: k.length === 1 && k[0] === want, got: JSON.stringify(calls) + err }); };
    const btn = (a, d) => { const b = document.createElement('button'); b.dataset.a = a; Object.assign(b.dataset, d || {}); return b; };
    const view = async (du) => { const v = document.getElementById('viewer'); if (v) v.remove(); await viewImg(null, 'LargePami_doc', du); await new Promise((r) => setTimeout(r, 300)); };
    for (const [n, du] of [['תמונה', jpg], ['כמה עמודים', 'PAGES:' + JSON.stringify([jpg, jpg])], ['PDF', pdf]]) {
      await fput(t.file, du);
      await go('שורה ברשימה: ' + n, 'share', () => ACT.fileShare(btn('fileShare', { id })));
      await go('כפתור מסמך (dxShare): ' + n, 'share', () => ACT.dxShare(btn('dxShare', { f: t.file, n: id })));
      await view(du);
      await go('מתוך המסמך: ' + n, 'share', () => document.querySelector('#viewer [data-a="vwShare"]').click());
      if (n === 'תמונה') await go('מתוך המסמך: שמירה בגלריה', 'gallery', () => document.querySelector('#viewer [data-a="vwGal"]').click());
      if (n === 'PDF') await go('מתוך המסמך: שמירה במכשיר', 'save', () => document.querySelector('#viewer [data-a="vwSave"]').click());
    }
    await go('הורדה נשארת שמירה', 'save', () => ACT.fileDl(btn('fileDl', { id })));
    INVX = { basis: 'inv', mode: 'range', from: t.date, to: t.date, fmt: 'zip', per: 10 };
    await go('ייצוא חשבוניות: שיתוף ZIP', 'share', () => ACT.invxGo(btn('invxGo', { m: 'share' })));
    await go('ייצוא חשבוניות: הורדת ZIP', 'save', () => ACT.invxGo(btn('invxGo', { m: 'dl' })));
    await go('גיבוי: שיתוף', 'share', () => bkSave('share'));
    await go('גיבוי: שמירה במכשיר', 'save', () => bkSave('device'));
    const lb = S.lastBackup = 'x'; cancel = true; await go('גיבוי: שיתוף שבוטל', 'share', () => bkSave('share')); cancel = false;
    res.push({ name: 'גיבוי שבוטל לא נרשם כגיבוי', ok: S.lastBackup === lb, got: String(S.lastBackup) });
    Object.assign(SY, { role: 'admin', refresh: 'x', mg: undefined });
    const emp = { id: 'sEmp', cat: 'e_sal', name: 'עובד בדיקה', pay: { mode: 'hr', rate: 4000, slip: true } }; S.subs.push(emp);
    for (const o of ['pdf', 'xlsx']) await go('שכר: פירוט לעובד ' + o, 'share', () => PayOut.empReport(emp, today().slice(0, 7), o));
    S.subs.push({ id: 'sSup', cat: 'e_sup', name: 'ספק בדיקה' });
    ACT.rep(btn('rep', { s: 'sub:sSup' }));
    res.push({ name: '"דוח / PDF" בכרטיס ספק פותח את דוח הספק', ok: cur().v === 'rep' && /ספק בדיקה/.test(V.rep().s || ''), got: JSON.stringify(V.rep()).slice(0, 150) });
    res.push({ name: 'דוחות ההזמנות – מסך נפרד', ok: typeof V.orep === 'function' && V.orep().t === 'דוחות', got: '' });
    for (const a of ['repPdf', 'repXls']) await go('דוחות: ' + a, 'share', () => ACT[a](btn(a)));
    for (const a of ['ledPdf', 'ledXls']) await go('כרטסת ספק: ' + a, 'share', () => ACT[a](btn(a, { id: 'sSup' })));
    await go('קובץ דוגמה לייבוא נשאר שמירה', 'save', () => ACT.impTpl());
    for (const [n, h] of [['דוחות', V.rep().h], ['כרטסת', V.ledger && V.ledger('sSup').h]]) res.push({ name: 'שמות הכפתורים: ' + n, ok: /שיתוף PDF/.test(h) && /שיתוף אקסל/.test(h), got: String(h).slice(0, 150) });
    Capacitor.isNativePlatform = () => false;
    res.push({ name: 'במחשב השם נשאר PDF', ok: shLb('PDF') === 'PDF', got: shLb('PDF') });
    return res;
  });
  let bad = 0; for (const r of R) { if (!r.ok) bad++; console.log((r.ok ? '✓ ' : '✗ ') + r.name + (r.ok ? '' : '  ' + r.got.slice(0, 200))); }
  await browser.close(); console.log(bad ? bad + ' נכשלו' : 'הכול עבר'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
