/* HOME-LAYOUT – סידור מחדש של מסך הבית של המנהל (7.12.2026, בקשת בעל הפרויקט – באותה צורה כמו מסך ההזמנות, ox-layout.js).
   קובץ עצמאי, נטען אחרון (אחרי כל הקבצים שעוטפים את V.home). לא משנה נתונים, חישובים או פעולות – רק מזיז את מה שכבר נבנה:
   1. הכרטיס הראשי: שורה אחת – הכנסות · הוצאות · רווח (אותם כפתורים data-a="tab"; הרווח והרווחיות נשארים).
   2. "דורש טיפול" (hmTodo): פסי ההתראה (לאישור, ממתין לחשבונית, התאמות, הפקדות, אשראי, לסיווג) נכנסים לתוכו כשורות;
      יורדים ממנו "משימה חדשה" (נמצא ב-➕) ו"סריקת חשבונית" (נמצא באריחים). פס ההזמנות יורד – המספר על אריח "הזמנות".
   3. אריחים: הזמנות, סריקה, ייבוא, דוחות (אותם כפתורים). "השוואות" – שורה בתחתית.
   4. שלושת הכרטיסים "לתשלום החודש / יורד החודש / באיחור" (hcards) עוברים לחלק "לסגור ב…", ליד רשימת החשבוניות.
   5. סינון הסניפים וטבלת הסניפים – בתוך "פירוט לפי סניף" שנפתח בלחיצה (פתוח מעצמו כשנבחר סניף).
   כל תקלה – המסך המקורי מוצג כמו שהוא. עובד (V.wk) לא מושפע. */
