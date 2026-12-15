/* תמחור חשבונית – מוצר אחד בכל פעם, עם צילום השורה (15.12.2026, בקשת בעל העסק). נטען אחרי pricing.js.
   החלטות: ברירת המחדל – מוצר אחד בכל פעם ("מוצר 3 מתוך 12", "הקודם" / "סיימתי – הבא"), וכפתור "הצג את כל השורות" לרשימה המלאה.
   "הבא" – רק אחרי שהשורה תקינה (אותה בדיקה כמו בסיום, PI.lineChk). למעלה: חיתוך של השורה מצילום החשבונית לפי bx = [עמוד, למעלה, למטה]
   (0–1000, מהזיהוי). חשבונית שנסרקה לפני השינוי (בלי bx) – כל הצילום בקטן; לחיצה פותחת אותו בגדול עם הגדלה (ACT.piImgV).
   הצילום נטען פעם אחת לכל חשבונית: מהענן (pinv/{id}/p/{k}) או מהקובץ במכשיר (PI.img); PDF – העמודים מצוירים (LP_PDF). */
(function(){
'use strict';
const PI=window.PI;
if(!PI||typeof V==='undefined'||typeof ACT==='undefined'||typeof PI.lineX!=='function')return;
/* הבחירה האחרונה (מוצר אחד / כל השורות) נזכרת במכשיר */
const PK='lp-pione',pref=()=>{try{return localStorage.getItem(PK)==='all'}catch(x){return false}};
const st=e=>e.one||(e.one={i:0,all:pref()});
PI.oneOn=e=>!!e&&!st(e).all;
const nOf=e=>e.L.length;
PI.oneBar=e=>`<button type="button" class="btn g s w" style="margin:0 0 8px" data-a="piOneAll" data-v="0">מוצר אחד בכל פעם</button>`;
PI.oneH=e=>{const s=st(e),n=nOf(e);if(s.i>=n)s.i=n-1;if(s.i<0)s.i=0;const i=s.i,dis=e.lost?' disabled':'';
 setTimeout(()=>fill(e,i),0);
 return`<div class="card" style="padding:8px"><div class="row" style="justify-content:space-between;align-items:center;gap:6px"><b>מוצר ${i+1} מתוך ${n}</b><button type="button" class="lkb" data-a="piOneAll" data-v="1">הצג את כל השורות</button></div>
 <div id="piOneImg" style="margin-top:6px;min-height:24px">${cachedH(e,i)||'<small class="sm">טוען צילום…</small>'}</div></div>`
 +PI.lineX(e,i)
 +`<div class="row" style="gap:8px;margin:8px 0">${i>0?`<button type="button" class="btn g" style="flex:1" data-a="piOneP"${dis}>→ הקודם</button>`:''}${i<n-1?`<button type="button" class="btn" style="flex:2" data-a="piOneN"${dis}>סיימתי – הבא ←</button>`:''}</div>`
 +(i===n-1?'<p class="note" style="text-align:center">זה המוצר האחרון. בדקו ולחצו "סיום ושמירה".</p>':'')};
const top=()=>{try{window.scrollTo(0,0);const m=document.getElementById('main');if(m)m.scrollTop=0}catch(x){}};
const go=i=>{const e=PI.ed();if(!e||!e.L)return;st(e).i=i;rerender();top()};
PI.oneGo=i=>{const e=PI.ed();if(e&&PI.oneOn(e))go(i)};
ACT.piOneN=()=>{const e=PI.ed();if(!e||!e.L||e.lost)return;if(document.querySelector('.pil input.bad'))return toast('יש שדה עם ערך לא תקין (מסומן באדום)');const i=st(e).i,m=PI.lineChk(i);if(m)return toast(m);PI.save();go(Math.min(nOf(e)-1,i+1))};
ACT.piOneP=()=>{const e=PI.ed();if(!e||!e.L)return;PI.save();go(Math.max(0,st(e).i-1))};
ACT.piOneRe=()=>{const e=PI.ed();if(e)fill(e,st(e).i)};
ACT.piOneAll=el=>{const e=PI.ed();if(!e)return;st(e).all=el.dataset.v==='1';try{localStorage.setItem(PK,st(e).all?'all':'one')}catch(x){}rerender();if(!st(e).all)top();else setTimeout(()=>{const b=document.getElementById('pil'+st(e).i);if(b)try{b.scrollIntoView({block:'start'})}catch(x){}},50)};

/* ---------- הצילום ---------- */
let IMG={id:null,p:null,c:{},du:''};
async function rawOf(e){const r=await raw0(e);if(IMG.id===e.id)IMG.du=r;return r}
async function raw0(e){const id=e.id,np=+(e.inv&&e.inv.np)||0;
 if(np>0){let du='';for(let k=0;k<np;k++){const c=await fsx('/pinv/'+id+'/p/'+k);du+=gv(c,'data')}return du}
 const f=PI.img(id);if(f&&typeof fget==='function')return await fget(f);return''}
async function pagesOf(e){const du=await rawOf(e);if(!du)return[];
 let L=[du];if(du.startsWith('PAGES:')){try{L=JSON.parse(du.slice(6))}catch(x){L=[]}}
 const out=[];for(const u of L){if(typeof u!=='string')continue;
  if(u.startsWith('data:application/pdf')){if(window.LP_PDF){const r=await LP_PDF.pages(u,{max:8,maxW:1400});out.push(...r.pages)}}
  else if(u.startsWith('data:image/'))out.push(u)}
 return out}
/* כישלון (למשל בלי רשת) לא נשמר – בכניסה הבאה למוצר מנסים שוב */
const pages=e=>{if(IMG.id!==e.id){IMG={id:e.id,p:null,c:{},du:''}}if(!IMG.p){const q=IMG.p=pagesOf(e);q.catch(()=>{if(IMG.p===q)IMG.p=null})}return IMG.p};
const cropH=u=>`<img src="${u}" alt="השורה בחשבונית" style="display:block;width:100%;border-radius:8px;background:#fff"><button type="button" class="lkb" data-a="piImgV">לכל הצילום</button>`;
const cachedH=(e,i)=>{const l=e.L[i];if(IMG.id!==e.id||!l||!Array.isArray(l.bx))return'';const u=IMG.c[l.bx.join(',')];return u?cropH(u):''};
/* "לכל הצילום" / הגדלה: מהצילום שכבר נטען, בלי להוריד שוב */
const v0=ACT.piImgV;ACT.piImgV=function(){const e=PI.ed();if(e&&IMG.id===e.id&&IMG.du&&typeof viewImg==='function')return viewImg('','Invoice_'+e.id,IMG.du);return v0&&v0.apply(this,arguments)};
const load=u=>new Promise((res,rej)=>{const m=new Image();m.onload=()=>res(m);m.onerror=rej;m.src=u});
async function crop(u,y0,y1){const m=await load(u),H=m.naturalHeight,W=m.naturalWidth,pad=Math.max(6,(y1-y0)*.35);
 const sy=Math.max(0,Math.floor((y0-pad)/1000*H)),ey=Math.min(H,Math.ceil((y1+pad)/1000*H)),h=ey-sy;if(h<4)return'';
 const sc=Math.min(1,1000/W),c=document.createElement('canvas');c.width=Math.round(W*sc);c.height=Math.round(h*sc);
 c.getContext('2d').drawImage(m,0,sy,W,h,0,0,c.width,c.height);const r=c.toDataURL('image/jpeg',.9);c.width=c.height=0;return r}
async function fill(e,i){const box=document.getElementById('piOneImg');if(!box)return;const l=e.L[i];
 let P=[],bad=false;try{P=await pages(e)}catch(x){bad=true}
 if(PI.ed()!==e||st(e).i!==i)return;const b=document.getElementById('piOneImg');if(!b)return;
 if(bad){b.innerHTML='<small class="sm">טעינת הצילום נכשלה – נסו שוב</small> <button type="button" class="lkb" data-a="piOneRe">נסה שוב</button>';return}
 if(!P.length){b.innerHTML='<small class="sm">אין צילום לחשבונית הזו</small>';return}
 const bx=l&&Array.isArray(l.bx)?l.bx:null;
 if(bx&&P[bx[0]]){const k=bx.join(',');let u=IMG.c[k];if(u===undefined){try{u=await crop(P[bx[0]],bx[1],bx[2])}catch(x){u=''}IMG.c[k]=u}
  if(PI.ed()!==e||st(e).i!==i)return;const b2=document.getElementById('piOneImg');if(!b2)return;
  if(u){if(!b2.querySelector('img[alt="השורה בחשבונית"]'))b2.innerHTML=cropH(u);return}}
 /* בלי מיקום (חשבונית ישנה): כל הצילום בקטן, לחיצה – בגדול עם הגדלה */
 b.innerHTML=`<button type="button" data-a="piImgV" style="display:block;width:100%;padding:0;border:0;background:none" aria-label="פתיחת הצילום בגדול">${P.slice(0,4).map(u=>`<img src="${u}" alt="צילום החשבונית" style="display:block;width:100%;max-height:260px;object-fit:contain;background:#fff;border-radius:8px;margin-bottom:4px">`).join('')}</button><small class="sm">לחצו על הצילום כדי להגדיל</small>`}
})();
