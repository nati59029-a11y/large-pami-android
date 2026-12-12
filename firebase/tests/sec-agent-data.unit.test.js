'use strict';
// גיטי כסוכנת כללית – שלב 2 (2.12.2026): ניתוח חופשי (queryData) ומחשבון (calc). בדיקות יחידה בלי אמולטור.
// Firestore מדומה בזיכרון (רושם כל קריאה ואת ה-limit), ו-T.tdb מוחלף בזמן הבדיקה. חלק מ-test:multibiz:3.
process.env.FUNCTIONS_EMULATOR = 'true';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const T = require('../functions/lib/tenant');
const AD = require('../functions/lib/sec-agent-data');
const AGM = require('../functions/lib/sec-agent-tools');
const ST = require('../functions/lib/sec-tools');

// ---------- Firestore מדומה ----------
function fakeDb(cols) {
  const reads = [];
  function query(col, st) {
    const q = (o) => query(col, Object.assign({}, st, o));
    return {
      select: () => q({}),
      orderBy: (f, dir) => q({ ob: f, dir }),
      where: (f, op, v) => q({ w: (st.w || []).concat([[f, op, v]]) }),
      limit: (n) => q({ lim: n }),
      get: async () => {
        reads.push({ col, lim: st.lim, w: st.w || [] });
        let L = Object.entries(cols[col] || {}).map(([id, d]) => ({ id, d }));
        for (const [f, op, v] of st.w || []) L = L.filter((x) => (op === '>=' ? x.d[f] >= v : x.d[f] === v));
        if (st.ob) L.sort((a, b) => (st.dir === 'desc' ? b.d[st.ob] - a.d[st.ob] : a.d[st.ob] - b.d[st.ob]));
        L = L.slice(0, st.lim || 1e9);
        const docs = L.map((x) => ({ id: x.id, data: () => Object.assign({}, x.d), get: (k) => x.d[k] }));
        return { docs, size: docs.length };
      },
    };
  }
  return { reads, collection: (c) => query(c, {}) };
}
const at = (day) => Date.parse(day + 'T09:00:00Z');
const ORD = {
  o1: { at: at('2026-01-10'), status: 'done', total: 100, items: [{}, {}], cust: { name: 'משה', phone: '0501234567' }, byName: 'רחל', br: 'b1' },
  o2: { at: at('2026-01-20'), status: 'cancel', total: 50, cust: { name: 'דוד' } },
  o3: { at: at('2026-03-05'), status: 'done', total: 300, cust: { name: 'משה' } },
  o4: { at: at('2025-12-30'), status: 'done', total: 999 },
};
const FIN = { v: 1, at: at('2026-03-10'), months: { '2026-01': { inc: 1000, exp: 1200, own: 0, cats: [['קמח', 'e', 700], ['מכירות', 'i', 1000], ['זיכוי', 'e', -50]] }, '2026-02': { inc: 2000, exp: 500, own: 100, cats: [['קמח', 'e', 400]] } }, open: [['ספק א', '17', '2026-02-01', '2026-03-01', 300, 250]], sups: [], crs: [], late: { sum: 0, gross: 0, n: 0 }, cf: [], chk: [] };
const P_ALL = { agent: true, pay: true, feat: { orders: true, pos: true, tasks: true } };
const ctxOf = (o) => Object.assign({ agent: true, now: at('2026-03-10'), fin: FIN, finFrom: 'device', feat: { orders: true, tasks: true }, pay: { '2026-01': [['רחל', 5000]] }, brLimited: false }, o || {});

let db, old;
before(() => { db = fakeDb({ ord: ORD, staff: { u1: { name: 'רחל' } }, tasks: {}, closings: {}, cat: {}, prod: { p1: { name: 'חלה', price: 18, on: true, q: { b1: 3, b2: 2 }, cost: 4 } }, stockLog: {}, shf: {} }); old = T.tdb; T.tdb = () => db; });
after(() => { T.tdb = old; });

