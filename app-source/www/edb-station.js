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
     ביטול עבודה שממתינה בתור: בטלפון – כמו קודם (new → err); בתחנה – הדפסה ישירה שממתינה יוצאת מהתור. אין שינוי בחוקים.
   11.12.2026 (בקשת בעל העסק): "ממתין לאיסוף". הזמנה מהמייל של גיטי (isMail) שנתקלת ב"חסר נייר" – התחנה שומרת אותה בענן כ-'hold' (holdAt),
     ואז מוחקת אותה מתור ההדפסה של Windows (כך דף של לקוחה אחת לא יוצא בטעות ללקוחה אחרת). לא נמחקה – חוזרת ל-'taken' וממשיכה כרגיל.
     בתחנה: חלון "הזמנות ממתינות לאיסוף" מעל כל מסך (#edbHold), כפתור "הלקוחה הגיעה – להדפיס" לכל הזמנה (hold → new: נכנסת לתור, לפי at
     המקורי – כלומר ראשונה) וביטול בשתי לחיצות. עבודה שכבר חיכתה לאיסוף (holdAt) לא נשמרת שוב – בחסר נייר מוצגת ההוראה הגדולה.
     פג תוקף אחרי 3 ימים (HOLD) – בשרת (edb-mail.js clean: err, code 'expired', "לטיפול" בלי מייל ללקוחה); כלל 24 השעות לא חל עליה.
  15.12.2026 (בקשת בעל העסק): "הדפס במדפסת בחנות" – דפים רגילים מהאפליקציה (לא דף אכיל ולא מדבקות; הראשון: מחירים ומבצעים למדף).
    window.StorePrint: ok() – מותר (מנהל / עובד עם edb) ויש תחנה פעילה; sync() – מציג / מסתיר כל כפתור עם data-sp; sendPdf(pdf, name) –
    כל עמוד ב-PDF הופך ל-PNG של 300 DPI (pdf.js; עמוד לרוחב מסובב לאורך) ונשלח כמו דף אכיל (אותו תור, חלון מצב ופס), עם k:'doc' במסמך העבודה. עד 30 דפים.
    בתחנה: עבודה עם k 'doc' נשלחת לעוזר במצב plain (A4 רגיל, התאמה לשטח ההדפסה, הגדרות ברירת המחדל של המדפסת) ל"מדפסת הרגילה"
     (lp-edb-prn.dn – חובה; אין נסיגה למדפסת ברירת המחדל של Windows). כלל בטיחות: אף פעם לא במדפסת הדף האכיל ולא במדפסת המדבקות
     (השדות בהגדרות וגם שמות ברירת המחדל L130 / CL-E321) – נבדק בתחנה (/status?m=plain) וגם בעוזר (x, y). עוזר ישן (בלי plain) – העבודה
     נכשלת עם הודעה, בלי נסיגה למצב דף אכיל. תיקון בודק: התחנה מפרסמת בדופק dk:true רק כשהיא יודעת להדפיס דף רגיל (עוזר עם plain,
     מדפסת רגילה מוגדרת ונמצאה) – הטלפון מציג את הכפתור ושולח רק אז (תחנה ישנה לא כותבת dk). דף רגיל וחסר מדפסת דף אכיל לא חוסמים
     זה את זה: כשמדפסת הדף האכיל לא נמצאה – התחנה עדיין מדפיסה דפים רגילים; דף רגיל שממתין לתקלה במדפסת יותר מ-10 דקות – מבוטל (err). */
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
/* 9.12.2026 (החלטת בעל העסק): הדפסה מקובצת – כל מה שנשלח באותה פעולה (כמה קבצים, כמה דפים, עותקים) = עבודה אחת למשתמש:
   פס אחד עם התקדמות ואישור אחד בסוף. בענן: כל דף = מסמך edbq נפרד (n=1), והקבוצה מקודדת במזהה המסמך – <g>-<iii>-<NNN>
   (מזהה הקבוצה, מספר הדף, סך הדפים). אין שדה חדש: החוקים מתירים ב-edbq רק by, at, st, n, msg, alb, והמזהה כבר מותר (edbId).
   מזהה בלי מקפים = עבודה של דף אחד, בדיוק כמו קודם. בתחנה (הדפסה ישירה מהמחשב): הפריט שומר g (הקבוצה) ו-gn (סך הדפים) */
const GRX=/^([A-Za-z0-9]{8,24})-(\d{3})-(\d{3})$/,GMAX=100;
const gOf=id=>{const s=String(id||''),m=GRX.exec(s);return m?{g:m[1],i:+m[2],N:+m[3]}:{g:s,i:1,N:1}};
const p3=n=>String(n).padStart(3,'0');
const gIds=(g,N)=>Array.from({length:N},(_,i)=>g+'-'+p3(i+1)+'-'+p3(N));
// סיכום קבוצה. L – הפריטים {st, n, code}; N – סך הדפים; live – עוד שולחים / יש עוד דפים בתור (דף שחסר עדיין לא נחשב "לא הודפס")
// מחזיר {T (סך הדפים), done (הודפסו), bad (נכשלו / בוטלו / לא נשלחו), cx (מתוכם בוטלו), fin (הכול הסתיים), ok (הכול הודפס)}
function gSum(L,N,live){let done=0,bad=0,cx=0,all=0,open=0;
 for(const x of L||[]){const n=Math.max(1,+x.n||1);all+=n;if(x.st==='done')done+=n;else if(x.st==='err'){bad+=n;if(x.code==='canceled'||x.code==='timeout')cx+=n}else if(x.st==='up'&&!live)bad+=n;else open++}
 const T=Math.max(+N||0,all),fin=!open&&!live;if(fin)bad+=T-all;return{T,done,bad,cx,fin,ok:fin&&done===T&&T>0}}
const gTxt=s=>!s.fin?'הודפסו '+s.done+' מתוך '+s.T:s.ok?(s.T===1?'הודפס בהצלחה':'כל '+s.T+' הדפים הודפסו בהצלחה'):!s.done?(s.cx&&s.cx===s.bad?'ההדפסה בוטלה':'ההדפסה נכשלה'):'הודפסו '+s.done+' מתוך '+s.T+' – '+s.bad+' לא הודפסו';
// שם קובץ בתוך טקסט בעברית: בידוד (<bdi>) והסיומת משמאל לימין – "סופגניות 12.pdf" ולא "pdf.12 סופגניות"
const hE=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
//   הסיומת מבודדת יחד עם האותיות הלטיניות / הספרות שצמודות אליה ("12.pdf"); אחרי מילה בעברית – רק הסיומת ("לאורך.png")
const fnH=s=>'<bdi dir="auto">'+String(s==null?'':s).split(/([A-Za-z0-9_.-]*\.[A-Za-z0-9]{1,6})(?=$|[\s)\]–,])/).map((p,i)=>i%2?'<bdi dir="ltr">'+hE(p)+'</bdi>':hE(p)).join('')+'</bdi>';
/* 11.12.2026: "ממתין לאיסוף" – רק הזמנה מהמייל שגיטי יצרה (functions/edb-mail.js: by 'auto', או ההודעה של הדפסה ישירה / אישור הלקוחה במייל).
   הדפסה מהחנות (טלפון / המחשב / "הודפס על ידי הצוות מחלון לטיפול") – כמו היום. את ההודעות האלה כותב השרת; שינוי שם – לשנות גם כאן */
const MAILM=['הלקוחה אישרה במייל','אושר במייל – כתובת שהוקלדה ע"י הצוות','הדפסה ישירה מהמייל (גיטי)'];
const isMail=j=>!!j&&(j.by==='auto'||MAILM.includes(String(j.msg||'')));
const HOLD=3*864e5;
// עבודה 'new' שמותר להדפיס: עד 24 שעות מהשליחה; עבודה שחיכתה לאיסוף – עד 3 ימים מהרגע שנשמרה (holdAt)
const fresh=(j,now)=>+j.holdAt>0?(now||Date.now())-(+j.holdAt)<HOLD:+j.at>(now||Date.now())-864e5;
// ההזמנות שממתינות לאיסוף, מקובצות לפי הפריט במייל (mid; בלי – כל עבודה לבד). L: [{id, holdAt}], M: id → {mid, subj, from}. הישנה ראשונה
function holdG(L,M,now){const G=new Map();
 for(const x of L||[]){if(!(+x.holdAt>0)||(now||Date.now())-(+x.holdAt)>=HOLD)continue;const m=M&&M.get(x.id)||null,k=m&&m.mid?'m:'+m.mid:'j:'+x.id;let g=G.get(k);
  if(!g){g={k,ids:[],at:+x.holdAt,subj:m&&m.subj||'',from:m&&m.from||''};G.set(k,g)}g.ids.push(x.id);g.at=Math.min(g.at,+x.holdAt)}
 return [...G.values()].sort((a,b)=>a.at-b.at)}
