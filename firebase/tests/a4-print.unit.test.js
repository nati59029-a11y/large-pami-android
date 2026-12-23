'use strict';
// הדפסת דפים רגילים (a4-print.js, 22.12.2026) – החלק הטהור
const { describe, it } = require('node:test'); const assert = require('node:assert/strict'); const path = require('path');
const Q = require(path.join(__dirname, '../../app-source/www/a4-print.js'));
describe('a4-print', () => {
  it('תוכנת ההדפסה במחשב: pc/edb-helper.json מעודכן, והגרסה באפליקציה זהה', () => {
    const fs = require('fs'), crypto = require('crypto'), r = path.join(__dirname, '../..'), J = JSON.parse(fs.readFileSync(r + '/app-source/www/pc/edb-helper.json', 'utf8')); assert.equal(J.v, Q.HV);
    const crlf = (t) => Buffer.from(t.replace(/\r?\n/g, '\r\n'));
    for (const f of J.files) { const b = Buffer.from(f.b64, 'base64'); assert.equal(crypto.createHash('sha256').update(b).digest('hex'), f.sha256); assert.ok(b.equals(crlf(fs.readFileSync(r + '/tools/edb-helper/' + f.name, 'latin1'))), f.name + ' – להריץ scripts/build-pc-helper.py'); }
    assert.ok(Buffer.from(J.setup, 'base64').equals(crlf(fs.readFileSync(r + '/tools/edb-helper/setup.bat', 'latin1'))));
  });
  it('הנחת עמוד: A4 מדויק, לרוחב מסתובב, קובץ מהמכשיר בתוך שוליים', () => {
    assert.deepEqual(Q.place(210, 297, false), { rot: false, w: 210, h: 297, x: 0, y: 0 });
    const a = Q.place(842, 595, false); assert.equal(a.rot, true); assert.ok(Math.abs(a.h - 297) < 0.5);
    for (const [w, h] of [[210, 297], [1000, 500], [100, 900], [612, 792]]) { const p = Q.place(w, h, true); assert.ok(p.x >= 5.99 && p.y >= 5.99 && p.x + p.w <= 204.01 && p.y + p.h <= 291.01); }
    assert.ok(Q.place(612, 792, false).x >= 5.99, 'Letter – לא A4');
  });
  it('סוג קובץ', () => {
    for (const [n, t, k] of [['a.PDF', '', 'pdf'], ['x', 'application/pdf', 'pdf'], ['מחירון.xlsx', '', 'xls'], ['a.csv', '', 'xls'], ['מכתב.docx', '', 'docx'], ['a.doc', '', 'doc'], ['a.jpg', '', 'img'], ['', 'image/png', 'img'], ['a.zip', '', '']]) assert.equal(Q.kind(n, t), k, n);
  });
  it('חיתוך עמודים: לא באמצע שורה, בלי חורים', () => {
    const L = Q.cuts(2500, 1000, (y) => y % 100 < 10); assert.equal(L[0][0], 0); assert.equal(L.at(-1)[1], 2500);
    L.forEach(([a, b], i) => { assert.ok(b - a <= 1000 && b > a); if (i) assert.equal(a, L[i - 1][1]); if (b < 2500) assert.ok(b % 100 < 10); });
    assert.equal(Q.cuts(2500, 1000, () => false).length, 3);
  });
  it('שורות אקסל לעמודים', () => { assert.deepEqual(Q.rowsPages([4, 4, 4, 4], 9), [[0, 1], [2, 3]]); assert.deepEqual(Q.rowsPages([20, 1], 9), [[0], [1]]); });
  it('תחנה חיה', () => { const n = 1e9; assert.equal(Q.stnLive({ on: true, hp: true, at: n }, n), true); for (const v of [null, { on: false, at: n }, { on: true, hp: false, at: n }, { on: true, at: n - 7 * 60000 }]) assert.equal(Q.stnLive(v, n), false); });
});
