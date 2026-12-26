/* עובד חדש = גם קוד לשעון הנוכחות (27.12.2026, בקשת בעל העסק). רק מנהל; בעסק עם "קופה" (שם נמצא השעון) ובמבנה החדש. אחרת – הכול כמו קודם.
   מסך "עובדים": טופס אחד – שם + 4 ספרות (חובה). מנהל־על: באותו טופס גם "כניסה לאפליקציה" (מייל, טלפון, דרגה – addStaff). מנהל העסק – בלי כניסה לאפליקציה.
   גם הוספת כרטיס בקטגוריית עובדים (V.cat ובחלון ＋) מבקשת קוד: empCodeF(c) בתבניות של index.html.
   כרטיסי המשכורות נשמרים במכשיר המנהל. עובד שמנהל־העל הוסיף מחכה בשרת (empnew), והמכשיר של המנהל קולט אותו (empPend), מפרסם ומאשר (empGot). השעון עובד לו מיד.
   שרת: posAuth op empAdd / empLink / empPend / empGot. */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined'||typeof FRM==='undefined')return;
const call=(n,d)=>fnCall(n,Object.assign(SY.sa&&SY.bizId?{bizId:SY.bizId}:{},d));
const on=()=>{try{return isA()&&bzB()&&bzF('pos')&&!SY.mg}catch(e){return false}};
const C4=/^[0-9]{4}$/,cats=()=>(S.cats||[]).filter(c=>c&&c.beh==='emp'&&!c.off&&!c.hid);
const say=e=>toast(e&&e.message||'הפעולה נכשלה');
const codeF=()=>'<label class="f"><span>קוד לשעון נוכחות (4 ספרות, אפשר כמו בכספית)</span><input name="ecode" type="text" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" dir="ltr" autocomplete="off" required></label>';
window.empCodeF=c=>on()&&c&&c.beh==='emp'?codeF():'';
/* מנהל: קודם השרת (קוד תפוס / בלי רשת → כלום לא נוצר), ואז הכרטיס במכשיר והפרסום */
async function add(name,code,catId){
 if(SY.sa)return(await call('posAuth',{op:'empAdd',name,code})).card;
 const old=S.subs.find(x=>x.cat===catId&&x.name===name),id=old?old.id:uid();
 await call('posAuth',{op:'empAdd',name,code,card:id});
 const now=subById(id);if(now)now.off=false;else S.subs.push({id,cat:catId,name});save();
 pubCfg().then(()=>call('posAuth',{op:'empGot',ids:[id]})).catch(()=>{});return id}
/* ---------- כרטיס חדש בקטגוריית עובדים ---------- */
{const o=FRM.newSub;FRM.newSub=function(f){const c=cat(f.dataset.cat);if(!on()||!c||c.beh!=='emp'||!f.elements.ecode)return o.apply(this,arguments);
 const name=s_(f.elements.name.value),code=s_(f.elements.ecode.value);if(!name)return;if(!C4.test(code))return toast('הקוד: 4 ספרות בדיוק');if(S.subs.find(x=>x.cat===c.id&&x.name===name&&!x.off))return toast('כבר יש כרטיס בשם הזה');
 const b=f.querySelector('button');b.disabled=true;return add(name,code,c.id).then(()=>{rerender();toast('העובד '+name+' נוסף עם קוד לשעון')}).catch(e=>{b.disabled=false;say(e)})}}
{const o=FRM.subnew;FRM.subnew=function(f){const c=A&&cat(A.cat),a=arguments,me=this;if(!on()||!c||c.beh!=='emp'||!f.elements.ecode)return o.apply(me,a);
 const name=s_(f.elements.name.value),code=s_(f.elements.ecode.value);if(!name)return;if(S.subs.find(x=>x.cat===c.id&&x.name===name&&!x.off))return o.apply(me,a);if(!C4.test(code))return toast('הקוד: 4 ספרות בדיוק');
 const b=f.querySelector('button');b.disabled=true;return add(name,code,c.id).then(()=>o.apply(me,a)).catch(e=>{b.disabled=false;say(e)})}}