const EdbQ={qCmp,qPos,qNum,qNext,qBusy,GMAX,gOf,gIds,gSum,gTxt,fnH,isMail,fresh,holdG,HOLD};root.EdbQ=EdbQ;
if(typeof module!=='undefined'&&module.exports)module.exports=EdbQ;
if(typeof window==='undefined'||typeof ACT==='undefined')return;
const PRNK='lp-edb-prn',DEF={on:false,name:'L130',port:'17891',ln:'CL-E321',dn:''},MAXB=30*1024*1024,DAY=864e5,DOCMAX=30;
// הפורט קבוע (17891): הגדרות האבטחה של האתר (CSP ב-firebase.json) מתירות פנייה רק ל-http://127.0.0.1:17891. פורט אחר דורש גם שינוי שם
const cfg=()=>{try{const o=JSON.parse(localStorage.getItem(PRNK)||'null')||{};return{on:o.on===true,name:String(o.name==null?DEF.name:o.name).slice(0,80),port:DEF.port,ln:String(o.ln==null?DEF.ln:o.ln).trim().slice(0,80),dn:String(o.dn==null?DEF.dn:o.dn).trim().slice(0,80)}}catch(e){return Object.assign({},DEF)}};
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
const HE={'no-printer':'המדפסת לא נמצאה במחשב','bad-request':'בקשה לא תקינה','too-big':'הקובץ גדול מדי','bad-png':'תמונת העמוד פגומה','print-failed':'ההדפסה נכשלה במחשב','same-printer':'המדפסת שנבחרה היא מדפסת הדף האכיל או המדבקות – הדף לא הודפס','origin':'העוזר חסם את הכתובת'};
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
 'paper-out':{t:'חסר נייר במדפסת',d:'יש להכניס דף אכיל למדפסת, ולאחר מכן ללחוץ על הכפתור הכתום שמעל המדפסת. הדף יודפס לבד, אין צורך לעשות שום פעולה נוספת להדפסה.'}, // 11.12.2026: נוסח של בעל העסק, בגופן גדול בתחנה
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
// 15.12.2026: דף רגיל (k 'doc', dk) – הוראות למדפסת הרגילה במקום למדפסת הדף האכיל
const PSD={'paper-out':{t:'חסר נייר במדפסת',d:'יש להכניס נייר A4 רגיל למדפסת. הדפים יודפסו לבד, אין צורך לעשות שום פעולה נוספת.'},
 ink:{t:'נגמר הדיו במדפסת',d:'החליפו דיו / טונר במדפסת – ההדפסה תמשיך אחרי זה.'},
 offline:{t:'המדפסת כבויה או מנותקת',d:'הדליקו את המדפסת ובדקו שהיא מחוברת לרשת (Wi-Fi). ההדפסה תמשיך לבד כשהמדפסת תחזור.'},
 error:{t:'תקלה במדפסת',d:'בדקו את המדפסת (מסך המדפסת / ההודעות במחשב). ההדפסה תמשיך לבד כשהתקלה תתוקן.'}};
const PX=(c,dk)=>dk&&PSD[c]||PS[c];
// ההודעה שנשמרת במסמך העבודה (עד 200 תווים). בתקלה כללית – גם הטקסט המקורי של Windows
const mtxt=(code,raw,dk)=>{const t=(PX(code,dk)||PX('error',dk)).t;return(code==='error'&&raw?t+' (Windows: '+String(raw).replace(/[\u0000-\u001f]/g,' ')+')':t).slice(0,200)};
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
function view(j){const c=String(j.code||''),P=PX(c,j.dk);
 if(j.st==='new'&&j.code==='nopr')return{lv:'warn',t:'ממתין למדפסת',m:j.msg||'המדפסת לא מחוברת כרגע',d:'ההדפסה נשמרה בתור ותצא לבד כשהמדפסת תחזור'}; // 7.12.2026
 if(j.st==='new'&&+j.q>0)return{lv:'run',t:'ממתין בתור (מספר '+(+j.q)+')',m:+j.q===1?'יודפס מיד אחרי ההדפסה הנוכחית':'לפניו עוד '+(+j.q-1)+' הדפסות בתור – יודפס לבד כשיגיע תורו',d:''}; // 28.11: תור
 if(j.st==='err'&&(c==='canceled'||c==='timeout'))return{lv:'bad',t:'ההדפסה בוטלה',m:j.msg&&j.msg!=='ההדפסה בוטלה'?j.msg:'',d:P.d}; // סבב 5: ביטול ידני / אוטומטי – עד "אישור"
 if(j.st==='done')return{lv:'ok',t:'הודפס בהצלחה',m:j.msg&&!/^הודפס/.test(j.msg)?j.msg:'',d:''};
 if(j.st==='err'&&j.dk&&WAITC.includes(c))return{lv:'bad',t:'ההדפסה נכשלה',m:j.msg||'',d:'תקנו את המדפסת ושלחו שוב, או הדפיסו עם "הדפס" הרגיל (חלון ההדפסה של הטלפון).'};
 if(j.st==='err')return{lv:'bad',t:'ההדפסה נכשלה',m:j.msg||'',d:P&&P.d||(j.dk?'אפשר להדפיס גם עם "הדפס" הרגיל (חלון ההדפסה של הטלפון).':'')};
 if(j.st==='taken'&&WAITC.includes(c))return{lv:'warn',t:j.msg||(P||PX('error',j.dk)).t,m:'',d:(P||PX('error',j.dk)).d};
 return{lv:'run',t:ST[j.st]||j.st,m:j.st==='taken'&&c==='spool'?PS.spool.t:'',d:''}}
const LVC={ok:'#2fae5b',run:'var(--acc)',warn:'#e6a21a',bad:'#e0483e'};
// טקסט ההודעה בביטול האוטומטי של העוזר (code 'timeout'): why = התקלה שחיכתה (paper-out…) או 'total' (3 שעות בסך הכול)
const toMsg=why=>why==='total'?'ההדפסה בוטלה – עברו 3 שעות וההדפסה לא הסתיימה':'ההדפסה בוטלה – עברו שעתיים בלי שהמדפסת הדפיסה (סיבה: '+(PS[why]&&WAITC.includes(why)?PS[why]:PS.error).t+')';
// סבב 5: "ביטול הדפסה" – לחיצה ראשונה מבקשת אישור (4 שניות), השנייה מבטלת. re = ציור מחדש של המקום שבו הכפתור מופיע
let ARM={k:'',t:0};
const armed=k=>ARM.k===k&&Date.now()-ARM.t<4000;
const cxBtn=(a,k)=>`<button class="btn r grow" data-a="${a}" data-v="${esc(k)}">${armed(a+'|'+k)?'לחצו שוב לאישור הביטול':'ביטול הדפסה'}</button>`;
function arm(a,k,re){const x=a+'|'+k;if(armed(x)){ARM={k:'',t:0};return true}ARM={k:x,t:Date.now()};re();setTimeout(re,4100);return false}
// 9.12.2026 (הדפסה מקובצת): חלון המצב מציג קבוצה. JB: {g (הקבוצה), name, hint, N (סך הדפים), pg (הדף שעולה עכשיו), err (שגיאה לפני שנוצר מסמך)}
let JB=null;
// SND – קבוצות שעוד נשלחות מהמכשיר הזה; RP – הדפים של כל קבוצה (בזיכרון בלבד, עד "אישור") ל"הדפסה חוזרת"; CXG – קבוצות שבוטלו בזמן השליחה
const SND=new Set(),RP=new Map(),CXG=new Set();
const gk=x=>gOf(x&&x.id).g;
// קבוצות העבודות שלי, החדשה ראשונה: {g, L (הפריטים לפי סדר הדפים), N, t, name, s (gSum)}
function mineG(){const M=new Map();
 for(const x of mine()){const o=gOf(x.id);let G=M.get(o.g);if(!G){G={g:o.g,L:[],N:o.N,t:0,name:''};M.set(o.g,G)}G.L.push(x);G.t=Math.max(G.t,+x.t||0);if(!G.name&&x.name)G.name=x.name}
 const A=[...M.values()];A.forEach(G=>{G.L.sort((a,b)=>gOf(a.id).i-gOf(b.id).i);G.s=gSum(G.L,G.N,SND.has(G.g))});return A.sort((a,b)=>b.t-a.t)}
// תצוגה של קבוצה (גם בתחנה): עבודה של דף אחד – בדיוק כמו קודם (view). כמה דפים – המצב של הדף שבטיפול עכשיו + "הודפסו X מתוך Y"; בסוף – סיכום אחד
// 15.12.2026: קבוצה של דף רגיל (dk) – הכותרת בחלון "הדפסה במדפסת בחנות" במקום "הדפסת דף אכיל"
function gView(G,re){const v=gView0(G,re);return G.L.some(x=>x&&x.dk)?Object.assign({},v,{hd:'הדפסה במדפסת בחנות'}):v}
function gView0(G,re){const s=G.s;if(G.L.length===1&&G.N<=1)return view(G.L[0]);
 if(!s.fin){const r=G.L.find(x=>x.st==='taken')||G.L.find(x=>x.st==='up')||G.L.find(x=>!fin_(x.st))||{st:'up'},v=Object.assign({},view(r));v.m=gTxt(s)+(v.m?' · '+v.m:'');return v}
 return{lv:s.ok?'ok':s.done?'warn':'bad',t:gTxt(s),m:'',d:re?'דף לא יצא טוב? "הדפסה חוזרת" – מסמנים את הדפים ושולחים אותם שוב':''}}
