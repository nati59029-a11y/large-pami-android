'use strict';
// גיטי – עוד נתונים מכספית (lib/sec-agent-cx2.js, 13.12.2026): שעות עובדים, חובות הקפה, מחיר ועלות, מבצעים. בדיקות יחידה בלי אמולטור – מסד מדומה. כל הנתונים מומצאים.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const T = require('../functions/lib/tenant');
const CX2 = require('../functions/lib/sec-agent-cx2');
const STF = require('../functions/lib/sec-agent-staff');
const ST = require('../functions/lib/sec-tools');
const AGM = require('../functions/lib/sec-agent-tools');

// מסד מדומה: data = { 'אוסף': { id: {...} } }
function fakeDb(data) {
  const snap = (id, d) => ({ id, exists: !!d, data: () => d, get: (k) => (d ? d[k] : undefined) });
  const coll = (name, filt) => ({
    where: (f, op, v) => coll(name, (x) => x[f] === v),
    select: () => coll(name, filt), limit: () => coll(name, filt), orderBy: () => coll(name, filt), startAfter: () => coll(name, () => false),
    get: async () => { const docs = Object.entries(data[name] || {}).filter(([, x]) => !filt || filt(x)).map(([id, x]) => snap(id, x)); return { docs, size: docs.length }; },
  });
  const doc = (p) => { const [c, id] = p.split('/'); return { id, get: async () => snap(id, (data[c] || {})[id]) }; };
  return { collection: (n) => coll(n), doc, getAll: async (...refs) => Promise.all(refs.filter((r) => r && r.get).map((r) => r.get())) };
}
let DB = null, tdb0;
before(() => { tdb0 = T.tdb; T.tdb = () => DB; });
after(() => { T.tdb = tdb0; });

const NOW = Date.parse('2026-12-13T10:00:00Z');
const MGR = { agent: true, now: NOW, who: { uid: 'm1' } };
const snap = (d) => ({ exists: true, get: (k) => d[k] });
const emp = (d) => ({ role: 'employee', uid: 'e1', staff: snap(Object.assign({ active: true, perms: {} }, d)), biz: { features: {} } });

const DATA = {
  cxHrs: {
    a: { m: '2026-12', br: 'סניף א', e: '1', nm: 'חני כהן', at: NOW - 3600e3, rows: [{ d: '2026-12-01', i: '08:00', o: '12:30', b: 30 }, { d: '2026-12-02', i: '22:00', o: '02:00', n: 1, b: 0 }, { d: '2026-12-03', i: '08:00', o: '' }] },
    b: { m: '2026-11', br: 'סניף א', e: '1', nm: 'חני כהן', at: NOW - 864e5 * 10, rows: [{ d: '2026-11-05', i: '09:00', o: '17:00', b: 0, t: 450 }] },
    c: { m: '2026-12', br: 'סניף ב', e: '2', nm: 'משה לוי', at: NOW, rows: [{ d: '2026-12-01', i: '07:00', o: '15:00', b: 0 }] },
  },
  shfcfg: { map: { m: { 'חני כהן': 'e1' } } },
  hkc: { 1: { xc: '1', st: 'ok', cust: 'c1', bal: 12550, day: '2026-12-12', at: NOW }, 2: { xc: '2', st: 'ok', cust: 'c2', bal: -1000, day: '2026-12-12' }, 3: { xc: '3', st: 'del', cust: 'c3', bal: 99999 }, 4: { xc: '4', st: 'chk', cust: 'c4', bal: 500, day: '2026-12-12' } },
  cust: { c1: { name: 'יוסי ישראלי', phone: '0500000000' }, c2: { name: 'דוד' }, c3: { name: 'נמחק' }, c4: { name: 'רחל' } },
  cxItem: { 100: { c: '100', n: 'חלה מתוקה', pr: { fb: 20 }, co: { fb: 12 }, at: NOW }, 101: { c: '101', n: 'חלה מלוחה', pr: { fb: 18 }, co: {} }, 102: { c: '102', n: 'עוגה ישנה', old: true, pr: { fb: 5 } } },
  promo: { p1: { n: '1+1 חלות', type: 'nForX', on: true, from: '2026-12-01', to: '2026-12-31', cx: 'ok' }, p2: { n: 'ישן', type: 'pct', on: true, from: '2026-01-01', to: '2026-02-01', cx: 'q' } },
};

