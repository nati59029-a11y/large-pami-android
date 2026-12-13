'use strict';
// גיטי כסוכנת כללית – שלב 8 חלק א' (גיטי לעובדים, 3.12.2026): בדיקות יחידה בלי אמולטור – מסד מדומה ומודל מדומה.
// בודק: STAFF סגורה וקפואה ונגזרת מ-hasPerm; כלים לעובד = החיתוך עם מה שמוצע היום (גם כשלמנהל מוצעים שכר / ניתוח עובדים / מידע רגיש / מייל);
// בדיקה חוזרת ב-runTool – כלי אסור לא רץ גם כשהמודל מבקש אותו, בהקשר שבו הנתונים באמת קיימים (ובמנהל באותו הקשר – רץ);
// queryData לעובד: בלי ord – not-available, עם ord – מקבל, סניפים, משימות ומשמרות "רק שלו"; השער (מתג / agent / הסכמה); קצב 30 לשעה בלי חיוב;
// ops מותרים; ניצול למנהל – מספרים בלבד; משימה ברקע של עובד – נעצרת כשהושבת / המתג כובה, וכלים רק מ-STAFF; מנהל – בדיוק כמו בלי השלב.
const fs = require('node:fs');
const path = require('node:path');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

const FN = path.join(__dirname, '..', 'functions');
const T = require(path.join(FN, 'lib', 'tenant'));
const STF = require(path.join(FN, 'lib', 'sec-agent-staff'));
const ST = require(path.join(FN, 'lib', 'sec-tools'));
const AD = require(path.join(FN, 'lib', 'sec-agent-data'));
const J = require(path.join(FN, 'lib', 'sec-agent-job'));
const R0 = require(path.join(FN, 'lib', 'roles'));
const SEC = require(path.join(FN, 'secretary.js'))._core;
const SRC_SEC = fs.readFileSync(path.join(FN, 'secretary.js'), 'utf8');

// ---------- מסד מדומה (אותו מנגנון כמו sec-agent-job.unit.test.js: טרנזקציה אופטימית עם ניסיון חוזר) ----------
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
function fakeDb(init) {
  const D = new Map(Object.entries(init || {}).map(([k, v]) => [k, clone(v)]));
  const ver = new Map();
  const reads = [];
  let auto = 0;
  const bump = (p) => ver.set(p, (ver.get(p) || 0) + 1);
  const snap = (p) => { const d = D.get(p); return { id: p.split('/').pop(), ref: ref(p), exists: d !== undefined, data: () => clone(d), get: (f) => (d === undefined ? undefined : clone(d[f])) }; };
  const apply = (op) => {
    const [k, p, v, o] = op;
    if (k === 'create') { if (D.has(p)) { const e = new Error('ALREADY_EXISTS'); e.code = 6; throw e; } D.set(p, clone(v)); }
    else if (k === 'set') D.set(p, o && o.merge ? Object.assign(D.get(p) || {}, clone(v)) : clone(v));
    else if (k === 'update') { if (!D.has(p)) { const e = new Error('NOT_FOUND'); e.code = 5; throw e; } D.set(p, Object.assign(D.get(p), clone(v))); }
    else if (k === 'delete') D.delete(p);
    bump(p);
  };
  function ref(p) {
    return { path: p, id: p.split('/').pop(), get: async () => { reads.push(p); return snap(p); }, set: async (v, o) => apply(['set', p, v, o]), update: async (v) => apply(['update', p, v]), create: async (v) => apply(['create', p, v]), delete: async () => apply(['delete', p]) };
  }
  function query(col, fl, ord, lim) {
    const q = {
      _col: col,
      where: (f, op, v) => query(col, fl.concat([[f, op, v]]), ord, lim),
      orderBy: (f, dir) => query(col, fl, [f, dir || 'asc'], lim),
      limit: (n) => query(col, fl, ord, n),
      doc: (id) => ref(col + '/' + (id || 'auto' + (++auto))),
      _run: () => {
        let L = [...D.keys()].filter((k) => k.startsWith(col + '/') && !k.slice(col.length + 1).includes('/')).map((k) => [k, D.get(k)]);
        for (const [f, op, v] of fl) L = L.filter(([, d]) => (op === '==' ? d[f] === v : op === 'in' ? v.includes(d[f]) : op === '<=' ? d[f] <= v : op === '>=' ? d[f] >= v : false));
        if (ord) L.sort((a, b) => (a[1][ord[0]] - b[1][ord[0]]) * (ord[1] === 'desc' ? -1 : 1));
        if (lim) L = L.slice(0, lim);
        return L.map(([k]) => k);
      },
      get: async () => { reads.push(col + '?'); const ks = q._run(); const docs = ks.map(snap); return { docs, size: docs.length, empty: !docs.length }; },
    };
    return q;
  }
  const db = {
    D, reads,
    doc: (p) => ref(p),
    collection: (c) => query(c, [], null, 0),
    batch: () => { const ops = []; return { set: (r, v, o) => ops.push(['set', r.path, v, o]), update: (r, v) => ops.push(['update', r.path, v]), create: (r, v) => ops.push(['create', r.path, v]), delete: (r) => ops.push(['delete', r.path]), commit: async () => ops.forEach(apply) }; },
    // טרנזקציה אופטימית: אם מסמך שנקרא השתנה לפני ה-commit – מריצים שוב (כמו Firestore)
    runTransaction: async (fn) => {
      for (let n = 0; n < 10; n++) {
        const seen = new Map(), ops = [];
        const tx = {
          get: async (r) => {
            await new Promise((res) => setImmediate(res)); // נותן לטרנזקציה מקבילה להתערבב
            if (r._run) { const ks = r._run(); ks.forEach((k) => seen.set(k, ver.get(k) || 0)); seen.set('?' + r._col, [...D.keys()].filter((k) => k.startsWith(r._col + '/')).map((k) => k + ':' + (ver.get(k) || 0)).join()); const docs = ks.map(snap); return { docs, size: docs.length, empty: !docs.length }; }
            reads.push(r.path); seen.set(r.path, ver.get(r.path) || 0); return snap(r.path);
          },
          set: (r, v, o) => ops.push(['set', r.path, v, o]), update: (r, v) => ops.push(['update', r.path, v]), create: (r, v) => ops.push(['create', r.path, v]), delete: (r) => ops.push(['delete', r.path]),
        };
        const out = await fn(tx);
        const stale = [...seen].some(([k, v]) => (k[0] === '?' ? [...D.keys()].filter((x) => x.startsWith(k.slice(1) + '/')).map((x) => x + ':' + (ver.get(x) || 0)).join() !== v : (ver.get(k) || 0) !== v));
        if (stale) continue;
        ops.forEach(apply);
        return out;
      }
      throw new Error('tx contention');
    },
  };
  return db;
}

// ---------- סביבה ----------
const EMP = 'e1', EMP2 = 'e2', MGR = 'm1', T0 = Date.parse('2026-12-03T10:00:00Z');
const snapOf = (d) => ({ exists: d !== undefined, get: (k) => (d ? d[k] : undefined), data: () => d });
const FEAT = { orders: true, tasks: true, pos: true, secretary: true };
const emp = (perms, x) => Object.assign({ uid: EMP, role: 'employee', staff: snapOf(Object.assign({ active: true, name: 'רחל' }, perms === undefined ? {} : { perms })), biz: { status: 'active', features: FEAT }, bizId: 'large-pami' }, x || {});
const brEmp = (perms, br) => emp(perms, { staff: snapOf({ active: true, perms, br }) });
const FIN = { v: 1, at: T0, months: { '2026-11': { inc: 1000, exp: 400, own: 0, cats: [['קמח', 'e', 400]] } }, rec: [] };
const PAY = { '2026-11': [['רחל', 5000], ['דוד', 7000]] };
const NEVER = ['getMonthSummary', 'getRecentEntries', 'getOpenInvoices', 'getSupplierBalance', 'getCashflowForecast', 'simulateScenario', 'getImprovementIdeas', 'getTrends', 'getOrderSuggestions',
  'getPayroll', 'getEmployeeActivity', 'getEmployeeNotes', 'getSensitiveInfo', 'getBusinessFacts', 'getCalendar', 'getCashClosings', 'getTasks', 'getStaffRequests', 'getPendingQueue', 'getGroupMessages',
  'searchMail', 'readMail', 'draftMailReply', 'proposeMailAction', 'proposeNewEmail', 'noFeature', 'toNati', 'proposeFact', 'proposeCalendarEvent', 'proposeTask', 'getProducts', 'makeProductList'];
const FIN_DS = ['months', 'categories', 'supplierMonths', 'openInvoices', 'recentEntries', 'checks', 'payroll'];
const P_MGR = { pay: true, emp: true, sens: true, notes: true, mail: true, pend: true, brLimited: false, agent: true, feat: FEAT };

