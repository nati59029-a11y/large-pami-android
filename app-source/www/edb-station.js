/* הדפסת דף אכיל – סבב 2 (26.11.2026): תחנת הדפסה במחשב המדבקות + תור בענן.
   מהטלפון: תמונות העמוד (PNG, 300 DPI) עולות ל-Storage (edb_tmp/{id}/p{i}.png, בעסק b: b/{bizId}/edb_tmp/...), ומסמך עבודה edbq/{id}:
     st 'up' (מעלה) → 'new' (ממתין למחשב) → 'taken' (המחשב מדפיס) → 'done' (הודפס) / 'err' (נכשל, msg). השולח יכול לבטל (up/new → err).
   במחשב: הגדרה במכשיר "המחשב הזה = תחנת הדפסה" (lp-edb-prn: on, name, port). כשהיא דולקת והמשתמש מורשה (מנהל / עובד עם edb),
     לולאה ברקע (בכל מסך, גם במסך המדבקות): בודקת את עוזר ההדפסה המקומי (http://127.0.0.1:<port>/status), תופסת עבודה 'new'
     (PATCH עם currentDocument.updateTime – אטומי; החוקים דורשים st == 'new'), מורידה את העמודים, שולחת לעוזר (POST /print),
     מסמנת done/err ומוחקת את הקבצים. עבודה ישנה מ-24 שעות – מסומנת err ולא מודפסת. edbs/main – "דופק" של התחנה (on, pr, hp, at),
     כדי שהטלפון יידע שיש תחנה. נקודה קטנה בפינה (לא מודפסת) מראה את מצב התחנה. אין חלון הדפסה בדפדפן – מדבקות לא מושפעות.
   עוזר ההדפסה: tools/edb-helper/edb-helper.ps1 (מאזין רק ל-127.0.0.1:17891, מקבל רק את כתובת האתר במחשב).
   סבב 3 (26.11.2026): ההדפסה אסינכרונית – POST /print מחזיר מזהה, ו-GET /job/<id> מחזיר state (printing / waiting / done / err) ו-code
     (paper-out, jam, door, ink, offline, paused, error…). חסר נייר / תקלה: העבודה לא מתבטלת – נשארת בתור של Windows וממשיכה לבד.
     התחנה מדווחת למסמך העבודה (taken → taken: msg, code, ts), ומציגה חלון בולט מעל כל מסך (גם מסך המדבקות; לא מודפס).
     בטלפון: חלון המצב, ואם יצאו ממנו – פס בראש האפליקציה. "הודפס בהצלחה" / כישלון נשארים עד "אישור"; האישור נפרד לכל צד
     (ackA – השולח, ackS – התחנה). הודעה אחת בכל רגע – החדשה ביותר. מפתחות במכשיר: lp-edb-cur-job (העבודה שבהדפסה, לחידוש אחרי רענון),
     lp-edb-ov (הודעות התחנה שלא אושרו), lp-edb-mine|<עסק>|<משתמש> (העבודות ששלחתי ועוד לא אישרתי).
   סבב 5 (27.11.2026): "ביטול הדפסה" בכל מצב שאינו סופי – בטלפון (חלון המצב והפס) ובתחנה (החלון הבולט). שתי לחיצות (אישור הביטול).
     הביטול: מסמך העבודה → err עם code 'canceled' (השולח, התחנה שתפסה או מנהל), והתחנה מוחקת את העבודה מתור ההדפסה של Windows
     (POST /job/<id>/cancel בעוזר). ביטול מהטלפון כשהמחשב מדפיס – התחנה בודקת את המסמך כל 15 שניות בזמן ההדפסה ומבטלת אצלה.
     ביטול אוטומטי אחרי שעתיים (העוזר) – ההודעה אומרת במפורש "ההדפסה בוטלה – עברו שעתיים בלי שהמדפסת הדפיסה (סיבה: …)".
     בשני המקרים ההודעה נשארת עד "אישור" בכל צד (ackA / ackS). הדפסה מהאלבום (sendAlb): עבודה עם alb – בלי העלאת עמודים;
     התחנה מורידה את הדף מ-edb_album/{alb}/page.png ולא מוחקת אותו.
   28.11.2026 (בקשת בעל העסק): תור הדפסה. הדפסה שנשלחת בזמן שאחרת עדיין מודפסת לא נכשלת – היא ממתינה ומודפסת מיד אחריה.
     התחנה מדפיסה עבודה אחת בכל פעם, לפי הסדר (at): העבודות מהענן ('new') וההדפסות הישירות מהמחשב עצמו (תור בזיכרון, LQ) – בתור אחד.
     עבודה ממתינה מוצגת "ממתין בתור (מספר N)" (1 = הבאה בתור) – בטלפון ששלח (שאילתה על edbq: new / taken) ובחלון של התחנה.
     ביטול עבודה שממתינה בתור: בטלפון – כמו קודם (new → err); בתחנה – הדפסה ישירה שממתינה יוצאת מהתור. אין שינוי בחוקים. */
(function(root){
'use strict';
/* ---------- התור – החלק הטהור (גם ל-Node: firebase/tests/edb-print.unit.test.js) ----------
   פריט: {at (זמן השליחה), seq (מספר רץ במחשב הזה), id (מסמך בענן) / k (הדפסה ישירה)} */
const qKey=x=>String(x&&(x.id||x.k)||'');
const qCmp=(a,b)=>(+a.at||0)-(+b.at||0)||(+a.seq||0)-(+b.seq||0)||(qKey(a)<qKey(b)?-1:qKey(a)>qKey(b)?1:0);
// המקום בתור (1 = הבאה בתור) של me מבין הממתינות
const qPos=(wait,me)=>1+(wait||[]).filter(x=>qKey(x)!==qKey(me)&&qCmp(x,me)<0).length;
// מה להציג: המקום בתור, או 0 כשהעבודה תודפס מיד (אין הדפסה פעילה ואין אף אחת לפניה)
const qNum=(wait,busy,me)=>{const n=qPos(wait,me);return busy||n>1?n:0};
// העבודה הבאה: המוקדמת מבין ההדפסות הישירות (loc) והעבודות מהענן (cloud). מחזיר {src:'L'|'C', x} או null
function qNext(loc,cloud){let b=null;for(const x of loc||[])if(!b||qCmp(x,b.x)<0)b={src:'L',x};for(const x of cloud||[])if(!b||qCmp(x,b.x)<0)b={src:'C',x};return b}
// הדפסה פעילה: עבודה 'taken' שדווחה בשלוש השעות האחרונות (עבודה תקועה ישנה לא נחשבת)
const qBusy=(taken,now)=>(taken||[]).some(x=>(now||Date.now())-(+x.ts||+x.at||0)<3*3600e3);
const EdbQ={qCmp,qPos,qNum,qNext,qBusy};root.EdbQ=EdbQ;
if(typeof module!=='undefined'&&module.exports)module.exports=EdbQ;
if(typeof window==='undefined'||typeof ACT==='undefined')return;
const PRNK='lp-edb-prn',DEF={on:false,name:'L130',port:'17891',ln:'CL-E321'},MAXB=30*1024*1024,DAY=864e5;
// הפורט קבוע (17891): הגדרות האבטחה של האתר (CSP ב-firebase.json) מתירות פנייה רק ל-http://127.0.0.1:17891. פורט אחר דורש גם שינוי שם
const cfg=()=>{try{const o=JSON.parse(localStorage.getItem(PRNK)||'null')||{};return{on:o.on===true,name:String(o.name==null?DEF.name:o.name).slice(0,80),port:DEF.port,ln:String(o.ln==null?DEF.ln:o.ln).trim().slice(0,80)}}catch(e){return Object.assign({},DEF)}};
const cfgSet=o=>{try{localStorage.setItem(PRNK,JSON.stringify(o))}catch(e){}};
const mgr=()=>(typeof isA==='function'&&isA())||!!(SY&&SY.sa);
const ok=()=>!!SY&&!!SY.refresh&&!SY.mg&&(mgr()||(typeof isW==='function'&&isW()&&!!(SY.perms&&SY.perms.edb===true)));
const pre=()=>(typeof bzB==='function'&&bzB()?'b/'+SY.bizId+'/':'');
const fp=(id,i)=>pre()+'edb_tmp/'+id+'/p'+i+'.png';
const dec=d=>Object.assign({id:idOf(d)},Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,fvj(v)])));
const fld=o=>{const f={};for(const k in o){const v=o[k];f[k]=typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?{integerValue:String(Math.round(v))}:{stringValue:String(v)}}return f};
const mask=ks=>ks.map(k=>'updateMask.fieldPaths='+k).join('&');
const rid=()=>{const a='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',b=new Uint8Array(20);crypto.getRandomValues(b);return Array.from(b,x=>a[x%62]).join('')};
const ago=t=>{const m=Math.round((Date.now()-t)/60000);return m<1?'עכשיו':m<60?'לפני '+m+' דק\'':m<1440?'לפני '+Math.round(m/60)+' שע\'':'לפני '+Math.round(m/1440)+' ימים'};

