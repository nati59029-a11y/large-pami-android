'use strict';
// גיטי – מכירות כספית (getCxSales, lib/sec-agent-cx.js, 8.12.2026): בדיקות יחידה בלי אמולטור. כל הנתונים מומצאים.
// מה מוצע לכל תפקיד, הרשימה הסגורה לעובד (cxS), הערוץ החיצוני, תקופה, התאמת שם מוצר (טקסט חופשי, תקרות), ואין כתיבה למסד.
// וגם ג': מנהל־על לא מקבל "פנה למנהל המערכת" – הנוסחים וההנחיה.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FN = path.join(__dirname, '..', 'functions');
const CX = require('../functions/lib/sec-agent-cx');
const STF = require('../functions/lib/sec-agent-staff');
const EXT = require('../functions/lib/sec-agent-ext');
const ST = require('../functions/lib/sec-tools');
const SS = require('../functions/lib/sec-staff');
const AGM = require('../functions/lib/sec-agent-tools');

const snap = (d) => ({ exists: true, get: (k) => d[k] });
const emp = (d, feat) => ({ role: 'employee', uid: 'e1', staff: snap(Object.assign({ active: true, perms: { ord: true } }, d)), biz: { features: feat || { orders: true, cxSales: true } } });
const ON = { orders: true, cxSales: true };

describe('getCxSales – מה מוצע', () => {
  it('מודול רשום, לפני data/web, וההצהרה כוללת מוצר/קטגוריה/קופה/תקופה', () => {
    const i = AGM.indexOf(CX);
    assert.ok(i >= 0 && i < AGM.indexOf(require('../functions/lib/sec-agent-data')));
    const P = CX.DECL.getCxSales.parameters.properties;
    for (const k of ['product', 'category', 'register', 'from', 'to', 'days']) assert.ok(P[k], k);
  });
  it('מנהל: רק כשהדגל דלוק, התוספות cxSales + orders, ובלי הגבלת סניפים', () => {
    assert.deepEqual(CX.namesFor({ agent: true, feat: ON }), ['getCxSales']);
    assert.deepEqual(CX.namesFor({ agent: false, feat: ON }), []);
    assert.deepEqual(CX.namesFor({ agent: true, feat: { orders: true } }), [], 'התוספת כבויה');
    assert.deepEqual(CX.namesFor({ agent: true, feat: { cxSales: true } }), [], 'בלי orders – גם המסך חסום (O.who)');
    assert.deepEqual(CX.namesFor({ agent: true, feat: ON, brLimited: true }), [], 'מנהל עם הגבלת סניפים');
    assert.ok(ST.toolsFor('app', { agent: true, feat: ON }).includes('getCxSales'));
    assert.ok(!ST.toolsFor('app', { agent: true, feat: ON, brLimited: true }).includes('getCxSales'));
    assert.ok(!ST.toolsFor('app', { feat: ON }).includes('getCxSales'), 'דגל כבוי = כמו קודם');
  });
  it('עובד: רק עם cxS === true, הרשאת ord, שתי התוספות ובלי הגבלת סניפים', () => {
    const ok = STF.staffOf(emp({ cxS: true }), false);
    assert.ok(ok.tools.includes('getCxSales'));
    assert.deepEqual(CX.namesFor({ agent: true, feat: ON, staff: ok }), ['getCxSales']);
    assert.ok(ST.toolsFor('app', { agent: true, feat: ON, staff: ok }).includes('getCxSales'));
    for (const [why, w] of [['בלי cxS', emp({})], ['cxS לא true', emp({ cxS: 'true' })], ['בלי ord', emp({ cxS: true, perms: { ord: false } })],
      ['התוספת כבויה', emp({ cxS: true }, { orders: true })], ['בלי orders', emp({ cxS: true }, { cxSales: true })], ['הגבלת סניפים', emp({ cxS: true, br: ['b1'] })]]) {
      const s = STF.staffOf(w, false);
      assert.ok(!s.tools.includes('getCxSales'), why);
      assert.ok(!ST.toolsFor('app', { agent: true, feat: w.biz.features, staff: s }).includes('getCxSales'), why);
    }
  });
  it('ערוץ חיצוני: ברשימה הסגורה, ורק לעובד שמותר לו', () => {
    assert.ok(EXT.EXT.includes('getCxSales') && Object.isFrozen(EXT.EXT));
    assert.ok(EXT.toolsExt(STF.staffOf(emp({ cxS: true }), false)).includes('getCxSales'));
    assert.ok(!EXT.toolsExt(STF.staffOf(emp({}), false)).includes('getCxSales'));
    assert.ok(EXT.MONEY.test('revenue'), 'scrub מוחק revenue גם אם היה מגיע');
    assert.match(EXT.PROMPT_EXT, /getCxSales/);
  });
});

