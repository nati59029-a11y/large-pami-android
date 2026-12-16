/* SEC-LAYOUT – סידור מחדש של מסך גיטי (המזכירה) (7.12.2026, בקשת בעל הפרויקט – באותה צורה כמו ox-layout.js ו-home-layout.js).
   קובץ עצמאי, נטען אחרון (אחרי כל הקבצים שעוטפים את V.sec ומוסיפים לשוניות). לא משנה נתונים, שליחה או הרשאות – רק מסדר:
   1. שורה עליונה אחת: "☰ כל הכלים" (עם סכום ההתראות) ו"⏸ עצור הכל". כש"עצור הכל" פעיל – הכרטיס הבולט נשאר כמו שהוא.
   2. הלשוניות בשורה אחת שנגללת לצדדים (במקום 3 שורות). הלשונית הפתוחה נגללת לתצוגה.
   3. "כל הכלים" – חלונית מלמטה עם כל הלשוניות בקבוצות (עבודה יומית, הודעות, נתונים ודוחות, שיחות), והגדרות.
   4. בשיחה: שורת "נתוני הכספים" קטנה בשורה אחת; ההצעות בשורה אחת שנגללת; שורת הקלטה/תמונה/מסמך/סרטון קומפקטית
      ליד כפתורי השליחה; ההסתייגות קצרה יותר (אותו תוכן).
   כל תקלה – המסך המקורי מוצג כמו שהוא. */