/* ---------- עוזר ההדפסה המקומי (רק בתחנה) ----------
   fetch בלי עוגיות (credentials:'omit'). POST עם Content-Type application/octet-stream → Chrome שולח קודם OPTIONS (כולל Private Network Access) – העוזר עונה. */
const HE={'no-printer':'המדפסת לא נמצאה במחשב','bad-request':'בקשה לא תקינה','too-big':'הקובץ גדול מדי','bad-png':'תמונת העמוד פגומה','print-failed':'ההדפסה נכשלה במחשב','origin':'העוזר חסם את הכתובת'};
const hUrl=(p,path)=>'http://127.0.0.1:'+p.port+path;
async function hFetch(url,opt,ms){const ac=typeof AbortController==='function'?new AbortController():null,t=setTimeout(()=>{try{ac&&ac.abort()}catch(e){}},ms);
 try{const r=await fetch(url,Object.assign({mode:'cors',credentials:'omit',cache:'no-store',signal:ac?ac.signal:undefined},opt));let j=null;try{j=await r.json()}catch(e){}return{ok:r.ok&&!!j&&j.ok===true,j:j||{},st:r.status}}
 catch(e){return{ok:false,j:{},st:0,down:true}}finally{clearTimeout(t)}}
const hStatus=p=>{p=p||cfg();return hFetch(hUrl(p,'/status?p='+encodeURIComponent(p.name||'')),{method:'GET'},3000)};
// pages: מערך Blob של PNG. גוף הבקשה = העמודים ברצף; הגדלים ב-s (מופרדים בפסיק)
// מחזיר מיד אחרי שהעוזר קיבל את העמודים: {ok, job (מזהה אצל העוזר), pr}. ההדפסה עצמה נמשכת – מעקב ב-hJob
// x – תוספת לכתובת (מדבקות: &w=&h=&r=, 8.12.2026)
async function hPrint(p,pages,name,x){const q='/print?p='+encodeURIComponent(p.name||'')+'&s='+pages.map(b=>b.size).join(',')+'&name='+encodeURIComponent(String(name||'edible').slice(0,40))+(x||'');
 const r=await hFetch(hUrl(p,q),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:new Blob(pages,{type:'application/octet-stream'})},180000);
 if(r.ok&&/^[0-9a-f]{18}$/.test(String(r.j.job||'')))return{ok:true,job:r.j.job,pr:String(r.j.printer||'')};
 if(r.ok)return{ok:false,msg:'עוזר ההדפסה במחשב ישן – מעתיקים את הגרסה החדשה של edb-helper.ps1'};
 return{ok:false,msg:r.down?'עוזר ההדפסה במחשב לא עונה (בדקו שהחלון של edb-helper פתוח)':(HE[r.j.err]||'שגיאה בעוזר ההדפסה')+(r.j.err==='no-printer'&&p.name?' (מחפש "'+p.name+'")':'')}}
const hJob=(p,id)=>hFetch(hUrl(p,'/job/'+id),{method:'GET'},20000);
// סבב 5: ביטול אצל העוזר – מוחק את העבודה מתור ההדפסה של Windows. עוזר ישן (בלי הכתובת הזו) עונה 404/405
const hCancel=(p,id)=>hFetch(hUrl(p,'/job/'+id+'/cancel'),{method:'POST'},15000);
/* מצבי המדפסת: כותרת (t) ומה לעשות (d). ההתנהגות של כפתור הנייר ב-L130 – לפי ההוראות הכלליות של Epson (לא נבדק במדפסת עצמה) */
const PS={spool:{t:'שולח למדפסת…'},printing:{t:'מדפיס עכשיו…',d:'אפשר להמשיך לעבוד כרגיל.'},
 'paper-out':{t:'חסר נייר במדפסת',d:'הכניסו דף אכיל למדפסת – ההדפסה תמשיך לבד. אם היא לא ממשיכה תוך כמה שניות: לחצו על כפתור הנייר במדפסת (הכפתור עם סמל הדף).'},
 jam:{t:'נייר תקוע במדפסת',d:'הוציאו בעדינות את הדף התקוע, ואז לחצו על כפתור הנייר במדפסת. ההדפסה תמשיך לבד.'},
 door:{t:'מכסה המדפסת פתוח',d:'סגרו את המכסה – ההדפסה תמשיך לבד.'},
 ink:{t:'נגמר הדיו במדפסת',d:'מלאו דיו לפי ההוראות של Epson – ההדפסה תמשיך אחרי זה.'},
 offline:{t:'המדפסת כבויה או מנותקת',d:'הדליקו את המדפסת ובדקו שכבל ה-USB מחובר למחשב. ההדפסה תמשיך לבד כשהמדפסת תחזור.'},
 paused:{t:'ההדפסה מושהית במחשב',d:'בתור ההדפסה של Windows לחצו "המשך" (Resume).'},
 error:{t:'תקלה במדפסת',d:'בדקו את המדפסת ואת חלון ההודעות של Epson במחשב. ההדפסה תמשיך לבד כשהתקלה תתוקן.'},
 done:{t:'הודפס בהצלחה'},cancelled:{t:'ההדפסה בוטלה בתור ההדפסה של Windows',d:'אם צריך – שלחו שוב.'},
 canceled:{t:'ההדפסה בוטלה',d:'אם צריך – שלחו שוב.'},
 timeout:{t:'ההדפסה בוטלה – עברו שעתיים בלי שהמדפסת הדפיסה',d:'תקנו את המדפסת ושלחו שוב.'},
 'print-failed':{t:'ההדפסה נכשלה במחשב',d:'שלחו שוב. אם זה חוזר – בדקו את המדפסת.'},
 lost:{t:'עוזר ההדפסה הפסיק לענות באמצע ההדפסה',d:'בדקו במדפסת אם הדף יצא. אם לא – הפעילו את edb-helper.bat ושלחו שוב.'}};