describe('cx2 – מה מוצע', () => {
  it('מודול רשום מיד אחרי sec-agent-cx', () => {
    assert.equal(AGM.indexOf(CX2), AGM.indexOf(require('../functions/lib/sec-agent-cx')) + 1);
  });
  it('מנהל: כל הכלים רק עם הדגל ובלי הגבלת סניפים', () => {
    assert.deepEqual(CX2.namesFor({ agent: true }), ['getCxHours', 'getCxDebts', 'getCxItems', 'getCxPromos']);
    assert.deepEqual(CX2.namesFor({ agent: false }), []);
    assert.deepEqual(CX2.namesFor({ agent: true, brLimited: true }), []);
    const L = ST.toolsFor('app', { agent: true, feat: {} });
    for (const n of CX2.NAMES) assert.ok(L.includes(n), n);
    assert.ok(!ST.toolsFor('app', { feat: {} }).includes('getCxHours'), 'דגל כבוי');
  });
  it('עובד: רק getCxHours', () => {
    const s = STF.staffOf(emp({}), false);
    assert.ok(s.tools.includes('getCxHours'));
    assert.deepEqual(CX2.namesFor({ agent: true, staff: s }), ['getCxHours']);
    const L = ST.toolsFor('app', { agent: true, feat: {}, staff: s });
    assert.ok(L.includes('getCxHours') && !L.includes('getCxDebts') && !L.includes('getCxItems') && !L.includes('getCxPromos'));
  });
  it('אין כתיבה למסד בקובץ', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'functions', 'lib', 'sec-agent-cx2.js'), 'utf8');
    for (const w of ['.update(', '.delete(', '.create(', 'runTransaction', 'batch(', 'FieldValue']) assert.ok(!src.includes(w), w);
    // set / add רק על Map / Set בזיכרון – אין db / ref / doc לפניהם
    assert.ok(!/(db|ref|doc\([^)]*\)|tx|b)\.(set|add)\(/.test(src), 'כתיבה למסד');
    assert.ok(!/collection\([^)]*\)\.add\(/.test(src), 'הוספה לאוסף');
  });
});