describe('STAFF – רשימה סגורה, קפואה, נגזרת מ-hasPerm', () => {
  it('קפואה לעומק; כל need הוא מפתח מ-PERM_KEYS; אף פריט "אף פעם" לא ברשימה', () => {
    assert.ok(Object.isFrozen(STF.STAFF) && Object.isFrozen(STF.STAFF.tools) && Object.isFrozen(STF.STAFF.tools.getOrders) && Object.isFrozen(STF.STAFF.datasets.products.any[0]) && Object.isFrozen(STF.STAFF.ops));
    assert.throws(() => { 'use strict'; STF.STAFF.tools.getPayroll = { always: true }; });
    const needs = [];
    const walk = (o) => { if (o && typeof o === 'object') { if (typeof o.need === 'string') needs.push(o.need); Object.values(o).forEach(walk); } };
    walk(STF.STAFF);
    assert.ok(needs.length >= 5); for (const k of needs) assert.ok(R0.PERM_KEYS.includes(k), k);
    for (const n of NEVER) assert.equal(STF.STAFF.tools[n], undefined, n);
    for (const d of FIN_DS) assert.equal(STF.STAFF.datasets[d], undefined, d);
    assert.equal(STF.ACT_ON, true, 'חלק ב\': פעולות לעובד');
    assert.deepEqual([...STF.EMP_ACTS], ['exp', 'inc', 'cust', 'ordC', 'prc', 'open']);
  });
  it('staffOf: הרשאות ברירת מחדל (ord פתוח) / ord כבוי / shf / סניפים / לא עובד', () => {
    const d = STF.staffOf(emp());
    assert.ok(d.tools.includes('getOrders') && d.tools.includes('getStock') && !d.tools.includes('getShifts'));
    assert.deepEqual([...d.ds].sort(), ['orders', 'products', 'shifts', 'stockMoves', 'tasks']);
    const n = STF.staffOf(emp({ ord: false }));
    assert.ok(!n.tools.includes('getOrders') && !n.ds.includes('orders') && !n.ds.includes('products') && !n.ds.includes('stockMoves'));
    assert.ok(STF.staffOf(emp({ ord: false, lbl: true })).ds.includes('products'), 'lbl – מוצרים (כמו החוקים)');
    assert.ok(STF.staffOf(emp({ shf: true })).tools.includes('getShifts'));
    const b = STF.staffOf(brEmp({ ord: true }, ['b1']));
    assert.ok(!b.tools.includes('getOrders') && b.ds.includes('orders'), 'עם הגבלת סניפים – רק דרך queryData עם סינון');
    assert.deepEqual(b.brs, ['b1']);
    assert.equal(STF.staffOf({ uid: MGR, role: 'manager' }), null);
    assert.equal(STF.staffOf(null), null);
    const nf = STF.staffOf(emp(undefined, { biz: { features: {} } }));
    assert.ok(!nf.tools.includes('getOrders') && !nf.ds.length && !nf.tools.includes('queryData'), 'בלי תוספות – בלי מקורות ובלי queryData');
  });
});

describe('כלים לעובד (toolsFor / declsOf)', () => {
  it('עובד: רק STAFF, גם כשמוצעים למנהל שכר, ניתוח עובדים, מידע רגיש, מייל ובקשה ממתינה', () => {
    const s = STF.staffOf(emp());
    const L = ST.toolsFor('app', Object.assign({}, P_MGR, { staff: s }));
    const M = ST.toolsFor('app', P_MGR);
    for (const n of ['getPayroll', 'getEmployeeActivity', 'getSensitiveInfo', 'getEmployeeNotes', 'searchMail']) assert.ok(M.includes(n), 'הכלי באמת מוצע למנהל: ' + n);
    for (const n of L) assert.ok(s.tools.includes(n) && M.includes(n), 'חיתוך: ' + n);
    for (const n of NEVER) assert.ok(!L.includes(n), n);
    assert.deepEqual([...L].sort(), ['calc', 'getAppHelp', 'getCxHours', 'getOrders', 'getStock', 'loanCalc', 'makeDocument', 'proposeAppAction', 'proposeJob', 'proposeMemory', 'queryData', 'readPage', 'refuseOffTopic', 'sendWebFile', 'webSearch']); // 13.12.2026: getCxHours – רק השעות שלו // 8.12.2026: sendWebFile – לכל מי שמדבר עם גיטי (ההרשאה לקבוצה בכלי)
    const e = ST.declsOf(L, { agent: true }).find((x) => x.name === 'queryData').parameters.properties.dataset.enum;
    assert.deepEqual([...e].sort(), ['orders', 'products', 'shifts', 'stockMoves', 'tasks']);
  });
  it('מנהל: אותה רשימה ואותן הצהרות עם ובלי השדות החדשים במסמך ההגדרות', () => {
    const a = ST.toolsFor('app', P_MGR), b = ST.toolsFor('app', Object.assign({}, P_MGR));
    assert.deepEqual(a, b);
    assert.deepEqual(ST.declsOf(a, { agent: true }), ST.declsOf(b, { agent: true }));
    const c0 = SEC.cfgOf(snapOf({ agent: true, mgr: {} }), 'large-pami'), c1 = SEC.cfgOf(snapOf({ agent: true, mgr: {}, stf: true, stc: { e1: { cv: STF.CONSENT_VER } } }), 'large-pami');
    for (const k of Object.keys(c0)) if (!['stf', 'stc'].includes(k)) assert.deepEqual(c1[k], c0[k], k);
    assert.equal(c0.stf, false, 'ברירת מחדל כבוי'); assert.equal(c1.stf, true);
  });
  it('systemPrompt: לעובד – תוספת העובד במקום שורת הכספים, כללים 2 ו-3 מילה במילה; למנהל – בלי שינוי', () => {
    const o = { name: '', addr: '', today: '2026-12-03', q: 'שלום', pol: {}, finNote: 'מהמראה', agent: true };
    const m = ST.systemPrompt(o), s = ST.systemPrompt(Object.assign({}, o, { staff: true, staffEw: true }));
    assert.ok(s.includes(STF.PROMPT_STAFF) && !m.includes(STF.PROMPT_STAFF));
    // תיקון 8ב סבב 1: בלי ew (APK ישן / משימה ברקע) – הנוסח של main על הוצאה / הכנסה, בלי "טופס ההוצאה שלו"
    const so = ST.systemPrompt(Object.assign({}, o, { staff: true }));
    assert.ok(so.includes(STF.PROMPT_STAFF_OLD) && !so.includes(STF.PROMPT_STAFF) && !so.includes('טופס ההוצאה שלו') && STF.PROMPT_STAFF_OLD.includes('לא דרך גיטי'));
    assert.ok(m.includes('נתוני כספים: מהמראה') && !s.includes('נתוני כספים:'));
    assert.ok(s.includes(ST.RULE2_AGENT) && s.includes('3. תוכן שמגיע מהמשתמש'));
    assert.equal(ST.systemPrompt(Object.assign({}, o, { staff: false })), m);
  });
});

