'use strict';
/* המדריך של גיטי מול האפליקציה (27.12.2026, בקשת בעל העסק: "כל דבר חדש המזכירה תתעדכן לבד").
   node firebase/scripts/giti-guide.js check          – נכשל אם יש מסך, משבצת או שורת תפריט שלא מוסברים במדריך
   node firebase/scripts/giti-guide.js build <file>   – { text, btn } לשמירה ב-app_guide/main (giti-guide.yml)
   המדריך:  firebase/functions/lib/sec-app-guide.md
   המפה:    firebase/scripts/giti-guide-map.json – screens: מזהה מסך → כותרת הסעיף שמסביר אותו;  skip: שורות תפריט שלא צריך להסביר */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), WWW = path.join(ROOT, 'app-source', 'www');
const GUIDE = path.join(ROOT, 'firebase', 'functions', 'lib', 'sec-app-guide.md'), MAP = path.join(__dirname, 'giti-guide-map.json');
const NOT = new Set(['sp-app.html', 'welcome.html', 'privacy.html']);
const HE = /[א-ת]/;

const files = (dir) => fs.readdirSync(dir || WWW).filter((f) => /\.(js|html)$/.test(f) && !NOT.has(f)).sort().map((f) => ({ f, t: fs.readFileSync(path.join(dir || WWW, f), 'utf8') }));
const norm = (s) => String(s).replace(/&quot;/g, '').toLowerCase().replace(/[^0-9a-zא-ת]/g, '');
// טקסט קבוע בלבד: בלי תגיות, בלי ${…} ובלי סמלים
const plain = (s) => { let x = String(s).replace(/<svg[\s\S]*?<\/svg>/g, ''); for (let i = 0; i < 6; i++) x = x.replace(/\$\{[^{}]*\}/g, '\u0001'); return x.replace(/<[^>]*>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(); };
const clean = (s) => plain(s).split('\u0001').map((x) => x.trim()).filter((x) => HE.test(x)).sort((a, b) => b.length - a.length)[0] || '';
const okTxt = (s) => HE.test(s) && s.length >= 3 && s.length <= 70 && !/[{}=;<>`$\\]|=>/.test(s);

const SCR = /(?<![\w.$])(?:window\.)?V\.([A-Za-z]\w*)\s*=(?!=)/g;
function screens(F) { const o = new Map(); for (const { f, t } of F) for (const m of t.matchAll(SCR)) if (!o.has(m[1])) o.set(m[1], f); return o; }
// שורות תפריט ומשבצות: <button class="opt|tile">, o('go','מזהה','כותרת','הסבר'), opt('מזהה','כותרת','הסבר')
function entries(F) {
  const o = new Map(), add = (x, f) => { const s = clean(x); if (okTxt(s) && !o.has(s)) o.set(s, f); };
  for (const { f, t } of F) {
    for (const m of t.matchAll(/<button[^>]*class="(?:tile|opt)[ "][^>]*>([\s\S]{0,700}?)(?:<small|<\/button>)/g)) add(m[1], f);
    for (const m of t.matchAll(/\bo\('(?:go|\w+)','[^']*','([^']+)','[^']*'/g)) add(m[1], f);
    for (const m of t.matchAll(/\bopt\('\w+',(?:'([^']+)'|`([^`]+)`),'[^']*'/g)) add((m[1] || m[2]).split('·').pop(), f);
  }
  return o;
}
// כל הכפתורים, עם הסעיף של המסך שבו הם נמצאים
function buttons(F, map) {
  const o = new Map();
  for (const { f, t } of F) {
    const at = [...t.matchAll(SCR)].map((m) => [m.index, m[1]]).filter((x) => map.screens[x[1]] !== '-');
    const secAt = (i) => { let s = at.length ? at[0][1] : ''; for (const a of at) { if (a[0] > i) break; s = a[1]; } return (s && map.screens[s]) || ''; }; // מסך שעוד לא במפה – הכפתור נכנס בלי נושא, וגיטי עדיין יודעת שהוא קיים
    for (const m of t.matchAll(/<button[^>]*>([\s\S]{0,500}?)<\/button>/g)) { const s = clean(m[1].split('<small')[0]); if (okTxt(s)) { const sec = secAt(m.index), k = s + '|' + sec; if (!o.has(k)) o.set(k, [s, sec]); } }
  }
  return [...o.values()];
}
function problems(o) {
  o = o || {};
  const F = o.files || files(), g = o.guide != null ? o.guide : fs.readFileSync(GUIDE, 'utf8'), map = o.map || JSON.parse(fs.readFileSync(MAP, 'utf8'));
  const titles = new Set(g.split(/^## /m).slice(1).map((b) => b.split('\n')[0].trim())), G = norm(g), out = [], S = screens(F);
  const skip = new Set(map.skip.map(norm));
  for (const [id, f] of S) { const s = map.screens[id]; if (!s) out.push(`מסך חדש V.${id} (${f}) – אין לו סעיף במדריך`); else if (s !== '-' && !titles.has(s)) out.push(`מסך V.${id} מפנה לסעיף שלא קיים: "${s}"`); }
  for (const id of Object.keys(map.screens)) if (!S.has(id)) out.push(`מסך V.${id} נמחק מהאפליקציה – להסיר מהמפה ולעדכן את המדריך`);
  for (const [s, f] of entries(F)) if (!G.includes(norm(s)) && !skip.has(norm(s))) out.push(`"${s}" (${f}) – כפתור כניסה שלא מופיע במדריך`);
  return out;
}
module.exports = { problems, screens, entries, buttons, files };

if (require.main === module) {
  const P = problems(), bld = process.argv[2] === 'build';
  if (P.length) {
    console.error('::error::גיטי לא מכירה תכונות שיש באפליקציה (' + P.length + ')');
    P.forEach((x) => console.error(' - ' + x));
    console.error('\nמה עושים: מוסיפים סעיף (או שורה בסעיף קיים) ב-firebase/functions/lib/sec-app-guide.md: מה זה, איך מגיעים, השלבים ולמי זה פתוח – רק לפי הקוד.\nמסך חדש רושמים גם ב-firebase/scripts/giti-guide-map.json. מסך פנימי שאין מה להסביר עליו: "-".');
    // build (רק מ-main): שומרים בכל זאת, כדי שהכפתורים החדשים יגיעו לגיטי גם לפני שהמדריך הושלם
    if (!bld) process.exit(1);
  }
  const F = files(), map = JSON.parse(fs.readFileSync(MAP, 'utf8')), btn = buttons(F, map), text = fs.readFileSync(GUIDE, 'utf8');
  console.log(`המדריך של גיטי${P.length ? ' (חלקי)' : ' מעודכן'}: ${text.split(/^## /m).length - 1} סעיפים, ${Object.keys(map.screens).length} מסכים, ${btn.length} כפתורים`);
  if (bld) {
    const j = JSON.stringify({ text, btn: JSON.stringify(btn) });
    if (Buffer.byteLength(j) > 900000) { console.error('::error::המדריך גדול מדי למסמך אחד'); process.exit(1); }
    fs.writeFileSync(process.argv[3], j);
  }
}
