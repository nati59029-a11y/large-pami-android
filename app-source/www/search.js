/* חיפוש כללי מהבית (שלב 4ב, 20.12.2026). סמל זכוכית מגדלת בכותרת מסך הבית ליד ההגדרות; לחיצה פותחת שדה חיפוש במסך מלא.
   מחפש רק בנתונים שכבר נטענו במכשיר (S.tx, S.subs, S.cats, TK.L) ובמסכים של "עוד" – בלי קריאות שרת. המחרוזות המנורמלות נשמרות במטמון לפי רשומה.
   נורמליזציה: בלי ניקוד, בלי רווחים, פסיקים, גרשיים ומקפים; מספרים גם עם פסיקים. כמה מילים – כולן צריכות להופיע.
   הרשאות כמו המסכים עצמם: הכנסות (incR), הוצאות (wpE='all'), ספקים (sup), משכורות (sal), הזמנות (ord); תוספת כבויה / פעולה מוסתרת – לא מופיעה.
   פתיחה – רק בפונקציות הקיימות: txDlg, go('card'/'cat'), ACT.tkGoIt, ופעולות "עוד". אין מסכים חדשים. משתמש ב: S, V, ACT, NAV, cur, go, txDlg, esc, ils, dfmt, ico, isA, isW, wp, wpE, bzF, bzB, SY, TK, tkVis. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const SHOW=8,MAXN=50,DEB=200;
const ST={q:'',open:0,t:0,ex:{},scr:null,sig:''};
const RT=/[\u0591-\u05C7\s,'"`\u05F3\u05F4\u2019\u201C\u201D\-_.\u20AA\u200E\u200F]/;const RM=new RegExp(RT.source,'g');
const norm=s=>String(s==null?'':s).toLowerCase().replace(RM,'');
const tryB=(f,d)=>{try{return f()}catch(e){return d}};
const live=()=>!!(typeof SY!=='undefined'&&SY&&!SY.mg&&(isA()||isW()));
const CI=()=>tryB(()=>!isW()||wp('incR'),false),CE=()=>tryB(()=>!isW()||wpE()==='all',false),CS=()=>tryB(()=>isA()||wp('sup'),false),CP=()=>tryB(()=>isA()||wp('sal'),false);
const nh=new WeakMap();
const hay=(t,sn,cn)=>{const raw=[t.desc,t.note,t.inv,t.amt,sn,cn,t.date].join('|'),c=nh.get(t);if(c&&c.r===raw)return c.n;const n=norm(raw)+'|'+norm(t.amt!=null?Math.abs(+t.amt||0).toFixed(2):'');nh.set(t,{r:raw,n});return n};
const toks=q=>String(q||'').split(/\s+/).map(norm).filter(Boolean);
const has=(h,T)=>T.every(x=>h.includes(x));
/* הדגשה: מחזיר HTML של הטקסט המקורי עם <mark> על ההתאמות (לפי הצורה המנורמלת) */
function hl(text,T){text=String(text==null?'':text);if(!T.length||!text)return esc(text);
 let n='';const ix=[];for(let i=0;i<text.length;i++){const c=text[i];if(RT.test(c))continue;const l=c.toLowerCase();for(let k=0;k<l.length;k++){n+=l[k];ix.push(i)}}
 const R=[];for(const t of T){const p=n.indexOf(t);if(p>=0)R.push([ix[p],ix[p+t.length-1]+1])}
 if(!R.length)return esc(text);R.sort((a,b)=>a[0]-b[0]);const M=[];for(const r of R){const l=M[M.length-1];if(l&&r[0]<=l[1])l[1]=Math.max(l[1],r[1]);else M.push(r.slice())}
 let o='',p=0;for(const [a,b] of M){o+=esc(text.slice(p,a))+'<mark>'+esc(text.slice(a,b))+'</mark>';p=b}return o+esc(text.slice(p))}
/* מסכים ופעולות: מה ש"עוד" מציג למשתמש הזה (כבר מסונן לפי הרשאות ותוספות) + כמה מסכים שאינם ב"עוד" */
function screens(){const L=[],seen={};const add=(a,v,t,sm)=>{const k=a+'|'+(v||'');if(seen[k]||!t)return;seen[k]=1;L.push({a,v:v||'',t,sm:sm||'',n:norm(t+' '+(sm||''))})};
 tryB(()=>{if(!isA())return;const r=V.more();const d=document.createElement('div');d.innerHTML=r&&r.h||'';d.querySelectorAll('.opt[data-a]').forEach(b=>{const s=b.querySelector('span'),sm=s&&s.querySelector('small'),t=s?[...s.childNodes].filter(x=>x.nodeType===3).map(x=>x.textContent).join(''):'';add(b.dataset.a,b.dataset.v,t.trim(),sm?sm.textContent:'')})});
 const on=tryB(()=>bzB()&&!SY.mg,false);
 if(isA()){add('go','inc','הכנסות','סיכום וכל ההכנסות');add('go','exp','הוצאות','סיכום וכל ההוצאות');add('go','todo','לטיפול','מה שממתין לך');
  if(tryB(()=>bzF('tasks'),false))add('go','tk','משימות','משימות לעובדים');
  if(on&&tryB(()=>bzF('clock'),false)&&typeof V.clk==='function')add('go','clk','שעון נוכחות','מי בעבודה, דוח חודשי והגדרות');
  if(tryB(()=>typeof admStaffOk==='function'&&admStaffOk(),false))add('go','staff','עובדים','משתמשים והרשאות')}
 else if(isW()){if(on&&tryB(()=>bzF('clock'),false)&&typeof V.clkMy==='function')add('go','clkMy','שעון נוכחות','הדיווחים שלי');
  if(tryB(()=>ordOn()&&wp('ord'),false))add('ordGo','','הזמנות אתר','מוצרים והזמנות')}
 return L}
