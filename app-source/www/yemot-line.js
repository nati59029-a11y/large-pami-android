/* משבצת "שלוחות הקו": שליחת תוכן לשלוחות של הקו הטלפוני (ימות), דרך פונקציות השרת.
   קובץ עצמאי. מחבר את עצמו ל-V.yl ול-window.ylTile, ולא משנה מסכים קיימים (חוץ מהוספת המשבצת עצמה).
   עובד (רק עם המתג yl שמנהל העסק מדליק): שלוחות 1 (מתכונים), 2 (מבצעים), 3 (עדכונים). מנהל: גם 4 (שעות וכתובת), הודעת פתיחה, "הגדרות הקו" (מילון הגייה, לקוחות משוב, שלוחה אחת) ו"שליחת צינתוקים".
   ההרשאות נאכפות בשרת ובכללי המסד. כאן רק נוחות: מה מוצג למי.
   בכל מקום שנשלח טקסט: חלון אישור עם "שמע קודם" (yemot-preview.js). מנעול ריצה: לחיצה כפולה = בקשה אחת.
   טיוטות הטקסט נשמרות בזיכרון ובמכשיר עד שליחה מוצלחת, ורענון אוטומטי לא בונה מחדש מסך שיש בו טקסט.
   משתמש רק ב: V, ACT, INP, CHG, go, cur, render, ask, dlg, closeDlg, toast, esc, ico, isA, tok, fsx, FNB, SY, SH, shTouch, shN, shImg, shAIcall, ypButton, ypLexicon, ymText (מ-yemot-promo.js). */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined')return;
const DK=(typeof LK==='function'?LK:(k=>k))('lp-yl-draft'),ID=/^[A-Za-z0-9_-]{8,64}$/,MG=['4','open','lex','cfg','w'];
const DEF={recipes:2500,updates:800,hours:600,winners:600,opening:600,promo:400,lex:8000,recordSec:120,tempMaxDays:60,promoMaxDays:60}; // ברירות מחדל לפי החוזה; השרת מחזיר את הערכים האמיתיים ב-getLineState
const LEX_DENY='רק מנהל יכול לשנות את מילון ההגייה.';
const MSG={ // הודעות לפי reason מהשרת (גיבוי, אם ההודעה מהשרת לא בעברית)
 'tzintuk-manager-only':'רק מנהל יכול לשלוח צינתוק. אפשר לשלוח לקו בלי צינתוק.','manual-manager-only':'רק מנהל יכול להוסיף מבצע ידני.',
 'slot-manager-only':'רק מנהל יכול לשנות את השלוחה הזו.','manager-only':'הפעולה הזו מותרת למנהל בלבד.','no-line-perm':'אין לך הרשאה לשלוחות הקו. פנו למנהל.','bad-slot':'השלוחה לא מוכרת.',
 'empty-text':'הנוסח ריק. כתבו מה יוקרא בקו.','text-too-long':'הנוסח ארוך מדי.','bad-audio':'ההקלטה לא בפורמט הנכון. הקליטו שוב.','audio-too-long':'ההקלטה ארוכה מדי.',
 'audio-not-allowed':'אי אפשר לשלוח הקלטה לשלוחה הזו.','date-required':'חובה לבחור תאריך הורדה.','tzintuk-not-with-recording':'אי אפשר לשלוח צינתוק עם הקלטה.','item-not-found':'הפריט לא נמצא (ייתכן שכבר הוסר).','busy':'פעולה אחרת על הקו בטיפול. נסו שוב בעוד רגע.',
 'line-full':'אין מקום לעוד קבצים בשלוחה. פנו למנהל.','yemot-upload-failed':'ההעלאה לקו נכשלה. נסו שוב מאוחר יותר.',
 'yemot-uncertain':'לא בטוח שההעלאה הצליחה. בדקו ברשימה בעוד דקה לפני שליחה חוזרת.','yemot-remove-failed':'ההסרה מהקו נכשלה. נסו שוב.',
 'yemot-list-failed':'לא הצלחנו לקרוא את השלוחה מהקו. נסו שוב.','bad-file':'אפשר למחוק מהאפליקציה רק קובצי תוכן בשלוחה 4.',
 'no-key':'הקו הטלפוני עוד לא מחובר בשרת. פנו למנהל.','bad-request-id':'הבקשה לא תקינה. נסו שוב.','bad-promo-key':'הבקשה לא תקינה. נסו שוב.','bad-input':'הקלט לא תקין.',
 'bad-date':'תאריך ההורדה לא תקין.','date-past':'תאריך ההורדה כבר עבר.','date-too-far':'תאריך ההורדה רחוק מדי.','daily-limit':'כבר שלחת היום צינתוק לנרשמים.',
 'not-signed-in':'צריך להתחבר לאפליקציה.','not-staff':'אין לך הרשאה לשלוח לקו.','staff-disabled':'המשתמש שלך מושבת. פנו למנהל.',
 'opening-verify-failed':'הפתיחה לא עודכנה כמו שצריך ושוחזרה. נסו שוב.','opening-unexpected':'הגדרת הפתיחה בקו לא במבנה הצפוי, ולכן לא שונתה. פנו לתמיכה.','backup-failed':'לא הצלחנו לגבות את מבנה הקו, ולכן לא שינינו כלום. נסו שוב.','internal':'שגיאה בפעולה מול הקו.',
 'voice-unavailable':'הקול האנושי לא זמין כרגע. אפשר לשלוח בקול הממוחשב, או לנסות שוב מאוחר יותר.','voice-quota':'הגענו לתקרת הקול האנושי לחודש הזה.','opening-legacy-file':'בקו יש הקלטת פתיחה ישנה שלא הועלתה מהאפליקציה, ולכן הפתיחה לא הוחלפה. פנו לתמיכה.'};
const STATUS={UNAUTHENTICATED:'צריך להתחבר לאפליקציה מחדש.',PERMISSION_DENIED:'אין לך הרשאה לפעולה הזו.',UNAVAILABLE:'השרת לא זמין כרגע. נסו שוב מאוחר יותר.',DEADLINE_EXCEEDED:'השרת לא הגיב בזמן. נסו שוב.'};
const he=s=>typeof s==='string'&&/[֐-׿]/.test(s);
const rand=()=>(crypto.randomUUID?crypto.randomUUID().replace(/-/g,''):Date.now().toString(36)+Math.random().toString(36).slice(2,12)+Math.random().toString(36).slice(2,12)).slice(0,24);
const isoDay=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(d);
const addDays=(iso,n)=>{const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const heDate=iso=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(iso||'');return m?`${+m[3]}.${+m[2]}`:''};
const fdt=iso=>{const d=new Date(iso);return isNaN(d)?'':d.toLocaleString('he-IL',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})};
const fsec=s=>{s=Math.max(0,Math.round(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
const Y={d:{},uid:null,st:null,files:null,modes:{},rec:null,recBusy:false,c:null,sending:false,force:false,scanning:false};
function getD(){const u=(SY&&SY.uid)||'';if(Y.uid===u)return Y.d;Y.uid=u;try{const o=JSON.parse(localStorage.getItem(DK)||'null');Y.d=o&&o.uid===u&&o.d&&typeof o.d==='object'?o.d:{}}catch(e){Y.d={}}return Y.d}
function save(){try{localStorage.setItem(DK,JSON.stringify({uid:Y.uid,d:Y.d}))}catch(e){}}
const lim=()=>Object.assign({},DEF,(Y.st&&Y.st.r&&Y.st.r.limits)||{});
const SLACT={recipes:'1',promos:'2',updates:'3',hours:'4',winners:'w',opening:'open'}; // שלוחה (שם בשרת) ← מסך באפליקציה
// מבנה השלוחות (משימה 2026-11-17): מ-getLineState (layout). עד שנטען – המבנה הרגיל. single = כל התוכן בשלוחה אחת.
const DEXT={recipes:'1',promos:'2',updates:'3',hours:'4',winners:'5'}; // winners: 3 ב"שלוחה אחת", 5 במבנה הרגיל (מהשרת)
const LY=()=>{const l=Y.st&&Y.st.r&&Y.st.r.layout;return l&&l.exts?l:{single:false,ext:'1',exts:DEXT}};
const xn=slot=>String(LY().exts[slot]||DEXT[slot]); // מספר השלוחה שאליה עולה סוג התוכן עכשיו
const lySig=()=>JSON.stringify(LY().exts)+(['','cfg'].includes(cur().a||'')?(Y.st?'1':'0'):''); // במסך הראשי ובהגדרות הקו: גם "נטען" (כרטיס ההגדרה מוצג רק אחרי טעינה)
const recMax=slot=>{const m=lim().recordSecBySlot;return(m&&+m[slot])||(slot==='opening'?60:lim().recordSec)};
const canRec=slot=>{const c=lim().canRecord;if(c&&c[slot]===false)return false;return isA()||['recipes','promos','updates'].includes(slot)}; // נוחות בלבד: ההרשאה נאכפת בשרת
const modeOf=slot=>Y.modes[slot]||'type';
const modeChips=slot=>canRec(slot)?`<div class="chips" role="radiogroup">${[['type','הקלדה'],['rec','הקלטה']].map(([v,t])=>`<button type="button" class="chip ${modeOf(slot)===v?'on':''}" role="radio" aria-checked="${modeOf(slot)===v}" data-a="ylMode" data-s="${slot}" data-v="${v}">${t}</button>`).join('')}</div>`:'';
// ---------- שרת ----------
async function call(name,data,ms){
 const t=await tok(),ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),ms||75000);let r,j=null;
 try{r=await fetch(FNB()+'/'+name,{method:'POST',headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},body:JSON.stringify({data}),signal:ctl.signal})}
 catch(e){const x=new Error(e&&e.name==='AbortError'?'timeout':'offline');x.offline=true;x.timeout=e&&e.name==='AbortError';throw x}finally{clearTimeout(tm)}
 try{j=await r.json()}catch(e){}
 if(!r.ok||!j||j.error){const er=(j&&j.error)||{};const x=new Error('call');x.reason=er.details&&er.details.reason;x.status=er.status;x.msg=er.message;throw x}
 return j.result}
