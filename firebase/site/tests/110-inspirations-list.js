'use strict';
// שלב 3.3: listInspirations – הרשימה של דף "שולחנות מוכנים". מי רואה מה: רק השראה מפורסמת, בתוקף, לא מוסתרת, ועם צילום "מהצד".
const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const L = require('../functions/lib/inspirationsList');

describe('3.3 – יחידה: viewOf', () => {
  it('בלי צילום "מהצד" אין תצוגה; עם צילום – רק השדות המותרים, בלי פריטים ובלי נקודות', () => {
    assert.equal(L.viewOf('a', { name: 'x', frames: { side: [], seat: [], top: [] } }), null);
    const v = L.viewOf('a', { name: 'x', eventTypeId: 'kiddush', frames: { side: [null, 'inspirations/a/frames/side/02.webp'] }, items: [{}, {}], hotspots: { side: [1] }, createdBy: 'u', baseGuests: 30, isDemo: true });
    assert.deepEqual(Object.keys(v).sort(), ['baseGuests', 'cover', 'eventTypeId', 'id', 'isDemo', 'isHoliday', 'itemCount', 'name', 'showFrom', 'showUntil']);
    assert.equal(v.cover, 'inspirations/a/frames/side/02.webp');
    assert.equal(v.itemCount, 2);
  });
});

const HAS_EMU = !!process.env.FIRESTORE_EMULATOR_HOST;
const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const FN_HOST = () => process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(`http://${FN_HOST()}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`, { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  return { status: json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), result: json && json.result, text };
}

describe('3.3 – אמולטור: listInspirations', { skip: !HAS_EMU && 'אין אמולטור' }, () => {
  let env;
  before(async () => { env = await H.getEnv(); });
  beforeEach(async () => { await H.seed(env); });
  const frames = (id) => ({ side: [`inspirations/${id}/frames/side/01.webp`], seat: [], top: [] });
  const insp = (id, extra) => ({ name: 'דמו – ' + id, eventTypeId: 'kiddush', items: [{ productId: 'p1' }], baseGuests: 30, active: true, hidden: false, isHoliday: false, isDemo: true,
    showFrom: new Date('2026-01-01T00:00:00Z'), showUntil: new Date('2099-12-31T23:59:59Z'), frames: frames(id), ...extra });

  it('גולש, לקוח ומנהל מקבלים רק השראות בתוקף; טיוטה, מוסתרת, שעברה, עתידית ובלי צילום – לא; תנאי קיום: הן קיימות במסד', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      const put = (id, d) => db.doc('inspirations/' + id).set(d);
      await put('ok', insp('ok'));
      await put('holiday-now', insp('holiday-now', { isHoliday: true, showFrom: new Date('2026-01-01T00:00:00Z'), showUntil: new Date('2099-01-01T00:00:00Z') }));
      await put('draft', insp('draft', { active: false }));
      await put('hidden', insp('hidden', { hidden: true }));
      await put('past', insp('past', { isHoliday: true, showFrom: new Date('2025-02-01T00:00:00Z'), showUntil: new Date('2025-03-10T00:00:00Z') }));
      await put('future', insp('future', { isHoliday: true, showFrom: new Date('2099-02-01T00:00:00Z'), showUntil: new Date('2099-03-10T00:00:00Z') }));
      await put('noframes', insp('noframes', { frames: { side: [], seat: [], top: [] } }));
      assert.equal((await db.collection('inspirations').get()).size, 7, 'תנאי קיום: 7 השראות במסד');
    });
    for (const uid of [null, 'c_priv', 'u_mgr']) {
      L.resetCache();
      const r = await call('listInspirations', uid, {});
      assert.equal(r.status, 'OK', r.text);
      assert.deepEqual(r.result.inspirations.map((x) => x.id).sort(), ['holiday-now', 'ok'], String(uid));
      const x = r.result.inspirations.find((y) => y.id === 'ok');
      assert.equal(x.cover, 'inspirations/ok/frames/side/01.webp');
      assert.ok(!('items' in x) && !('hotspots' in x) && !('createdBy' in x));
    }
    const bad = await call('listInspirations', null, { includeDrafts: true });
    assert.equal(bad.status, 'INVALID_ARGUMENT', bad.text);
  });
});
