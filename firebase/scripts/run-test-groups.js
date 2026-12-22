'use strict';
// הרצת בדיקות השרת בקבוצות קטנות (22.12.2026). אמולטור הפונקציות לא משחרר זיכרון עד שנסגר, ובקבוצה גדולה המכונה נכבתה (exit 143) וחלק מהבדיקות לא רצו.
// הרשימות: הסקריפטים test:multibiz:N ב-package.json (שם מוסיפים בדיקה חדשה, כמו תמיד). קובץ *.test.js שלא רשום בשום סקריפט – רץ גם הוא, כדי ששום בדיקה לא תישכח.
// שימוש: node scripts/run-test-groups.js <חלק>/<מתוך>   – חלק מהבדיקות מול האמולטור, אמולטור חדש לכל MAX קבצים
//        node scripts/run-test-groups.js unit          – בדיקות יחידה (*.unit.test.js), בלי אמולטור
//        node scripts/run-test-groups.js load          – בדיקת העומס, לבד
//        node scripts/run-test-groups.js all           – הכול, בזה אחר זה (מקומית)
//        --list – רק להציג את החלוקה
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), DIR = path.join(ROOT, 'tests');
const MAX = 8; // קבצים בהפעלת אמולטור אחת
const ELSE = ['all.test.js', 'sec-web-browser.test.js']; // all – npm test; sec-web-browser – עבודת browser (Chrome אמיתי)
const LOAD = ['secretary-load.test.js']; // בדיקת עומס, לא יציבה (ראו deliver בקובץ, 16.11.2026) – חלק נפרד (load), באמולטור משלה

const scripts = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
const filesOf = (s) => (s.match(/tests\/[\w.-]+\.test\.js/g) || []).map((f) => f.slice(6));
function plan() {
  const listed = [], other = new Set(ELSE);
  for (const [k, s] of Object.entries(scripts)) { if (/^test:multibiz:\d+$/.test(k)) listed.push(...filesOf(s)); else filesOf(s).forEach((f) => other.add(f)); }
  const missing = listed.filter((f) => !fs.existsSync(path.join(DIR, f)));
  if (missing.length) throw new Error('קובצי בדיקה שרשומים ב-package.json ולא קיימים: ' + missing.join(', '));
  const extra = fs.readdirSync(DIR).filter((f) => f.endsWith('.test.js') && !listed.includes(f) && !other.has(f)).sort();
  const all = [...new Set(listed.concat(extra))];
  return { extra, unit: all.filter((f) => f.endsWith('.unit.test.js')), emu: all.filter((f) => !f.endsWith('.unit.test.js') && !LOAD.includes(f)) };
}
// חלוקה קבועה ומאוזנת לפי גודל הקובץ: הגדול ביותר לחלק הקל ביותר
function split(files, n) {
  const size = (f) => fs.statSync(path.join(DIR, f)).size;
  const parts = Array.from({ length: n }, () => ({ w: 0, l: [] }));
  files.map((f) => [size(f), f]).sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : 1)).forEach(([w, f]) => { const p = parts.reduce((x, y) => (y.w < x.w ? y : x)); p.w += w; p.l.push(f); });
  return parts.map((p) => p.l);
}
// קבוצות של עד MAX, כך שהקבצים הגדולים מתפזרים בין ההפעלות
function groups(l) { const n = Math.ceil(l.length / MAX), g = Array.from({ length: n }, () => []); l.forEach((f, i) => g[i % n].push(f)); return g; }

function sh(cmd, args) { const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' }); if (r.error) console.error(r.error.message); return r.status === 0; }
const node = (l) => ['--test', '--test-concurrency=1', '--test-reporter=tap', ...l.map((f) => 'tests/' + f)];
const emu = (l) => sh('npx', ['firebase', 'emulators:exec', '--only', 'auth,firestore,storage,functions', '--project', 'demo-largpeami', 'node ' + node(l).join(' ')]);

function main(argv) {
  const list = argv.includes('--list'), what = argv.find((a) => a !== '--list') || '';
  const P = plan(), runs = []; // [שם, קבצים, פונקציה]
  const m = /^(\d+)\/(\d+)$/.exec(what);
  if (what === 'unit' || what === 'all') runs.push(['בדיקות יחידה', P.unit, (l) => sh('node', node(l))]);
  if (what === 'all') split(P.emu, 1).forEach((l) => groups(l).forEach((g, i) => runs.push([`קבוצה ${i + 1}`, g, emu])));
  if (what === 'load' || what === 'all') runs.push(['בדיקת עומס', LOAD, emu]);
  if (m) {
    const i = +m[1], n = +m[2];
    if (i < 1 || i > n) throw new Error('חלק לא תקין: ' + what);
    groups(split(P.emu, n)[i - 1]).forEach((g, k) => runs.push([`חלק ${what}, קבוצה ${k + 1}`, g, emu]));
  }
  if (!runs.length) throw new Error('שימוש: run-test-groups.js <חלק>/<מתוך> | unit | load | all [--list]');
  if (P.extra.length) console.log('לא רשומים ב-package.json ורצים בכל זאת: ' + P.extra.join(', '));
  const bad = [];
  for (const [name, l, f] of runs) { console.log(`===== ${name} (${l.length}): ${l.join(' ')}`); if (!list && !f(l)) bad.push(`${name}: ${l.join(' ')}`); }
  if (bad.length) { console.log('===== קבוצות שנכשלו =====\n' + bad.join('\n')); return 1; }
  if (!list) console.log(`===== כל ${runs.length} הקבוצות עברו =====`);
  return 0;
}
module.exports = { plan, split, groups, MAX };
if (require.main === module) process.exit(main(process.argv.slice(2)));