function errMsg(e){ // כל שגיאה מוצגת בעברית, עם הסיבה האמיתית מהשרת
 if(e&&e.timeout)return'השרת לא הגיב בזמן. אפשר לנסות שוב: אם הפעולה כבר הצליחה, הבקשה לא תישלח פעמיים.';
 if(e&&e.offline)return'אין חיבור לאינטרנט. בדקו ונסו שוב.';
 if(e&&e.msg&&he(e.msg))return e.msg;
 const r=e&&e.reason;if(r&&MSG[r])return MSG[r];
 if(e&&e.status&&STATUS[e.status])return STATUS[e.status];
 if(e&&e.message&&he(e.message))return e.message;
 return'הפעולה נכשלה. נסו שוב מאוחר יותר.'}
async function state(force){
 if(!force&&Y.st&&Date.now()-Y.st.at<30000)return Y.st;
 const r=await call('getLineState',{});Y.st={at:Date.now(),r};
 if(r&&typeof r.lexicon==='string'&&window.ypLexicon)window.ypLexicon(r.lexicon); // מילון שמור = מה ש"שמע קודם" מחיל
 if(cur().v==='yl'&&Y.ly!==lySig()&&!typing())setTimeout(()=>{if(cur().v==='yl'&&Y.ly!==lySig()&&!typing())redraw()},0); // מבנה השלוחות השתנה ← תוויות מעודכנות
 return Y.st}
// ---------- עזרים לתצוגה ----------
const box=f=>document.querySelector(`[data-f="${f}"]`);
const here=a=>cur().v==='yl'&&(cur().a||'')===a;
const typing=()=>{const m=document.getElementById('main');if(!m)return false;const ae=document.activeElement;
 return[...m.querySelectorAll('textarea,input:not([type=file]):not([type=date]):not([type=radio]):not([type=checkbox])')].some(b=>b===ae||String(b.value||'').trim())};
function redraw(){Y.force=true;try{render(0,true)}finally{Y.force=false}}
if(typeof render==='function'){const render0=render;window.render=function(dir,keep){ // רענון אוטומטי לא בונה מחדש מסך שיש בו טקסט בתיבה
 if(keep&&!Y.force&&cur().v==='yl'&&typing())return;
 return render0.apply(this,arguments)}}
function sync(f,max){ // מעדכן מונה וכפתור שליחה בלי לבנות את המסך מחדש
 const b=box(f),v=b?b.value:'',c=document.getElementById('ylc_'+f),g=document.getElementById('ylgo_'+f);
 if(c)c.textContent=v.length+' / '+max;
 if(g)g.disabled=!v.trim()||v.length>max}
const FMAX=f=>({r:lim().recipes,u:lim().updates,h:lim().hours,w:lim().winners,o:lim().opening,m:lim().promo,x:lim().lex})[f];
INP.ylin=el=>{const f=el.dataset.f;getD()[f]=el.value;if(f==='w')getD().wEd=true;save();sync(f,FMAX(f));if(f==='x')lexInfo()};
function setBox(f,v){const b=box(f);if(b){b.value=v;sync(f,FMAX(f))}}
const field=(f,label,rows,ph)=>{const v=getD()[f]==null?'':String(getD()[f]);return`<label class="f"><span>${label}</span><textarea id="yl_${f}" rows="${rows}" dir="auto" data-i="ylin" data-f="${f}"${ph?` placeholder="${esc(ph)}"`:''}>${esc(v)}</textarea><span class="note" id="ylc_${f}" dir="ltr" style="text-align:left;margin:4px 0 0">${v.length} / ${FMAX(f)}</span></label>`};
const sendBtn=(f,s,txt)=>`<button class="btn w" id="ylgo_${f}" data-a="ylSend" data-s="${s}"${String(getD()[f]||'').trim()?'':' disabled'}>${txt||'שלח לקו…'}</button>`;
const opt=(v,t,s)=>`<button class="opt" data-a="ylGo" data-v="${v}" style="min-height:84px"><span style="font-size:1.1rem;font-weight:800">${t}<small>${s}</small></span>${ico('chev')}</button>`;
// ---------- משבצת במסך הבית ----------
window.ylTile=()=>`<button class="tile" data-a="go" data-v="yl" style="border-color:var(--acc);color:var(--acc);font-size:1.15rem;text-align:center"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:34px;height:34px;display:block;margin:0 auto 6px"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>שלוחות הקו</button>`;
ACT.ylGo=el=>go('yl',el.dataset.v);
// 19.11.2026 (הכרעת בעל העסק): עובד רואה את "שלוחות הקו" רק כשמנהל העסק הדליק לו את המתג yl (staff/{uid}.perms.yl). מנהל – כמו היום. נאכף בשרת (no-line-perm)
window.ylOk=()=>{try{return typeof isW==='function'&&isW()?!!(SY.perms&&typeof SY.perms==='object'&&SY.perms.yl===true):true}catch(e){return false}};
// כניסת מנהל ל"לקוחות משוב בימות" (yemot-fblist.js, window.yfOpen). בלי הקובץ – לא מוצג.
const fbOpt=()=>`<button class="opt" data-a="ylFb" style="min-height:84px"><span style="font-size:1.1rem;font-weight:800">לקוחות משוב בימות<small>רשימת הטלפונים מהמשוב וצינתוק בתשלום</small></span>${ico('chev')}</button>`;
ACT.ylFb=()=>{if(window.yfOpen)window.yfOpen()};
// כניסת מנהל ל"שליחת צינתוקים" (yemot-fblist.js, window.ytOpen; משימה 2026-11-18). בלי הקובץ – לא מוצג.
const tzOpt=()=>`<button class="opt" data-a="ylTz" style="min-height:84px"><span style="font-size:1.1rem;font-weight:800">שליחת צינתוקים<small>ללקוחות דפי המשוב, לכל הלקוחות, או רק למי שנרשם בעצמו · מנהל</small></span>${ico('chev')}</button>`;
ACT.ylTz=()=>{if(window.ytOpen)window.ytOpen()};
// כניסת מנהל ל"מספרים בקו" (yemot-fblist.js, window.ynOpen; משימה 2026-11-19). בלי הקובץ – לא מוצג.
const numOpt=()=>`<button class="opt" data-a="ylNum" style="min-height:84px"><span style="font-size:1.1rem;font-weight:800">מספרים בקו<small>כמה נרשמו, חיפוש מספר, וחסימה בלקוחות משוב</small></span>${ico('chev')}</button>`;
ACT.ylNum=()=>{if(window.ynOpen)window.ynOpen()};
// כניסת מנהל ל"דוח הקו" (yemot-fblist.js, window.yrOpen; משימה 2026-11-23). בלי הקובץ – לא מוצג.
const rpOpt=()=>`<button class="opt" data-a="ylRp" style="min-height:84px"><span style="font-size:1.1rem;font-weight:800">דוח הקו<small>כמה נרשמו, כמה התנתקו ומי שמע את הקו – לפי חודש, עם המספרים</small></span>${ico('chev')}</button>`;
ACT.ylRp=()=>{if(window.yrOpen)window.yrOpen()};
// ---------- המסכים ----------
V.yl=a=>{a=a||'';
 if(Y.rec&&Y.rec.on&&a!==Y.rec.act)recDiscard();
 if(!ylOk())return{t:'שלוחות הקו',h:'<div class="empty">אין לך הרשאה לשלוחות הקו. פנו למנהל.</div>'};
 if(MG.includes(a)&&!isA())return{t:'שלוחות הקו',h:'<div class="empty">הפעולה הזו מותרת למנהל בלבד.</div>'};
 getD();setTimeout(()=>ylLoad(a),0);Y.ly=lySig();
 return({'':vMain,'1':vRecipes,'2':vPromos,'3':vUpdates,'4':vHours,w:vWin,open:vOpen,lex:vLex,cfg:vCfg}[a]||vMain)()};
function vMain(){const m=isA(),ly=LY();
 return{t:'שלוחות הקו',s:m?'מנהל':'עובד',h:`<p class="note" style="margin:0 0 12px">בוחרים שלוחה, כותבים או מקליטים, שומעים איך זה ייראה, ורק אחרי אישור זה עולה לקו.${ly.single?` כל התוכן עולה עכשיו לשלוחה ${esc(ly.ext)}, והחדש מושמע ראשון.`:''}</p>${m?'<div id="ylVoice"></div>':''}
 ${opt('1',`שלוחה ${xn('recipes')} · מתכונים`,'כתיבה או סריקה מצילום · החדש מושמע ראשון')}
 ${opt('2',`שלוחה ${xn('promos')} · מבצעים`,'בחירת מבצע מהמדף, תיקון נוסח ושליחה')}
 ${opt('3',`שלוחה ${xn('updates')} · עדכונים`,'הקלדה או הקלטה · החדש מושמע ראשון')}
 ${m?`${opt('4',`שלוחה ${xn('hours')} · שעות וכתובת`,'הודעה קבועה או זמנית, ומחיקה')}${opt('w',`שלוחה ${xn('winners')} · זוכה השבוע`,'הגרלת דף משוב והודעה לקו · מנהל')}${window.wnrOpt?wnrOpt():''}${opt('open','הודעת פתיחה','מה שנשמע בכניסה לקו')}${opt('cfg','הגדרות הקו','מילון הגייה, לקוחות משוב בימות, מספרים בקו, כל התוכן בשלוחה אחת')}${window.ytOpen?tzOpt():''}${window.yrOpen?rpOpt():''}`:''}`}}
// "הגדרות הקו" (מנהל, משימה 2026-11-18): שלושת הכרטיסים שהיו במסך הראשי – בלי שינוי בהתנהגות שלהם
function vCfg(){return{t:'הגדרות הקו',s:'מנהל',h:`${opt('lex','מילון הגייה','איך לבטא שמות ומילים בקו')}${window.yfOpen?fbOpt():''}${window.ynOpen?numOpt():''}${Y.st?layoutCard():'<p class="note">טוען…</p>'}`}}
// כרטיס מנהל: "כל התוכן בשלוחה אחת" (setLineLayout). מוצג רק אחרי שהמצב נטען מהשרת, כדי לא להציג מצב שגוי.
function layoutCard(){const ly=LY();
 return`<div class="card" id="ylLayout" style="margin-top:12px"><b>כל התוכן בשלוחה אחת</b><p class="note" style="margin:4px 0 10px">${ly.single?`מופעל: מבצעים, מתכונים ועדכונים – כולם עולים לשלוחה ${esc(ly.ext)}. שעות וכתובת – תמיד בשלוחה 4.`:'כבוי: כל סוג תוכן עולה לשלוחה משלו (1 עד 4).'} הודעות שכבר בקו נשארות במקומן עד שהן יורדות. ההחלפה לא מוחקת כלום, ואפשר לחזור בכל רגע.</p>
 <button class="btn s ${ly.single?'g':''}" data-a="ylLayout" data-v="${ly.single?0:1}">${ly.single?'חזור לחלוקה הרגילה':'העבר את כל התוכן לשלוחה 1'}</button></div>`}
