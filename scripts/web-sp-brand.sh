#!/usr/bin/env bash
# 1.12.2026: אתר ספיישל פרינט למחשב – אותו קוד בדיוק כמו גרסת המחשב, ורק: שם וסמל "ספיישל פרינט" במסך הכניסה, כותרת בדפדפן,
# ו-window.LP_APP='sp' (אחרי הכניסה רק מסכי ספיישל פרינט – sp-app-host.js + sp-app.html). כמו make-biz-app.sh sp לטלפון.
# שימוש: bash scripts/web-sp-brand.sh <תיקיית www שנבנתה>   (דורש python3 עם pillow)
set -euo pipefail
W="$1"
[ -f "$W/index.html" ] || { echo "::error::$W/index.html לא נמצא"; exit 1; }
[ -f "$W/sp-app.html" ] && [ -f "$W/sp-app-host.js" ] || { echo "::error::sp-app.html / sp-app-host.js חסרים ב-$W"; exit 1; }
TMP=$(mktemp -d)
python3 app-source/scripts/biz-icons.py app-source/brands/sp/logo.png "$TMP/res" "$W/biz-logo.png"
node -e '
const fs=require("fs"),W=process.argv[1],nm="ספיישל פרינט";
const sub=(f,from,to)=>{const t=fs.readFileSync(f,"utf8"),n=t.split(from).length-1;if(n!==1){console.error("::error::web sp brand: expected 1 match in "+f+", found "+n+": "+from);process.exit(1)}fs.writeFileSync(f,t.replace(from,()=>to))};
const logo="data:image/png;base64,"+fs.readFileSync(W+"/biz-logo.png").toString("base64");
fs.writeFileSync(W+"/biz-default.js","/* נכתב בבנייה (scripts/web-sp-brand.sh) */\nwindow.LP_BIZ="+JSON.stringify({id:"sp",name:nm,logo})+";\nwindow.LP_APP=\x27sp\x27;\n");
sub(W+"/index.html","<script src=\"orders/site-backend.js\"></script>\n","<script src=\"orders/site-backend.js\"></script>\n<script src=\"biz-default.js\"></script>\n");
sub(W+"/index.html","<title>לארג׳ פעמי</title>","<title>"+nm+"</title>");
// 2.12.2026: בדפדפן במחשב של בעל העסק התשובות מ-cloudfunctions.net נחסמו (Failed to fetch, השרת כן קיבל). לכן באתר הזה בלבד
// פונקציות sp* נקראות דרך כתובת האתר עצמו (/fn/<שם>, rewrite ב-deploy-sp-site.yml לאזור europe-west1) – אותו מקור, בלי CORS.
sub(W+"/index.html","fetch(FNB()+\x27/\x27+name,{method:\x27POST\x27","fetch((/^sp[A-Z]/.test(name)&&!EMU?location.origin+\x27/fn\x27:FNB())+\x27/\x27+name,{method:\x27POST\x27");
' "$W"
rm -rf "$TMP"
echo "אתר ספיישל פרינט: מיתוג ספיישל פרינט ו-LP_APP=sp"
