// בודק שאין שתי פונקציות באותו שם ב-index.html (פונקציה כפולה דורסת את הקודמת בשקט – כך נשבר ייצוא PDF בסבב 2).
const fs=require('fs'),p=process.argv[2]||'../app-source/www/index.html';
const h=fs.readFileSync(p,'utf8'),seen={},dup=[];
for(const m of h.matchAll(/(?:^|[;}\s])(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)){const n=m[1];if(seen[n])dup.push(n);seen[n]=1}
if(dup.length){console.error('פונקציות כפולות:',[...new Set(dup)].join(', '));process.exit(1)}
console.log('OK: אין פונקציות כפולות ('+Object.keys(seen).length+')');
// 28.12.2026: שני קבצים שמגדירים אותו כפתור (ACT.x = el=>…) בלי שאחד עוטף את השני – האחרון דורס, והכפתור הראשון מפסיק לעבוד. נבדקים הכפתורים שכבר נדרסו פעם
const D=require('path').dirname(p),W=fs.readdirSync(D).filter(f=>/\.js$/.test(f)).map(f=>[f,fs.readFileSync(D+'/'+f,'utf8')]);
const pim=[...new Set([...W.find(x=>x[0]==='prod-img.js')[1].matchAll(/ACT\.(\w+)=/g)].map(m=>m[1]))].concat('piDel','piSkip','secThEd','secCfThEd');
for(const n of pim){const F=W.filter(x=>x[1].includes('ACT.'+n+'=')).map(x=>x[0]);if(F.length>1){console.error('כפתור כפול:',n,F.join(', '));process.exit(1)}}