(()=>{
const SVG=p=>`<svg class="hl-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const QI={ox:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
 scan:'<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M4 12h16"/>',
 imp:'<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
 rep0:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'};
const S={br:false};
const css=`#main .hl #hmain{padding:12px}
#main .hl #hmain .hl-k3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:10px;text-align:center}
#main .hl #hmain .hl-k3>.two{display:contents}
#main .hl #hmain .hl-k3>.two>*,#main .hl #hmain .hl-k3>#hlProf{min-width:0;margin:0!important;padding:4px 2px!important;border:0!important;border-radius:0!important;background:none!important;box-shadow:none!important;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:56px;color:inherit}
#main .hl #hmain .hl-k3>.two>*+*,#main .hl #hmain .hl-k3>#hlProf{border-inline-start:1px solid var(--line)!important}
#main .hl #hmain .hl-k3 b,#main .hl #hmain .hl-k3 .big{font-size:clamp(.9rem,4.2vw,1.2rem);white-space:normal;overflow-wrap:anywhere;line-height:1.2}
#main .hl #hmain .hl-k3 small{font-size:.75rem;color:var(--mut)}
#main .hl #hmain .hl-k3 .pill{font-size:.68rem;margin-top:2px}
#main .hl #hmTodo .hl-ban{margin-top:8px}
#main .hl #hmTodo .hl-ban .ban,#main .hl #hmTodo .hl-ban.ban{margin:0!important;min-height:44px;padding:8px 10px;font-size:.88rem}
.hl-q{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0 4px}
.hl-q>button{position:relative;display:flex!important;flex-direction:column;align-items:center;justify-content:flex-start;gap:4px;margin:0!important;padding:10px 4px!important;min-height:76px;width:auto!important;
 background:var(--card)!important;color:var(--ink)!important;border:1px solid var(--line)!important;border-radius:14px!important;font-size:.78rem!important;font-weight:600;line-height:1.2;text-align:center;box-shadow:none!important}
.hl-q>button{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
.hl-hint{font-size:.75rem;margin:2px 2px 0;text-align:center}
.hl-q>button .hl-i{width:24px;height:24px;color:var(--acc);flex:none}
.hl-q>button .tag{position:absolute;top:4px;inset-inline-end:4px;margin:0;font-size:.68rem;padding:0 6px;min-width:0}
#main .hl #hcards{margin:0 0 8px!important}
.hl-row{width:100%;margin-top:10px;display:flex;align-items:center;justify-content:space-between;text-align:start}
.hl-row small{display:block;color:var(--mut);font-weight:400;font-size:.78rem}
.hl-br .hl-bd{margin-top:8px}
.hl-row svg{width:20px;height:20px;flex:none;color:var(--acc)}`;
const addCss=()=>{if(document.getElementById('hl-css'))return;const s=document.createElement('style');s.id='hl-css';s.textContent=css;document.head.appendChild(s)};
const chev=()=>typeof ico==='function'?ico('chev'):'‹';

/* קטלוג המשבצות האפשריות. at = מאפייני הכפתור (אותן פעולות שכבר קיימות באפליקציה). ok = האם זמין בעסק/למשתמש */
const has=v=>typeof V==='object'&&typeof V[v]==='function';
const oxN=()=>{try{return(window.__ox&&window.__ox.L||[]).filter(o=>!['done','cancel'].includes(o.status)).length}catch(e){return 0}};
const CAT={
 ox:{l:'הזמנות',i:QI.ox,at:{a:'go',v:'ox'},ok:()=>typeof window.oxTile==='function'&&!!window.oxTile(),n:oxN},
 scan:{l:'סריקה',i:QI.scan,at:{a:'go',v:'scan'},ok:()=>typeof bzF==='function'&&bzF('scan')},
 imp:{l:'ייבוא',i:QI.imp,at:{a:'go',v:'imp'},ok:()=>has('imp')},
 rep0:{l:'דוחות',i:QI.rep0,at:{a:'repAll',v:'rep0'},ok:()=>true},
 cmp:{l:'השוואות',s:'השוואה בין שתי תקופות',i:'<path d="M8 3v18M16 3v18M3 8h5M16 16h5"/>',at:{a:'go',v:'cmp'},ok:()=>has('cmp')},
 inc:{l:'הכנסות',i:'<path d="M12 19V5M5 12l7-7 7 7"/>',at:{a:'tab',v:'inc'},ok:()=>true},
 exp:{l:'הוצאות',i:'<path d="M12 5v14M5 12l7 7 7-7"/>',at:{a:'tab',v:'exp'},ok:()=>true},
 due:{l:'לתשלום',s:'חשבוניות לתשלום',i:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',at:{a:'go',v:'due'},ok:()=>has('due')},
 cf:{l:'תזרים',i:'<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',at:{a:'go',v:'cf'},ok:()=>has('cf')},
 tk:{l:'משימות',i:'<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',at:{a:'go',v:'tk'},ok:()=>has('tk')&&typeof bzF==='function'&&bzF('tasks')},
 rec:{l:'התאמות',i:'<path d="M4 7h16M4 12h10M4 17h7"/><path d="M16 15l2 2 4-4"/>',at:{a:'go',v:'rec'},ok:()=>has('rec')&&!(typeof isW==='function'&&isW())},
 pi:{l:'תמחור',s:'חשבוניות לתמחור',i:'<path d="M20 12l-8 8-9-9V3h8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',at:{a:'go',v:'pi'},ok:()=>has('pi')&&typeof bzF==='function'&&(bzF('orders')||bzF('shelf'))},
 sec:{l:'המזכירה',i:'<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',at:{a:'secOpen'},ok:()=>typeof ACT==='object'&&typeof ACT.secOpen==='function'&&!!document.getElementById('secHome')}
};
const DEF=['ox','scan','imp','rep0'];
const key=()=>'hlTiles:'+(typeof bzNm==='function'?bzNm():'');
const hasCfg=()=>{try{return!!localStorage.getItem(key())}catch(e){return true}};
const okK=k=>{try{return!!CAT[k]&&CAT[k].ok()}catch(e){return false}};
/* 4 משבצות: מה שנשמר (אם עדיין זמין), ואחרת ברירת המחדל, ואחרת הראשון הזמין שלא בשימוש */
function tiles(){let L=null;try{L=JSON.parse(localStorage.getItem(key())||'null')}catch(e){}
 const out=[];for(let i=0;i<4;i++){const c=[L&&L[i],DEF[i],...DEF,...Object.keys(CAT)];const k=c.find(x=>x&&okK(x)&&!out.includes(x));if(k)out.push(k)}return out}
function pickDlg(slot){const T=tiles(),cur0=T[slot];
 const opts=Object.keys(CAT).filter(okK).map(k=>{const d=CAT[k],u=T.indexOf(k);return`<button type="button" class="opt" data-a="hlPick" data-slot="${slot}" data-k="${k}"${k===cur0?' aria-current="true" style="border-color:var(--acc)"':''}><span>${d.l}<small>${[d.s,k===cur0?'במשבצת הזו עכשיו':u>=0?'במשבצת אחרת – יתחלפו ביניהן':''].filter(Boolean).join(' · ')}</small></span></button>`}).join('');
 dlg(`<h3>מה יופיע במשבצת?</h3><p class="note">בחירה מחליפה את המשבצת. נשמר בטלפון הזה בלבד.</p><div class="mlist">${opts}</div><div class="row" style="margin-top:10px;gap:8px"><button type="button" class="btn g grow" data-a="hlReset">חזרה לברירת המחדל</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div>`)}
ACT.hlPick=el=>{const s=+el.dataset.slot,k=el.dataset.k,T=tiles(),u=T.indexOf(k);if(u>=0&&u!==s)T[u]=T[s];T[s]=k;try{localStorage.setItem(key(),JSON.stringify(T))}catch(e){}closeDlg();toast('המשבצת עודכנה');rerender()};
ACT.hlReset=()=>{try{localStorage.setItem(key(),JSON.stringify(DEF))}catch(e){}closeDlg();toast('חזרה לברירת המחדל');rerender()};
if(typeof ACT==='object'&&!ACT.closeDlg)ACT.closeDlg=()=>closeDlg();
/* לחיצה ארוכה (550ms) על משבצת: פותחת את הבחירה, והלחיצה הרגילה שאחריה לא מופעלת */
let lpT=0,lpX=0,lpY=0,lpFired=0;
const lpStart=(el,x,y)=>{clearTimeout(lpT);lpX=x;lpY=y;lpFired=0;lpT=setTimeout(()=>{lpFired=Date.now();try{navigator.vibrate&&navigator.vibrate(20)}catch(e){}pickDlg(+el.dataset.slot)},550)};
const lpStop=()=>clearTimeout(lpT);
document.addEventListener('touchstart',e=>{const b=e.target.closest&&e.target.closest('.hl-q [data-slot]');if(b&&e.touches.length===1)lpStart(b,e.touches[0].clientX,e.touches[0].clientY)},{passive:true});
document.addEventListener('touchmove',e=>{const t=e.touches[0];if(t&&(Math.abs(t.clientX-lpX)>10||Math.abs(t.clientY-lpY)>10))lpStop()},{passive:true});
document.addEventListener('touchend',lpStop,{passive:true});document.addEventListener('touchcancel',lpStop,{passive:true});
document.addEventListener('mousedown',e=>{const b=e.button===0&&e.target.closest&&e.target.closest('.hl-q [data-slot]');if(b)lpStart(b,e.clientX,e.clientY)});
document.addEventListener('mouseup',lpStop);
document.addEventListener('contextmenu',e=>{const b=e.target.closest&&e.target.closest('.hl-q [data-slot]');if(b){e.preventDefault();if(!lpFired||Date.now()-lpFired>1000){lpStop();lpFired=Date.now();pickDlg(+b.dataset.slot)}}});
document.addEventListener('click',e=>{if(lpFired&&Date.now()-lpFired<1500&&e.target.closest&&e.target.closest('.hl-q [data-slot]')){e.preventDefault();e.stopPropagation();lpFired=0}},true);

function lay(h){
 const t=document.createElement('template');t.innerHTML=h;const c=t.content;
 const hero=c.querySelector('#hmain'),todo=c.querySelector('#hmTodo'),acts=c.querySelector('.chips.hacts');
 if(!hero||!acts)return h;
 const root=document.createElement('div');root.className='hl';
 /* 1. כרטיס ראשי: הכנסות · הוצאות · רווח */
 const two=hero.querySelector('.two'),big=hero.querySelector(':scope>.big'),pl=hero.querySelector(':scope>small#profit');
 if(two&&big&&pl){const k=document.createElement('div');k.className='hl-k3';
  [...two.children].forEach(b=>{const sm=b.querySelector('small'),bb=b.querySelector('b');if(sm&&bb){b.textContent='';b.append(sm,bb);if(b.dataset.v==='inc')bb.classList.add('pos');if(b.dataset.v==='exp')bb.classList.add('neg')}});
  two.replaceWith(k);k.appendChild(two);
  const pf=document.createElement('div');pf.id='hlProf';const v=document.createElement('b');v.className=big.className;v.textContent=big.textContent;
  const lb=document.createElement('small');lb.id='profit';lb.textContent=pl.textContent;pf.append(lb,v);
  const pill=hero.querySelector(':scope>.pill');if(pill){pill.remove();pf.appendChild(pill)}
  k.appendChild(pf);big.remove();pl.remove()}
 /* 2. דורש טיפול */
 if(todo){[...todo.querySelectorAll('[data-a="hmTkNew"],[data-a="go"][data-v="scan"]')].forEach(b=>b.remove());
  const ch=todo.querySelector('.chips');if(ch&&!ch.children.length)ch.remove();
  const bans=[...c.children].filter(e=>e!==hero&&e.id!=='secNBan'&&(e.classList.contains('ban')||(e.classList.contains('row')&&e.querySelector(':scope>.ban'))));
  const oxb=bans.find(e=>e.dataset.v==='ox');
  const keep=bans.filter(e=>e!==oxb);
  if(keep.length){const ok=todo.querySelector('p.note');if(ok&&/אין דברים פתוחים/.test(ok.textContent))ok.remove();
   keep.forEach(e=>{e.remove();e.removeAttribute('style');if(e.classList.contains('row'))e.setAttribute('style','gap:6px;align-items:stretch');const w=document.createElement('div');w.className='hl-ban';w.appendChild(e);todo.appendChild(w)})}
  if(oxb){if(tiles().includes('ox'))oxb.remove();else{const w=document.createElement('div');w.className='hl-ban';oxb.remove();w.appendChild(oxb);todo.appendChild(w);const ok=todo.querySelector('p.note');if(ok&&/אין דברים פתוחים/.test(ok.textContent))ok.remove()}}
  /* מעבירים את "דורש טיפול" לפני כרטיס ההזמנות/המזכירה וכו' – מיד אחרי הכרטיס הראשי והתאמות */}
 /* 3. אריחים – ארבע משבצות; לחיצה ארוכה על משבצת מחליפה אותה (נשמר במכשיר, לכל עסק) */
 const orig={};[...acts.querySelectorAll('button[data-v]')].forEach(b=>{orig[b.dataset.v]=b});
 const q=document.createElement('div');q.className='hl-q';const T=tiles();
 T.forEach((k,i)=>{const d=CAT[k];if(!d)return;const b=document.createElement('button');b.type='button';b.className='hl-qb';b.dataset.slot=i;
  Object.entries(d.at).forEach(([x,y])=>{b.dataset[x]=y});b.innerHTML=SVG(d.i)+'<span>'+d.l+'</span>';
  const n=d.n?d.n():0;if(n)b.insertAdjacentHTML('beforeend',`<span class="tag t1">${n}</span>`);q.appendChild(b)});
 acts.replaceWith(q);
 if(!hasCfg()){const p=document.createElement('p');p.className='note hl-hint';p.textContent='לחיצה ארוכה על משבצת – אפשר להחליף אותה';q.after(p)}
 /* פעולות מהשורה הישנה שלא נבחרו למשבצת – שורות בתחתית, כדי שלא ייעלמו */
 const rest=Object.keys(orig).filter(v=>!T.includes(v)&&CAT[v]);
 /* 4. hcards ליד "לסגור ב…" */
 const hc=c.querySelector('#hcards'),dueH=c.querySelector('.sec [data-v="due"]');
 if(hc&&dueH){const sec=dueH.closest('.sec');sec.after(hc)}
 /* 5. סניפים */
 const bc=c.querySelector('[aria-label="סינון לפי סניף"]');
 if(bc){
  /* brTable מתחיל בכותרת "לפי סניף" ואחריה טבלה – לוקחים את כל הרצף עד הכרטיס הבא שאינו שלו */
  const parts=[];let e=bc.nextElementSibling;while(e&&(e.classList.contains('sec')&&/לפי סניף/.test(e.textContent)||e.tagName==='TABLE'||e.querySelector&&e.querySelector(':scope table')||e.classList.contains('brt'))){parts.push(e);e=e.nextElementSibling}
  const sel=bc.querySelector('.chip.on'),act=sel&&sel.dataset.id!==''?[...bc.querySelectorAll('.chip.on')].map(x=>x.textContent).join(', '):'';
  const open=S.br||!!act;
  const box=document.createElement('div');box.className='card hl-br';box.style.marginTop='10px';
  box.innerHTML=`<button type="button" class="hl-row" data-a="hlBr" aria-expanded="${open}" style="margin:0;border:0;background:none;padding:0;min-height:44px;box-shadow:none"><span><b>פירוט לפי סניף</b><small>${act?'מוצג: '+act.replace(/[<>&]/g,''):'הכנסות, הוצאות והפרש לכל סניף'}</small></span><span style="transform:rotate(${open?'-90':'0'}deg)">${chev()}</span></button>`;
  const bd=document.createElement('div');bd.className='hl-bd';if(!open)bd.hidden=true;parts.forEach(p=>{p.remove();bd.appendChild(p)});box.appendChild(bd);
  bc.remove();S._bc=bc;S._box=parts.length?box:null}
 /* הרכבה: הכרטיס הראשי ודורש טיפול בראש (אחרי פס ההתראות של המזכירה), השאר בסדר המקורי, בסוף: השוואות וסניפים */
 root.appendChild(c);
 if(S._bc){hero.after(S._bc);S._bc=null}
 if(todo){const anchor=root.querySelector('[aria-label="סינון לפי סניף"]')||hero;anchor.after(todo)}
 rest.forEach(v=>{const d=CAT[v],r=document.createElement('button');r.type='button';r.className='btn g hl-row';Object.entries(d.at).forEach(([x,y])=>{r.dataset[x]=y});r.innerHTML=`<span>${d.l}${d.s?`<small>${d.s}</small>`:''}</span>${chev()}`;root.appendChild(r)});
 if(S._box){root.appendChild(S._box);S._box=null}
 return root.outerHTML}

const f=V.home;
if(typeof f==='function'){addCss();V.home=function(){const r=f.apply(this,arguments);try{if(r&&typeof r.h==='string'&&r.h.includes('id="hmain"')&&!(typeof isW==='function'&&isW()))r.h=lay(r.h)}catch(e){try{console.warn('home-layout',e)}catch(_){}}return r}}
ACT.hlBr=()=>{S.br=!S.br;rerender()};
})();