const WAITC=['paper-out','jam','door','ink','offline','paused','error'];
// ההודעה שנשמרת במסמך העבודה (עד 200 תווים). בתקלה כללית – גם הטקסט המקורי של Windows
const mtxt=(code,raw)=>{const t=(PS[code]||PS.error).t;return(code==='error'&&raw?t+' (Windows: '+String(raw).replace(/[\u0000-\u001f]/g,' ')+')':t).slice(0,200)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const lsJ=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k)||'null');return v==null?d:v}catch(e){return d}};
const lsW=(k,v)=>{try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v))}catch(e){}};

/* ---------- התחנה (edbs/main) – לטלפון ---------- */
let SN={t:0,v:null};
async function stn(force){if(!ok())return null;if(!force&&Date.now()-SN.t<60000)return SN.v;let v=null;
 try{const d=await fsx('/edbs/main');v=d&&d.fields?dec(d):null}catch(e){if(!e||e.code!==404)return SN.v}SN={t:Date.now(),v};return v}
const stnOn=v=>!!(v&&v.on===true);
const stnTxt=v=>!stnOn(v)?'':'תחנת הדפסה במחשב: '+(v.hp===false?'עוזר ההדפסה לא ענה':'פעילה')+', עדכון אחרון '+ago(+v.at||0);

/* ---------- שליחה מהטלפון לתחנה ---------- */
const ST={up:'שולח למחשב…',new:'נשלח – ממתין למחשב',taken:'מודפס עכשיו במחשב…',done:'הודפס בהצלחה',err:'ההדפסה נכשלה'};
const fin_=st=>st==='done'||st==='err';
// מצב לתצוגה (טלפון ותחנה): {lv: ok|run|warn|bad, t: כותרת, m: הודעה, d: מה לעשות}
function view(j){const c=String(j.code||''),P=PS[c];
 if(j.st==='new'&&j.code==='nopr')return{lv:'warn',t:'ממתין למדפסת',m:j.msg||'המדפסת לא מחוברת כרגע',d:'ההדפסה נשמרה בתור ותצא לבד כשהמדפסת תחזור'}; // 7.12.2026
 if(j.st==='new'&&+j.q>0)return{lv:'run',t:'ממתין בתור (מספר '+(+j.q)+')',m:+j.q===1?'יודפס מיד אחרי ההדפסה הנוכחית':'לפניו עוד '+(+j.q-1)+' הדפסות בתור – יודפס לבד כשיגיע תורו',d:''}; // 28.11: תור
 if(j.st==='err'&&(c==='canceled'||c==='timeout'))return{lv:'bad',t:'ההדפסה בוטלה',m:j.msg&&j.msg!=='ההדפסה בוטלה'?j.msg:'',d:P.d}; // סבב 5: ביטול ידני / אוטומטי – עד "אישור"
 if(j.st==='done')return{lv:'ok',t:'הודפס בהצלחה',m:j.msg&&!/^הודפס/.test(j.msg)?j.msg:'',d:''};
 if(j.st==='err')return{lv:'bad',t:'ההדפסה נכשלה',m:j.msg||'',d:P&&P.d||''};
 if(j.st==='taken'&&WAITC.includes(c))return{lv:'warn',t:j.msg||(P||PS.error).t,m:'',d:(P||PS.error).d};
 return{lv:'run',t:ST[j.st]||j.st,m:j.st==='taken'&&c==='spool'?PS.spool.t:'',d:''}}