// "אישור" (לכל הקבוצה) ו"הדפסה חוזרת" (כשהדפים עוד בזיכרון; בעבודה של דף אחד – רק כשנכשלה)
const reOk=G=>!!G&&RP.has(G.g)&&(G.s.T>1||!G.s.ok);
const ackB=G=>`<button class="btn grow" data-a="edbAckA" data-v="${esc(G.g)}">אישור</button>`+(reOk(G)?`<button class="btn g" data-a="edbRe" data-v="${esc(G.g)}">הדפסה חוזרת</button>`:'');
const jG=()=>JB?mineG().find(G=>G.g===JB.g)||null:null;
const jHtml=()=>{const J=JB;if(!J)return'';const G=jG(),sending=SND.has(J.g),v=G?gView(G,reOk(G)):{lv:J.err?'bad':'run',t:J.err?'ההדפסה נכשלה':ST.up,m:J.err||'',d:''},F=G?G.s.fin:!sending;
 return `<p style="font-size:1.25rem;font-weight:800;color:${LVC[v.lv]}">${esc(v.t)}</p>${v.m?`<p>${esc(v.m)}</p>`:''}${v.d?`<p class="note" style="font-size:1rem">${esc(v.d)}</p>`:''}${sending&&J.pg?`<p class="note">עמוד ${J.pg} מתוך ${J.N}</p>`:''}${G&&J.hint&&G.L.some(x=>x.st==='new')?`<p class="note">${esc(J.hint)}</p>`:''}
<div class="row" style="gap:8px">${F?(G?ackB(G):`<button class="btn grow" data-a="edbAckA" data-v="${esc(J.g)}">אישור</button>`):cxBtn('edbQx',J.g)+'<button class="btn g grow" data-a="closeDlg">סגירה</button>'}</div>`};
// חלון המצב פתוח? (#edbJs נשאר בתוך החלון גם אחרי שנסגר)
const jsOpen=()=>{const e=document.getElementById('edbJs'),d=e&&e.closest('dialog');return!!e&&(!d||d.open)};
const jShow=()=>{const e=document.getElementById('edbJs');if(e)e.innerHTML=jHtml();bn();return jsOpen()};
// השולח (up/new → err): st, msg. התחנה: גם code ו-ts (החוקים: רק מי שתפס)
async function jSet(id,st,msg,code){const f={st};if(msg)f.msg=String(msg).slice(0,200);if(code){f.code=code;f.ts=Date.now()}return fsx('/edbq/'+id+'?'+mask(Object.keys(f))+'&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fld(f)})})}
const jAck=(id,k)=>fsx('/edbq/'+id+'?'+mask([k])+'&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fld({[k]:true})})});

/* ---------- העבודות ששלחתי (טלפון): רשימה במכשיר עד "אישור", פס בראש האפליקציה כשחלון המצב סגור ---------- */
const mineK=()=>'lp-edb-mine|'+String(SY&&SY.bizId||'')+'|'+String(SY&&SY.uid||'');
const mine=()=>{const L=lsJ(mineK(),[]);return Array.isArray(L)?L.filter(x=>x&&typeof x.id==='string'):[]};
const mineW=L=>lsW(mineK(),L.length?L.slice(-2*GMAX):null); // 9.12.2026: פריט לכל דף (היה: עד 10 עבודות)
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
// extra – HTML (שם קובץ מבודד ב-fnH); tail – שורות נוספות מתחת לכפתורים (קבוצות אחרות שהסתיימו)
// v.big (11.12.2026, חסר נייר בתחנה) – כותרת והוראה בגופן גדול, לקריאה מרחוק (במסך 360px – כ-23 פיקסלים, בלי גלישה)
const boxHtml=(v,extra,btns,tail)=>`<div style="border-inline-start:6px solid ${LVC[v.lv]};padding-inline-start:12px"><div style="font-size:.85rem;opacity:.8">${esc(v.hd||'הדפסת דף אכיל')}${extra?' · '+extra:''}</div><div style="font-size:${v.big?'clamp(24px,7vw,34px)':'1.35rem'};font-weight:800;color:${LVC[v.lv]};margin:2px 0 4px">${esc(v.t)}</div>${v.m?`<div style="font-size:1.05rem">${esc(v.m)}</div>`:''}${v.d?`<div${v.big?' data-big="1"':''} style="${v.big?'font-size:clamp(22px,6.4vw,30px);font-weight:700;line-height:1.4;overflow-wrap:anywhere':'font-size:1.05rem'};margin-top:4px">${esc(v.d)}</div>`:''}<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">${btns}</div>${tail||''}</div>`;
// שורה קצרה לקבוצה אחרת שהסתיימה – עם "אישור" משלה (9.12.2026: קודם הופיע רק "ועוד N", בלי דרך לאשר)
const finLine=(G,v,b)=>`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px;padding-top:8px;border-top:1px solid var(--line,#888)"><span style="flex:1;min-width:0;font-weight:700;color:${LVC[v.lv]}">${G.name||G.nm?fnH(G.name||G.nm)+' · ':G.id===true?'נשלח מטלפון · ':G.id===false?'מהמחשב הזה · ':''}${esc(v.t)}</span>${b}</div>`;
// הפס בטלפון: הקבוצה החדשה ביותר שעוד בהדפסה (אין – החדשה ביותר שהסתיימה), כשחלון המצב שלה לא פתוח
// 7.12.2026: "מזעור" – הפס הופך לכפתור קטן בראש המסך (לחיצה מחזירה).
// 9.12.2026: המזעור נשאר גם כשהדפסה מסתיימת (קודם בוטל מיד כשהייתה עבודה אחרת שהסתיימה); בכפתור הקטן – מונה של מה שמחכה ל"אישור"
let BNMIN=0;
function bn(){if(typeof document==='undefined'||!SY||!SY.uid){box('edbBn','');return}
 const open=jsOpen()&&JB?JB.g:'',A=mineG().filter(G=>G.g!==open);
 if(!A.length){BNMIN=0;box('edbBn','');return}
 const G=A.find(x=>!x.s.fin)||A[0],v=gView(G,reOk(G)),F=A.filter(x=>x!==G&&x.s.fin),more=A.length-1-F.length,na=A.filter(x=>x.s.fin).length;
 if(BNMIN){const pr=!G.s.fin&&G.s.T>1?' <span dir="ltr">'+G.s.done+'/'+G.s.T+'</span>':'';
  box('edbBn',`<button class="btn g" data-a="edbBnMax" aria-label="הצגת מצב ההדפסה${na?' – '+na+' ממתינות לאישור':''}" style="min-height:40px;padding:0 14px;font-weight:700;white-space:nowrap;border-color:${LVC[v.lv]};color:${LVC[v.lv]}">🖨 ${esc(v.t)}${pr}${more>0?' (+'+more+')':''}${na?`<span data-bdg="1" aria-hidden="true" style="display:inline-block;min-width:22px;height:22px;line-height:22px;border-radius:11px;background:var(--acc,#d4a017);color:#000;font-size:.85rem;margin-inline-start:8px;padding:0 6px;text-align:center">${na}</span>`:''}</button>`,'top:calc(env(safe-area-inset-top,0px) + 8px);width:auto;max-width:70vw;padding:3px;border-radius:999px;box-shadow:0 4px 14px #0006;');return}
 box('edbBn',boxHtml(v,G.name?fnH(G.name):'',(G.s.fin?ackB(G):`<button class="btn g grow" data-a="edbJOpen" data-v="${esc(G.g)}">פרטים</button>`+cxBtn('edbQx',G.g))+`<button class="btn g" data-a="edbBnMin" aria-label="מזעור החלון" title="מזעור">מזעור</button>`+(more>0?`<span class="note" style="align-self:center">ועוד ${more}</span>`:''),
  F.slice(0,3).map(x=>finLine(x,gView(x,false),ackB(x))).join('')+(F.length>3?`<div class="note" style="margin-top:6px">ועוד ${F.length-3} ממתינות לאישור</div>`:'')),'top:calc(env(safe-area-inset-top,0px) + 8px);width:min(560px,96vw);')}
ACT.edbBnMin=()=>{BNMIN=1;bn()};ACT.edbBnMax=()=>{BNMIN=0;bn()};
// "אישור" – לכל הקבוצה. דף שנשאר 'up' (השליחה נקטעה) מסומן קודם כנכשל (מותר לשולח), כי ackA מותר רק אחרי done / err
ACT.edbAckA=async el=>{const g=el&&el.dataset.v;if(!g)return;const X=mine().filter(x=>gk(x)===g);mineW(mine().filter(x=>gk(x)!==g));RP.delete(g);
 if(JB&&JB.g===g){JB=null;if(jsOpen())closeDlg()}bn();for(const x of X){try{if(x.st==='up')await jSet(x.id,'err','השליחה נקטעה');await jAck(x.id,'ackA')}catch(e){}}};
ACT.edbJOpen=el=>{const g=el&&el.dataset.v,G=mineG().find(x=>x.g===g);if(!G)return;const dk=G.L.some(x=>x.dk);JB={g,name:G.name||(dk?'מסמך':'דף אכיל'),N:G.N,hint:'',dk};dlg(`<h3>${dk?'שליחה למדפסת בחנות':'שליחה למחשב'} – ${fnH(JB.name)}</h3><div id="edbJs">${jHtml()}</div>`);bn()};
// 9.12.2026: הדפסה חוזרת – מסמנים את הדפים שלא יצאו טוב (מסומנים מראש: נכשלו / לא נשלחו) ושולחים אותם כעבודה חדשה. הקבוצה הקודמת מאושרת
ACT.edbRe=el=>{const g=el&&el.dataset.v,R=RP.get(g),G=mineG().find(x=>x.g===g);if(!R){toast('הדפים כבר לא בזיכרון – פתחו את הקבצים ושלחו שוב');return}
 const N=R.alb?R.n:Array.isArray(R.pages)?R.pages.length:R.pages.n,st=i=>{const x=G&&G.L.find(y=>gOf(y.id).i===i+1);return x?x.st:''};
 if(N===1){reGo(g,[0]);return}
 dlg(`<h3>הדפסה חוזרת</h3><p class="note">סמנו את הדפים שלא יצאו טוב (לפי הסדר שבו יצאו מהמדפסת). דפים שלא הודפסו כבר מסומנים.</p><form data-f="edbRe"><input type="hidden" name="g" value="${esc(g)}"><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:6px;max-height:50vh;overflow:auto">${Array.from({length:N},(_,i)=>{const s=st(i);return `<label style="display:flex;gap:6px;align-items:center;min-height:44px;border:1px solid var(--line);border-radius:10px;padding:0 8px"><input type="checkbox" name="p" value="${i}"${s==='done'?'':' checked'} style="width:22px;height:22px;flex:none"><span>דף ${i+1}${s==='done'?'':` <small style="color:#e0483e">${s==='err'?'נכשל':'לא הודפס'}</small>`}</span></label>`}).join('')}</div><div class="row" style="gap:8px;margin-top:10px"><button class="btn grow" type="submit">שליחה חוזרת של המסומנים</button><button class="btn g" type="button" data-a="closeDlg">ביטול</button></div></form>`)};
if(typeof FRM!=='undefined')FRM.edbRe=f=>{const g=(f.querySelector('[name=g]')||{}).value,P=[...f.querySelectorAll('[name=p]:checked')].map(x=>+x.value);if(!P.length){toast('סמנו לפחות דף אחד');return}closeDlg();reGo(g,P)};
async function reGo(g,P){const R=RP.get(g);if(!R)return;await ACT.edbAckA({dataset:{v:g}});
 try{if(R.alb)await sendAlb(R.alb,R.name,P.length);else{const pg=R.pages;await send({n:P.length,get:i=>Array.isArray(pg)?pg[P[i]]:pg.get(P[i])},R.name,R.o)}}
 catch(e){toast('השליחה נכשלה: '+(e&&e.message||e))}}
// מעקב ברקע אחרי העבודות ששלחתי (כל 3 שניות כשחלון המצב פתוח, אחרת כל 6), עד סיום; עד 3 שעות לעבודה
// 9.12.2026: מכל קבוצה (החדשה ראשונה) – שני הדפים הראשונים שעוד לא הסתיימו (זה שבהדפסה והבא בתור), עד 8 קריאות בסבב
let MT=0;
async function mineTick(){clearTimeout(MT);let wait=6000;
 try{if(!ok()){wait=30000;return}const act=[];
  for(const G of mineG()){let k=0;for(const x of G.L){if(act.length>=8||k>=2)break;if(!fin_(x.st)&&x.st!=='up'&&Date.now()-(x.t||0)<3*3600e3){act.push(x);k++}}}
  if(!act.length){bn();wait=30000;return}if(document.hidden){wait=15000;return}
  for(const x of act){let d=null;try{d=await fsx('/edbq/'+x.id)}catch(e){if(e&&e.code===404){mineW(mine().filter(y=>y.id!==x.id));continue}}
   const j=d&&d.fields?dec(d):null;if(!j)continue;
   if(j.ackA===true){mineW(mine().filter(y=>y.id!==x.id));continue} // אושר כבר במכשיר אחר
   mineUp({id:x.id,st:j.st,code:j.code||'',msg:j.msg||'',at:+j.at||0});if(JB&&JB.g===gk(x))jShow()}
  await mineQ();bn();if(jsOpen())wait=3000}
 catch(e){wait=15000}finally{MT=setTimeout(mineTick,wait)}}
setTimeout(mineTick,5000);
// 28.11.2026: המקום בתור של העבודות שלי שממתינות ('new') – שאילתה אחת על edbq (new / taken). כשלון – בלי מספר (כמו קודם)
async function qList(){const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'edbq'}],where:{fieldFilter:{field:{fieldPath:'st'},op:'IN',value:{arrayValue:{values:[{stringValue:'new'},{stringValue:'taken'}]}}}},limit:50}})});
 const L=(r||[]).filter(x=>x&&x.document).map(x=>dec(x.document));return{wait:L.filter(x=>x.st==='new'),taken:L.filter(x=>x.st==='taken')}}
