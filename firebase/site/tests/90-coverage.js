'use strict';
// בדיקות כיסוי ובדיקות על הטקסט של הכללים. רץ אחרי כל שאר הבדיקות.
// 1. כל תא ב"אוסף × תפקיד × פעולה" (permissions-matrix.json) נבדק, והבדיקה עברה עם התוצאה הצפויה.
// 2. כל שורה בטבלת המיפוי (app-operations.json) מכוסה בבדיקת "מותר" שעברה, לכל תפקיד שמבצע אותה.
// 3. כל קריאה ל-fsx בקוד האפליקציה מופיעה בטבלת המיפוי (אף פעולה לא נשכחה).
// 4. "request.auth != null" לא מופיע לבד כתנאי גישה.
// 5. הכלל האחרון בכל קובץ סוגר את כל מה שלא הוגדר.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const matrix = require('./permissions-matrix.json');
const ops = require('./app-operations.json');
const H = require('./helpers');

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const rulesText = (f) => stripComments(fs.readFileSync(path.join(H.ROOT, f), 'utf8'));

function expandMatrix() {
  const cells = [];
  // שלב 0: 5 תפקידים. שלב 1 (matrix.stage1): 7 תפקידים, כולל לקוח פרטי, סיטונאי פעיל וסיטונאי מושבת.
  const parts = [
    ['firestore', matrix.firestore, H.ROLES], ['storage', matrix.storage, H.ROLES],
    ['stage1-firestore', matrix.stage1.firestore, matrix.stage1.roles], ['stage1-storage', matrix.stage1.storage, matrix.stage1.roles],
  ];
  for (const [service, colls, roles] of parts) {
    for (const [coll, spec] of Object.entries(colls)) {
      if (service === 'storage' && H.APP_OWNED_STORAGE.includes(coll)) continue; // א8: של האפליקציה – נבדק ב-firebase/tests
      for (const [op, flags] of Object.entries(spec.ops)) {
        assert.equal(flags.length, roles.length, `${coll}/${op}: צריך תו לכל אחד מ-${roles.length} התפקידים`);
        roles.forEach((role, i) => cells.push({ key: `${service}|${coll}|${role}|${op}`, service, coll, role, op,
          expected: flags[i] === 'A' ? 'allow' : 'deny', tableText: spec.tableText[role], source: spec.source }));
      }
    }
  }
  return cells;
}

// כל "match" בקובץ כללים, כנתיב מלא לפי הקינון ({x} → *). למשל: orders/*/order_items
function rulePaths(f) {
  const out = [];
  const stack = [];
  let depth = 0;
  for (const line of rulesText(f).split('\n')) {
    const m = line.match(/^\s*match\s+\/(\S+)\s*\{/);
    if (m) {
      const segs = m[1].split('/').filter(Boolean);
      const full = [...stack.flatMap((x) => x.segs), ...segs];
      out.push(full.map((x) => (x.startsWith('{') ? '*' : x)).join('/'));
      stack.push({ depth, segs });
    }
    for (const ch of line.replace(/\{[\w=*]+\}/g, '')) {
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop(); }
    }
  }
  return out;
}
const norm = (k) => k.replace(/\{[^}]+\}/g, '*');
const allDeny = (spec) => Object.values(spec.ops).every((f) => /^D+$/.test(f));

