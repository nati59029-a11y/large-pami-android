'use strict';
// ב1/ה4 (14.12.2026): בדיקה סטטית של .github/workflows/firestore-backup.yml (לא מריץ אותו ולא פונה לענן).
// נבדק: ידני בלבד, רק מ-main, רשימת פרויקטים סגורה, קלט אישור enable-backup-to-<פרויקט> לפני כל סוד, חשבון שירות של הפרויקט הנבחר,
// inspect יוצא לפני כל שינוי, enable – רק PITR ויצירת תוכנית יומית 14 יום כשאין, אין שום פקודת מחיקה/שחזור/עדכון תוכנית, ואין סוד בקובץ.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const FILE = path.resolve(ROOT, '..', '.github', 'workflows', 'firestore-backup.yml');

describe('firestore-backup.yml: ידני, רק מ-main, אישור, בלי מחיקה', () => {
  const yaml = require(require.resolve('js-yaml', { paths: [ROOT] }));
  const txt = fs.readFileSync(FILE, 'utf8');
  const y = yaml.load(txt);
  const on = y.on || y[true];
  const steps = y.jobs.backup.steps;
  const main = steps.find((s) => /^Backup state/.test(s.name)).run;

  it('ידני בלבד, קלטים ורשימה סגורה', () => {
    assert.deepEqual(Object.keys(on), ['workflow_dispatch'], 'ידני בלבד – אין push/schedule');
    const inp = on.workflow_dispatch.inputs;
    assert.deepEqual(inp.project.options, ['largpeami', 'largpeami-test-f4691']);
    assert.deepEqual(inp.mode.options, ['inspect', 'enable']);
    assert.equal(inp.mode.default, 'inspect', 'ברירת המחדל: הצגה בלבד');
    assert.equal(inp.confirm.required, true);
    assert.deepEqual(y.permissions, { contents: 'read' });
  });

  it('השומר הוא הצעד הראשון: רק מ-main, פרויקט מוכר, אישור מדויק – לפני כל סוד', () => {
    const g = steps[0].run;
    assert.match(g, /\[ "\$GITHUB_REF" = "refs\/heads\/main" \] \|\| \{[^}]*exit 1; \}/);
    assert.match(g, /case "\$P" in largpeami\|largpeami-test-f4691\) ;; \*\) echo "[^"]*"; exit 1 ;; esac/);
    assert.match(g, /\[ "\$C" = "enable-backup-to-\$P" \] \|\| \{[^}]*exit 1; \}/);
    const firstSecret = steps.findIndex((s) => /secrets\./.test(JSON.stringify(s)));
    assert.ok(firstSecret > 0, 'השומר רץ לפני הסוד');
    assert.match(steps[1].run, /\[ "\$SP" = "\$P" \]/, 'חשבון השירות של הפרויקט הנבחר');
    assert.match(JSON.stringify(steps[1].env), /secrets\.FIREBASE_SERVICE_ACCOUNT \|\| secrets\.FIREBASE_SERVICE_ACCOUNT_TEST/);
    assert.equal(steps[steps.length - 1].if, 'always()', 'קובץ חשבון השירות נמחק תמיד');
    assert.match(steps[steps.length - 1].run, /sa\.json/);
  });

  it('inspect יוצא לפני כל שינוי; enable – רק PITR ותוכנית יומית 14 יום, ורק כשחסר', () => {
    const iExit = main.indexOf('if [ "$M" = "inspect" ]; then');
    const iUpd = main.indexOf('firestore databases update');
    const iCreate = main.indexOf('firestore backups schedules create');
    assert.ok(iExit > 0 && iUpd > iExit && iCreate > iExit, 'שינוי רק אחרי היציאה של inspect');
    assert.match(main.slice(iExit, iExit + 120), /exit 0/);
    assert.match(main, /if \[ "\$PITR" = "on" \]; then[^\n]*\n\s*else\n\s*g roles\/datastore\.owner firestore databases update --database="\$DB" --enable-pitr/);
    assert.match(main, /if \[ "\$NDAILY" -gt 0 \]; then[^\n]*\n\s*else\n\s*g roles\/datastore\.owner firestore backups schedules create --database="\$DB" --recurrence=daily --retention=14d/);
    assert.equal(main.match(/^\s*g [^\n]*(update|create)/gm).length, 2, 'רק שתי פקודות כותבות');
    assert.match(main, /DB='\(default\)'/);
  });

  it('אין פקודת מחיקה, שחזור, כיבוי או עדכון תוכנית; אין --force', () => {
    const code = txt.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    assert.doesNotMatch(code, /\bdelete\b|\brestore\b|--no-enable-pitr|--no-delete-protection|schedules update|--force|\bdisable\b|clone/i);
    const rms = code.match(/\brm\b[^\n]*/g) || [];
    assert.ok(rms.every((l) => /\$RUNNER_TEMP\/(sa\.json|gcloud)/.test(l) && !/\$RUNNER_TEMP"?\s*$/.test(l)), 'rm רק לקבצים הזמניים: ' + rms.join(' | '));
  });

  it('חוסר הרשאה ← הודעה בעברית עם שם התפקיד; פלט מסונן (מאגר ציבורי)', () => {
    assert.match(main, /PERMISSION_DENIED/);
    assert.match(main, /צריך להוסיף לו את התפקיד \$role/);
    assert.match(main, /g roles\/datastore\.viewer firestore databases describe/);
    assert.match(main, /g roles\/datastore\.viewer firestore backups schedules list/);
    assert.match(main, /<account>/, 'כתובות מייל מוסתרות בהודעת השגיאה');
    assert.match(main, /\[0-9\]\{8,\}/, 'מספרים ארוכים (מספר פרויקט) מוסתרים');
    assert.ok(!/-----BEGIN|private_key"\s*:/.test(txt), 'אין סוד בקובץ');
    assert.doesNotMatch(main, /print-access-token|cat "\$RUNNER_TEMP\/sa\.json"/);
  });
});