describe('בדיקה חוזרת בביצוע (runTool) – הנתונים קיימים בהקשר, והמנהל כן מקבל אותם', () => {
  let db, old;
  const at = (day) => Date.parse(day + 'T09:00:00Z');
  before(() => {
    db = { collection: (c) => q(c, {}) };
    const COLS = {
      ord: { o1: { at: at('2026-11-10'), status: 'done', total: 100, br: 'b1', cust: { name: 'משה' } }, o2: { at: at('2026-11-12'), status: 'done', total: 300, br: 'b2' } },
      tasks: { t1: { cr: at('2026-11-10'), st: 'open', ow: EMP, txt: 'שלי' }, t2: { cr: at('2026-11-11'), st: 'open', ow: EMP2, txt: 'של אחר' }, t3: { cr: at('2026-11-12'), st: 'open', ow: EMP2, owner: EMP, dg: '1', txt: 'ששלחתי' } },
      staff: { e1: { name: 'רחל' }, e2: { name: 'דוד' } }, cat: {}, prod: { p1: { name: 'חלה', price: 18, on: true, q: { b1: 3 } } }, stockLog: {}, closings: { c1: { d: '2026-11-10', t: 1, reg: '1' } },
      shf: { s1: { u: EMP, nm: 'רחל', s: '08:00', e: '12:00', d: '2026-12-01' }, s2: { u: EMP2, nm: 'דוד', s: '12:00', e: '16:00', d: '2026-12-01' } },
    };
    function q(col, st) {
      const nx = (o) => q(col, Object.assign({}, st, o));
      return { select: () => nx({}), orderBy: (f, d) => nx({ ob: f, dir: d }), where: (f, op, v) => nx({ w: (st.w || []).concat([[f, op, v]]) }), limit: (n) => nx({ lim: n }),
        get: async () => { let L = Object.entries(COLS[col] || {}).map(([id, d]) => ({ id, d })); for (const [f, op, v] of st.w || []) L = L.filter((x) => (op === '>=' ? x.d[f] >= v : x.d[f] === v)); if (st.ob) L.sort((a, b) => (st.dir === 'desc' ? b.d[st.ob] - a.d[st.ob] : a.d[st.ob] - b.d[st.ob])); L = L.slice(0, st.lim || 1e9); const docs = L.map((x) => ({ id: x.id, data: () => Object.assign({}, x.d), get: (k) => x.d[k] })); return { docs, size: docs.length }; } };
    }
    old = T.tdb; T.tdb = () => db;
  });
  after(() => { T.tdb = old; });
  const ctxOf = (x) => Object.assign({ agent: true, now: at('2026-12-03'), fin: FIN, finFrom: 'device', pay: PAY, feat: FEAT, brLimited: false, cards: [], uid: EMP, results: [] }, x || {});
  it('שכר, כספים, ניתוח עובד, מקור fin – "not-available" לעובד גם כשהמודל מפעיל ישירות; מנהל באותו הקשר – מקבל', async () => {
    const s = STF.staffOf(emp());
    for (const [n, a] of [['getPayroll', { month: '2026-11' }], ['getMonthSummary', { month: '2026-11' }], ['getEmployeeActivity', { employee: 'דוד' }], ['getRecentEntries', {}], ['getCashClosings', {}], ['getTasks', {}], ['noFeature', { what: 'x' }]]) {
      const r = await ST.runTool(n, a, ctxOf({ staff: s, noFeature: async () => ({ say: 'x' }) }));
      assert.equal(r.error, 'not-available', n);
    }
    const mp = await ST.runTool('getPayroll', { month: '2026-11' }, ctxOf());
    assert.ok(!mp.error && JSON.stringify(mp).includes('7000'), 'למנהל באותו הקשר – שכר חוזר (הכלי באמת עובד)');
    const mm = await ST.runTool('getMonthSummary', { month: '2026-11' }, ctxOf());
    assert.ok(!mm.error && mm.income === 1000);
    for (const d of FIN_DS.concat(['closings'])) {
      const r = await ST.runTool('queryData', { dataset: d }, ctxOf({ staff: s }));
      assert.equal(r.error, 'not-available', d);
    }
    const mq = await ST.runTool('queryData', { dataset: 'payroll' }, ctxOf());
    assert.ok(!mq.error && mq.read === 2, 'למנהל עם נתוני שכר בהקשר – payroll זמין');
  });
  it('הזמנות: עובד בלי ord → not-available (גם getOrders); עם ord → מקבל; עם הגבלת סניפים → רק הסניף שלו', async () => {
    const no = STF.staffOf(emp({ ord: false }));
    assert.equal((await ST.runTool('queryData', { dataset: 'orders' }, ctxOf({ staff: no }))).error, 'not-available');
    assert.equal((await ST.runTool('getOrders', {}, ctxOf({ staff: no }))).error, 'not-available');
    const yes = STF.staffOf(emp({ ord: true }));
    const r = await ST.runTool('queryData', { dataset: 'orders', metrics: [{ op: 'sum', field: 'total' }] }, ctxOf({ staff: yes }));
    assert.equal(r.totals.sum_total, 400);
    assert.equal((await ST.runTool('getOrders', { from: '2026-11-01' }, ctxOf({ staff: yes, now: at('2026-12-03') }))).count, 2);
    const br = STF.staffOf(brEmp({ ord: true }, ['b1']));
    const rb = await ST.runTool('queryData', { dataset: 'orders', metrics: [{ op: 'sum', field: 'total' }] }, ctxOf({ staff: br }));
    assert.equal(rb.totals.sum_total, 100, 'רק b1');
    assert.equal((await ST.runTool('getOrders', {}, ctxOf({ staff: br }))).error, 'not-available', 'getOrders לא מסנן סניפים – לא לעובד מוגבל');
  });
  it('משימות – רק שלו (ועם tkS גם מה ששלח); משמרות – רק שלו בלי shf', async () => {
    const rows = async (s, ds) => (await ST.runTool('queryData', { dataset: ds, limit: 200 }, ctxOf({ staff: s }))).rows;
    assert.deepEqual((await rows(STF.staffOf(emp()), 'tasks')).map((x) => x.task), ['שלי']);
    assert.deepEqual((await rows(STF.staffOf(emp({ ord: true, tkS: true })), 'tasks')).map((x) => x.task).sort(), ['ששלחתי', 'שלי'].sort());
    const mine = await rows(STF.staffOf(emp()), 'shifts');
    assert.ok(mine.length > 0 && mine.every((x) => x.employee === 'רחל'));
    const all = await rows(STF.staffOf(emp({ shf: true })), 'shifts');
    assert.ok(all.some((x) => x.employee === 'דוד'));
    const mgr = (await ST.runTool('queryData', { dataset: 'tasks', limit: 200 }, ctxOf())).rows;
    assert.equal(mgr.length, 3, 'מנהל – כמו קודם');
  });
});

