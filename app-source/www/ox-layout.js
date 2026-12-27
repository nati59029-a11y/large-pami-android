/* OX-LAYOUT – סידור מחדש של מסך "הזמנות" (7.12.2026, בקשת בעל הפרויקט: "המסכים מדי מסורבלים").
   קובץ עצמאי, נטען אחרי כל הקבצים שמוסיפים כפתורים למסך (V.ox). לא משנה נתונים ולא פעולות – רק מזיז את מה שכבר נבנה:
   1. סיכום היום – שורה צרה אחת (CSS בלבד; המזהים oxday* נשארים).
   2. "הזמנה חדשה" – כפתור ראשי ברוחב מלא.
   3. אריחים מהירים: לקוחות, מלאי, להזמין מספקים, חשבוניות לתמחור (אותם כפתורים, רק בעיצוב אחר).
   4. כפתורי כלים ודוחות (הצעות מחיר, רכש, משלוחים, דוחות ועוד) – עוברים לחלונית "כלים ודוחות" שנפתחת מלמטה, בשלוש קבוצות.
      הכפתורים עצמם נשארים בדף (אותם data-a/data-v, אותן הרשאות) – רק מוסתרים עד שפותחים את החלונית.
   5. הכרטיס הכפול "פתוחות / ממתין לתשלום / שולם החודש" יורד (המספרים מופיעים בלשוניות ובסיכום).
   6. "רענן" יורד מהמסך: רענון במשיכה כלפי מטה בראש המסך, וגם שורת "רענון הרשימה" בחלונית (למחשב).
   7. לשוניות הסטטוס: פתוחות / ממתין לתשלום / הושלם / הכול, והשאר מאחורי "עוד".
   כל תקלה בסידור – מוחזר המסך המקורי כמו שהוא. */