/* ---------- מסך "עובדים" ---------- */
const appF=(x,req)=>`${fld('מייל העובד','email',x.email||'','email',(req?'required ':'')+'dir="ltr" autocomplete="off"')}${fld('טלפון העובד','phone',x.phone||'','tel',(req?'required ':'')+'dir="ltr" autocomplete="off"')}<label class="f"><span>דרגה</span><select name="rank"><option value="">בלי דרגה (ההרשאות הרגילות)</option>${(ADM.ranks||[]).map(r=>`<option value="${esc(r.id)}"${r.id===x.rank?' selected':''}>${esc(r.name)}</option>`).join('')}</select></label><p class="note">נשלח לעובד מייל לקביעת סיסמה.</p>`;
const form=()=>{const L=cats();return`<form class="card" data-f="empNew"><h3 style="margin-top:0">עובד חדש</h3>${fld('שם העובד','name','','text','required maxlength="60" autocomplete="off"')}${codeF()}${!SY.sa&&L.length>1?`<label class="f"><span>רשימת המשכורות</span><select name="cat">${L.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>`:''}${SY.sa?`<label class="cb" style="min-height:44px"><input type="checkbox" name="app" value="1" data-c="empAppT"> לתת לעובד גם כניסה לאפליקציה</label><div data-empapp hidden>${appF({},0)}</div>`:''}<button class="btn w">הוספת עובד</button>${SY.sa?'':'<p class="note">העובד יוכל להחתים עם הקוד מכל מכשיר שמחובר לאפליקציה. כניסה אישית לאפליקציה מוסיף מנהל המערכת.</p>'}</form><button type="button" class="btn g w" style="min-height:48px;margin-bottom:12px" data-a="go" data-v="posStaff">קודי שעון לעובדים</button>`};
CHG.empAppT=el=>{const d=el.form.querySelector('[data-empapp]');d.hidden=!el.checked;['email','phone'].forEach(k=>{el.form.elements[k].required=el.checked})};
{const o=V.staff;if(o)V.staff=function(){const r=o.apply(this,arguments);try{if(on()&&r&&typeof r.h==='string'){if(SY.sa)r.h=r.h.replace(/<form class="card" data-f="admStaffAdd">[\s\S]*?<\/form>/,()=>form());else r.h=r.h.replace('<p class="note">הוספת עובדים ושינוי הרשאות – דרך מנהל המערכת.</p>',()=>form())}}catch(e){}return r}}
const appBad=x=>!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email)?'כתובת המייל לא תקינה':!/^[0-9+\-\s()]{9,20}$/.test(x.phone)?'מספר הטלפון לא תקין':'';
const appRd=f=>({email:s_(f.elements.email.value),phone:s_(f.elements.phone.value),rank:f.elements.rank.value});
async function openApp(card,name,x){const r=await fnCall('addStaff',Object.assign({bizId:SY.bizId,email:x.email,name,phone:x.phone},x.rank?{rank:x.rank}:{}));try{await call('posAuth',{op:'empLink',card,uid:r.uid})}catch(e){toast('הכניסה נפתחה, אבל הקישור לכרטיס העובד לא נשמר: '+(e&&e.message||''))}ADM.staff=null;return r}
function appDlg(card,name,x,err){dlg(`<h3>כניסה לאפליקציה: ${esc(name)}</h3>${err?`<p role="alert" style="color:var(--bad)">${esc(err)}</p>`:''}<form data-f="empAppF" data-id="${esc(card)}" data-n="${esc(name)}">${appF(x||{},1)}<div class="row"><button class="btn grow">הוספה ושליחת הזמנה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)}
ACT.empApp=async el=>{if(!SY.sa||!on())return;const{id,n}=el.dataset;if(!ADM.staff&&!ADM.sbusy)try{await admStaffLoad()}catch(e){}appDlg(id,n||'')};
FRM.empAppF=async f=>{if(!SY.sa)return;const x=appRd(f),bad=appBad(x);if(bad)return toast(bad);const b=f.querySelector('button');b.disabled=true;let r;try{r=await openApp(f.dataset.id,f.dataset.n,x)}catch(e){b.disabled=false;return say(e)}closeDlg();try{if(window.PosShift&&PosShift.staffRe)PosShift.staffRe()}catch(e){}rerender();await admMailSend(r&&r.email,'נוספה לעובד כניסה לאפליקציה',1)};
FRM.empNew=async f=>{if(!on())return;const E=f.elements,name=s_(E.name.value),code=s_(E.ecode.value),ap=SY.sa&&E.app.checked,x=ap?appRd(f):null;
 if(!name||name.length>60)return toast('שם העובד: עד 60 תווים');if(!C4.test(code))return toast('הקוד: 4 ספרות בדיוק');if(ap){const e=appBad(x);if(e)return toast(e)}
 const cid=SY.sa?'':E.cat?E.cat.value:(cats()[0]||{}).id;if(!SY.sa){if(!cid)return toast('אין רשימת משכורות. מוסיפים קודם קטגוריה מסוג עובדים');if(S.subs.find(s=>s.cat===cid&&s.name===name&&!s.off))return toast('כבר יש עובד בשם הזה')}
 const b=f.querySelector('button.btn');b.disabled=true;let id;try{id=await add(name,code,cid)}catch(e){b.disabled=false;return say(e)}
 f.reset();try{if(window.PosShift&&PosShift.staffRe)PosShift.staffRe()}catch(e){}
 if(!ap){rerender();return toast('העובד '+name+' נוסף עם קוד לשעון')}
 let r;try{r=await openApp(id,name,x)}catch(e){rerender();return appDlg(id,name,x,'העובד והקוד נשמרו, אבל הכניסה לאפליקציה לא נפתחה: '+(e&&e.message||'שגיאה'))}
 rerender();await admMailSend(r&&r.email,'העובד נוסף עם קוד לשעון',1)};
/* ---------- מכשיר המנהל: קליטת עובדים שמנהל־העל הוסיף ---------- */
let pAt=0,pP=null;
window.empPend=function(f){if(!on()||SY.sa||(typeof bzSus==='function'&&bzSus()))return Promise.resolve();if(pP)return pP;if(!f&&Date.now()-pAt<6e5)return Promise.resolve();pAt=Date.now();
 pP=(async()=>{const L=(await call('posAuth',{op:'empPend'})).list||[];if(!L.length)return;const c0=cats()[0];let n=0,ch=0;const got=[];
  for(const x of L){let s=subById(x.id);if(!s){if(!c0||!x.name)continue;s={id:x.id,cat:c0.id,name:String(x.name).slice(0,60)};S.subs.push(s);n++;ch=1}
   if(x.uid&&!S.subs.some(z=>(z.ext&&z.ext.suid===x.uid)||(z.pay&&z.pay.uid===x.uid))){s.ext=Object.assign({},s.ext||{},{suid:x.uid});ch=1}got.push(x.id)}
  if(ch)save();if(got.length){await pubCfg();await call('posAuth',{op:'empGot',ids:got})}if(n){toast(n===1?'נקלט עובד חדש ברשימת המשכורות':'נקלטו '+n+' עובדים חדשים ברשימת המשכורות');try{if(!document.querySelector('#dlg[open]')&&!/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||''))rerender()}catch(e){}}})().finally(()=>{pP=null});return pP};
const tick=()=>{try{window.empPend().catch(()=>{})}catch(e){}};setTimeout(tick,5000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});
})();