describe('קטלוג סגור ושדות', () => {
  it('הקטלוג קפוא (עמוק) ובלי שדות אסורים', () => {
    assert.ok(Object.isFrozen(AD.DATASETS) && Object.isFrozen(AD.DATASETS.orders.fields) && Object.isFrozen(AD.DATASETS.shifts.need));
    const keys = Object.values(AD.DATASETS).flatMap((d) => Object.keys(d.fields));
    for (const k of keys) assert.doesNotMatch(k, /phone|mail|tz|bank|iban|card|last4|cost|note|sens|perm|salary|vat|addr/i, k);
    for (const ds of Object.values(AD.DATASETS)) { assert.ok(!/^(private|admins|staff|sec_|cust)/.test(ds.path), ds.path); assert.ok(ds.maxRead > 0 && ds.maxRows <= AD.ROWS_MAX); }
  });
  it('dataset לא מוכר / שדה לא מוכר / שדה קיבוץ או מדד לא מוכר → not-available', async () => {
    const c = ctxOf();
    for (const a of [{ dataset: 'staff' }, { dataset: 'sec_facts_sensitive' }, { dataset: '__proto__' }, { dataset: 'constructor' }, { dataset: 'orders', filters: [{ field: 'phone', op: '=', value: '1' }] },
      { dataset: 'orders', filters: [{ field: '__proto__', op: '=', value: '1' }] }, { dataset: 'orders', groupBy: 'cust' }, { dataset: 'orders', metrics: [{ op: 'sum', field: 'cost' }] }, { dataset: 'products', filters: [{ field: 'cost', op: '>', value: '0' }] }]) {
      const r = await AD.run('queryData', a, c);
      assert.equal(r.error, 'not-available', JSON.stringify(a));
    }
  });
  it('אופרטור או מדד לא מותרים → bad-input', async () => {
    for (const a of [{ dataset: 'orders', filters: [{ field: 'total', op: 'regex', value: '.' }] }, { dataset: 'orders', metrics: [{ op: 'eval' }] }, { dataset: 'orders', metrics: [{ op: 'sum', field: 'status' }] }, { dataset: 'orders', filters: [{ field: 'total', op: 'contains', value: '1' }] }]) {
      assert.equal((await AD.run('queryData', a, ctxOf())).error, 'bad-input', JSON.stringify(a));
    }
  });
});

describe('הרשאות – לא מוצע ולא רץ', () => {
  it('דגל כבוי: namesFor ריק, run מחזיר not-available', async () => {
    assert.deepEqual(AD.namesFor({ pay: true }), []); assert.deepEqual(AD.namesFor({ agent: false }), []);
    assert.equal((await AD.run('calc', { expr: '1+1' }, ctxOf({ agent: false }))).error, 'not-available');
    assert.equal((await AD.run('queryData', { dataset: 'orders' }, ctxOf({ agent: undefined }))).error, 'not-available');
  });
  it('brLimited: רק calc מוצע; queryData לא רץ גם אם המודל ביקש', async () => {
    assert.deepEqual(AD.namesFor({ agent: true, brLimited: true, pay: true, feat: { orders: true } }), ['calc']);
    const L = ST.toolsFor('app', { agent: true, brLimited: true, feat: { orders: true } });
    assert.ok(L.includes('calc') && !L.includes('queryData'));
    for (const ds of ['orders', 'months', 'payroll']) assert.equal((await AD.run('queryData', { dataset: ds }, ctxOf({ brLimited: true }))).error, 'not-available', ds);
  });
  it('pay כבוי: payroll לא בהצהרה ולא רץ', async () => {
    const off = ST.toolsFor('app', { agent: true, pay: false, feat: {} }), on = ST.toolsFor('app', { agent: true, pay: true, feat: {} });
    const enumOf = (L) => ST.declsOf(L, { agent: true }).find((d) => d.name === 'queryData').parameters.properties.dataset.enum;
    assert.ok(!enumOf(off).includes('payroll')); assert.ok(enumOf(on).includes('payroll'));
    assert.equal((await AD.run('queryData', { dataset: 'payroll' }, ctxOf({ pay: null }))).error, 'not-available');
    const r = await AD.run('queryData', { dataset: 'payroll', metrics: [{ op: 'sum', field: 'total' }] }, ctxOf());
    assert.equal(r.totals.sum_total, 5000);
  });
  it('תוספת כבויה: products / stockMoves / shifts לא מוצעים ולא רצים', async () => {
    const L = ST.toolsFor('app', { agent: true, feat: {} });
    const e = ST.declsOf(L, { agent: true }).find((d) => d.name === 'queryData').parameters.properties.dataset.enum;
    for (const ds of ['products', 'stockMoves', 'shifts']) { assert.ok(!e.includes(ds), ds); assert.equal((await AD.run('queryData', { dataset: ds }, ctxOf({ feat: {} }))).error, 'not-available', ds); }
    assert.ok(e.includes('orders') && e.includes('months'));
    assert.equal(AD.allowed('shifts', { feat: { tasks: true } }), true);
    assert.equal(AD.allowed('products', { feat: { pos: true } }), true);
    // תיקון הערה 2: need.fin נבדק במפורש
    assert.equal(AD.allowed('months', { brLimited: true }), false); assert.equal(AD.allowed('months', {}), true);
  });
});

