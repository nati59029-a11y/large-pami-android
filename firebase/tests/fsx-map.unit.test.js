'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { matchFsx, DEF } = require('./fsx-map');
const ops = require('./app-operations.json');
const rows = ops.rows.concat(ops.excluded || []);
const src = () => fs.readFileSync(path.join(__dirname, '..', '..', 'app-source', 'www', 'index.html'), 'utf8').split('\n');
const ok = (r) => r.missing.length === 0 && r.unmapped.length === 0;

describe('מיפוי קריאות Firestore לפי תוכן', () => {
  it('הקוד הנוכחי ממופה במלואו', () => {
    const r = matchFsx(src(), rows);
    assert.deepEqual(r.missing.map((g) => g.rows.map((x) => x.id + ' ' + x.snippet)), []); assert.deepEqual(r.unmapped.map((i) => i + 1), []);
  });
  it('הוספת שורות בתחילת הקובץ לא מפילה', () => assert.ok(ok(matchFsx(['', '', ''].concat(src()), rows))));
  it('קריאה חדשה שאינה במיפוי נתפסת', () => assert.equal(matchFsx(src().concat("await fsx('/secret/x');"), rows).unmapped.length, 1));
  it('העתק של קריאה קיימת בשורה נוספת נתפס', () => {
    const L = src(); for (const i of matchFsx(L, rows).calls) assert.equal(matchFsx(L.concat(L[i].replace(DEF, '')), rows).unmapped.length, 1, 'שורה ' + (i + 1));
  });
  it('קריאה שנמחקה מהקוד נתפסת', () => {
    const L = src(); for (const i of matchFsx(L, rows).calls) { const c = L.slice(); c[i] = ''; assert.ok(matchFsx(c, rows).missing.length > 0, 'שורה ' + (i + 1)); }
  });
});
