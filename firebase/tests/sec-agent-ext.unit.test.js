'use strict';
// גיטי כסוכנת כללית – שלב 9 (4.12.2026): בדיקות יחידה ל-lib/sec-agent-ext.js ולתוספת ב-lib/sec-staff.js (SYS_W / DECL_W / parse). בלי אמולטור ובלי רשת.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const EXT = require('../functions/lib/sec-agent-ext');
const STF = require('../functions/lib/sec-agent-staff');
const S = require('../functions/lib/sec-staff');
const ST = require('../functions/lib/sec-tools');

const snap = (d) => ({ exists: !!d, get: (k) => (d ? d[k] : undefined) });
const fakeDb = (staff) => ({ doc: () => ({ get: async () => snap(staff) }) });
const who = (perms, br) => ({ role: 'employee', uid: 'e1', staff: snap(Object.assign({ active: true }, perms ? { perms } : {}, br ? { br } : {})), biz: { features: { tasks: true, orders: true } } });
const CFG = { stf: true, agentUids: ['e1'], stc: { e1: { cv: STF.CONSENT_VER, ca: 1 } } };
const M = { ch: 'wa', addr: '972501110001', who: { uid: 'e1', role: 'worker' }, ext: true };
const CARD = { active: true, role: 'employee', phone: '0501110001', email: 'dana@x.example' };

describe('הרשימה הסגורה', () => {
  it('קפואה, ובלי כסף / שכר / פעולות / קבצים / זיכרון / משימות / אינטרנט', () => {
    assert.ok(Object.isFrozen(EXT.EXT));
    const never = ['getPayroll', 'loanCalc', 'webSearch', 'readPage', 'makeDocument', 'proposeMemory', 'proposeJob', 'proposeAppAction', 'refuseOffTopic', 'getSensitiveInfo', 'getEmployeeNotes', ...ST.FIN_TOOLS];
    for (const n of never) assert.ok(!EXT.EXT.includes(n), n);
  });
  it('toolsExt – חיתוך עם הרשימה של העובד באפליקציה, לא מרחיב', () => {
    const s0 = STF.staffOf(who({ expW: true }), false), s1 = STF.staffOf(who({ ord: true }), false), sb = STF.staffOf(who({ ord: true }, ['b1']), false);
    for (const s of [s0, s1, sb]) assert.ok(EXT.toolsExt(s).every((n) => s.tools.includes(n) && EXT.EXT.includes(n)));
    assert.ok(!EXT.toolsExt(s0).includes('getOrders')); assert.ok(EXT.toolsExt(s1).includes('getOrders'));
    assert.ok(!EXT.toolsExt(sb).includes('getOrders'), 'עובד עם הגבלת סניפים – כמו באפליקציה');
    assert.deepEqual(EXT.toolsExt(null), []);
  });
});

describe('מסנן יציאה (outExt)', () => {
  it('חוסם כסף, קישורים, טלפון, מייל ותווי בקרה', () => {
    for (const t of ['5,000 ₪', 'עלות 20 ש"ח', '20 ש״ח', '30 NIS', 'מאה שקל', '$5', '5€', 'https://a.example', 'www.x.co', 'bit.ly/abc', 'a@b.example', '050-1234567', '0501234567', '+972 50 123 4567', '03-1234567', 'abc\u0007', 'x‮y']) assert.equal(EXT.outExt('תשובה ' + t), '', t);
  });
  it('תיקון סבב 1: מילת כסף ליד מספר – נחסם (מחיר: 35.90, השכר שלך 6000, סה"כ 120, 6000 שכר)', () => {
    for (const t of ['מחיר: 35.90', 'השכר שלך 6000', 'המשכורת החודש 5200', 'סה"כ 120', 'סך הכול 4 3', 'הרווח היה 10%', 'עלות המשלוח 15', '6000 שכר']) assert.equal(EXT.outExt(t), '', t);
  });
  it('מאפשר תאריכים, מספרי הזמנה, כמויות ושעות; מקצר ל-1500', () => {
    for (const t of ['ההזמנה 1234 נמסרה ב-2026-12-04', 'ב-04.12.2026 יש לך משמרת 08:00–14:00', 'נשארו 12 יחידות', 'אין לי גישה לשכר – כדאי לפנות למנהל.', 'שורה\nשנייה']) assert.equal(EXT.outExt(t), t, t);
    for (const t of ['יש לך 3 משמרות השבוע', 'ההזמנה 17 מוכנה לאיסוף']) assert.equal(EXT.outExt(t), t, t);
    const long = 'א'.repeat(2000);
    assert.equal(EXT.outExt(long).length, EXT.OUT_MAX); assert.equal(EXT.outExt(''), ''); assert.equal(EXT.outExt(null), '');
  });
});