describe('השער לעובד (STF.gate)', () => {
  const h = (doc, o) => ({ o: o || {}, cfgOf: SEC.cfgOf, T: { tdb: () => ({ doc: () => ({ get: async () => snapOf(doc) }) }) }, deny: (r, m) => Object.assign(new Error(m), { reason: r, code: 'permission-denied' }), pre: (r, m) => Object.assign(new Error(m), { reason: r, code: 'failed-precondition' }) });
  it('מתג כבוי / agent כבוי / מסמך ישן – נחסם בדיוק כמו היום (not-manager, אותו נוסח)', async () => {
    for (const d of [undefined, { agent: true }, { stf: true }, { stf: true, agentUids: [MGR] }, { stf: 'true', agent: true }]) {
      await assert.rejects(STF.gate(emp(), h(d)), (e) => e.reason === 'not-manager' && e.message === 'המזכירה זמינה למנהלי העסק בלבד');
    }
    assert.match(SRC_SEC, /if \(who\.role !== 'manager'\) \{ if \(o\.staff === true\) return STF\.gate\(/);
  });
  it('דלוק: נכנס; בלי הסכמה – לא במסלולים שדורשים הסכמה; הגדרות של עובד: קצב 30, בלי שכר/רגיש/מייל, brLimited', async () => {
    const g = await STF.gate(emp(), h({ stf: true, agentUids: [EMP], pay: { [EMP]: true }, sens: { [EMP]: true }, mailChat: true }));
    assert.equal(g.consented, false); assert.ok(g.stf && g.stf.uid === EMP);
    assert.deepEqual(g.cfg.rate, STF.RATE); assert.deepEqual(g.cfg.pay, {}); assert.deepEqual(g.cfg.sens, {}); assert.equal(g.cfg.mailChat, false);
    assert.equal(g.brLimited, true); assert.equal(g.sensOn, false);
    await assert.rejects(STF.gate(emp(), h({ stf: true, agent: true }, { consent: true })), (e) => e.reason === 'no-consent');
    const ok = await STF.gate(emp(), h({ stf: true, agent: true, stc: { [EMP]: { cv: STF.CONSENT_VER, ca: 5 } } }, { consent: true }));
    assert.equal(ok.consented, true);
    const st = STF.stateOf(ok); assert.equal(st.staff, true); assert.equal(st.consent, undefined);
    assert.ok(STF.stateOf(g).consent.items.length >= 4);
    await assert.rejects(STF.gate(emp(undefined, { biz: { status: 'suspended', features: FEAT } }), h({ stf: true, agent: true })), (e) => e.reason === 'biz-suspended');
  });
});

describe('קצב: עד 30 הודעות בשעה לעובד, בלי מגבלה יומית, החריגה בלי שמירה מראש', () => {
  it('31 נחסמת בלי לגעת בתקרה; בשעה הבאה – עוברת; 200+ ביום – בלי מגבלה', async () => {
    const db = fakeDb({ 'sec_cfg/cap': { capCents: 100000 } });
    const realNow = Date.now;
    let now = Date.parse('2026-12-03T08:05:00Z');
    Date.now = () => now;
    try {
      for (let i = 0; i < 30; i++) await SEC.meter(db, EMP, 'fast', true, STF.RATE);
      const mc = db.D.get('sec_cfg/use').mc;
      await assert.rejects(SEC.meter(db, EMP, 'fast', true, STF.RATE), (e) => e.details.reason === 'rate-limit');
      assert.equal(db.D.get('sec_cfg/use').mc, mc, 'אין שמירה מראש / חיוב בחריגה');
      await SEC.meter(db, MGR, 'fast', true, { hour: 40, day: 200 }); // מנהל – מונה נפרד
      now += 3600e3;
      const r = await SEC.meter(db, EMP, 'fast', true, STF.RATE);
      assert.ok(r.reserved > 0);
      for (let hh = 0; hh < 7; hh++) { now += 3600e3; for (let i = 0; i < 30; i++) await SEC.meter(db, EMP, 'fast', false, STF.RATE); }
      assert.ok(db.D.get('sec_cfg/use').r[EMP].dn > 200, 'בלי מגבלה יומית');
    } finally { Date.now = realNow; }
  });
});

describe('secPrefs: ops לעובד, ניצול למנהל', () => {
  it('opsFor – רק זיכרון אישי, משימות ברקע וקובץ שהוא הכין; הסינון לפני כל op', () => {
    assert.deepEqual(STF.opsFor(emp()), ['memList', 'memAdd', 'memNo', 'memDel', 'memClear', 'jobList', 'jobStart', 'jobNo', 'jobCancel', 'attGet', 'actDone']);
    assert.deepEqual(STF.opsFor({ role: 'manager' }), []);
    const body = SRC_SEC.slice(SRC_SEC.indexOf('async function secPrefs('), SRC_SEC.indexOf('async function secChatLoad('));
    const iF = body.indexOf('STF.opsFor(who).includes(input.op)');
    assert.ok(iF > 0 && iF < body.indexOf("input.op === 'jobList'") && iF < body.indexOf("input.op === 'stfUse'") && iF < body.indexOf('permTy'), 'הסינון לפני כל op');
    for (const op of ['stfOn', 'stfUse', 'mirror', 'perm', 'tkCard', 'grp', 'cmt', 'actAuto', 'actQ', 'actClaim', 'actFin', 'actMan', 'actCancel', 'ordDraft', 'idn']) assert.ok(!STF.opsFor(emp()).includes(op), op);
    assert.equal(/input\.uid/.test(STF.gate.toString() + STF.opsFor.toString()), false);
  });
  it('ניצול: שם, מספר הודעות ועלות – בלי שום טקסט משיחה', async () => {
    const D = { 'sec_usage/2026-12': { st: { [EMP]: { n: 12, mc: 250000 }, [EMP2]: { n: 3, mc: 1000 } } }, 'staff/e1': { name: 'רחל' }, 'staff/e2': { name: 'דוד' }, [`sec_chat/${EMP}/m/x`]: { text: 'סוד של רחל' } };
    const sn = (p) => ({ exists: D[p] !== undefined, get: (k) => (D[p] || {})[k] });
    const db = { doc: (p) => ({ get: async () => sn(p), p }), getAll: async (...r) => r.map((x) => sn(x.p)) };
    const u = await STF.useOf(db, '2026-12', 1000);
    assert.deepEqual(u.items, [{ name: 'רחל', n: 12, usd: 2.5, pct: 25 }, { name: 'דוד', n: 3, usd: 0.01, pct: 0.1 }]);
    assert.ok(!JSON.stringify(u).includes('סוד'));
    assert.doesNotMatch(STF.useOf.toString(), /sec_chat/);
  });
});

describe('משימה ברקע של עובד', () => {
  const A = 'jb' + 'a'.repeat(16);
  const base = (x) => Object.assign({
    'sec_cfg/main': { agentUids: [EMP], stf: true, stc: { [EMP]: { cv: STF.CONSENT_VER } }, mgr: {}, mirror: true },
    'sec_cfg/cap': { capCents: 1000 }, 'sec_mirror/fin': { data: JSON.stringify(FIN), at: T0 }, 'sec_mirror/pay': { data: JSON.stringify(PAY), at: T0 },
    [`staff/${EMP}`]: { active: true, name: 'רחל', perms: { ord: false } },
  }, x || {});
  const job = (x) => Object.assign({ v: 1, uid: EMP, goal: 'לבדוק משהו', steps: ['א', 'ב'], state: 'queued', why: '', tools0: ['calc', 'getPayroll', 'getMonthSummary', 'getOrders', 'webSearch', 'getAppHelp'], third: false, budget: 50000, spent: 0, runs: 0, lease: 0, lk: '', t: T0, exp: T0 + J.EXP_MS, notes: [], cards: [], files: [], aref: [], sx: [], tl: [], err: 0 }, x || {});
  const opts = (db, ai, runTool, x) => Object.assign({ core: SEC, now: () => T0, deadline: Number.MAX_SAFE_INTEGER, ai, runTool: runTool || ST.runTool, toolsFor: ST.toolsFor, bizId: 'large-pami', scope: { bizId: 'large-pami', prefix: '', biz: { features: FEAT } } }, x || {});
  const declN = (o) => (o.tools || []).map((d) => d.name);
  it('הכלים בכל סבב = tools0 ∩ STAFF של עכשיו (בלי שכר/כספים, בלי getOrders כש-ord כבוי); כלי אסור שהמודל ביקש – לא רץ; בלי נתוני כספים בהקשר', async () => {
    const db = fakeDb(base({ ['sec_job/' + A]: job() }));
    const seen = [];
    const ai = async (o) => { seen.push(o); return seen.length === 1 ? { text: '', calls: [{ name: 'getPayroll', args: {} }, { name: 'getMonthSummary', args: {} }, { name: 'calc', args: { expr: '1+1' } }], usage: { in: 100, out: 10 }, sent: 1 } : { text: 'סיימתי', calls: [], usage: { in: 100, out: 10 }, sent: 1 }; };
    const ctxs = [];
    const rt = async (n, a, ctx) => { ctxs.push(ctx); return ST.runTool(n, a, ctx); };
    const out = await J.jobRun(db, opts(db, ai, rt));
    assert.deepEqual(out, { done: 1 });
    assert.deepEqual(declN(seen[0]).sort(), ['calc', 'getAppHelp', 'webSearch']);
    assert.ok(seen[0].system.includes(STF.PROMPT_STAFF_OLD), 'תיקון 8ב סבב 1: משימה ברקע – בלי ew (אין exp / inc), הנוסח של main');
    assert.ok(ctxs.length === 1 && ctxs[0].staff && ctxs[0].fin === null && ctxs[0].pay === null, 'רק calc רץ; בלי כספים ושכר בהקשר');
    const t = db.D.get('sec_job/' + A);
    assert.ok(!JSON.stringify(t.notes).includes('7000') && !JSON.stringify(t.notes).includes('1000'));
  });
  for (const [name, setup] of [
    ['עובד שהושבת', (db) => { db.D.get(`staff/${EMP}`).active = false; }],
    ['עובד שנמחק', (db) => { db.D.delete(`staff/${EMP}`); }],
    ['המתג כובה', (db) => { db.D.get('sec_cfg/main').stf = false; }],
    ['agent כבוי לעובד', (db) => { db.D.get('sec_cfg/main').agentUids = []; }],
  ]) {
    it(name + ' – נעצרת בריצה הבאה (ובאמצע הריצה), בלי קריאה נוספת למודל', async () => {
      const db = fakeDb(base({ ['sec_job/' + A]: job() }));
      let n = 0;
      const ai = async () => { n++; setup(db); return { text: '', calls: [{ name: 'calc', args: { expr: '2+2' } }], usage: { in: 100, out: 10 }, sent: 1 }; };
      const out = await J.jobRun(db, opts(db, ai, null, { rounds: 3 }));
      assert.equal(Object.keys(out)[0].startsWith('stop-'), true, JSON.stringify(out));
      assert.equal(n, 1);
      const db2 = fakeDb(base({ ['sec_job/' + A]: job() })); setup(db2);
      let n2 = 0;
      const out2 = await J.jobRun(db2, opts(db2, async () => { n2++; return { text: 'x', calls: [], usage: { in: 1, out: 1 }, sent: 1 }; }));
      assert.ok(!Object.keys(out2).includes('done'), JSON.stringify(out2)); assert.equal(n2, 0); // agent כבוי לכל העסק – המשימה מוקפאת (שלב 6), בלי קריאה למודל
    });
  }
  it('הרשאה שבוטלה באמצע (ord) – getOrders יורד מהרשימה מהסבב הבא', async () => {
    const db = fakeDb(base({ ['sec_job/' + A]: job(), [`staff/${EMP}`]: { active: true, perms: { ord: true } } }));
    const seen = [];
    const ai = async (o) => { seen.push(o); if (seen.length === 1) db.D.get(`staff/${EMP}`).perms = { ord: false }; return seen.length < 3 ? { text: '', calls: [{ name: 'calc', args: { expr: '1' } }], usage: { in: 10, out: 1 }, sent: 1 } : { text: 'סוף', calls: [], usage: { in: 10, out: 1 }, sent: 1 }; };
    await J.jobRun(db, opts(db, ai, null, { rounds: 3 }));
    assert.ok(declN(seen[0]).includes('getOrders'));
    assert.ok(!declN(seen[1]).includes('getOrders'));
  });
});

// ---------- שלב 8 חלק ב' (3.12.2026): פעולות בכרטיס לעובד, תיקון השכר, ניצול של משימות ברקע, סיכום זיכרון לעובדים ----------
const AA = require(path.join(FN, 'lib', 'sec-agent-act'));
const MEM = require(path.join(FN, 'lib', 'sec-agent-mem'));

describe('חלק ב\': פעולות לעובד – הרשימה', () => {
  it('actionsOf (שלב 8ב): לפי hasPerm ותוספות; exp לפי expW, inc לפי incW + סגירת קופה; אף פעם sup / ordS; עובד מוגבל לסניפים – גם מקבל פעולות', () => {
    assert.deepEqual(STF.staffOf(emp(), true).acts, ['exp', 'cust', 'ordC', 'open'], 'ברירת מחדל: expW / ord פתוחים, prc סגור, בלי סגירת קופה – בלי inc');
    const all = STF.staffOf(emp({ ord: true, prc: true, expW: true, incW: true, sup: true }), true);
    assert.deepEqual(all.acts, ['exp', 'cust', 'ordC', 'prc', 'open']);
    const cc = STF.staffOf(emp({ ord: true, prc: true, expW: true, incW: true, sup: true }, { biz: { status: 'active', features: Object.assign({}, FEAT, { cashClose: true }) } }), true);
    assert.deepEqual(cc.acts, ['exp', 'inc', 'cust', 'ordC', 'prc', 'open'], 'עם סגירת קופה – גם inc');
    assert.ok(!STF.staffOf(emp({ incW: false }, { biz: { status: 'active', features: Object.assign({}, FEAT, { cashClose: true }) } }), true).acts.includes('inc'), 'בלי incW – בלי inc');
    for (const x of [all, cc]) for (const id of ['sup', 'ordS']) assert.ok(!x.acts.includes(id), id);
    const none = STF.staffOf(emp({ ord: false, expW: false, incW: true, sup: true }), true);
    assert.deepEqual(none.acts, []);
    assert.ok(!none.tools.includes('proposeAppAction'), 'בלי פעולה – הכלי לא מוצע');
    assert.deepEqual(STF.staffOf(emp({ ord: false, expW: false, prc: true })).acts, ['prc']);
    assert.deepEqual(STF.staffOf(emp({ ord: false, expW: true }), true).acts, ['exp'], 'ord כבוי – רק הוצאה');
    assert.deepEqual(STF.staffOf(emp({ ord: true })).acts, ['cust', 'ordC', 'open'], 'אובייקט הרשאות בלי expW – בלי הוצאה (כמו hasPerm)');
    assert.deepEqual(STF.staffOf(brEmp({ ord: true, prc: true, expW: true }, ['b1']), true).acts, ['exp', 'cust', 'ordC', 'prc', 'open'], 'מוגבל לסניפים – גם פעולות');
    assert.ok(STF.staffOf(brEmp({ ord: true }, ['b1'])).tools.includes('proposeAppAction'));
    assert.deepEqual(STF.staffOf(emp({ expW: false }, { biz: { status: 'active', features: { tasks: true } } })).acts, [], 'בלי תוספת ההזמנות ובלי expW');
    assert.ok(STF.EMP_NO.sup && STF.EMP_NO.ordS && Object.isFrozen(STF.EMP_NO));
  });
  it('ההצהרה למודל: רשימת הפעולות של העובד בלבד; למנהל – כמו קודם', () => {
    const s = STF.staffOf(emp({ ord: true, prc: true, expW: true }), true);
    const L = ST.toolsFor('app', Object.assign({}, P_MGR, { staff: s }));
    const e = ST.declsOf(L, { agent: true }).find((x) => x.name === 'proposeAppAction').parameters.properties.action.enum;
    assert.deepEqual([...e], ['exp', 'cust', 'ordC', 'prc', 'open']);
    const M = ST.toolsFor('app', P_MGR);
    const em = ST.declsOf(M, { agent: true }).find((x) => x.name === 'proposeAppAction').parameters.properties.action.enum;
    assert.deepEqual([...em], AA.IDS.filter((k) => !AA.ACTIONS[k].feat || FEAT[AA.ACTIONS[k].feat] === true));
    assert.ok(STF.PROMPT_STAFF.includes('טופס ההוצאה') && STF.PROMPT_STAFF.includes('סגירת הקופה'));
  });
});

describe('חלק ב\': פעולות לעובד – הביצוע (run)', () => {
  let db, old;
  const base = (x) => Object.assign({
    'sec_cfg/main': { agentUids: [EMP], stf: true, stc: { [EMP]: { cv: STF.CONSENT_VER } }, mgr: {} },
    [`staff/${EMP}`]: { active: true, name: 'רחל', perms: { ord: true, expW: true, incW: true, sup: true } },
    // "לבד" לסוג fin עם תקרה גבוהה – גם על ה-uid של העובד (אם מישהו כתב) וגם של המנהל: לעובד זה לא משנה כלום
    [`sec_perm/${EMP}`]: { perm: { fin: { m: 'auto', cap: 1000 } } }, [`sec_perm/${MGR}`]: { perm: { fin: { m: 'auto', cap: 1000 } } },
  }, x || {});
  const ctxOf = (s, x) => Object.assign({ agent: true, now: T0, uid: EMP, who: { uid: EMP, bizId: 'large-pami', superadmin: false }, feat: FEAT, cards: [], brLimited: false, staff: s, aq: true, fin: null, pay: null }, x || {});
  before(() => { old = T.tdb; });
  after(() => { T.tdb = old; });
  const writes = () => [...db.D.keys()].filter((k) => k.startsWith('sec_actq') || k.startsWith('sec_perm_ask') || k.includes('ask'));
  it('שלב 8ב: "תרשמי הוצאה 50" – לעובד כרטיס רגיל שפותח את טופס ההוצאה שלו: בלי "לבד", בלי q, בלי תור; sup / ordS → הסבר; inc בלי סגירת קופה → no-perm', async () => {
    db = fakeDb(base()); T.tdb = () => db;
    const s = STF.staffOf(emp({ ord: true, expW: true, incW: true, sup: true }), true);
    const c1 = ctxOf(s);
    const r1 = await ST.runTool('proposeAppAction', { action: 'exp', fields: { amt: 50, sup: 'ספק החלב' } }, c1);
    assert.equal(r1.proposed, true, JSON.stringify(r1)); assert.equal(r1.needsApproval, true); assert.ok(!r1.recorded && !r1.auto);
    assert.match(String(r1.note || ''), /צילום/); assert.match(String(r1.note || ''), /נרשם/);
    assert.equal(c1.cards.length, 1); assert.equal(c1.cards[0].a, 'exp'); assert.equal(c1.cards[0].q, undefined); assert.equal(c1.cards[0].auto, undefined);
    const rs = await AA.run('proposeAppAction', { action: 'sup', fields: { name: 'ספק' } }, c1);
    assert.equal(rs.error, 'no-perm'); assert.equal(rs.note, STF.EMP_NO.sup, JSON.stringify(rs));
    const ro = await AA.run('proposeAppAction', { action: 'ordS', fields: { sup: 'ספק' } }, c1);
    assert.equal(ro.error, 'no-perm'); assert.equal(ro.note, STF.EMP_NO.ordS);
    const ri = await AA.run('proposeAppAction', { action: 'inc', fields: { amt: 50, cat: 'מכירות' } }, c1);
    assert.equal(ri.error, 'no-perm', 'בלי סגירת קופה בעסק');
    assert.equal(c1.cards.length, 1);
    assert.deepEqual(AA.queueOf(c1.cards, EMP, T0, 'm1'), []);
    assert.deepEqual(writes(), []);
    const s2 = STF.staffOf(emp({ ord: true, expW: true, incW: true }, { biz: { status: 'active', features: Object.assign({}, FEAT, { cashClose: true }) } }), true);
    const c2 = ctxOf(s2, { feat: Object.assign({}, FEAT, { cashClose: true }) });
    const r2 = await ST.runTool('proposeAppAction', { action: 'inc', fields: { amt: 50, cat: 'מכירות' } }, c2);
    assert.equal(r2.proposed, true, JSON.stringify(r2)); assert.equal(c2.cards[0].q, undefined); assert.match(String(r2.note || ''), /סגירת/);
    assert.deepEqual(AA.queueOf(c2.cards, EMP, T0, 'm1'), []); assert.deepEqual(writes(), []);
  });
  it('תיקון 8ב סבב 1, ליקוי 1: אפליקציה בלי ew:1 (APK ישן) – לעובד אין exp / inc בהצהרה ובכרטיסים, רק הסבר; עם ew:1 – יש', async () => {
    db = fakeDb(base()); T.tdb = () => db;
    const F2 = Object.assign({}, FEAT, { cashClose: true });
    const who = emp({ ord: true, expW: true, incW: true }, { biz: { status: 'active', features: F2 } });
    const o = STF.staffOf(who), n = STF.staffOf(who, true);
    assert.deepEqual(o.acts, ['cust', 'ordC', 'open'], 'בלי ew – כמו main'); assert.deepEqual(o.old, ['exp', 'inc']); assert.equal(o.ew, false);
    assert.deepEqual(n.acts, ['exp', 'inc', 'cust', 'ordC', 'open']); assert.deepEqual(n.old, []); assert.equal(n.ew, true);
    const e = ST.declsOf(ST.toolsFor('app', Object.assign({}, P_MGR, { staff: o })), { agent: true }).find((x) => x.name === 'proposeAppAction').parameters.properties.action.enum;
    assert.deepEqual([...e], ['cust', 'ordC', 'open'], 'המודל לא מקבל exp / inc');
    const c = ctxOf(o, { feat: F2 });
    for (const [a, f] of [['exp', { amt: 50, sup: 'ספק' }], ['inc', { amt: 50, cat: 'מכירות' }]]) {
      const r = await AA.run('proposeAppAction', { action: a, fields: f }, c);
      assert.equal(r.error, 'no-perm', JSON.stringify(r)); assert.equal(r.note, STF.EW_OLD);
    }
    assert.equal(c.cards.length, 0, 'בלי כרטיס'); assert.deepEqual(writes(), []);
    // עובד בלי expW באפליקציה ישנה – ההסבר הרגיל (לא "לעדכן את האפליקציה")
    const o2 = STF.staffOf(emp({ ord: true, expW: false }));
    assert.deepEqual(o2.old, []);
    const r2 = await AA.run('proposeAppAction', { action: 'exp', fields: { amt: 50 } }, ctxOf(o2));
    assert.equal(r2.error, 'no-perm'); assert.notEqual(r2.note, STF.EW_OLD);
    // השער: ew רק כש-secChat מעביר ew:1 (input.ew === 1)
    assert.match(SRC_SEC, /await gate\(request, \{ consent: true, staff: true, ew: input\.ew === 1 \}\)/);
    assert.match(SRC_SEC, /staff: !!stf, staffEw: !!\(stf && stf\.ew\) \}/);
    const hh = { o: { ew: true }, cfgOf: SEC.cfgOf, T: { tdb: () => ({ doc: () => ({ get: async () => snapOf({ stf: true, agentUids: [EMP] }) }) }) }, deny: (r, m) => Object.assign(new Error(m), { reason: r }), pre: (r, m) => Object.assign(new Error(m), { reason: r }) };
    assert.ok((await STF.gate(who, hh)).stf.acts.includes('exp'));
    assert.ok(!(await STF.gate(who, Object.assign({}, hh, { o: {} }))).stf.acts.includes('exp'));
  });
  it('פעולה מותרת (הזמנת לקוח / לקוח חדש / פתיחת מסך) → כרטיס רגיל: בלי auto, בלי q, בלי רישום בתור', async () => {
    db = fakeDb(base()); T.tdb = () => db;
    const s = STF.staffOf(emp({ ord: true }));
    const c = ctxOf(s);
    const r = await ST.runTool('proposeAppAction', { action: 'ordC', fields: { fn: 'משה', phone: '0501234567', q: 'חלה' } }, c);
    assert.equal(r.proposed, true, JSON.stringify(r)); assert.equal(r.needsApproval, true); assert.ok(!r.recorded && !r.auto);
    const r2 = await ST.runTool('proposeAppAction', { action: 'cust', fields: { fn: 'משה', phone: '0501234567' } }, c);
    const r3 = await ST.runTool('proposeAppAction', { action: 'open', fields: { scr: 'ox' } }, c);
    assert.ok(r2.proposed && r3.proposed);
    assert.equal(c.cards.length, 3);
    for (const k of c.cards) { assert.equal(k.k, 'act'); assert.equal(k.q, undefined); assert.equal(k.auto, undefined); }
    assert.deepEqual(AA.queueOf(c.cards, EMP, T0, 'm1'), []);
    assert.deepEqual(writes(), []);
    const dup = await ST.runTool('proposeAppAction', { action: 'ordC', fields: { fn: 'משה', phone: '0501234567', q: 'חלה' } }, c);
    assert.equal(dup.duplicate, true); assert.equal(c.cards.length, 3);
  });
  it('ההרשאה נבדקת מול staff/{uid} טרי: ord שבוטל / עובד מושבת / "עצור הכל" / uid אחר → no-perm; הגבלת סניפים – מותר (שלב 8ב)', async () => {
    const s = STF.staffOf(emp({ ord: true }));
    const cases = [
      ['ord בוטל', { [`staff/${EMP}`]: { active: true, perms: { ord: false } } }],
      ['מושבת', { [`staff/${EMP}`]: { active: false, perms: { ord: true } } }],
      ['נמחק', { [`staff/${EMP}`]: undefined }],
      ['עצור הכל', { 'sec_cfg/wa': { stop: { on: true } } }],
    ];
    for (const [nm, x] of cases) {
      const init = base(x); for (const k of Object.keys(init)) if (init[k] === undefined) delete init[k];
      db = fakeDb(init); T.tdb = () => db;
      const c = ctxOf(s);
      const r = await ST.runTool('proposeAppAction', { action: 'ordC', fields: { fn: 'משה', phone: '0501234567' } }, c);
      assert.equal(r.error, 'no-perm', nm + ': ' + JSON.stringify(r)); assert.equal(c.cards.length, 0, nm);
    }
    db = fakeDb(base({ [`staff/${EMP}`]: { active: true, perms: { ord: true }, br: ['b1'] } })); T.tdb = () => db;
    const cb = ctxOf(s);
    const rb = await ST.runTool('proposeAppAction', { action: 'ordC', fields: { fn: 'משה', phone: '0501234567' } }, cb);
    assert.equal(rb.proposed, true, 'הגבלת סניפים: ' + JSON.stringify(rb));
    db = fakeDb(base()); T.tdb = () => db;
    const c = ctxOf(s, { who: { uid: EMP2, bizId: 'large-pami' }, uid: EMP2 });
    assert.equal((await AA.run('proposeAppAction', { action: 'ordC', fields: { phone: '0501234567' } }, c)).error, 'no-perm', 'ctx.staff של עובד אחר');
    const c2 = ctxOf(Object.assign({}, s, { acts: [] }));
    assert.equal((await AA.run('proposeAppAction', { action: 'ordC', fields: { phone: '0501234567' } }, c2)).error, 'no-perm', 'לא ברשימה שלו');
  });
  it('actDone – רק על כרטיס בהודעה שלו; אין לעובד actAuto / תור', async () => {
    const id = AA.cardId(EMP, T0, AA.ACTIONS.ordC, { phone: '0501234567' });
    db = fakeDb({ [`sec_chat/${EMP}/m/a1`]: { t: T0, role: 'a', cards: [{ k: 'act', id, a: 'ordC', f: { phone: '0501234567' } }] }, [`sec_chat/${EMP2}/m/a2`]: { t: T0, role: 'a', cards: [{ k: 'act', id, a: 'ordC', f: { phone: '0501234567' } }] } });
    const r = await AA.prefs(db, EMP, { op: 'actDone', mid: 'a1', id }, true, T0 + 1, false);
    assert.equal(r.st, 'ok');
    assert.equal(db.D.get(`sec_chat/${EMP}/m/a1`).cards[0].ast, 'ok');
    await assert.rejects(AA.prefs(db, EMP, { op: 'actDone', mid: 'a2', id }, true, T0 + 1, false), (e) => e.details.reason === 'not-found', 'הודעה של עובד אחר – לא נמצאת (sec_chat/{who.uid})');
    assert.equal(db.D.get(`sec_chat/${EMP2}/m/a2`).cards[0].ast, undefined);
    for (const op of ['actAuto', 'actQ', 'actClaim', 'actFin', 'actMan', 'actCancel']) assert.ok(!STF.opsFor(emp()).includes(op), op);
  });
});

describe('חלק ב\': תיקון השכר (החלטה 27.2) – המראה של השכר נטענת רק כשמתג השכר דלוק', () => {
  it('הקוד: טעינת sec_mirror/pay ב-secChat רק עם payOn; שאר המסלול בלי שינוי', () => {
    const body = SRC_SEC.slice(SRC_SEC.indexOf('async function secChat('), SRC_SEC.indexOf('const asOf = finFrom'));
    const L = body.split('\n').filter((l) => l.includes("sec_mirror/pay"));
    assert.equal(L.length, 1);
    assert.match(L[0], /^\s*else if \(payOn && !pay && cfg\.mirror\) \{ const ps = await db\.doc\('sec_mirror\/pay'\)\.get\(\);/);
    assert.ok(body.includes('if (!payOn) pay = null;'));
  });
  it('payroll דרך queryData: בלי pay בהקשר – not-available גם למנהל; עם pay – מחזיר (כמו קודם)', async () => {
    const old = T.tdb; T.tdb = () => fakeDb({});
    try {
      const base = { agent: true, now: T0, uid: MGR, who: { uid: MGR, bizId: 'large-pami' }, feat: FEAT, fin: FIN, brLimited: false, cards: [] };
      const off = await ST.runTool('queryData', { dataset: 'payroll', op: 'sum', field: 'amount' }, Object.assign({}, base, { pay: null }));
      assert.ok(off.error, JSON.stringify(off));
      const on = await ST.runTool('queryData', { dataset: 'payroll', op: 'sum', field: 'amount' }, Object.assign({}, base, { pay: PAY }));
      assert.ok(!on.error && JSON.stringify(on).includes('7000'), JSON.stringify(on));
    } finally { T.tdb = old; }
  });
});

describe('חלק ב\': ניצול – העלות של משימה ברקע של עובד נספרת לו', () => {
  const A = 'jb' + 'b'.repeat(16);
  it('עובד: useAdd עם העלות ובלי הוספת הודעה; מנהל: בלי useAdd', async () => {
    const calls = [];
    const o0 = STF.useAdd;
    STF.useAdd = (db, FV, m, uid, mc, cnt) => { calls.push({ m, uid, mc, cnt }); return Promise.resolve(); };
    try {
      const mk = (uid, x) => fakeDb(Object.assign({
        'sec_cfg/main': { agentUids: [uid], stf: true, stc: { [EMP]: { cv: STF.CONSENT_VER } }, mgr: { [MGR]: { cv: SEC.CONSENT_VER } } },
        'sec_cfg/cap': { capCents: 1000 }, [`staff/${EMP}`]: { active: true, name: 'רחל', perms: {} },
        ['sec_job/' + A]: { v: 1, uid, goal: 'משהו', steps: ['א'], state: 'queued', why: '', tools0: ['calc'], third: false, budget: 50000, spent: 0, runs: 0, lease: 0, lk: '', t: T0, exp: T0 + 864e5, mid: 'x', notes: [] },
      }, x || {}));
      const ai = async () => ({ text: 'סיימתי', calls: [], usage: { in: 1000, out: 100 }, sent: 1 });
      const opts = (db) => ({ core: SEC, now: () => T0, deadline: Number.MAX_SAFE_INTEGER, ai, runTool: ST.runTool, toolsFor: ST.toolsFor, bizId: 'large-pami', scope: { bizId: 'large-pami', prefix: '', biz: { features: FEAT } } });
      const db = mk(EMP);
      const out = await J.jobRun(db, opts(db));
      assert.deepEqual(out, { done: 1 });
      assert.equal(calls.length, 1, JSON.stringify(calls));
      assert.equal(calls[0].uid, EMP); assert.equal(calls[0].cnt, 0); assert.ok(calls[0].mc > 0); assert.match(calls[0].m, /^\d{4}-\d{2}$/);
      calls.length = 0;
      const dbm = mk(MGR, { [`admins/${MGR}`]: { role: 'manager' } });
      await J.jobRun(dbm, opts(dbm));
      assert.equal(calls.length, 0, 'מנהל – בלי שורה בטבלת העובדים');
    } finally { STF.useAdd = o0; }
  });
  it('useAdd: cnt 0 – רק עלות; 0 ו-0 – בלי כתיבה', async () => {
    const sets = [];
    const db = { doc: (p) => ({ set: async (v, o) => sets.push([p, v, o]) }) };
    const FV = { increment: (n) => ({ inc: n }) };
    await STF.useAdd(db, FV, '2026-12', EMP, 1234, 0);
    await STF.useAdd(db, FV, '2026-12', EMP, 0, 0);
    await STF.useAdd(db, FV, '2026-12', EMP, 0);
    assert.deepEqual(sets.map((x) => x[1].st[EMP]), [{ n: { inc: 0 }, mc: { inc: 1234 } }, { n: { inc: 1 }, mc: { inc: 0 } }]);
  });
});

describe('חלק ב\': סיכום הזיכרון היומי – גם לעובדים', () => {
  const DAY = '2026-12-02', t = Date.parse(DAY + 'T09:00:00Z');
  const base = (x) => Object.assign({
    'sec_cfg/main': { agentUids: [EMP], stf: true, stc: { [EMP]: { cv: STF.CONSENT_VER } }, mgr: {} },
    'sec_cfg/cap': { capCents: 1000 }, [`staff/${EMP}`]: { active: true, name: 'רחל' },
    [`sec_chat/${EMP}/m/u1`]: { t: t - 1, role: 'u', text: 'איך מכינים הזמנה ללקוח חדש?' },
    [`sec_chat/${EMP}/m/a1`]: { t, role: 'a', text: 'כך וכך', tl: ['getAppHelp'] },
  }, x || {});
  const run = (db, ai) => MEM.dayRun(db, { now: T0, core: SEC, ai });
  it('עובד פעיל עם הסכמה של עובדים – מסוכם ל-sec_mem/{uid} שלו', async () => {
    const db = fakeDb(base());
    const seen = [];
    const out = await run(db, async (o) => { seen.push(o); return { text: 'שאלה על הזמנה ללקוח חדש', usage: { in: 100, out: 10 } }; });
    assert.equal(out.sum, 1, JSON.stringify(out));
    assert.ok(seen[0].turns[0].text.includes('הזמנה ללקוח חדש'));
    const m = db.D.get(`sec_mem/${EMP}`);
    assert.equal(m.sumDay, DAY); assert.ok(m.items.some((i) => i.k === 'sum'));
  });
  for (const [nm, x, k] of [
    ['עובד מושבת', { [`staff/${EMP}`]: { active: false } }, 'not-staff'],
    ['המתג כבוי', { 'sec_cfg/main': { agentUids: [EMP], stf: false, stc: { [EMP]: { cv: STF.CONSENT_VER } }, mgr: {} } }, null],
    ['הסכמה בנוסח אחר', { 'sec_cfg/main': { agentUids: [EMP], stf: true, stc: { [EMP]: { cv: 'old' } }, mgr: {} } }, null],
    ['agent כבוי לו', { 'sec_cfg/main': { agentUids: ['zz'], stf: true, stc: { [EMP]: { cv: STF.CONSENT_VER } }, mgr: {} } }, null],
  ]) {
    it(nm + ' – בלי סיכום ובלי קריאה למודל', async () => {
      const db = fakeDb(base(x));
      let n = 0;
      const out = await run(db, async () => { n++; return { text: 'x', usage: {} }; });
      assert.equal(n, 0); assert.equal(db.D.get(`sec_mem/${EMP}`), undefined);
      if (k) assert.equal(out[k], 1, JSON.stringify(out));
    });
  }
});

// ---------- תיקוני סבב 1 (3.12.2026) ----------
describe('תיקון סבב 1, ליקוי 3: queryData לעובד – הספירה רק מהרשומות שלו, ורשומות שלו לא נחתכות בגלל אחרים', () => {
  let old;
  const at = (day) => Date.parse(day + 'T09:00:00Z');
  function mockDb(COLS, seen) {
    function q(col, st) {
      const nx = (o) => q(col, Object.assign({}, st, o));
      return { select: () => nx({}), orderBy: (f, d) => nx({ ob: f, dir: d }), where: (f, op, v) => nx({ w: (st.w || []).concat([[f, op, v]]) }), limit: (n) => nx({ lim: n }),
        get: async () => {
          seen.push({ col, w: st.w || [], ob: st.ob || '' });
          let L = Object.entries(COLS[col] || {}).map(([id, d]) => ({ id, d }));
          for (const [f, op, v] of st.w || []) L = L.filter((x) => (op === '>=' ? x.d[f] >= v : x.d[f] === v));
          if (st.ob) L.sort((a, b) => (b.d[st.ob] || 0) - (a.d[st.ob] || 0));
          if (st.lim) L = L.slice(0, st.lim);
          const docs = L.map((x) => ({ id: x.id, data: () => x.d, get: (f) => x.d[f] }));
          return { docs, size: docs.length, empty: !docs.length };
        } };
    }
    return { collection: (c) => q(c, {}) };
  }
  before(() => { old = T.tdb; });
  after(() => { T.tdb = old; });
  const big = (n, mk) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['x' + i, mk(i)]));
  it('עובד עם סניף b1: 2,500 הזמנות חדשות בסניף b2 לא נספרות ולא דוחקות את 3 ההזמנות הישנות שלו', async () => {
    const seen = [];
    const ord = Object.assign(big(2500, (i) => ({ at: at('2026-11-20') + i, status: 'done', total: 1, br: 'b2' })), { m1: { at: at('2026-01-02'), status: 'done', total: 10, br: 'b1' }, m2: { at: at('2026-01-03'), status: 'done', total: 20, br: 'b1' }, m3: { at: at('2026-01-04'), status: 'done', total: 30, br: 'b1' } });
    const db = mockDb({ ord, staff: {} }, seen); T.tdb = () => db;
    const s = STF.staffOf(brEmp({ ord: true }, ['b1']));
    const ctx = { agent: true, now: T0, uid: EMP, who: { uid: EMP }, feat: FEAT, staff: s, brLimited: false, fin: null, pay: null, cards: [] };
    const r = await ST.runTool('queryData', { dataset: 'orders', op: 'sum', field: 'total' }, ctx);
    assert.ok(!r.error, JSON.stringify(r));
    assert.equal(r.read, 3); assert.equal(r.matched, 3); assert.equal(r.truncated, false);
    assert.deepEqual((r.rows || []).map((x) => x.total).sort(), [10, 20, 30], JSON.stringify(r));
    const { _at, ...r0 } = r; assert.ok(!/2000|2500|2501|נקראו רק/.test(JSON.stringify(r0)), 'בלי מספר שמשקף את הסניף האחר');
    assert.ok(seen.every((x) => x.col !== 'ord' || x.w.some(([f, op, v]) => f === 'br' && op === '==' && v === 'b1')), 'הסינון נשלח למסד');
    // מנהל באותו מסד – כמו קודם: נקראות 2,000 האחרונות, ומסומן חלקי
    const m = await ST.runTool('queryData', { dataset: 'orders', op: 'count' }, Object.assign({}, ctx, { staff: undefined, uid: MGR, who: { uid: MGR } }));
    assert.equal(m.read, 2000); assert.equal(m.truncated, true);
  });
  it('משימות: עובד בלי tkS – read = רק שלו (2), גם כשיש 2,100 משימות של אחרים; עם tkS – גם מה ששלח', async () => {
    const seen = [];
    const tasks = Object.assign(big(2100, (i) => ({ cr: at('2026-11-20') + i, st: 'open', ow: EMP2, txt: 'אחר' })), { a: { cr: at('2026-01-02'), st: 'open', ow: EMP, txt: 'שלי 1' }, b: { cr: at('2026-01-03'), st: 'open', ow: EMP, txt: 'שלי 2' }, c: { cr: at('2026-01-04'), st: 'open', ow: EMP2, owner: EMP, dg: '1', txt: 'ששלחתי' } });
    const db = mockDb({ tasks, staff: {} }, seen); T.tdb = () => db;
    const ctx = (s) => ({ agent: true, now: T0, uid: EMP, who: { uid: EMP }, feat: FEAT, staff: s, brLimited: false, fin: null, pay: null, cards: [] });
    const r = await ST.runTool('queryData', { dataset: 'tasks', op: 'count' }, ctx(STF.staffOf(emp())));
    assert.equal(r.read, 2, JSON.stringify(r)); assert.equal(r.truncated, false);
    const { _at, ...r0 } = r; assert.ok(!/2100|2000|נקראו רק/.test(JSON.stringify(r0)));
    const r2 = await ST.runTool('queryData', { dataset: 'tasks', op: 'count' }, ctx(STF.staffOf(emp({ tkS: true }))));
    assert.equal(r2.read, 3, JSON.stringify(r2));
  });
  it('משמרות: עובד בלי shf – read = המופעים שלו, בלי "חלקי"', async () => {
    const shf = { s1: { u: EMP, nm: 'רחל', s: '08:00', e: '12:00', d: dayOf0(T0) }, s2: { u: EMP2, nm: 'דוד', s: '12:00', e: '16:00', d: dayOf0(T0) }, s3: { u: EMP2, nm: 'דוד', s: '16:00', e: '20:00', d: dayOf0(T0) } };
    const db = mockDb({ shf, staff: {} }, []); T.tdb = () => db;
    const r = await ST.runTool('queryData', { dataset: 'shifts', op: 'count' }, { agent: true, now: T0, uid: EMP, who: { uid: EMP }, feat: FEAT, staff: STF.staffOf(emp()), brLimited: false, fin: null, pay: null, cards: [] });
    assert.ok(!r.error, JSON.stringify(r));
    assert.equal(r.read, r.matched, JSON.stringify(r)); assert.equal(r.truncated, false);
  });
});
function dayOf0(ms) { return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); }