function search(q){const T=toks(q),G=[];if(!T.length||T.join('').length<2)return G;
 const ci=CI(),ce=CE(),cs=CS(),cp=CP();
 const sc=(ST.scr||[]).filter(x=>has(x.n,T));if(sc.length)G.push({k:'scr',h:'מסכים ופעולות',L:sc.map(x=>({ti:x.t,sm:x.sm,d:{gs:'scr',a:x.a,v:x.v}}))});
 const cats=S.cats||[],cm={};cats.forEach(c=>{cm[c.id]=c});const sm={};(S.subs||[]).forEach(s=>{sm[s.id]=s});
 const okC=c=>c&&(c.beh==='emp'?cp:c.kind==='inc'?ci:ce);
 const sup=[],emp=[],cat=[];
 for(const s of (S.subs||[])){if(s.off||!has(norm(s.name),T))continue;const c=cm[s.cat];if(!c||!okC(c))continue;
  if(c.beh==='emp'){emp.push({ti:s.name,sm:c.name,d:{gs:'card',id:s.id}})}else if(c.kind!=='inc'&&cs)sup.push({ti:s.name,sm:c.name,d:{gs:'card',id:s.id}})}
 for(const c of cats){if(c.hid||!has(norm(c.name),T)||!okC(c))continue;cat.push({ti:c.name,sm:c.kind==='inc'?'קטגוריית הכנסה':'קטגוריית הוצאה',d:{gs:'cat',id:c.id}})}
 const ex=[],inc=[];
 for(const t of (S.tx||[])){if(t.x)continue;const c=cm[t.cat];if(!c)continue;const isI=t.t==='inc'||c.kind==='inc';if(isI?!ci:!ce)continue;if(c.beh==='emp'&&!cp)continue;if(c.beh==='sup'&&!cs&&!isI)continue;
  const s=t.sub?sm[t.sub]:null,sn=s?s.name:'';if(!has(hay(t,sn,c.name),T))continue;
  const r={ti:sn||t.desc||c.name,sm:[t.desc&&sn?t.desc:'',c.name!==(sn||t.desc)?c.name:'',t.inv?'מס׳ '+t.inv:''].filter(Boolean).join(' · '),dt:t.date||'',am:t.amt,d:{gs:'tx',id:t.id}};(isI?inc:ex).push(r)}
 const byD=(a,b)=>String(b.dt).localeCompare(String(a.dt));ex.sort(byD);inc.sort(byD);
 if(sup.length)G.push({k:'sup',h:'ספקים',L:sup});if(emp.length)G.push({k:'emp',h:'עובדים',L:emp});if(cat.length)G.push({k:'cat',h:'קטגוריות',L:cat});
 if(ex.length)G.push({k:'exp',h:'הוצאות',L:ex});if(inc.length)G.push({k:'inc',h:'הכנסות',L:inc});
 tryB(()=>{if(!bzF('tasks')||typeof TK==='undefined'||!TK.L||typeof tkVis!=='function')return;const tk=tkVis().filter(t=>has(norm(t.txt),T)).map(t=>({ti:String(t.txt||'').slice(0,80),sm:t.st==='done'?'בוצעה':'משימה',d:{gs:'tk',id:t.id}}));if(tk.length)G.push({k:'tk',h:'משימות',L:tk})});
 return G}