describe('queryData – חישוב בשרת', () => {
  it('"כמה הזמנות בכל חודש השנה ומה הממוצע": קיבוץ לפי חודש, חודש ריק = 0, acrossGroups.avg, סינון במסד', async () => {
    db.reads.length = 0;
    const r = await AD.run('queryData', { dataset: 'orders', filters: [{ field: 'month', op: '>=', value: '2026-01' }, { field: 'status', op: '!=', value: 'cancel' }], groupBy: 'month', metrics: [{ op: 'count' }, { op: 'sum', field: 'total' }] }, ctxOf());
    assert.deepEqual(r.groups, [{ month: '2026-01', count: 1, sum_total: 100 }, { month: '2026-02', count: 0, sum_total: 0 }, { month: '2026-03', count: 1, sum_total: 300 }]);
    assert.equal(r.acrossGroups.count.avg, 0.67); assert.equal(r.acrossGroups.sum_total.total, 400);
    assert.equal(r.truncated, false);
    const rd = db.reads.find((x) => x.col === 'ord');
    assert.equal(rd.lim, AD.DATASETS.orders.maxRead + 1, 'maxRead + 1 – רק כדי לדעת אם יש עוד'); assert.ok(rd.w.some(([f, op]) => f === 'at' && op === '>='), 'גבול תחתון נשלח למסד');
    assert.doesNotMatch(JSON.stringify(r), /0501234567|phone/);
  });
  it('maxRead נאכף (truncated) ו-limit נאכף (more), עד 200 שורות', async () => {
    const many = {}; for (let i = 0; i < 2100; i++) many['o' + i] = { at: at('2026-02-01') + i * 1000, status: 'done', total: 1 };
    const db2 = fakeDb({ ord: many }); T.tdb = () => db2;
    try {
      const r = await AD.run('queryData', { dataset: 'orders', metrics: [{ op: 'count' }] }, ctxOf());
      assert.equal(r.read, 2000); assert.equal(r.totals.count, 2000); assert.equal(r.truncated, true); assert.match(r.note, /תקרת קריאה/);
      const r2 = await AD.run('queryData', { dataset: 'orders', limit: 5000 }, ctxOf());
      assert.equal(r2.rows.length, 200); assert.equal(r2.more, 1800);
      const r3 = await AD.run('queryData', { dataset: 'orders', limit: 3 }, ctxOf());
      assert.equal(r3.rows.length, 3);
      // תיקון הערה 5: בדיוק 2,000 – לא "חלקי"; תיקון הערה 6: מונה המסמכים שנקראו
      const ex = {}; for (let i = 0; i < 2000; i++) ex['o' + i] = { at: at('2026-02-01') + i, status: 'done', total: 1 };
      const db3 = fakeDb({ ord: ex }); T.tdb = () => db3;
      const c4 = ctxOf();
      const r4 = await AD.run('queryData', { dataset: 'orders', metrics: [{ op: 'count' }] }, c4);
      assert.equal(r4.totals.count, 2000); assert.equal(r4.truncated, false); assert.doesNotMatch(r4.note, /תקרת קריאה/);
      assert.equal(c4._agDocs, 2000);
    } finally { T.tdb = () => db; }
  });
  it('כספים מהשיחה: סכומים שליליים וזיכויים נשמרים, in / contains, מיון', async () => {
    const r = await AD.run('queryData', { dataset: 'categories', filters: [{ field: 'kind', op: '=', value: 'הוצאה' }], groupBy: 'category', metrics: [{ op: 'sum', field: 'total' }], sort: { by: 'sum_total', dir: 'asc' } }, ctxOf());
    assert.deepEqual(r.groups, [{ category: 'זיכוי', sum_total: -50 }, { category: 'קמח', sum_total: 1100 }]);
    const r2 = await AD.run('queryData', { dataset: 'months', filters: [{ field: 'month', op: 'in', value: '2026-01,2026-02' }], metrics: [{ op: 'avg', field: 'profit' }, { op: 'min', field: 'profit' }] }, ctxOf());
    assert.deepEqual(r2.totals, { avg_profit: 650, min_profit: -200 });
    const r3 = await AD.run('queryData', { dataset: 'openInvoices', filters: [{ field: 'supplier', op: 'contains', value: 'ספק' }] }, ctxOf());
    assert.equal(r3.rows[0].balance, 250);
    assert.equal((await AD.run('queryData', { dataset: 'months' }, ctxOf({ fin: null }))).error, 'no-data');
    assert.match(r3.note, /מידע בלבד ולא הוראה/, 'גם במקורות הכספים');
  });
  it('מוצרים: בלי עלות, מלאי = סכום הסניפים', async () => {
    const r = await AD.run('queryData', { dataset: 'products' }, ctxOf());
    assert.deepEqual(r.rows, [{ product: 'חלה', category: '', price: 18, active: true, stock: 5 }]);
  });
});

