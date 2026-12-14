'use strict';
// האתר כבוי בגרסה הרגילה (13.12.2026, מיזוג יישור האתר ל-main): בדיקה סטטית מהירה, בלי אמולטור ובלי דפדפן.
//   מסכי האתר ("קטלוג באתר החנות" – ox-site.js, "מחיר באתר" בעריכת מוצר – orders-staff.js, הצעות קישור, שגיאות siteerr)
//   וקריאות השרת שלהם מוצגים/נקראים רק כש-window.lpSiteOn() (index.html) מחזיר true: בנייה עם SITE_BACKEND=test או אמולטור.
// שימוש: node --test tests/site-off.unit.test.js
//   SITE_OFF_WWW=<תיקיית www> – ברירת מחדל ../app-source/www. בבנייה (main.yml) רץ על app/www אחרי prepare.js,
//   ושם גם מוודא שהקובץ שנכתב בבנייה (orders/site-backend.js) כבוי.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const WWW = path.resolve(process.env.SITE_OFF_WWW || path.join(__dirname, '..', '..', 'app-source', 'www'));
const rd = (f) => fs.readFileSync(path.join(WWW, f), 'utf8');
const IDX = rd('index.html');
const SITE_FNS = ['siteCfgGet', 'setSiteCfg', 'siteCatSyncNow', 'siteLinkDecide', 'setWebPrice', 'siteOrdRetry'];

const m = IDX.match(/window\.lpSiteOn=(\(\)=>[^\n]+?);\n/);
const lpSiteOn = (projectId, emu, sb) => vm.runInNewContext('(' + m[1] + ')()', { FB: { projectId }, EMU: emu, window: { LP_SITE_BACKEND: sb } });
const sbOf = (src) => { const c = { window: {} }; vm.runInNewContext(src, c); return c.window.LP_SITE_BACKEND; };

describe('האתר כבוי בגרסה הרגילה', () => {
  it('index.html: המתג lpSiteOn קיים, כבוי בגרסה הרגילה ודולק רק בבדיקה/אמולטור', () => {
    assert.ok(m, 'חסר window.lpSiteOn=()=>... ב-index.html');
    assert.equal(lpSiteOn('largpeami', '', 'off'), false, 'גרסה רגילה');
    assert.equal(lpSiteOn('largpeami', '', 'emulator'), false, "SITE_BACKEND=emulator בטלפון");
    assert.equal(lpSiteOn('largpeami', '', 'test'), false, 'test מול הפרויקט האמיתי');
    assert.equal(lpSiteOn('largpeami', '', undefined), false, 'בלי site-backend.js');
    assert.equal(lpSiteOn('largpeami-test-f4691', '', 'test'), true, 'גרסת הבדיקה');
    assert.equal(lpSiteOn('demo-largpeami', '127.0.0.1', 'off'), true, 'אמולטור');
  });

  it('orders/site-backend.js כבוי (בגרסה הרגילה ובקוד שבמאגר)', () => {
    assert.equal(sbOf(rd('orders/site-backend.js')), 'off');
  });

  it('סדר הטעינה: site-backend.js והמתג לפני ox-site.js ו-orders-staff.js', () => {
    const at = (s) => { const i = IDX.indexOf(s); assert.ok(i >= 0, 'חסר ' + s); return i; };
    const sb = at('<script src="orders/site-backend.js"></script>'), sw = at('window.lpSiteOn=');
    for (const f of ['ox-site.js', 'orders-staff.js']) { const i = at('<script src="' + f + '"></script>'); assert.ok(sb < i && sw < i, f); }
  });

  // ox-site.js מורץ בפועל (vm) עם מתג כבוי: לא עוטף את מסך ההגדרות, לא רושם פעולות ולא קורא לשרת. ועם מתג דולק – כן (כדי שהבדיקה תהיה משמעותית)
  const runOx = (on) => {
    const calls = [], base = () => ({ h: '<form data-f="oxVatF"></form>' });
    const c = { V: { oxCfg: base }, ACT: {}, CHG: {}, INP: {}, isA: () => true, toast() {}, esc: String, cur: () => ({ v: 'oxCfg' }), rerender() {}, lpSiteOn: () => on, fnCall: (n) => { calls.push(n); return new Promise(() => {}); } };
    c.window = c;
    vm.runInNewContext(rd('ox-site.js'), c);
    const r = c.V.oxCfg();
    return { c, calls, wrapped: c.V.oxCfg !== base, r };
  };
  it('ox-site.js: מתג כבוי – בלי "קטלוג באתר החנות" ובלי קריאות לשרת', () => {
    const { c, calls, wrapped, r } = runOx(false);
    assert.equal(wrapped, false, 'V.oxCfg נעטף');
    assert.deepEqual([Object.keys(c.ACT), Object.keys(c.CHG), Object.keys(c.INP)], [[], [], []]);
    assert.deepEqual(calls, []);
    assert.ok(!/קטלוג באתר|oxSite/.test(r.h));
  });
  it('ox-site.js: מתג דולק – הכרטיס פעיל (כמו היום בגרסת הבדיקה)', () => {
    const { c, calls, wrapped } = runOx(true);
    assert.equal(wrapped, true);
    assert.ok(c.ACT.oxSiteSync && c.ACT.oxSiteRetry && c.ACT.oxSiteLinkOk);
    assert.deepEqual(calls, ['siteCfgGet']);
  });

  it('orders-staff.js: "מחיר באתר" מוצג, נטען ונשמר רק כשהמתג דולק', () => {
    const s = rd('orders-staff.js');
    assert.match(s, /const siteOn=\(\)=>typeof window\.lpSiteOn==='function'&&!!window\.lpSiteOn\(\);/);
    assert.equal((s.match(/id="oxWebP"/g) || []).length, 1);
    assert.match(s, /\$\{p&&siteOn\(\)\?`<div id="oxWebP"/, 'תיבת "מחיר באתר" בטופס המוצר בלי המתג');
    assert.match(s, /async function webPLoad\(id\)\{const p=prod\(id\);if\(!siteOn\(\)\|\|/, 'webPLoad בלי המתג');
    assert.match(s, /const webSet=async\(el,price\)=>\{const id=el\.dataset\.id,p=prod\(id\);if\(!siteOn\(\)\|\|/, 'webSet בלי המתג');
    assert.equal((s.match(/'setWebPrice'/g) || []).length, 1, 'setWebPrice נקרא רק מ-webSet');
  });

  it('קריאות השרת של האתר רק בקבצים המוגנים (ox-site.js, orders-staff.js)', () => {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (['vendor', 'pdfjs', 'fonts'].includes(e.name) ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
    const bad = [];
    for (const f of walk(WWW).filter((f) => /\.(js|html)$/.test(f))) {
      const rel = path.relative(WWW, f).split(path.sep).join('/'), t = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''); // בלי הערות
      for (const n of SITE_FNS) if (t.includes("'" + n + "'") || t.includes('"' + n + '"')) {
        const ok = rel === 'ox-site.js' || (rel === 'orders-staff.js' && n === 'setWebPrice');
        if (!ok) bad.push(rel + ':' + n);
      }
      if (rel !== 'ox-site.js' && t.includes('קטלוג באתר החנות')) bad.push(rel + ':קטלוג באתר החנות');
    }
    assert.deepEqual(bad, []);
  });
});
