/* PI:PROMO – מבצע ללקוחות פרטיים מתוך תמחור חשבונית (2.12.2026, בקשת בעל העסק). נטען אחרי pricing.js.
   בכל שורה של מוצר קיים: "＋ מבצע" / המבצע שכבר חל על המוצר → מסך המבצע (piPro): מבצע חדש, עריכה (כולל תאריכים),
   צירוף למבצע קיים, הוצאת המוצר ממבצע. שמירה → piPromo בשרת (אותו אוסף promo של מבצעי הקופה, עובד עם prc או מנהל),
   ומסומן "ממתין לכספית" (cx:'q') – ההעברה לכספית בשלב ב'. בסוף: "הדפס מבצע" (פתק מדף, ממולא מהמבצע) – וחזרה לחשבונית.
   סוגים: fixed (מחיר מבצע ליחידה), nForX (כמות במחיר, cnt), pct (אחוז הנחה). מחירים בשרת באגורות, כאן בש"ח.
   piEd נשאר ב-NAV (כמו בפתק המדף) – הנעילה והפעימה של החשבונית ממשיכות; טיוטה נשמרת לפני המעבר. */
(function(){
'use strict';
const PI=window.PI;
if(!PI||typeof V==='undefined'||typeof ACT==='undefined'||typeof PI.ed!=='function')return;
/* 8.12.2026: ask של האפליקציה מקבלת פונקציה ולא מחזירה Promise (await ask תמיד עצר את הפעולה) – askP ממשיך רק אחרי "כן" */
const askP=(msg,ok)=>new Promise(r=>ask(msg,()=>r(true),ok));
const e_=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fnc=(n,d)=>{d=d||{};if(typeof SY!=='undefined'&&SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return fnCall(n,d)};
const sh=a=>{const v=Math.round(+a||0)/100;return(Number.isInteger(v)?String(v):v.toFixed(2))};
const num=v=>{const s=String(v==null?'':v).replace(',','.').replace(/[^\d.]/g,'');if(!s||!/^\d*\.?\d*$/.test(s))return null;const n=Number(s);return Number.isFinite(n)?n:null};
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'});
const dd=d=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(d||'');return m?`${+m[3]}.${+m[2]}.${m[1].slice(2)}`:''};
const TN={fixed:'מחיר מבצע ליחידה',nForX:'כמות במחיר',pct:'אחוז הנחה'};
function txt(p){if(!p)return'';if(p.type==='fixed')return sh(p.price)+' ₪ ליחידה';if(p.type==='nForX')return(p.cnt||'?')+' ב-'+sh(p.price)+' ₪';if(p.type==='pct')return p.pct+'% הנחה';
 if(p.type==='amt')return'הנחה של '+sh(p.amt)+' ₪';if(p.type==='bxgy')return'קנה וקבל';if(p.type==='bundle')return'חבילה';return'מבצע'}
const dates=p=>p.from&&p.to?`${dd(p.from)} – ${dd(p.to)}`:p.to?'עד '+dd(p.to):p.from?'מ-'+dd(p.from):'בלי תאריכים';
const liveNow=(p,t)=>p.on===true&&(!p.from||p.from<=t)&&(!p.to||p.to>=t);

/* ---------- המבצעים של מוצרי החשבונית: פעם אחת אחרי הכניסה, ומחדש אחרי כל שמירה ---------- */
const pidsOf=e=>[...new Set((e.L||[]).filter(l=>l&&l.pid&&!l.skip).map(l=>l.pid))].slice(0,100);
function load(e,force){if(!e||!e.pro||!e.L||e.lost)return Promise.resolve();
 if(e.PR&&!force&&e.PR.k===pidsOf(e).join(','))return Promise.resolve();
 if(e.PRq&&!force)return e.PRq;
 const k=pidsOf(e).join(',');
 const q=e.PRq=fnc('piPromo',{op:'get',pids:pidsOf(e)}).then(r=>{e.PR={k,pr:Array.isArray(r&&r.pr)?r.pr:[],all:Array.isArray(r&&r.all)?r.all:[],t:r&&r.today||today(),err:''}})
  .catch(x=>{e.PR={k,pr:[],all:[],t:today(),err:x&&x.offline?x.message:'טעינת המבצעים נכשלה'}})
  .finally(()=>{if(e.PRq===q)e.PRq=null;try{const c=cur();if(PI.ed()===e&&(c.v==='piEd'||c.v==='piPro'))rerender()}catch(x){}});
 return q}
const mine=(e,pid)=>e&&e.PR?e.PR.pr.filter(p=>Array.isArray(p.mine)&&p.mine.includes(pid)):[];
/* "הדפס מבצע" בשורה: המבצע הפעיל (או הבא) על המוצר, מהסוגים שאפשר להדפיס מהם */
PI.proOf=i=>{try{const e=PI.ed(),l=e&&e.L&&e.L[i];if(!l||!l.pid)return null;const t=e.PR&&e.PR.t||today();
 const L=mine(e,l.pid).filter(p=>p.ed&&p.on===true);return L.find(p=>liveNow(p,t))||L[0]||null}catch(x){return null}};

/* ---------- בשורה ---------- */
PI.proH=(e,l,i)=>{if(!e||!e.pro)return'';const dis=e.lost?' disabled':'';
 if(!l.pid)return'<small class="sm">מבצע – אחרי שהמוצר נשמר במלאי (סיום ושמירה)</small>';
 if(!e.PRq&&(!e.PR||e.PR.k!==pidsOf(e).join(',')))setTimeout(()=>load(e),0);
 const L=mine(e,l.pid),t=e.PR&&e.PR.t||today();
 const tags=L.map(p=>`<small class="sm"><span class="tag ${liveNow(p,t)?'t3':'t1'}">${liveNow(p,t)?'במבצע':p.on?'מבצע עתידי':'מבצע כבוי'}</span> ${e_(txt(p))} · ${e_(dates(p))}</small>`).join('');
 return`<div class="pro">${tags}<button type="button" class="btn g s" data-a="piPro" data-x="${i}"${dis}>${L.length?'מבצע – עריכה / צירוף':'＋ הוספת מבצע'}</button></div>`};
ACT.piPro=el=>{const e=PI.ed(),i=+el.dataset.x,l=e&&e.L&&e.L[i];if(!l||!l.pid||e.lost||e.fin)return;PI.save();
 F={i,pid:l.pid,mode:'list',f:null,msg:'',busy:0};load(e);go('piPro',String(i))};

/* ---------- מסך המבצע ---------- */
let F=null;
const reg=(e,i)=>{const l=e.L[i],p=PI.prodOf(i);return l&&l.price!=null?l.price:p&&p.price!=null?p.price:null};
function fNew(e,i){const l=e.L[i],p=PI.prodOf(i);return{id:'',n:String(l.nm||p&&p.name||l.n||'').slice(0,80),type:'fixed',price:'',cnt:'3',tot:'',pct:'',from:today(),to:'',on:true,np:1}}
function fOf(p){return{id:p.id,n:String(p.n||'').slice(0,80),type:p.type,price:p.type==='fixed'?sh(p.price):'',cnt:p.type==='nForX'?String(p.cnt||''):'3',tot:p.type==='nForX'?sh(p.price):'',pct:p.type==='pct'?String(p.pct):'',from:p.from||'',to:p.to||'',on:p.on===true,np:p.np||1,nc:p.nc||0}}
const card=(p,t,x)=>`<div class="li" style="cursor:default;flex-wrap:wrap"><div class="m"><b>${e_(p.n||'מבצע')} <span class="tag ${liveNow(p,t)?'t3':'t1'}">${liveNow(p,t)?'פעיל':p.on?'עתידי':'כבוי'}</span>${p.cx==='q'?' <span class="tag">ממתין לכספית</span>':p.cx==='ed'?' <span class="tag">שונה אחרי ההעברה – לעדכן בכספית ידנית</span>':''}</b><small>${e_(txt(p))} · ${e_(dates(p))}${p.np>1?` · ${p.np} מוצרים`:''}${p.nc?' · לפי קטגוריה':''}</small></div><div class="row" style="gap:4px;flex:none;flex-wrap:wrap">${x}</div></div>`;
function formH(e,f){const R=reg(e,F.i),dis=F.busy?' disabled':'';
 const ch=(k,n)=>`<label class="chip"><input type="radio" name="pt" value="${k}" data-c="piProT"${f.type===k?' checked':''}${dis}> ${n}</label>`;
 const inp=(lb,k,v,a)=>`<label class="f"><span>${lb}</span><input data-i="piProF" data-k="${k}" value="${e_(v)}" autocomplete="off" ${a||''}${dis}></label>`;
 let val='';
 if(f.type==='fixed')val=inp('מחיר מבצע ליחידה (₪, כולל מע"מ)','price',f.price,'inputmode="decimal" dir="ltr"');
 else if(f.type==='nForX')val=`<div class="row">${inp('כמות','cnt',f.cnt,'inputmode="numeric" dir="ltr"')}${inp('מחיר לכל הכמות (₪)','tot',f.tot,'inputmode="decimal" dir="ltr"')}</div>`;
 else val=inp('אחוז הנחה','pct',f.pct,'inputmode="decimal" dir="ltr"');
 return`<form data-f="piProS"><div class="card"><h3 style="margin-top:0">${f.id?'עריכת מבצע':'מבצע חדש'}</h3>
  ${f.id&&f.np>1?`<p class="note" style="color:var(--warn)">המבצע חל על ${f.np} מוצרים – השינוי יחול על כולם.</p>`:''}${f.nc?'<p class="note" style="color:var(--warn)">המבצע חל על קטגוריה שלמה – השינוי יחול על כל המוצרים בה.</p>':''}
  ${inp('שם המבצע','n',f.n,'maxlength="80"')}
  <div style="margin:6px 0 10px"><span class="note">סוג המבצע</span><div class="row" style="flex-wrap:wrap;gap:6px">${ch('fixed',TN.fixed)}${ch('nForX',TN.nForX)}${ch('pct',TN.pct)}</div></div>
  ${val}${R!=null?`<small class="sm">מחיר רגיל לצרכן: ${sh(Math.round(R*100))} ₪</small>`:''}
  <div class="row">${inp('מתאריך','from',f.from,'type="date"')}${inp('עד תאריך','to',f.to,'type="date"')}</div>
  <label class="chip"><input type="checkbox" data-c="piProOn"${f.on?' checked':''}${dis}> פעיל</label>
  <p class="note">ללקוחות פרטיים: נשמר במבצעי הקופה, ומסומן "ממתין לכספית" עד שההעברה לכספית תיבנה.</p>
  ${F.msg?`<p class="note" role="alert" style="color:var(--bad)">${e_(F.msg)}</p>`:''}
  <div class="row"><button class="btn grow"${dis}>${F.busy?'שומר…':'שמירה'}</button><button type="button" class="btn g grow" data-a="piProX"${dis}>ביטול</button></div></div></form>`}
V.piPro=a=>{const T='מבצע ללקוחות פרטיים',e=PI.ed();
 if(!e||!e.L||!F||String(F.i)!==String(a)||!e.L[F.i]||e.L[F.i].pid!==F.pid)return{t:T,h:'<div class="card"><p>החשבונית כבר לא פתוחה.</p><button class="btn g w" data-a="back">חזרה</button></div>'};
 const l=e.L[F.i],p=PI.prodOf(F.i),name=l.nm||p&&p.name||l.n||'',t=e.PR&&e.PR.t||today();
 const top=`<div class="card"><b>${e_(name)}</b>${l.bc?`<small class="note" dir="ltr" style="display:block">${e_(l.bc)}</small>`:''}</div>`;
 if(F.mode==='form')return{t:T,s:name,h:top+formH(e,F.f)};
 const back='<button type="button" class="btn g w" data-a="piProB" style="margin-top:8px">חזרה לתמחור</button>';
 if(F.mode==='done'){const pr=F.done,can=typeof PI.shelfOk==='function'&&PI.shelfOk();
  return{t:T,s:name,h:top+`<div class="card" role="status"><h3 style="margin-top:0">✓ ${e_(F.msg||'המבצע נשמר')}</h3>${pr?card(pr,t,''):''}<p class="note">יעבור לכספית בשלב הבא (מסומן "ממתין לכספית").</p>
   ${pr&&can&&pr.on?'<button type="button" class="btn w" data-a="piProP">הדפס מבצע</button>':pr&&pr.on&&e.lost?'<p class="note">החשבונית כבר לא אצלך – אי אפשר להדפיס מכאן. אפשר להדפיס מ"מבצע למדף".</p>':''}${back}</div>`}}
 if(!e.PR)return{t:T,s:name,h:top+'<div class="empty">טוען מבצעים…</div>'+back};
 const M=mine(e,F.pid),ids=new Set(M.map(x=>x.id));
 const mH=M.length?M.map(x=>card(x,t,(x.ed?`<button type="button" class="btn s g" data-a="piProE" data-id="${e_(x.id)}">עריכה</button>`:'<small class="note">נערך ב"ניהול מכירה"</small>')
   +(x.ed&&!x.nc&&x.np>0?`<button type="button" class="btn s g" data-a="piProD" data-id="${e_(x.id)}">הוצא את המוצר</button>`:''))).join(''):'<div class="empty">אין מבצע על המוצר</div>';
 const O=e.PR.all.filter(x=>!ids.has(x.id));
 const aH=O.length?`<details class="card"${M.length?'':' open'}><summary><b>צירוף למבצע קיים</b> <small class="note">(${O.length})</small></summary>${O.map(x=>card(x,t,`<button type="button" class="btn s" data-a="piProA" data-id="${e_(x.id)}">צרף</button>`)).join('')}</details>`:'';
 return{t:T,s:name,h:top+(e.PR.err?`<div class="card" style="border-color:var(--bad)"><b>${e_(e.PR.err)}</b> <button type="button" class="btn s g" data-a="piProR">נסו שוב</button></div>`:'')
  +`<div class="card"><h3 style="margin-top:0">מבצעים על המוצר</h3>${mH}<button type="button" class="btn w" data-a="piProN" style="margin-top:8px">＋ מבצע חדש למוצר</button></div>`+aH+back}};
const reload=async()=>{const e=PI.ed();if(e)await load(e,true)};
ACT.piProR=()=>reload();
ACT.piProB=()=>goBack();
ACT.piProN=()=>{const e=PI.ed();if(!e||!F)return;F.f=fNew(e,F.i);F.mode='form';F.msg='';rerender()};
ACT.piProE=el=>{const e=PI.ed();if(!e||!F)return;const p=mine(e,F.pid).find(x=>x.id===el.dataset.id);if(!p||!p.ed)return;F.f=fOf(p);F.mode='form';F.msg='';rerender()};
ACT.piProX=()=>{if(!F)return;F.mode='list';F.msg='';rerender()};
CHG.piProT=el=>{if(!F||!F.f)return;F.f.type=el.value;rerender()};
CHG.piProOn=el=>{if(F&&F.f)F.f.on=!!el.checked};
INP.piProF=el=>{if(F&&F.f)F.f[el.dataset.k]=String(el.value||'')};
CHG.piProF=el=>{if(F&&F.f)F.f[el.dataset.k]=String(el.value||'')};
/* בדיקה במכשיר (השרת בודק שוב): מחזיר { p } לשליחה או { er } */
function chk(f){const n=String(f.n||'').replace(/\s+/g,' ').trim().slice(0,80);if(!n)return{er:'כתבו שם למבצע'};
 const p={n,type:f.type,on:!!f.on};
 if(f.type==='fixed'){const v=num(f.price);if(!(v>0))return{er:'כתבו מחיר מבצע'};p.price=Math.round(v*100)}
 else if(f.type==='nForX'){const c=num(f.cnt),v=num(f.tot);if(!(Number.isInteger(c)&&c>=2&&c<=100))return{er:'כמות – 2 עד 100'};if(!(v>0))return{er:'כתבו מחיר לכל הכמות'};p.cnt=c;p.price=Math.round(v*100)}
 else if(f.type==='pct'){const v=num(f.pct);if(!(v>0&&v<100))return{er:'אחוז הנחה – בין 1 ל-99'};p.pct=Math.round(v*100)/100}
 else return{er:'בחרו סוג מבצע'};
 if(f.from)p.from=f.from;if(f.to)p.to=f.to;
 if(p.from&&p.to&&p.from>p.to)return{er:'תאריך הסיום לפני ההתחלה'};
 if(!f.id&&p.to&&p.to<today())return{er:'תאריך הסיום כבר עבר'};
 return{p}}
async function write(d,ok){const e=PI.ed();if(!e||!F||F.busy)return;F.busy=1;F.msg='';rerender();
 try{const r=await fnc('piPromo',d);await load(e,true);const id=r&&r.id||d.id;F.busy=0;F.done=mine(e,F.pid).find(x=>x.id===id)||(e.PR&&e.PR.all||[]).find(x=>x.id===id)||null;
  F.mode=d.op==='det'?'list':'done';F.msg=ok;if(d.op==='det'&&typeof toast==='function')toast(ok);rerender()}
 catch(x){F.busy=0;F.msg=x&&x.message||'השמירה נכשלה';if(F.mode!=='form'&&typeof toast==='function')toast(F.msg);rerender()}}
FRM.piProS=()=>{if(!F||!F.f)return;const r=chk(F.f);if(r.er){F.msg=r.er;rerender();return}
 const d={op:'set',pid:F.pid,p:r.p};if(F.f.id)d.id=F.f.id;write(d,F.f.id?'המבצע עודכן':'המבצע נשמר')};
ACT.piProA=async el=>{if(!F)return;const e=PI.ed(),p=e&&e.PR&&e.PR.all.find(x=>x.id===el.dataset.id);if(!p)return;
 if(!(await askP(`לצרף את המוצר למבצע "${p.n||''}" (${txt(p)})?`)))return;write({op:'att',id:p.id,pid:F.pid},'המוצר צורף למבצע')};
ACT.piProD=async el=>{if(!F)return;const e=PI.ed(),p=mine(e,F.pid).find(x=>x.id===el.dataset.id);if(!p)return;
 if(!(await askP(p.np>1?`להוציא את המוצר מהמבצע "${p.n||''}"? שאר המוצרים נשארים במבצע.`:`להוציא את המוצר מהמבצע "${p.n||''}"? זה המוצר היחיד בו – המבצע ייכבה.`)))return;
 write({op:'det',id:p.id,pid:F.pid},'המוצר הוצא מהמבצע')};
/* הדפסה: חזרה לחשבונית ומשם לפתק המבצע (ממולא מהמבצע) – אחרי האישור בפתק חוזרים לחשבונית (pricing.js, RT) */
ACT.piProP=()=>{if(!F||!F.done)return;const i=F.i,pr=F.done;F=null;goBack();setTimeout(()=>{try{PI.prS(i,pr)}catch(x){}},0)};
})();
