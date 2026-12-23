'use strict';
// שעון נוכחות אחד: כספית + אפליקציה, והחתמה מהטלפון של העובד (functions/pos-clock.js, 24.12.2026). בלי אמולטור: Firestore בזיכרון.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const FF = require('./fake-fs');
process.env.FUNCTIONS_EMULATOR = 'true'; process.env.GCLOUD_PROJECT = 'demo-largpeami'; process.env.POS_ECODE_KEY = process.env.POS_ECODE_KEY || Buffer.alloc(32, 3).toString('base64');
let F = FF.make();
const stub = (m, k, v) => { const p = require.resolve(m, { paths: [path.join(__dirname, '../functions')] }), real = require(p); require.cache[p].exports = new Proxy(real, { get: (t, x) => (x === k ? v : t[x]) }); };
stub('firebase-admin/firestore', 'getFirestore', () => new Proxy({}, { get: (t, k) => F[k] }));
const C = require('../functions/pos-clock.js')._core.call(), B = 'b/biza/', now0 = Date.now;
const at = (h, d) => { const t = Date.parse('2026-12-' + (d || '24') + 'T' + h + ':00+02:00'); Date.now = () => t; return t; };
const call = async (uid, data) => { try { return await C({ auth: { uid, token: {} }, data }); } catch (e) { if (!e.details) throw e; return { err: e.details.reason }; } };
const cxRows = (rows) => F.doc(B + 'cxHrs/x').set({ m: '2026-12', br: 'א', e: '1', nm: 'דנה', rows, at: 1 });
const recs = async () => (await F.collection(B + 'posclock').get()).docs.map((d) => d.data());
beforeEach(async () => { F = FF.make(); const s = (p, v) => F.doc(p).set(v); await s('b/biza', { status: 'active', dataRoot: 'b', name: 'א', features: { pos: true, tasks: true } });
  for (const [u, r] of [['m1', 'admin'], ['e1', 'worker'], ['e2', 'worker']]) { await s('users/' + u, { bizId: 'biza', role: r, active: true }); await s(B + (r === 'admin' ? 'admins/' : 'staff/') + u, { name: u, active: true }); } });
afterEach(() => { Date.now = now0; });
const link = (self) => call('m1', { op: 'cfg', self, g: [{ w: ['e1', 'c_card1'], c: ['א|1'] }] });
describe('שעון מהטלפון ומול כספית', () => {
  it('כבוי כברירת מחדל; רק מנהל מפעיל; עובד מחתים רק את עצמו', async () => { at('08:00'); assert.equal((await call('e1', { op: 'status' })).self, false); assert.equal((await call('e1', { op: 'in' })).err, 'not-pos'); assert.equal((await call('e1', { op: 'cfg', self: true })).err, 'not-manager'); assert.equal((await link(true)).self, true); assert.equal((await call('e1', { op: 'in' })).ok, true); assert.equal((await call('e1', { op: 'in', uid: 'e2', pin: '1' })).err, 'not-pos'); });
  it('נכנס בכספית → המצב מראה את הכניסה, והיציאה כאן נרשמת כיציאה בלבד, פעם אחת', async () => { await link(true); await cxRows([{ d: '2026-12-24', i: '08:00', o: '', b: 0 }]); at('16:00'); const st = await call('e1', { op: 'status' }); assert.equal(st.cx, Date.parse('2026-12-24T08:00:00+02:00')); const r = await call('e1', { op: 'out' }); assert.equal(r.min, 480); const L = await recs(); assert.deepEqual([L.length, L[0].xo, L[0].in === L[0].out], [1, 1, true]); at('16:05'); assert.equal((await call('e1', { op: 'status' })).cx, undefined); assert.equal((await call('e1', { op: 'out' })).err, 'not-in'); });
  it('כספית עוד לא עודכנה: יציאה רק עם xo', async () => { await link(true); at('16:00'); assert.equal((await call('e1', { op: 'out' })).err, 'not-in'); assert.equal((await call('e1', { op: 'out', xo: true })).xo, true); });
  it('יצא בכספית: הכניסה של אתמול לא חוסמת את היום', async () => { await link(true); at('08:00', '23'); await call('e1', { op: 'in' }); at('08:00'); assert.equal((await call('e1', { op: 'status' })).open, null); assert.equal((await call('e1', { op: 'in' })).ok, true); const L = await recs(); assert.deepEqual(L.map((x) => x.eo || 0).sort(), [0, 1]); });
  it('כניסה כפולה באותו יום – נדחית; יציאה רגילה', async () => { await link(true); at('08:00'); await call('e1', { op: 'in' }); at('09:00'); assert.equal((await call('e1', { op: 'in' })).err, 'clocked-in'); assert.equal((await call('e1', { op: 'out' })).min, 60); });
  it('נכנס בקוד בקופה ויוצא מהטלפון – אותו אדם; עובד אחר לא מושפע', async () => { await link(true); const t = at('08:00'); await F.doc(B + 'posclock/c_card1_' + t).set({ who: 'c_card1', in: t, out: null, day: '20261224' }); at('15:00'); assert.equal((await call('e1', { op: 'status' })).open.in, t); assert.equal((await call('e2', { op: 'status' })).open, null); assert.equal((await call('e1', { op: 'out' })).min, 420); });
  it('קישורים לא תקינים נדחים', async () => { at('08:00'); assert.equal((await call('m1', { op: 'cfg', g: [{ w: [], c: [] }] })).err, 'bad-input'); assert.equal((await call('m1', { op: 'cfg', g: [{ w: ['e1'], c: ['x'] }] })).err, 'bad-input'); });
});