async function mineQ(){const nw=mine().filter(x=>x.st==='new');if(!nw.length)return;let Q=null;try{Q=await qList()}catch(e){return}
 const busy=qBusy(Q.taken);for(const x of nw){const me=Q.wait.find(y=>y.id===x.id),q=me?qNum(Q.wait,busy,me):0;if((x.q||0)!==q){mineUp({id:x.id,q});if(JB&&JB.g===gk(x))jShow()}}}
// סגירת חלון המצב → הפס מופיע מיד
setTimeout(()=>{const d=document.getElementById('dlg');if(d&&d.addEventListener)d.addEventListener('close',()=>setTimeout(bn,0))},0);
async function stDel(id,n){const t=await tok();for(let i=0;i<n;i++){try{await fetch(STB()+'/'+encodeURIComponent(fp(id,i)),{method:'DELETE',headers:{Authorization:'Firebase '+t}})}catch(e){}}}
const jOpen=(name,s,o)=>{JB=Object.assign({name:String(name||'דף אכיל').slice(0,40),hint:s&&s.hp===false?'עוזר ההדפסה במחשב לא ענה לאחרונה – כדאי לבדוק שהמחשב פועל':''},o);dlg(`<h3>${JB.dk?'שליחה למדפסת בחנות':'שליחה למחשב'} – ${fnH(JB.name)}</h3><div id="edbJs">${jHtml()}</div>`)};
const cxd=id=>{const x=mine().find(y=>y.id===id);return!!(x&&x.code==='canceled')}; // בוטל בטלפון בזמן ההעלאה
const CXM={st:'err',code:'canceled',msg:'ההדפסה בוטלה'};
/* pages: מערך Blob (PNG), או {n, get: async i => Blob} – הדף נוצר רק כשמגיע תורו (לא כל הדפים בזיכרון בבת אחת).
   9.12.2026: כל דף = מסמך edbq נפרד (n=1) בקבוצה אחת (gIds), ונשלח לתור מיד כשהוא עולה – התחנה מתחילה להדפיס בזמן שהבאים עולים.
   מחזיר true כשהכול נשלח, false כשנכשל / בוטל; המצב – בחלון ובפס */
// 15.12.2026: o = {k:'doc'} – דף רגיל (מסמך העבודה עם k 'doc'; עד DOCMAX דפים). בלי o – דף אכיל, בדיוק כמו קודם
async function send(pages,name,o){if(!ok())throw new Error('אין הרשאה');const arr=Array.isArray(pages),n=pages?(arr?pages.length:Math.floor(+pages.n)||0):0,dk=!!(o&&o.k==='doc'),mx=dk?DOCMAX:GMAX;
 if(!n)throw new Error('אין עמודים');if(n>mx)throw new Error('יותר מדי דפים בבת אחת (עד '+mx+')');
 if(arr&&pages.some(b=>!b||b.size>MAXB))throw new Error('תמונת העמוד גדולה מדי');
 const ids=n>1?gIds(rid().slice(0,16),n):[rid()],g=gOf(ids[0]).g,nm=String(name||(dk?'מסמך':'דף אכיל')).slice(0,40),s=await stn();
 SND.add(g);RP.set(g,dk?{pages,name:nm,o:{k:'doc'}}:{pages,name:nm});jOpen(nm,s,dk?{g,N:n,pg:0,dk:true}:{g,N:n,pg:0});let res=true;
 const show=()=>{if(JB&&JB.g===g)jShow();else bn()};
 try{for(let i=0;i<n;i++){if(CXG.has(g)){res=false;break}const id=ids[i];
   try{await fsx('/edbq?documentId='+id,{method:'POST',body:JSON.stringify({fields:fld(Object.assign({by:SY.uid,at:Date.now(),st:'up',n:1},dk?{k:'doc'}:{}))})})}
   catch(e){const m=e.offline?'אין חיבור לאינטרנט':'לא נשמר ('+(e.message||e)+')';if(!i&&JB&&JB.g===g)JB.err=m;else toast('השליחה נעצרה: '+m);res=false;break}
   mineUp(Object.assign({id,n:1,name:nm,st:'up'},dk?{dk:1}:{}));if(JB&&JB.g===g)JB.pg=i+1;show();
   try{const b=await (arr?pages[i]:pages.get(i));if(!b||!b.size)throw new Error('תמונת הדף לא נוצרה');if(b.size>MAXB)throw new Error('תמונת העמוד גדולה מדי');
    const t=await tok();let r;
    try{r=await fetch(STB()+'?uploadType=media&name='+encodeURIComponent(fp(id,0)),{method:'POST',headers:{Authorization:'Firebase '+t,'Content-Type':'image/png'},body:b})}catch(e){throw new Error('אין חיבור לאינטרנט')}
    if(!r.ok)throw new Error(r.status===403?'אין הרשאה להעלות':'ההעלאה נכשלה ('+r.status+')');
    if(CXG.has(g)&&!cxd(id)){try{await jSet(id,'err','ההדפסה בוטלה','canceled')}catch(e){}mineUp(Object.assign({id},CXM));stDel(id,1)} // בוטל בזמן ההעלאה של הדף הזה
    if(cxd(id)){res=false;break}
    await jSet(id,'new');mineUp({id,st:'new'});show()}
   catch(e){if(cxd(id)){res=false;break}const m=e&&e.message||String(e);try{await jSet(id,'err',m)}catch(e2){}stDel(id,1);mineUp({id,st:'err',msg:m});res=false;break}}}
 finally{SND.delete(g);CXG.delete(g);show()}
 clearTimeout(MT);MT=setTimeout(mineTick,3000);return res}
// סבב 5: הדפסה מהאלבום – עבודה עם alb (מזהה הדף באלבום), ישר במצב 'new', בלי העלאה. התחנה מורידה את הדף מהאלבום
// 9.12.2026: cp עותקים – מסמך לכל עותק, באותה קבוצה
async function sendAlb(alb,name,cp){if(!ok())throw new Error('אין הרשאה');if(!/^[A-Za-z0-9_-]{8,40}$/.test(String(alb||'')))throw new Error('דף לא תקין');
 const n=Math.max(1,Math.min(GMAX,Math.floor(+cp)||1)),ids=n>1?gIds(rid().slice(0,16),n):[rid()],g=gOf(ids[0]).g,nm=String(name||'דף אכיל').slice(0,40),s=await stn();
 SND.add(g);RP.set(g,{alb,n,name:nm});jOpen(nm,s,{g,N:n});let res=true;
 try{for(let i=0;i<n;i++){if(CXG.has(g)){res=false;break}
   try{await fsx('/edbq?documentId='+ids[i],{method:'POST',body:JSON.stringify({fields:fld({by:SY.uid,at:Date.now(),st:'new',n:1,alb})})})}
   catch(e){const m=e.offline?'אין חיבור לאינטרנט':'לא נשמר ('+(e.message||e)+')';if(!i&&JB&&JB.g===g)JB.err=m;else toast('השליחה נעצרה: '+m);res=false;break}
   mineUp({id:ids[i],n:1,alb:1,name:nm,st:'new'});if(JB&&JB.g===g)jShow()}}
 finally{SND.delete(g);CXG.delete(g);if(JB&&JB.g===g)jShow();else bn()}
 clearTimeout(MT);MT=setTimeout(mineTick,3000);return res}