const LVC={ok:'#2fae5b',run:'var(--acc)',warn:'#e6a21a',bad:'#e0483e'};
// טקסט ההודעה בביטול האוטומטי של העוזר (code 'timeout'): why = התקלה שחיכתה (paper-out…) או 'total' (3 שעות בסך הכול)
const toMsg=why=>why==='total'?'ההדפסה בוטלה – עברו 3 שעות וההדפסה לא הסתיימה':'ההדפסה בוטלה – עברו שעתיים בלי שהמדפסת הדפיסה (סיבה: '+(PS[why]&&WAITC.includes(why)?PS[why]:PS.error).t+')';
// סבב 5: "ביטול הדפסה" – לחיצה ראשונה מבקשת אישור (4 שניות), השנייה מבטלת. re = ציור מחדש של המקום שבו הכפתור מופיע
let ARM={k:'',t:0};
const armed=k=>ARM.k===k&&Date.now()-ARM.t<4000;
const cxBtn=(a,k)=>`<button class="btn r grow" data-a="${a}" data-v="${esc(k)}">${armed(a+'|'+k)?'לחצו שוב לאישור הביטול':'ביטול הדפסה'}</button>`;
function arm(a,k,re){const x=a+'|'+k;if(armed(x)){ARM={k:'',t:0};return true}ARM={k:x,t:Date.now()};re();setTimeout(re,4100);return false}
let JB=null;
const jHtml=()=>{const j=JB;if(!j)return'';const v=view(j);
 return `<p style="font-size:1.25rem;font-weight:800;color:${LVC[v.lv]}">${esc(v.t)}</p>${v.m?`<p>${esc(v.m)}</p>`:''}${v.d?`<p class="note" style="font-size:1rem">${esc(v.d)}</p>`:''}${j.st==='up'&&j.pg?`<p class="note">עמוד ${j.pg} מתוך ${j.n}</p>`:''}${j.st==='new'&&j.hint?`<p class="note">${esc(j.hint)}</p>`:''}
<div class="row" style="gap:8px">${fin_(j.st)?`<button class="btn grow" data-a="edbAckA" data-v="${esc(j.id)}">אישור</button>`:cxBtn('edbQx',j.id)+'<button class="btn g grow" data-a="closeDlg">סגירה</button>'}</div>`};
// חלון המצב פתוח? (#edbJs נשאר בתוך החלון גם אחרי שנסגר)
const jsOpen=()=>{const e=document.getElementById('edbJs'),d=e&&e.closest('dialog');return!!e&&(!d||d.open)};
const jShow=()=>{const e=document.getElementById('edbJs');if(e)e.innerHTML=jHtml();bn();return jsOpen()};
// השולח (up/new → err): st, msg. התחנה: גם code ו-ts (החוקים: רק מי שתפס)
async function jSet(id,st,msg,code){const f={st};if(msg)f.msg=String(msg).slice(0,200);if(code){f.code=code;f.ts=Date.now()}return fsx('/edbq/'+id+'?'+mask(Object.keys(f))+'&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fld(f)})})}
const jAck=(id,k)=>fsx('/edbq/'+id+'?'+mask([k])+'&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fld({[k]:true})})});

/* ---------- העבודות ששלחתי (טלפון): רשימה במכשיר עד "אישור", פס בראש האפליקציה כשחלון המצב סגור ---------- */
const mineK=()=>'lp-edb-mine|'+String(SY&&SY.bizId||'')+'|'+String(SY&&SY.uid||'');
const mine=()=>{const L=lsJ(mineK(),[]);return Array.isArray(L)?L.filter(x=>x&&typeof x.id==='string'):[]};
const mineW=L=>lsW(mineK(),L.length?L.slice(-10):null);
function mineUp(o){const L=mine(),i=L.findIndex(x=>x.id===o.id);if(i<0)L.push(Object.assign({t:Date.now()},o));else L[i]=Object.assign(L[i],o);mineW(L);return L}
// הודעה בולטת: popover (שכבה עליונה, לא חוסם את המסך), ובדפדפן ישן – div קבוע. לא מודפס
function box(id,html,top){let e=document.getElementById(id);
 if(!html){if(e){try{e.hidePopover&&e.matches(':popover-open')&&e.hidePopover()}catch(x){}e.remove()}return null}
 if(!e){e=document.createElement('div');e.id=id;e.setAttribute('role','alert');e.dir='rtl';
  const pop=typeof e.showPopover==='function';if(pop)e.setAttribute('popover','manual');
  const s=document.createElement('style');s.textContent='@media print{#'+id+'{display:none!important}}';document.head.appendChild(s);document.body.appendChild(e)}
 e.style.cssText='position:fixed;inset:auto;margin:0;left:50%;transform:translateX(-50%);z-index:2147483001;box-sizing:border-box;color:var(--ink,#111);background:var(--card,#fff);border:2px solid var(--line,#888);border-radius:16px;box-shadow:0 8px 32px #0009;padding:14px 16px;text-align:start;overflow:auto;max-height:80vh;'+top;
 e.innerHTML=html;
 try{if(e.showPopover){if(e.matches(':popover-open'))e.hidePopover();e.showPopover()}}catch(x){} // מוצג מחדש – מעל חלון שנפתח אחריו
 return e}
const boxHtml=(v,extra,btns)=>`<div style="border-inline-start:6px solid ${LVC[v.lv]};padding-inline-start:12px"><div style="font-size:.85rem;opacity:.8">הדפסת דף אכיל${extra?' · '+esc(extra):''}</div><div style="font-size:1.35rem;font-weight:800;color:${LVC[v.lv]};margin:2px 0 4px">${esc(v.t)}</div>${v.m?`<div style="font-size:1.05rem">${esc(v.m)}</div>`:''}${v.d?`<div style="font-size:1.05rem;margin-top:4px">${esc(v.d)}</div>`:''}<div style="display:flex;gap:8px;margin-top:10px">${btns}</div></div>`;
// הפס בטלפון: העבודה החדשה ביותר שלא אושרה, כשחלון המצב שלה לא פתוח
// 7.12.2026: "מזעור" – הפס הופך לכפתור קטן בראש המסך (לחיצה מחזירה). כשהדפסה מסתיימת (הודפס / נכשל) הפס חוזר לגודל מלא
let BNMIN=0;
function bn(){if(typeof document==='undefined'||!SY||!SY.uid){box('edbBn','');return}
 const L=mine().sort((a,b)=>(b.t||0)-(a.t||0)),open=jsOpen()&&JB?JB.id:'';
 const j=L.find(x=>x.id!==open);if(!j){BNMIN=0;box('edbBn','');return}
 const v=view(j),more=L.filter(x=>x.id!==open).length-1;
 if(BNMIN&&L.some(x=>x.id!==open&&fin_(x.st)))BNMIN=0;
 if(BNMIN){box('edbBn',`<button class="btn g" data-a="edbBnMax" aria-label="הצגת מצב ההדפסה" style="min-height:40px;padding:0 14px;font-weight:700;white-space:nowrap;border-color:${LVC[v.lv]};color:${LVC[v.lv]}">🖨 ${esc(v.t)}${more>0?' (+'+more+')':''}</button>`,'top:calc(env(safe-area-inset-top,0px) + 8px);width:auto;max-width:70vw;padding:3px;border-radius:999px;box-shadow:0 4px 14px #0006;');return}
 box('edbBn',boxHtml(v,j.name||'',(fin_(j.st)?`<button class="btn grow" data-a="edbAckA" data-v="${esc(j.id)}">אישור</button>`:`<button class="btn g grow" data-a="edbJOpen" data-v="${esc(j.id)}">פרטים</button>`+cxBtn('edbQx',j.id)+`<button class="btn g" data-a="edbBnMin" aria-label="מזעור החלון" title="מזעור">מזעור</button>`)+(more>0?`<span class="note" style="align-self:center">ועוד ${more}</span>`:'')),'top:calc(env(safe-area-inset-top,0px) + 8px);width:min(560px,96vw);')}
ACT.edbBnMin=()=>{BNMIN=1;bn()};ACT.edbBnMax=()=>{BNMIN=0;bn()};
ACT.edbAckA=async el=>{const id=el&&el.dataset.v;if(!id)return;const L=mine().filter(x=>x.id!==id);mineW(L);
 if(JB&&JB.id===id){JB=null;if(jsOpen())closeDlg()}bn();try{await jAck(id,'ackA')}catch(e){}};
ACT.edbJOpen=el=>{const j=mine().find(x=>x.id===(el&&el.dataset.v));if(!j)return;JB=Object.assign({},j);dlg(`<h3>שליחה למחשב – ${esc(j.name||'דף אכיל')}</h3><div id="edbJs">${jHtml()}</div>`);bn()};
// מעקב ברקע אחרי העבודות ששלחתי (כל 3 שניות כשחלון המצב פתוח, אחרת כל 6), עד סיום; עד 3 שעות לעבודה
let MT=0;
async function mineTick(){clearTimeout(MT);let wait=6000;
 try{if(!ok()){wait=30000;return}const L=mine(),act=L.filter(x=>!fin_(x.st)&&x.st!=='up'&&Date.now()-(x.t||0)<3*3600e3).sort((a,b)=>(b.t||0)-(a.t||0)).slice(0,3);
  if(!act.length){bn();wait=30000;return}if(document.hidden){wait=15000;return}
  for(const x of act){let d=null;try{d=await fsx('/edbq/'+x.id)}catch(e){if(e&&e.code===404){mineW(mine().filter(y=>y.id!==x.id));continue}}
   const j=d&&d.fields?dec(d):null;if(!j)continue;
   if(j.ackA===true){mineW(mine().filter(y=>y.id!==x.id));continue} // אושר כבר במכשיר אחר
   mineUp({id:x.id,st:j.st,code:j.code||'',msg:j.msg||'',at:+j.at||0});if(JB&&JB.id===x.id){Object.assign(JB,{st:j.st,code:j.code||'',msg:j.msg||''});jShow()}}
  await mineQ();bn();if(jsOpen())wait=3000}
 catch(e){wait=15000}finally{MT=setTimeout(mineTick,wait)}}
setTimeout(mineTick,5000);
// 28.11.2026: המקום בתור של העבודות שלי שממתינות ('new') – שאילתה אחת על edbq (new / taken). כשלון – בלי מספר (כמו קודם)
async function qList(){const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'edbq'}],where:{fieldFilter:{field:{fieldPath:'st'},op:'IN',value:{arrayValue:{values:[{stringValue:'new'},{stringValue:'taken'}]}}}},limit:50}})});
 const L=(r||[]).filter(x=>x&&x.document).map(x=>dec(x.document));return{wait:L.filter(x=>x.st==='new'),taken:L.filter(x=>x.st==='taken')}}
