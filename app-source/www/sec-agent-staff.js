/* גיטי כסוכנת כללית – שלב 8 (גיטי לעובדים, 3.12.2026). נטען מ-secretary.js (שורת טעינה בסוף הקובץ), אחרי ש-window.__sec קיים.
   (חלק ב': כרטיסי פעולה k:'act' – אותו כרטיס של sec-agent-act.js; לעובד השרת מציע רק cust / ordC / prc / open, בלי "לבד".)
   1. לעובד (isW): כפתור צף "גיטי" ומסך משלו בתוך V.sec – הסכמה (נוסח של עובדים, מהשרת) ואותו צ'אט כמו אצל מנהל, בלי מסכי כספים, הגדרות או לשוניות.
      מוצג רק כשהשרת מחזיר staff:true ב-secState (הדגל agent + המתג "גיטי לעובדים" דלוקים לו). כשהמתג כבוי – אין כפתור ואין מסך.
      בדיקת המצב בשרת: לכל היותר פעם ב-12 שעות לכל עובד (נשמר במכשיר רק "דלוק/כבוי" ומתי נבדק – בלי תוכן), ורק כשתוספת המזכירה פעילה בעסק.
   2. למנהל, בהגדרות המזכירה (בשרשור ל-window.__secPermSetH, כמו sec-agent.js): מתג "גיטי לעובדים" (כבוי כברירת מחדל) וטבלת ניצול לכל עובד
      (שם, הודעות ועלות בחודש – בלי תוכן). מוצג רק כש-secState החזיר stf (גיטי החדשה דלוקה למנהל).
   כל ההרשאות נאכפות בשרת (functions/secretary.js + lib/sec-agent-staff.js). עיצוב: רק מחלקות קיימות (.card .btn .chip .secmsg .secin .note). */