ACT.ylLayout=el=>{if(!isA()||Y.sending)return;const one=el.dataset.v==='1';
 ask(one?'להעביר את כל התוכן לשלוחה 1? מעכשיו מבצעים, מתכונים ועדכונים יעלו כולם לשלוחה 1 (שעות וכתובת נשארות בשלוחה 4), והחדש יושמע ראשון. הודעות שכבר בקו נשארות במקומן עד שהן יורדות (מבצעים יורדים בתאריך שלהם). אפשר לחזור בכל רגע.'
  :'לחזור לחלוקה הרגילה? מעכשיו כל סוג תוכן יעלה לשלוחה שלו (מתכונים 1, מבצעים 2, עדכונים 3, שעות 4). מה שכבר עלה לשלוחה 1 נשאר שם עד שהוא יורד.',
  async()=>{if(Y.sending)return;Y.sending=true;
   try{const r=await call('setLineLayout',{single:one,confirm:true});toast(r&&he(r.message)?r.message:'✓ ההגדרה עודכנה');Y.st=null;if(window.ylBoard&&ylBoard.invalidate)ylBoard.invalidate();await state(true)}
   catch(e){toast(errMsg(e))}finally{Y.sending=false}
   if(here('cfg'))redraw()},one?'כן, הכול לשלוחה 1':'כן, חזור לחלוקה')};
function listHtml(slot){
 if(window.ylBoard)return ylBoard.html(slot); // yemot-board.js: "בקו עכשיו" + "ירדו בשבוע האחרון"
 const L=Y.st&&Y.st.r&&Y.st.r.slots&&Y.st.r.slots[slot];if(!L)return'<p class="note">טוען…</p>';
 if(!L.length)return'<p class="note">עוד לא נשלחו פריטים דרך האפליקציה. קבצים שהיו בקו לפני כן נשארים כמו שהם.</p>';
 return L.map((x,i)=>`<div class="li" style="cursor:default;flex-wrap:wrap"><div class="m"><b>${esc(x.title||x.file||'ללא שם')}</b><small>${esc(fdt(x.createdAt))}${x.byRole?' · '+(x.byRole==='manager'?'מנהל':'עובד'):''}${i===0?' · מושמע ראשון':''}${x.status==='remove-failed'?' · ההסרה נכשלה':''}</small></div>${isA()?`<button class="btn s r" data-a="ylRm" data-id="${esc(x.id)}">הסר</button>`:''}</div>`).join('')}
// הודעה למנהל כשהקול האנושי קרוב לתקרה החודשית או עבר אותה (מ-getLineState)
function paintVoice(v){const el=document.getElementById('ylVoice'),q=v&&v.quota;if(!el)return;
 if(!q||!(q.near||q.capHitAt)){el.innerHTML='';return}
 const over=q.used>=q.limit||!!q.capHitAt;
 el.innerHTML=`<div class="card" style="border-color:var(--warn)"><b style="color:var(--warn)">${over?'הקול האנושי הגיע לתקרה החודשית':'הקול האנושי קרוב לתקרה החודשית'}</b><p class="note" style="margin:4px 0 0">נוצלו ${(+q.used).toLocaleString('he-IL')} מתוך ${(+q.limit).toLocaleString('he-IL')} תווים החודש. ${over?'שליחה שלא נכנסת בתקרה תציע לשלוח בקול הממוחשב.':'כשהתקרה תיגמר, שליחה תציע לשלוח בקול הממוחשב.'} התקרה מתחדשת ב-1 לחודש.</p></div>`}
function paintList(slot){const el=document.getElementById('ylList');if(el)el.innerHTML=listHtml(slot)}
async function ylLoad(a,force){
 if(a===''||a==='cfg'){try{const s=await state(force);if(a===''&&here('')&&isA())paintVoice(s.r&&s.r.voice)}catch(e){}return} // מנהל: מצב התקרה של הקול האנושי. כולם: מבנה השלוחות (התוויות)
 if(!here(a)||!['1','2','3','4','w','open','lex'].includes(a))return;
 if(a==='w'){wLoad(force);if(W.pick)wImg(W.pick.id)} // דפי המשוב המאושרים מהשרת (ברקע) – למאגר ההגרלה; ותמונת הדף שהוגרל גם בחזרה למסך
 const el=document.getElementById('ylList'),fail=e=>{if(!here(a))return;if(window.ylBoard&&ylBoard.slots[a]){toast(errMsg(e));return} // הרשימה של yemot-board.js נשארת במסך
  if(el)el.innerHTML=`<p class="note" style="color:var(--bad)">לא הצלחנו לטעון: ${esc(errMsg(e))}</p>`};
 try{
  if(window.ylBoard&&ylBoard.slots[a])ylBoard.load(a,force); // yemot-board.js טוען רק כשפותחים את השלוחה
  if(a==='2'){state(force).catch(()=>{});return} // מגבלות ההקלטה מהשרת (ברקע, כדי לא לדרוס את הרשימה)
  if(a==='4'&&!window.ylBoard){state(force).catch(()=>{}); // מגבלות ההקלטה מהשרת
   const r=await call('listLineFiles',{ext:xn('hours')});Y.files=r&&r.files||[];if(here(a))paintFiles();return}
  const s=await state(force);if(!here(a))return;
  if(a==='1')paintList('recipes');
  if(a==='3')paintList('updates');
  if(a==='w')paintList('winners');
  if(a==='open'){const cur0=s.r.slots&&s.r.slots.opening&&s.r.slots.opening.current;if(getD().o==null&&cur0&&cur0.text)setBox('o',cur0.text);
   const n=document.getElementById('ylOpenNote');if(n)n.textContent=cur0&&cur0.createdAt?'הנוסח הנוכחי נשלח ב-'+fdt(cur0.createdAt)+'.':'עוד לא נשלחה הודעת פתיחה מהאפליקציה. כתבו את הנוסח המלא.'}
  if(a==='lex'){if(getD().x==null)setBox('x',s.r.lexicon||'');lexInfo()}
 }catch(e){fail(e)}}
// שלוחה 1 – מתכונים
function vRecipes(){
 return{t:'מתכונים',s:'שלוחה '+xn('recipes'),h:`<div class="card"><p class="note" style="margin:0 0 10px">כותבים את המתכון, או סורקים אותו מצילום (גם כתב יד). אפשר לתקן לפני השליחה. המתכון החדש יושמע ראשון.</p>
 ${modeChips('recipes')}${modeOf('recipes')==='rec'&&canRec('recipes')?recHtml('recipes'):`<label class="btn g w" style="cursor:pointer;margin-bottom:6px">סרוק מתכון מצילום<input type="file" accept="image/*" multiple data-c="ylscan" hidden></label>
 <p class="note" id="ylScanMsg" aria-live="polite" style="margin:0 0 10px">${getD().rs==='scan'&&getD().r?'המתכון נסרק מצילום. בדקו ותקנו לפני השליחה.':'אפשר לבחור עד 2 תמונות (למשל שני עמודים).'}</p>
 ${field('r','נוסח המתכון (שם, מצרכים, אופן ההכנה)',9)}${sendBtn('r','recipes')}`}</div>
 <div class="sec"><h3>המתכונים שבקו</h3></div><div id="ylList">${listHtml('recipes')}</div>`}}
const scanImgs=async fs=>{const o=[];for(const f of fs){const du=await shImg(f,1800);o.push({inline_data:{mime_type:'image/jpeg',data:du.split(',')[1]}})}return o};
CHG.ylscan=el=>{const all=[...el.files];el.value='';if(!all.length||Y.scanning)return;const fs=all.slice(0,2);
 const msg=(t,bad)=>{const m=document.getElementById('ylScanMsg');if(m){m.textContent=t;m.style.color=bad?'var(--bad)':''}};
 const run=async()=>{Y.scanning=true;msg('קורא את המתכון… זה יכול לקחת עד דקה וחצי.'+(all.length>2?' נשלחו 2 התמונות הראשונות.':''));
  try{
   const t=await shAIcall({contents:[{parts:await scanImgs(fs)}]},'srv',160000,true,'recipe');
   let o=null;try{o=JSON.parse(String(t).replace(/```json|```/g,'').trim())}catch(e){}
   let text=String((o&&o.text)||(o?'':t)||'').trim();const title=String((o&&o.title)||'').trim();
   if(!text)throw new Error('לא זוהה מתכון בתמונה. נסו לצלם מקרוב ובאור טוב, או להקליד.');
   if(title&&!text.includes(title.slice(0,12)))text=title+'. '+text;
   const d=getD();d.r=text;d.rs='scan';save();
   if(here('1')){setBox('r',text);msg('המתכון נסרק מצילום. בדקו ותקנו לפני השליחה.')}
  }catch(e){let m=e&&e.message||'';
   if(/סוג זיהוי לא מוכר/.test(m))m='סריקת מתכונים עוד לא פעילה בשרת';
   msg('הסריקה לא הצליחה: '+(he(m)?m:'השרת של הזיהוי לא זמין כרגע')+'. אפשר להקליד את המתכון.',true)}
  finally{Y.scanning=false}};
 if((getD().r||'').trim())ask('בתיבה כבר יש טקסט. להחליף אותו בטקסט שייסרק מהתמונה?',run,'כן, להחליף');else run()};