async function mineQ(){const nw=mine().filter(x=>x.st==='new');if(!nw.length)return;let Q=null;try{Q=await qList()}catch(e){return}
 const busy=qBusy(Q.taken);for(const x of nw){const me=Q.wait.find(y=>y.id===x.id),q=me?qNum(Q.wait,busy,me):0;if((x.q||0)!==q)mineUp({id:x.id,q});if(JB&&JB.id===x.id&&(JB.q||0)!==q){JB.q=q;jShow()}}}
// סגירת חלון המצב → הפס מופיע מיד
setTimeout(()=>{const d=document.getElementById('dlg');if(d&&d.addEventListener)d.addEventListener('close',()=>setTimeout(bn,0))},0);
async function stDel(id,n){const t=await tok();for(let i=0;i<n;i++){try{await fetch(STB()+'/'+encodeURIComponent(fp(id,i)),{method:'DELETE',headers:{Authorization:'Firebase '+t}})}catch(e){}}}
// pages: Blob[] (PNG). מחזיר אחרי שהעבודה נשלחה (true) או נכשלה / בוטלה (false); המצב מתעדכן בחלון
const jOpen=(name,s,o)=>{JB=Object.assign({name:String(name||'דף אכיל').slice(0,40),hint:s&&s.hp===false?'עוזר ההדפסה במחשב לא ענה לאחרונה – כדאי לבדוק שהמחשב פועל':''},o);dlg(`<h3>שליחה למחשב – ${esc(JB.name)}</h3><div id="edbJs">${jHtml()}</div>`)};
const cxd=id=>{const x=mine().find(y=>y.id===id);return!!(x&&x.code==='canceled')||!!(JB&&JB.id===id&&JB.code==='canceled')}; // בוטל בטלפון בזמן ההעלאה
async function send(pages,name){if(!ok())throw new Error('אין הרשאה');if(!pages||!pages.length||pages.length>10)throw new Error('אין עמודים');
 if(pages.some(b=>!b||b.size>MAXB))throw new Error('תמונת העמוד גדולה מדי');
 const id=rid(),n=pages.length,s=await stn();jOpen(name,s,{id,n,st:'up',pg:0});
 try{await fsx('/edbq?documentId='+id,{method:'POST',body:JSON.stringify({fields:fld({by:SY.uid,at:Date.now(),st:'up',n})})})}
 catch(e){JB.st='err';JB.msg=e.offline?'אין חיבור לאינטרנט':'לא נשמר ('+(e.message||e)+')';jShow();return false}
 try{const t=await tok();for(let i=0;i<n;i++){if(!JB||JB.id!==id||JB.st!=='up')return false;JB.pg=i+1;jShow();let r;
   try{r=await fetch(STB()+'?uploadType=media&name='+encodeURIComponent(fp(id,i)),{method:'POST',headers:{Authorization:'Firebase '+t,'Content-Type':'image/png'},body:pages[i]})}catch(e){throw new Error('אין חיבור לאינטרנט')}
   if(!r.ok)throw new Error(r.status===403?'אין הרשאה להעלות':'ההעלאה נכשלה ('+r.status+')')}
  if(cxd(id))return false;
  await jSet(id,'new');mineUp({id,n,name:JB?JB.name:'',st:'new'});if(JB&&JB.id===id){JB.st='new';jShow()}}
 catch(e){if(cxd(id))return false;const m=e&&e.message||String(e);try{await jSet(id,'err',m)}catch(e2){}stDel(id,n);if(JB&&JB.id===id){JB.st='err';JB.msg=m;jShow()}return false}
 clearTimeout(MT);MT=setTimeout(mineTick,3000);return true}
// סבב 5: הדפסה מהאלבום – עבודה עם alb (מזהה הדף באלבום), ישר במצב 'new', בלי העלאה. התחנה מורידה את הדף מהאלבום
async function sendAlb(alb,name){if(!ok())throw new Error('אין הרשאה');if(!/^[A-Za-z0-9_-]{8,40}$/.test(String(alb||'')))throw new Error('דף לא תקין');
 const id=rid(),s=await stn();jOpen(name,s,{id,n:1,alb:1,st:'new'});
 try{await fsx('/edbq?documentId='+id,{method:'POST',body:JSON.stringify({fields:fld({by:SY.uid,at:Date.now(),st:'new',n:1,alb})})})}
 catch(e){JB.st='err';JB.msg=e.offline?'אין חיבור לאינטרנט':'לא נשמר ('+(e.message||e)+')';jShow();return false}
 mineUp({id,n:1,alb:1,name:JB.name,st:'new'});jShow();clearTimeout(MT);MT=setTimeout(mineTick,3000);return true}
// סבב 5: ביטול בידי השולח – בכל מצב שאינו סופי (up / new / taken), אחרי לחיצה שנייה. "ההדפסה בוטלה" נשאר עד "אישור".
//   כשהמחשב כבר מדפיס (taken) – התחנה רואה את הביטול תוך 15 שניות ומוחקת את העבודה מתור ההדפסה של Windows
ACT.edbQx=async el=>{const id=el&&el.dataset.v||(JB&&JB.id);if(!id)return;const m=mine().find(x=>x.id===id),j=JB&&JB.id===id?JB:m;if(!j||fin_(j.st))return;
 if(!arm('edbQx',id,()=>jShow()))return;
 const was={st:j.st,code:j.code||'',msg:j.msg||''},cx={st:'err',code:'canceled',msg:'ההדפסה בוטלה'};
 Object.assign(j,cx);if(m&&m!==j)Object.assign(m,cx);jShow();
 try{await jSet(id,'err','ההדפסה בוטלה','canceled')}
 catch(e){if(was.st!=='up'){Object.assign(j,was);toast('הביטול נכשל – ייתכן שההדפסה כבר הסתיימה. בודק שוב…');jShow();clearTimeout(MT);MT=setTimeout(mineTick,500);return}}
 mineUp(Object.assign({id,n:j.n||1,name:j.name||''},j.alb?{alb:1}:{},cx));if(!j.alb)stDel(id,j.n||1);jShow()};

