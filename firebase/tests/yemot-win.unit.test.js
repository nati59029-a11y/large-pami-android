'use strict';
// מעקב "זוכה השבוע" (functions/yemot-win.js, 27.12.2026). בלי אמולטור: Firestore בזיכרון.
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict'), path = require('node:path');
const FF = require('./fake-fs');
process.env.FUNCTIONS_EMULATOR = 'true'; process.env.GCLOUD_PROJECT = 'demo-largpeami';
let F = FF.make();
const p0 = require.resolve('firebase-admin/firestore', { paths: [path.join(__dirname, '../functions')] }), real = require(p0);
require.cache[p0].exports = new Proxy(real, { get: (t, k) => (k === 'getFirestore' ? () => new Proxy({}, { get: (_, q) => F[q] }) : t[k]) });
const W = require('../functions/yemot-win.js');
const B = 'b/biza/', WK = '2026-12-20', now = Date.now();
const LINE = 'מזל טוב לזוכי השבוע, פרשת ויחי – משפחת קמחי! הזוכים כבר קיבלו מאיתנו שיחה על זכייתם.';
const call = async (uid, data) => { try { return await W._core.call({ auth: { uid, token: { email: uid + '@x.example' } }, data }); } catch (e) { if (!e.details) throw e; return { err: e.details.reason }; } };
const task = (id, o) => F.doc(B + 'tasks/' + id).set(Object.assign({ cr: now - 1000, txt: 'זוכה השבוע, יש להתקשר לעדכן\nשם: אסתר קמחי\nטלפון: 050-0000001', st: 'open', sub: 0, ok: 0, owN: 'משה', doneBy: '' }, o));
const rec = { op: 'save', fid: 'page1', wk: WK, pr: 'פרשת ויחי', fam: 'קמחי', name: 'אסתר קמחי', phone: '050-0000001', amt: '27.50', inv: '8272576' };
beforeEach(async () => {
  F = FF.make(); const s = (p, v) => F.doc(p).set(v);
  for (const [b, y] of [['biza', true], ['bizb', false]]) await s('b/' + b, { status: 'active', dataRoot: 'b', name: b, features: { yemot: y, tasks: true } });
  for (const [u, b, a] of [['m1', 'biza', 1], ['e1', 'biza', 0], ['e2', 'biza', 0], ['mb', 'bizb', 1]]) { await s('users/' + u, { bizId: b, role: a ? 'admin' : 'worker', active: true }); await s('b/' + b + '/' + (a ? 'admins/' : 'staff/') + u, { name: 'שם ' + u, active: true }); }
});
describe('מעקב זוכים', () => {
  it('הרשאות: עובד רק אחרי שהמנהל בחר בו, ורק לסימון; עסק בלי הקו – כלום', async () => {
    assert.equal((await call('e1', { op: 'me' })).can, false); assert.equal((await call('e1', { op: 'list' })).err, 'no-perm'); assert.equal((await call('mb', { op: 'me' })).can, false);
    assert.ok((await call('m1', { op: 'staff', uid: 'e1', v: true })).ok); assert.equal((await call('e1', { op: 'me' })).can, true); assert.equal((await call('e2', { op: 'list' })).err, 'no-perm');
    const id = (await call('m1', rec)).w.id; for (const op of ['save', 'del', 'imp', 'staff']) assert.equal((await call('e1', { op, id, uid: 'e1', L: [] })).err, 'not-manager');
    const l = await call('e1', { op: 'list' }); assert.equal(l.L.length, 1); assert.equal(l.staff, undefined); assert.equal((await call('m1', { op: 'list' })).staff.find((x) => x.uid === 'e1').on, true);
    await call('m1', { op: 'staff', uid: 'e1', v: false }); assert.equal((await call('e1', { op: 'list' })).err, 'no-perm');
  });
  it('שמירה: פעם אחת לאותו דף, סכום שתוקן לא נדרס, קלט פסול נדחה', async () => {
    const a = (await call('m1', rec)).w; assert.equal(a.amt, 27.5); await call('m1', { op: 'save', id: a.id, amt: '30', fam: 'משפחת קמחי' }); const b = (await call('m1', rec)).w;
    assert.deepEqual([b.id, b.amt, b.fam, b.wk], [a.id, 30, 'קמחי', WK]); assert.equal((await call('m1', { op: 'list' })).L.length, 1);
    assert.equal((await call('m1', Object.assign({}, rec, { wk: '2026-12-21' }))).err, 'bad-input'); assert.equal((await call('m1', Object.assign({}, rec, { fam: ' ' }))).err, 'bad-fam'); assert.equal((await call('m1', { op: 'save', id: a.id, amt: 'אבג' })).err, 'bad-amt'); assert.equal((await call('m1', { op: 'save', id: 'nope', amt: 1 })).err, 'not-found');
  });
  it('המשימה נסגרת – "קיבלו הודעה" מסומן לבד; ביטול ידני לא חוזר לבד', async () => {
    await task('t1'); const id = (await call('m1', rec)).w.id; // המשימה נפתחה לפני שהזוכה נשמר – מתחברת לפי הטלפון
    let w = (await call('m1', { op: 'list' })).L[0]; assert.equal(w.told, undefined); assert.equal(w.task.n, 'משה');
    await task('t1', { st: 'done', ok: now, sub: now - 5, doneBy: 'משה' }); w = (await call('m1', { op: 'list' })).L[0]; assert.deepEqual(w.told, { t: now - 5, byN: 'משה', task: true }); assert.equal(w.task, undefined);
    await call('m1', { op: 'mark', id, s: 'told', v: false }); assert.equal((await call('m1', { op: 'list' })).L[0].told, undefined);
    await call('m1', { op: 'mark', id, s: 'told', v: true }); assert.equal((await call('m1', { op: 'list' })).L[0].told.byN, 'שם m1');
  });
  it('זיכוי: סימון אחד בלבד; עובד מבטל רק את של עצמו', async () => {
    const id = (await call('m1', rec)).w.id; for (const u of ['e1', 'e2']) await call('m1', { op: 'staff', uid: u, v: true });
    assert.equal((await call('e1', { op: 'mark', id, s: 'paid', v: true })).w.paid.byN, 'שם e1'); assert.equal((await call('e2', { op: 'mark', id, s: 'paid', v: true })).err, 'paid'); assert.ok((await call('e1', { op: 'mark', id, s: 'paid', v: true })).ok);
    assert.equal((await call('e2', { op: 'mark', id, s: 'paid', v: false })).err, 'not-yours'); assert.equal((await call('e1', { op: 'mark', id, s: 'paid', v: false })).w.paid, undefined);
  });
  it('שבועות קודמים: מההודעות שבקו, עם המשימה, בלי כפילות, פעם אחת', async () => {
    const it0 = (id, text, status, d) => F.doc(B + 'yemot_items/' + id).set({ slot: 'winners', status, text, createdAt: new Date(now - d).toISOString() });
    await it0('itemaaaa', LINE, 'live', 0); await it0('itembbbb', LINE.replace('קמחי', "בן שמעון").replace('ויחי', 'ויגש'), 'live', 7 * 864e5); await it0('itemcccc', LINE.replace('קמחי', 'שגויה'), 'failed', 0); await it0('itemdddd', '', 'live', 0); await task('t1');
    await call('m1', rec); const c = (await call('m1', { op: 'list' })).imp; assert.deepEqual(c.map((x) => [x.fam, x.pr]), [['בן שמעון', 'פרשת ויגש'], ['קמחי', 'פרשת ויחי']]); assert.equal(c[1].phone, '050-0000001');
    assert.equal((await call('m1', { op: 'imp', L: [{ itm: 'itembbbb', wk: '2026-12-13', amt: 40 }, { itm: 'itemaaaa', wk: WK }, { itm: 'zzzz', wk: WK }] })).n, 1);
    const l = await call('m1', { op: 'list' }); assert.deepEqual(l.L.map((x) => [x.wk, x.fam, x.amt]), [[WK, 'קמחי', 27.5], ['2026-12-13', 'בן שמעון', 40]]); assert.equal(l.imp, undefined);
  });
  it('שמירה מהדף אחרי הכנסה מהקו – אותה רשומה', async () => {
    await F.doc(B + 'yemot_items/itemaaaa').set({ slot: 'winners', status: 'live', text: LINE, createdAt: new Date().toISOString() }); await call('m1', { op: 'imp', L: [{ itm: 'itemaaaa', wk: WK }] });
    await call('m1', rec); const l = (await call('m1', { op: 'list' })).L; assert.equal(l.length, 1); assert.equal(l[0].amt, 27.5); await call('m1', { op: 'del', id: l[0].id }); assert.equal((await call('m1', { op: 'list' })).L.length, 0);
  });
});