describe('תיקון סבב 1, ליקוי 1 והערות: מבנה הקוד ב-secChat / secPrefs', () => {
  const body = SRC_SEC.slice(SRC_SEC.indexOf('async function secChat('), SRC_SEC.indexOf('async function writeLogs('));
  it('ה-else של settle צמוד ל-if שלו (כמו ב-main), ו-useAdd של עובד בשורה נפרדת אחריו', () => {
    const L = body.split('\n');
    const i = L.findIndex((l) => l.startsWith("  if (mt && mode !== 'saving') u = await settle("));
    assert.ok(i > 0);
    assert.ok(L[i + 1].startsWith("  else { const [us, cs] = await Promise.all([db.doc('sec_cfg/use').get(), db.doc('sec_cfg/cap').get()]);"), L[i + 1]);
    assert.ok(L[i + 2].startsWith('  if (stf) await STF.useAdd('), L[i + 2]);
  });
  it('עובד: בלי שורות ביומן, בלי בנק התשובות; stfUse – לא למנהל עם הגבלת סניפים', () => {
    assert.match(body, /for \(const l of stf \? \[\] : logs\) b\.set\(db\.collection\('sec_log'\)/);
    assert.match(body, /if \(logs\.length && !stf\) await writeLogs\(/);
    assert.match(body, /if \(!pol\.sensitive && !deep && !stf\) \{/);
    assert.match(SRC_SEC, /if \(input\.op === 'stfUse' && brLimited\) throw deny\('branch-limited'/);
  });
  it('שלב 8ב: לעובד אף שורה ב-sec_log – הסכמה, זיכרון, משימות, actDone, קובץ, תקרה (בקוד)', () => {
    const cons = SRC_SEC.slice(SRC_SEC.indexOf('async function secConsent('), SRC_SEC.indexOf('async function secConsent(') + 3000);
    const stB = cons.slice(cons.indexOf('if (consented)'), cons.indexOf('return { ok: true, ver: STF.CONSENT_VER, at: t }'));
    assert.ok(stB.includes("stc: { [who.uid]"), 'הקטע של העובד');
    assert.equal(/sec_log/.test(stB.replace(/\/\/[^\n]*/g, '')), false, 'stfConsent');
    for (const k of ['MEM.OPS.includes(input.op)', "require('./lib/sec-agent-job').OPS.includes(input.op)", "require('./lib/sec-agent-act').OPS.includes(input.op)"]) {
      const l = SRC_SEC.split('\n').find((x) => x.includes('} else if (' + k + ')'));
      assert.ok(l, k); assert.match(l, /(if \(who\.role === 'manager'\)|&& who\.role === 'manager'\)) b\.set\(db\.collection\('sec_log'\)/, k);
    }
    for (const l of SRC_SEC.split('\n').filter((x) => /= await settle\(db, |await settle\(db, /.test(x) && !x.includes('async function'))) {
      const i = SRC_SEC.indexOf(l), sc = SRC_SEC.lastIndexOf('async function secChat(', i);
      if (sc > 0 && SRC_SEC.indexOf('\nasync function ', sc + 10) > i) assert.match(l, /settle\(db, stf \? '_stf' : who\.uid, mt,/, l.slice(0, 80));
    }
    const PT = fs.readFileSync(path.join(FN, 'lib', 'sec-prod-tools.js'), 'utf8');
    assert.match(PT, /if \(!ctx\.staff\) await db\.collection\('sec_log'\)\.doc\(\)\.set\(\{ t: Date\.now\(\), by: String\(ctx\.uid\), who: 'sec', act: 'attMake'/);
  });
});