// סבב 5: ביטול בידי השולח – בכל מצב שאינו סופי (up / new / taken), אחרי לחיצה שנייה. "ההדפסה בוטלה" נשאר עד "אישור".
//   כשהמחשב כבר מדפיס (taken) – התחנה רואה את הביטול תוך 15 שניות ומוחקת את העבודה מתור ההדפסה של Windows
// 9.12.2026: הביטול – לכל הדפים בקבוצה שעוד לא הסתיימו; דפים שעוד לא עלו לא יישלחו (CXG)
ACT.edbQx=async el=>{const g=el&&el.dataset.v||(JB&&JB.g);if(!g)return;const X=mine().filter(x=>gk(x)===g&&!fin_(x.st));if(!X.length&&!SND.has(g))return;
 if(!arm('edbQx',g,()=>jShow()))return;
 if(SND.has(g))CXG.add(g);let bad=0;
 for(const x of X){const was={st:x.st,code:x.code||'',msg:x.msg||''};mineUp(Object.assign({id:x.id},CXM));jShow();
  try{await jSet(x.id,'err','ההדפסה בוטלה','canceled')}catch(e){if(was.st!=='up'){mineUp(Object.assign({id:x.id},was));bad++;continue}}
  if(!x.alb)stDel(x.id,x.n||1)}
 if(bad){toast('הביטול נכשל – ייתכן שההדפסה כבר הסתיימה. בודק שוב…');clearTimeout(MT);MT=setTimeout(mineTick,500)}jShow()};

/* ---------- התחנה במחשב: לולאה ברקע ---------- */
const W={busy:0,lk:0,hp:null,hb:0,hbOn:null,err:'',pr:'',last:'',t:null,cq:[],cxg:new Set()}; // cq – העבודות מהענן שממתינות ('new'): [{id, at}] (28.11, תור). cxg – קבוצות שבוטלו בתחנה (9.12.2026): דף שלהן שמגיע מהענן נתפס ומסומן 'בוטל' בלי הדפסה
function dot(){let e=document.getElementById('edbStDot');const c=cfg();
 if(!c.on){if(e)e.remove();return}
 if(!e){e=document.createElement('div');e.id='edbStDot';e.setAttribute('aria-hidden','true');
  e.style.cssText='position:fixed;left:4px;bottom:4px;width:10px;height:10px;border-radius:50%;z-index:2147483000;pointer-events:none;opacity:.85;box-shadow:0 0 0 1px #0008';
  const s=document.createElement('style');s.textContent='@media print{#edbStDot{display:none!important}}';e.appendChild(s);document.body.appendChild(e)}
 const col=!ok()?'#888':W.err?'#e0483e':W.busy?'#e6b422':'#2fae5b';e.style.background=col;
 e.title='תחנת דף אכיל: '+(!ok()?'אין הרשאה / לא מחובר':W.err||(W.busy?'מדפיס…':'פעילה'))}
// dk (15.12.2026) – התחנה יודעת להדפיס דפים רגילים (W.dk – נבדק בכל סבב ב-tick)
async function beat(force){const c=cfg();if(!ok())return;const on=c.on,hp=W.hp===true,dk=on&&W.dk===true;
 if(!force&&W.hbOn===on&&W.hbHp===hp&&W.hbDk===dk&&Date.now()-W.hb<10*60000)return;
 try{await fsx('/edbs/main',{method:'PATCH',body:JSON.stringify({fields:fld({by:SY.uid,at:Date.now(),on,pr:(W.pr||c.name||'').slice(0,80),hp,dk})})});W.hb=Date.now();W.hbOn=on;W.hbHp=hp;W.hbDk=dk;SN={t:0,v:null}}catch(e){}}
/* ---------- הודעות בתחנה: חלון בולט מעל כל מסך (גם מסך המדבקות), עד "אישור". נשמר במכשיר – נשאר גם אחרי רענון ----------
   פריט: {k (מפתח), id (מסמך בענן; ריק בהדפסה ישירה מהמחשב), st, code, msg, t, nm}. מוצג הפריט החדש ביותר; בזמן הדפסה רגילה אפשר "הסתרה" */
const OVK='lp-edb-ov',CURK='lp-edb-cur-job';
const ovL=()=>{const L=lsJ(OVK,[]);return Array.isArray(L)?L.filter(x=>x&&x.k):[]};
let OVH='';
function ovUp(o){const L=ovL(),i=L.findIndex(x=>x.k===o.k);if(i<0)L.push(Object.assign({t:Date.now()},o));else L[i]=Object.assign(L[i],o);lsW(OVK,L.slice(-2*GMAX));ov()}
// 28.11: הדפסה ממתינה בתור (הדפסה ישירה מהמחשב הזה) מוצגת רק כשאין הודעה אחרת; אחרת – שורה "ממתינות בתור: N"
const isQ=x=>x.st==='new'&&x.code==='queue';
// 9.12.2026: קבוצה בתחנה – הפריטים עם אותו g (בענן: מזהה הקבוצה מהמסמך; בהדפסה ישירה: g של ההדפסה). live – יש לה עוד דפים בתור / בהדפסה
const jg=J=>({g:J.g||J.k,gn:J.gn||0,n:J.n||1});
const liveS=g=>LQ.some(J=>(J.g||J.k)===g)||W.cq.some(c=>gOf(c.id).g===g)||!!(CURJ&&(CURJ.g||CURJ.k)===g);
function ovG(){const M=new Map();
 for(const x of ovL()){const g=x.g||x.k;let G=M.get(g);if(!G){G={g,L:[],N:0,t:0,nm:'',id:false};M.set(g,G)}G.L.push(x);G.N=Math.max(G.N,+x.gn||0);G.t=Math.max(G.t,+x.t||0);if(!G.nm&&x.nm)G.nm=x.nm;if(x.id)G.id=true}
 const A=[...M.values()];A.forEach(G=>{G.L.sort((a,b)=>gOf(a.k).i-gOf(b.k).i||(+a.t||0)-(+b.t||0));G.q=G.L.every(isQ);G.s=gSum(G.L,G.N,liveS(G.g))});
 return A.sort((a,b)=>(a.q-b.q)||(b.t-a.t))}
// מוצגת הקבוצה החדשה ביותר (הממתינות בתור – בסוף); קבוצות אחרות שהסתיימו – שורה קצרה עם "אישור" לכל אחת
function ov(){const A=ovG(),G=A[0];
 if(!G||!cfg().on){box('edbOv','');return}
 const j=G.L.find(x=>x.st==='taken')||G.L.find(x=>!fin_(x.st))||G.L[G.L.length-1];
 const sig=G.g+'|'+(j.st==='taken'&&!WAITC.includes(j.code)?'run':j.st+':'+j.code)+'|'+(j.q||0);if(OVH===sig&&!G.s.fin&&!WAITC.includes(j.code)){box('edbOv','');return}
 const wq=new Set([...LQ.map(J=>J.g||J.k),...W.cq.map(c=>gOf(c.id).g)]);wq.delete(G.g);
 const nq=wq.size,v=Object.assign({},gView(G,false),{big:j.st==='taken'&&j.code==='paper-out'}),F=A.filter(x=>x!==G&&x.s.fin),more=A.filter(x=>x!==G&&!x.s.fin&&!x.q).length,ack=x=>`<button class="btn grow" data-a="edbAckS" data-v="${esc(x.g)}" style="min-height:52px;font-size:1.15rem">אישור</button>`;
 if(nq>0)v.m=(v.m?v.m+' · ':'')+'ממתינות בתור: '+nq+' הדפסות – יודפסו אחת אחרי השנייה';
 box('edbOv',boxHtml(v,esc(G.id?'נשלח מטלפון':'מהמחשב הזה')+(G.nm?' · '+fnH(G.nm):''),(G.s.fin?ack(G):(WAITC.includes(j.code)?'':`<button class="btn g grow" data-a="edbOvH" data-v="${esc(sig)}">הסתרה</button>`)+cxBtn('edbCxS',G.g))+(more>0?`<span class="note" style="align-self:center">ועוד ${more}</span>`:''),
  F.slice(0,3).map(x=>finLine(x,gView(x,false),ack(x))).join('')+(F.length>3?`<div class="note" style="margin-top:6px">ועוד ${F.length-3} ממתינות לאישור</div>`:'')),'top:12px;width:min(600px,94vw);border:4px solid '+LVC[v.lv]+';')}
ACT.edbAckS=async el=>{const g=el&&el.dataset.v,X=ovL().filter(x=>(x.g||x.k)===g);lsW(OVK,ovL().filter(x=>(x.g||x.k)!==g));ov();for(const j of X)if(j.id){try{await jAck(j.id,'ackS')}catch(e){}}};
ACT.edbOvH=el=>{OVH=el&&el.dataset.v||'';ov()};
// סבב 5: "ביטול הדפסה" בתחנה (אחרי לחיצה שנייה) – העבודה שבמעקב (CURJ), או פריט שנשאר בחלון בלי מעקב
// 9.12.2026: הביטול – לכל הקבוצה: הדפסות ישירות שממתינות יוצאות מהתור, ההדפסה הנוכחית מבוטלת, ודפים מהענן שעוד יגיעו – נתפסים ומסומנים "בוטל" (W.cxg)
ACT.edbCxS=async el=>{const g=el&&el.dataset.v,its=ovL().filter(x=>(x.g||x.k)===g&&!fin_(x.st));if(!its.length&&!liveS(g))return;
 if(!arm('edbCxS',g,()=>{OVH='';ov()}))return;
 W.cxg.add(g);
 for(let i=LQ.length-1;i>=0;i--){const J=LQ[i];if((J.g||J.k)!==g)continue;LQ.splice(i,1);J.pages=null;J.end=1; // 28.11: ממתינה בתור – יוצאת מהתור
  if(J.wait){const w=J.wait;J.wait=null;w.rej(new Error('ההדפסה בוטלה'))}else ovUp(Object.assign({k:J.k,st:'err',code:'canceled',msg:'ההדפסה בוטלה במחשב (לפני שהודפסה)',q:0},jg(J)))}
 qRefresh();
 for(const it of its){if(LQ.some(J=>J.k===it.k)||fin_((ovL().find(x=>x.k===it.k)||{}).st))continue;
  await cxJob(CURJ&&CURJ.k===it.k?CURJ:{k:it.k,id:it.id||'',n:1,hid:''},'ההדפסה בוטלה במחשב',true)}};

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
/* ---------- 11.12.2026: "ממתין לאיסוף" (הזמנות מהמייל של גיטי) ----------
   park (תיקון בודק): קודם מחיקה מתור ההדפסה של Windows (hCancel), ורק אחרי שהעוזר אישר – בענן taken → hold (holdAt; החוקים: רק התחנה שתפסה,
   פעם אחת). לא נמחקה / כבר הודפסה / העוזר לא ענה – לא נשמרת לאיסוף, ממשיכה כמו היום (חלון "חסר נייר"). כך עבודה במצב hold אף פעם לא נמצאת בתור של Windows.
   PKK – "באמצע שמירה לאיסוף" במכשיר {id, hid}: נכתב לפני הביטול, נמחק כשהענן עודכן. אחרי רענון / כיבוי באמצע – resume משלים (parkFix). true – נשמרה לאיסוף */