describe('cx2 – שעות עובדים', () => {
  it('חישוב שורה כמו המסך (הפסקה, חוצה חצות, t, בלי יציאה)', () => {
    assert.equal(CX2.rowMin({ i: '08:00', o: '12:30', b: 30 }), 240);
    assert.equal(CX2.rowMin({ i: '22:00', o: '02:00', n: 1 }), 240);
    assert.equal(CX2.rowMin({ i: '09:00', o: '17:00', t: 450 }), 450);
    assert.equal(CX2.rowMin({ i: '08:00', o: '' }), 0);
  });
  it('מנהל: עובד אחד ב-3 חודשים אחרונים – סיכום לפי חודש ופירוט ימים', async () => {
    DB = fakeDb(DATA);
    const r = await CX2.run('getCxHours', { employee: 'חני', months: 3 }, MGR);
    assert.deepEqual(r.months, ['2026-10', '2026-11', '2026-12']);
    assert.equal(r.employee.employee, 'חני כהן');
    assert.equal(r.employee.totalHours, 15.5); // 240+240+450 דקות
    assert.equal(r.employee.daysWorked, 4);
    assert.deepEqual(r.employee.byMonth.map((x) => [x.month, x.hours]), [['2026-11', 7.5], ['2026-12', 8]]);
    assert.ok(r.employee.noExitNote);
    assert.equal(r.employee.byDay.length, 4);
  });
  it('מנהל: כל העובדים, ושם שלא קיים → ask', async () => {
    DB = fakeDb(DATA);
    const all = await CX2.run('getCxHours', {}, MGR);
    assert.equal(all.employees.length, 2);
    const no = await CX2.run('getCxHours', { employee: 'אברהם' }, MGR);
    assert.equal(no.ask, true);
  });
  it('עובד: רק השעות שלו, גם כשביקש עובד אחר; לא מקושר → not-available', async () => {
    DB = fakeDb(DATA);
    const s = STF.staffOf(emp({}), false);
    const r = await CX2.run('getCxHours', { employee: 'משה' }, { agent: true, now: NOW, who: { uid: 'e1' }, staff: s });
    assert.equal(r.employee.employee, 'חני כהן');
    assert.ok(!JSON.stringify(r).includes('משה'));
    const s2 = Object.freeze(Object.assign({}, s, { uid: 'e2' }));
    const r2 = await CX2.run('getCxHours', {}, { agent: true, now: NOW, who: { uid: 'e2' }, staff: s2 });
    assert.equal(r2.error, 'not-available');
  });
  it('שם כפול בכספית (שני מזהים באותו סניף): עובד → dup-name בלי שעות; מנהל – סימון dupName', async () => {
    const D2 = JSON.parse(JSON.stringify(DATA));
    D2.cxHrs.d = { m: '2026-12', br: 'סניף א', e: '9', nm: 'חני כהן', at: NOW, rows: [{ d: '2026-12-02', i: '08:00', o: '16:00', b: 0 }] };
    DB = fakeDb(D2);
    const s = STF.staffOf(emp({}), false);
    const r = await CX2.run('getCxHours', {}, { agent: true, now: NOW, who: { uid: 'e1' }, staff: s });
    assert.equal(r.reason, 'dup-name');
    assert.ok(!r.employee && !r.employees);
    const m = await CX2.run('getCxHours', { employee: 'חני' }, MGR);
    assert.ok(m.employee.dupName);
  });
  it('עובד לא מקבל את שאר הכלים גם כשהמודל מבקש', async () => {
    DB = fakeDb(DATA);
    const s = STF.staffOf(emp({}), false);
    for (const n of ['getCxDebts', 'getCxItems', 'getCxPromos']) assert.equal((await CX2.run(n, {}, { agent: true, now: NOW, who: { uid: 'e1' }, staff: s })).error, 'not-available', n);
  });
  it('חודש לא תקין / בעתיד', async () => {
    assert.equal((await CX2.run('getCxHours', { month: '2026-13' }, MGR)).error, 'bad-month');
    assert.equal((await CX2.run('getCxHours', { month: '2027-01' }, MGR)).error, 'bad-month');
  });
});