// שלוחה 2 – מבצעים
function promoRows(){const rows=[];['p8','p2','p1'].forEach(k=>((typeof SH!=='undefined'&&SH[k]&&SH[k].items)||[]).forEach((it,i)=>{if(it)rows.push({k,i,it})}));return rows}
const offerTxt=it=>it.kind==='A'?`${it.k} ב-${shN(it.tot)} ₪`:it.kind==='B'?`ב-${shN(it.now)} ₪ (רגיל ${shN(it.reg)})`:'₪ '+shN(it.p);
function vPromos(){const rows=promoRows(),m=isA();
 if(typeof shSync==='function'&&typeof shOn==='function'){try{if(shOn())shSync().then(ch=>{if(ch&&here('2')&&!typing())redraw()}).catch(()=>{})}catch(e){}}
 return{t:'מבצעים',s:'שלוחה '+xn('promos'),h:`<div class="card"><p class="note" style="margin:0">בוחרים מבצע מהמדף, מתקנים את הנוסח, שומעים ושולחים. ${m?'מנהל יכול לבחור גם צינתוק.':'השליחה היא בלי צינתוק.'}</p></div>
 <div class="sec"><h3>מבצע מוקלט</h3></div><div class="card"><p class="note">הקלטה בקול שלכם, בלי צינתוק. בשליחה בוחרים מתי להוריד אותה מהקו.</p>${recHtml('promos')}</div>
 <div class="sec"><h3>המבצעים במדף</h3></div>
 ${rows.length?rows.map(x=>`<div class="li" style="cursor:default;flex-wrap:wrap"><div class="m"><b>${esc(x.it.n)}</b><small>${esc(offerTxt(x.it))}${x.it.d?' · '+esc(x.it.d):''}</small></div><button class="btn s" data-a="ylPromo" data-k="${x.k}" data-i="${x.i}">שלח לקו…</button></div>`).join(''):'<p class="note">אין עדיין מבצעים במדף. בונים אותם במסך "מחירים ומבצעים למדף", "מבצע למדף".</p>'}
 ${m?`<div class="sec"><h3>מבצע ידני</h3></div><div class="card"><p class="note" style="margin:0 0 8px">מבצע בלי בסיס במדף. כתבו את הנוסח שיוקרא.</p>${field('m','הנוסח',4)}${sendBtn('m','manual')}</div>`:''}
 <div id="ylList">${window.ylBoard?ylBoard.html('promos'):''}</div>`}}
ACT.ylPromo=el=>{const k=el.dataset.k,i=+el.dataset.i,it=SH&&SH[k]&&SH[k].items&&SH[k].items[i];if(!it){toast('המבצע לא נמצא');return}
 if(!ID.test(it.ym||'')){it.ym='pk'+rand();shTouch(k)} // promoKey קבוע לכל מבצע (כמו בחלון "שלח לקו" הקיים), כך שהקובץ בקו מוחלף ולא מתווסף
 const today=isoDay(new Date());let until=it.vf||'';if(until&&until<today)until='';
 cOpen({kind:'promo',slot:'promos',heading:'שליחת מבצע לקו',note:`המבצע יעלה לשלוחה ${xn('promos')}. תקנו`+' את הנוסח אם צריך, שמעו ואשרו.'+(isA()?'':' השליחה היא בלי צינתוק.'),promo:{k,i,key:it.ym,name:String(it.n||'').slice(0,80)},it,
  text:promoText(it,until),max:lim().promo,untilReq:true,until,maxDays:lim().promoMaxDays,untilLabel:'מתי להוריד את המבצע מהקו?',retext:true,tzChoice:isA()})};
function promoText(it,until){return window.ymText(it,until)} // נוסח אוטומטי: אותה פונקציה בדיוק כמו בחלון "שלח לקו" (yemot-promo.js), כדי שלא יהיו שני נוסחים
// שלוחה 3 – עדכונים
function vUpdates(){const rec=modeOf('updates')==='rec';
 return{t:'עדכונים',s:'שלוחה '+xn('updates'),h:`<div class="card"><p class="note" style="margin:0 0 10px">כל העדכונים נשמרים בקו, והחדש מושמע ראשון. הקלדה נשמעת בקול הממוחשב של הקו. הקלטה נשמעת בקול שלכם.</p>
 ${modeChips('updates')}
 ${rec&&canRec('updates')?recHtml('updates'):`${field('u','נוסח העדכון',5)}${sendBtn('u','updates')}`}</div>
 <div class="sec"><h3>העדכונים שבקו</h3></div><div id="ylList">${listHtml('updates')}</div>`}}
ACT.ylMode=el=>{if(Y.rec&&Y.rec.on)recDiscard();Y.modes[el.dataset.s||'updates']=el.dataset.v;redraw()};
const fdur=s=>fsec(Math.floor(s)); // מוצג כמו בנגן (עיגול כלפי מטה), כדי ש-0:03 לא יופיע ליד 0:02
function recHtml(slot){slot=slot||'updates';const R=Y.rec&&Y.rec.slot===slot?Y.rec:null,max=recMax(slot),da=`data-s="${slot}"`;
 if(!canRec(slot))return'';
 if(R&&R.on)return`<p><span class="tag t4">● מקליט</span> <span id="ylRecT" dir="ltr">0:00 / ${fsec(max)}</span></p><div class="row"><button class="btn s g" data-a="ylRecStop" ${da}>עצור הקלטה</button></div>`;
 if(R&&R.url)return`<p class="note">ההקלטה מוכנה (${fdur(R.sec)}). אפשר להאזין לפני השליחה:</p><audio controls src="${R.url}"></audio><div class="row"><button class="btn s g" data-a="ylRecSend" ${da}>שלח לקו…</button><button class="btn s g" data-a="ylRecStart" ${da}>הקלט מחדש</button></div>`;
 return`<p class="note">עד ${fsec(max)} דקות. בלחיצה הראשונה הטלפון ישאל אם לאפשר גישה למיקרופון.</p>${R&&R.err?`<p class="note"><span class="tag t4">שגיאה</span> ${esc(R.err)}</p>`:''}<div class="row"><button class="btn s g" data-a="ylRecStart" ${da}>התחל הקלטה</button></div>`}
function recDiscard(){const R=Y.rec;if(!R)return;R.discard=true;clearInterval(R.tm);try{if(R.mr&&R.mr.state!=='inactive')R.mr.stop()}catch(e){}try{R.stream&&R.stream.getTracks().forEach(t=>t.stop())}catch(e){}if(R.url)URL.revokeObjectURL(R.url);Y.rec=null}
const micErr=e=>{const n=e&&e.name;
 if(n==='NotAllowedError'||n==='SecurityError'||n==='PermissionDeniedError')return'אין הרשאה למיקרופון. אפשרו לאפליקציה גישה למיקרופון בהגדרות הטלפון ונסו שוב.';
 if(n==='NotFoundError'||n==='DevicesNotFoundError')return'לא נמצא מיקרופון במכשיר.';
 if(n==='NotReadableError')return'המיקרופון תפוס על ידי אפליקציה אחרת.';
 return'לא הצלחנו להפעיל את המיקרופון.'};
ACT.ylRecStart=async el=>{
 const slot=(el&&el.dataset&&el.dataset.s)||'updates',act=SLACT[slot];
 if((Y.rec&&Y.rec.on)||Y.recBusy||!act||!canRec(slot))return; // לחיצה כפולה: הקלטה אחת
 Y.recBusy=true;
 try{
 if(Y.rec)recDiscard();
 const fail=m=>{Y.rec={err:m,slot,act};if(here(act))redraw()},typed=slot==='updates'?'את העדכון':slot==='recipes'?'את המתכון':'את ההודעה';
 if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||typeof MediaRecorder==='undefined'||!(window.AudioContext||window.webkitAudioContext))return fail('ההקלטה לא נתמכת במכשיר הזה. אפשר להקליד '+typed+'.');
 let stream;try{stream=await navigator.mediaDevices.getUserMedia({audio:true})}catch(e){return fail(micErr(e))}
 if(!here(act)||(slot!=='promos'&&modeOf(slot)!=='rec')){stream.getTracks().forEach(t=>t.stop());return}
 const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg'].find(m=>MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(m))||'';
 let mr;try{mr=new MediaRecorder(stream,mime?{mimeType:mime}:undefined)}catch(e){stream.getTracks().forEach(t=>t.stop());return fail('ההקלטה לא נתמכת במכשיר הזה. אפשר להקליד '+typed+'.')}
 const chunks=[],R=Y.rec={on:true,t0:Date.now(),mr,stream,tm:null,slot,act},max=recMax(slot);
 mr.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data)};
 mr.onstop=async()=>{clearInterval(R.tm);stream.getTracks().forEach(t=>t.stop());if(R.discard)return;R.on=false;
  try{const w=await toWav(new Blob(chunks,{type:mr.mimeType||mime||'audio/webm'}),max);
   if(w.sec<0.5)throw new Error('short');
   if(Y.rec!==R)return;R.sec=w.sec;R.b64=w.b64;R.url=URL.createObjectURL(w.blob)}
  catch(e){if(Y.rec!==R)return;Y.rec={slot,act,err:e&&e.message==='short'?'ההקלטה קצרה מדי. הקליטו שוב.':'לא הצלחנו לעבד את ההקלטה. הקליטו שוב, או הקלידו '+typed+'.'}}
  if(here(act))redraw()};
 stream.getTracks().forEach(t=>{t.onended=()=>ACT.ylRecStop()}); // המיקרופון נלקח (למשל שיחה נכנסת): עוצרים ושומרים מה שהוקלט
 mr.start();
 R.tm=setInterval(()=>{if(cur().v!=='yl'){recDiscard();return}const s=(Date.now()-R.t0)/1000,t=document.getElementById('ylRecT');if(t)t.textContent=fsec(s)+' / '+fsec(max);if(s>=max)ACT.ylRecStop()},250);
 redraw()
 }finally{Y.recBusy=false}};
