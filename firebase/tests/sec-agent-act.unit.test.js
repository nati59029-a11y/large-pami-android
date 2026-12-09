'use strict';
// גיטי כסוכנת כללית – שלב 7 (פעולות בכרטיס, 3.12.2026). בדיקות יחידה בלי אמולטור: Firestore מדומה בזיכרון, T.tdb מוחלף בזמן הבדיקה.
// בודק: פעולה לא ברשימה / שדה לא בסכמה / סכום לא תקין / בלי הרשאה (hasPerm, deny, "עצור הכל") – נדחים בשרת גם אם המודל ביקש;
// "לבד" רק ל-exp/inc בהגדרה מפורשת ועד התקרה (באגורות); אגורות בלי שגיאות עיגול; הכלי לא כותב (סטטי + "מסד מלכודת");
// שני קובצי ACTIONS זהים (שרת / מסך); אין גישה ל-Firestore בקובץ המסך; "דגל כבוי = main" (כלים, הנחיה); BLOCK3 בשלוש השורות של secretary.js.
process.env.FUNCTIONS_EMULATOR = 'true';
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const T = require('../functions/lib/tenant');
const ACTM = require('../functions/lib/sec-agent-act');
const AGM = require('../functions/lib/sec-agent-tools');
const ST = require('../functions/lib/sec-tools');
const { PERM_KEYS } = require('../functions/lib/roles');
const PERM = require('../functions/lib/sec-perm');

const FN = path.join(__dirname, '../functions');
const SRC = fs.readFileSync(path.join(FN, 'lib/sec-agent-act.js'), 'utf8');
const SECJS = fs.readFileSync(path.join(FN, 'secretary.js'), 'utf8');
const WWW = path.join(__dirname, '../../app-source/www');
const APPSRC = fs.readFileSync(path.join(WWW, 'sec-agent-act.js'), 'utf8');

// ---------- Firestore מדומה: docs = { 'admins/u1': {...} }. כל כתיבה נרשמת ----------
function fakeDb(docs) {
  const writes = [];
  const snap = (p) => { const d = docs[p]; return { exists: d !== undefined, data: () => (d ? JSON.parse(JSON.stringify(d)) : undefined), get: (k) => (d ? d[k] : undefined), id: p.split('/').pop() }; };
  const ref = (p) => ({ path: p, get: async () => snap(p), set: async (v) => { writes.push(['set', p, v]); docs[p] = v; }, update: async (v) => { writes.push(['update', p, v]); }, create: async (v) => { writes.push(['create', p, v]); } });
  // 7ב: שאילתה פשוטה (where == ... limit) על אוסף, batch (delete/create), ועדכון בטרנזקציה שנשמר במסמך (כדי לבדוק רצף פעולות)
  const query = (c, conds, lim) => ({ where: (k, op, v) => query(c, conds.concat([[k, v]]), lim), limit: (n) => query(c, conds, n),
    get: async () => { const L = Object.keys(docs).filter((p) => p.startsWith(c + '/') && p.split('/').length === c.split('/').length + 1 && docs[p] !== undefined && conds.every(([k, v]) => docs[p][k] === v)).slice(0, lim || 1e9).map((p) => Object.assign(snap(p), { ref: ref(p) })); return { docs: L, size: L.length, empty: !L.length }; } });
  const batch = () => { const ops = []; return { delete: (r) => ops.push(() => { writes.push(['b.delete', r.path]); delete docs[r.path]; }), create: (r, v) => ops.push(() => { if (docs[r.path] !== undefined) throw new Error('exists'); writes.push(['b.create', r.path, v]); docs[r.path] = v; }), set: (r, v) => ops.push(() => { writes.push(['b.set', r.path, v]); docs[r.path] = v; }), commit: async () => { ops.forEach((f) => f()); } }; };
  return { writes, docs, doc: ref, batch, collection: (c) => Object.assign(query(c, [], 0), { doc: (id) => ref(c + '/' + (id || 'x')) }), runTransaction: async (fn) => fn({ get: async (r) => snap(r.path), set: (r, v) => writes.push(['tx.set', r.path, v]), update: (r, v) => { writes.push(['tx.update', r.path, v]); if (docs[r.path]) docs[r.path] = Object.assign({}, docs[r.path], v); } }) };
}
const U = 'u1';
let db, old;
const NOW = Date.parse('2026-12-03T10:00:00Z');
const ctx0 = (o) => Object.assign({ agent: true, aq: true, cards: [], now: NOW, uid: U, who: { uid: U, bizId: 'b1', superadmin: false }, feat: { orders: true } }, o || {});
const seed = (perm, extra) => { db = fakeDb(Object.assign({ ['admins/' + U]: { email: 'x' }, 'sec_cfg/main': {} }, perm ? { ['sec_perm/' + U]: { perm } } : {}, extra || {})); };
before(() => { old = T.tdb; T.tdb = () => db; });
after(() => { T.tdb = old; });
const run = (action, fields, o) => ACTM.run('proposeAppAction', { action, fields }, ctx0(o));

describe('הרשימה הסגורה ACTIONS', () => {
  it('מוקפאת עמוק; כל need מ-PERM_KEYS (ב-open – לכל מסך); permType מ-sec-perm TYPES; הגל הראשון בלבד', () => {
    assert.deepEqual(ACTM.IDS, ['exp', 'inc', 'sup', 'cust', 'ordC', 'ordS', 'prc', 'open']);
    assert.ok(Object.isFrozen(ACTM.ACTIONS) && Object.isFrozen(ACTM.ACTIONS.exp.fields.amt) && Object.isFrozen(ACTM.SCREENS.ox));
    for (const d of Object.values(ACTM.ACTIONS)) {
      if (d.id === 'open') assert.equal(d.need, null); else assert.ok(PERM_KEYS.includes(d.need), d.id);
      if (d.permType) assert.ok(PERM.KEYS.includes(d.permType), d.id);
    }
    for (const s of Object.values(ACTM.SCREENS)) assert.ok(PERM_KEYS.includes(s.need));
    assert.equal(ACTM.ACTIONS.exp.need, 'expW'); assert.equal(ACTM.ACTIONS.inc.need, 'incW'); assert.equal(ACTM.ACTIONS.prc.need, 'prc');
    assert.equal(ACTM.ACTIONS.ordS.permType, 'ord'); assert.equal(ACTM.ACTIONS.ordS.money, true); assert.equal(ACTM.ACTIONS.ordC.permType, undefined);
    assert.deepEqual(ACTM.AUTO_IDS, ['exp', 'inc']);
    assert.deepEqual(ACTM.BLOCK3, ['proposeMemory', 'proposeAppAction']);
  });
  it('תאומים: ACTIONS ו-SCREENS בקובץ המסך זהים לשרת (מזהים, need, שדות, money, permType, screen)', () => {
    const win = {};
    vm.runInNewContext(APPSRC, { window: win, Event: function () {}, document: {}, localStorage: { getItem: () => null, setItem: () => {} } });
    const D = win.__secActDef;
    assert.ok(D && D.ACTIONS, 'קובץ המסך מייצא __secActDef');
    assert.deepEqual(JSON.parse(JSON.stringify(D.ACTIONS)), JSON.parse(JSON.stringify(ACTM.ACTIONS)));
    assert.deepEqual(JSON.parse(JSON.stringify(D.SCREENS)), JSON.parse(JSON.stringify(ACTM.SCREENS)));
    for (const ag of [0, 5, 12000, 12050, -3510, 30, 1234567]) assert.equal(D.agStr(ag), ACTM.agStr(ag));
    const f = { amt: 12050, sup: 'X', pay: 'cash' };
    assert.deepEqual(JSON.parse(JSON.stringify(D.showOf(D.ACTIONS.exp, f))), ACTM.showOf(ACTM.ACTIONS.exp, f));
  });
});

