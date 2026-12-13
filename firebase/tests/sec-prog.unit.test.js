'use strict';
// 13.12.2026: מצב הטיפול של גיטי (lib/sec-prog.js) – שלבים, סיום, התראה רק כשיצאו מהאפליקציה, ובקשה חדשה לא נדרסת
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../functions/lib/sec-prog');

function fakeDb() {
  const m = new Map();
  const snap = (path) => ({ exists: m.has(path), get: (f) => (m.get(path) || {})[f] });
  const write = (path, d, o) => m.set(path, o && o.merge ? Object.assign({}, m.get(path) || {}, d) : Object.assign({}, d));
  const ref = (path) => ({ path, get: async () => snap(path), set: async (d, o) => write(path, d, o) });
  return {
    m,
    doc: ref,
    runTransaction: async (fn) => fn({ get: async (r) => snap(r.path), set: (r, d, o) => write(r.path, d, o) })
  };
}
const flush = () => new Promise((r) => setTimeout(r, 5));

test('בלי rid תקין – לא נכתב כלום', async () => {
  const db = fakeDb();
  const t = P.tracker(db, 'u1', P.ridOf({ rid: 'x' }));
  t.step('בודקת'); assert.equal(await t.done('m1'), false); await t.fail();
  assert.equal(db.m.size, 0);
});

test('שלבים, סיום בלי יציאה – בלי התראה', async () => {
  const db = fakeDb(); let pushed = 0;
  const t = P.tracker(db, 'u1', 'rid12345', { push: async () => ++pushed });
  t.step(P.toolStep('getStock')); await flush();
  assert.equal((await P.progOp(db, 'u1', { op: 'get', rid: 'rid12345' })).step, 'בודקת מלאי');
  assert.equal(await t.done('m9', P.doneMsg('שלום', false)), false);
  const r = await P.progOp(db, 'u1', { rid: 'rid12345' });
  assert.deepEqual([r.st, r.mid], ['done', 'm9']);
  assert.equal(pushed, 0);
});

test('יצאו מהאפליקציה – התראה בסיום; חזרו – בלי', async () => {
  const db = fakeDb(); const sent = [];
  const t = P.tracker(db, 'u1', 'ridAAAAA', { push: async (d, u, rid, msg) => { sent.push([rid, msg.title]); return 1; } });
  await flush();
  assert.equal((await P.progOp(db, 'u1', { op: 'bg', rid: 'ridAAAAA' })).st, 'run');
  assert.equal(await t.done('m1', P.doneMsg('יש 3 חשבוניות', false)), true);
  assert.deepEqual(sent, [['ridAAAAA', 'גיטי סיימה']]);

  const t2 = P.tracker(db, 'u1', 'ridBBBBB', { push: async () => { sent.push('x'); return 1; } });
  await flush();
  await P.progOp(db, 'u1', { op: 'bg', rid: 'ridBBBBB' });
  await P.progOp(db, 'u1', { op: 'fg', rid: 'ridBBBBB' });
  assert.equal(await t2.done('m2'), false);
  assert.equal(sent.length, 1);
});

test('bg אחרי שהסתיים – לא משנה ומחזיר done', async () => {
  const db = fakeDb();
  const t = P.tracker(db, 'u1', 'ridCCCCC'); await t.done('m3');
  const r = await P.progOp(db, 'u1', { op: 'bg', rid: 'ridCCCCC' });
  assert.equal(r.st, 'done'); assert.equal(db.m.get('sec_prog/u1').bg, false);
});

test('בקשה חדשה – הישנה לא מסמנת סיום ולא מתריעה', async () => {
  const db = fakeDb(); let pushed = 0;
  const a = P.tracker(db, 'u1', 'ridOLD111', { push: async () => ++pushed });
  await flush();
  await P.progOp(db, 'u1', { op: 'bg', rid: 'ridOLD111' });
  P.tracker(db, 'u1', 'ridNEW222'); await flush();
  assert.equal(await a.done('mOld'), false);
  assert.equal(pushed, 0);
  assert.equal((await P.progOp(db, 'u1', { rid: 'ridOLD111' })).st, 'none');
  assert.equal((await P.progOp(db, 'u1', { rid: 'ridNEW222' })).st, 'run');
});

test('כישלון כשיצאו – התראה "לא הצליחה"', async () => {
  const db = fakeDb(); const sent = [];
  const t = P.tracker(db, 'u1', 'ridDDDDD', { push: async (d, u, r, msg) => { sent.push(msg.title); return 1; } });
  await flush(); await P.progOp(db, 'u1', { op: 'bg', rid: 'ridDDDDD' });
  await t.fail();
  assert.equal((await P.progOp(db, 'u1', { rid: 'ridDDDDD' })).st, 'err');
  assert.deepEqual(sent, ['גיטי לא הצליחה לסיים']);
});

test('תוכן ההתראה – בלי מידע רגיש, מקוצר', () => {
  assert.equal(P.doneMsg('סוד', true).body, 'התשובה מחכה לך בשיחה.');
  assert.ok(P.doneMsg('א'.repeat(200), false).body.length <= 89);
  assert.equal(P.toolStep('getSomethingNew'), 'אוספת נתונים');
});

test('האפליקציה הפסיקה לשאול (הוקפאה ברקע) – התראה גם בלי bg', async () => {
  const db = fakeDb(); let pushed = 0;
  const t = P.tracker(db, 'u1', 'ridEEEEE', { push: async () => ++pushed });
  await flush(); await P.progOp(db, 'u1', { op: 'get', rid: 'ridEEEEE' });
  db.m.get('sec_prog/u1').seen = Date.now() - P.AWAY_MS - 1000;
  assert.equal(await t.done('m5'), true);
  assert.equal(pushed, 1);
});