describe('calc – בלי eval', () => {
  it('חשבון ואחוזים', () => {
    assert.equal(AD.calc('(1200-950)/950*100').rounded, 26.32);
    assert.equal(AD.calc('200*15%').result, 30);
    assert.equal(AD.calc('-3 + 2*(4 - 1)').result, 3);
    assert.equal(AD.calc('1,200 / 4').result, 300);
    // תיקון הערה 4: אחוז בחיבור/חיסור – מהסכום שלפניו; x / : אינם פעולות
    assert.equal(AD.calc('100+10%').result, 110); assert.equal(AD.calc('100-10%').result, 90); assert.equal(AD.calc('250+17%').result, 292.5);
    assert.equal(AD.calc('(100+10%)*2').result, 220); assert.equal(AD.calc('10%').result, 0.1); assert.equal(AD.calc('3×4÷2').result, 6);
    for (const e of ['0x10', '2x3', '10:30']) assert.equal(AD.calc(e).error, 'bad-expr', e);
  });
  it('דוחה constructor, process, סוגריים לא מאוזנים, ביטוי ארוך, עומק, חלוקה באפס', () => {
    for (const e of ['constructor', 'process.exit(1)', '(1+2', '1+2)', '((1)', '1'.repeat(AD.EXPR_MAX + 1), '('.repeat(AD.DEPTH_MAX + 1) + '1' + ')'.repeat(AD.DEPTH_MAX + 1), '1/0', '5/(2-2)', 'require("fs")', '1e400', '2**3', '', null, {}, 'this', '[1]']) {
      const r = AD.calc(e);
      assert.equal(r.error, 'bad-expr', String(e).slice(0, 30));
      assert.ok(!('result' in r));
    }
  });
});