describe('ניקוי כסף מתוצאות הכלים', () => {
  it('scrub – מוחק סכומים בכל עומק, משאיר כמויות ותאריכים', () => {
    const r = EXT.scrub({ count: 3, total: 1500, average: 500, byStatus: { done: 3 }, rows: [{ date: '2026-12-01', total: 10, price: 5, paid: true, items: 2, stock: 4 }], groups: [{ month: '2026-11', sum_total: 9, count: 1 }], _at: 1, _tgt: 'x' }, 0);
    assert.deepEqual(r, { count: 3, byStatus: { done: 3 }, rows: [{ date: '2026-12-01', items: 2, stock: 4 }], groups: [{ month: '2026-11', count: 1 }] });
  });
  it('moneyArgs – סינון / קיבוץ / מיון / מדד על שדה כסף', () => {
    assert.equal(EXT.moneyArgs({ dataset: 'orders' }), false);
    assert.equal(EXT.moneyArgs({ dataset: 'orders', metrics: [{ op: 'count' }], groupBy: 'status' }), false);
    for (const a of [{ metrics: [{ op: 'sum', field: 'total' }] }, { filters: [{ field: 'total', op: '>', value: 5 }] }, { groupBy: 'paid' }, { sort: { by: 'sum_total' } }, { filters: { field: 'price', op: '=', value: 1 } }]) assert.equal(EXT.moneyArgs(a), true, JSON.stringify(a));
  });
  it('runExt – כלי מחוץ לרשימה, מקור לא מותר או שדה כסף – נדחים בלי להריץ', async () => {
    const s = STF.staffOf(who({ ord: true }), false);
    const names = EXT.toolsExt(s);
    const ctx = { now: Date.now(), staff: s, agent: true, feat: { orders: true, tasks: true }, uid: 'e1' };
    for (const [n, a] of [['getPayroll', {}], ['getMonthSummary', {}], ['webSearch', { q: 'x' }], ['loanCalc', {}], ['queryData', { dataset: 'months' }], ['queryData', { dataset: 'payroll' }], ['queryData', { dataset: 'orders', metrics: [{ op: 'sum', field: 'total' }] }]]) {
      assert.equal((await EXT.runExt(n, a, ctx, names)).error, 'not-available', n);
    }
    assert.equal((await EXT.runExt('calc', { expr: '2+3' }, ctx, names)).result, 5);
    assert.equal((await EXT.runExt('calc', { expr: '2+3' }, ctx, names.filter((x) => x !== 'calc'))).error, 'not-available', 'רק מה שהוצע בתור');
  });
  it('declsExt – queryData רק עם המקורות של העובד ובלי שדות כסף', () => {
    const s = STF.staffOf(who({ ord: true }), false);
    const d = EXT.declsExt(EXT.toolsExt(s), s);
    const q = d.find((x) => x.name === 'queryData');
    assert.deepEqual(q.parameters.properties.dataset.enum, s.ds);
    assert.ok(!/total:|price:|paid:/.test(q.description));
    assert.deepEqual(d.map((x) => x.name), EXT.toolsExt(s).concat([EXT.PASS]), 'תיקון סבב 1: תמיד גם passToManager (בסוף)');
    assert.ok(!EXT.EXT.includes(EXT.PASS), 'passToManager אינו כלי שמבוצע');
    assert.ok(EXT.PROMPT_EXT.includes(EXT.PASS) && EXT.PROMPT_EXT.includes('דיווח'), 'ההנחיה: דיווח / בקשה / פעולה – למנהל');
    for (const t of ['PASS', ' PASS ', 'PASS.', 'pass', '"PASS"', 'PASS – דיווח', '**Pass**']) assert.ok(EXT.isPass(t), 'סבב 2: העברה – ' + t);
    for (const t of ['המשמרת שלך מחר', 'passport', 'שלום pass', '', null]) assert.ok(!EXT.isPass(t), 'סבב 2: לא העברה – ' + t);
  });
});

