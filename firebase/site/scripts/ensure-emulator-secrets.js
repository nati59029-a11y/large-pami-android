'use strict';
// יוצר את functions/.secret.local עם ערכי דמה לאמולטור, אם הקובץ לא קיים.
// הקובץ רשום ב-.gitignore ולא נכנס למאגר. הערכים כאן אינם מפתחות אמיתיים.
// לא דורס קובץ קיים. ב1/א5 (14.12.2026): הסוד של האתר נקרא SITE_BACKUP_MASTER_KEY – אם הוא חסר בקובץ קיים, השורה מתווספת בסופו (בלי לשנות שורות אחרות).
const fs = require('node:fs');
const path = require('node:path');
const f = path.join(__dirname, '..', 'functions', '.secret.local');
// 32 בתים קבועים בקידוד base64 (דמה). אותו ערך גם לשם הישן BACKUP_MASTER_KEY (לא בשימוש בשרת האתר מאז א5)
const DUMMY_MASTER = Buffer.from('dummy-backup-master-key-32-bytes').toString('base64');
if (!fs.existsSync(f)) {
  fs.writeFileSync(f, [
    '# ערכי דמה לאמולטור בלבד – לא מפתחות אמיתיים. הקובץ לא נכנס למאגר (.gitignore).',
    'GEMINI_API_KEY=dummy-gemini-key-for-emulator',
    'BACKUP_MASTER_KEY=' + DUMMY_MASTER,
    'SITE_BACKUP_MASTER_KEY=' + DUMMY_MASTER,
    '',
  ].join('\n'));
  console.log('נוצר functions/.secret.local עם ערכי דמה לאמולטור');
} else if (!/^SITE_BACKUP_MASTER_KEY=/m.test(fs.readFileSync(f, 'utf8'))) {
  const cur = fs.readFileSync(f, 'utf8');
  fs.appendFileSync(f, (cur.endsWith('\n') || !cur ? '' : '\n') + 'SITE_BACKUP_MASTER_KEY=' + DUMMY_MASTER + '\n');
  console.log('נוסף SITE_BACKUP_MASTER_KEY (דמה) ל-functions/.secret.local');
}
