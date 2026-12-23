/* 23.12.2026 (בקשת בעל הפרויקט): טקסט שכותבים לא נמחק כשהמסך מתרענן ברקע – בכל המסכים.
   הרקע: רענון ברקע (תור הרישומים של גיטי, התראות, טעינה שהסתיימה) מצייר את המסך מחדש, וכל שדה שהערך שלו לא נשמר במצב המסך התרוקן.
   1. put(h): השדה שכותבים בו עכשיו נשאר אותו אלמנט, ורק מה שמסביבו מוחלף – הסמן, המקלדת וההשלמה האוטומטית נשארים.
   2. משגיח על הדף: שדה שנכתב בו ונעלם בציור מחדש – הטקסט חוזר לאותו שדה (אותו מסך, אותו פריט), גם בחלונות ובגיליונות.
   פעולה של המשתמש (שליחה, שמירה, כפתור באותו כרטיס) מבטלת את השמירה, כך שטקסט שכבר נשלח לא חוזר. שום דבר לא נשמר במכשיר. */
(function(root){
'use strict';
const TXT=/^(text|search|tel|url|email|number|date|time|month|week|datetime-local)$/,TTL=30000,D=new Map();
const isTxt=e=>!!e&&(e.tagName==='TEXTAREA'||(e.tagName==='INPUT'&&(TXT.test(e.type)||(e.type==='password'&&!!e.form&&e.form.id==='gform'))));/* סיסמה – רק במסך הכניסה, בזיכרון בלבד */
const isPick=e=>!!e&&!e.dataset.c&&!!e.form&&(e.tagName==='SELECT'||(e.tagName==='INPUT'&&(e.type==='checkbox'||e.type==='radio')));
/* תיבות שיחה: יש להן טיוטה משלהן (sec-layout.js, groups.js) */
const own=e=>e.id==='grtx'||!!e.closest('#secForm,#gstfForm');
/* שדה שהמסך שומר בעצמו בכל אות (INP): הערך של המסך קובע תמיד – למשל חשבונית שעובד אחר שינה ונטענה מחדש. אלה שלא שומרים (סינון / חישוב בלבד) – כמו כל שדה */
const NOST=/^(admQ|saQ|ovQ|catQ|poMinS|oxCostInc|oxCostX|spPcq|spPv)$/;
const st=e=>{const k=e.dataset.i;if(!k||NOST.test(k))return false;try{return typeof INP[k]==='function'}catch(x){return false}};
const zone=e=>e.closest('#dlg')||e.closest('#sheet')||e.closest('#main')||e.closest('#gate')||null;
function zkey(z){let k=z.id;if(k==='gate')return k;try{const c=cur();k+='|'+c.v+'|'+(c.a==null?'':JSON.stringify(c.a));
  if(c.v==='wk')k+='|'+WS;
  if(c.v==='sec'){const x=root.__sec||{};k+='|'+[x.tab,x.ml&&x.ml.cur,x.wa&&x.wa.cur].join('|')}
  k+='|'+(SY.uid||'')}catch(e){}
 if(z.id==='dlg'){const h=z.querySelector('h2,h3');k+='|'+(h?h.textContent:'')}
 return k}
function fkey(e){const d=Object.keys(e.dataset).filter(k=>k!=='v').sort().map(k=>k+'='+e.dataset[k]).join(','),p=e.parentElement&&e.parentElement.closest('[data-id]'),f=e.form;
 return [e.tagName,e.type,e.id,e.getAttribute('name')||'',d,e.placeholder||'',e.getAttribute('aria-label')||'',f?(f.id||'')+'/'+(f.dataset.f||'')+'/'+(f.dataset.id||''):'',p?p.dataset.id:'',e.type==='radio'?e.value:''].join('\u0001')}
const same=(z,e,k)=>[...z.querySelectorAll(e.tagName)].filter(x=>fkey(x)===k);
function note(e){if(!e||!e.dataset||!(isTxt(e)||isPick(e))||own(e))return;const z=zone(e);if(!z)return;
 const k=fkey(e),L=same(z,e,k);D.set(e,{z:z.id,zk:zkey(z),k,i:L.indexOf(e),n:L.length,a:0,b:0,foc:0,gone:0})}
document.addEventListener('input',ev=>note(ev.target),true);
document.addEventListener('change',ev=>{const e=ev.target;if(!e||!e.dataset)return;if(e.dataset.c)D.delete(e);else if(isPick(e))note(e)},true);
/* פעולת משתמש: שליחת טופס, Enter, או כפתור. כפתור בכרטיס אחר לא נוגע בשדה שכותבים בו */
const grp=e=>e.closest('form')||e.closest('.card')||e.closest('#dlg,#sheet');
function acted(b){const g=b&&grp(b);D.forEach((r,e)=>{const eg=grp(e);if(!g||!eg||e.dataset.i||g===eg||g.contains(e)||eg.contains(b))D.delete(e)})}
document.addEventListener('submit',ev=>acted(ev.target),true);
document.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&!ev.isComposing&&ev.target&&ev.target.tagName==='INPUT')D.delete(ev.target)},true);
document.addEventListener('click',ev=>{const t=ev.target;if(!t||!t.closest||isTxt(t)||t.closest('select'))return;const b=t.closest('[data-a],button,a');if(b)acted(b)},true);
function sel(e,r){try{r.a=e.selectionStart;r.b=e.selectionEnd}catch(x){r.a=r.b=null}}
function back(){const now=Date.now();D.forEach((r,o)=>{if(o.isConnected)return;if(!r.gone)r.gone=now;
  const z=document.getElementById(r.z);if(!z||now-r.gone>TTL||zkey(z)!==r.zk){D.delete(o);return}
  const L=same(z,o,r.k);if(!L.length)return;/* עוד "טוען…" – מחכים לציור הבא */
  D.delete(o);if(L.length!==r.n)return;const e=L[r.i];if(!e||e===o)return;
  if(isTxt(e)){const v=o.value;
   if(e.value!==v&&!st(e))e.value=v}
  else if(e.tagName==='SELECT'){if([...e.options].some(x=>x.value===o.value))e.value=o.value}else e.checked=o.checked;
  note(e);
  if(r.foc&&isTxt(e)){const a=document.activeElement;if(!a||a===document.body){try{e.focus({preventScroll:true});if(r.a!=null)e.setSelectionRange(r.a,r.b)}catch(x){}}}})}