describe('cx2 – חובות, פריטים, מבצעים', () => {
  it('חובות: סיכום, בלי לקוח שנמחק, בלי טלפון', async () => {
    DB = fakeDb(DATA);
    const r = await CX2.run('getCxDebts', {}, MGR);
    assert.equal(r.totals.customers, 3);
    assert.equal(r.totals.totalDebt, 130.5);
    assert.equal(r.top[0].customer, 'יוסי ישראלי');
    assert.ok(!JSON.stringify(r).includes('0500000000') && !JSON.stringify(r).includes('נמחק'));
    const one = await CX2.run('getCxDebts', { customer: 'דוד' }, MGR);
    assert.equal(one.customer.balance, -10);
  });
  it('16.12: לקוח שיצא מהסנכרון (man) – היתרה מהאפליקציה, מסומן fromApp', async () => {
    const D = JSON.parse(JSON.stringify(DATA));
    D.hkc[5] = { xc: '5', st: 'man', cust: 'c5', bal: 100000, day: '2026-12-20', at: NOW + 1 };
    D.cust.c5 = { name: 'שרה', ar: { bal: 25000, open: 25000, cr: 0 } };
    D.hkc[6] = { xc: '6', st: 'man', cust: 'c6', bal: 5000 };
    D.cust.c6 = { name: 'לאה' };
    DB = fakeDb(D);
    const one = await CX2.run('getCxDebts', { customer: 'שרה' }, MGR);
    assert.equal(one.customer.balance, 250);
    assert.equal(one.customer.fromApp, true);
    assert.ok(!one.source.includes('2026-12-20'), 'תאריך של לקוח שיצא לא נחשב תאריך התמונה');
    assert.equal((await CX2.run('getCxDebts', { customer: 'לאה' }, MGR)).customer.balance, 0, 'בלי ar – 0, לא היתרה הישנה');
    const all = await CX2.run('getCxDebts', {}, MGR);
    assert.equal(all.totals.totalDebt, 380.5);
    assert.equal((await CX2.run('getCxDebts', { customer: 'דוד' }, MGR)).customer.fromApp, undefined, 'לקוח מסונכרן – בלי שינוי');
  });
  it('פריט: מחיר, עלות ורווח; שם דומה → ask; פריט ישן לא נכלל', async () => {
    DB = fakeDb(DATA);
    const r = await CX2.run('getCxItems', { product: 'חלה מתוקה' }, MGR);
    assert.deepEqual([r.item.price, r.item.costInclVat, r.item.grossMarginPct], [20, 12, 40]);
    assert.equal((await CX2.run('getCxItems', { product: 'חלה' }, MGR)).ask, true);
    assert.equal((await CX2.run('getCxItems', { product: '101' }, MGR)).item.costInclVat, null);
    assert.equal((await CX2.run('getCxItems', { product: 'עוגה ישנה' }, MGR)).ask, true);
  });
  it('מבצעים: פעילים היום ומצב ההעברה', async () => {
    DB = fakeDb(DATA);
    const r = await CX2.run('getCxPromos', { active: true }, MGR);
    assert.equal(r.count, 1);
    assert.equal(r.promos[0].caspit, 'הועבר לכספית');
  });
  it('שלב 3: מבצע מיובא מכספית (src:cx) – מוצג (ברירת מחדל: בכל המקומות), חוץ מכש-cxcfg/main.promoInAll === false', async () => {
    const cx = { n: 'מכספית', type: 'fixed', price: 500, on: true, src: 'cx', xid: '7', ro: false };
    DB = fakeDb(Object.assign({}, DATA, { promo: Object.assign({}, DATA.promo, { cx_7: cx }) }));
    assert.equal((await CX2.run('getCxPromos', { active: true }, MGR)).count, 2, 'ברירת מחדל – בכל המקומות');
    DB = fakeDb(Object.assign({}, DATA, { promo: Object.assign({}, DATA.promo, { cx_7: cx }), cxcfg: { main: { promoInAll: false } } }));
    assert.equal((await CX2.run('getCxPromos', { active: true }, MGR)).count, 1);
    DB = fakeDb(Object.assign({}, DATA, { promo: Object.assign({}, DATA.promo, { cx_7: cx }), cxcfg: { main: { promoInAll: true } } }));
    assert.equal((await CX2.run('getCxPromos', { active: true }, MGR)).count, 2, 'עם הדגל – גם המיובא');
  });
  it('מנהל עם הגבלת סניפים / ערוץ חיצוני / דגל כבוי → not-available', async () => {
    DB = fakeDb(DATA);
    assert.equal((await CX2.run('getCxDebts', {}, Object.assign({}, MGR, { brLimited: true }))).error, 'not-available');
    assert.equal((await CX2.run('getCxHours', {}, Object.assign({}, MGR, { ext: true }))).error, 'not-available');
    assert.equal((await CX2.run('getCxHours', {}, Object.assign({}, MGR, { agent: false }))).error, 'not-available');
  });
});