/* ---------- התחנה במחשב: לולאה ברקע ---------- */
const W={busy:0,lk:0,hp:null,hb:0,hbOn:null,err:'',pr:'',last:'',t:null,cq:[]}; // cq – העבודות מהענן שממתינות ('new'): [{id, at}] (28.11, תור)
function dot(){let e=document.getElementById('edbStDot');const c=cfg();
 if(!c.on){if(e)e.remove();return}
 if(!e){e=document.createElement('div');e.id='edbStDot';e.setAttribute('aria-hidden','true');
  e.style.cssText='position:fixed;left:4px;bottom:4px;width:10px;height:10px;border-radius:50%;z-index:2147483000;pointer-events:none;opacity:.85;box-shadow:0 0 0 1px #0008';
  const s=document.createElement('style');s.textContent='@media print{#edbStDot{display:none!important}}';e.appendChild(s);document.body.appendChild(e)}
 const col=!ok()?'#888':W.err?'#e0483e':W.busy?'#e6b422':'#2fae5b';e.style.background=col;
 e.title='תחנת דף אכיל: '+(!ok()?'אין הרשאה / לא מחובר':W.err||(W.busy?'מדפיס…':'פעילה'))}
async function beat(force){const c=cfg();if(!ok())return;const on=c.on,hp=W.hp===true;
 if(!force&&W.hbOn===on&&W.hbHp===hp&&Date.now()-W.hb<10*60000)return;
 try{await fsx('/edbs/main',{method:'PATCH',body:JSON.stringify({fields:fld({by:SY.uid,at:Date.now(),on,pr:(W.pr||c.name||'').slice(0,80),hp})})});W.hb=Date.now();W.hbOn=on;W.hbHp=hp;SN={t:0,v:null}}catch(e){}}
/* ---------- הודעות בתחנה: חלון בולט מעל כל מסך (גם מסך המדבקות), עד "אישור". נשמר במכשיר – נשאר גם אחרי רענון ----------
   פריט: {k (מפתח), id (מסמך בענן; ריק בהדפסה ישירה מהמחשב), st, code, msg, t, nm}. מוצג הפריט החדש ביותר; בזמן הדפסה רגילה אפשר "הסתרה" */
const OVK='lp-edb-ov',CURK='lp-edb-cur-job';
const ovL=()=>{const L=lsJ(OVK,[]);return Array.isArray(L)?L.filter(x=>x&&x.k):[]};
let OVH='';
function ovUp(o){const L=ovL(),i=L.findIndex(x=>x.k===o.k);if(i<0)L.push(Object.assign({t:Date.now()},o));else L[i]=Object.assign(L[i],o);lsW(OVK,L.slice(-10));ov()}
// 28.11: הדפסה ממתינה בתור (הדפסה ישירה מהמחשב הזה) מוצגת רק כשאין הודעה אחרת; אחרת – שורה "ממתינות בתור: N"
const isQ=x=>x.st==='new'&&x.code==='queue';
function ov(){const L=ovL().sort((a,b)=>(isQ(a)-isQ(b))||(b.t||0)-(a.t||0)),j=L[0];
 if(!j||!cfg().on){box('edbOv','');return}
 const sig=j.k+'|'+j.st+'|'+j.code+'|'+(j.q||0);if(OVH===sig&&!fin_(j.st)&&!WAITC.includes(j.code)){box('edbOv','');return}
 const nq=L.filter(isQ).length+W.cq.length-(isQ(j)?1:0),v=Object.assign({},view(j)),more=L.filter(x=>!isQ(x)).length-(isQ(j)?0:1);
 if(nq>0)v.m=(v.m?v.m+' · ':'')+'ממתינות בתור: '+nq+' הדפסות – יודפסו אחת אחרי השנייה';
 box('edbOv',boxHtml(v,(j.id?'נשלח מטלפון':'מהמחשב הזה')+(j.nm?' · '+j.nm:''),(fin_(j.st)?`<button class="btn grow" data-a="edbAckS" data-v="${esc(j.k)}" style="min-height:52px;font-size:1.15rem">אישור</button>`:(WAITC.includes(j.code)?'':`<button class="btn g grow" data-a="edbOvH" data-v="${esc(sig)}">הסתרה</button>`)+cxBtn('edbCxS',j.k))+(more>0?`<span class="note" style="align-self:center">ועוד ${more}</span>`:'')),'top:12px;width:min(600px,94vw);border:4px solid '+LVC[v.lv]+';')}
ACT.edbAckS=async el=>{const k=el&&el.dataset.v,j=ovL().find(x=>x.k===k);lsW(OVK,ovL().filter(x=>x.k!==k));ov();if(j&&j.id){try{await jAck(j.id,'ackS')}catch(e){}}};
ACT.edbOvH=el=>{OVH=el&&el.dataset.v||'';ov()};
// סבב 5: "ביטול הדפסה" בתחנה (אחרי לחיצה שנייה) – העבודה שבמעקב (CURJ), או פריט שנשאר בחלון בלי מעקב
ACT.edbCxS=async el=>{const k=el&&el.dataset.v,it=ovL().find(x=>x.k===k);if(!it||fin_(it.st))return;
 if(!arm('edbCxS',k,()=>{OVH='';ov()}))return;
 const qi=LQ.findIndex(x=>x.k===k);if(qi>=0){const J=LQ.splice(qi,1)[0];J.pages=null;ovUp({k,st:'err',code:'canceled',msg:'ההדפסה בוטלה במחשב (לפני שהודפסה)',q:0});qRefresh();return} // 28.11: ממתינה בתור – יוצאת מהתור
 await cxJob(CURJ&&CURJ.k===k?CURJ:{k,id:it.id||'',n:1,hid:''},'ההדפסה בוטלה במחשב',true)};

/* ---------- מעקב אחרי עבודה אצל העוזר (GET /job/<id>), עד done / err ----------
   J: {k, id (מסמך בענן או ריק), n, hid, nm, alb, end}. דיווח לענן רק כשהמצב משתנה. העוזר לא עונה ~2 דקות / לא מכיר את העבודה – err (lost).
   סבב 5: J.end – העבודה הסתיימה / בוטלה (פעם אחת בלבד). כל 5 סבבים (15 שניות) – בדיקה אם השולח ביטל בענן */
let CURJ=null;
// ביטול: אצל העוזר (מחיקה מתור ההדפסה של Windows), בענן (cloud – כשהביטול התחיל כאן), והודעה עד "אישור"
async function cxJob(J,msg,cloud){if(J.end)return;J.end=1;const c=cfg();let m=String(msg||'ההדפסה בוטלה');
 if(J.hid){const r=await hCancel(c,J.hid);
  if(!r.ok)m+=' – עוזר ההדפסה לא אישר שהעבודה נמחקה מתור ההדפסה של Windows. אם הדף עדיין עלול לצאת: פתחו את תור ההדפסה במחשב ובטלו שם.';
  else if(r.j.state==='done')m+=' – אבל הדף כבר הודפס לפני הביטול.';
  else if(/could not remove/.test(String(r.j.raw||'')))m+=' – לא הצלחנו למחוק מתור ההדפסה של Windows. פתחו את תור ההדפסה במחשב ובטלו שם.'}
 m=m.slice(0,200);
 if(J.id&&cloud){try{await jSet(J.id,'err',m,'canceled')}catch(e){}}
 if(J.id&&!J.alb)stDel(J.id,J.n||1);
 ovUp({k:J.k,st:'err',code:'canceled',msg:m});lsW(CURK,null);if(CURJ===J)CURJ=null;W.busy=0;W.err='';dot()}
