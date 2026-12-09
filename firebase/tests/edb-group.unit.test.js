'use strict';
// 9.12.2026: הדפסה מקובצת (EdbQ – edb-station.js), שמות קבצים (fnH) והדף של "כמה קבצים" (mbFit – edb-print.js)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const WWW = process.env.WWW || path.join(__dirname, '..', '..', 'app-source', 'www');
const Q = require(path.join(WWW, 'edb-station.js')), EC = require(path.join(WWW, 'edb-print.js'));
describe('edb-station – קבוצה (מזהה המסמך)', () => {
  it('gIds / gOf: מזהה תקין לחוקים (edbId), סדר הדפים נשמר במיון', () => {
    const ids = Q.gIds('abcdEFGH12345678', 12);
    assert.equal(ids.length, 12);
    ids.forEach((id, i) => { assert.match(id, /^[A-Za-z0-9_-]{8,40}$/); assert.deepEqual(Q.gOf(id), { g: 'abcdEFGH12345678', i: i + 1, N: 12 }); });
    assert.deepEqual([...ids].sort(), ids);
    assert.deepEqual(Q.gOf('Ab3dEf7hIj1lMn5pQr9t'), { g: 'Ab3dEf7hIj1lMn5pQr9t', i: 1, N: 1 }); // עבודה ישנה / דף אחד
    assert.equal(Q.gIds('x'.repeat(16), Q.GMAX).every((id) => id.length <= 40), true);
  });
  it('gSum / gTxt: התקדמות, הצלחה מלאה, כישלון חלקי, ביטול, דפים שלא נשלחו', () => {
    const L = (a) => a.map((st) => ({ st, n: 1, code: st === 'err' ? 'print-failed' : '' }));
    let s = Q.gSum(L(['done', 'done', 'taken', 'new']), 4, false);
    assert.equal(s.fin, false); assert.equal(Q.gTxt(s), 'הודפסו 2 מתוך 4');
    s = Q.gSum(L(['done', 'done']), 4, true); assert.equal(s.fin, false); // עוד שולחים
    s = Q.gSum(L(['done', 'done', 'done']), 3, false); assert.equal(s.ok, true); assert.equal(Q.gTxt(s), 'כל 3 הדפים הודפסו בהצלחה');
    s = Q.gSum(L(['done']), 1, false); assert.equal(Q.gTxt(s), 'הודפס בהצלחה');
    s = Q.gSum(L(['done', 'err', 'done']), 3, false); assert.equal(s.ok, false); assert.equal(Q.gTxt(s), 'הודפסו 2 מתוך 3 – 1 לא הודפסו');
    s = Q.gSum(L(['done', 'done']), 5, false); assert.equal(s.bad, 3); assert.equal(s.fin, true); // השליחה נעצרה – 3 לא נשלחו
    s = Q.gSum(L(['done', 'up']), 2, false); assert.equal(s.fin, true); assert.equal(s.bad, 1); // 'up' שנשאר אחרי שהשליחה נעצרה
    s = Q.gSum([{ st: 'err', code: 'canceled', n: 1 }, { st: 'err', code: 'canceled', n: 1 }], 2, false); assert.equal(Q.gTxt(s), 'ההדפסה בוטלה');
    s = Q.gSum([{ st: 'done', n: 3 }, { st: 'taken', n: 3 }], 6, false); assert.equal(Q.gTxt(s), 'הודפסו 3 מתוך 6'); // הדפסה ישירה: עבודה = כמה דפים
    s = Q.gSum([{ st: 'done', n: 3 }], 1, false); assert.equal(s.T, 3); assert.equal(s.ok, true); // מסמך ישן עם 3 עמודים
  });
});
describe('שם קובץ בעברית (fnH)', () => {
  it('הסיומת והספרות הצמודות – מבודדות משמאל לימין; HTML מוגן', () => {
    assert.equal(Q.fnH('סופגניות 12.pdf'), '<bdi dir="auto">סופגניות <bdi dir="ltr">12.pdf</bdi></bdi>');
    assert.equal(Q.fnH('לאורך.png'), '<bdi dir="auto">לאורך<bdi dir="ltr">.png</bdi></bdi>');
    assert.equal(Q.fnH('סופגניות 12.pdf – עמוד 3'), '<bdi dir="auto">סופגניות <bdi dir="ltr">12.pdf</bdi> – עמוד 3</bdi>');
    assert.equal(Q.fnH('עוגה'), '<bdi dir="auto">עוגה</bdi>');
    assert.equal(Q.fnH('<b>"x".jpg'), '<bdi dir="auto">&lt;b&gt;&quot;x&quot;<bdi dir="ltr">.jpg</bdi></bdi>');
    assert.equal(Q.fnH(null), '<bdi dir="auto"></bdi>');
  });
});
describe('edb-print – כמה קבצים (mbFit)', () => {
  const W = EC.PG.w - 2 * EC.PG.m, H = EC.PG.h - 2 * EC.PG.m, bl = EC.PG.bl;
  it('A4 מלא: ממלא את המשבצת עם הגלישה, חיתוך ממורכז ביחס הנכון', () => {
    const f = EC.mbFit(1000, 1000, 'full');
    assert.equal(f.r, 0); assert.equal(f.x, EC.PG.m - bl); assert.equal(f.w, W + 2 * bl); assert.equal(f.h, H + 2 * bl);
    assert.ok(Math.abs(f.sw / f.sh - f.w / f.h) < 1e-9); assert.ok(f.sh <= 1000 + 1e-9 && Math.abs(f.sh - 1000) < 1e-6); assert.ok(Math.abs(f.sx - (1000 - f.sw) / 2) < 1e-9);
    assert.deepEqual(f.cut, { x: EC.PG.m, y: EC.PG.m, w: W, h: H });
  });
  it('תמונה לרוחב – מסובבת (r), והחיתוך במקור ביחס ההפוך', () => {
    const f = EC.mbFit(3000, 2000, 'full');
    assert.equal(f.r, 1); assert.ok(Math.abs(f.sh / f.sw - f.w / f.h) < 1e-9); assert.ok(f.sw <= 3000 + 1e-9 && f.sh <= 2000 + 1e-9);
  });
  it('כל התמונה: בלי חיתוך, בתוך השוליים, ממורכז', () => {
    const f = EC.mbFit(1000, 500, 'fit');
    assert.equal(f.r, 1); assert.deepEqual([f.sx, f.sy, f.sw, f.sh], [0, 0, 1000, 500]);
    assert.ok(f.w <= W + 1e-9 && f.h <= H + 1e-9 && Math.abs(f.h / f.w - 2) < 1e-9); assert.ok(Math.abs(f.x - (EC.PG.m + (W - f.w) / 2)) < 1e-9);
  });
});