ACT.ylRecStop=()=>{const R=Y.rec;if(R&&R.on&&R.mr&&R.mr.state!=='inactive'){clearInterval(R.tm);R.mr.stop()}};
async function toWav(blob,maxSec){ // מפענח, ממיר ל-WAV PCM 16 ביט, מונו, 8000Hz (חוזה 5.7), וחותך לאורך המרבי
 const AC=window.AudioContext||window.webkitAudioContext,ac=new AC();let buf;
 try{buf=await ac.decodeAudioData(await blob.arrayBuffer())}finally{try{ac.close()}catch(e){}}
 const len=Math.max(1,Math.min(Math.ceil(buf.duration*8000),maxSec*8000)),oc=new OfflineAudioContext(1,len,8000),src=oc.createBufferSource();
 src.buffer=buf;src.connect(oc.destination);src.start();
 const f=(await oc.startRendering()).getChannelData(0),n=Math.min(len,f.length),bytes=new Uint8Array(44+n*2),dv=new DataView(bytes.buffer);
 const w=(o,s)=>{for(let i=0;i<s.length;i++)dv.setUint8(o+i,s.charCodeAt(i))};
 w(0,'RIFF');dv.setUint32(4,36+n*2,true);w(8,'WAVE');w(12,'fmt ');dv.setUint32(16,16,true);dv.setUint16(20,1,true);dv.setUint16(22,1,true);dv.setUint32(24,8000,true);dv.setUint32(28,16000,true);dv.setUint16(32,2,true);dv.setUint16(34,16,true);w(36,'data');dv.setUint32(40,n*2,true);
 for(let i=0;i<n;i++){const s=Math.max(-1,Math.min(1,f[i]));dv.setInt16(44+i*2,s<0?s*32768:s*32767,true)}
 let bin='';for(let i=0;i<bytes.length;i+=8192)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+8192));
 return{sec:n/8000,b64:btoa(bin),blob:new Blob([bytes],{type:'audio/wav'})}}
ACT.ylRecSend=el=>{const slot=(el&&el.dataset&&el.dataset.s)||'updates',R=Y.rec;if(!R||R.slot!==slot||!R.url||!R.b64)return;
 const d=getD(),td=isoDay(new Date()),c={kind:'audio',slot,url:R.url,b64:R.b64,sec:R.sec,clear:()=>{recDiscard();if(slot==='promos')d.ru='';save()}};
 if(slot==='updates')Object.assign(c,{heading:'שליחת הקלטה לקו',note:`ההקלטה תעלה לשלוחה ${xn('updates')} ותושמע ראשונה.`});
 else if(slot==='recipes')Object.assign(c,{heading:'שליחת הקלטת מתכון לקו',note:`ההקלטה תעלה לשלוחה ${xn('recipes')} ותושמע ראשונה.`});
 else if(slot==='promos')Object.assign(c,{heading:'שליחת מבצע מוקלט לקו',note:`ההקלטה תעלה לשלוחה ${xn('promos')}, בלי צינתוק. בחרו מתי להוריד אותה מהקו.`,untilReq:true,until:d.ru&&d.ru>=td?d.ru:'',untilField:'ru',maxDays:lim().promoMaxDays,untilLabel:'מתי להוריד את המבצע מהקו?'});
 else if(slot==='hours'){const tmp=!!d.ht;Object.assign(c,{heading:'שליחת הקלטה לשלוחה '+xn('hours'),note:tmp?'ההקלטה תושמע עד התאריך שתבחרו (כולל), ותימחק אוטומטית בלילה שאחריו.':'ההקלטה תעלה כקובץ חדש ותושמע ראשונה. ההודעות הקודמות נשארות עד שתמחקו אותן.',untilReq:tmp,until:d.hu&&d.hu>=td?d.hu:'',untilField:'hu',maxDays:lim().tempMaxDays,untilLabel:'עד איזה תאריך להשמיע (כולל)?'})}
 else if(slot==='opening')Object.assign(c,{heading:'החלפת הפתיחה בהקלטה',note:'ההקלטה תחליף את הפתיחה של הקו, וכל מי שיתקשר ישמע אותה. הפתיחה הקודמת תישמר לפני ההחלפה; אם אי אפשר לשמור אותה, כלום לא ישתנה.'});
 else return;
 cOpen(c)};
// שלוחה 4 – שעות וכתובת (מנהל)
function vHours(){const d=getD(),tmp=!!d.ht;
 const chips=[[0,'קבועה'],[1,'זמנית, עם תאריך תפוגה']].map(([v,t])=>`<button type="button" class="chip ${!!v===tmp?'on':''}" role="radio" aria-checked="${!!v===tmp}" data-a="ylTemp" data-v="${v}">${t}</button>`).join('');
 return{t:'שעות וכתובת',s:`שלוחה ${xn('hours')} · מנהל`,h:`<div class="card"><p class="note" style="margin:0 0 10px">כל הודעה חדשה עולה כקובץ חדש ומושמעת ראשונה. הקודמות נשארות עד שמוחקים אותן. הודעה זמנית נמחקת אוטומטית בלילה שאחרי התאריך.</p>
 <div class="chips" role="radiogroup" style="margin-bottom:12px">${chips}</div>${modeChips('hours')}${modeOf('hours')==='rec'?recHtml('hours'):`${field('h','נוסח ההודעה',5)}${sendBtn('h','hours')}`}</div>
 <div class="sec"><h3>הקבצים בשלוחה ${xn('hours')}</h3><button class="btn s g" data-a="ylReload">רענן</button></div><div id="ylList">${filesHtml()}</div>`}}
ACT.ylTemp=el=>{getD().ht=el.dataset.v==='1';save();redraw()};
ACT.ylReload=()=>{Y.files=null;const el=document.getElementById('ylList');if(el)el.innerHTML='<p class="note">טוען…</p>';ylLoad('4',true)};
function filesHtml(){if(window.ylBoard)return ylBoard.html('hours');const F=Y.files;if(!F)return'<p class="note">טוען…</p>';if(!F.length)return'<p class="note">אין קבצי תוכן בשלוחה.</p>';
 return F.map((x,i)=>`<div class="li" style="cursor:default;flex-wrap:wrap"><div class="m"><b dir="ltr" style="text-align:right">${esc(x.name)}</b><small>${x.legacy?'קובץ ותיק (לא הועלה מהאפליקציה)':esc((x.item&&x.item.title)||'')}${x.item&&x.item.temporary?' · זמנית עד '+esc(heDate(x.item.until)):''}${i===0?' · מושמע ראשון':''}</small></div>${x.deletable===false?'<small class="note">לא ניתן למחוק מהאפליקציה</small>':`<button class="btn s r" data-a="ylRmF" data-n="${esc(x.name)}" data-l="${x.legacy?1:0}">מחק</button>`}</div>`).join('')}
function paintFiles(){const el=document.getElementById('ylList');if(el)el.innerHTML=filesHtml()}
ACT.ylRmF=el=>{const n=el.dataset.n,leg=el.dataset.l==='1';
 ask(leg?`למחוק את ${n}? זה הקובץ הוותיק של השלוחה, והוא לא יושמע יותר. אי אפשר לשחזר.`:`למחוק את ${n} מהשלוחה? ההודעה לא תושמע יותר, ואי אפשר לשחזר.`,
  ()=>doRemove({ext:xn('hours'),file:n},'4'),'כן, מחק')};
ACT.ylRm=el=>{const id=el.dataset.id;ask('להסיר את הפריט מהקו? הוא לא יושמע יותר, ואי אפשר לשחזר.',()=>doRemove({id},here('1')?'1':'3'),'כן, הסר')};
async function doRemove(p,a){
 if(Y.sending)return;Y.sending=true;
 try{const r=await call('removeLineItem',Object.assign({requestId:'yr'+rand()},p),75000);
  toast(r&&he(r.message)?r.message:'✓ הוסר מהקו');Y.st=null;Y.files=null;
  if(here(a)){const el=document.getElementById('ylList');if(el)el.innerHTML='<p class="note">טוען…</p>';ylLoad(a,true)}}
 catch(e){toast(errMsg(e))}finally{Y.sending=false}}
// ---------- זוכה השבוע (מנהל, משימה 2026-12-15) ----------
// הגרלה של דף אקראי מדפי המשוב של השבוע – גם דפים שממתינים לבדיקה (FBL.pend) וגם מאושרים (FBL.cache, מ-index.html).
// מציגים את הדף ואת כל הפרטים, ומתחת – הנוסח לקו (פרשה + שם משפחה), עם עריכה. השליחה – כמו כל שלוחה (publishLineItem, slot winners).
// כל שבוע נשאר בקו (history), והחדש מושמע ראשון. שם המשפחה בלבד יוצא לקו – לא שם פרטי, טלפון או כתובת.
const W={pick:null,loading:false};
const wTxt=(pr,fam)=>`מזל טוב לזוכי השבוע, ${String(pr||'').trim()||'פרשת ___'} – משפחת ${String(fam||'').trim()||'___'}! הזוכים כבר קיבלו מאיתנו שיחה על זכייתם. תודה לכל מי שמילא דף משוב – בזכותכם אנחנו מתייעלים ומשתפרים כל הזמן. ובשבוע הבא – אולי תזכו אתם!`;
const wDow=iso=>new Date(iso+'T12:00:00Z').getUTCDay(); // 0 = ראשון
function wWeek(back){const t=isoDay(new Date()),sun=addDays(t,-wDow(t)-7*(back?1:0));return{from:sun,to:addDays(sun,6)}} // ראשון עד שבת (שעון ישראל)
const wPr=wk=>{try{return typeof prOfDate==='function'?prOfDate(wk.to)||'':''}catch(e){return''}};
const wDay=x=>{const dt=x&&x.f&&x.f.dt;return /^\d{4}-\d{2}-\d{2}$/.test(dt||'')?dt:isoDay(new Date(x.ts||x.at||0))};
function wPool(back){const wk=wWeek(back),seen=new Set(),out=[];
 const add=(x,pend)=>{if(!x||!x.id||seen.has(x.id))return;const day=wDay(x);if(day<wk.from||day>wk.to)return;seen.add(x.id);out.push({id:x.id,f:x.f||{},pend,man:!!x.man,st:x.st||'ok'})};
 try{(typeof FBL!=='undefined'&&FBL.pend||[]).forEach(x=>add(x,true));(typeof FBL!=='undefined'&&FBL.cache||[]).forEach(x=>add(x,false))}catch(e){}
 return out}