describe('כיסוי ובדיקות טקסט של הכללים', () => {
  it('כיסוי: כל תא "אוסף × תפקיד × פעולה" נבדק ועבר עם התוצאה הצפויה', () => {
    const cells = expandMatrix();
    const done = new Map();
    for (const r of H.RESULTS.matrix) done.set(r.key, r.expected);
    const missing = cells.filter((c) => done.get(c.key) !== c.expected).map((c) => c.key);
    const extra = [...done.keys()].filter((k) => !cells.find((c) => c.key === k));
    assert.deepEqual(missing, [], 'תאים בלי בדיקה שעברה');
    assert.deepEqual(extra, [], 'בדיקות שלא מופיעות ברשימה');

    // כל 9 האוספים ו-5 התפקידים מופיעים
    const nine = ['admins', 'cfg', 'shelf', 'fb', 'bk', 'chunks', 'inbox', 'staff', 'app_backup_status'];
    for (const c of nine) for (const r of H.ROLES) assert.ok(cells.some((x) => x.coll === c && x.role === r), `${c} × ${r} חסר`);

    const denyCells = cells.filter((c) => c.expected === 'deny');
    // כל תא שבטבלה כתוב בו "אין" – כל הפעולות עליו בבדיקת "נחסם"
    const noneCells = cells.filter((c) => c.tableText === 'אין');
    assert.ok(noneCells.every((c) => c.expected === 'deny'), 'תא "אין" שמסומן כמותר');
    const summary = {
      cells: cells.length, allowCells: cells.length - denyCells.length, denyCells: denyCells.length,
      tableNoneCells: new Set(noneCells.map((c) => `${c.service}|${c.coll}|${c.role}`)).size,
      tableNoneOps: noneCells.length,
      perCollection: Object.fromEntries([...new Set(cells.map((c) => c.coll))].map((k) => [k, cells.filter((c) => c.coll === k).length])),
    };
    fs.mkdirSync(path.join(__dirname, '.results'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, '.results', 'matrix-cells.json'), JSON.stringify(cells, null, 1));
    fs.writeFileSync(path.join(__dirname, '.results', 'summary.json'), JSON.stringify(summary, null, 1));
    console.log('# סיכום כיסוי: ' + JSON.stringify(summary));
  });

  it('כיסוי: כל שורה בטבלת המיפוי מכוסה בבדיקת "מותר" שעברה (ובבדיקת "נחסם" למחובר שאינו ב-staff ולעובד מושבת)', () => {
    const missing = [];
    for (const row of ops.rows) {
      const roles = row.who.concat(row.who.includes('manager') ? ['managerAdminsOnly'] : []);
      for (const role of roles) if (!H.RESULTS.app.find((r) => r.id === row.id && r.role === role && r.result === 'allow')) missing.push(`${row.id}/${role}/allow`);
      for (const role of ['signedIn', 'disabledEmployee']) if (!H.RESULTS.app.find((r) => r.id === row.id && r.role === role && r.result === 'deny')) missing.push(`${row.id}/${role}/deny`);
    }
    assert.deepEqual(missing, []);
  });

  it('כיסוי: כל קריאה ל-Firestore בקוד האפליקציה (fsx) מופיעה בטבלת המיפוי, בשורה הנכונה', () => {
    const lines = H.appSourceLines();
    const calls = [];
    lines.forEach((l, i) => { const n = (l.match(/fsx\(/g) || []).length; for (let k = 0; k < n; k++) calls.push(i + 1); });
    const callLines = calls.filter((n) => n !== ops.fsxDefinitionLine);
    assert.ok(lines[ops.fsxDefinitionLine - 1].includes('async function fsx('), 'שורת ההגדרה של fsx זזה');
    // כל שורה עם קריאה – יש לה שורת מיפוי; כל שורת מיפוי – הקטע שלה באמת נמצא בשורה הזו
    for (const n of new Set(callLines)) assert.ok(ops.rows.some((r) => r.line === n), `שורה ${n}: קריאה ל-fsx בלי שורה בטבלת המיפוי`);
    for (const r of ops.rows) assert.ok(lines[r.line - 1].includes(r.snippet), `${r.id}: הקטע "${r.snippet}" לא נמצא בשורה ${r.line}`);
    // אין פנייה ל-Firestore שלא דרך fsx
    const direct = lines.map((l, i) => [i + 1, l]).filter(([, l]) => /firestore\.googleapis\.com/.test(l));
    assert.deepEqual(direct.map(([n]) => n), [ops.fsbLine], 'פנייה ישירה ל-Firestore מחוץ ל-FSB');
    console.log(`# קריאות fsx בקוד: ${callLines.length} (ב-${new Set(callLines).size} שורות); שורות במיפוי: ${ops.rows.length}`);
  });

  for (const f of ['firestore.rules', 'storage.rules']) {
    it(`${f}: "request.auth != null" לא מופיע לבד כתנאי גישה`, () => {
      const t = rulesText(f);
      const re = /request\.auth\s*!=\s*null/g; let m; let count = 0;
      while ((m = re.exec(t))) {
        count++;
        const after = t.slice(m.index + m[0].length).trimStart();
        assert.ok(after.startsWith('&&'), `מופע ${count}: אחרי התנאי אין "&&" – כלומר הוא עומד לבד`);
      }
      // ואין כלל allow שהתנאי שלו הוא רק זה
      assert.ok(!/allow[^;]*:\s*if\s*request\.auth\s*!=\s*null\s*;/.test(t));
      console.log(`# ${f}: ${count} מופעים של request.auth != null, כולם מחוברים ב-&& לבדיקת תפקיד או זהות`);
    });
  }

  it('firestore.rules: הכלל האחרון סוגר את כל מה שלא הוגדר', () => {
    const t = rulesText('firestore.rules');
    const matches = [...t.matchAll(/match\s+(\/[^\s{]*(?:\{[^}]*\}[^\s{]*)*)\s*\{/g)].map((m) => m[1]);
    assert.equal(matches[matches.length - 1], '/{document=**}');
    assert.match(t, /match\s+\/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}\s*\}\s*\}\s*$/);
    // כל אוסף בכללים מופיע ברשימה (שלב 0 או שלב 1), וכל אוסף ברשימה שיש בו "מותר" – יש לו כלל
    // databases/*/documents/<אוסף>/* → <אוסף>; הכלל האחרון ({document=**}) והשורש לא נספרים
    // א3: כל הכללים בתוך b/{bizId} – התחילית b/*/ לא נספרת. members (עותק הרשאות הצוות מהאפליקציה) נבדק ב-111-multibiz.js
    const rules = rulePaths('firestore.rules').map((p) => p.replace(/^databases\/\*\/documents\/?/, '').replace(/^b\/\*\/?/, '').replace(/\/\*$/, ''))
      .filter((p) => p && p !== '*' && p !== 'databases/*/documents');
    const known = new Set([...Object.keys(matrix.firestore), ...Object.keys(matrix.stage1.firestore), 'members'].map(norm));
    assert.deepEqual(rules.filter((p) => !known.has(p)), [], 'כלל בלי שורה ברשימה');
    const ruleSet = new Set(rules);
    const needRule = Object.entries({ ...matrix.firestore, ...matrix.stage1.firestore }).filter(([, spec]) => !allDeny(spec)).map(([k]) => norm(k));
    assert.deepEqual(needRule.filter((k) => !ruleSet.has(k)), [], 'אוסף עם "מותר" בלי כלל');
    console.log(`# firestore.rules: ${rules.length} כללים (match) לאוספים, כולם ברשימה`);
  });

  it('storage.rules: הכלל האחרון סוגר את כל מה שלא הוגדר', () => {
    const t = rulesText('storage.rules');
    const matches = [...t.matchAll(/match\s+(\/\S*)\s*\{/g)].map((m) => m[1]);
    assert.equal(matches[matches.length - 1], '/{allPaths=**}');
    assert.match(t, /match\s+\/\{allPaths=\*\*\}\s*\{\s*allow read, write: if false;\s*\}\s*\}\s*\}\s*$/);
    assert.deepEqual(matches.filter((p) => p.startsWith('/app') || p.startsWith('/{all')), ['/app_backups/{userId}/{fileName}', '/app_releases/{allPaths=**}', '/{allPaths=**}']);
    // כל תיקייה בכללים מופיעה ברשימה, וכל תיקייה ברשימה שיש בה "מותר" – יש לה כלל
    // א8: הקובץ מאוחד עם חוקי האפליקציה. הרשימה כאן מכסה רק את החלק של האתר (בין הסימונים); חלק האפליקציה נבדק ב-firebase/tests
    const raw = fs.readFileSync(path.join(H.ROOT, 'storage.rules'), 'utf8');
    const siteT = stripComments(raw.slice(raw.indexOf('===== SITE-STORAGE-BEGIN ====='), raw.indexOf('===== SITE-STORAGE-END =====')));
    assert.ok(siteT.length > 1000, 'לא נמצא החלק של האתר');
    const siteMatches = [...siteT.matchAll(/match\s+(\/\S*)\s*\{/g)].map((m) => m[1]);
    const prefixes = siteMatches.filter((p) => p !== '/b/{bucket}/o' && p !== '/{allPaths=**}')
      .map((p) => p.slice(1).split('/').filter((x) => !x.startsWith('{')).join('/') + '/');
    const keys = [...Object.keys(matrix.storage), ...Object.keys(matrix.stage1.storage)].filter((k) => k !== '_not_in_table');
    assert.deepEqual(prefixes.filter((p) => !keys.some((k) => k.startsWith(p))), [], 'תיקייה בכללים בלי שורה ברשימה');
    const needRule = Object.entries({ ...matrix.storage, ...matrix.stage1.storage }).filter(([k, spec]) => k !== '_not_in_table' && !H.APP_OWNED_STORAGE.includes(k) && !allDeny(spec)).map(([k]) => k);
    assert.deepEqual(needRule.filter((k) => !prefixes.some((p) => k.startsWith(p))), [], 'תיקייה עם "מותר" בלי כלל');
  });

  it('כיסוי שלב 1: כל השורות בטבלאות 3.3 ו-20.3 מכוסות ברשימה, וכל אוסף ברשימה שייך לשורה', () => {
    const rows = matrix.stage1.tableRows;
    const where = { 'fs': matrix.stage1.firestore, 'st': matrix.stage1.storage, 'legacy': matrix.firestore, 'legacyst': matrix.storage };
    for (const r of rows) {
      assert.ok(r.covers.length > 0, `${r.row}: אין כיסוי`);
      for (const c of r.covers) {
        const [kind, key] = [c.slice(0, c.indexOf(':')), c.slice(c.indexOf(':') + 1)];
        assert.ok(where[kind] && where[kind][key], `${r.source} / ${r.row}: "${c}" לא קיים ברשימה`);
      }
    }
    // מספר השורות בטבלאות (נספר באפיון): 3.3 – 41 שורות של אוספים (7 קיימים + 34 חדשים) + 3 שנוספו ב-29.10 אחרי בדיקת 1.3 (order_pricing, order_costs, variant_internal), ו-5 של Storage; 20.3 – 9 של אוספים ו-6 של Storage
    const count = (src) => rows.filter((r) => r.source === src).length;
    assert.deepEqual([count('3.3'), count('3.3 Storage'), count('20.3'), count('20.3 Storage')], [44, 5, 9, 6]);
    const covered = new Set(rows.flatMap((r) => r.covers));
    const uncovered = [
      ...Object.keys(matrix.stage1.firestore).filter((k) => k !== '_not_in_table' && k !== 'settings').map((k) => 'fs:' + k),
      ...Object.keys(matrix.stage1.storage).filter((k) => k !== '_not_in_table' && !k.startsWith('categories/') && !k.startsWith('site/') && !k.startsWith('table_bases/')).map((k) => 'st:' + k),
      ...Object.keys(matrix.firestore).filter((k) => k !== '_not_in_table').map((k) => 'legacy:' + k),
    ].filter((k) => !covered.has(k));
    assert.deepEqual(uncovered, [], 'אוסף ברשימה שלא שייך לאף שורה בטבלה');
    // באוספים הרגישים כל תפקיד שאינו מנהל או סיטונאי פעיל נחסם בקריאה
    for (const k of ['product_costs', 'wholesale_prices', 'wholesale_terms', 'wholesale_terms/{customerUid}/prices', 'orders/{orderId}/order_internal', 'orders/{orderId}/order_pricing', 'orders/{orderId}/order_costs']) {
      assert.equal(matrix.stage1.firestore[k].sensitive, true, k + ' מסומן רגיש');
    }
    console.log(`# שלב 1: ${rows.length} שורות בטבלאות, ${Object.keys(matrix.stage1.firestore).length} מפתחות Firestore, ${Object.keys(matrix.stage1.storage).length} מפתחות Storage`);
  });

  it('שלב 1: הלקוחות נבדקו מול כל פעולה באוספים הקיימים', () => {
    const legacyOps = Object.values(matrix.firestore).reduce((n, s) => n + Object.keys(s.ops).length, 0);
    assert.equal(H.RESULTS.special.filter((r) => r.key.startsWith('stage1-legacy|')).length, legacyOps * 2);
  });

  it('המקרים המיוחדים רצו', () => {
    const need = ['case1-cfg', 'case1-shelf', 'case2-disabled-immediately', 'case2-no-self-reactivate', 'case3-manager-admins-only', 'anonymous', // א8: שלושת מקרי ה-Storage של app_backups/app_releases עברו לבדיקות האפליקציה
      'stage1-wholesale-disabled-immediately', 'stage1-employee-disabled-immediately', 'stage1-private-no-wholesale-any-way',
      'stage1-order-no-prices-for-staff|c_whl', 'stage1-order-no-prices-for-staff|c_priv', 'stage1-order-contract']
      .concat(H.ROLES.map((r) => 'case3-' + r));
    const got = new Set(H.RESULTS.special.map((r) => r.key));
    assert.deepEqual(need.filter((k) => !got.has(k)), []);
  });
});