const HOLDM='ממתין לאיסוף – יודפס כשהלקוחה תגיע',PKK='lp-edb-park';
const jPatch=(id,f)=>fsx('/edbq/'+id+'?'+mask(Object.keys(f))+'&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fld(f)})});
// שגיאה זמנית (אין רשת / שרת) – מנסים שוב; דחייה (הרשאה / המסמך השתנה / לא קיים) – סופית
const tmpErr=e=>!e||e.offline||!e.code||e.code>=500||e.code===429;
// העבודה כבר לא בתור של Windows – שומרים בענן כ-hold, עם ניסיונות חוזרים (עד שעה). false – נדחה סופית (למשל בוטלה בטלפון בינתיים)
async function parkSave(id){for(let a=0;a<720;a++){const now=Date.now();
  try{await jPatch(id,{st:'hold',msg:HOLDM,code:'hold',ts:now,holdAt:now});lsW(PKK,null);HL.L=HL.L.filter(x=>x.id!==id).concat([{id,holdAt:now}]);hv();hPoll(true);return true}
  catch(e){if(!tmpErr(e)){lsW(PKK,null);return false}await sleep(5000)}}
 return false}
const cxOk=r=>r.ok&&r.j.state!=='done'&&!/could not remove/.test(String(r.j.raw||''));
async function park(c,J){J.em=false;lsW(CURK,J); // ניסיון אחד בלבד לכל עבודה
 lsW(PKK,{id:J.id,hid:J.hid});
 const r=await hCancel(c,J.hid);
 if(!cxOk(r)){lsW(PKK,null);return false} // לא נמחקה מתור Windows – ממשיכים לעקוב כרגיל (הדף יודפס כשיוכנס נייר)
 J.end=1;if(CURJ===J)CURJ=null;lsW(CURK,null);W.busy=0;W.err='';lsW(OVK,ovL().filter(x=>x.k!==J.k));ov();dot();
 await parkSave(J.id);return true}
// אחרי רענון / כיבוי בזמן park: מוחקים שוב מתור Windows (אם עדיין שם) ומשלימים את השמירה בענן. הדף כבר הודפס – כרגיל (resume / follow)
async function parkFix(c){const P=lsJ(PKK,null);if(!P||!P.id)return false;
 let d=null;try{d=await fsx('/edbq/'+P.id)}catch(e){if(tmpErr(e))return true} // אין רשת – ננסה בסבב הבא
 const j=d&&d.fields?dec(d):null;if(!j||j.st!=='taken'||j.tk!==SY.uid){lsW(PKK,null);return false}
 const r=P.hid?await hCancel(c,P.hid):{ok:false,st:0};
 if(r.ok&&r.j.state==='done'){lsW(PKK,null);return false} // הודפס לפני הביטול – resume / follow מסיימים כרגיל
 if(!cxOk(r)&&r.st!==404)return true; // העוזר לא אישר – לא שומרים לאיסוף ולא מוחקים את הסימון; ננסה שוב (העבודה נשארת 'taken')
 const J=lsJ(CURK,null);if(J&&J.id===P.id)lsW(CURK,null);lsW(OVK,ovL().filter(x=>x.k!==P.id));W.busy=0;dot();
 await parkSave(P.id);return false}
// הרשימה: שאילתה על edbq (st == 'hold') – כל 30 שניות (force – מיד), והפריט במייל של כל עבודה (edbm, pv.jobs) לשם / לנושא – פעם אחת לעבודה
const HL={L:[],t:0,M:new Map(),mt:new Map(),run:0};
async function hPoll(force){if(!ok()||!cfg().on||HL.run||(!force&&Date.now()-HL.t<30000))return;HL.run=1;HL.t=Date.now();
 try{const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'edbq'}],where:{fieldFilter:{field:{fieldPath:'st'},op:'EQUAL',value:{stringValue:'hold'}}},limit:30}})});
  HL.L=(r||[]).filter(x=>x&&x.document).map(x=>{const j=dec(x.document);return{id:j.id,holdAt:+j.holdAt||0}});
  for(const x of HL.L){if(HL.M.has(x.id)||Date.now()-(HL.mt.get(x.id)||0)<300000)continue;HL.mt.set(x.id,Date.now());
   try{const q=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'edbm'}],where:{fieldFilter:{field:{fieldPath:'pv.jobs'},op:'ARRAY_CONTAINS',value:{stringValue:x.id}}},limit:1}})});
    const d=(q||[]).find(y=>y&&y.document);if(d){const m=dec(d.document);HL.M.set(x.id,{mid:m.id,subj:String(m.subj||'').slice(0,80),from:String(m.from||'').slice(0,80)})}}catch(e){}}}
 catch(e){}finally{HL.run=0}hv()}
function hv(){const G=cfg().on&&ok()?holdG(HL.L,HL.M):[];if(!G.length){box('edbHold','');return}
 const row=g=>`<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line,#888)"><div style="font-size:1.2rem;font-weight:800;overflow-wrap:anywhere">${fnH(g.subj||'הזמנה מהמייל')}${g.ids.length>1?' · '+g.ids.length+' דפים':''}</div>${g.from?`<div class="note" dir="auto" style="overflow-wrap:anywhere">${esc(g.from)}</div>`:''}<div class="note">ממתינה לאיסוף ${ago(g.at)}</div>
<div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap"><button class="btn grow" data-a="edbHgo" data-v="${esc(g.k)}" style="min-height:56px;font-size:1.2rem;font-weight:800">הלקוחה הגיעה – להדפיס</button><button class="btn r" data-a="edbHx" data-v="${esc(g.k)}" style="min-height:56px">${armed('edbHx|'+g.k)?'לחצו שוב לאישור הביטול':'ביטול'}</button></div></div>`;
 box('edbHold',`<div style="border-inline-start:6px solid #e6a21a;padding-inline-start:12px"><div style="font-size:1.35rem;font-weight:800;color:#e6a21a">הזמנות ממתינות לאיסוף (${G.length})</div><div style="font-size:1.05rem">הזמנות מהמייל שלא הודפסו, כדי לשמור על טריות הדף. כשהלקוחה מגיעה – לוחצים על ההזמנה שלה.</div>${G.map(row).join('')}</div>`,
  'top:auto;bottom:calc(env(safe-area-inset-bottom,0px) + 12px);width:min(600px,94vw);max-height:45vh;border:4px solid #e6a21a;')}
const hGrp=k=>holdG(HL.L,HL.M).find(g=>g.k===k)||null;
// "הלקוחה הגיעה – להדפיס": hold → new (בתור – לפי at המקורי, כלומר הבאה בתור). חסר נייר – ההוראה הגדולה (לא נשמרת שוב לאיסוף)
// הודעת שגיאה נכונה (תיקון בודק): אין רשת / אין הרשאה / ההזמנה כבר טופלה במחשב אחר
const hErr=(e,what)=>e&&e.offline?what+' – אין חיבור לאינטרנט. נסו שוב':e&&e.code===403?what+' – אין הרשאה (צריך מנהל או עובד עם הרשאת דף אכיל)':e&&(e.code===400||e.code===404||e.code===409)?'ההזמנה כבר לא ממתינה לאיסוף (אולי טופלה במחשב אחר) – הרשימה מתעדכנת':what+' – נסו שוב';
ACT.edbHgo=async el=>{const g=hGrp(el&&el.dataset.v);if(!g)return;let err=null;
 for(const id of g.ids){try{await jPatch(id,{st:'new',msg:'הלקוחה הגיעה – נשלח להדפסה',code:'pickup',ts:Date.now()});HL.L=HL.L.filter(x=>x.id!==id)}catch(e){err=e}}
 hv();if(err)toast(hErr(err,'לא הצלחתי לשלוח להדפסה'));hPoll(true);kick(0)};
// ביטול הזמנה שממתינה לאיסוף – שתי לחיצות (כמו "ביטול הדפסה")
ACT.edbHx=async el=>{const k=el&&el.dataset.v,g=hGrp(k);if(!g)return;if(!arm('edbHx',k,hv))return;let bad=null;
 for(const id of g.ids){try{await jPatch(id,{st:'err',code:'canceled',msg:'ההזמנה בוטלה במחשב (המתינה לאיסוף)',ts:Date.now()});HL.L=HL.L.filter(x=>x.id!==id)}catch(e){bad=e}}
 hv();if(bad)toast(hErr(bad,'הביטול נכשל'));hPoll(true)};