const wFam=name=>{const w=String(name||'').trim().replace(/^(משפחת|משפ['׳]?|מש['׳])\s*/,'').split(/\s+/).filter(Boolean);return w.length?w[w.length-1]:''}; // הנחה: המילה האחרונה בשם (עורכים לפני שליחה)
const wRnd=n=>{try{const a=new Uint32Array(1);crypto.getRandomValues(a);return a[0]%n}catch(e){return Math.floor(Math.random()*n)}};
function vWin(){const d=getD(),back=d.wk===1,wk=wWeek(back),pool=wPool(back),pr=wPr(wk);
 if(d.wid&&!W.pick)W.pick=pool.find(x=>x.id===d.wid)||null;
 const P=W.pick,f=P?P.f:{},row=(l,v)=>v?`<div class="row" style="justify-content:space-between;gap:8px;border-bottom:1px solid var(--line);padding:6px 0"><span class="note">${l}</span><b style="overflow-wrap:anywhere">${v}</b></div>`:'';
 const tel=String(f.phone||'').replace(/\D/g,'');
 const pick=P?`<div class="card" style="margin-top:12px"><b>הדף שהוגרל</b> ${P.pend?'<span class="tag t1">ממתין לבדיקה</span>':'<span class="tag t2">מאושר</span>'}
  <div style="margin:8px 0;text-align:center"><p id="ylWImL" class="note">טוען תמונה…</p><img id="ylWIm" alt="דף המשוב שהוגרל" hidden style="max-width:100%;max-height:70vh;border:1px solid var(--line);border-radius:8px"></div>
  ${P.pend&&!f.name&&!f.phone?'<p class="note">הדף עוד לא זוהה, ולכן אין פרטים מוקלדים. אפשר לקרוא אותם מהתמונה.</p>':''}
  ${row('שם',esc(f.name))}${row('טלפון',tel?`<a href="tel:${esc(tel)}" dir="ltr">${esc(f.phone)}</a>`:'')}${row('כתובת',esc(f.addr))}${row('מספר חשבונית',esc(f.inv))}${row('סכום קנייה',f.amt?esc(f.amt)+' ₪':'')}${row('תאריך הכנסה',esc(heDate(wDay(P))))}
  ${f.love?row('מה הכי אהבו',esc(f.love)):''}${f.imp?row('מה לשפר',esc(f.imp)):''}
  ${wTkOk()?`<button type="button" class="btn g w" data-a="ylWTask" style="margin-top:12px">${wTkLbl()}</button>`:''}${window.wnrBox?`<div id="wnBox" data-f="${esc(P.id)}">${wnrBox(P.id)}</div>`:''}</div>
 <div class="card" style="margin-top:12px"><b>ההודעה לקו</b><p class="note" style="margin:4px 0 10px">רק שם המשפחה יושמע בקו. בדקו שהשם נכון לפני השליחה.</p>
  <label class="f"><span>פרשת השבוע</span><input id="ylWPr" data-i="ylwf" data-k="wp" value="${esc(d.wp!=null?d.wp:pr)}" autocomplete="off"></label>
  <label class="f"><span>שם המשפחה</span><input id="ylWFam" data-i="ylwf" data-k="wf" value="${esc(d.wf!=null?d.wf:wFam(f.name))}" autocomplete="off"></label>
  ${field('w','הנוסח שיוקרא בקו',6)}${d.wEd?'<button type="button" class="btn s g" data-a="ylWReset" style="margin:0 0 10px">החזר לנוסח הקבוע</button>':''}${sendBtn('w','winners')}</div>`:'';
 return{t:'זוכה השבוע',s:'שלוחה '+xn('winners')+' · מנהל',h:`<div class="card"><p class="note" style="margin:0 0 10px">ההגרלה בוחרת דף אקראי מכל דפי המשוב של השבוע, גם מדפים שעוד ממתינים לבדיקה.</p>
 <div class="chips" role="radiogroup">${[[0,'השבוע'],[1,'שבוע שעבר']].map(([v,t])=>`<button type="button" class="chip ${(back?1:0)===v?'on':''}" role="radio" aria-checked="${(back?1:0)===v}" data-a="ylWWk" data-v="${v}">${t}</button>`).join('')}</div>
 <p class="note" id="ylWCnt" style="margin:8px 0">${esc(heDate(wk.from))}–${esc(heDate(wk.to))}${pr?' · '+esc(pr):''} · ${pool.length?pool.length+' דפי משוב':'אין דפי משוב בשבוע הזה'}${W.loading?' · מעדכן…':''}</p>
 <button class="btn w" data-a="ylWDraw"${pool.length?'':' disabled'}>${P?'הגרל דף אחר':'הגרל דף'}</button></div>${window.wnrOpt?wnrOpt():''}
 ${pick}
 <div class="sec"><h3>ההודעות שבקו</h3></div><div id="ylList">${listHtml('winners')}</div>`}}
async function wLoad(force){if(W.loading||typeof fbLoad!=='function'||(!force&&Date.now()-(W.at||0)<60000))return;W.loading=true;W.at=Date.now(); // פעם בדקה: הציור שאחרי הטעינה קורא לכאן שוב, ובלי זה הטעינה חוזרת בלי סוף
 try{await fbLoad()}catch(e){}finally{W.loading=false}
 if(here('w')&&!typing()){const el=document.getElementById('ylWCnt');if(el&&!W.pick)redraw()}}
function wImg(id){setTimeout(async()=>{const im=document.getElementById('ylWIm'),L=()=>document.getElementById('ylWImL');if(!im)return;
 try{const u=typeof fbImgHi==='function'?await fbImgHi(id):null;if(document.getElementById('ylWIm')!==im)return;
  if(u&&(typeof imgOk!=='function'||imgOk(u))){im.onload=()=>{const l=L();if(l)l.remove();im.hidden=false};im.src=u}else if(L())L().textContent='אין תמונה לדף הזה'}
 catch(e){if(L())L().textContent='התמונה לא נטענה'}},0)}
function wSet(P){const d=getD();W.pick=P;d.wid=P?P.id:null;d.wp=null;d.wf=null;d.wEd=false;d.wtk=0;d.w=P?wTxt(wPr(wWeek(d.wk===1)),wFam(P.f.name)):'';save();redraw();if(P)wImg(P.id)}
// מעקב זוכים (27.12.2026, winners.js): הפרטים של הדף שהוגרל. נשמר כשפותחים משימה, כשההודעה עולה לקו, או בכפתור
const wRec=(nm,ph)=>{const P0=W.pick;if(!P0)return null;const d=getD(),back=d.wk===1,wk=wWeek(back),P=wPool(back).find(x=>x.id===P0.id)||P0,f=P.f||{};
 return{fid:P.id,wk:wk.from,pr:String(d.wp!=null?d.wp:wPr(wk)).trim(),fam:String(d.wf||'').trim()||wFam(f.name)||wFam(nm),name:f.name||nm||'',phone:f.phone||ph||'',amt:f.amt&&isFinite(+f.amt)?String(f.amt):'',inv:f.inv||''}};
ACT.ylWAdd=async el=>{const p=wRec();if(!p)return;if(!p.fam){toast('כתבו קודם את שם המשפחה');return}el.disabled=true;if(await window.wnrSave(p))toast('✓ נוסף למעקב הזוכים');else el.disabled=false};
ACT.ylWDraw=()=>{const d=getD(),pool=wPool(d.wk===1);if(!pool.length){toast('אין דפי משוב בשבוע הזה');return}
 const rest=pool.length>1&&W.pick?pool.filter(x=>x.id!==W.pick.id):pool;wSet(rest[wRnd(rest.length)])};
ACT.ylWWk=el=>{const d=getD(),v=+el.dataset.v===1?1:0;if((d.wk===1?1:0)===v)return;d.wk=v;save();wSet(null)};
ACT.ylWReset=()=>{const d=getD();d.wEd=false;d.w=wTxt(d.wp!=null?d.wp:wPr(wWeek(d.wk===1)),d.wf!=null?d.wf:wFam(W.pick&&W.pick.f.name));save();redraw();if(W.pick)wImg(W.pick.id)};
INP.ylwf=el=>{const d=getD();d[el.dataset.k]=el.value;if(!d.wEd){d.w=wTxt(d.wp!=null?d.wp:wPr(wWeek(d.wk===1)),d.wf!=null?d.wf:wFam(W.pick&&W.pick.f.name));setBox('w',d.w)}save()};
/* פתיחת משימה מהדף שהוגרל (16.12.2026): כמו "פתח משימה" בבדיקת דף משוב (ACT.fbTask ב-index.html), עם נוסח קבוע להתקשר לזוכה.
   לצירוף: תמונת הדף (m1) ושם + טלפון. הפרטים ניתנים לעריכה, כי דף שעוד לא זוהה מגיע בלי פרטים – ממלאים אותם מהתמונה שבחלון. */
const WTK='זוכה השבוע, יש להתקשר לעדכן';
const wTkOk=()=>{try{return typeof fbTkOk==='function'&&fbTkOk()}catch(e){return false}};
const wTkLbl=()=>{const n=+getD().wtk||0;return icd('check')+' פתח משימה'+(n?` (נפתחו ${n})`:'')};
ACT.ylWTask=async()=>{const P0=W.pick;if(!wTkOk()||!P0)return;
 if(!TKST.L){toast('טוען רשימת עובדים…');TKST.t=0;await tkStaffLoad();if(W.pick!==P0||!here('w'))return}
 const S=TKST.L||[];if(!S.length){toast('לא ניתן לטעון את רשימת העובדים. נסה שוב');return}
 const P=wPool(getD().wk===1).find(x=>x.id===P0.id)||P0,f=P.f||{},ck='display:flex;gap:8px;align-items:center;margin:6px 0'; // הפרטים העדכניים, אם הדף זוהה אחרי ההגרלה
 dlg(`<h3>פתיחת משימה לזוכה השבוע</h3><form data-f="ylWTkF" data-id="${esc(P.id)}"><label class="f"><span>למי המשימה</span><select name="to" required><option value="">בחר עובד</option>${S.map(z=>`<option value="${esc(z.uid)}"${z.uid===FBTKU?' selected':''}>${esc(z.name)}</option>`).join('')}</select></label>
 <label class="f"><span>מה צריך לעשות</span><textarea name="txt" rows="2" maxlength="400">${WTK}</textarea></label>
 ${P.man?'':`<label style="${ck}"><input type="checkbox" name="img" value="1" checked> לצרף את דף המשוב (תמונה)</label><div style="max-height:34vh;overflow:auto;border:1px solid var(--line);border-radius:8px;margin:0 0 8px"><p id="ylWTkL" class="note" style="margin:8px">טוען תמונה…</p><img id="ylWTkIm" alt="דף המשוב שהוגרל" hidden style="display:block;width:100%"></div>`}
 <label style="${ck}"><input type="checkbox" name="cu" value="1" checked> לצרף שם וטלפון</label>
 <div class="row" style="gap:8px"><label class="f grow"><span>שם</span><input name="nm" maxlength="60" value="${esc(f.name||'')}" autocomplete="off"></label><label class="f grow"><span>טלפון</span><input name="ph" type="tel" dir="ltr" maxlength="30" value="${esc(f.phone||'')}" autocomplete="off"></label></div>
 <div class="row"><button class="btn grow">פתח משימה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`);
 const im=document.getElementById('ylWTkIm');if(!im)return;const L=document.getElementById('ylWTkL');
 try{const u=await fbImgHi(P.id);if(!u||!imgOk(u))throw 0;im.src=u;im.hidden=false;L.remove()}catch(e){L.textContent='התמונה לא נטענה'}};
