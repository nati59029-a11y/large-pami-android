/* 19.12.2026 (שלב 1, החלטת בעל המוצר 19): "תוספות" – בעל העסק מדליק ומכבה לבד תוספות סטנדרטיות.
   רק בעסק במבנה b (לארג' פעמי במצב legacy – לא מוצג), רק למנהל העסק (או מנהל־על בתוך העסק). השרת (setOwnFeatures) בודק שוב,
   ומקבל רק את הרשימה הסגורה OWN. שאר התוספות מוצגות "בתשלום – לבקשה", בלי מתג. מסך חדש בקובץ נפרד – בלי שורות חדשות ב-index.html. */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined')return;
const OWN=[['clock','שעון נוכחות לעובדים'],['suppliers','ספקים וחשבוניות ספק'],['tasks','משימות לעובדים'],['cashClose','סגירת קופה והפקדות'],['orders','הזמנות'],['groups','קבוצות התכתבות'],['shelf','מחירים ומבצעים למדף'],['scan','זיהוי חכם (סריקת מסמכים)'],['showHs','חוסרים'],['showAct','יומן שימוש בעובדים'],['showEnt','יומן הכנסות והוצאות']];
const OWNK=OWN.map(x=>x[0]);
const HIDE=['requests'];/* כלי פנימי של לארג' פעמי – לא מוצג בעסק אחר */
const ok=()=>{try{return typeof isA==='function'&&isA()&&!SY.mg&&typeof bzB==='function'&&bzB()}catch(e){return false}};/* bzB() = עסק במבנה b (לארג' פעמי במצב legacy – false) */
const isOn=k=>/^show/.test(k)?!(typeof bzOff==='function'&&bzOff(k)):typeof bzF==='function'&&bzF(k);
const paid=()=>{const L=[];try{(typeof ADM_FT!=='undefined'?ADM_FT:[]).forEach(([k,l])=>{if(!OWNK.includes(k)&&!HIDE.includes(k)&&k!=='ordCard')L.push([k,l])});(typeof ADM_HD!=='undefined'?ADM_HD:[]).forEach(([k,l])=>{if(!OWNK.includes(k))L.push([k,l])})}catch(e){}return L};
const f0=V.settings;
if(f0)V.settings=function(){const r=f0.apply(this,arguments);try{if(r&&r.h&&ok()){const b=`<div class="sec"><h3>תוספות</h3></div><button class="opt" data-a="go" data-v="bzAdd"><span>תוספות<small>הפעלה וכיבוי של כלים בעסק</small></span>${ico('chev')}</button>`,m='<div class="sec"><h3>נתונים</h3></div>';r.h=r.h.includes(m)?r.h.replace(m,b+m):r.h+b}}catch(e){}return r};
V.bzAdd=()=>{const T='תוספות';if(!ok())return{t:T,h:'<div class="empty">המסך הזה זמין למנהל העסק בלבד</div>'};
 const sw=OWN.map(([k,l])=>{const on=isOn(k);return`<div class="li" style="cursor:default" data-own="${k}"><div class="m"><b>${esc(l)}</b></div><button class="chip ${on?'on':''}" data-a="bzAddT" data-k="${k}" aria-pressed="${on}">${on?'פעיל':'כבוי'}</button></div>`}).join('');
 const pd=paid().map(([k,l])=>{const on=isOn(k);return`<div class="li" style="cursor:default" data-paid="${k}"><div class="m"><b>${esc(l)}</b><small>${on?'פעיל בעסק':'בתשלום – לבקשה · פנה למנהל המערכת'}</small></div>${on?'<span class="tag t3">פעיל</span>':''}</div>`}).join('');
 return{t:T,s:'כלים בעסק',h:`<p class="note">תוספות שאפשר להדליק ולכבות לבד. כיבוי רק מסתיר את המסך – שום נתון לא נמחק, ואפשר להחזיר בכל רגע.</p>${sw}<div class="sec"><h3>בתשלום – לבקשה</h3></div><p class="note">את התוספות האלה מפעיל מנהל המערכת. לבקשה – פנה למנהל המערכת.</p>${pd}`}};
ACT.bzAddT=async el=>{const k=el.dataset.k;if(!ok()||!OWNK.includes(k))return;const on=!isOn(k);el.disabled=true;
 try{const r=await fnCall('setOwnFeatures',{features:{[k]:on}}),F=r&&r.features&&typeof r.features==='object'?r.features:{[k]:on},B=SY.biz||(SY.biz={});B.features=B.features||{};B.off=B.off||{};
  for(const x of OWNK){if(!(x in F))continue;if(/^show/.test(x)){if(F[x]===false)B.off[x]=true;else delete B.off[x]}else if(F[x]===true)B.features[x]=true;else delete B.features[x]}
  toast(on?'התוספת הופעלה':'התוספת כובתה')}catch(e){toast(e.message||'השמירה נכשלה')}finally{el.disabled=false;if(cur().v==='bzAdd')rerender()}};
})();