async function follow(c,J){let last='',fails=0,k=0,lc='';CURJ=J;
 for(;;){await sleep(3000);if(J.end)return;
  if(++k%5===0){if(J.id){let j=null;try{const d=await fsx('/edbq/'+J.id);j=d&&d.fields?dec(d):null}catch(e){}if(J.end)return;
   if(j&&j.st==='err'&&j.code==='canceled')return cxJob(J,'ההדפסה בוטלה בטלפון',false)}
   if(navigator.onLine!==false){await qPoll();hPoll()}if(J.end)return} // 28.11: העבודות שממתינות בתור (לחלון של התחנה)
  const r=await hJob(c,J.hid);if(J.end)return;
  if(!r.ok){if(r.st===404||++fails>=40)return fin(J,'err','lost',PS.lost.t);continue}
  fails=0;const x=r.j,code=PS[x.code]?x.code:'error';if(x.state==='waiting'&&WAITC.includes(code))lc=code;
  if(J.em&&J.id&&x.state==='waiting'&&code==='paper-out'&&await park(c,J))return; // 11.12.2026: הזמנה מהמייל – ממתינה לאיסוף
  if(J.dk&&x.state==='waiting'&&+x.wait>=DKW)return dkStuck(c,J,code); // 15.12.2026: דף רגיל לא חוסם את התור יותר מ-10 דקות
  if(x.state==='done')return fin(J,'done','done','הודפס בהצלחה'+(x.printer?' ב-'+String(x.printer).slice(0,60):''));
  if(x.state==='err')return fin(J,'err',code,code==='timeout'?toMsg(String(x.why||'')||lc):code==='canceled'?'ההדפסה בוטלה':mtxt(code,x.raw,J.dk));
  const msg=x.state==='waiting'?mtxt(code,x.raw,J.dk):(PS[code]||PS.printing).t;
  if(code+'|'+msg!==last){last=code+'|'+msg;ovUp({k:J.k,st:'taken',code,msg});W.err=x.state==='waiting'?msg:'';dot();
   if(J.id){try{await fsx('/edbq/'+J.id+'?'+mask(['msg','code','ts'])+'&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fld({msg,code,ts:Date.now()})})})}catch(e){}}}
  beat()}}
// 15.12.2026: דף רגיל שממתין לתקלה במדפסת (חסר נייר, מנותקת…) יותר מ-10 דקות – מבוטל אצל העוזר (נמחק מתור Windows) ומסומן err עם קוד התקלה
const DKW=600;
async function dkStuck(c,J,code){const r=J.hid?await hCancel(c,J.hid):{ok:false,j:{}};if(J.end)return;
 if(r.ok&&r.j.state==='done')return fin(J,'done','done','הודפס בהצלחה');
 let m='המדפסת בחנות לא הדפיסה – '+PX(code,true).t;if(!cxOk(r))m+=' (לא אושר שהעבודה נמחקה מתור ההדפסה של Windows – בדקו שם)';
 return fin(J,'err',code,m.slice(0,200))}
async function fin(J,st,code,msg){if(J.end)return;J.end=1;if(CURJ===J)CURJ=null;if(J.id){try{await jSet(J.id,st,msg,code)}catch(e){}if(!J.alb)stDel(J.id,J.n)}
 ovUp({k:J.k,st,code,msg});lsW(CURK,null);W.busy=0;W.err='';
 if(st==='done')W.last='הודפס '+new Date().toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'});dot()}
async function one(c,d){const j=dec(d.document),id=j.id,alb=typeof j.alb==='string'&&/^[A-Za-z0-9_-]{8,40}$/.test(j.alb)?j.alb:'',n=alb?1:Math.max(1,Math.min(10,+j.n||1));
 // עבודה שחיכתה לאיסוף ופג תוקפה – code 'expired' (תיקון בודק: בלי code השרת שולח ללקוחה "יש עיכוב"; עם expired – "לטיפול" בלי מייל)
 if(!fresh(j,Date.now())){try{if(+j.holdAt>0)await jSet(id,'err','פג תוקף – ההזמנה לא נאספה תוך 3 ימים','expired');else await jSet(id,'err','פג תוקף – לא הודפס תוך 24 שעות')}catch(e){}return}
 // תפיסה אטומית: רק אם המסמך לא השתנה מאז הקריאה (ובחוקים: רק מ-'new')
 try{await fsx('/edbq/'+id+'?'+mask(['st','tk','msg'])+'&currentDocument.updateTime='+encodeURIComponent(d.document.updateTime),{method:'PATCH',body:JSON.stringify({fields:fld({st:'taken',tk:SY.uid,msg:'המחשב מדפיס'})})})}catch(e){return}
 // em (11.12.2026) – הזמנה מהמייל: אם יחסר נייר – ממתינה לאיסוף (פעם אחת בלבד; עבודה שכבר חיכתה – לא)
 // dk (15.12.2026) – דף רגיל (k 'doc'): במדפסת הרגילה, במצב plain של העוזר; לא מהאלבום
 const dk=j.k==='doc'&&!alb;
 const G=gOf(id),J={k:id,id,n,hid:'',nm:'',alb:!!alb,g:G.g,gn:G.N>1?G.N:0,em:isMail(j)&&!(+j.holdAt>0),dk};CURJ=J;W.busy=1;dot();lsW(CURK,J);ovUp(Object.assign({k:id,id,st:'taken',code:'spool',msg:PS.spool.t},jg(J),dk?{dk:1}:{}));let res;
 if(W.cxg.has(J.g))return fin(J,'err','canceled','ההדפסה בוטלה במחשב'); // 9.12.2026: הקבוצה בוטלה בתחנה – הדף לא מודפס
 let dp=null;if(dk){dp=await docPr(c);if(J.end)return;if(!dp.ok)return fin(J,'err','print-failed',dp.msg)} // כלל הבטיחות – לפני ההורדה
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
  res=dk?await hPrint(dp.p,pages,'doc-'+id.slice(0,6),dp.x):await hPrint(c,pages,'edible-'+id.slice(0,6))}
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
// 9.12.2026: o = {g (קבוצה), gn (סך הדפים בקבוצה)} – עותקים / כמה קבצים = הדפסה אחת בחלון. יותר מ-10 דפים (המגבלה של עוזר ההדפסה לבקשה) – כמה עבודות באותה קבוצה
async function local(pages,name,o){if(!pages||!pages.length)throw new Error('אין עמודים');
 if(pages.length>10){const g=o&&o.g||'L'+rid().slice(0,12),gn=o&&+o.gn||pages.length;let r0=null;for(let i=0;i<pages.length;i+=10){const r=await local(pages.slice(i,i+10),name,{g,gn});if(!i)r0=r}return r0}
 const J={k:'L'+rid().slice(0,12),id:'',n:pages.length,hid:'',nm:String(name||'edible').slice(0,40),pages,at:Date.now(),seq:++LSEQ,g:o&&o.g||'',gn:o&&+o.gn||0};
 const q=qNum([...LQ,...W.cq,J],!!W.busy,J);LQ.push(J);
 if(!q){const p=new Promise((res,rej)=>{J.wait={res,rej}});kick(0);return p}
 J.q=q;ovUp(Object.assign({k:J.k,st:'new',code:'queue',msg:'',nm:J.nm==='edible'?'':J.nm,q},jg(J)));dot();kick(0);return{ok:true,queued:q}}
// המקומות בתור של ההדפסות הישירות (אחרי כל שינוי בתור)
function qRefresh(){const all=[...LQ,...W.cq];for(const J of LQ){if(J.wait)continue;const q=qPos(all,J);if(J.q!==q){J.q=q;ovUp({k:J.k,st:'new',code:'queue',q})}}ov()}
// כישלון של הדפסה ישירה לפני שנמסרה לעוזר: מי שמחכה (wait) – שגיאה למסך ששלח; אחרת – הודעה בחלון עד "אישור"
function lFail(J,msg){J.pages=null;if(CURJ===J)CURJ=null;W.busy=0;dot();if(J.wait){const w=J.wait;J.wait=null;lsW(OVK,ovL().filter(x=>x.k!==J.k));ov();w.rej(new Error(msg));return}
 ovUp(Object.assign({k:J.k,st:'err',code:'print-failed',msg:String(msg).slice(0,200),q:0},jg(J)))}
async function runLocal(c,J){try{return await runLocal0(c,J)}catch(e){if(!J.hid)return lFail(J,e&&e.message||String(e));W.busy=0;CURJ=null;dot()}}
async function runLocal0(c,J){CURJ=J;W.busy=1;dot();ovUp(Object.assign({k:J.k,st:'taken',code:'spool',msg:PS.spool.t,nm:J.nm==='edible'?'':J.nm,q:0,t:Date.now()},jg(J)));let r; // t – עכשיו: ההודעה שלה היא החדשה ביותר
 try{r=await hPrint(c,J.pages,J.nm)}catch(e){r={ok:false,msg:e&&e.message||String(e)}}
 J.pages=null;
 if(J.end){if(r.ok)hCancel(c,r.job);if(J.wait){const w=J.wait;J.wait=null;w.rej(new Error('ההדפסה בוטלה'))}return} // בוטל בזמן השליחה לעוזר
 if(!r.ok)return lFail(J,r.msg);
 J.hid=r.job;lsW(CURK,{k:J.k,id:'',n:J.n,hid:J.hid,nm:''});ovUp({k:J.k,code:'printing',msg:PS.printing.t});
 if(J.wait){const w=J.wait;J.wait=null;w.res({ok:true,job:r.job,pr:r.pr})}
 return follow(c,J)}
// העבודות מהענן שממתינות – לשורה "ממתינות בתור" ולמספרים בתור (גם בזמן הדפסה, כל 15 שניות)
async function qPoll(){try{const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'edbq'}],where:{fieldFilter:{field:{fieldPath:'st'},op:'EQUAL',value:{stringValue:'new'}}},limit:10}})});
 const L=(r||[]).filter(x=>x&&x.document);W.cq=L.map(x=>{const f=x.document.fields||{};return{id:idOf(x.document),at:+fvj(f.at)||0,dk:!!f.k&&fvj(f.k)==='doc'&&!f.alb}});qRefresh();return L}catch(e){return null}}
const kick=ms=>{clearTimeout(W.t);W.t=setTimeout(tick,ms||0)};
// אחרי רענון / כיבוי באמצע הדפסה: ממשיכים לעקוב (או מסמנים כישלון אם העמודים עוד לא נשלחו לעוזר)
let RES=0;
async function resume(c){if(RES)return;if(await parkFix(c))return;RES=1;const J=lsJ(CURK,null);if(!J||!J.k)return;
 if(J.id){let d=null;try{d=await fsx('/edbq/'+J.id)}catch(e){}const j=d&&d.fields?dec(d):null;if(!j||j.st!=='taken'||j.tk!==SY.uid){lsW(CURK,null);return}}
 W.busy=1;dot();if(!J.hid)return fin(J,'err','print-failed','ההדפסה נקטעה במחשב (רענון או כיבוי) לפני שנשלחה למדפסת – שלחו שוב');
 return follow(c,J)}
