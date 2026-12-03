/* גיטי כסוכנת כללית – שלב 6 (משימות ברקע, 3.12.2026). נטען אחרי ש-window.__sec קיים (החיבור ל-secretary.js – בסבב 6-ב).
   1. כרטיס "להמשיך ברקע?" בשיחה (k:'job', מהכלי proposeJob): המטרה והשלבים, "התחילי" → secPrefs op:'jobStart' (השרת לוקח את המטרה, השלבים והכלים
      מהכרטיס השמור בהודעה, לא מהמכשיר; לחיצה כפולה – משימה אחת), "בטל" → op:'jobNo'. המצב נשמר בכרטיס בשרת (jst).
   2. שורת סטטוס בצ'אט למשימה פעילה: "גיטי עובדת על זה ברקע…" + "עצרי" (op:'jobCancel', עם חלון אישור). הרשימה – op:'jobList' (רק של המשתמש המחובר).
   הכול מוצג רק כש-jobList מחזיר on:true (הדגל agent דלוק למשתמש). שום דבר לא נשמר במכשיר. עיצוב: רק מחלקות קיימות.
   ממשק לחיבור: window.__secJob.cardH(c, mid) – בתוך cardH של secretary.js; window.__secJob.barH() – מעל השיחה. */
(function(root){
'use strict';
if(typeof ACT==='undefined')return;
const X=root.__sec;if(!X)return;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(typeof SY!=='undefined'&&SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return root.fnCall(n,d)};
const re=()=>{try{if(cur().v==='sec'&&!(typeof typing==='function'&&typing()))rerender()}catch(e){}};
const msg=e=>e&&e.message||'הפעולה נכשלה. נסו שוב.';
const J=root.__secJobS={list:null,ld:0,at:0,busy:{}};
const RELOAD_MS=120000;/* רענון שורת הסטטוס לכל היותר פעם בשתי דקות (בלי סקר ברקע) */

/* ---------- 1. כרטיס "להמשיך ברקע?" ---------- */
const allJob=id=>(X.msgs||[]).concat(X.pc&&X.pc.L||[]).flatMap(m=>m.cards||[]).filter(c=>c&&c.k==='job'&&c.id===id);
const setSt=(id,st)=>{allJob(id).forEach(c=>{c.jst=st;c.busy=0});re()};
const stepsH=c=>(Array.isArray(c.steps)?c.steps:[]).slice(0,8).map(s=>`<li>${esc(String(s||''))}</li>`).join('');
function cardH(c,mid){const id=esc(c.id||''),m=esc(mid||'');
 if(c.jst==='start')return `<div class="card secdone" style="margin:6px 0 0;padding:8px" data-card="${id}" data-st="start"><b>גיטי עובדת על זה ברקע</b> <small class="note">${esc(c.goal||'')}</small><small class="note" style="display:block">כשתסיים – תופיע כאן הודעה ותישלח התראה. אפשר לעצור בשורה שמעל השיחה.</small></div>`;
 if(c.jst==='no')return `<div class="card secdone" style="margin:6px 0 0;padding:8px" data-card="${id}" data-st="no"><b>לא התחילה</b> <small class="note">${esc(c.goal||'')}</small></div>`;
 return `<div class="card" style="margin:6px 0 0;padding:8px" data-card="${id}"><b>להמשיך ברקע?</b><p style="margin:4px 0">${esc(c.goal||'')}</p>${stepsH(c)?`<ol style="margin:4px 0;padding-inline-start:20px">${stepsH(c)}</ol>`:''}<p class="note" style="margin:4px 0">גיטי תעבוד על זה לבד ותשלח הודעה כשתסיים. רק בדיקה, ניתוח ומסמכים – כל פעולה תגיע ככרטיס לאישור שלך. נספר בתקרת השימוש.</p><div class="secrow"><button class="chip" style="min-height:44px" data-a="secJobGo" data-id="${id}" data-mid="${m}"${c.busy?' disabled':''}>התחילי</button><button class="chip" style="min-height:44px" data-a="secJobNo" data-id="${id}" data-mid="${m}"${c.busy?' disabled':''}>בטל</button></div></div>`}
async function decide(el,op){const id=el.dataset.id,mid=el.dataset.mid;if(!id||!mid)return;const L=allJob(id);if(L.some(c=>c.busy||c.jst))return;/* הגנה מלחיצה כפולה */
 L.forEach(c=>c.busy=1);re();
 try{const r=await fnCall('secPrefs',{op,mid,id});
  if(r&&r.full){L.forEach(c=>c.busy=0);re();toast(r.note||'כבר יש משימות פעילות');return}
  if(op==='jobStart')J.list=null;/* לפני הרינדור – כדי ששורת הסטטוס תיטען מחדש */
  setSt(id,r&&r.st==='no'?'no':'start');if(op==='jobStart'){toast(r&&r.already?'✓ כבר התחילה':'✓ גיטי התחילה לעבוד ברקע')}}
 catch(e){L.forEach(c=>c.busy=0);if(e&&e.reason==='not-pending')setSt(id,'no');else{re();toast(msg(e))}}}
ACT.secJobGo=el=>decide(el,'jobStart');
ACT.secJobNo=el=>decide(el,'jobNo');

/* ---------- 2. שורת סטטוס ---------- */
async function load(){if(J.ld)return;J.ld=1;J.at=Date.now();try{const r=await fnCall('secPrefs',{op:'jobList'});J.list=r&&r.on===true?{on:true,items:Array.isArray(r.items)?r.items:[]}:{on:false}}catch(e){J.list={err:1}}finally{J.ld=0;re()}}
function barH(){
 if(!J.list||(Date.now()-J.at>RELOAD_MS&&J.list.on)){load();if(!J.list)return ''}
 const L=J.list;if(L.on!==true)return '';
 const act=(L.items||[]).filter(i=>i.state==='queued'||i.state==='run');if(!act.length)return '';
 return act.map(i=>`<div class="card" style="margin:6px 0;padding:8px" data-jobbar="${esc(i.id)}"><b>גיטי עובדת על זה ברקע…</b><p class="note" style="margin:4px 0">${esc(i.goal||'')}</p><button class="chip" style="min-height:44px" data-a="secJobStop" data-id="${esc(i.id)}"${J.busy[i.id]?' disabled':''}>עצרי</button></div>`).join('')}
ACT.secJobStop=el=>{const id=el.dataset.id;if(!id||J.busy[id])return;ask('לעצור את המשימה? מה שגיטי כבר בדקה לא יישמר',async()=>{J.busy[id]=1;re();
 try{await fnCall('secPrefs',{op:'jobCancel',id});if(J.list&&J.list.items)J.list.items=J.list.items.map(i=>i.id===id?Object.assign({},i,{state:'cancel'}):i);toast('✓ המשימה נעצרה')}
 catch(e){toast(msg(e))}finally{delete J.busy[id];re()}},'כן, לעצור')};
root.__secJob={cardH,barH};
})(window);