describe('getCxSales – ביצוע בלי הרשאה (לפני כל קריאה למסד)', () => {
  it('דגל כבוי / עובד שלא ברשימה / מנהל מוגבל סניפים / בלי משתמש – not-available', async () => {
    assert.equal((await CX.run('getCxSales', {}, { agent: false, who: { uid: 'm' } })).error, 'not-available');
    assert.equal((await CX.run('getCxSales', {}, { agent: true, staff: STF.staffOf(emp({}), false), who: { uid: 'e1' } })).error, 'not-available');
    const b = await CX.run('getCxSales', {}, { agent: true, brLimited: true, who: { uid: 'm' } });
    assert.equal(b.error, 'not-available'); assert.equal(b.reason, 'branch-limited');
    assert.equal((await CX.run('getCxSales', {}, { agent: true, who: {} })).error, 'not-available');
    assert.equal((await ST.runTool('getCxSales', {}, { agent: true, staff: STF.staffOf(emp({}), false), who: { uid: 'e1' }, now: Date.now() })).error, 'not-available');
  });
  it('תקופה לא תקינה – שגיאה בלי קריאה', async () => {
    const r = await CX.run('getCxSales', { from: '2026-13-01' }, { agent: true, who: { uid: 'm' }, now: Date.now() });
    assert.equal(r.error, 'bad-range');
  });
});

describe('getCxSales – תקופה', () => {
  const NOW = Date.UTC(2026, 11, 8, 10); // 8.12.2026 12:00 בישראל
  it('days=14 – שבועיים כולל היום; ברירת מחדל 30 יום; עתיד נחתך להיום; עד 366', () => {
    assert.deepEqual(CX.periodOf({ days: 14 }, NOW), { from: '2026-11-25', to: '2026-12-08', def: false });
    const d = CX.periodOf({}, NOW); assert.equal(d.from, '2026-11-09'); assert.equal(d.def, true);
    assert.equal(CX.periodOf({ from: '2026-12-01', to: '2027-01-01' }, NOW).to, '2026-12-08');
    assert.equal(CX.periodOf({ from: '2025-01-01', to: '2026-12-08' }, NOW).error, 'bad-range');
    assert.equal(CX.periodOf({ from: '2026-12-09' }, NOW).error, 'bad-range');
    assert.equal(CX.periodOf({ from: '2026-02-30' }, NOW).error, 'bad-range');
    assert.equal(CX.periodOf({ days: 9999 }, NOW).from, '2025-12-08');
  });
});

