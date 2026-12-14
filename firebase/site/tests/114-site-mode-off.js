'use strict';
// ב1/א1-בדיקה (14.12.2026): מתג SITE_MODE (functions/lib/siteMode.js). רץ בלי אמולטור: התסריט 114-site-mode-child.js טוען את index.js
// בתהליך נפרד, בלי משתני האמולטור ובלי הרשאות, כש-Firestore, Storage ו-fetch מוחלפים במלכודות שסופרות כל גישה.
// נבדק לכל 86 הייצואים: (1) עטוף (__siteMode, ותואם לסוג ב-__endpoint); (2) הפעלה כשכבוי – onCall ← failed-precondition 'האתר כבוי כרגע',
// onRequest ← 503, onSchedule ו-onDocumentWritten ← חוזרים עם שורת יומן site-off; (3) אפס גישה למסד, ל-Storage ולרשת (גם בטעינה);
// (4) בדיוק 70 + 2 + 9 + 5. ייצוא חדש בלי עטיפה, או ייבוא ישיר מ-firebase-functions, מכשיל את הבדיקה.
// בנוסף: בלי SITE_MODE בפרויקט largpeami – כבוי (חוסמים כשלא ברור); עם SITE_MODE=on הבדיקה הפוכה נכשלת (המלכודות נתפסות).
// הבדיקות הרגילות (בפרויקט demo, בלי SITE_MODE) מוכיחות שכשהמתג לא כבוי ההתנהגות לא השתנתה.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const CHILD = path.join(__dirname, '114-site-mode-child.js');
const FUNCS = path.join(__dirname, '..', 'functions');
const EXPECT = { onCall: 70, onRequest: 2, onSchedule: 9, onDocumentWritten: 5 };

function runChild(extra) {
  const env = Object.assign({}, process.env);
  for (const k of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'FUNCTIONS_EMULATOR', 'FIREBASE_CONFIG',
    'GOOGLE_APPLICATION_CREDENTIALS', 'SITE_MODE', 'GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT']) delete env[k];
  Object.assign(env, extra);
  const out = execFileSync(process.execPath, [CHILD], { env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 180000 });
  const line = out.trim().split('\n').filter((l) => l.startsWith('{"count"') || l.startsWith('{"fatal"')).pop();
  const j = JSON.parse(line);
  if (j.fatal) throw new Error('טעינת index.js נכשלה: ' + j.fatal);
  return j;
}

function assertAllOff(j) {
  assert.deepEqual(j.loadAccess, [], 'גישה למסד/Storage/רשת בזמן הטעינה');
  assert.equal(j.count, 86, 'מספר הייצואים');
  const by = {};
  for (const r of j.res) {
    assert.equal(r.marker, r.trigger, r.name + ': לא עטוף ב-lib/siteMode.js (או עטיפה מסוג אחר)');
    assert.deepEqual(r.access, [], r.name + ': גישה כשהאתר כבוי');
    assert.ok(r.ok, r.name + ' (' + r.trigger + '): ' + r.detail);
    by[r.trigger] = (by[r.trigger] || 0) + 1;
  }
  assert.deepEqual(by, EXPECT);
  assert.deepEqual(j.runAccess, []);
}

describe('ב1/א1: SITE_MODE=off – כל 86 הייצואים כבויים, בלי גישה למסד', () => {
  it('SITE_MODE=off (פרויקט דמה): 70 onCall, 2 onRequest, 9 onSchedule, 5 onDocumentWritten – כולם נחסמים', () => {
    assertAllOff(runChild({ SITE_MODE: 'off', GCLOUD_PROJECT: 'demo-largpeami' }));
  });

  it('בלי SITE_MODE בפרויקט largpeami – כבוי (חוסמים כשלא ברור)', () => {
    assertAllOff(runChild({ GCLOUD_PROJECT: 'largpeami' }));
  });

  it('ערך לא מוכר (למשל staff, שעוד לא מומש) – כבוי', () => {
    assertAllOff(runChild({ SITE_MODE: 'staff', GCLOUD_PROJECT: 'demo-largpeami' }));
  });

  it('בדיקה הפוכה: SITE_MODE=on – המלכודות נתפסות (הבדיקה באמת מזהה גישה)', () => {
    const j = runChild({ SITE_MODE: 'on', GCLOUD_PROJECT: 'demo-largpeami' });
    assert.equal(j.count, 86);
    assert.ok(j.runAccess.length > 0, 'עם המתג דלוק אמורה להיות גישה למסד');
    assert.ok(j.res.filter((r) => r.ok).length < 86);
  });

  it('siteOff: טבלת האמת', () => {
    const { siteOff } = require(path.join(FUNCS, 'lib', 'siteMode.js'));
    assert.equal(siteOff({ SITE_MODE: 'off', GCLOUD_PROJECT: 'demo-x' }), true);
    assert.equal(siteOff({ SITE_MODE: 'OFF ' }), true);
    assert.equal(siteOff({ SITE_MODE: 'on', GCLOUD_PROJECT: 'largpeami' }), false);
    assert.equal(siteOff({ GCLOUD_PROJECT: 'largpeami' }), true);
    assert.equal(siteOff({ FIREBASE_CONFIG: JSON.stringify({ projectId: 'largpeami' }) }), true);
    assert.equal(siteOff({ GCLOUD_PROJECT: 'largpeami-test-f4691' }), false);
    assert.equal(siteOff({ GCLOUD_PROJECT: 'demo-largpeami' }), false);
    assert.equal(siteOff({ SITE_MODE: 'staff' }), true);
  });

  it('index.js לא מייבא סוגי פונקציות ישירות מ-firebase-functions; .env.largpeami קובע SITE_MODE=off', () => {
    const src = fs.readFileSync(path.join(FUNCS, 'index.js'), 'utf8');
    assert.doesNotMatch(src, /\{[^}]*\b(onCall|onRequest|onSchedule|onDocumentWritten)\b[^}]*\}\s*=\s*require\(['"]firebase-functions/);
    assert.equal((src.match(/require\('\.\/lib\/siteMode'\)/g) || []).length, 4, '4 נקודות הייבוא');
    for (const f of fs.readdirSync(path.join(FUNCS, 'lib')).filter((x) => x.endsWith('.js') && x !== 'siteMode.js')) {
      assert.doesNotMatch(fs.readFileSync(path.join(FUNCS, 'lib', f), 'utf8'), /\b(onCall|onRequest|onSchedule|onDocumentWritten)\b[^\n]*require\(['"]firebase-functions/, f);
    }
    const env = fs.readFileSync(path.join(FUNCS, '.env.largpeami'), 'utf8');
    assert.match(env, /^SITE_MODE=off$/m);
    assert.match(env, /^SITE_ENV=prod$/m);
    assert.doesNotMatch(fs.readFileSync(path.join(FUNCS, '.env'), 'utf8'), /^SITE_MODE=/m, 'SITE_MODE לא נקבע ב-.env המשותף');
  });

  it('א5: סוד נפרד לאתר – SITE_BACKUP_MASTER_KEY, ולא BACKUP_MASTER_KEY של האפליקציה', () => {
    const src = fs.readFileSync(path.join(FUNCS, 'index.js'), 'utf8');
    assert.match(src, /defineSecret\('SITE_BACKUP_MASTER_KEY'\)/);
    assert.doesNotMatch(src, /defineSecret\('BACKUP_MASTER_KEY'\)/);
  });
});