FRM.ylWTkF=async f=>{if(!wTkOk())return;const id=f.dataset.id,x=fd(f),z=(TKST.L||[]).find(q=>q.uid===String(x.to||''));if(!z){toast('בחר למי המשימה');return}
 let txt=String(x.txt||'').trim();if(!txt){toast('כתוב מה צריך לעשות');return}
 if(x.cu){const nm=String(x.nm||'').trim(),ph=String(x.ph||'').trim();if(!nm||!ph){toast('חסר '+(!nm&&!ph?'שם וטלפון':nm?'טלפון':'שם')+'. מלאו מהתמונה, או בטלו את הסימון "לצרף שם וטלפון"');return}txt+='\nשם: '+nm+'\nטלפון: '+ph}
 if(txt.length>500){toast('הטקסט ארוך מדי. קצר אותו');return}
 const b=f.querySelector('button.grow');if(b.disabled)return;b.disabled=true;let im='';
 if(x.img){try{const u=await fbImgHi(id);if(u&&imgOk(u)){im=await fbShrink(u);if(im.length>880000)im=''}}catch(e){im=''}if(!im){b.disabled=false;toast('תמונת הדף לא נטענה. בטל את הסימון "לצרף את דף המשוב" או נסה שוב');return}}
 const now=Date.now(),tid=uid(),fields={owner:sv(SY.uid),by:sv(fbBy()),role:sv('a'),txt:sv(txt),cr:iv(now),due:iv(tkDue(now)),st:sv('open'),open:sv('1'),pr:sv(''),img:sv(''),sub:iv(0),doneBy:sv(''),note:sv(''),ok:iv(0),late:sv(''),
  to:{arrayValue:{values:[sv(z.uid)]}},toN:{arrayValue:{values:[sv(z.name)]}},ow:sv(z.uid),owN:sv(z.name),clt:iv(now),np:iv(0),wp:iv(0),mi:iv(im?1:0)};
 try{await fsx('/tasks?documentId='+encodeURIComponent(tid),{method:'POST',body:JSON.stringify({fields})})}catch(e){b.disabled=false;toast(tkErr(e));return}
 FBTKU=z.uid;TK.at=0;if(W.pick&&W.pick.id===id){if(window.wnrSave){const p=wRec(String(x.nm||'').trim(),String(x.ph||'').trim());if(p)wnrSave(Object.assign(p,{tid}),true)}const d=getD();d.wtk=(+d.wtk||0)+1;save();const bt=document.querySelector('[data-a=ylWTask]');if(bt)bt.innerHTML=wTkLbl()}
 closeDlg();
 if(im){try{await tkPutImg(tid,'m1',im)}catch(e){toast('המשימה נפתחה, אבל תמונת הדף לא צורפה. '+tkErr(e));try{await tkPatch(tid,{mi:0})}catch(e2){}return}}
 toast('✓ המשימה נפתחה ל'+z.name)};
// הודעת פתיחה (מנהל)
function vOpen(){return{t:'הודעת פתיחה',s:'מנהל',h:`<div class="card"><p class="note" style="margin:0 0 6px" id="ylOpenNote">טוען את הנוסח הנוכחי…</p>
 <p class="note" style="margin:0 0 10px;color:var(--warn);font-weight:700">זו ההודעה שנשמעת בכניסה לקו. כתבו אותה במלואה, כולל הוראות התפריט (איזה מקש לאיזו שלוחה).</p>
 ${modeChips('opening')}${modeOf('opening')==='rec'?recHtml('opening'):`${field('o','נוסח הפתיחה',7)}${sendBtn('o','opening','החלף את הפתיחה…')}`}</div><div id="ylList">${window.ylBoard?ylBoard.html('opening'):''}</div>`}}
// מילון הגייה (מנהל)
function vLex(){return{t:'מילון הגייה',s:'מנהל',h:`<div class="card"><p class="note" style="margin:0 0 10px">כל שורה: <b dir="ltr">מילה=הגייה</b>. שורה שמתחילה ב-# היא הערה. למשל: <span dir="ltr">במבה=במבָּה</span>. המילון חל על כל מה שנשלח לקו, וגם על "שמע קודם".</p>
 ${field('x','המילון',10)}<p class="note" id="ylLexInfo" style="margin:0 0 10px"></p>
 <button class="btn w" data-a="ylLexSave">שמור מילון</button><div id="ylList"></div></div>
 <div class="card"><b>בדיקת הגייה</b><p class="note" style="margin:4px 0 8px">ההשמעה משתמשת במילון השמור. הקול בטלפון הוא קירוב בלבד.</p>
 <textarea id="ylTest" rows="2" placeholder="כתבו כאן מילה או משפט"></textarea><div style="margin-top:8px">${window.ypButton?ypButton('ylTest'):''}</div></div>`}}
function lexInfo(){const el=document.getElementById('ylLexInfo'),v=String(getD().x==null?'':getD().x);if(!el)return;
 let ok=0,bad=0;v.split(/\r?\n/).forEach(r=>{r=r.trim();if(!r||r[0]==='#')return;const i=r.indexOf('='),a=i<0?'':r.slice(0,i).trim(),b=i<0?'':r.slice(i+1).trim();if(a&&b&&a.length<=40&&b.length<=40)ok++;else bad++});
 el.textContent=`${ok} ערכים תקינים`+(bad?` · ${bad} שורות לא תקינות (ידולגו; כל צד עד 40 תווים)`:'');el.style.color=bad?'var(--warn)':''}
ACT.ylLexSave=async()=>{
 if(!isA()){toast(LEX_DENY);return}
 if(Y.sending)return;const d=getD(),bx=box('x'),text=String(bx?bx.value:d.x==null?(Y.st&&Y.st.r&&Y.st.r.lexicon)||'':d.x);
 if(text.length>lim().lex){toast(`המילון ארוך מדי (עד ${lim().lex} תווים)`);return}
 Y.sending=true;const b=document.querySelector('[data-a=ylLexSave]');if(b)b.disabled=true;
 try{await fsx('/yemot_lexicon/main',{method:'PATCH',body:JSON.stringify({fields:{text:{stringValue:text},updatedAt:{integerValue:String(Date.now())},updatedBy:{stringValue:String(SY.uid||'')}}})});
  if(window.ypLexicon)window.ypLexicon(text);if(Y.st&&Y.st.r)Y.st.r.lexicon=text;d.x=null;save();toast('✓ המילון נשמר. הוא חל על כל מה שיישלח מעכשיו.')}
 catch(e){toast(e&&e.offline?'אין חיבור לאינטרנט. בדקו ונסו שוב.':e&&e.code===403?(isA()?'השמירה נדחתה. בדקו שהשעה בטלפון נכונה ושהחשבון הוא של מנהל.':LEX_DENY):'שמירת המילון נכשלה. נסו שוב מאוחר יותר.')}
 finally{Y.sending=false;if(b)b.disabled=false}};
// ---------- חלון אישור (לכל שליחה) ----------
const LABELS=s=>({recipes:['שליחת מתכון לקו',`המתכון יעלה לשלוחה ${xn('recipes')} ויושמע ראשון.`],updates:['שליחת עדכון לקו',`העדכון יעלה לשלוחה ${xn('updates')} ויושמע ראשון.`],winners:['שליחת זוכה השבוע לקו',`ההודעה תעלה לשלוחה ${xn('winners')} ותושמע ראשונה. ההודעות של השבועות הקודמים נשארות בקו אחריה.`],opening:['החלפת הודעת הפתיחה','ההודעה תחליף את הפתיחה של הקו. כל מי שיתקשר ישמע אותה.']})[s];
const FIELD={recipes:'r',updates:'u',hours:'h',winners:'w',opening:'o',manual:'m'};
ACT.ylSend=el=>{const s=el.dataset.s,f=FIELD[s],d=getD(),bx=box(f),text=String(bx?bx.value:d[f]||''),L=lim();
 if(s==='manual'){cOpen({kind:'promo',slot:'promos',manual:true,heading:'שליחת מבצע ידני לקו',note:`מבצע בלי בסיס במדף. יעלה לשלוחה ${xn('promos')}.`,text,field:'m',max:L.promo,untilReq:true,until:d.mu||'',maxDays:L.promoMaxDays,untilLabel:'מתי להוריד את המבצע מהקו?',tzChoice:true,key:'man_'+(d.mk=d.mk||rand()),clear:()=>{d.m='';d.mu='';d.mk=null;save()}});return}
 if(s==='hours'){const tmp=!!d.ht;
  cOpen({kind:'item',slot:'hours',heading:'שליחת הודעה לשלוחה '+xn('hours'),note:tmp?'ההודעה תושמע עד התאריך שתבחרו (כולל), ותימחק אוטומטית בלילה שאחריו.':'ההודעה תעלה כקובץ חדש ותושמע ראשונה. ההודעות הקודמות נשארות עד שתמחקו אותן.',text,field:'h',max:L.hours,source:'typed',untilReq:tmp,until:d.hu||'',maxDays:L.tempMaxDays,untilLabel:'עד איזה תאריך להשמיע (כולל)?',untilField:'hu',clear:()=>{d.h='';save()}});return}
 if(s==='winners'&&/___/.test(text)){toast('חסרים שם המשפחה או הפרשה בנוסח');return}
 const lb=LABELS(s);
 cOpen({win:s==='winners'?wRec():null,kind:'item',slot:s,heading:lb[0],note:lb[1],text,field:f,max:L[s],source:s==='recipes'?(d.rs==='scan'?'scan':'typed'):'typed',clear:()=>{if(s==='opening')d.o=null;else d[f]='';if(s==='recipes')d.rs='typed';if(s==='winners'){d.wid=null;d.wp=null;d.wf=null;d.wEd=false;W.pick=null}save()}})};
