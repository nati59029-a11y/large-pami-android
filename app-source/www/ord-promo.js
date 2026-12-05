/* ORD:PROMO – מבצעי הקופה בהזמנה חדשה (5.12.2026). קובץ עצמאי, נטען אחרי orders-staff.js, ord-search.js, ai-assist.js ו-ord-promo-calc.js.
   רק ללקוח פרטי (לא עסקי). המבצעים הפעילים – ordPromos (שרת). החישוב – OrdPromo.calc מעל PosPromo (אותו קוד של הקופה ושל השרת).
   שורה במבצע: it.pr = { id, n, op } (op – המחיר בלי מבצע, כולל מחיר אישי), והמחיר בשורה = מחיר המבצע. מחיר אישי נמוך יותר – גובר.
   מחיר שהוקלד ידנית – בלי מבצע. הסכום מתעדכן בזמן ההקלדה; המחיר הסופי נקבע בשרת (createOrder / updateOrder).
   התראות במסך: "הוסף עוד N וקבל…" (מבצע כמות), ו"במבצע עכשיו" למוצר שהלקוח קונה בדרך כלל (מההמלצות של העוזר) – עם כפתור הוספה (oxAdd הקיים). */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined'||typeof OrdPromo==='undefined')return;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const on=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders')&&(isA()||!!(SY&&SY.sa)||wp('ord'));
const ils=x=>'₪'+(Math.round((+x||0)*100)/100).toLocaleString('he-IL',{maximumFractionDigits:2});
const PR={L:null,at:0,ld:0};
function load(){if(PR.ld||(PR.L&&Date.now()-PR.at<6e5)||!on())return;PR.ld=1;fnCall('ordPromos',{}).then(d=>{PR.L=d&&Array.isArray(d.L)?d.L:[];PR.at=Date.now()}).catch(()=>{PR.L=PR.L||[];PR.at=Date.now()}).finally(()=>{PR.ld=0;if(cur().v==='oxNew')rerender()})}
const priv=D=>!!D&&D.wholesale!==true;
const prodOf=pid=>((window.__ox&&window.__ox.P)||[]).find(p=>p.id===pid);
const brP=(p,br)=>p&&p.bp&&typeof p.bp==='object'&&typeof p.bp[br]==='number'?p.bp[br]:(p&&typeof p.price==='number'?p.price:0);
const ctx=D=>({at:Date.now(),br:D.br||'_'});
window.__opOn=(p,D)=>!!(p&&PR.L&&PR.L.length&&priv(D||(window.__ox&&window.__ox.draft))&&OrdPromo.has(p.id,PR.L,ctx(D||{})));
// מחשב מחדש את מחירי המבצע בטיוטה. מחזיר true אם משהו השתנה
function run(D){if(!D||!Array.isArray(D.items))return false;let ch=false;
 const back=it=>{if(it.pr){it.price=String(it.pr.op);delete it.pr;ch=true}};
 if(!priv(D)||!PR.L||!PR.L.length){D.items.forEach(back);return ch}
 const L=D.items.map(it=>{const el=!!(it.pid&&!it.gk&&(it.auto||it.pr));const p=el?prodOf(it.pid):null;
  return{pid:it.pid,cat:p&&p.cat,qty:+String(it.qty).replace(',','.')||0,base:el?brP(p,D.br):(+it.price||0),def:it.pr?+it.pr.op:(+it.price||0),elig:el&&!!p}});
 const R=OrdPromo.calc(L,PR.L,ctx(D));
 D.items.forEach((it,i)=>{if(!L[i].elig)return;const r=R[i];
  if(r){if(!it.pr||it.pr.id!==r.id||+it.price!==r.unit){it.pr={id:r.id,n:r.n,op:L[i].def};it.price=String(r.unit);ch=true}}else back(it)});
 return ch}
function decorate(){const D=window.__ox&&window.__ox.draft,box=document.getElementById('oxlines');if(!D||!box)return;
 [...box.children].forEach((c,i)=>{const o=c.querySelector('[data-oxpr]');if(o)o.remove();const it=D.items[i];if(!it||!it.pr)return;
  const d=document.createElement('div');d.className='note';d.setAttribute('data-oxpr','1');d.innerHTML=`<span class="tag">מבצע: ${esc(it.pr.n)}</span> <s>${ils(it.pr.op)}</s> → <b>${ils(it.price)}</b>`;
  const b=c.querySelector('b');if(b&&b.parentNode===c)b.after(d);else c.prepend(d)})}
function alerts(D){if(!priv(D)||!PR.L||!PR.L.length)return'';const out=[];
 for(const it of D.items){if(!it.pid||it.gk)continue;const q=+String(it.qty).replace(',','.')||0;const x=OrdPromo.near(it.pid,q,PR.L,ctx(D));const p=prodOf(it.pid);
  if(x)out.push(`<div class="note">🎁 ${esc(p?p.name:'')}: הוסף עוד ${x.need} וקבל ${esc(x.txt)} (${esc(x.n)})</div>`)}
 const cr=typeof window.__aiaCR==='function'?window.__aiaCR():null;
 if(cr&&D.custId&&Array.isArray(cr.L))for(const r of cr.L){if(D.items.some(it=>it.pid===r.pid)||!OrdPromo.has(r.pid,PR.L,ctx(D)))continue;
  out.push(`<div class="row" style="justify-content:space-between;align-items:center;gap:6px"><span class="note">במבצע עכשיו: <b>${esc(r.n)}</b> (הלקוח קונה בדרך כלל)</span><button type="button" class="btn g s" data-a="oxAdd" data-id="${esc(r.pid)}">הוסף</button></div>`)}
 return out.length?`<div class="card" style="border-inline-start:4px solid #e0a800">${out.join('')}</div>`:''}
{const f=V.oxNew;if(f)V.oxNew=()=>{const D=window.__ox&&window.__ox.draft;try{if(on()){load();if(D)run(D)}}catch(e){}
 const r=f();try{if(r&&r.h&&D&&on()){const a=alerts(D);if(a){const k='<div id="oxlines">';r.h=r.h.includes(k)?r.h.replace(k,a+k):r.h}setTimeout(decorate,0)}}catch(e){}return r}}
{const f=INP.oxLn;if(f)INP.oxLn=el=>{const D=window.__ox&&window.__ox.draft,it=D&&D.items[+el.dataset.n];if(it&&el.dataset.k==='price'&&it.pr)delete it.pr;f(el);
 try{if(!D||!on()||!['qty','price'].includes(el.dataset.k))return;if(run(D)){const k=el.dataset.k,n=el.dataset.n,pos=el.selectionStart;if(typeof window.__oxRedraw==='function')window.__oxRedraw();
  const e2=document.querySelector(`[data-i="oxLn"][data-k="${k}"][data-n="${n}"]`);if(e2){e2.focus();try{e2.setSelectionRange(pos,pos)}catch(x){}}}
  decorate()}catch(e){}}}
})();