const rowH=(r,T)=>`<button class="opt" data-gs="${esc(r.d.gs)}"${r.d.id!=null?` data-id="${esc(r.d.id)}"`:''}${r.d.a?` data-a="${esc(r.d.a)}"`:''}${r.d.v!=null&&r.d.gs==='scr'?` data-v="${esc(r.d.v)}"`:''}><span>${hl(r.ti,T)}<small>${(r.dt?'<bdi dir="ltr">'+esc(typeof dfmt==='function'?dfmt(r.dt):r.dt)+'</bdi>':'')+(r.dt&&r.sm?' · ':'')+hl(r.sm,T)}</small></span>${r.am!=null?`<b class="gs-am"><bdi dir="ltr">${esc(ils(r.am))}</bdi></b>`:''}${ico('chev')}</button>`;
function paint(){const el=document.getElementById('gsr-res');if(!el)return;const q=ST.q,T=toks(q);
 if(T.join('').length<2){el.innerHTML='<p class="note" style="margin:14px 4px">הקלד/י שם ספק, עובד, סכום, מספר חשבונית או שם של מסך (למשל "גיבוי"). מחפש במה שכבר נטען בטלפון.</p>';return}
 const G=search(q);if(!G.length){el.innerHTML='<div class="empty">לא נמצאו תוצאות</div>';return}
 el.innerHTML=G.map(g=>{const ex=ST.ex[g.k],n=ex?Math.min(g.L.length,MAXN):Math.min(g.L.length,SHOW);
  return`<h3 class="mgh gs-h">${esc(g.h)} <span class="tag">${g.L.length}</span></h3><div class="mlist">${g.L.slice(0,n).map(r=>rowH(r,T)).join('')}</div>${g.L.length>n?`<button class="btn g gs-more" data-gs="more" data-k="${g.k}">${ex?`מציג ${MAXN} ראשונים מתוך ${g.L.length} – צמצם/י את החיפוש`:`עוד ${g.L.length-n}`}</button>`:''}`}).join('')}
function close(){const o=document.getElementById('gsr');if(o)o.remove();ST.open=0;clearTimeout(ST.t);try{const b=document.getElementById('gsb');if(b)b.focus()}catch(e){}}
function open(){if(!live()||ST.open)return;ST.open=1;ST.q='';ST.ex={};ST.scr=tryB(screens,[]);
 const o=document.createElement('div');o.id='gsr';o.className='sheet';o.setAttribute('role','dialog');o.setAttribute('aria-label','חיפוש');o.dir='rtl';
 o.innerHTML=`<div class="sh"><div class="row"><button class="ib" data-gs="close" aria-label="סגור חיפוש">${ico('chev')}</button><input id="gsr-in" type="search" enterkeyhint="search" autocomplete="off" placeholder="חיפוש: ספק, סכום, מסך…" aria-label="חיפוש" style="flex:1;min-height:48px;min-width:0"></div></div><div class="bd" id="gsr-res"></div>`;
 document.body.appendChild(o);paint();const i=document.getElementById('gsr-in');setTimeout(()=>{try{i.focus()}catch(e){}},50)}
function act(b){const g=b.dataset.gs;
 if(g==='close')return close();
 if(g==='more'){ST.ex[b.dataset.k]=1;return paint()}
 const id=b.dataset.id,a=b.dataset.a,v=b.dataset.v;close();
 try{if(g==='tx')txDlg(id);else if(g==='card')go('card',id);else if(g==='cat')go('cat',id);else if(g==='tk')ACT.tkGoIt({dataset:{id,k:''}});
  else if(g==='scr'){if(a==='go')go(v);else if(typeof ACT[a]==='function'){const e=document.createElement('button');e.dataset.a=a;if(v)e.dataset.v=v;ACT[a](e)}}}catch(e){try{toast('הפתיחה נכשלה')}catch(x){}}}
document.addEventListener('click',e=>{const b=e.target&&e.target.closest&&e.target.closest('[data-gs]');if(b){e.preventDefault();e.stopPropagation();act(b)}},true);
document.addEventListener('input',e=>{if(!e.target||e.target.id!=='gsr-in')return;ST.q=e.target.value;ST.ex={};clearTimeout(ST.t);ST.t=setTimeout(paint,DEB)},true);
document.addEventListener('keydown',e=>{if(ST.open&&e.key==='Escape'){e.stopPropagation();close()}},true);
ACT.gsOpen=open;
/* הכפתור בכותרת: רק במסך הבית (מנהל) או בבית העובד, ליד ההגדרות */
function btn(){const h=document.querySelector('header.top');if(!h)return;let b=document.getElementById('gsb');
 if(!b){const g=h.querySelector('[data-v=settings]');b=document.createElement('button');b.className='ib';b.id='gsb';b.dataset.a='gsOpen';b.setAttribute('aria-label','חיפוש');b.innerHTML=ico('search');h.insertBefore(b,g||null)}
 const home=tryB(()=>{const c=cur();return NAV.length===1&&live()&&(c.v==='home'||(c.v==='wk'&&(typeof WS==='undefined'||WS==='home')))},false);b.style.display=home?'':'none'}
{const r0=window.render;if(typeof r0==='function')window.render=function(){const r=r0.apply(this,arguments);try{btn()}catch(e){}return r}}
{const g0=window.goBack;if(typeof g0==='function')window.goBack=function(){if(ST.open){close();return true}return g0.apply(this,arguments)}}
try{const st=document.createElement('style');st.textContent='#gsr{z-index:60}#gsr .sh .row{gap:8px}#gsr-in{background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:12px;padding:0 12px;font-size:1rem}#gsr mark{background:transparent;color:var(--acc);font-weight:700;text-decoration:underline}#gsr .gs-h{display:flex;align-items:center;gap:8px;margin:14px 2px 6px}#gsr .opt{min-height:48px}#gsr .gs-am{white-space:nowrap}#gsr .gs-more{width:100%;min-height:44px;margin-top:6px}';document.head.appendChild(st)}catch(e){}
try{btn()}catch(e){}
})();
