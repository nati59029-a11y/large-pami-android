/* POS:M1 – קופה, חיפוש וצירוף לקוח לעגלה (ש1; אפיון ב ס12, ג 3.1). המועדון והכרטיס המלא – גל 3 (pos-club.js).
   PosCust.pick(ctx) → Promise: לקוח {id,name,phone,biz,limit,bal} או null.
   8.12.2026 ("לכבוד"): שם לחשבונית בלי כרטיס → {once:true,name} (בלי id; השרת מקבל custName רק כשאין כרטיס). רק קריאה דרך PosData.searchCust.
   16.12.2026: ctx.mode – 'club' (כפתור "חבר מועדון": רק חיפוש כרטיס) / 'once' (כפתור "לכבוד": רק שם לחשבונית). בלי mode – שניהם, כמו קודם. */
(function(root){
'use strict';
if(typeof document==='undefined')return;
const U=()=>root.PosUI;
function pick(ctx){const{E,fmt}=U();return new Promise(res=>{
 const R=U().UI.root||document.body,w=document.createElement('div');w.className='pos-modal';w.setAttribute('role','dialog');w.setAttribute('aria-modal','true');w.setAttribute('aria-label','בחירת לקוח');R.append(w);U().UI.stack.push(w);
 const done=v=>{if(!w.isConnected)return;w.remove();U().UI.stack=U().UI.stack.filter(x=>x!==w);res(v)};w._close=()=>done(null);let L=[],tok=0;
 const md=ctx&&ctx.mode,club=md!=='once',onceOn=md!=='club'&&U().cap('custName'),cur=ctx&&ctx.cur;
 w.innerHTML=`<div class="pos-card"><div class="pos-sh"><h2>${md==='club'?'חבר מועדון':md==='once'?'לכבוד':'לקוח'}</h2><button class="pos-ib" data-pa="x" aria-label="סגירה">✕</button></div>
  ${club?`<label class="pos-f"><span>שם או טלפון</span><input id="custQ" data-autof autocomplete="off" aria-label="חיפוש לקוח לפי שם או טלפון"></label>
  <div class="pos-rl" id="custL" aria-live="polite"></div>`:''}
  ${onceOn?`<div class="pos-once"><label class="pos-f"><span>שם לחשבונית (בלי כרטיס)</span><input id="custOnce" maxlength="80" autocomplete="off"${club?'':' data-autof'} value="${cur&&cur.once?E(cur.name):''}" aria-label="שם לחשבונית בלי כרטיס לקוח"></label><button class="pos-b g" data-pa="once">לכבוד</button></div>`:md==='once'?'<p class="pos-note">שם לחשבונית בלי כרטיס ("לכבוד") – יופעל אחרי עדכון השרת.</p>':md==='club'?'':'<p class="pos-note">שם לחשבונית בלי כרטיס ("לכבוד") – יופעל אחרי עדכון השרת.</p>'}${cur?'<button class="pos-b g w" data-pa="none">הסרת הלקוח מהעגלה</button>':''}</div>`;
 const list=()=>{const cl=w.querySelector('#custL');if(!cl)return;cl.innerHTML=L.length?L.map((c,i)=>`<button class="pos-kv pos-pick" data-pa="c" data-i="${i}" aria-label="${E(c.name)} ${E(c.phone)}"><span>${E(c.name)} <small dir="ltr">${E(c.phone)}${c.biz?' · עסקי':''}</small></span>${c.limit?`<small>הקפה: פנוי ${fmt(c.limit-(c.bal||0))}</small>`:''}</button>`).join(''):'<div class="pos-empty">הקלידו שם או טלפון</div>'};
 w.addEventListener('input',async ev=>{if(ev.target.id!=='custQ')return;const t=++tok,q=ev.target.value;const r=await root.PosData.searchCust(q);if(t===tok){L=r||[];list()}});
 w.addEventListener('click',ev=>{const b=ev.target.closest('[data-pa]');if(!b||!w.contains(b))return;if(b.dataset.pa==='x')return done(null);if(b.dataset.pa==='none')return done(false);if(b.dataset.pa==='c')done(L[+b.dataset.i]);if(b.dataset.pa==='once')once()});
 w.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&ev.target.id==='custOnce'){ev.preventDefault();once()}});
 /* שם בלבד: בלי תווי בקרה, רווחים מכווצים, עד 80 תווים (כמו בשרת) */
 function once(){if(!U().cap('custName'))return;const n=String(w.querySelector('#custOnce').value||'').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,80).replace(/[\ud800-\udbff]$/,'').trim();/* בלי חצי אמוג'י בסוף */if(!n){U().toast('הקלידו שם לחשבונית','bad');return}done({once:true,name:n})}
 list();const f=w.querySelector('[data-autof]');if(f)try{f.focus({preventScroll:true})}catch(e){}})}
root.PosCust={pick};
})(typeof window!=='undefined'?window:globalThis);