describe('סכומים באגורות', () => {
  it('0.1+0.2, ‏120, ‏120.5, מחרוזת, שלילי; יותר מ-2 ספרות / לא מספר – null', () => {
    assert.equal(ACTM.toAgorot(0.1 + 0.2), 30);
    assert.equal(ACTM.toAgorot(120), 12000); assert.equal(ACTM.toAgorot(120.5), 12050); assert.equal(ACTM.toAgorot('120.5'), 12050);
    assert.equal(ACTM.toAgorot('1,200.05 ₪'), 120005); assert.equal(ACTM.toAgorot(-35.1), -3510); assert.equal(ACTM.toAgorot('-35.10'), -3510);
    for (const v of [120.555, '120.555', 'abc', NaN, Infinity, '', null, {}, '1e3']) assert.equal(ACTM.toAgorot(v), null, String(v));
    assert.equal(ACTM.agStr(12050), '120.50'); assert.equal(ACTM.agStr(12000), '120'); assert.equal(ACTM.agStr(-3510), '-35.10'); assert.equal(ACTM.agStr(5), '0.05');
  });
});

describe('proposeAppAction – דחייה בשרת', () => {
  beforeEach(() => seed());
  it('פעולה לא ברשימה / דגל כבוי → not-available, בלי כרטיס', async () => {
    const c = ctx0();
    assert.equal((await ACTM.run('proposeAppAction', { action: 'deleteAll', fields: {} }, c)).error, 'not-available');
    assert.equal((await ACTM.run('proposeAppAction', { action: '__proto__' }, c)).error, 'not-available');
    assert.equal((await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 1 } }, ctx0({ agent: false }))).error, 'not-available');
    assert.equal(c.cards.length, 0);
  });
  it('שדה לא בסכמה / סוג שגוי / מחוץ לטווח / חסר / תאריך / מינוס בלי ספק → bad-field', async () => {
    const cases = [
      ['exp', { amt: 120, sup: 'X', hack: 1 }], ['exp', { amt: 120.555 }], ['exp', { amt: 'מאה' }], ['exp', { amt: ACTM.AG_MAX / 100 + 1 }],
      ['exp', {}], ['exp', { amt: 10, date: '2026-13-01' }], ['exp', { amt: 10, date: '2020-01-01' }], ['exp', { amt: -10 }],
      ['inc', { amt: -10 }], ['inc', { amt: 0 }], ['exp', { amt: 10, pay: 'bitcoin' }], ['prc', { prod: 'חלה', price: -1 }], ['prc', { prod: 'חלה' }],
      ['open', { scr: 'adminPanel' }], ['open', {}], ['sup', { name: '' }], ['exp', 'not-object'], ['cust', { fn: 'a' }],
    ];
    for (const [a, f] of cases) { const c = ctx0(); const r = await ACTM.run('proposeAppAction', { action: a, fields: f }, c); assert.equal(r.error, 'bad-field', a + ' ' + JSON.stringify(f)); assert.equal(c.cards.length, 0); }
  });
  it('זיכוי: מינוס מותר רק בהוצאה לספק', async () => {
    const c = ctx0(); const r = await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: -35.1, sup: 'טחנות' } }, c);
    assert.equal(r.proposed, true); assert.equal(c.cards[0].f.amt, -3510);
  });
  it('בלי הרשאה: לא מנהל (אין admins), SA_ONLY לא רלוונטי, deny ב-sec-perm, "עצור הכל", הגבלת סניפים, תוספת כבויה', async () => {
    seed(null, { ['admins/' + U]: undefined }); delete db.docs['admins/' + U];
    assert.equal((await run('exp', { amt: 10 })).error, 'no-perm');
    seed({ ord: { m: 'deny' } });
    assert.equal((await run('ordS', { sup: 'טחנות' })).error, 'no-perm');
    assert.equal((await run('exp', { amt: 10 })).proposed, true, 'deny של סוג אחר לא חוסם');
    seed({ fin: { m: 'deny' } });
    assert.equal((await run('exp', { amt: 10 })).error, 'no-perm'); assert.equal((await run('inc', { amt: 10 })).error, 'no-perm');
    seed(null, { 'sec_cfg/wa': { stop: { on: true } } });
    assert.equal((await run('sup', { name: 'ספק' })).error, 'no-perm');
    seed();
    assert.equal((await run('exp', { amt: 10 }, { brLimited: true })).error, 'no-perm');
    assert.equal((await run('cust', { phone: '0501234567' }, { feat: {} })).error, 'not-available');
    assert.equal((await run('open', { scr: 'ox' }, { feat: {} })).error, 'not-available');
  });
  it('הצלחה: כרטיס k:"act" עם מזהה קבוע, שדות נקיים (אגורות שלמות), הצגה בעברית ב-₪; לא יותר מ-3 כרטיסים', async () => {
    const c = ctx0();
    const r = await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 120, sup: ' ספק\u0000 X ', pay: 'cash', note: 'א'.repeat(500) } }, c);
    assert.equal(r.proposed, true); assert.equal(r.needsApproval, true); assert.equal(r.recorded, false);
    const k = c.cards[0];
    assert.equal(k.k, 'act'); assert.match(k.id, /^ac[0-9a-f]{16}$/); assert.equal(k.a, 'exp'); assert.equal(k.auto, undefined);
    assert.deepEqual(Object.keys(k.f).sort(), ['amt', 'note', 'pay', 'sup']); assert.equal(k.f.amt, 12000); assert.ok(Number.isSafeInteger(k.f.amt));
    assert.equal(k.f.sup, 'ספק X'); assert.equal(k.f.note.length, 200);
    assert.deepEqual(r.show.slice(0, 2), [['סכום', '₪120'], ['ספק', 'ספק X']]);
    await run('inc', { amt: 1 }, { cards: c.cards }); await run('inc', { amt: 2 }, { cards: c.cards });
    assert.equal((await ACTM.run('proposeAppAction', { action: 'inc', fields: { amt: 3 } }, Object.assign(ctx0(), { cards: c.cards }))).error, 'too-many');
  });
});