async function follow(c,J){let last='',fails=0,k=0,lc='';CURJ=J;
 for(;;){await sleep(3000);if(J.end)return;
  if(++k%5===0){if(J.id){let j=null;try{const d=await fsx('/edbq/'+J.id);j=d&&d.fields?dec(d):null}catch(e){}if(J.end)return;
   if(j&&j.st==='err'&&j.code==='canceled')return cxJob(J,'ההדפסה בוטלה בטלפון',false)}
   if(navigator.onLine!==false)await qPoll();if(J.end)return} // 28.11: העבודות שממתינות בתור (לחלון של התחנה)
  const r=await hJob(c,J.hid);if(J.end)return;
  if(!r.ok){if(r.st===404||++fails>=40)return fin(J,'err','lost',PS.lost.t);continue}
  fails=0;const x=r.j,code=PS[x.code]?x.code:'error';if(x.state==='waiting'&&WAITC.includes(code))lc=code;
  if(x.state==='done')return fin(J,'done','done','הודפס בהצלחה'+(x.printer?' ב-'+String(x.printer).slice(0,60):''));
  if(x.state==='err')return fin(J,'err',code,code==='timeout'?toMsg(String(x.why||'')||lc):code==='canceled'?'ההדפסה בוטלה':mtxt(code,x.raw));
  const msg=x.state==='waiting'?mtxt(code,x.raw):(PS[code]||PS.printing).t;
  if(code+'|'+msg!==last){last=code+'|'+msg;ovUp({k:J.k,st:'taken',code,msg});W.err=x.state==='waiting'?msg:'';dot();
   if(J.id){try{await fsx('/edbq/'+J.id+'?'+mask(['msg','code','ts'])+'&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fld({msg,code,ts:Date.now()})})})}catch(e){}}}
  beat()}}
async function fin(J,st,code,msg){if(J.end)return;J.end=1;if(CURJ===J)CURJ=null;if(J.id){try{await jSet(J.id,st,msg,code)}catch(e){}if(!J.alb)stDel(J.id,J.n)}
 ovUp({k:J.k,st,code,msg});lsW(CURK,null);W.busy=0;W.err='';
 if(st==='done')W.last='הודפס '+new Date().toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'});dot()}
async function one(c,d){const j=dec(d.document),id=j.id,alb=typeof j.alb==='string'&&/^[A-Za-z0-9_-]{8,40}$/.test(j.alb)?j.alb:'',n=alb?1:Math.max(1,Math.min(10,+j.n||1));
 if(!(+j.at>Date.now()-DAY)){try{await jSet(id,'err','פג תוקף – לא הודפס תוך 24 שעות')}catch(e){}return}
 // תפיסה אטומית: רק אם המסמך לא השתנה מאז הקריאה (ובחוקים: רק מ-'new')
 try{await fsx('/edbq/'+id+'?'+mask(['st','tk','msg'])+'&currentDocument.updateTime='+encodeURIComponent(d.document.updateTime),{method:'PATCH',body:JSON.stringify({fields:fld({st:'taken',tk:SY.uid,msg:'המחשב מדפיס'})})})}catch(e){return}
 const J={k:id,id,n,hid:'',nm:'',alb:!!alb};CURJ=J;W.busy=1;dot();lsW(CURK,J);ovUp({k:id,id,st:'taken',code:'spool',msg:PS.spool.t});let res;
 try{const t=await tok(),pages=[];
  // סבב 5: עבודה מהאלבום – הדף מ-edb_album (לא נמחק אחרי ההדפסה)
  // 28.11.2026: שגיאת רשת בהורדה (בשטח: "Failed to fetch") – הודעה ברורה שמבדילה בין הענן לבין עוזר ההדפסה
  for(let i=0;i<n;i++){let r,b;const dl='לא הצלחתי להוריד את הדף מהענן';
   for(let a=0;a<2&&!b;a++){if(a)await new Promise(z=>setTimeout(z,2000)); // ניסיון שני אחרי 2 שניות
    try{r=await fetch(STB()+'/'+encodeURIComponent(alb?pre()+'edb_album/'+alb+'/page.png':fp(id,i))+'?alt=media',{headers:{Authorization:'Firebase '+t},cache:'no-store'})}catch(e){if(a)throw new Error(dl+' (שגיאת רשת: '+String(e&&e.message||e).slice(0,60)+')');continue}
    if(!r.ok)throw new Error((alb?'הדף לא נמצא באלבום':dl)+' ('+r.status+')');
    try{b=await r.blob()}catch(e){if(a)throw new Error(dl+' (ההורדה נקטעה)')}}
   pages.push(b)}
  if(J.end)return; // בוטל בזמן ההורדה
  res=await hPrint(c,pages,'edible-'+id.slice(0,6))}
 catch(e){res={ok:false,msg:e&&e.message||String(e)}}
 if(J.end){if(res.ok)hCancel(c,res.job);return} // בוטל בזמן השליחה לעוזר – מבטלים גם אצלו
 if(!res.ok)return fin(J,'err','print-failed',res.msg);
 J.hid=res.job;lsW(CURK,J);ovUp({k:id,code:'printing',msg:PS.printing.t});
 try{await fsx('/edbq/'+id+'?'+mask(['msg','code','ts'])+'&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fld({msg:PS.printing.t,code:'printing',ts:Date.now()})})})}catch(e){}
 return follow(c,J)}
// הדפסה ישירה מהמחשב הזה (התחנה עצמה). 28.11.2026: נכנסת לתור (LQ) – לא נכשלת כשהמדפסת עסוקה.
//   אין לפניה כלום: מחכים עד שהעמודים נמסרו לעוזר (כמו קודם – תקלה בעוזר זורקת שגיאה, בלי הודעה בחלון) ומחזירים {ok, job, pr}.
//   יש לפניה עבודה: מחזירים מיד {ok, queued: N}; המצב ("ממתין בתור (מספר N)" ← מדפיס ← הודפס) – בחלון ההודעות של התחנה
const LQ=[];let LSEQ=0;
async function local(pages,name){if(!pages||!pages.length)throw new Error('אין עמודים');
 const J={k:'L'+rid().slice(0,12),id:'',n:pages.length,hid:'',nm:String(name||'edible').slice(0,40),pages,at:Date.now(),seq:++LSEQ};
 const q=qNum([...LQ,...W.cq,J],!!W.busy,J);LQ.push(J);
 if(!q){const p=new Promise((res,rej)=>{J.wait={res,rej}});kick(0);return p}
 J.q=q;ovUp({k:J.k,st:'new',code:'queue',msg:'',nm:J.nm==='edible'?'':J.nm,q});dot();kick(0);return{ok:true,queued:q}}
// המקומות בתור של ההדפסות הישירות (אחרי כל שינוי בתור)
function qRefresh(){const all=[...LQ,...W.cq];for(const J of LQ){if(J.wait)continue;const q=qPos(all,J);if(J.q!==q){J.q=q;ovUp({k:J.k,st:'new',code:'queue',q})}}ov()}
// כישלון של הדפסה ישירה לפני שנמסרה לעוזר: מי שמחכה (wait) – שגיאה למסך ששלח; אחרת – הודעה בחלון עד "אישור"
function lFail(J,msg){J.pages=null;if(CURJ===J)CURJ=null;W.busy=0;dot();if(J.wait){const w=J.wait;J.wait=null;lsW(OVK,ovL().filter(x=>x.k!==J.k));ov();w.rej(new Error(msg));return}
 ovUp({k:J.k,st:'err',code:'print-failed',msg:String(msg).slice(0,200),q:0})}
async function runLocal(c,J){try{return await runLocal0(c,J)}catch(e){if(!J.hid)return lFail(J,e&&e.message||String(e));W.busy=0;CURJ=null;dot()}}
async function runLocal0(c,J){CURJ=J;W.busy=1;dot();ovUp({k:J.k,st:'taken',code:'spool',msg:PS.spool.t,nm:J.nm==='edible'?'':J.nm,q:0,t:Date.now()});let r; // t – עכשיו: ההודעה שלה היא החדשה ביותר
 try{r=await hPrint(c,J.pages,J.nm)}catch(e){r={ok:false,msg:e&&e.message||String(e)}}
 J.pages=null;
 if(J.end){if(r.ok)hCancel(c,r.job);if(J.wait){const w=J.wait;J.wait=null;w.rej(new Error('ההדפסה בוטלה'))}return} // בוטל בזמן השליחה לעוזר
 if(!r.ok)return lFail(J,r.msg);
 J.hid=r.job;lsW(CURK,{k:J.k,id:'',n:J.n,hid:J.hid,nm:''});ovUp({k:J.k,code:'printing',msg:PS.printing.t});
 if(J.wait){const w=J.wait;J.wait=null;w.res({ok:true,job:r.job,pr:r.pr})}
 return follow(c,J)}
// העבודות מהענן שממתינות – לשורה "ממתינות בתור" ולמספרים בתור (גם בזמן הדפסה, כל 15 שניות)
async function qPoll(){try{const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'edbq'}],where:{fieldFilter:{field:{fieldPath:'st'},op:'EQUAL',value:{stringValue:'new'}}},limit:10}})});
 const L=(r||[]).filter(x=>x&&x.document);W.cq=L.map(x=>({id:idOf(x.document),at:+fvj(x.document.fields.at)||0}));qRefresh();return L}catch(e){return null}}