new MutationObserver(()=>{if(D.size)try{back()}catch(e){}}).observe(document.documentElement,{childList:true,subtree:true});
/* ציור #main כשכותבים בו: האלמנט עצמו נשאר. false – אין שדה בפוקוס, או שהמבנה השתנה (ואז מציירים כרגיל והטקסט חוזר ב-back) */
function put(h){const m=document.getElementById('main'),t=document.activeElement,r=t&&D.get(t);if(!m||!r||!isTxt(t)||!m.contains(t))return false;
 r.foc=1;sel(t,r);if(zkey(m)!==r.zk)return false;
 const tp=document.createElement('template');tp.innerHTML=h;const L=same(tp.content,t,r.k);if(L.length!==r.n)return false;const n=L[r.i];if(!n)return false;
 const path=(e,top)=>{const a=[];for(;e&&e!==top;e=e.parentNode)a.push(e);return a},A=path(t,m),B=path(n,tp.content);
 if(A.length!==B.length||A.some((e,i)=>e.tagName!==B[i].tagName))return false;
 const nv=n.value;
 A.forEach((o,i)=>{const w=B[i];
  if(o===t){o.readOnly=n.readOnly;o.disabled=n.disabled}
  else{[...o.attributes].forEach(a=>{if(!w.hasAttribute(a.name))o.removeAttribute(a.name)});[...w.attributes].forEach(a=>{if(o.getAttribute(a.name)!==a.value)o.setAttribute(a.name,a.value)})}
  while(o.previousSibling)o.previousSibling.remove();while(o.nextSibling)o.nextSibling.remove();
  while(w.parentNode.firstChild!==w)o.before(w.parentNode.firstChild);while(w.nextSibling)o.parentNode.appendChild(w.nextSibling)});
 if(st(t)&&nv!==t.value)t.value=nv;
 r.foc=0;return true}
root.TypKeep={put,n:()=>D.size};
})(window);