(function(root){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const X=root.__sec;if(!X)return;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(typeof SY!=='undefined'&&SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return root.fnCall(n,d)};
const msg=e=>e&&e.message||'הפעולה נכשלה. נסו שוב.';
const re=()=>{try{if(cur().v==='sec'&&!(typeof typing==='function'&&typing()))rerender()}catch(e){}};
const G=root.__secStf={st:null,key:'',busy:0,sending:0,ld:0,err:'',use:null,useLd:0};
const LS='lp-gstf',RECHECK=12*3600e3;
const keyNow=()=>(typeof SY!=='undefined'&&SY&&SY.bizId||'')+'|'+(typeof SY!=='undefined'&&SY&&SY.uid||'');
const featOn=()=>{try{const b=SY&&SY.biz;return !!(b&&b.features&&b.features.secretary===true)&&bzF('secretary')}catch(e){return false}};
const elig=()=>{try{return featOn()&&isW()}catch(e){return false}};
const on=()=>!!(elig()&&G.st&&G.st.staff===true&&G.key===keyNow());
const cache=()=>{try{const c=JSON.parse(localStorage.getItem(LS)||'null');return c&&c.k===keyNow()?c:null}catch(e){return null}};
const setCache=v=>{try{localStorage.setItem(LS,JSON.stringify({k:keyNow(),on:!!v,at:Date.now()}))}catch(e){}};

/* ---------- 1. עובד ---------- */
async function check(force){
 if(!elig()){if(G.st){G.st=null;fab()}return}
 const k=keyNow();if(G.key!==k){G.key=k;G.st=null;X.msgs=[];G.ld=0}
 if(G.busy)return;
 const c=cache();if(!force&&c&&!c.on&&Date.now()-c.at<RECHECK)return;/* כבוי לאחרונה – בלי קריאה לשרת עד הבדיקה הבאה */
 if(!force&&G.st&&c&&Date.now()-c.at<RECHECK)return;
 G.busy=1;
 try{const r=await fnCall('secState',{});G.st=r&&r.staff===true?r:null;setCache(!!G.st)}
 catch(e){G.st=null;setCache(false)}
 finally{G.busy=0;fab();re()}}
function fab(){
 let b=document.getElementById('secfabw');
 let show=false;try{show=on()&&cur().v!=='sec'}catch(e){}
 if(show)document.body.classList.add('secfab-on');
 if(!show){if(b)b.remove();return}
 if(!b){b=document.createElement('button');b.id='secfabw';b.type='button';b.className='secfab';b.dataset.a='gstfOpen';b.setAttribute('aria-label','גיטי');b.title='גיטי';
  b.innerHTML='<span>גיטי</span>';document.body.appendChild(b);if(typeof fabDrag==='function')fabDrag(b,'secw')}}
{const r0=root.render;if(typeof r0==='function')root.render=function(){const r=r0.apply(this,arguments);try{if(isW())check(false);fab()}catch(e){}return r}}
ACT.gstfOpen=()=>{go('sec')};

function consentH(S){const c=S.consent||{};
 return `<form class="card" data-f="gstfConsF"><h3 style="margin-top:0">${esc(c.title||'תנאי שימוש')}</h3><ul class="secterms">${(c.items||[]).map(t=>`<li>${esc(t)}</li>`).join('')}</ul>
 <label class="chip" style="min-height:44px;margin-top:6px;width:100%;justify-content:flex-start"><input type="checkbox" name="ok" value="1"> ${esc(c.ok||'קראתי ואני מסכים/ה')}</label>
 <input type="hidden" name="ver" value="${esc(c.ver||'')}"><button class="btn w" style="margin-top:10px;min-height:44px">אישור והמשך</button>
 <p class="note" style="margin:8px 0 0">בלי אישור אי אפשר להשתמש בגיטי. האישור נשמר עם התאריך ומזהה הנוסח.</p></form>`}
FRM.gstfConsF=async f=>{const x=fd(f),b=f.querySelector('button');if(x.ok!=='1')return toast('צריך לסמן אישור');b.disabled=true;
 try{await fnCall('secConsent',{ver:x.ver,ok:true});await check(true);toast('נשמר. תודה!')}catch(e){b.disabled=false;toast(msg(e));if(e&&e.reason==='bad-consent-ver')check(true)}};

const SX_MAX=20000,ATT_OK=/^[A-Za-z0-9_-]{8,80}$/;
const md=t=>esc(t).replace(/\*\*([^*\n]+?)\*\*/g,'<b>$1</b>').replace(/\[(\d{1,2})\]/g,'<sup>$1</sup>');
function bub(m){
 if(m.role!=='a')return `<div class="secmsg u">${esc(String(m.text||''))}</div>`;
 const cards=(m.cards||[]).map(c=>c&&c.k==='mem'&&root.__secMem?root.__secMem.cardH(c,m.id):c&&c.k==='job'&&root.__secJob?root.__secJob.cardH(c,m.id):c&&c.k==='act'&&root.__secAct?root.__secAct.cardH(c,m.id):'').join('');/* act – כרטיס פעולה (sec-agent-act.js): אצל עובד תמיד כרטיס רגיל, "בוצע" רק אחרי שמירה בטופס */
 const files=(Array.isArray(m.files)?m.files:[]).filter(f=>f&&ATT_OK.test(String(f.id||''))).slice(0,10).map(f=>`<div class="card" style="margin:6px 0 0;padding:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span aria-hidden="true">📄</span><bdi dir="auto" style="flex:1;min-width:0;overflow-wrap:anywhere">${esc(f.fn||'קובץ')}</bdi><button type="button" class="chip" style="min-height:44px" data-a="secAtt" data-id="${esc(f.id)}" data-fn="${esc(f.fn||'')}">הצגה</button></div>`).join('');
 const sx=(Array.isArray(m.sx)?m.sx:[]).filter(h=>typeof h==='string'&&h&&h.length<=SX_MAX).slice(0,3).map(h=>`<iframe class="secsx" title="הצעות חיפוש ב-Google" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" srcdoc="${esc('<!doctype html><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;background:transparent}</style>'+h)}"></iframe>`).join('');
 const src=(m.src||[]).map((s,k)=>`<li><b>${k+1}.</b> לפי ${esc(s.l||'')}${s.at&&typeof fmtAt==='function'?', נכון ל-'+esc(fmtAt(s.at)):''}</li>`).join('');
 return `<div class="secmsg a">${md(String(m.text||''))}${cards}${files}${sx}${src?`<details class="secsrc"><summary>מקורות (${(m.src||[]).length})</summary><ol style="margin:4px 0;padding-inline-start:18px;list-style:none">${src}</ol></details>`:''}</div>`}
async function loadChat(){if(G.ld)return;G.ld=1;
 try{const r=await fnCall('secChatLoad',{limit:20});X.msgs=Array.isArray(r&&r.msgs)?r.msgs:[];G.err=''}catch(e){G.err=msg(e);G.ld=0}finally{re()}}
function chatH(S){
 if(!G.ld)loadChat();
 const L=X.msgs||[];
 const body=(L.length?L.map(bub).join(''):`<div class="secmsg a">שלום! אני גיטי. אפשר לשאול אותי כל שאלה כללית, לבקש עזרה בכתיבה וניסוח, לחפש באינטרנט, ולשאול איך עושים משהו באפליקציה. אין לי גישה לכספים, לשכר ולנתונים של עובדים אחרים.</div>`)+(G.err?`<p class="note">${esc(G.err)}</p>`:'');
 const busy=G.sending?`<div class="secmsg a sectyp" id="secWait" role="status" aria-live="polite"><span class="sectypt">כותבת</span><span class="sectypd" aria-hidden="true"><i></i><i></i><i></i></span></div>`:'';
 return (root.__secJob?root.__secJob.barH():'')+`<div id="secChat">${body}${busy}</div>
 <form data-f="gstfAskF" id="gstfForm" style="margin-top:10px"><textarea class="secin" name="q" maxlength="2000" placeholder="כתבו שאלה…" aria-label="שאלה לגיטי">${esc(G.draft||'')}</textarea>
 <div class="row" style="margin-top:8px"><button class="btn grow" style="min-height:44px"${G.sending?' disabled':''}>שליחה</button></div></form>
 <p class="note" style="margin:6px 0 0">עד ${esc(String(S.rate||30))} הודעות בשעה. גיטי עלולה לטעות – לפני החלטה חשובה כדאי לבדוק עם המנהל. מנהל העסק לא רואה את תוכן השיחה; מנהל המערכת יכול לקרוא אותה לצורך תמיכה.</p>`}
FRM.gstfAskF=async f=>{const q=String(fd(f).q||'').trim();if(!q||G.sending)return;
 X.msgs=X.msgs||[];X.msgs.push({role:'u',text:q,t:Date.now()});G.sending=1;G.draft='';rerender();
 try{const r=await fnCall('secChat',{text:q});X.msgs.push({role:'a',id:r.id||'',text:r.reply,src:r.src||[],cards:r.cards||[],files:r.files||[],sx:Array.isArray(r.sx)?r.sx:[],t:Date.now()})}
 catch(e){X.msgs.push({role:'a',text:msg(e),t:Date.now()});if(e&&e.reason==='rate-limit')G.draft=q;if(e&&(e.reason==='not-manager'||e.reason==='staff-disabled')){G.st=null;setCache(false)}}
 finally{G.sending=0;rerender();try{const c=document.getElementById('secChat');if(c&&c.lastElementChild)c.lastElementChild.scrollIntoView({block:'end'})}catch(e){}}};

{const v0=V.sec;V.sec=function(){
 try{
  if(on()){const T='גיטי',S=G.st;/* רק כשהשרת אישר (staff:true). אחרת – בדיוק המסך הקיים */
   if(!S.consented)return {t:T,h:consentH(S)};
   return {t:T,h:chatH(S)};
  }
  hookSet();
 }catch(e){}
 return v0.apply(this,arguments)}}

/* ---------- 2. מנהל: מתג "גיטי לעובדים" וניצול לכל עובד ---------- */
function setH(){const S=X.st;if(!S||!S.stf)return '';const st=S.stf;
 const U=G.use;
 const rows=U&&Array.isArray(U.items)?(U.items.length?U.items.map(i=>`<div class="secli" style="display:flex;gap:8px;align-items:center"><b style="flex:1;min-width:0">${esc(i.name||'עובד')}</b><small><bdi dir="ltr">${esc(String(i.n))}</bdi> הודעות</small><small><bdi dir="ltr">$${esc(Number(i.usd||0).toFixed(2))}</bdi></small></div>`).join(''):'<p class="note" style="margin:6px 0 0">אין עדיין שימוש של עובדים החודש.</p>'):U&&U.err?`<p class="note" style="margin:6px 0 0">${esc(U.err)}</p>`:'';
 return `<div class="card" id="gstfSet" style="margin-top:8px"><b>גיטי לעובדים</b>
 <p class="note" style="margin:4px 0">עובדים פעילים יוכלו לשאול את גיטי שאלות כלליות, לכתוב ולחפש, ולקבל רק מה שמותר להם באפליקציה – בלי כספים, שכר ונתונים של עובדים אחרים. עד 30 הודעות בשעה לעובד; העלות נספרת בתקרה של העסק. את תוכן השיחות שלהם לא רואים – רק ניצול.</p>
 <label class="chip" style="min-height:44px;width:100%;justify-content:flex-start"><input type="checkbox" data-c="gstfTg"${st.on?' checked':''}${st.edit&&!G.tgBusy?'':' disabled'}> גיטי לעובדים – ${st.on?'פעיל':'כבוי'}</label>
 ${st.edit?`<button class="chip" style="min-height:44px;margin-top:6px" data-a="gstfUse"${G.useLd?' disabled':''}>${U?'רענון הניצול':'ניצול לפי עובד (החודש)'}</button>${rows}`:''}</div>`}/* תיקון סבב 1: הניצול – רק למנהל בלי הגבלת סניפים (edit), כמו בשרת */
function hookSet(){const p0=root.__secPermSetH;if(p0&&p0.__gstf)return;
 const f=()=>{let h='';try{h=typeof p0==='function'?p0():''}catch(e){}let m='';try{m=setH()}catch(e){}return h+m};f.__gstf=1;root.__secPermSetH=f}
hookSet();
if(typeof CHG!=="undefined")CHG.gstfTg=async el=>{const S=X.st;if(!S||!S.stf||G.tgBusy)return;const v=!!el.checked;G.tgBusy=1;
 try{const r=await fnCall('secPrefs',{op:'stfOn',on:v});S.stf.on=!!(r&&r.stf);toast(S.stf.on?'✓ גיטי לעובדים פעילה':'✓ גיטי לעובדים כבויה')}catch(e){toast(msg(e))}finally{G.tgBusy=0;re()}};
ACT.gstfUse=async()=>{if(G.useLd)return;G.useLd=1;re();
 try{const r=await fnCall('secPrefs',{op:'stfUse'});G.use={items:Array.isArray(r&&r.items)?r.items:[]}}catch(e){G.use={err:msg(e)}}finally{G.useLd=0;re()}};
})(window);