describe('getCxSales – התאמת שם מוצר (טקסט חופשי)', () => {
  const items = [{ c: '300001', n: 'נייר סופג חתוך', q: 5 }, { c: '300002', n: 'נייר סופג גליל', q: 9 }, { c: '300003', n: 'מגבונים', q: 1 }, { c: '300004', n: 'נייר סופג', q: 2 }];
  it('שם מדויק – מוצר אחד (ועוד דומים לידיעה); חלק משם שמתאים לכמה – many; לא נמצא – none', () => {
    const a = CX.findProduct(items, 'נייר סופג חתוך'); assert.equal(a.one.c, '300001');
    const b = CX.findProduct(items, 'נייר סופג'); assert.equal(b.one.c, '300004'); assert.equal(b.also.length, 2);
    assert.equal(CX.findProduct(items, 'סופג').many.length, 3);
    assert.equal(CX.findProduct(items, 'חתוך סופג').one.c, '300001', 'כל המילים בכל סדר');
    const n = CX.findProduct(items, 'שקיות זבל'); assert.equal(n.none, true);
    assert.equal(CX.findProduct(items, '300003').one.c, '300003', 'קוד פריט');
  });
  it('תווים מיוחדים ותווי בקרה לא שוברים: נוקו וקוצרו; תווי regex הם טקסט רגיל', () => {
    assert.equal(CX.clean('a\u0000b‮c' + 'x'.repeat(200)).length, 60);
    assert.doesNotMatch(CX.clean('נייר‮ סופג'), /[‮]/);
    assert.equal(CX.findProduct(items, '.*').none, true);
    assert.equal(CX.findProduct(items, '(((').none, true);
  });
  it('אין במודול שום כתיבה למסד ושום שאילתה שנבנית מהשאלה', () => {
    const src = fs.readFileSync(path.join(FN, 'lib', 'sec-agent-cx.js'), 'utf8').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(src, /\.(update|create|commit|runTransaction|batch|where|collection|doc|getAll|delete)\(|tdb\(|getFirestore/); // Map.set / Set.add בזיכרון בלבד
    assert.ok(CX.CAND_MAX <= 10 && CX.LIST_MAX <= 20);
  });
});

describe('ב׳ – המדריך', () => {
  it('getAppHelp מוצא את הסעיף "מכירות כספית" עם המסך, הדוח ומה גיטי עונה', () => {
    const r = ST.appHelp('איך רואים כמה נמכר במכירות כספית ואיך מביאים דוח מכירות לפריטים');
    const s = (r.sections || []).find((x) => /מכירות כספית/.test(x.title));
    assert.ok(s, JSON.stringify(r).slice(0, 300));
    assert.match(s.text, /עוד ← "מכירות כספית"/); assert.match(s.text, /סנכרון כספית/); assert.match(s.text, /חלקי – עד השעה/); assert.match(s.text, /גיטי יודעת לענות/);
  });
});

describe('המדריך – הגרלה לדפי משוב (27.12.2026)', () => {
  for (const q of ['איפה אני עושה הגרלה לדפי משוב באפליקציה?', 'איך מגרילים זוכה', 'הגרלה', 'זוכה השבוע']) {
    it('getAppHelp מוצא את ההגרלה ראשונה: ' + q, () => {
      const r = ST.appHelp(q);
      assert.ok(r.sections && /הגרלה לדפי משוב/.test(r.sections[0].title), JSON.stringify(r).slice(0, 300));
      assert.match(r.sections[0].text, /"שלוחות הקו" ← "זוכה השבוע"/);
    });
  }
});

describe('ג׳ – מנהל־על ובקשה לתכונה שלא קיימת', () => {
  it('הנוסחים למנהל־על: רישום בתור הבקשות שלו, בלי הפניה למנהל המערכת / לנתי', () => {
    for (const t of [SS.NOEX_SA, SS.NOEX_SENT_SA]) { assert.doesNotMatch(t, /מנהל המערכת|לנתי|למפתח/); }
    assert.match(SS.NOEX_SA, /בתור הבקשות שלך/); assert.match(SS.NOEX_SENT_SA, /רשמתי/);
    assert.match(SS.SA_NOTE, /noFeature/); assert.match(SS.SA_NOTE, /אל תפני אותו "למנהל המערכת"/);
    assert.match(SS.NOEX, /לנתי/, 'למנהל רגיל – הנוסח הקיים לא השתנה');
  });
  it('getAppHelp בלי סעיף מתאים: למנהל־על – בלי "להפנות למנהל המערכת"; למנהל רגיל – כמו קודם', async () => {
    const q = { question: 'זזזזזזז קקקקקקק' };
    const sa = await ST.runTool('getAppHelp', q, { now: Date.now(), who: { uid: 'sa', superadmin: true } });
    const m = await ST.runTool('getAppHelp', q, { now: Date.now(), who: { uid: 'm', superadmin: false } });
    assert.equal(sa.found, 0); assert.doesNotMatch(sa.note, /להפנות למנהל המערכת/); assert.match(sa.note, /noFeature/);
    assert.equal(m.found, 0); assert.match(m.note, /להפנות למנהל המערכת/);
  });
});