function cBad(c){
 if(c.kind==='audio'){if(!c.b64)return'אין הקלטה'}
 else{const t=c.text.trim();if(!t)return'הנוסח ריק';if(t.length>c.max)return`הנוסח ארוך מדי (עד ${c.max} תווים)`}
 if(c.untilReq){const today=isoDay(new Date());
  if(!/^\d{4}-\d{2}-\d{2}$/.test(c.until||''))return'יש לבחור תאריך';if(c.until<today)return'התאריך כבר עבר';if(c.until>addDays(today,c.maxDays))return`אפשר עד ${c.maxDays} ימים קדימה`}
 return''}
function cOpen(c){
 c=Y.c=Object.assign({busy:false,rid:null,sig:null,withTz:false,edited:false},c);const today=isoDay(new Date());
 const body=c.kind==='audio'?`<p class="note" style="margin:0 0 8px">כך תישמע ההקלטה בקו (${fdur(c.sec)}):</p><audio controls src="${c.url}"></audio>`
  :`<label class="f"><span>הנוסח שיוקרא בקו</span><textarea id="ylCTxt" rows="6" dir="auto" data-i="ylctxt">${esc(c.text)}</textarea><span class="note" dir="ltr" id="ylCCnt" style="text-align:left;margin:4px 0 0"></span></label>${window.ypButton?`<div style="margin:0 0 12px">${ypButton('ylCTxt')}</div>`:''}`;
 const until=c.untilReq?`<label class="f"><span>${esc(c.untilLabel)}</span><input id="ylCDate" type="date" value="${esc(c.until||'')}" min="${today}" max="${addDays(today,c.maxDays)}" data-i="yldate"></label><div class="chips" style="margin:0 0 12px">${[7,14,30].filter(n=>n<=c.maxDays).map(n=>`<button type="button" class="chip" data-a="ylDays" data-v="${n}">${n} ימים</button>`).join('')}</div>`:'';
 dlg(`<h3>${esc(c.heading)}</h3><form data-f="ylform" onsubmit="return false"><p class="note" style="margin:0 0 12px">${esc(c.note)}</p>${body}${until}
 ${c.tzChoice?'<p class="note" style="margin:0 0 8px">בלי צינתוק: רק העלאה לקו. עם צינתוק: גם צינתוק לנרשמים (עולה יחידות).</p>':''}
 <p id="ylCWhy" class="note" style="color:var(--bad);font-weight:700;margin:6px 0"></p>
 <div class="row"><button type="button" class="btn grow" data-a="ylCOk" data-tz="0">אשר ושלח</button><button type="button" class="btn g grow" data-a="ylCCancel">ביטול</button></div>
 ${c.tzChoice?'<div class="row" style="margin-top:8px"><button type="button" class="btn g grow" data-a="ylCOk" data-tz="1">אשר, שלח וצנתק</button></div>':''}</form>`);
 const d=document.getElementById('dlg');
 d.addEventListener('cancel',e=>{if(Y.c&&Y.c.busy)e.preventDefault()},{once:true});
 d.addEventListener('close',()=>{if(Y.c&&!Y.c.busy)Y.c=null},{once:true});
 cDraw()}
function cDraw(){const c=Y.c,d=document.getElementById('dlg');if(!c||!d)return;
 const bad=c.busy?'':cBad(c),ok=d.querySelectorAll('[data-a=ylCOk]'),cn=d.querySelector('[data-a=ylCCancel]'),w=d.querySelector('#ylCWhy'),n=d.querySelector('#ylCCnt');
 ok.forEach(b=>{b.disabled=!!bad||c.busy;if(b.dataset.tz==='0')b.textContent=c.busy?'שולח…':'אשר ושלח'});
 if(cn)cn.disabled=c.busy;if(w){w.textContent=c.busy?'':bad;w.style.display=bad?'':'none'}
 if(n)n.textContent=c.text.length+' / '+c.max}
INP.ylctxt=el=>{const c=Y.c;if(!c)return;c.text=el.value;c.edited=true;if(c.field){getD()[c.field]=el.value;save()}cDraw()};
INP.yldate=el=>{const c=Y.c;if(!c)return;c.until=el.value;if(c.untilField){getD()[c.untilField]=el.value;save()}if(c.manual){getD().mu=el.value;save()}cRetext();cDraw()};
function cRetext(){const c=Y.c;if(c&&c.retext&&!c.edited&&c.it){c.text=promoText(c.it,c.until);const t=document.getElementById('ylCTxt');if(t)t.value=c.text}}
ACT.ylDays=el=>{const c=Y.c;if(!c||c.busy)return;c.until=addDays(isoDay(new Date()),+el.dataset.v);const i=document.getElementById('ylCDate');if(i)i.value=c.until;
 if(c.untilField){getD()[c.untilField]=c.until;save()}if(c.manual){getD().mu=c.until;save()}cRetext();cDraw()};
ACT.ylCCancel=()=>{if(Y.c&&Y.c.busy)return;Y.c=null;try{window.ypStop&&ypStop()}catch(e){}closeDlg()};
function cReq(c){ // אותו תוכן = אותו requestId בניסיון חוזר (השרת לא מעלה פעמיים); תוכן אחר = חדש
 const sig=JSON.stringify([c.kind,c.slot,c.text,c.until,c.withTz,c.b64?c.b64.length:0,c.engine||'',c.url||'']);
 if(!c.rid||c.sig!==sig){c.rid='yl'+rand();c.sig=sig}
 const text=String(c.text||'').trim();
 if(c.kind==='audio'){const au={mimeType:'audio/wav',data:c.b64};
  if(c.slot==='promos')return['sendPromoToLine',{requestId:c.rid,promoKey:'rec_'+c.rid,audio:au,until:c.until,withTzintuk:false}]; // מבצע מוקלט: תאריך חובה, בלי צינתוק
  const p={requestId:c.rid,slot:c.slot,audio:au,source:'recording'};if(c.untilReq&&c.slot==='hours')p.until=c.until;return['publishLineItem',p]}
 if(c.kind==='promo'){const p={requestId:c.rid,promoKey:c.manual?c.key:c.promo.key,text,until:c.until,withTzintuk:c.withTz===true,origin:'builder'};
  if(c.manual)p.manual=true;else p.source={size:c.promo.k,index:c.promo.i,name:c.promo.name};if(c.engine)p.engine=c.engine;return['sendPromoToLine',p]}
 const p={requestId:c.rid,slot:c.slot,text,source:c.source};if(c.untilReq&&c.slot==='hours')p.until=c.until;if(c.engine)p.engine=c.engine;return['publishLineItem',p]}
// שליחה אחת (גם שליחה חוזרת בקול הממוחשב). זמן המתנה: ההקראה בקול המשוכפל + ההעלאה לימות (השרת: עד 120 שניות)
async function cSend(c){
 const [fn,p]=cReq(c),res=await call(fn,p,130000);
  Y.c=null;try{window.ypStop&&ypStop()}catch(e){}closeDlg();
  let m=c.kind==='promo'||(c.kind==='audio'&&c.slot==='promos')?(res&&he(res.message)?res.message:res&&res.duplicate?'המבצע הזה כבר נשלח.':c.withTz&&res&&res.tzintuk==='failed'?'ההודעה עלתה לקו, אבל הצינתוק לא נשלח.':c.withTz?'✓ המבצע נשלח לקו, ונשלח צינתוק לנרשמים.':'✓ המבצע הועלה לקו, בלי צינתוק.')
   :(res&&he(res.message)?res.message:'✓ עלה לקו');
  if(res&&res.warnings&&res.warnings.includes('yemot-remove-failed'))m+=' (הסרת הקודם נכשלה)';
  if(c.win&&c.win.fid&&window.wnrSave)wnrSave(c.win,true);
  if(c.clear)c.clear();Y.st=null;Y.files=null;if(window.ylBoard&&ylBoard.invalidate)ylBoard.invalidate();toast(m);
  if(cur().v==='yl')redraw()}
ACT.ylCOk=async el=>{
 const c=Y.c;if(!c||c.busy||Y.sending||cBad(c))return; // נעילה סינכרונית: לחיצה כפולה לא עוברת
 c.busy=true;Y.sending=true;c.withTz=el.dataset.tz==='1'&&isA();cDraw();
 try{await cSend(c)}
 catch(e){c.busy=false;
  // הקול האנושי לא זמין / תקרה: לא עוברים לבד לקול הממוחשב – המשתמש בוחר. הטיוטה נשמרת בכל מקרה
  if(window.ypIsVoiceErr&&ypIsVoiceErr(e)&&window.ypChoice){Y.st=null;cVoiceChoice(c,e);return}
  const w=document.getElementById('ylCWhy'),m=errMsg(e);cDraw();if(w){w.textContent=m;w.style.display=''}toast(m)}
 finally{Y.sending=false}};
function cVoiceChoice(c,e){
 ypChoice(e,{
  onTts:async()=>{if(Y.c!==c)throw Object.assign(new Error('gone'),{userMsg:'החלון נסגר. הטיוטה נשמרה – פתחו ושלחו שוב.'});
   if(Y.sending)throw Object.assign(new Error('busy'),{userMsg:MSG.busy});
   c.engine='tts';c.busy=true;Y.sending=true;
   try{await cSend(c)}catch(err){c.busy=false;c.engine=null;err.userMsg=errMsg(err);throw err}finally{Y.sending=false}},
  onLater:()=>{if(Y.c===c)Y.c=null}})}
window.ylApi={call,errMsg,rand,isoDay,addDays,he,here,toast:m=>toast(m),isMgr:()=>isA(),extN:xn,wPr,wDay,wFam,typing}; // לשימוש yemot-board.js
})();