describe('"לבד" – רק exp/inc, רק בהגדרה מפורשת ועד התקרה', () => {
  it('בלי הגדרה (שאלה נרשמת) / approve / מעל התקרה / "עצור הכל" → כרטיס רגיל; עד התקרה → auto', async () => {
    seed(null, { 'sec_cfg/main': { mgr: { [U]: { cv: 1 } } } });
    let r = await run('exp', { amt: 120, sup: 'X' }); assert.equal(r.recorded, false);
    assert.ok(db.writes.length > 0, 'בלי הגדרה – PERM.ask (שאלה למנהל), כמו היום');
    seed({ fin: { m: 'approve' } }); assert.equal((await run('exp', { amt: 120, sup: 'X' })).recorded, false);
    seed({ fin: { m: 'auto', cap: 100 } }); assert.equal((await run('exp', { amt: 100.01, sup: 'X' })).recorded, false, 'מעל התקרה באגורה');
    seed({ fin: { m: 'auto', cap: 100 } }); const c = ctx0(); r = await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 100, sup: 'X' } }, c);
    assert.equal(r.recorded, true); assert.equal(c.cards[0].q, true); assert.equal(c.cards[0].auto, undefined, '7ב: לא auto – מכשיר ישן לא מפעיל את המסלול של שלב 7');
    seed({ fin: { m: 'auto', cap: 100 } }); assert.equal((await run('inc', { amt: 50, cat: 'קופה' })).recorded, true);
    seed({ fin: { m: 'auto' } }); assert.equal((await run('exp', { amt: 1, sup: 'X' })).recorded, false, 'auto בלי תקרה – לא לבד (סכום לא ניתן לבדיקה)');
  });
  it('פעולות אחרות לעולם לא auto – גם כשכל הסוגים "לבד"', async () => {
    const all = {}; for (const k of PERM.KEYS) all[k] = { m: 'auto', cap: 1e6 };
    seed(all);
    for (const [a, f] of [['sup', { name: 'ספק' }], ['cust', { phone: '050' }], ['ordC', { fn: 'א' }], ['prc', { prod: 'חלה', price: 5 }], ['open', { scr: 'ox' }]]) {
      const c = ctx0(); const r = await ACTM.run('proposeAppAction', { action: a, fields: f }, c); assert.equal(r.proposed, true, a); assert.equal(r.recorded, false, a); assert.equal(c.cards[0].auto, undefined, a); assert.equal(c.cards[0].q, undefined, a);
    }
    seed({ ord: { m: 'auto', cap: 1e6 } }); assert.equal((await run('ordS', { sup: 'טחנות' })).recorded, false, 'ord – תמיד באישור');
  });
  it('autoOf: money בלי permType fin, או סכום לא ידוע → לא auto; השוואה באגורות שלמות', () => {
    const rec = { perm: { fin: { m: 'auto', cap: 0.3 } } };
    assert.equal(ACTM.autoOf(ACTM.ACTIONS.exp, { amt: 30 }, rec, false).d, 'auto', '0.1+0.2 ₪ = התקרה 0.3');
    assert.equal(ACTM.autoOf(ACTM.ACTIONS.exp, { amt: 31 }, rec, false).d, 'approve');
    assert.equal(ACTM.autoOf(ACTM.ACTIONS.exp, {}, rec, false).d, 'approve');
    assert.equal(ACTM.autoOf(ACTM.ACTIONS.exp, { amt: 10 }, rec, true).d, 'approve', '"עצור הכל"');
    assert.equal(ACTM.autoOf(ACTM.ACTIONS.prc, { price: 10 }, rec, false).d, 'approve');
    assert.equal(ACTM.autoOf(ACTM.ACTIONS.ordS, { sup: 'x' }, { perm: { ord: { m: 'auto', cap: 1e6 } } }, false).d, 'approve');
  });
});