// 28.11: הדפסות ישירות שחיכו בתור לפני רענון / כיבוי – העמודים היו רק בזיכרון. הודעה עד "אישור"
try{const L=ovL();if(L.some(isQ)){lsW(OVK,L.map(x=>isQ(x)?Object.assign({},x,{st:'err',code:'print-failed',msg:'ההדפסה לא נשלחה – המחשב רוענן לפני שהגיע תורה. שלחו שוב.',q:0}):x))}}catch(e){}
// הלולאה: עבודה אחת בכל פעם (W.lk – רק לולאה אחת פעילה), לפי הסדר – הדפסה ישירה או עבודה מהענן, המוקדמת ביותר
async function tick(){let wait=15000,lk=0;
 try{const c=cfg();dot();ov();hv();if(c.on&&ok()&&navigator.onLine!==false)hPoll();if(!c.on||!ok()){W.err='';while(LQ.length)lFail(LQ.shift(),'תחנת ההדפסה כבויה במחשב הזה');return}
  if(W.busy||W.lk){wait=5000;return}
  W.lk=lk=1;
  if(navigator.onLine===false&&!LQ.length){W.err='אין חיבור לאינטרנט';wait=30000;return}
  const h=await hStatus(c);W.hp=h.ok;W.pr=h.ok?String(h.j.chosen||''):W.pr;W.err=h.ok?(h.j.chosen?'':'מדפסת "'+c.name+'" לא נמצאה במחשב'):'עוזר ההדפסה לא עונה';
  W.dk=h.ok&&!!c.dn&&(await docPr(c)).ok;dot();beat(); // 15.12.2026: יכולת להדפיס דפים רגילים – לדופק (dk)
  const eOk=h.ok&&!!h.j.chosen; // מדפסת הדף האכיל נמצאה
  if(!eOk){const m=h.ok?'המדפסת "'+c.name+'" לא נמצאה במחשב':'עוזר ההדפסה במחשב לא עונה (בדקו שהחלון של edb-helper פתוח)';for(const J of LQ){const w=J.wait;J.wait=null;J.q=qPos([...LQ,...W.cq],J);ovUp(Object.assign({k:J.k,st:'new',code:'nopr',msg:m,nm:J.nm==='edible'?'':J.nm,q:J.q},jg(J)));if(w)w.res({ok:true,queued:J.q})}wait=30000;if(!W.dk)return} // 7.12.2026: ממתינה למדפסת (לא נכשלת). 15.12.2026: דפים רגילים ממשיכים

  if(!RES){await resume(c);wait=1000;return}
  const L=navigator.onLine===false?null:await qPoll();if(!L)W.cq=[];
  // בלי מדפסת דף אכיל – רק דפים רגילים מהענן (דף אכיל לא נתפס; התפיסה עצמה – אטומית ב-one, כמו קודם)
  const nx=eOk?qNext(LQ,W.cq):qNext([],W.cq.filter(x=>x.dk));if(!nx)return;
  // הדפסה ישירה שחיכתה למסירה לעוזר, אבל התברר שיש לפניה עבודה מהענן – עוברת להמתנה בתור (המסך ששלח משתחרר)
  for(const J of LQ)if(J.wait&&J!==nx.x){const w=J.wait;J.wait=null;J.q=qPos([...LQ,...W.cq],J);ovUp(Object.assign({k:J.k,st:'new',code:'queue',msg:'',nm:J.nm==='edible'?'':J.nm,q:J.q},jg(J)));w.res({ok:true,queued:J.q})}
  wait=1000; // יש עבודה – הבאה בתור מיד אחריה
  if(nx.src==='L'){LQ.splice(LQ.indexOf(nx.x),1);qRefresh();await runLocal(c,nx.x)}
  else{const d=L.find(x=>idOf(x.document)===nx.x.id);W.cq=W.cq.filter(x=>x.id!==nx.x.id);qRefresh();await one(c,d)}}
 catch(e){W.busy=0;wait=60000}
 finally{if(lk)W.lk=0;dot();clearTimeout(W.t);W.t=setTimeout(tick,wait)}}
setTimeout(tick,8000);
/* ---------- 15.12.2026: "המדפסת הרגילה" בתחנה (דפים רגילים, k 'doc') ----------
  בודק בעוזר (/status?m=plain) לאיזו מדפסת הדף ילך, לפני כל הדפסה. {ok, p (לכתובת hPrint), x (תוספת לכתובת)} או {ok:false, msg} */
const lcs=s=>String(s||'').trim().toLowerCase();
// כלל בטיחות: המדפסת שנבחרה היא מדפסת הדף האכיל או המדבקות (לפי השם או חלק ממנו, ולפי המדפסת שהעוזר מצא לדף האכיל)
const sameP=(pr,c)=>{const a=lcs(pr);if(!a)return false;return[c.name,c.ln,DEF.name,DEF.ln].some(e=>lcs(e)&&a.includes(lcs(e)))||(!!W.pr&&a===lcs(W.pr))};
async function docPr(c){c=c||cfg();const x='&m=plain&x='+encodeURIComponent(c.name||'')+'&y='+encodeURIComponent(c.ln||DEF.ln),pn=c.dn;
 if(!pn)return{ok:false,msg:'לא הוגדרה "מדפסת רגילה" בהגדרות התחנה – דפים רגילים לא מודפסים (אין שימוש במדפסת ברירת המחדל של Windows)'};
 const h=await hFetch(hUrl(c,'/status?p='+encodeURIComponent(pn)+x),{method:'GET'},5000);
 if(!h.ok)return{ok:false,msg:'עוזר ההדפסה במחשב לא עונה (בדקו שהחלון של edb-helper פתוח)'};
 if(h.j.plain!==true)return{ok:false,msg:'עוזר ההדפסה במחשב ישן ולא יודע להדפיס דפים רגילים – מעתיקים את הגרסה החדשה של edb-helper.ps1 (הוראות ההתקנה). הדף לא הודפס.'};
 const pr=String(h.j.chosen||'');
 if(!pr)return{ok:false,msg:'המדפסת הרגילה "'+pn+'" לא נמצאה במחשב התחנה (מדפסת Wi-Fi צריכה להיות מותקנת ב-Windows)'};
 if(h.j.same===true||sameP(pr,c))return{ok:false,msg:('המדפסת הרגילה שנבחרה ("'+pr+'") היא מדפסת הדף האכיל או המדבקות – הדף לא הודפס. בהגדרות התחנה בוחרים מדפסת אחרת.').slice(0,200)};
 return{ok:true,pr,p:Object.assign({},c,{name:pn}),x}}
/* window.StorePrint – "הדפס במדפסת בחנות" מכל מסך (דף רגיל, PDF). המסך מוסיף כפתור עם data-sp ו-hidden, וקורא ל-StorePrint.sync() */
// רק כשהתחנה פרסמה dk:true (תחנה חדשה, עוזר עם plain, מדפסת רגילה מוגדרת ונמצאה)
const stnDk=v=>stnOn(v)&&v.dk===true;
async function spOk(){if(!ok())return false;try{return stnDk(await stn())}catch(e){return false}}
let SPP=null; // כמה כפתורים באותו מסך – בדיקה אחת
async function spSync(){const on=await(SPP||(SPP=spOk().finally(()=>{SPP=null})));if(typeof document==='undefined')return on;document.querySelectorAll('[data-sp]').forEach(b=>{b.hidden=!on});return on}
// pdf: Uint8Array / ArrayBuffer. העמודים נוצרים רק כשמגיע תורם (לא כל הדפים בזיכרון). מחזיר true כשהכול נשלח (המצב – בחלון ובפס)
async function sendPdf(pdf,name){if(!ok())throw new Error('אין הרשאה להדפסה במדפסת בחנות');if(!stnDk(await stn(true)))throw new Error('אין תחנת הדפסה פעילה בחנות שמוגדרת להדפסת דפים רגילים');
 const P=root.LP_PDF;if(!P||!P.load)throw new Error('רכיב ה-PDF לא נטען');const L=await P.load(),bytes=pdf instanceof ArrayBuffer?new Uint8Array(pdf):new Uint8Array(pdf);
 let D=null;const open=async()=>D||(D=await L.getDocument({data:bytes.slice()}).promise),close=()=>{const d=D;D=null;try{d&&d.destroy()}catch(e){}};
 let n=0;try{n=(await open()).numPages}catch(e){close();throw new Error('קובץ ה-PDF לא נפתח')}
 if(!n){close();throw new Error('אין עמודים')}if(n>DOCMAX){close();throw new Error('בקובץ '+n+' דפים – אפשר לשלוח עד '+DOCMAX+' דפים בבת אחת למדפסת בחנות')}
 // 300 DPI; עמוד לרוחב מסובב לאורך (הנייר A4 לאורך)
 const get=async i=>{const d=await open(),pg=await d.getPage(i+1),v0=pg.getViewport({scale:1}),v=pg.getViewport({scale:300/72,rotation:((pg.rotate||0)+(v0.width>v0.height?90:0))%360}),cv=document.createElement('canvas');
  cv.width=Math.round(v.width);cv.height=Math.round(v.height);const x=cv.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,cv.width,cv.height);
  try{await pg.render({canvasContext:x,viewport:v}).promise;return await new Promise(r=>cv.toBlob(r,'image/png'))}finally{cv.width=cv.height=0;try{pg.cleanup()}catch(e){}}};
 try{return await send({n,get},name,{k:'doc'})}finally{close()}}
root.StorePrint={ok:spOk,sync:spSync,sendPdf,MAX:DOCMAX};

function setCfg(o){const was=cfg().on;cfgSet(Object.assign({},o,{port:DEF.port}));dot();ov();hv();if(o.on!==was||o.on){W.hbOn=null;beat(true)}clearTimeout(W.t);W.t=setTimeout(tick,1000)}

root.EdbSt={HL,hPoll,box,cfg,setCfg,ok,stn,stnOn,stnTxt,send,sendAlb,local,LQ,EdbQ,GMAX,mineG,ovG,gView,RP,hStatus,hPrint,hJob,hCancel,HE,PS,view,mtxt,toMsg,W,DEF,docPr,sameP,DOCMAX,stnDk};
})(typeof window!=='undefined'?window:globalThis);