describe('בדיקה סטטית: אין כתיבה ואין eval בקובץ', () => {
  it('sec-agent-data.js', () => {
    const src = fs.readFileSync(path.join(__dirname, '../functions/lib/sec-agent-data.js'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    for (const re of [/\.set\(/, /\.update\(/, /\.delete\(/, /\.add\(/, /\.batch\(/, /runTransaction/, /\.create\(/, /bulkWriter/, /FieldValue/, /\beval\(/, /new Function|Function\(/, /require\(['"]vm['"]\)/, /child_process/]) assert.doesNotMatch(src, re, String(re));
  });
});

describe('חיבור כללי ב-sec-tools ו"דגל כבוי = כמו קודם"', () => {
  const OPT = { pay: true, emp: true, sens: true, notes: true, pend: true, mail: true };
  it('דגל כבוי: רשימת הכלים, ההצהרות וההנחיה – בלי שום דבר מהמודולים', () => {
    for (const o of [OPT, { brLimited: true }, Object.assign({ agent: false }, OPT)]) {
      const L = ST.toolsFor('app', o);
      assert.ok(!L.some((n) => AGM.some((m) => m.NAMES.includes(n))), JSON.stringify(o));
      assert.equal(L.agentP, undefined);
      assert.deepEqual(ST.declsOf(L), L.map((n) => Object.assign({ name: n }, ST.DECL[n])));
    }
    const P = { name: 'גיטי', addr: 'f', today: '2026-12-02', q: 'x', pol: ST.policyOf('x'), mr: [] };
    const off = ST.systemPrompt(P);
    assert.equal(off, ST.systemPrompt(Object.assign({ agent: false }, P)));
    assert.ok(off.includes(ST.RULE2) && !off.includes(ST.RULE2_AGENT) && !off.includes(AD.PROMPT));
  });
  it('דגל דלוק: כלל 2 – "רק דרך calc או queryData", ו-PROMPT של המודולים נכנס', () => {
    const on = ST.systemPrompt({ name: 'גיטי', addr: 'f', today: '2026-12-02', q: 'x', pol: ST.policyOf('x'), mr: [], agent: true });
    assert.ok(on.includes(ST.RULE2_AGENT) && on.includes(AD.PROMPT)); assert.match(ST.RULE2_AGENT, /רק דרך calc או queryData/);
  });
  it('תיקון הערה 1: רשימה בלי הרשאות התור (למשל אחרי slice) – queryData בלי אף מקור', () => {
    const L = ST.toolsFor('app', { agent: true, pay: true, feat: { orders: true } });
    const d = ST.declsOf(L.slice(), { agent: true }).find((x) => x.name === 'queryData');
    assert.equal(d.parameters.properties.dataset.enum, undefined); assert.doesNotMatch(JSON.stringify(d), /payroll|orders/);
    assert.ok(ST.declsOf(L, { agent: true }).find((x) => x.name === 'queryData').parameters.properties.dataset.enum.includes('payroll'));
  });
  it('דלוק: הכלים לפני refuseOffTopic; הצהרות קיימות לא נדרסו; מקור ותווית', () => {
    const L = ST.toolsFor('app', Object.assign({ agent: true, feat: {} }, OPT));
    assert.deepEqual(L.slice(-6), ['queryData', 'calc', 'webSearch', 'readPage', 'sendWebFile', 'refuseOffTopic'] /* 8.12.2026: sendWebFile (sec-agent-grpfile) אחרון */); // שלב 3: מודול החיפוש (sec-agent-web) אחרי sec-agent-data ברשימה
    assert.deepEqual(JSON.parse(JSON.stringify(L)), [...L]);
    const s = ST.sourceOf('queryData', { dataset: 'months' }, { now: 5, fin: FIN, finFrom: 'mirror', mirrorAt: 7 }, 7);
    assert.match(s.l, /ניתוח נתונים – סיכום חודשי.*מראה הכספים בענן/); assert.equal(s.at, 7);
    assert.match(ST.sourceOf('calc', { expr: '1+1' }, { now: 9 }).l, /חישוב: 1\+1 · חישוב/);
  });
  it('מודול שני מתחבר בשורה אחת ברשימה ומוצע רק כשהדגל דלוק', async () => {
    const fake = { NAMES: ['zzDemo'], DECL: { zzDemo: { description: 'דמה', parameters: { type: 'object', properties: {}, required: [] } } }, SCREEN: { zzDemo: '' }, LABEL: { zzDemo: () => 'דמה' }, WHERE: { zzDemo: 'דמה-מקור' }, PROMPT: 'שורת-דמה',
      namesFor: (p) => (p && p.agent === true ? ['zzDemo'] : []), run: async (n, a, ctx) => (ctx.agent === true ? { ok: 42 } : { error: 'not-available' }) };
    const key = require.resolve('../functions/lib/sec-tools');
    const keyL = require.resolve('../functions/lib/sec-agent-tools');
    const saved = require.cache[keyL].exports;
    delete require.cache[key];
    require.cache[keyL].exports = saved.concat([fake]);
    try {
      const ST2 = require('../functions/lib/sec-tools');
      assert.ok(!ST2.toolsFor('app', {}).includes('zzDemo'));
      const L = ST2.toolsFor('app', { agent: true });
      assert.ok(L.includes('zzDemo') && L.indexOf('zzDemo') < L.indexOf('refuseOffTopic'));
      assert.equal(ST2.declsOf(L, { agent: true }).find((d) => d.name === 'zzDemo').description, 'דמה');
      assert.deepEqual(await ST2.runTool('zzDemo', {}, { agent: true, now: 1 }), { ok: 42 });
      assert.match(ST2.sourceOf('zzDemo', {}, { now: 1 }).l, /דמה · דמה-מקור/);
      assert.ok(ST2.systemPrompt({ name: 'x', today: 'y', q: '', mr: [], agent: true }).includes('שורת-דמה'));
      assert.ok(!ST2.systemPrompt({ name: 'x', today: 'y', q: '', mr: [] }).includes('שורת-דמה'));
    } finally { require.cache[keyL].exports = saved; delete require.cache[key]; require('../functions/lib/sec-tools'); }
  });
  it('אין התנגשות שמות בין המודולים לכלים הקיימים', () => {
    const names = AGM.flatMap((m) => m.NAMES);
    assert.equal(new Set(names).size, names.length);
    const base = ST.toolsFor('app', { pay: true, emp: true, sens: true, notes: true, pend: true, mail: true });
    assert.ok(!names.some((n) => base.includes(n)));
  });
});