describe('אין כתיבה עסקית ואין מסלול כתיבה חדש', () => {
  it('סטטי (שרת): כתיבה רק ב-prefs, ורק tx.update על ההודעה של המשתמש (sec_chat/{uid}/m/{mid})', () => {
    const runSrc = SRC.slice(SRC.indexOf('async function run('), SRC.indexOf('// הצגה בעברית'));
    assert.doesNotMatch(runSrc, /\.(set|update|add|delete|create|batch|runTransaction)\(/, 'run לא כותב (חוץ מ-PERM.ask – שאלה קיימת במסך ההרשאות)');
    const pr = SRC.slice(SRC.indexOf('async function prefs('), SRC.indexOf('module.exports'));
    const w = pr.match(/\b(tx|db|b)\.(set|update|add|delete|create|batch)\(/g) || [];
    // 7ב: גם tx.update על רשומת התור (sec_actq) וניקוי רשומות שהסתיימו (b.delete) – אין כתיבה לנתוני העסק
    assert.ok(w.length && w.every((x) => ['tx.update(', 'db.batch(', 'b.delete('].includes(x)), JSON.stringify(w));
    // תיקון סבב 1: כתיבה נוספת יחידה – סימון "Android פעיל" במסמך m_{uid} של התור
    assert.deepEqual(pr.match(/\.set\(/g), ['.set('], 'רק metaRef(...).set'); assert.match(pr, /metaRef\(db, uid\)\.set\(\{ ph: t \}, \{ merge: true \}\)/);
    assert.doesNotMatch(pr, /db\.(doc|collection)\((?!QCOLL|PERM\.COLL|'sec_cfg\/|'admins\/|`sec_chat)/, 'רק ההודעה, התור, ההרשאות וההגדרות');
    assert.match(pr, /const mRef = db\.doc\(`sec_chat\/\$\{uid\}\/m\/\$\{mid\}`\)/);
    assert.doesNotMatch(SRC, /input\.uid/);
  });
  it('סטטי (מסך): אין Firestore / fsx / fetch בקובץ המסך; secPrefs רק עם actAuto / actDone', () => {
    assert.doesNotMatch(APPSRC, /\bfsx\(|firestore|FSB\(|FSR\(|\bfetch\(|XMLHttpRequest|:commit|localStorage\.setItem\(KEY/);
    const ops = [...APPSRC.matchAll(/fnCall\('secPrefs',\{op:'([a-zA-Z]+)'/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(ops)].sort(), ['actAuto', 'actCancel', 'actClaim', 'actDone', 'actFin', 'actMan', 'actQ']);
  });
  it('הרצה עם "מסד מלכודת": run לא קורא לכתיבה כשיש הגדרה', async () => {
    seed({ fin: { m: 'approve' } }); db.writes.length = 0;
    await run('exp', { amt: 120, sup: 'X' }); await run('sup', { name: 'ספק' }); await run('prc', { prod: 'חלה', price: 5 });
    assert.deepEqual(db.writes, []);
  });
});

describe('ops actDone / actAuto', () => {
  const MID = 'a1', CID = 'ac' + '1'.repeat(16), DEV = 'dDEVICE0001';
  const msg = (card) => ({ [`sec_chat/${U}/m/${MID}`]: { t: NOW - 60000, role: 'a', cards: [Object.assign({ k: 'act', id: CID, a: 'exp', f: { amt: 12000 } }, card || {})] } });
  it('actDone: מסמן ast:"ok"; כבר מסומן → already; כרטיס של מישהו אחר / מזהה לא תקין → נדחה', async () => {
    seed(null, msg());
    const r = await ACTM.prefs(db, U, { op: 'actDone', mid: MID, id: CID, tid: 'tx_1' }, true, NOW);
    assert.equal(r.st, 'ok'); const up = db.writes.find((w) => w[0] === 'tx.update');
    assert.equal(up[1], `sec_chat/${U}/m/${MID}`); assert.equal(up[2].cards[0].ast, 'ok'); assert.equal(up[2].cards[0].atid, 'tx_1');
    seed(null, msg({ ast: 'ok' })); assert.equal((await ACTM.prefs(db, U, { op: 'actDone', mid: MID, id: CID }, true, NOW)).already, true); assert.deepEqual(db.writes, []);
    seed(null, msg()); await assert.rejects(ACTM.prefs(db, 'u2', { op: 'actDone', mid: MID, id: CID }, true, NOW), /לא נמצא/);
    await assert.rejects(ACTM.prefs(db, U, { op: 'actDone', mid: '../x', id: CID }, true, NOW), /ערך לא תקין/);
  });
  it('actAuto: רק כרטיס auto, דגל דלוק, הרשאה טרייה; תפיסה שנייה → taken (רשומה אחת); הגדרה שהשתנתה → לא auto', async () => {
    seed({ fin: { m: 'auto', cap: 500 } }, msg({ auto: true }));
    assert.equal((await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW)).auto, true);
    seed({ fin: { m: 'auto', cap: 500 } }, msg({ auto: true, ast: 'cl' }));
    const r2 = await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW); assert.equal(r2.auto, false); assert.equal(r2.taken, true);
    seed({ fin: { m: 'auto', cap: 50 } }, msg({ auto: true })); assert.equal((await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW)).auto, false, 'התקרה ירדה');
    seed({ fin: { m: 'auto', cap: 500 } }, Object.assign(msg({ auto: true }), { 'sec_cfg/wa': { stop: { on: true } } })); assert.equal((await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW)).auto, false, '"עצור הכל"');
    seed({ fin: { m: 'auto', cap: 500 } }, msg()); assert.equal((await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW)).auto, false, 'כרטיס בלי auto');
    seed({ fin: { m: 'auto', cap: 500 } }, msg({ auto: true })); assert.equal((await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, false, NOW)).auto, false, 'דגל כבוי');
    seed({ fin: { m: 'auto', cap: 500 } }, msg({ auto: true, a: 'sup', f: { name: 'x' } })); assert.equal((await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW)).auto, false, 'לא exp/inc');
  });
});

describe('תיקוני סבב 1 (שרת)', () => {
  const MID = 'a1', CID = 'ac' + '1'.repeat(16), DEV = 'dDEVICE0001', DEV2 = 'dDEVICE0002';
  const msg = (card, t) => ({ [`sec_chat/${U}/m/${MID}`]: { t: t === undefined ? NOW - 60000 : t, role: 'a', cards: [Object.assign({ k: 'act', id: CID, a: 'exp', f: { amt: 12000 }, auto: true }, card || {})] } });
  const upd = () => (db.writes.find((w) => w[0] === 'tx.update') || [])[2];
  it('ליקוי 4 – ₪: סבולת קבועה; פסיק רק מפריד אלפים', () => {
    for (const v of [12345.678, 10000.005, 499999.995, 0.001, '1,20', '1,2,3', '12,34', '1,2345', ',100', '100,', '1.2.3']) assert.equal(ACTM.toAgorot(v), null, JSON.stringify(v));
    assert.equal(ACTM.toAgorot('1,200.05'), 120005); assert.equal(ACTM.toAgorot('1,234,567.50 ₪'), 123456750); assert.equal(ACTM.toAgorot(0.1 + 0.2), 30);
    assert.equal(ACTM.toAgorot(499999.99), 49999999); assert.equal(ACTM.toAgorot(1234.56), 123456);
  });
  it('ליקוי 4 – בכלי: 12345.678 / "1,20" נדחים (bad-field, בלי כרטיס); 0 בהוצאה נדחה', async () => {
    seed();
    for (const amt of [12345.678, '1,20', '1,2,3', 10000.005, 0, '0.00']) { const c = ctx0(); assert.equal((await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt } }, c)).error, 'bad-field', String(amt)); assert.equal(c.cards.length, 0); }
    const c = ctx0(); assert.equal((await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: '1,200.05' } }, c)).proposed, true); assert.equal(c.cards[0].f.amt, 120005);
  });
  it('ליקוי 2 – מזהה קבוע (משתמש + תור + פעולה + שדות מנורמלים); כרטיס זהה באותו תור לא נוסף', async () => {
    seed({ fin: { m: 'auto', cap: 500 } });
    const c = ctx0();
    const r1 = await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 120, sup: 'טחנות' } }, c);
    const r2 = await ACTM.run('proposeAppAction', { action: 'exp', fields: { sup: ' טחנות ', amt: '120.00' } }, c); // אותם שדות אחרי נרמול, בסדר אחר
    assert.equal(r1.recorded, true); assert.equal(r2.duplicate, true); assert.equal(r2.recorded, true); assert.equal(c.cards.length, 1, 'כרטיס "לבד" אחד – לא שניים');
    const id = c.cards[0].id;
    assert.equal(id, ACTM.cardId(U, NOW, ACTM.ACTIONS.exp, { amt: 12000, sup: 'טחנות' }));
    const c2 = ctx0(); await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 120, sup: 'טחנות' } }, c2); assert.equal(c2.cards[0].id, id, 'דטרמיניסטי');
    const c3 = ctx0({ now: NOW + 1 }); await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 120, sup: 'טחנות' } }, c3); assert.notEqual(c3.cards[0].id, id, 'תור אחר');
    await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 121, sup: 'טחנות' } }, c); assert.equal(c.cards.length, 2, 'סכום אחר – כרטיס אחר');
    assert.notEqual(ACTM.cardId('u2', NOW, ACTM.ACTIONS.exp, { amt: 12000, sup: 'טחנות' }), id);
  });
  it('ליקוי 3 – התפיסה נקשרת למכשיר (adev); מכשיר שני → taken, mine:false; בלי מזהה מכשיר → נדחה', async () => {
    seed({ fin: { m: 'auto', cap: 500 } }, msg());
    assert.equal((await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW)).auto, true);
    assert.equal(upd().cards[0].ast, 'cl'); assert.equal(upd().cards[0].adev, DEV);
    seed({ fin: { m: 'auto', cap: 500 } }, msg({ ast: 'cl', adev: DEV }));
    const r = await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV2 }, true, NOW); assert.equal(r.taken, true); assert.equal(r.mine, false); assert.deepEqual(db.writes, []);
    assert.equal((await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW)).mine, true);
    await assert.rejects(ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID }, true, NOW), /ערך לא תקין/);
    await assert.rejects(ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: '../x' }, true, NOW), /ערך לא תקין/);
  });
  it('actDone אחרי "לבד" שנעצר (man) → "בוצע" ולא "נרשם לבד"', async () => {
    seed(null, msg({ ast: 'cl', adev: DEV })); const r = await ACTM.prefs(db, U, { op: 'actDone', mid: MID, id: CID, man: true }, true, NOW);
    assert.equal(r.auto, false); assert.equal(upd().cards[0].aok, undefined); assert.equal(upd().cards[0].ast, 'ok');
    seed(null, msg({ ast: 'cl', adev: DEV })); assert.equal((await ACTM.prefs(db, U, { op: 'actDone', mid: MID, id: CID }, true, NOW)).auto, true); assert.equal(upd().cards[0].aok, true);
  });
  it('הערות: actAuto בודק שוב hasPerm / הגבלת סניפים; מגבלת זמן לתפיסה (10 דקות)', async () => {
    const P = { fin: { m: 'auto', cap: 500 } };
    seed(P, msg()); delete db.docs['admins/' + U];
    let r = await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW); assert.equal(r.auto, false); assert.equal(r.why, 'no-perm'); assert.equal(upd().cards[0].auto, false);
    seed(P, Object.assign(msg(), { ['admins/' + U]: { br: ['b1'] } }));
    r = await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW); assert.equal(r.why, 'no-perm', 'הגבלת סניפים');
    seed(P, Object.assign(msg(), { ['admins/' + U]: { br: ['b1'] } }));
    assert.equal((await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW, true)).auto, true, 'מנהל־על');
    seed(P, msg({}, NOW - ACTM.AUTO_MS - 1));
    r = await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW); assert.equal(r.auto, false); assert.equal(r.why, 'stale');
    seed(P, msg({}, NOW - ACTM.AUTO_MS + 1000)); assert.equal((await ACTM.prefs(db, U, { op: 'actAuto', mid: MID, id: CID, dev: DEV }, true, NOW)).auto, true);
  });
  it('הערה: ctx.brLimited אכן מוגדר ב-ctx של secChat (הבדיקה בכלי לא מתה)', () => {
    assert.match(SECJS, /Object\.assign\(ctx, \{ attNew, attFiles, attSeen: new Set\(\), brLimited \}\)/);
  });
});

describe('דגל כבוי = main; חיבור', () => {
  it('toolsFor / declsOf / systemPrompt בלי הדגל – בלי proposeAppAction ובלי שורה 18', () => {
    for (const o of [{}, { pay: true, emp: true, sens: true, notes: true, pend: true, mail: true }, { brLimited: true }]) {
      const a = ST.toolsFor('app', o), b = ST.toolsFor('app', Object.assign({ agent: false }, o));
      assert.deepEqual(a, b); assert.ok(!a.includes('proposeAppAction'));
      const p = ST.systemPrompt({ name: 'גיטי', today: '2026-12-03', q: 'x', pol: ST.policyOf('x') });
      assert.ok(!p.includes('18. פעולות באפליקציה'));
    }
    const L = ST.toolsFor('app', { agent: true, feat: {} });
    assert.ok(L.includes('proposeAppAction'));
    assert.deepEqual(L.slice(-6), ['queryData', 'calc', 'webSearch', 'readPage', 'sendWebFile', 'refuseOffTopic'] /* 8.12.2026: sendWebFile (sec-agent-grpfile) אחרון */, 'הסדר של data/web בסוף לא זז');
    const d = ST.declsOf(L, { agent: true }).find((x) => x.name === 'proposeAppAction');
    assert.ok(!d.parameters.properties.action.enum.includes('cust'), 'תוספת orders כבויה – אין פעולות הזמנות בהצהרה');
    assert.ok(ST.systemPrompt({ name: 'גיטי', today: '2026-12-03', q: 'x', pol: ST.policyOf('x'), agent: true }).includes('18. פעולות באפליקציה'));
    assert.ok(!ST.toolsFor('app', { agent: true, brLimited: true, feat: {} }).includes('proposeAppAction'));
    assert.ok(AGM.includes(ACTM));
  });
  it('secretary.js: BLOCK3 בשלוש השורות של thirdUsed; ניתוב ops אחד על who.uid; אין פונקציה חדשה', () => {
    assert.equal(SECJS.split('\n').filter((l) => l.includes("require('./lib/sec-agent-act').BLOCK3")).length, 3);
    assert.match(SECJS, /require\('\.\/lib\/sec-agent-act'\)\.OPS\.includes\(input\.op\)\) \{ out = await require\('\.\/lib\/sec-agent-act'\)\.prefs\(db, who\.uid, input, AG\.agentOn\(cfg, who\.uid\), t, who\.superadmin === true\);/);
    assert.doesNotMatch(SRC, /onCall|onSchedule|exports\.[a-z]+\s*=/);
    assert.doesNotMatch(SECJS, /indexOf\('proposeMemory'\)/, 'השורות הישנות הוחלפו');
  });
});

// ---------- שלב 7ב: "לבד" בתור בענן (sec_actq) – המכשיר קולט לבד, פעם אחת ----------
describe('7ב: רישום "לבד" בתור בענן', () => {
  const P = { fin: { m: 'auto', cap: 500 } };
  const DEV = 'dDEVICE0001', DEV2 = 'dDEVICE0002';
  it('מזהה קבוע: אותה בקשה באותו תור → כרטיס אחד ורשומת תור אחת במזהה הכרטיס; queueOf רק לכרטיס q תקין', async () => {
    seed(P); const c = ctx0();
    const r1 = await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 120, sup: 'טחנות', inv: '77' } }, c);
    const r2 = await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: '120.00', sup: 'טחנות', inv: '77' } }, c);
    assert.equal(r1.recorded, true); assert.equal(r1.needsApproval, false); assert.equal(r2.duplicate, true); assert.equal(c.cards.length, 1);
    assert.match(r1.note, /נרשם/);
    const q = ACTM.queueOf(c.cards, U, NOW, 'a1');
    assert.equal(q.length, 1); assert.equal(q[0].id, c.cards[0].id);
    assert.deepEqual(q[0].doc, { v: 1, uid: U, a: 'exp', f: { amt: 12000, sup: 'טחנות', inv: '77' }, st: 'new', t: NOW, mid: 'a1' });
    assert.deepEqual(ACTM.queueOf([{ k: 'act', id: c.cards[0].id, a: 'exp', f: { amt: 1 } }], U, NOW, 'a1'), [], 'בלי q – לא לתור');
    assert.deepEqual(ACTM.queueOf([{ k: 'act', id: 'bad', a: 'exp', f: { amt: 1 }, q: true }, { k: 'act', id: 'ac' + '2'.repeat(16), a: 'sup', f: { name: 'x' }, q: true }, { k: 'act', id: 'ac' + '3'.repeat(16), a: 'inc', f: { amt: 1.5 }, q: true }], U, NOW, 'a1'), [], 'מזהה / פעולה / סכום לא תקינים');
    assert.deepEqual(ACTM.queueOf(c.cards, '../x', NOW, 'a1'), []);
    assert.equal(ACTM.queueOf(c.cards, U, NOW, '../m')[0].doc.mid, '');
  });
  it('לא "לבד" (כרטיס רגיל / דחייה): מעל התקרה, approve, בלי הגדרה, deny, "עצור הכל", ברקע, אחרי צד שלישי, חסר ספק/קטגוריה, תור מלא', async () => {
    const q0 = async (o, fields, a) => { const c = ctx0(o); const r = await ACTM.run('proposeAppAction', { action: a || 'exp', fields: fields || { amt: 120, sup: 'X' } }, c); return { r, q: c.cards.some((k) => k.q === true) }; };
    seed({ fin: { m: 'auto', cap: 100 } }); let x = await q0({}, { amt: 100.01, sup: 'X' }); assert.equal(x.r.recorded, false); assert.equal(x.q, false);
    seed({ fin: { m: 'approve' } }); x = await q0(); assert.equal(x.q, false); assert.equal(x.r.needsApproval, true);
    seed(null, { 'sec_cfg/main': { mgr: { [U]: { cv: 1 } } } }); x = await q0(); assert.equal(x.q, false, 'בלי הגדרה – שאלה, כרטיס');
    seed({ fin: { m: 'deny' } }); x = await q0(); assert.equal(x.r.error, 'no-perm'); assert.equal(x.q, false);
    seed(P, { 'sec_cfg/wa': { stop: { on: true } } }); x = await q0(); assert.equal(x.r.error, 'no-perm'); assert.equal(x.q, false);
    seed(P); x = await q0({ bg: true }); assert.equal(x.q, false, 'משימה ברקע – תמיד כרטיס');
    seed(P); x = await q0({ third: true }); assert.equal(x.q, false, 'אחרי תוכן צד שלישי');
    seed(P); x = await q0({}, { amt: 120 }); assert.equal(x.q, false); assert.match(x.r.note, /חסר ספק או קטגוריה/);
    seed(P); x = await q0({}, { amt: 120 }, 'inc'); assert.equal(x.q, false); assert.match(x.r.note, /חסרה קטגוריה/);
    seed(P); x = await q0({}, { amt: 120, cat: 'קופה' }, 'inc'); assert.equal(x.q, true);
    const full = {}; for (let i = 0; i < ACTM.QMAX; i++) full['sec_actq/ac' + String(i).padStart(16, '0')] = { uid: U, st: 'new', a: 'exp', f: { amt: 1 }, t: NOW };
    seed(P, full); x = await q0(); assert.equal(x.q, false, 'תור מלא'); assert.match(x.r.note, /ממתינים/);
    const other = {}; for (let i = 0; i < ACTM.QMAX; i++) other['sec_actq/ac' + String(i).padStart(16, '0')] = { uid: 'u2', st: 'new', a: 'exp', f: { amt: 1 }, t: NOW };
    seed(P, other); x = await q0(); assert.equal(x.q, true, 'תור של משתמש אחר לא נספר');
    seed(P); x = await q0({ agent: false }); assert.equal(x.r.error, 'not-available', 'דגל כבוי – אין כלי ואין תור');
  });
  const CID = 'ac' + 'a'.repeat(16);
  const item = (o) => ({ [`sec_actq/${CID}`]: Object.assign({ v: 1, uid: U, a: 'exp', f: { amt: 12000, sup: 'X' }, st: 'new', t: NOW - 1000, mid: 'a1' }, o || {}) });
  const op = (o, uid, on) => ACTM.prefs(db, uid || U, Object.assign({ k: 'and' }, o), on === undefined ? true : on, NOW);
  it('שני מכשירים קולטים יחד → תפיסה אחת (השני taken / already); סימון רק מהמכשיר שקלט', async () => {
    seed(null, item());
    const L = await op({ op: 'actQ', dev: DEV });
    assert.equal(L.on, true); assert.deepEqual(L.items.map((i) => [i.id, i.st, i.f.amt]), [[CID, 'new', 12000]]);
    const a = await op({ op: 'actClaim', id: CID, dev: DEV }), b = await op({ op: 'actClaim', id: CID, dev: DEV2 }); // במקביל באמת – בבדיקת האמולטור (sec-agent-act-chat)
    assert.equal(a.claimed, true); assert.equal(a.item.f.amt, 12000); assert.equal(b.taken, true); assert.equal(b.claimed, undefined);
    assert.equal(db.docs[`sec_actq/${CID}`].st, 'cl'); assert.equal(db.docs[`sec_actq/${CID}`].dev, DEV);
    assert.equal((await op({ op: 'actClaim', id: CID, dev: DEV })).again, true, 'אותו מכשיר – ממשיך (נסגר באמצע)');
    await assert.rejects(op({ op: 'actFin', id: CID, dev: DEV2, tid: CID }), /לא נתפס במכשיר הזה/);
    assert.equal((await op({ op: 'actFin', id: CID, dev: DEV, tid: CID })).st, 'ok');
    assert.equal(db.docs[`sec_actq/${CID}`].tid, CID); assert.ok(db.docs[`sec_actq/${CID}`].purgeAt > NOW);
    assert.equal((await op({ op: 'actFin', id: CID, dev: DEV, tid: CID })).again, true);
    const b2 = await op({ op: 'actClaim', id: CID, dev: DEV2 }); assert.equal(b2.already, true); assert.equal(b2.mine, false);
    const L2 = await op({ op: 'actQ', dev: DEV2, ids: [CID] }); assert.equal(L2.items.length, 0, 'רק פתוחים'); assert.equal(L2.known[0].st, 'ok'); assert.equal(L2.known[0].mine, false);
  });
  it('אפליקציה סגורה – הרשומה מחכה בתור (new), גם אם הדגל כובה בינתיים; משתמש אחר לא רואה ולא תופס', async () => {
    seed(null, item({ t: NOW - 20 * 864e5 }));
    const L = await op({ op: 'actQ', dev: DEV }, U, false); assert.equal(L.on, false); assert.equal(L.items.length, 1, 'ישן מ-7 ימים אבל עוד ממתין');
    assert.deepEqual((await op({ op: 'actQ', dev: DEV }, 'u2')).items, []);
    await assert.rejects(op({ op: 'actClaim', id: CID, dev: DEV }, 'u2'), /לא נמצא/);
    await assert.rejects(op({ op: 'actQ' }), /ערך לא תקין/, 'בלי מזהה מכשיר');
    await assert.rejects(op({ op: 'actClaim', id: '../x', dev: DEV }), /ערך לא תקין/);
  });
  it('"בטל רישום": לפני קליטה → מבוטל בשרת ולא נקלט; אחרי קליטה → absorbed (המכשיר פותח את הרשומה)', async () => {
    seed(null, item());
    const c = await op({ op: 'actCancel', id: CID }); assert.equal(c.cancelled, true); assert.equal(db.docs[`sec_actq/${CID}`].st, 'can');
    assert.equal((await op({ op: 'actClaim', id: CID, dev: DEV })).st, 'can'); assert.equal(db.docs[`sec_actq/${CID}`].st, 'can', 'לא נתפס');
    assert.equal((await op({ op: 'actCancel', id: CID })).already, true);
    seed(null, item({ st: 'cl', dev: DEV })); const m = await op({ op: 'actCancel', id: CID, dev: DEV }); assert.equal(m.absorbing, true); assert.equal(m.mine, true);
    seed(null, item({ st: 'ok', dev: DEV, tid: CID })); const o = await op({ op: 'actCancel', id: CID, dev: DEV2 }); assert.equal(o.absorbed, true); assert.equal(o.mine, false); assert.equal(o.tid, CID);
    assert.equal(db.docs[`sec_actq/${CID}`].st, 'ok', 'רשומה שנקלטה לא משתנה');
    await assert.rejects(op({ op: 'actCancel', id: CID }, 'u2'), /לא נמצא/);
  });
  it('חסר פרט במכשיר → man (לא נקלט לבד); שמירה בטופס (actDone על כרטיס q) → ext, לא נקלט שוב', async () => {
    seed(null, item({ st: 'cl', dev: DEV }));
    assert.equal((await op({ op: 'actMan', id: CID, dev: DEV, why: 'req' })).st, 'man'); assert.equal(db.docs[`sec_actq/${CID}`].why, 'req');
    assert.equal((await op({ op: 'actClaim', id: CID, dev: DEV })).st, 'man');
    const L = await op({ op: 'actQ', dev: DEV2 }); assert.equal(L.items[0].st, 'man'); assert.equal(L.items[0].why, 'req');
    seed(null, Object.assign(item({ st: 'man' }), { [`sec_chat/${U}/m/a1`]: { t: NOW - 1000, role: 'a', cards: [{ k: 'act', id: CID, a: 'exp', f: { amt: 12000, sup: 'X' }, q: true }] } }));
    await op({ op: 'actDone', mid: 'a1', id: CID, man: true });
    assert.equal(db.docs[`sec_actq/${CID}`].st, 'ext'); assert.equal(db.docs[`sec_chat/${U}/m/a1`].cards[0].ast, 'ok');
    assert.equal((await op({ op: 'actClaim', id: CID, dev: DEV })).st, 'ext');
    seed(null, item({ st: 'new' })); assert.equal((await op({ op: 'actMan', id: CID, dev: DEV, why: '<x>' })).st, 'man'); assert.equal(db.docs[`sec_actq/${CID}`].why, 'other', 'why מרשימה סגורה');
    seed(null, item({ st: 'cl', dev: DEV2 })); assert.equal((await op({ op: 'actMan', id: CID, dev: DEV })).st, 'cl', 'תפיסה של מכשיר אחר – לא משתנה');
  });
  it('actQ מנקה רק רשומות שהסתיימו ופג תוקפן; new לא נמחק לעולם', async () => {
    seed(null, Object.assign(item(), { ['sec_actq/ac' + 'b'.repeat(16)]: { uid: U, st: 'ok', t: NOW - 40 * 864e5, purgeAt: NOW - 1 }, ['sec_actq/ac' + 'c'.repeat(16)]: { uid: U, st: 'new', t: NOW - 90 * 864e5, purgeAt: NOW - 1 } }));
    await op({ op: 'actQ', dev: DEV }); assert.ok(db.docs['sec_actq/ac' + 'b'.repeat(16)], 'בלי purge – לא מנקה (רק בפתיחת האפליקציה)');
    const L = await op({ op: 'actQ', dev: DEV, purge: true });
    assert.ok(!db.docs['sec_actq/ac' + 'b'.repeat(16)]); assert.ok(db.docs['sec_actq/ac' + 'c'.repeat(16)]);
    assert.deepEqual(L.items.map((i) => i.id).sort(), [CID, 'ac' + 'c'.repeat(16)].sort());
  });
  it('secretary.js: התור נכתב ב-create באותו batch של התשובה, רק מ-am.cards; SEC_COLLS; actQ לא נרשם ביומן', () => {
    assert.match(SECJS, /for \(const q of require\('\.\/lib\/sec-agent-act'\)\.queueOf\(am\.cards \|\| \[\], who\.uid, now, aa\.id\)\) b\.create\(db\.doc\('sec_actq\/' \+ q\.id\), q\.doc\);/);
    assert.ok(SECJS.indexOf('queueOf(am.cards') > SECJS.indexOf('if (cards.length) am.cards = cards.slice(0, 8);'));
    assert.doesNotMatch(SECJS, /sec_actq\/' \+ q\.id\), q\.doc\)[^\n]*b\.set/);
    assert.match(SECJS, /const SEC_COLLS = Object\.freeze\(\[[^\]]*'sec_actq'/);
    assert.match(SECJS, /if \(input\.op !== 'actQ' && who\.role === 'manager'\) b\.set\(db\.collection\('sec_log'\)/); // שלב 8ב: לעובד – בלי שורה ביומן
    assert.match(SECJS, /QPRE\.includes\(input\.op\)\) return Object\.assign\(\{ ok: true \}, await require\('\.\/lib\/sec-agent-act'\)\.qpre\(db, who\.uid, input,/);
    const rules = fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8');
    assert.doesNotMatch(rules, /sec_actq/, 'אין כלל – הכלל הסוגר חוסם את המכשיר');
  });
});

// ---------- שלב 7ב – תיקוני סבב 1 (דוח הבודק: בדיקות/7ב-לבד-תמיד_סבב-1.md) ----------
describe('7ב – תיקוני סבב 1', () => {
  const P = { fin: { m: 'auto', cap: 500 } };
  const DEV = 'dDEVICE0001', DEV2 = 'dDEVICE0002';
  const CID = 'ac' + 'a'.repeat(16), MID = 'a1';
  const item = (o) => ({ [`sec_actq/${CID}`]: Object.assign({ v: 1, uid: U, a: 'exp', f: { amt: 12000, sup: 'X' }, st: 'new', t: NOW - 1000, mid: MID }, o || {}) });
  const msgQ = (o) => ({ [`sec_chat/${U}/m/${MID}`]: { t: NOW - 1000, role: 'a', cards: [Object.assign({ k: 'act', id: CID, a: 'exp', f: { amt: 12000, sup: 'X' }, q: true }, o || {})] } });
  const logs = []; const log = (tx, act, tgt) => logs.push([act, tgt]);
  const qp = (o, uid) => ACTM.qpre(db, uid || U, Object.assign({ k: 'and' }, o), true, NOW, log);
  const many = (n, st, t0, pre) => { const o = {}; for (let i = 0; i < n; i++) o['sec_actq/ac' + (pre || '0') + String(i).padStart(15, '0')] = { uid: U, st, a: 'exp', f: { amt: 1, sup: 'X' }, t: t0 + i, purgeAt: NOW + 864e5 }; return o; };

  it('ליקוי 1: actQ / actClaim / actFin / actMan לפני מונה השינויים (לא כותבים ל-sec_cfg/use); actCancel נשאר במונה; ביומן רק כשהמצב משתנה', async () => {
    assert.deepEqual([...ACTM.QPRE], ['actQ', 'actClaim', 'actFin', 'actMan']);
    assert.ok(!ACTM.OPS.some((o) => ACTM.QPRE.includes(o)), 'QPRE לא עוברים דרך הניתוב שבמונה');
    assert.ok(ACTM.OPS.includes('actCancel'));
    const sec = SECJS.slice(SECJS.indexOf('async function secPrefs('));
    const iq = sec.indexOf('.QPRE.includes(input.op)'), iu = sec.indexOf("sec_cfg/use");
    assert.ok(iq > 0 && iu > 0 && iq < iu, 'הניתוב לפני טרנזקציית המונה');
    assert.ok(iq > sec.indexOf("input.op === 'memList'"));
    seed(null, item()); logs.length = 0;
    for (let i = 0; i < 200; i++) await qp({ op: 'actQ', dev: DEV }); // הרבה יותר מ-PREFS_HOUR=30
    assert.ok(!db.writes.some((w) => w[1] === 'sec_cfg/use')); assert.deepEqual(logs, [], 'בדיקת התור לא נרשמת ביומן');
    assert.equal((await qp({ op: 'actClaim', id: CID, dev: DEV })).claimed, true);
    await qp({ op: 'actClaim', id: CID, dev: DEV }); // again – בלי שינוי
    assert.equal((await qp({ op: 'actFin', id: CID, dev: DEV, tid: CID })).st, 'ok');
    assert.deepEqual(logs, [['actClaim', CID], ['actFin', CID]]);
    await assert.rejects(ACTM.qpre(db, '../x', { op: 'actQ', dev: DEV }, true, NOW, log), /משתמש לא תקין/);
  });

  it('ליקוי 2: המצב הסופי נשמר בכרטיס בהודעה (qst) – גם אחרי שהרשומה נמחקה; actQ עם ids מחזיר known / gone', async () => {
    seed(null, Object.assign(item(), msgQ()));
    await qp({ op: 'actClaim', id: CID, dev: DEV }); await qp({ op: 'actFin', id: CID, dev: DEV, tid: CID });
    assert.equal(db.docs[`sec_chat/${U}/m/${MID}`].cards[0].qst, 'ok');
    seed(null, Object.assign(item(), msgQ())); await ACTM.prefs(db, U, { op: 'actCancel', id: CID }, true, NOW);
    assert.equal(db.docs[`sec_chat/${U}/m/${MID}`].cards[0].qst, 'can');
    seed(null, Object.assign(item(), msgQ())); await qp({ op: 'actMan', id: CID, dev: DEV, why: 'req' });
    assert.equal(db.docs[`sec_chat/${U}/m/${MID}`].cards[0].qst, 'man'); assert.equal(db.docs[`sec_chat/${U}/m/${MID}`].cards[0].qwhy, 'req');
    seed(null, msgQ({ qst: 'can' })); // הרשומה כבר נמחקה (purge) – המכשיר מקבל gone ומציג לפי qst
    const L = await qp({ op: 'actQ', dev: DEV, ids: [CID, 'bad', CID] });
    assert.deepEqual(L.gone, [CID]); assert.deepEqual(L.known, []);
    const L2 = await qp({ op: 'actQ', dev: DEV, ids: Array.from({ length: 60 }, (_, i) => 'ac' + String(i).padStart(16, '0')) });
    assert.equal(L2.gone.length, 40, 'עד 40 מזהים');
    seed(null, Object.assign(item({ st: 'ok', tid: CID, dev: DEV }))); assert.equal((await qp({ op: 'actQ', dev: DEV2, ids: [CID] }, 'u2')).known.length, 0, 'רשומה של משתמש אחר לא נחשפת');
  });

  it('ליקוי 3: הרבה רישומים גמורים לא דוחקים רישומים פתוחים (סימולציות הבודק: 80+5, 250+10)', async () => {
    seed(null, Object.assign(many(80, 'ok', NOW - 864e5, '1'), many(5, 'new', NOW - 10 * 864e5, '2')));
    let L = await qp({ op: 'actQ', dev: DEV }); assert.equal(L.items.length, 5); assert.ok(L.items.every((i) => i.st === 'new'));
    seed(null, Object.assign(many(250, 'ok', NOW - 864e5, '1'), many(10, 'new', NOW - 10 * 864e5, '2'), many(3, 'man', NOW, '3'), many(2, 'cl', NOW, '4')));
    L = await qp({ op: 'actQ', dev: DEV }); assert.equal(L.items.filter((i) => i.st === 'new').length, 10);
    assert.equal(L.items.length, 15); assert.ok(L.items.every((x, i, a) => !i || a[i - 1].t <= x.t), 'מסודר לפי זמן');
    assert.match(SRC, /\['new', 'man', 'cl'\]\.map\(\(st\) => db\.collection\(QCOLL\)\.where\('uid', '==', uid\)\.where\('st', '==', st\)\.limit\(QPEND\)/);
    assert.doesNotMatch(SRC, /limit\(200\)/);
  });

  it('ליקוי 4: בלי aq (APK ישן) – "לבד" כמו בשלב 7 (כרטיס auto, בלי תור, בלי "נרשם"); עם aq – תור', async () => {
    seed(P); let c = ctx0({ aq: false }); let r = await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 120, sup: 'X' } }, c);
    assert.equal(r.auto, true); assert.equal(r.recorded, undefined); assert.doesNotMatch(r.note, /^נרשם/); assert.match(r.note, /אל תכתבי שנרשם/);
    assert.equal(c.cards[0].auto, true); assert.equal(c.cards[0].q, undefined); assert.deepEqual(ACTM.queueOf(c.cards, U, NOW, 'a1'), []);
    seed(P); c = ctx0({ aq: undefined }); r = await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 120 } }, c);
    assert.equal(c.cards[0].auto, true, 'גם בלי ספק – כמו בשלב 7 (המכשיר הישן פותח טופס)');
    seed(P); c = ctx0(); r = await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 120, sup: 'X' } }, c);
    assert.equal(r.recorded, true); assert.equal(c.cards[0].q, true); assert.equal(c.cards[0].auto, undefined);
    assert.match(SECJS, /ctx\.aq = input\.aq === 1;/);
    assert.match(APPSRC, /aq:1/, 'המכשיר החדש שולח aq:1');
  });

  it('ליקוי 5: תפיסה תקועה (24 שעות) – stale; תפיסה שנייה → man/rel (לא נקלט לבד); ביטול אפשרי; המכשיר המקורי עוד יכול לסמן ok', async () => {
    const old = NOW - ACTM.QREL - 1000;
    seed(null, Object.assign(item({ st: 'cl', dev: DEV2, clAt: NOW - 3600e3 }), msgQ()));
    let L = await qp({ op: 'actQ', dev: DEV }); assert.equal(L.items[0].stale, false); assert.equal(L.items[0].mine, false);
    assert.equal((await qp({ op: 'actClaim', id: CID, dev: DEV })).taken, true);
    assert.equal((await ACTM.prefs(db, U, { op: 'actCancel', id: CID, dev: DEV }, true, NOW)).absorbing, true, 'לא תקוע – עוד לא מבטלים');
    seed(null, Object.assign(item({ st: 'cl', dev: DEV2, clAt: old }), msgQ()));
    L = await qp({ op: 'actQ', dev: DEV }); assert.equal(L.items[0].stale, true);
    const r = await qp({ op: 'actClaim', id: CID, dev: DEV }); assert.equal(r.st, 'man'); assert.equal(r.why, 'rel'); assert.equal(r.claimed, undefined);
    assert.equal(db.docs[`sec_actq/${CID}`].st, 'man'); assert.equal(db.docs[`sec_chat/${U}/m/${MID}`].cards[0].qwhy, 'rel');
    assert.equal((await qp({ op: 'actFin', id: CID, dev: DEV2, tid: CID })).st, 'ok', 'המכשיר שקלט באמת – הסימון המאוחר מתקבל');
    await assert.rejects(qp({ op: 'actFin', id: CID, dev: DEV, tid: CID }), /לא נתפס/);
    seed(null, Object.assign(item({ st: 'cl', dev: DEV2, clAt: old }), msgQ()));
    assert.equal((await ACTM.prefs(db, U, { op: 'actCancel', id: CID, dev: DEV }, true, NOW)).cancelled, true, 'תקוע – אפשר לבטל');
    assert.equal(db.docs[`sec_chat/${U}/m/${MID}`].cards[0].qst, 'can');
    seed(null, item({ st: 'man', why: 'rel', dev: DEV2 })); assert.equal((await qp({ op: 'actMan', id: CID, dev: DEV, why: 'rel' })).st, 'man');
    assert.equal(db.docs[`sec_actq/${CID}`].why, 'rel'); assert.ok(ACTM.QREL === 24 * 3600e3);
  });

  it('ליקוי 6: מחשב / דפדפן לא קולט אם לאותו מנהל יש Android פעיל (30 יום); Android מסמן פעילות לכל היותר פעם ב-12 שעות', async () => {
    seed(null, item());
    let L = await qp({ op: 'actQ', dev: DEV, k: 'web' }); assert.equal(L.may, true, 'אין Android – המחשב קולט');
    L = await qp({ op: 'actQ', dev: DEV2 }); assert.equal(L.may, true); assert.equal(db.docs[`sec_actq/m_${U}`].ph, NOW);
    const n = db.writes.length; await qp({ op: 'actQ', dev: DEV2 }); assert.equal(db.writes.length, n, 'לא כותב שוב תוך 12 שעות');
    L = await qp({ op: 'actQ', dev: DEV, k: 'web' }); assert.equal(L.may, false);
    const r = await qp({ op: 'actClaim', id: CID, dev: DEV, k: 'web' }); assert.equal(r.home, true); assert.equal(db.docs[`sec_actq/${CID}`].st, 'new', 'לא נתפס במחשב');
    assert.equal((await qp({ op: 'actMan', id: CID, dev: DEV, why: 'req', k: 'web' })).st, 'man', 'actMan עצמו מותר – המכשיר לא קורא לו כש-may:false');
    seed(null, Object.assign(item(), { [`sec_actq/m_${U}`]: { ph: NOW - ACTM.QHOME - 1 } }));
    assert.equal((await qp({ op: 'actClaim', id: CID, dev: DEV, k: 'web' })).claimed, true, 'Android לא פעיל 30 יום – המחשב קולט');
    seed(null, item()); await assert.rejects(qp({ op: 'actClaim', id: CID, dev: DEV, k: '' }), /ערך לא תקין/, 'actClaim בלי סוג מכשיר');
    assert.equal((await qp({ op: 'actQ', dev: DEV, k: 'x' })).may, false, 'סוג לא ידוע – לא קולט');
    await qp({ op: 'actQ', dev: DEV2 }); assert.deepEqual(db.docs[`sec_actq/m_${U}`], { ph: NOW }, 'מסמך הסימון בלי uid / st – לא נכנס לשאילתות התור');
  });

  it('הערות: תקרת התור כוללת כרטיסי "לבד" מאותה תשובה; why כולל credit/rel', async () => {
    const full = many(ACTM.QMAX - 1, 'new', NOW, '5');
    seed(P, full); const c = ctx0();
    const r1 = await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 120, sup: 'X' } }, c);
    const r2 = await ACTM.run('proposeAppAction', { action: 'exp', fields: { amt: 130, sup: 'X' } }, c);
    assert.equal(r1.recorded, true); assert.equal(r2.recorded, false); assert.match(r2.note, /ממתינים/);
    seed(null, item({ st: 'cl', dev: DEV })); await qp({ op: 'actMan', id: CID, dev: DEV, why: 'credit' }); assert.equal(db.docs[`sec_actq/${CID}`].why, 'credit');
  });
});