describe('זכאות (eligible) – טרייה בכל הודעה', () => {
  it('רק עובד מזוהה, ext מהערוץ, מתג + agent + הסכמה, כרטיס פעיל עם אותו טלפון / מייל', async () => {
    assert.ok(await EXT.eligible(fakeDb(CARD), M, CFG, { features: {} }));
    assert.ok(await EXT.eligible(fakeDb(CARD), Object.assign({}, M, { ch: 'mail', addr: 'Dana@X.example' }), CFG, {}));
    const no = [[CARD, Object.assign({}, M, { ext: undefined }), CFG], [CARD, Object.assign({}, M, { who: { uid: 'e1', role: 'admin' } }), CFG], [CARD, Object.assign({}, M, { ch: 'app' }), CFG],
      [CARD, M, Object.assign({}, CFG, { stf: false })], [CARD, M, Object.assign({}, CFG, { agentUids: [] })], [CARD, M, Object.assign({}, CFG, { stc: {} })], [CARD, M, Object.assign({}, CFG, { stc: { e1: { cv: 'old' } } })],
      [Object.assign({}, CARD, { active: false }), M, CFG], [Object.assign({}, CARD, { phone: '0529999999' }), M, CFG], [Object.assign({}, CARD, { role: 'manager' }), M, CFG], [null, M, CFG],
      [CARD, Object.assign({}, M, { addr: 'dana_user' }), CFG], [CARD, Object.assign({}, M, { ch: 'mail', addr: 'other@x.example' }), CFG], [CARD, M, null]];
    for (const [card, m, cfg] of no) assert.equal(await EXT.eligible(fakeDb(card), m, cfg, {}), null, JSON.stringify([card, m, cfg]));
    assert.equal(await EXT.eligible(fakeDb(CARD), M, CFG, { status: 'suspended' }), null, 'עסק מושהה');
  });
});

describe('sec-staff: SYS_W / DECL_W / parse', () => {
  it('כבוי – SYS / DECL בלי שינוי; SYS_W שונה רק בשורת הסוגים; parse בלי ext – ask = other', () => {
    assert.deepEqual(S.DECL[0].parameters.properties.kind.enum, ['app', 'feature', 'other']);
    assert.deepEqual(S.DECL_W[0].parameters.properties.kind.enum, ['app', 'feature', 'other', 'ask']);
    assert.equal(S.SYS_W.split('\n')[0], S.SYS.split('\n')[0]);
    const diff = S.SYS_W.split('\n').filter((l) => !S.SYS.split('\n').includes(l));
    assert.equal(diff.length, 2); assert.ok(diff[1].startsWith('ask –'));
    const r = { calls: [{ name: 'staffReply', args: { kind: 'ask' } }] };
    assert.equal(S.parse(r, []).kind, 'other'); assert.equal(S.parse(r, [], false).kind, 'other'); assert.equal(S.parse(r, [], true).kind, 'ask');
    assert.equal(S.parse({ calls: [{ name: 'staffReply', args: { kind: 'zzz' } }] }, [], true).kind, 'other');
  });
});
