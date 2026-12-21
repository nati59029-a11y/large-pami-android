'use strict';
// אליאקספרס סבב 2 שלב 1 (21.12.2026): remOf של lib/aex-rem.js – מתי תזכורת ומתי ביטול אוטומטי לבקשת קנייה שלא טופלה.
// בלי אמולטור. שימוש: node --test tests/aex-rem.unit.test.js
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

const H = 3600000, DAY = 24 * H, T0 = Date.UTC(2026, 11, 1, 8, 0);
let M;
before(() => {
  if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: 'demo-largpeami' });
  if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = 'demo-largpeami';
  M = require('../functions/lib/aex-rem.js');
});

describe('remOf – תזכורות וביטול אוטומטי', () => {
  it('ממתין לאישור: 47:59 שעות – כלום; 48:00 – תזכורת; 7 ימים – ביטול', () => {
    const r = { st: 'wait', at: T0 };
    assert.equal(M.remOf(r, T0 + 48 * H - 60000), null);
    assert.equal(M.remOf(r, T0 + 48 * H), 'w2');
    assert.equal(M.remOf(r, T0 + 7 * DAY - 1), 'w2');
    assert.equal(M.remOf(r, T0 + 7 * DAY), 'cx');
  });
  it('תזכורת פעם אחת: rem.w2 אחרי נקודת הזמן – לא שוב; ביטול עדיין קורה ביום 7', () => {
    const r = { st: 'wait', at: T0, rem: { w2: T0 + 50 * H } };
    assert.equal(M.remOf(r, T0 + 3 * DAY), null);
    assert.equal(M.remOf(r, T0 + 7 * DAY), 'cx');
  });
  it('הודעה חדשה (qt) מאפסת: תזכורת שנשלחה לפני ההודעה לא נחשבת, והשעון מתחיל מחדש', () => {
    const r = { st: 'wait', at: T0, rem: { w2: T0 + 50 * H }, qt: T0 + 6 * DAY, qo: 'emp' };
    assert.equal(M.remOf(r, T0 + 7 * DAY), null); // לא מבוטל – יש שיחה
    assert.equal(M.remOf(r, T0 + 8 * DAY - 1), null);
    assert.equal(M.remOf(r, T0 + 8 * DAY), 'w2');
    assert.equal(M.toOf(r, 'w2'), 'emp'); // המנהל שאל – התזכורת לעובד
    assert.equal(M.toOf({ st: 'wait' }, 'w2'), 'mgr');
    assert.equal(M.remOf(r, T0 + 13 * DAY), 'cx');
  });
  it('אפשר לשלם: לפי מועד האישור (ap.at), לא לפי היצירה; אישור אוטומטי – לפי at', () => {
    const r = { st: 'ok', at: T0 - 30 * DAY, ap: { at: T0 } };
    assert.equal(M.remOf(r, T0 + 47 * H), null);
    assert.equal(M.remOf(r, T0 + 48 * H), 'ok2');
    assert.equal(M.remOf(r, T0 + 7 * DAY), 'cx');
    assert.equal(M.remOf({ st: 'ok', at: T0 }, T0 + 2 * DAY), 'ok2');
    assert.equal(M.toOf({ st: 'ok' }, 'ok2'), 'emp');
    assert.equal(M.toOf({ st: 'ok', qo: 'mgr' }, 'ok2'), 'mgr');
  });
  it('חזרה למצב (wt – "לא בוצעה" / עבר את התקרה) מתחילה את השעון מחדש', () => {
    assert.equal(M.remOf({ st: 'wait', at: T0 - 30 * DAY, wt: T0 }, T0 + DAY), null);
    assert.equal(M.remOf({ st: 'ok', at: T0 - 30 * DAY, ap: { at: T0 - 30 * DAY }, wt: T0 }, T0 + 2 * DAY), 'ok2');
  });
  it('בתשלום (open): תזכורת לעובד אחרי יומיים, למנהלים אחרי שבוע – אף פעם לא ביטול', () => {
    const r = { st: 'open', at: T0 - 9 * DAY, ap: { at: T0 - 9 * DAY }, opened: T0 };
    assert.equal(M.remOf(r, T0 + 47 * H), null);
    assert.equal(M.remOf(r, T0 + 48 * H), 'op2');
    assert.equal(M.toOf(r, 'op2'), 'emp');
    assert.equal(M.remOf(Object.assign({}, r, { rem: { op2: T0 + 48 * H } }), T0 + 3 * DAY), null);
    assert.equal(M.remOf(Object.assign({}, r, { rem: { op2: T0 + 48 * H } }), T0 + 7 * DAY), 'op7');
    assert.equal(M.toOf(r, 'op7'), 'mgr');
    const done = Object.assign({}, r, { rem: { op2: T0 + 48 * H, op7: T0 + 7 * DAY } });
    for (const d of [8, 30, 365]) assert.equal(M.remOf(done, T0 + d * DAY), null);
    assert.equal(M.remOf(Object.assign({}, r, { rem: { op7: T0 + 7 * DAY } }), T0 + 8 * DAY), null); // op2 לא נשלח אחרי op7
    for (let d = 0; d < 400; d += 3) assert.notEqual(M.remOf(r, T0 + d * DAY), 'cx');
  });
  it('מצבים סגורים ונתונים חסרים – כלום', () => {
    for (const st of ['done', 'rej', 'cx']) assert.equal(M.remOf({ st, at: T0 }, T0 + 30 * DAY), null);
    assert.equal(M.remOf(null, T0), null);
    assert.equal(M.remOf({ st: 'wait' }, T0), null);
    assert.equal(M.remOf({ st: 'wait', at: 'x' }, T0), null);
  });
});
