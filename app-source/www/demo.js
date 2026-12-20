/* עסק הדגמה (שלב 5ב, 20.12.2026; החלטות 32–34) – בצד האפליקציה, למנהל־על בלבד. קובץ עצמאי, נטען אחרי index.html.
   1. V.sa (רשימת העסקים של מנהל־על): כפתור "עסק הדגמה" → V.demo: מצב (נוצר / מתי אופס), "אפס עכשיו" (demoApi reset – מוחק רק את נתוני עסק ההדגמה ומזין מחדש),
      "כניסה לעסק ההדגמה". האיפוס הלילי רץ בשרת. העסק לא נראה לאף אחד אחר (כללי Firestore + לא ברשימות של עסקים אחרים).
   2. בתוך עסק ההדגמה (SY.bizId==='demo-shop'): כרטיס בראש הבית "עסק הדגמה – נתונים לדוגמה" עם "טען נתוני הדגמה" (שחזור מהגיבוי בענן של העסק, ACT.bkCloudRestore הקיים).
      נתוני ההדגמה נשמרים בגיבוי בענן של עסק ההדגמה בפורמט של האפליקציה; המכשיר טוען אותם בלחיצה (אחרי איפוס – ללחוץ שוב).
   העסק לא שולח הודעות/מיילים/ווצאפ אמיתיים (נחסם בשרת). משתמש ב: V, ACT, ADM, SY, fnCall, esc, toast, ask, rerender, cur, ico. */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined')return;
const ID='demo-shop';
const SUP=()=>{try{return typeof ADM!=='undefined'&&!!ADM.sa}catch(e){return false}};
const X={st:null,busy:0,err:''};
const dt=t=>{try{return new Date(t).toLocaleString('he-IL')}catch(e){return''}};
async function load(){if(X.busy)return;X.busy=1;try{X.st=await fnCall('demoApi',{op:'status'});X.err=''}catch(e){X.err=e.message||'שגיאה'}finally{X.busy=0}try{if(cur().v==='demo')rerender()}catch(e){}}
V.demo=()=>{const T='עסק הדגמה';if(!SUP())return{t:T,h:'<div class="empty">אין הרשאה</div>'};
 if(!X.st){if(!X.err)load();return{t:T,h:X.err?`<div class="card"><p>${esc(X.err)}</p><button class="btn g" data-a="demoRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 const s=X.st;
 return{t:T,s:'להצגה ללקוחות',h:`<div class="card"><p style="margin-top:0">חנות קטנה עם 3 עובדים, נתוני דוגמה כלליים בלבד – בלי שום נתון אמיתי. רק את/ה רואה אותה.</p>
  <p class="note">מצב: <b>${s.taken?'המזהה תפוס בעסק אחר – לא נוגעים בו':s.exists?'פעיל':'עוד לא נוצר'}</b>${s.resetAt?' · אופס לאחרונה: '+esc(dt(s.resetAt)):''}</p>
  <p class="note">מתאפס אוטומטית כל לילה (3:00). לא שולח הודעות, מיילים או ווצאפ אמיתיים.</p>
  ${s.taken?'':`<button class="btn w" style="min-height:48px" data-a="demoReset"${X.busy?' disabled':''}>${s.exists?'אפס עכשיו':'צור את עסק ההדגמה'}</button>`}
  ${s.exists?`<button class="btn g w" style="min-height:48px;margin-top:8px" data-a="admEnter" data-id="${ID}">כניסה לעסק ההדגמה</button><p class="note">אחרי הכניסה, בבית לוחצים "טען נתוני הדגמה".</p>`:''}</div>`}};
ACT.demoRe=()=>{X.st=null;X.err='';rerender()};
ACT.demoReset=el=>{if(!SUP())return;ask('לאפס את עסק ההדגמה? נמחקים רק נתוני ההדגמה, ומוזנים נתוני דוגמה חדשים.',async()=>{el.disabled=true;X.busy=1;
 try{await fnCall('demoApi',{op:'reset'});toast('עסק ההדגמה אופס');X.st=null}catch(e){toast(e.message||'האיפוס נכשל')}finally{X.busy=0;rerender()}},'כן, אפס')};
{const s0=V.sa;if(s0)V.sa=function(){const r=s0.apply(this,arguments);try{if(r&&r.h&&SUP()&&r.h.includes('data-a="admNew"')&&!r.h.includes('data-v="demo"'))
 r.h=r.h.replace('<button class="btn w" data-a="admNew">',()=>'<button class="btn g w" data-a="go" data-v="demo" style="margin-bottom:8px">עסק הדגמה</button><button class="btn w" data-a="admNew">')}catch(e){}return r}}
/* בתוך עסק ההדגמה: כרטיס בבית */
{const h0=V.home;if(h0)V.home=function(){const r=h0.apply(this,arguments);try{if(SY&&SY.bizId===ID&&r&&typeof r.h==='string'&&!r.h.includes('id="demoBan"'))
 r.h=`<div class="card" id="demoBan" style="border-color:var(--acc)"><b>עסק הדגמה – נתוני דוגמה</b><p class="note" style="margin:4px 0 8px">הנתונים כאן מומצאים ומתאפסים כל לילה. לא נשלחות הודעות אמיתיות.</p><button class="btn w" style="min-height:48px" data-a="bkCloudRestore">טען נתוני הדגמה</button></div>`+r.h}catch(e){}return r}}
})();