const kick=ms=>{clearTimeout(W.t);W.t=setTimeout(tick,ms||0)};
// אחרי רענון / כיבוי באמצע הדפסה: ממשיכים לעקוב (או מסמנים כישלון אם העמודים עוד לא נשלחו לעוזר)
let RES=0;
async function resume(c){if(RES)return;RES=1;const J=lsJ(CURK,null);if(!J||!J.k)return;
 if(J.id){let d=null;try{d=await fsx('/edbq/'+J.id)}catch(e){}const j=d&&d.fields?dec(d):null;if(!j||j.st!=='taken'||j.tk!==SY.uid){lsW(CURK,null);return}}
 W.busy=1;dot();if(!J.hid)return fin(J,'err','print-failed','ההדפסה נקטעה במחשב (רענון או כיבוי) לפני שנשלחה למדפסת – שלחו שוב');
 return follow(c,J)}
// 28.11: הדפסות ישירות שחיכו בתור לפני רענון / כיבוי – העמודים היו רק בזיכרון. הודעה עד "אישור"
try{const L=ovL();if(L.some(isQ)){lsW(OVK,L.map(x=>isQ(x)?Object.assign({},x,{st:'err',code:'print-failed',msg:'ההדפסה לא נשלחה – המחשב רוענן לפני שהגיע תורה. שלחו שוב.',q:0}):x))}}catch(e){}
// הלולאה: עבודה אחת בכל פעם (W.lk – רק לולאה אחת פעילה), לפי הסדר – הדפסה ישירה או עבודה מהענן, המוקדמת ביותר
async function tick(){let wait=15000,lk=0;
 try{const c=cfg();dot();ov();if(!c.on||!ok()){W.err='';while(LQ.length)lFail(LQ.shift(),'תחנת ההדפסה כבויה במחשב הזה');return}
  if(W.busy||W.lk){wait=5000;return}
  W.lk=lk=1;
  if(navigator.onLine===false&&!LQ.length){W.err='אין חיבור לאינטרנט';wait=30000;return}
  const h=await hStatus(c);W.hp=h.ok;W.pr=h.ok?String(h.j.chosen||''):W.pr;W.err=h.ok?(h.j.chosen?'':'מדפסת "'+c.name+'" לא נמצאה במחשב'):'עוזר ההדפסה לא עונה';dot();beat();
  if(!h.ok||!h.j.chosen){const m=h.ok?'המדפסת "'+c.name+'" לא נמצאה במחשב':'עוזר ההדפסה במחשב לא עונה (בדקו שהחלון של edb-helper פתוח)';for(const J of LQ){const w=J.wait;J.wait=null;J.q=qPos([...LQ,...W.cq],J);ovUp({k:J.k,st:'new',code:'nopr',msg:m,nm:J.nm==='edible'?'':J.nm,q:J.q});if(w)w.res({ok:true,queued:J.q})}wait=30000;return} // 7.12.2026: ממתינה למדפסת (לא נכשלת)
  if(!RES){await resume(c);wait=1000;return}
  const L=navigator.onLine===false?null:await qPoll();if(!L)W.cq=[];
  const nx=qNext(LQ,W.cq);if(!nx)return;
  // הדפסה ישירה שחיכתה למסירה לעוזר, אבל התברר שיש לפניה עבודה מהענן – עוברת להמתנה בתור (המסך ששלח משתחרר)
  for(const J of LQ)if(J.wait&&J!==nx.x){const w=J.wait;J.wait=null;J.q=qPos([...LQ,...W.cq],J);ovUp({k:J.k,st:'new',code:'queue',msg:'',nm:J.nm==='edible'?'':J.nm,q:J.q});w.res({ok:true,queued:J.q})}
  wait=1000; // יש עבודה – הבאה בתור מיד אחריה
  if(nx.src==='L'){LQ.splice(LQ.indexOf(nx.x),1);qRefresh();await runLocal(c,nx.x)}
  else{const d=L.find(x=>idOf(x.document)===nx.x.id);W.cq=W.cq.filter(x=>x.id!==nx.x.id);qRefresh();await one(c,d)}}
 catch(e){W.busy=0;wait=60000}
 finally{if(lk)W.lk=0;dot();clearTimeout(W.t);W.t=setTimeout(tick,wait)}}
setTimeout(tick,8000);
function setCfg(o){const was=cfg().on;cfgSet(Object.assign({},o,{port:DEF.port}));dot();ov();if(o.on!==was||o.on){W.hbOn=null;beat(true)}clearTimeout(W.t);W.t=setTimeout(tick,1000)}

root.EdbSt={box,cfg,setCfg,ok,stn,stnOn,stnTxt,send,sendAlb,local,LQ,EdbQ,hStatus,hPrint,hJob,hCancel,HE,PS,view,mtxt,toMsg,W,DEF};
})(typeof window!=='undefined'?window:globalThis);