(()=>{
const QK=['ocList','oxStock','oxSup','pi'];
const GR=[['מכירות',['dealDay','oxQt','dlvDay','arDebt']],['רכש וספקים',['poL','piSav','piCred']],['ניהול',['oxProf','cmR','cmMe','orep','aia','oxLines','oxCfg']]];
const TK=new Set(GR.flatMap(g=>g[1]));
const MAINST=new Set(['open','wait_pay','done','all']);
const SVG=p=>`<svg class="oxl-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const QI={ocList:'<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.5a3.2 3.2 0 0 1 0 6.4M21 20c0-2.6-1.6-4.8-4-5.6"/>',
 oxStock:'<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
 oxSup:'<path d="M2 6h11v10H2zM13 9h4l4 4v3h-8"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
 pi:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'};
const S={open:null,more:false};
const isOpen=()=>{try{return S.open!==null&&S.open===cur()}catch(e){return false}};
const css=`#main .oxl #oxday{border-width:1px!important;padding:10px 12px}
#main .oxl #oxday>.row:first-child b{font-size:.9rem}
#main .oxl #oxday .chips{margin-top:4px!important}
#main .oxl #oxday>.row[style*="flex-wrap"]{flex-wrap:nowrap!important;gap:0!important;margin-top:8px!important}
#main .oxl #oxday>.row[style*="flex-wrap"]>*{flex:1 1 0!important;min-width:0!important;border:0!important;border-radius:0!important;padding:2px 2px!important;margin:0!important;background:none!important;box-shadow:none!important;display:block!important}
#main .oxl #oxday>.row[style*="flex-wrap"]>*+*{border-inline-start:1px solid var(--line)!important}
#main .oxl #oxday .amt{font-size:clamp(.82rem,3.9vw,1.05rem)!important;white-space:normal;overflow-wrap:anywhere;line-height:1.2}
#main .oxl #oxday small.note{font-size:.72rem}
.oxl-new{width:100%;margin:2px 0 10px;padding:13px;font-size:1.05rem;font-weight:700;display:flex;align-items:center;justify-content:center;gap:6px}
.oxl-q{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:0 0 4px}
.oxl-q>button{position:relative;display:flex!important;flex-direction:column;align-items:center;justify-content:flex-start;gap:4px;margin:0!important;padding:10px 4px!important;min-height:76px;width:auto!important;
 background:var(--card)!important;color:var(--ink)!important;border:1px solid var(--line)!important;border-radius:14px!important;font-size:.78rem!important;font-weight:600;line-height:1.2;text-align:center;box-shadow:none!important}
.oxl-q>button .oxl-i{width:24px;height:24px;color:var(--acc);flex:none}
.oxl-q>button>span:not(.tag){display:block}.oxl-q>button small,.oxl-q>button>svg:not(.oxl-i){display:none!important}
.oxl-q>button .tag{position:absolute;top:4px;inset-inline-end:4px;margin:0;font-size:.68rem;padding:0 6px;min-width:0}
.oxl-h{display:flex;justify-content:space-between;align-items:baseline;margin:16px 2px 0}.oxl-h b{font-size:1rem}
.oxl [aria-label="סינון לפי סטטוס"]{flex-wrap:wrap!important;overflow:visible!important;gap:6px}
.oxl [aria-label="סינון לפי סטטוס"] .chip{padding-inline:11px}
.oxl [aria-label="סינון לפי סטטוס"] .chip.oxl-x{display:none}
.oxl [aria-label="סינון לפי סטטוס"].oxl-all .chip.oxl-x{display:inline-flex}
.oxl-tb{width:100%;margin-top:14px;display:flex;align-items:center;justify-content:space-between;text-align:start}
.oxl-tb small{display:block;color:var(--mut);font-weight:400;font-size:.78rem}
.oxl-bg{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:95;border:0;padding:0;margin:0;width:100%;border-radius:0}
.oxl-sh{position:fixed;left:0;right:0;bottom:0;z-index:96;max-height:80vh;overflow:auto;background:var(--card);border-radius:20px 20px 0 0;padding:10px 16px calc(18px + env(safe-area-inset-bottom));box-shadow:0 -8px 28px rgba(0,0,0,.25);max-width:760px;margin:0 auto}
.oxl-sh:not(.on),.oxl-bg:not(.on){display:none}
.oxl-sh .oxl-gr{width:40px;height:4px;border-radius:4px;background:var(--line);margin:0 auto 10px}
.oxl-sh .oxl-t{display:flex;justify-content:space-between;align-items:center}
.oxl-sh .oxl-g{font-size:.8rem;color:var(--mut);margin:12px 2px 4px;font-weight:600}
.oxl-sh .oxl-g+div>button,.oxl-sh .oxl-rf{width:100%!important;margin:0!important;display:flex!important;justify-content:space-between;align-items:center;text-align:start;background:none!important;border:0!important;border-bottom:1px solid var(--line)!important;border-radius:0!important;padding:11px 4px!important;color:var(--ink)!important;font-weight:500;box-shadow:none!important}
.oxl-sh .oxl-g+div>.row{display:contents}
.oxl-ptr{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:70;background:var(--card);color:var(--acc);border:1px solid var(--line);border-radius:999px;padding:4px 14px;font-size:.85rem;box-shadow:var(--sh);pointer-events:none;opacity:0;transition:opacity .15s}
.oxl-ptr.on{opacity:1}`;
const addCss=()=>{if(document.getElementById('oxl-css'))return;const s=document.createElement('style');s.id='oxl-css';s.textContent=css;document.head.appendChild(s)};

const goBtns=(c,set)=>[...c.querySelectorAll('[data-a="go"][data-v]')].filter(b=>set.has(b.dataset.v)&&!b.closest('#oxday'));
const dropEmpty=el=>{while(el&&el.parentNode&&el.classList&&el.classList.contains('row')&&!el.children.length){const p=el.parentNode;el.remove();el=p}};
const pull=b=>{const p=b.parentNode;b.remove();dropEmpty(p);return b};

function lay(h){
 const t=document.createElement('template');t.innerHTML=h;const c=t.content;
 const nb=c.querySelector('[data-a="go"][data-v="oxNew"]'),sc=c.querySelector('[aria-label="סינון לפי סטטוס"]');
 if(!nb||!sc)return h;
 const day=c.querySelector('#oxday'),root=document.createElement('div');root.className='oxl';
 /* 1. כרטיס "פתוחות / ממתין לתשלום / שולם החודש" (כפול) */
 [...c.querySelectorAll('.card')].forEach(k=>{if(k.id!=='oxday'&&/שולם החודש/.test(k.textContent)&&/ממתין לתשלום/.test(k.textContent))k.remove()});
 /* 2. רענן */
 [...c.querySelectorAll('[data-a="oxRe"]')].forEach(b=>{if(!b.closest('.card'))pull(b)});
 /* 3. הזמנה חדשה */
 pull(nb);nb.classList.add('oxl-new');nb.classList.remove('grow','g','s');
 /* 4. אריחים */
 const q=document.createElement('div');q.className='oxl-q';
 QK.forEach(k=>{const b=goBtns(c,new Set([k]))[0];if(!b)return;pull(b);b.className='oxl-qb';b.removeAttribute('style');
  if(k==='pi'){const s=b.querySelector('span');if(s&&s.firstChild&&s.firstChild.nodeType===3)s.firstChild.textContent='חשבוניות'}
  b.insertAdjacentHTML('afterbegin',SVG(QI[k]));q.appendChild(b)});
 /* 5. כלים ודוחות – לחלונית */
 const tools=goBtns(c,TK);const by={};tools.forEach(b=>{by[b.dataset.v]=pull(b);b.removeAttribute('style');b.classList.remove('grow','w','s')});
 const sh=document.createElement('div');sh.className='oxl-sh'+(isOpen()?' on':'');sh.setAttribute('role','dialog');sh.setAttribute('aria-label','כלים ודוחות');
 let inner='<div class="oxl-gr"></div><div class="oxl-t"><b>כלים ודוחות</b><button type="button" class="btn g s" data-a="oxlTools" aria-label="סגירה">✕</button></div>';
 sh.innerHTML=inner;
 GR.forEach(([n,ks])=>{const L=ks.map(k=>by[k]).filter(Boolean);if(!L.length)return;const g=document.createElement('div');g.className='oxl-g';g.textContent=n;const d=document.createElement('div');L.forEach(b=>d.appendChild(b));sh.append(g,d)});
 const g0=document.createElement('div');g0.className='oxl-g';g0.textContent='רשימת ההזמנות';const d0=document.createElement('div');
 d0.innerHTML='<button type="button" class="oxl-rf" data-a="oxlRe">רענון הרשימה מהשרת</button>';sh.append(g0,d0);
 const bg=document.createElement('button');bg.type='button';bg.className='oxl-bg'+(isOpen()?' on':'');bg.dataset.a='oxlTools';bg.setAttribute('aria-label','סגירת החלונית');
 /* 6. לשוניות סטטוס */
 const act=sc.querySelector('.chip.on'),actK=act&&act.dataset.k;let hid=0;
 [...sc.querySelectorAll('.chip[data-k]')].forEach(ch=>{if(!MAINST.has(ch.dataset.k)){ch.classList.add('oxl-x');hid++}});
 if(hid){if(S.more||(actK&&!MAINST.has(actK)))sc.classList.add('oxl-all');sc.insertAdjacentHTML('beforeend',`<button type="button" class="chip" data-a="oxlMore" aria-expanded="${sc.classList.contains('oxl-all')}">${sc.classList.contains('oxl-all')?'פחות':'עוד…'}</button>`)}
 const hd=document.createElement('div');hd.className='oxl-h';hd.innerHTML='<b>הזמנות</b>';
 /* הרכבה: סיכום ← הזמנה חדשה ← אריחים ← כל השאר בסדר המקורי (סניפים, כותרת, לשוניות, הרשימה) ← כלים */
 if(day){day.remove();root.appendChild(day)}
 root.appendChild(nb);if(q.children.length)root.appendChild(q);
 const bcs=c.querySelector('[aria-label="סינון לפי סניף"]'),at=bcs&&bcs.parentNode===sc.parentNode?bcs:sc;at.parentNode.insertBefore(hd,at);
 /* כפתורים לא מוכרים (תוספת עתידית) נשארים במקומם */
 root.appendChild(c);
 if(sh.querySelector('[data-a="go"]')){const n=sh.querySelectorAll('[data-a="go"]').length;const tb=document.createElement('button');tb.type='button';tb.className='btn g oxl-tb';tb.dataset.a='oxlTools';
  tb.innerHTML=`<span>כלים ודוחות<small>${n} כלים: הצעות מחיר, רכש, משלוחים, דוחות ועוד</small></span>${typeof ico==='function'?ico('chev'):'‹'}`;root.appendChild(tb)}
 root.append(bg,sh);
 return root.outerHTML}

const f=V.ox;
if(typeof f==='function'){addCss();V.ox=function(){const r=f.apply(this,arguments);try{if(r&&typeof r.h==='string'&&r.h.includes('data-v="oxNew"'))r.h=lay(r.h)}catch(e){try{console.warn('ox-layout',e)}catch(_){}}return r}}
ACT.oxlTools=()=>{S.open=isOpen()?null:cur();const on=isOpen();document.querySelectorAll('.oxl-sh,.oxl-bg').forEach(e=>e.classList.toggle('on',on))};
ACT.oxlMore=()=>{S.more=!S.more;rerender()};
ACT.oxlRe=()=>{S.open=null;if(typeof ACT.oxRe==='function')ACT.oxRe();toast('מרענן…')};
/* לחיצה על כלי בחלונית – סוגרים אותה (המעבר עצמו – ACT.go הרגיל) */
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('.oxl-sh [data-a="go"]');if(b)S.open=null},true);
/* רענון במשיכה כלפי מטה בראש המסך */
let y0=null,x0=0,ptr=null;
const pEl=()=>{if(!ptr){ptr=document.createElement('div');ptr.className='oxl-ptr';ptr.textContent='שחררו לרענון';document.body.appendChild(ptr)}return ptr};
document.addEventListener('touchstart',e=>{y0=null;try{if(e.touches.length!==1||cur().v!=='ox'||isOpen()||(window.scrollY||document.documentElement.scrollTop)>0||document.querySelector('#dlg[open]')||e.target.closest('input,select,textarea,.scroll-x,canvas'))return}catch(_){return}
 y0=e.touches[0].clientY;x0=e.touches[0].clientX},{passive:true});
document.addEventListener('touchmove',e=>{if(y0===null)return;const t=e.touches[0],dy=t.clientY-y0;pEl().classList.toggle('on',dy>90&&Math.abs(t.clientX-x0)<dy*.5)},{passive:true});
document.addEventListener('touchend',e=>{if(y0===null)return;const t=e.changedTouches[0],dy=t.clientY-y0,ok=dy>90&&Math.abs(t.clientX-x0)<dy*.5;y0=null;if(ptr)ptr.classList.remove('on');
 try{if(ok&&cur().v==='ox'&&typeof ACT.oxRe==='function'){ACT.oxRe();toast('מרענן…')}}catch(_){}},{passive:true});
})();