(()=>{
const GR=[['עבודה יומית',['eyes','appr','cal','hlog']],['הודעות',['notes','notif','comm','wa','mail','bank']],['נתונים ודוחות',['inv','reps','trend','facts']],['שיחות',['chat','prev']]];
const KN=new Set(GR.flatMap(g=>g[1]));
const S={open:null};
const isOpen=()=>{try{return S.open!==null&&S.open===cur()}catch(e){return false}};
const css=`.sl-top{display:flex;align-items:center;gap:8px;margin:0 0 6px}
.sl-top .sl-all{display:inline-flex;align-items:center;gap:6px;min-height:40px;font-weight:700}
.sl-top>[data-a="secSet"]{flex:none}
.sl-top #secStopBar{margin:0 0 0 0!important;margin-inline-start:auto!important}
.sl-top .secbadge{margin:0}
#secTabs.sl-row{display:flex;flex-wrap:nowrap!important;overflow-x:auto;overflow-y:hidden;gap:6px;padding-bottom:4px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
#secTabs.sl-row::-webkit-scrollbar{display:none}
#secTabs.sl-row>.chip{flex:none;white-space:nowrap}
.sl-bg{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:95;border:0;padding:0;margin:0;width:100%;border-radius:0;min-height:0}
.sl-sh{position:fixed;left:0;right:0;bottom:0;z-index:96;max-height:82vh;overflow:auto;background:var(--card);border-radius:20px 20px 0 0;padding:10px 16px calc(18px + env(safe-area-inset-bottom));box-shadow:0 -8px 28px rgba(0,0,0,.25);max-width:760px;margin:0 auto}
.sl-sh:not(.on),.sl-bg:not(.on){display:none}
.sl-sh .sl-gr{width:40px;height:4px;border-radius:4px;background:var(--line);margin:0 auto 10px}
.sl-sh .sl-t{display:flex;justify-content:space-between;align-items:center}
.sl-sh .sl-g{font-size:.8rem;color:var(--mut);margin:12px 2px 4px;font-weight:600}
.sl-sh .sl-it{width:100%;margin:0;display:flex;justify-content:space-between;align-items:center;text-align:start;background:none;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:11px 4px;color:var(--ink);font-weight:500;box-shadow:none;min-height:44px}
.sl-sh .sl-it svg{width:18px;height:18px;flex:none}
.sl-sh .sl-it.on{color:var(--acc);font-weight:700}
.sl-sh .sl-ft{margin-top:12px;font-size:.78rem;color:var(--mut);display:flex;justify-content:space-between;align-items:center;gap:8px}
.sl #secBar{font-size:.74rem;gap:6px;flex-wrap:nowrap;align-items:center;margin:2px 0 6px;color:var(--mut)}
.sl #secBar>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.sl #secBar>.chip{min-height:32px!important;font-size:.78rem;padding:2px 10px;flex:none}
.sl .sl-qs{display:flex;flex-wrap:nowrap!important;overflow-x:auto;gap:6px;padding-bottom:4px;scrollbar-width:none}
.sl .sl-qs::-webkit-scrollbar{display:none}
.sl .sl-qs>.chip{flex:none;white-space:nowrap}
.sl #secForm textarea.secin{min-height:64px}
.sl .sl-send{display:flex;align-items:center;gap:6px;margin-top:8px;flex-wrap:wrap}
.sl .sl-send #secMedia{margin:0!important;display:flex;gap:6px;flex-wrap:nowrap;overflow-x:auto;flex:1 1 auto;min-width:0;scrollbar-width:none}
.sl .sl-send #secMedia::-webkit-scrollbar{display:none}
.sl .sl-send #secMedia>*{flex:none;font-size:.8rem;padding:2px 10px;white-space:nowrap}
.sl .sl-send .sl-btns{display:flex;gap:6px;margin-inline-start:auto;flex:none}
.sl .sl-send .sl-btns .btn{flex:none;min-width:0;padding-inline:14px}
.sl .sl-priv{font-size:.7rem;margin:4px 2px 0!important}
.sl .sl-disc{font-size:.72rem;margin:8px 2px 0!important;color:var(--mut)}
.sl.sl-chat .sl-qs,.sl.sl-chat #secBar,.sl.sl-chat .sl-disc,.sl.sl-chat .sl-priv{display:none!important}
.sl.sl-chat .sl-top{margin-bottom:4px}
.sl.sl-chat #secChat{overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:0 2px;border-radius:12px}
.sl.sl-chat #secForm textarea.secin{min-height:46px}
.sl.sl-chat .sl-send{margin-top:6px}
body:has(.sl.sl-chat) .toast{inset:calc(70px + env(safe-area-inset-top)) 14px auto 14px}`;
const addCss=()=>{if(document.getElementById('sl-css'))return;const s=document.createElement('style');s.id='sl-css';s.textContent=css;document.head.appendChild(s)};
const chev=()=>typeof ico==='function'?ico('chev'):'‹';
const num=el=>{const b=el.querySelector('.secbadge');return b?parseInt(b.textContent,10)||0:0};

function lay(h){
 const t=document.createElement('template');t.innerHTML=h;const c=t.content;
 const tabs=c.querySelector('#secTabs');if(!tabs)return h;
 const root=document.createElement('div');root.className='sl';
 const chips=[...tabs.querySelectorAll('.chip[data-a="secTab"][data-v]')];
 /* 1. שורה עליונה */
 const total=chips.reduce((s,ch)=>s+num(ch),0);
 const top=document.createElement('div');top.className='sl-top';
 top.innerHTML=`<button type="button" class="chip sl-all" data-a="slAll" aria-haspopup="dialog">☰ כל הכלים${total?` <span class="secbadge">${total}</span>`:''}</button>`;
 const stop=c.querySelector('#secStopBar');if(stop&&!stop.classList.contains('card')){stop.remove();top.appendChild(stop)}
 tabs.before(top);
 /* 2. לשוניות בשורה אחת */
 tabs.classList.add('sl-row');
 /* 3. חלונית "כל הכלים" – עותקים של הלשוניות (אותה פעולה secTab), בקבוצות */
 const sh=document.createElement('div');sh.className='sl-sh'+(isOpen()?' on':'');sh.setAttribute('role','dialog');sh.setAttribute('aria-label','כל הכלים');
 let hh='<div class="sl-gr"></div><div class="sl-t"><b>כל הכלים</b><button type="button" class="btn g s" data-a="slAll" aria-label="סגירה">✕</button></div>';
 const it=ch=>{const n=num(ch),lb=[...ch.childNodes].filter(x=>!(x.classList&&x.classList.contains('secbadge'))).map(x=>x.textContent).join('').trim();
  return`<button type="button" class="sl-it${ch.classList.contains('on')?' on':''}" data-a="slTab" data-v="${ch.dataset.v}"><span>${lb.replace(/[<>&]/g,'')}</span>${n?`<span class="secbadge">${n}</span>`:chev()}</button>`};
 const byV={};chips.forEach(ch=>{byV[ch.dataset.v]=ch});
 GR.forEach(([n,ks])=>{const L=ks.map(k=>byV[k]).filter(Boolean);if(L.length)hh+=`<div class="sl-g">${n}</div>`+L.map(it).join('')});
 const rest=chips.filter(ch=>!KN.has(ch.dataset.v));if(rest.length)hh+='<div class="sl-g">עוד</div>'+rest.map(it).join('');
 const bar=c.querySelector('#secBar');
 /* "הגדרות" – בשורה העליונה (גלוי תמיד, גם במצב צ'אט) */
 const setB=bar&&bar.querySelector('[data-a="secSet"]');if(setB){setB.remove();setB.removeAttribute('style');setB.textContent='⚙ הגדרות';setB.style.minHeight='40px';top.insertBefore(setB,top.children[1]||null)}
 hh+=`<div class="sl-ft"><span>${bar?[...bar.querySelectorAll(':scope>span')].map(s=>s.textContent).join(' · ').replace(/[<>&]/g,''):''}</span><button type="button" class="chip" data-a="slSet" style="min-height:40px">⚙ הגדרות</button></div>`;
 sh.innerHTML=hh;
 const bg=document.createElement('button');bg.type='button';bg.className='sl-bg'+(isOpen()?' on':'');bg.dataset.a='slAll';bg.setAttribute('aria-label','סגירת החלונית');
 /* 4. השיחה */
 const form=c.querySelector('#secForm');
 if(form){
  const qs=form.previousElementSibling;if(qs&&qs.classList.contains('chips')&&qs.querySelector('[data-a="secQ"]'))qs.classList.add('sl-qs');
  const media=form.querySelector('#secMedia'),row=[...form.querySelectorAll(':scope>.row')].find(r=>r.querySelector('button[name="go"]'));
  if(row){const sd=document.createElement('div');sd.className='sl-send';const bt=document.createElement('div');bt.className='sl-btns';
   [...row.querySelectorAll('button[name="go"]')].forEach(b=>{b.classList.remove('grow');if(b.value==='d'){b.classList.add('s');b.textContent='🧠 חשבי לעומק';b.title='מודל איכותי – עולה יותר בתקרה'}bt.appendChild(b)});
   /* "שליחה" אחרונה (בצד השמאלי, כמו באפליקציית הודעות) */
   const go=bt.querySelector('button[value="n"]');if(go)bt.appendChild(go);
   if(media){const p=media.nextElementSibling;media.remove();sd.appendChild(media);if(p&&p.classList.contains('note')){p.classList.add('sl-priv');p.remove();sd.after(p);S._priv=p}}
   sd.appendChild(bt);row.replaceWith(sd);if(S._priv){sd.after(S._priv);S._priv=null}}
  const disc=form.nextElementSibling;if(disc&&disc.classList.contains('note')&&/איש מקצוע/.test(disc.textContent)){disc.classList.add('sl-disc');disc.textContent='כל מספר מגיע עם מקור; מספר שלא נמצא בנתונים מסומן "לא אומת". המזכירה עלולה לטעות – בהחלטה כספית, משפטית או לגבי עובד, בדקו עם איש מקצוע.'}}
 /* 5. מצב צ'אט: ברגע שיש הודעות בשיחה – ההתכתבות ממלאה את המסך (גודל נקבע אחרי הציור, fit) */
 let X0=null;try{X0=window.__sec}catch(e){}
 if(form&&c.querySelector('#secChat')&&X0&&((X0.msgs&&X0.msgs.length)||X0.sending))root.classList.add('sl-chat');
 root.appendChild(c);root.append(bg,sh);
 return root.outerHTML}
/* 16.12.2026 (בקשת בעל הפרויקט): תיבת הכתיבה גדלה עם הטקסט – עד חצי מהגובה הפנוי, ומשם נגללת בתוכה */
const box=()=>document.querySelector('#secForm textarea[name="q"],#gstfForm textarea[name="q"]');
function grow(){const t=box();if(!t)return;const y=window.scrollY,s=t.scrollTop,vh=(window.visualViewport&&visualViewport.height)||window.innerHeight,mx=Math.max(120,Math.floor(vh*.5));
 t.style.height='auto';if(!t.value){t.style.height='';t.style.overflowY='';return}
 const n=t.scrollHeight+t.offsetHeight-t.clientHeight;t.style.height=Math.min(n,mx)+'px';t.style.overflowY=n>mx?'auto':'hidden';t.scrollTop=s;if(window.scrollY!==y)window.scrollTo(0,y)}
const upd=()=>{const t=box();if(!t)return;const h=t.offsetHeight;grow();if(t.offsetHeight!==h)fit(false)};
window.__secGrow=upd;
document.addEventListener('input',e=>{if(e.target===box())upd()});
/* 16.12.2026: המסך מתרענן ברקע (התראות, תשובה שהגיעה) בזמן שכותבים – מחליפים את כל מה שמסביב לתיבה, והתיבה עצמה נשארת במקומה.
   בלי זה הטקסט נמחק, הסמן קופץ והמקלדת נסגרת. מחזיר false כשאין תיבה בפוקוס או שהמסך החדש בלי תיבה – ואז מציירים כרגיל */
window.__secKeep=h=>{const t=box(),m=document.getElementById('main');if(!t||!m||document.activeElement!==t||!m.contains(t))return false;
 const tp=document.createElement('template');tp.innerHTML=h;const n=tp.content.querySelector('#'+t.form.id+' textarea[name="q"]');if(!n)return false;
 const path=(e,top)=>{const a=[];for(;e&&e!==top;e=e.parentNode)a.push(e);return a},A=path(t,m),B=path(n,tp.content);
 if(A.length!==B.length||A.some((e,i)=>e.tagName!==B[i].tagName))return false;
 A.forEach((o,i)=>{const w=B[i];
  if(o===t)o.readOnly=n.readOnly;else{[...o.attributes].forEach(a=>{if(!w.hasAttribute(a.name))o.removeAttribute(a.name)});[...w.attributes].forEach(a=>{if(o.getAttribute(a.name)!==a.value)o.setAttribute(a.name,a.value)})}
  while(o.previousSibling)o.previousSibling.remove();while(o.nextSibling)o.nextSibling.remove();
  while(w.parentNode.firstChild!==w)o.before(w.parentNode.firstChild);while(w.nextSibling)o.parentNode.appendChild(w.nextSibling)});
 if(n.value!==t.value.replace(/^\n/,''))t.value=n.value;
 return true};
{const r0=window.render;if(typeof r0==='function')window.render=function(){const r=r0.apply(this,arguments);try{grow()}catch(e){}return r}}
/* גובה אזור ההודעות: מהמקום שלו עד מעל תיבת הכתיבה, הסרגל התחתון וכפתור ה-➕ */
function fit(end){const ch=document.querySelector('.sl.sl-chat #secChat');if(!ch)return;const f=document.getElementById('secForm');if(!f)return;
 if((window.scrollY||document.documentElement.scrollTop)>0)window.scrollTo(0,0);
 const bar=document.querySelector('.bar:not(.wbar)'),bh=bar&&getComputedStyle(bar).display!=='none'?bar.offsetHeight+26:12;
 const top=ch.getBoundingClientRect().top,fh=f.getBoundingClientRect().bottom-ch.getBoundingClientRect().bottom;
 const H=Math.max(document.activeElement===box()?90:180,Math.floor(window.innerHeight-top-fh-bh-8));const was=ch.scrollHeight-ch.scrollTop-ch.clientHeight<40;ch.style.height=H+'px';
 if(end||was)ch.scrollTop=ch.scrollHeight;
 /* מסך נמוך (מקלדת פתוחה): התיבה שכותבים בה נשארת גלויה מעל הסרגל */
 const t=box();if(t&&document.activeElement===t){const ov=t.getBoundingClientRect().bottom-(window.innerHeight-bh+10);if(ov>0)window.scrollBy(0,Math.ceil(ov))}}
window.addEventListener('resize',()=>{grow();fit(false)});

const f=V.sec;
if(typeof f==='function'){addCss();V.sec=function(){const r=f.apply(this,arguments);try{if(r&&typeof r.h==='string'&&r.h.includes('id="secTabs"')){r.h=lay(r.h);
 /* הלשונית הפתוחה – לתצוגה בשורה הנגללת (בלי לגלול את הדף) */
 setTimeout(()=>{try{fit(true)}catch(e){}},0);setTimeout(()=>{try{fit(true)}catch(e){}},90);
 setTimeout(()=>{try{const o=document.querySelector('#secTabs.sl-row .chip.on'),rw=o&&o.parentNode;if(o&&rw){const a=o.getBoundingClientRect(),b=rw.getBoundingClientRect();if(a.left<b.left||a.right>b.right)rw.scrollLeft+=a.left<b.left?a.left-b.left-8:a.right-b.right+8}}catch(e){}},0)}}catch(e){try{console.warn('sec-layout',e)}catch(_){}}return r}}
const tog=on=>document.querySelectorAll('.sl-sh,.sl-bg').forEach(e=>e.classList.toggle('on',on));
ACT.slAll=()=>{S.open=isOpen()?null:cur();tog(isOpen())};
ACT.slTab=el=>{S.open=null;tog(false);const b=document.querySelector(`#secTabs [data-a="secTab"][data-v="${el.dataset.v}"]`);if(b&&typeof ACT.secTab==='function')ACT.secTab(b)};
ACT.slSet=()=>{S.open=null;tog(false);if(typeof ACT.secSet==='function')ACT.secSet(document.querySelector('[data-a="secSet"]')||{dataset:{}})};
})();
