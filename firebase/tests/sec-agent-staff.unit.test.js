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
  'searchMail', 'readMail', 'draftMailReply', 'proposeMailAction', 'proposeNewEmail', 'noFeature', 'toNati', 'proposeFact', 'proposeCalendarEvent', 'proposeTask', 'getProducts', 'makeProductList', 'proposeAppAction'];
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
    assert.equal(STF.ACT_ON, false, 'פעולות לעובד – רק בחלק ב\'');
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
    assert.deepEqual([...L].sort(), ['calc', 'getAppHelp', 'getOrders', 'getStock', 'loanCalc', 'makeDocument', 'proposeJob', 'proposeMemory', 'queryData', 'readPage', 'refuseOffTopic', 'webSearch']);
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
    const m = ST.systemPrompt(o), s = ST.systemPrompt(Object.assign({}, o, { staff: true }));
    assert.ok(s.includes(STF.PROMPT_STAFF) && !m.includes(STF.PROMPT_STAFF));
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
    assert.deepEqual(STF.opsFor(emp()), ['memList', 'memAdd', 'memNo', 'memDel', 'memClear', 'jobList', 'jobStart', 'jobNo', 'jobCancel', 'attGet']);
    assert.deepEqual(STF.opsFor({ role: 'manager' }), []);
    const body = SRC_SEC.slice(SRC_SEC.indexOf('async function secPrefs('), SRC_SEC.indexOf('async function secChatLoad('));
    const iF = body.indexOf('STF.opsFor(who).includes(input.op)');
    assert.ok(iF > 0 && iF < body.indexOf("input.op === 'jobList'") && iF < body.indexOf("input.op === 'stfUse'") && iF < body.indexOf('permTy'), 'הסינון לפני כל op');
    for (const op of ['stfOn', 'stfUse', 'mirror', 'perm', 'tkCard', 'grp', 'cmt', 'actDone', 'actAuto', 'idn']) assert.ok(!STF.opsFor(emp()).includes(op), op);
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
    assert.ok(seen[0].system.includes(STF.PROMPT_STAFF));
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
