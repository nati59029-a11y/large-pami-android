/* OX-FLOW – "הזמנה חדשה" בשלבים (16.12.2026, בקשת בעל הפרויקט: "רק שורה אחת למילוי"). קובץ עצמאי, נטען אחרון (אחרי ox-layout.js).
   לא משנה נתונים, שרת או חישובים – רק מסדר מחדש את הטופס שכבר נבנה (V.oxNew של כל הקבצים), ומשתמש באותן פעולות בדיוק:
   1. חיפוש לקוח: שורה אחת – שם, טלפון, כתובת, עיר, ע.מ, ת"ז, איש קשר. פרטיים ועסקיים יחד; התאמה מדויקת ראשונה. ליד: "לקוח חדש".
   2. לקוח חדש: בוחרים פרטי / עסקי. פרטי – הטופס הקיים (שם, טלפון, כתובת, אשראי) ו"שמור לקוח" (saveCust עם fill – לא דורס לקוח קיים).
      עסקי – מסך הלקוח העסקי הקיים (V.obNew), שחוזר להזמנה עם הלקוח.
   3. כמה סניפים ואין סניף להזמנה – שואלים לאיזה סניף, ורק אז ההזמנה מתחילה.
   4. ההזמנה: כרטיס לקוח קצר, שורת מוצר אחת (חיפוש חכם הקיים; הדבקת רשימה עם כמה שורות → זיהוי הרשימה הקיים),
      "＋ הוסף שורה" (מוצר שלא נמצא, עם ספק), שורות קצרות: שם, כמות (חבילות / קרטונים), מחיר כטקסט – לחיצה לשינוי. סיכום, הערה ושמירה בתחתית.
      כל השאר (פרטי לקוח עסקי, כתובת לסניף, קווים וכו') – נשאר, מקופל ב"פרטים נוספים להזמנה".
   כל תקלה – מוצג הטופס המקורי כמו שהוא. */
(()=>{
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined'||!window.__ox||typeof V.oxNew!=='function')return;
const O=window.__ox;
const C=()=>window.__oc||{};
const dg=s=>String(s==null?'':s).replace(/\D/g,'');
const ph=s=>{let d=dg(s);if(/^972\d{8,9}$/.test(d))d='0'+d.slice(3);return d};
const nm=s=>String(s==null?'':s).toLowerCase().replace(/["'״׳.,\-()]/g,' ').replace(/\s+/g,' ').trim();
const n3=x=>Math.round(x*1000)/1000;
const prod=id=>(O.P||[]).find(p=>p.id===id);
const css=`.oxf-row{display:flex;gap:8px;align-items:flex-end}.oxf-row>.f{flex:1;margin:0}
.oxf-row>.btn{flex:none;white-space:nowrap;min-height:48px}
.oxf-cust .row{margin-top:8px;gap:6px}.oxf-cust .row .btn{flex:1}
.oxf-cust .m{min-width:0}.oxf-cust small{display:block;color:var(--mut,#888)}
.oxf-ln{margin:6px 0;padding:10px 12px}.oxf-ln .h{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
.oxf-ln .x{flex:none;border:0;background:none;color:var(--mut,#888);font-size:1.2rem;min-width:40px;min-height:40px;cursor:pointer}
.oxf-ln .q{display:flex;gap:8px;align-items:flex-end;margin-top:4px}.oxf-ln .q .f{margin:0}
.oxf-ln .q .f input{max-width:110px}
.oxf-pr{border:0;background:none;color:var(--acc);text-decoration:underline;min-height:44px;padding:0 4px;cursor:pointer;font:inherit}
.oxf-lt{margin-inline-start:auto;align-self:center;font-weight:700}
.oxf-pop{background:var(--card);border:1px solid var(--acc);border-radius:14px;padding:10px;margin-top:8px}.oxf-pop .f{margin:6px 0}.oxf-pv{display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap}
.oxf.oxf-m #obsum{cursor:pointer}
.oxf-warn{color:var(--bad);font-size:.8rem;display:block}
.oxf-type{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0}.oxf-type .btn{min-height:70px;font-size:1.05rem}
#oxq.oxf-q{resize:none;overflow:hidden;min-height:48px;line-height:1.4;font:inherit}`;
const st=()=>{if(!document.getElementById('oxfcss')){const s=document.createElement('style');s.id='oxfcss';s.textContent=css;document.head.appendChild(s)}};

/* ---------- 1. חיפוש לקוח ---------- */
const F={q:'',srv:null,srvQ:''};
function cFields(c){const T=[c.name,c.bn,[c.fn,c.ln].filter(Boolean).join(' '),c.ln,c.ct,c.mail,c.addr,c.st,c.city];
 (Array.isArray(c.cts)?c.cts:[]).forEach(x=>{if(x)T.push(x.n,x.mail)});(Array.isArray(c.addrs)?c.addrs:[]).forEach(x=>{if(x)T.push(x.nm,x.st,x.city)});
 const N=[c.phone,c.vat,c.tz].concat(Array.isArray(c.phs)?c.phs:[]);(Array.isArray(c.cts)?c.cts:[]).forEach(x=>{if(x)N.push(x.ph)});
 return{T:T.map(nm).filter(Boolean),N:N.map(ph).filter(Boolean)}}
function cScore(c,q){const qd=ph(q),qn=nm(q),f=cFields(c);let s=0;
 if(qd.length>=3&&qd.length>=q.replace(/[\s\-+]/g,'').length*0.7){for(const n of f.N){if(n===qd)s=Math.max(s,100);else if(n.startsWith(qd))s=Math.max(s,60);else if(n.includes(qd))s=Math.max(s,40)}return s}
 if(!qn)return 0;
 for(const t of f.T){if(t===qn)return 100;if(t.startsWith(qn))s=Math.max(s,70);else if(t.includes(qn))s=Math.max(s,50)}
 if(s)return s;
 const QW=qn.split(' '),FW=[...new Set(f.T.join(' ').split(' '))];
 if(QW.every(w=>FW.some(x=>x.startsWith(w))))return 45;
 const PM=window.ProdMatch;if(PM&&QW.every(w=>w.length>=2&&FW.some(x=>{try{return PM.tokScore(w,x)>=0.8}catch(e){return false}})))return 25;
 return 0}
function cFind(q){const L=(C().L||[]).filter(c=>!c.mv);const R=L.map(c=>({c,s:cScore(c,q)})).filter(x=>x.s>0);
 if(F.srv&&F.srvQ===q)F.srv.forEach(c=>{if(!R.some(x=>x.c.id===c.id))R.push({c,s:90})});
 return R.sort((a,b)=>b.s-a.s||String(a.c.name||'').localeCompare(String(b.c.name||''),'he')).slice(0,12).map(x=>x.c)}
const cTag=c=>c.wholesale===true?'<span class="tag t1">לקוח עסקי</span>':'<span class="tag">פרטי</span>';
const cSub=c=>[c.phone,c.ct&&c.wholesale===true?'איש קשר: '+c.ct:'',c.addr||[c.st,c.city].filter(Boolean).join(', '),c.vat?'ע.מ '+c.vat:''].filter(Boolean).map(esc).join(' · ');
/* 16.12.2026 (בקשת בעל הפרויקט): השורה ריקה – הלקוחות האחרונים שהזמינו (מההזמנות שכבר נטענו), לחיצה = ישר להזמנה שלהם */
const cHitH=(c,x)=>`<button type="button" class="li" data-a="oxfPick" data-id="${esc(c.id)}"><div class="m"><b>${esc(c.name||c.bn||'')}</b> ${cTag(c)}<small>${x?x+' · ':''}${cSub(c)}</small></div>${typeof ico==='function'?ico('chev','chev'):''}</button>`;
function recentH(){const L=C().L||[],seen=new Set(),out=[];
 [...(O.L||[])].filter(o=>o&&o.custId&&o.status!=='cancel').sort((a,b)=>(b.at||0)-(a.at||0)).forEach(o=>{if(out.length>=8||seen.has(o.custId))return;seen.add(o.custId);const c=L.find(x=>x.id===o.custId&&!x.mv);if(c)out.push([c,o])});
 if(!out.length)return '';const d=t=>{try{return new Date(t).toLocaleDateString('he-IL',{day:'numeric',month:'numeric'})}catch(e){return ''}};
 return `<div class="sec"><h3>לקוחות אחרונים</h3></div>`+out.map(([c,o])=>cHitH(c,o.at?'הזמנה אחרונה '+d(o.at):'')).join('')}
function cHitsH(){const q=F.q.trim();if(!q)return C().L?recentH():'<p class="note">טוען לקוחות…</p>';
 if(!C().L)return '<p class="note">טוען לקוחות…</p>';
 const R=cFind(q);return R.length?R.map(c=>cHitH(c)).join('')
  :'<p class="note">לא נמצא לקוח. אפשר להקים לקוח חדש.</p>'}
const custH=()=>`<div class="card"><div class="oxf-row"><label class="f"><span>לקוח – שם, טלפון, כתובת, ע.מ או כל פרט אחר</span><input data-i="oxfQ" id="oxfq" value="${esc(F.q)}" autocomplete="off" enterkeyhint="search"></label><button type="button" class="btn" data-a="oxfNew">＋ לקוח חדש</button></div><div id="oxfhits">${cHitsH()}</div></div>`;
INP.oxfQ=el=>{F.q=el.value;const h=document.getElementById('oxfhits');if(h)h.innerHTML=cHitsH();
 const d=ph(el.value);if(d.length>=9&&d.length<=10&&typeof fnCall==='function'){const my=el.value;fnCall('findCust',{q:d}).then(r=>{if(F.q!==my)return;F.srv=(r&&r.list||[]).filter(c=>c&&c.id&&!c.mv);F.srvQ=my.trim();const h2=document.getElementById('oxfhits');if(h2)h2.innerHTML=cHitsH()}).catch(()=>{})}};
ACT.oxfPick=el=>{const D=O.draft;if(!D)return;const id=el.dataset.id,c=(C().L||[]).find(x=>x.id===id)||(F.srv||[]).find(x=>x.id===id);D.fNew='';F.q='';F.srv=null;
 if(typeof ACT.obPick==='function')return ACT.obPick({dataset:{id}});if(c){D.cHits=[c];ACT.ocPick({dataset:{id}})}};

/* ---------- 2. לקוח חדש ---------- */
ACT.oxfNew=()=>{const D=O.draft;if(!D)return;D.fNew='t';const q=F.q.trim(),d=ph(q);
 if(d.length>=9&&d.length>=q.replace(/[\s\-+]/g,'').length*0.7){if(!String(D.phone||'').trim()){D.phone=q;if(typeof INP.oxD==='function')try{INP.oxD({dataset:{k:'phone'},value:q})}catch(e){}}}
 else if(q){const w=q.split(/\s+/);if(!D.fn&&!D.ln){D.fn=w[0]||'';D.ln=w.slice(1).join(' ')}D.obq=q}
 rerender()};
ACT.oxfType=el=>{const D=O.draft;if(!D)return;if(el.dataset.v==='b'){D.fNew='';if(typeof ACT.obNew==='function')return ACT.obNew({dataset:{v:'ord'}});return}D.fNew='p';rerender()};
ACT.oxfBack=()=>{const D=O.draft;if(!D)return;D.fNew='';rerender()};
const typeH=()=>`<div class="card"><b>לקוח חדש – איזה סוג?</b><div class="oxf-type"><button type="button" class="btn g" data-a="oxfType" data-v="p">לקוח פרטי</button><button type="button" class="btn g" data-a="oxfType" data-v="b">לקוח עסקי</button></div><button type="button" class="btn g s w" data-a="oxfBack">חזרה לחיפוש</button></div>`;
ACT.oxfSaveP=async el=>{const D=O.draft;if(!D)return;if(typeof window.__custJoin==='function')window.__custJoin(D);
 const t=k=>String(D[k]||'').trim();if(!t('fn'))return toast('חסר שם פרטי');if(!t('ln'))return toast('חסר שם משפחה');if(!ph(t('phone')))return toast('חסר טלפון');
 const cust={name:t('name')||[t('fn'),t('ln')].join(' '),phone:t('phone')};['fn','ln','st','city','fl','apt','mail','tz'].forEach(k=>{if(t(k))cust[k]=t(k)});
 if(t('addr')&&!cust.st)cust.addr=t('addr');const xp=(D.phs||[]).map(v=>String(v||'').trim()).filter(Boolean);if(xp.length)cust.phs=xp;
 if(cust.st&&!cust.city)return toast('כתובת: חסרה עיר');
 if(Array.isArray(D.cBrs)&&D.cBrs.length)cust.brs=D.cBrs.slice();
 const a=D.asNew?{cust,asNew:true}:{cust,fill:true};
 el.disabled=true;try{const r=await fnCall('saveCust',a);const id=r&&r.id;if(!id)throw new Error('השמירה נכשלה');toast('הלקוח נשמר');
  try{if(typeof window.__ocLoad==='function')await window.__ocLoad(true)}catch(e){}
  if(O.draft!==D)return;D.fNew='';const c=(C().L||[]).find(x=>x.id===id);
  if(typeof ACT.obPick==='function')await ACT.obPick({dataset:{id}});else if(c){D.cHits=[c];ACT.ocPick({dataset:{id}})}else rerender()}
 catch(e){el.disabled=false;toast(e&&e.message||'השמירה נכשלה')}};

/* ---------- 3. סניף ---------- */
const mgr=()=>{try{return isA()||!!(SY&&SY.sa)}catch(e){return false}};
const allBr=()=>{try{return(typeof brAll==='function'?brAll():[]).filter(b=>b&&b.on&&b.id)}catch(e){return[]}};
const brChips=(sel,act,ro,extra)=>`<div class="chips" role="group" aria-label="סניפים">${allBr().map(b=>{const on=sel.includes(b.id);return `<button type="button" class="chip${on?' on':''}" data-a="${act}" data-id="${esc(b.id)}"${extra||''} aria-pressed="${on}"${ro?' disabled':''}>${on?'✓ ':''}${esc(b.name)}</button>`}).join('')}</div>`;
const custOf=id=>{if(!id)return null;const b=window.__obBiz;return(C().L||[]).find(x=>x.id===id)||(b&&b.B&&b.B.c&&b.B.c[id])||null};
const cBrs=D=>{const c=custOf(D.custId);return c&&Array.isArray(c.brs)?c.brs:[]};
ACT.oxfPBr=el=>{const D=O.draft;if(!D)return;const L=D.cBrs=Array.isArray(D.cBrs)?D.cBrs:[],id=el.dataset.id,i=L.indexOf(id);if(i>=0)L.splice(i,1);else L.push(id);rerender()};
// לקוח עסקי: אותן בחירות בטופס הקיים (B.f של ord-biz). שיוך קיים – רק מנהל משנה
ACT.oxfOBr=el=>{const b=window.__obBiz,F=b&&b.B&&b.B.f;if(!F)return;if(!Array.isArray(F.brs))F.brs=[];const id=el.dataset.id,i=F.brs.indexOf(id);if(i>=0)F.brs.splice(i,1);else F.brs.push(id);rerender()};
{const v1=V.obNew;if(typeof v1==='function')V.obNew=function(){const r=v1.apply(this,arguments);try{const b=window.__obBiz,F=b&&b.B&&b.B.f;if(!r||!r.h||!F||allBr().length<2||window.__oxFlowOff)return r;const ro=!mgr()&&F.id&&(F.brs0||[]).length;
 const h=`<div class="sec"><h3>סניפים של הלקוח</h3></div><div class="card"><p class="note" style="margin:0 0 4px">לאיזה סניף הלקוח שייך? אפשר כמה. בהזמנה – רק הסניפים שלו.${ro?' שינוי – מנהל בלבד.':''}</p>${brChips(F.brs||[],'oxfOBr',ro)}</div>`;
 const k='<div class="sec"><h3>תנאי תשלום</h3></div>';r.h=r.h.includes(k)?r.h.replace(k,h+k):r.h.replace('<button class="btn w" data-a="obSave">',h+'<button class="btn w" data-a="obSave">')}catch(e){}return r}}
// כרטיס לקוח: השיוך לסניפים – לחיצה שומרת מיד. לקוח עם שיוך – רק מנהל משנה (השרת אוכף)
// בחירה של כמה סניפים ואז "שמור שיוך" (בדיקה עצמאית: שמירה בכל לחיצה נעלה עובד אחרי הסניף הראשון)
let CB=null;
ACT.oxfCBr=el=>{const id=el.dataset.c,c=custOf(id);if(!c)return;if(!CB||CB.id!==id)CB={id,L:Array.isArray(c.brs)?c.brs.slice():[]};const b=el.dataset.id,i=CB.L.indexOf(b);if(i>=0)CB.L.splice(i,1);else CB.L.push(b);rerender()};
ACT.oxfCBrS=async el=>{const id=el.dataset.c,c=custOf(id);if(!c||!CB||CB.id!==id)return;const L=CB.L.slice();
 el.disabled=true;try{await fnCall('saveCust',{id,cust:{brs:L}});c.brs=L;const bz=window.__obBiz;if(bz&&bz.B&&bz.B.c&&bz.B.c[id])bz.B.c[id].brs=L;CB=null;toast('השיוך נשמר');rerender()}catch(e){el.disabled=false;toast(e&&e.message||'השמירה נכשלה')}};
{const v2=V.ocCard;if(typeof v2==='function')V.ocCard=function(id){const r=v2.apply(this,arguments);try{const c=custOf(id);if(!r||!r.h||!c||allBr().length<2||window.__oxFlowOff)return r;const L0=Array.isArray(c.brs)?c.brs:[],ro=!mgr()&&L0.length>0,ed=CB&&CB.id===c.id,L=ed?CB.L:L0,ch=ed&&JSON.stringify(CB.L)!==JSON.stringify(L0);
 r.h=`<div class="card"><b>סניפים</b><p class="note" style="margin:2px 0 4px">${ro?'שינוי השיוך – מנהל בלבד':'בוחרים סניף אחד או כמה, ושומרים'}</p>${brChips(L,'oxfCBr',ro,` data-c="${esc(c.id)}"`)}${ch?`<button type="button" class="btn s" data-a="oxfCBrS" data-c="${esc(c.id)}">שמור שיוך</button>`:''}</div>`+r.h}catch(e){}return r}}

const brOpts=tp=>{const s=tp.content.querySelector('select[data-k="br"]');return s?[...s.options].filter(o=>o.value).map(o=>({id:o.value,n:o.textContent})):[]};
const brH=(B,D)=>`<div class="card"><b>לאיזה סניף ההזמנה${D&&D.cName?' של '+esc(D.cName):''}?</b>${cBrs(D||{}).length?'<p class="note" style="margin:2px 0 0">מוצגים רק הסניפים של הלקוח הזה</p>':''}<div class="oxf-type">${B.map(b=>`<button type="button" class="btn g" data-a="oxfBr" data-id="${esc(b.id)}">${esc(b.n)}</button>`).join('')}</div></div>`;
const setBr=(D,id)=>{D.br=id;try{INP.oxD({dataset:{k:'br'},value:id})}catch(e){}};
ACT.oxfBr=el=>{const D=O.draft;if(!D)return;setBr(D,el.dataset.id);rerender()};
// הסניפים שאפשר לבחור להזמנה: של הלקוח (אם שויך ומותר לעובד), אחרת כל הסניפים של העובד
const brFor=(D,B)=>{const cb=cBrs(D),m=B.filter(b=>cb.includes(b.id));return m.length?m:B};
ACT.oxfBrChg=()=>{const D=O.draft;if(!D)return;D.br='';rerender()};

/* ---------- 4. שורות ---------- */
const OPEN=new Set();let OPD=null;
const ctOn=(D,it)=>{try{return window.__oxCt(D,it)||0}catch(e){return 0}}; // שורת קרטונים (orders-staff.js) – 0 = במארזים
const avOf=(p,br)=>{const q=p&&p.q&&typeof p.q[br]==='number'?p.q[br]:0,r=p&&p.r&&typeof p.r[br]==='number'?p.r[br]:0;return n3(q-r)};
const pk=(D,it)=>{try{if(typeof window.__oxPk==='function')return window.__oxPk(D,it)}catch(e){}return +String(it.qty).replace(',','.')||0};
const ltot=(D,it)=>Math.round(pk(D,it)*(+String(it.price).replace(',','.')||0)*100)/100;
function lineH(D,it,i){const p=it.pid?prod(it.pid):null,ct=p?ctOn(D,it):0;
 const unit=ct?`קרטונים (${ct} חבילות בקרטון)`:'חבילות';
 const qty=`<label class="f"><span>כמות – ${unit}</span><input data-i="oxLn" data-k="qty" data-n="${i}" inputmode="${ct?'numeric':'decimal'}" value="${esc(it.qty)}" autocomplete="off"></label>`;
 const price=!p?`<label class="f"><span>מחיר ${ct?'לחבילה':'ליחידה'} ₪</span><input data-i="oxLn" data-k="price" data-n="${i}" inputmode="decimal" value="${esc(it.price)}" autocomplete="off"></label>`
  :`<button type="button" class="oxf-pr" data-a="oxfPr" data-n="${i}" aria-label="שינוי מחיר">${ils(+String(it.price).replace(',','.')||0)} ${ct?'לחבילה':'ליח׳'}</button>`;
 let warn='';if(p){const from=it.from||D.br||'_',a=avOf(p,from);if(a<pk(D,it))warn=`<small class="oxf-warn">אין מספיק במלאי (זמין ${a}) – ההזמנה תישמר בכל זאת</small>`}
 const name=p?`<b>${esc(p.name)}</b>${it.gk?' <span class="tag">מתנה מהמבצע</span>':''}`:`<label class="f" style="margin:0;flex:1"><span>מוצר (לא במלאי)</span><input data-i="oxLn" data-k="n" data-n="${i}" value="${esc(it.n||'')}" maxlength="80" autocomplete="off"></label>`;
 const sup=p?'':`<label class="f" style="margin:4px 0 0"><span>מאיזה ספק (רשות)</span><input data-i="oxfSup" data-n="${i}" value="${esc(it.sup||'')}" maxlength="60" autocomplete="off"></label>`;
 return `<div class="card oxf-ln"${it.chk?' style="border:2px solid #e0a800"':''}><div class="h">${name}<button type="button" class="x" data-a="oxLnDel" data-n="${i}" aria-label="הסרת השורה">✕</button></div>
 ${it.chk?'<small class="note" style="color:#e0a800;font-weight:700">לבדיקה: יחידת הכמות השתנתה</small>':''}<div class="q">${qty}${price}<span class="oxf-lt" data-oxft="${i}">${ils(ltot(D,it))}</span></div>${window.__oxNcH?window.__oxNcH(D,it,i):''}${dkTxt(it)}${dpH(D,it,i)}${sup}${warn}</div>`}
const dkTxt=it=>it.dk==='pct'&&+it.lp>0?`<small class="note">מחיר ${ils(+it.lp)} · הנחה ${it.dp}%</small>`:it.dk==='cust'&&+it.lp>0?`<small class="note">מחיר רגיל ${ils(+it.lp)} · הנחת לקוח</small>`:'';
const linesH=D=>{if(OPD!==D){OPEN.clear();OPD=D}return D.items.map((it,i)=>lineH(D,it,i)).join('')};
function paintLines(){const D=O.draft,l=document.getElementById('oxlines');if(!D||!l||!l.closest('.oxf'))return;l.innerHTML=linesH(D);l.dataset.oxf='1'}
/* שלב ב': הנחת מחיר בשורה – לחיצה על המחיר ← כפתור "הנחת מחיר" ← שינוי מחיר / הנחה % / הנחת לקוח ← (מוצר) "קבוע ללקוח / רק להזמנה הזו".
   המחיר לתשלום = price (כמו קודם). dk/lp/dp – רק איך זה מוצג בהזמנה ובחשבונית. מגבלת המינימום והשאלה "קבוע" – המנגנון הקיים (ord-biz.js) */
let DP=null;const MODES=[['chg','שינוי מחיר'],['pct','הנחה %'],['cust','הנחת לקוח']];
const nv=v=>{const x=+String(v==null?'':v).replace(',','.').replace(/[₪\s]/g,'');return String(v==null?'':v).trim()!==''&&isFinite(x)?x:NaN};
const regOf=(D,it)=>{if(it.dk&&+it.lp>0)return +it.lp;try{const b=window.__obBiz;if(it.pid&&b&&typeof b.defOf==='function'){const v=+b.defOf(D,it.pid,false,it.nc);if(v>0)return v}}catch(e){}return nv(it.price)||0};
function dpCalc(D,it){const reg=regOf(D,it),v=nv(DP.v);if(!(v>=0))return{err:'הקלידו מספר'};
 if(DP.m==='chg')return{p:Math.round(v*100)/100};
 if(DP.m==='pct'){if(!(v>0&&v<100)||Math.abs(Math.round(v*100)-v*100)>1e-6)return{err:'אחוז בין 0 ל-100'};const p=Math.round(reg*(100-v))/100;if(!(p<reg))return{err:'ההנחה קטנה מדי'};return{p,dk:'pct',lp:reg,dp:v,txt:`${ils(reg)} − ${v}% = <b>${ils(p)}</b>`}}
 const p=Math.round(v*100)/100;if(!(p<reg))return{err:'מחיר הלקוח צריך להיות נמוך מהמחיר הרגיל ('+ils(reg)+')'};return{p,dk:'cust',lp:reg,txt:`מחיר רגיל ${ils(reg)} · מחיר הלקוח <b>${ils(p)}</b>`}}
function dpH(D,it,i){if(!DP||DP.i!==i||DP.d!==D)return '';if(DP.st===1)return `<div class="oxf-pop"><button type="button" class="btn s" data-a="oxfDp" data-n="${i}">הנחת מחיר</button> <button type="button" class="btn g s" data-a="oxfDpX">סגור</button></div>`;
 const c=dpCalc(D,it),lb=DP.m==='pct'?'אחוז הנחה':DP.m==='cust'?'מחיר הלקוח ₪':'מחיר חדש ₪';
 return `<div class="oxf-pop"><div class="note">איך לתת את ההנחה?</div><div class="chips">${MODES.map(([k,l])=>`<button type="button" class="chip${DP.m===k?' on':''}" data-a="oxfDm" data-m="${k}" aria-pressed="${DP.m===k}">${l}</button>`).join('')}</div>
 <label class="f"><span>${lb}</span><input data-i="oxfDv" id="oxfdv" inputmode="decimal" value="${esc(DP.v)}" autocomplete="off"></label><div class="oxf-pv"><span class="note" id="oxfdpv">${c.err?esc(DP.v===''?'':c.err):c.txt||''}</span><span><button type="button" class="btn g s" data-a="oxfDpX">ביטול</button> <button type="button" class="btn s" data-a="oxfDok">אישור</button></span></div></div>`}
ACT.oxfPr=el=>{const D=O.draft;if(!D)return;DP={d:D,i:+el.dataset.n,st:1,m:'chg',v:''};paintLines()};
ACT.oxfDp=()=>{if(!DP)return;DP.st=2;paintLines();setTimeout(()=>{const e=document.getElementById('oxfdv');if(e)e.focus()},0)};
ACT.oxfDm=el=>{if(!DP)return;DP.m=el.dataset.m;DP.v='';paintLines();setTimeout(()=>{const e=document.getElementById('oxfdv');if(e)e.focus()},0)};
ACT.oxfDpX=()=>{DP=null;paintLines()};
INP.oxfDv=el=>{if(!DP)return;DP.v=el.value;const D=O.draft,it=D&&D.items[DP.i],e=document.getElementById('oxfdpv');if(!it||!e)return;const c=dpCalc(D,it);e.innerHTML=c.err?(DP.v===''?'':esc(c.err)):c.txt||''};
ACT.oxfDok=()=>{const D=O.draft;if(!DP||!D)return;const i=DP.i,it=D.items[i];if(!it)return;const c=dpCalc(D,it);if(c.err)return toast(c.err);
 delete it.dk;delete it.lp;delete it.dp;if(c.dk){it.dk=c.dk;it.lp=c.lp;if(c.dp)it.dp=c.dp}it.price=String(c.p);it.auto=0;DP=null;
 if(window.__oxRedraw)window.__oxRedraw();
 // המנגנון הקיים: מינימום (מחזיר את המחיר) ושאלה "לשמור קבוע ללקוח?" – רק במוצר מהמלאי
 const box=document.querySelector(`#oxlines [data-oxft="${i}"]`);if(it.pid&&box){const h=document.createElement('input');h.type='hidden';h.dataset.i='oxLn';h.dataset.k='price';h.dataset.n=String(i);h.value=String(c.p);box.after(h);h.dispatchEvent(new Event('change',{bubbles:true}));h.remove()}
 if(String(it.price)!==String(c.p)){delete it.dk;delete it.lp;delete it.dp}
 const dl=document.getElementById('dlg');if(dl&&dl.open&&/באופן קבוע/.test(dl.textContent)){const y=dl.querySelector('[data-a="yes"]'),n=dl.querySelector('[data-a="closeDlg"]');if(y)y.textContent='קבוע ללקוח הזה';if(n)n.textContent='רק להזמנה הזו'}
 paintLines();const b=window.__obBiz;if(b&&typeof b.sumPaint==='function')b.sumPaint()};
/* הנחה על כל ההזמנה (מנהל): לחיצה על "לתשלום" ← סכום חדש / הנחה % ← D.disc (אחוז, כמו קודם – השרת מחשב ואוכף) */
{const f=ACT.oxLnDel;if(f)ACT.oxLnDel=function(){DP=null;return f.apply(this,arguments)}}
let TD=null;
const grossNow=()=>{const e=document.querySelector('#obsum .amt');if(!e)return NaN;return +String(e.textContent).replace(/[^0-9.]/g,'')};
function tdCalc(D){const v=nv(TD.v),cur=+D.disc||0,G=grossNow(),G0=cur<100?G/(1-cur/100):NaN;if(!(v>=0))return{err:''};
 if(TD.m==='pct'){if(!(v>=0&&v<100))return{err:'אחוז בין 0 ל-100'};const d=Math.round(v*100)/100;return{d,txt:isFinite(G0)?`לתשלום כ-${ils(Math.round(G0*(100-d))/100)}`:''}}
 if(!(G0>0))return{err:'אין סכום'};if(v>G0)return{err:'הסכום גבוה מהסכום בלי הנחה ('+ils(G0)+')'};const d=Math.round((1-v/G0)*10000)/100,g=Math.round(G0*(100-d))/100;
 // ההנחה נשמרת כאחוז (2 ספרות) – הסכום בפועל יכול לסטות באגורות מהמוקלד. השרת מחשב לפני מע"מ ומעגל – לכן תמיד "כ-"; הסכום המדויק – בסיכום אחרי האישור
 return{d,txt:`הנחה ${d}% · לתשלום כ-${ils(g)} (הסכום המדויק – בסיכום אחרי האישור)`}}
const tdH=D=>!TD||TD.d!==D?'':`<div class="oxf-pop" id="oxftd"><div class="chips">${[['amt','סכום חדש'],['pct','הנחה %']].map(([k,l])=>`<button type="button" class="chip${TD.m===k?' on':''}" data-a="oxfTm" data-m="${k}" aria-pressed="${TD.m===k}">${l}</button>`).join('')}</div>
 <label class="f"><span>${TD.m==='pct'?'אחוז הנחה על כל ההזמנה':'סכום לתשלום אחרי הנחה ₪'}</span><input data-i="oxfTv" id="oxftv" inputmode="decimal" value="${esc(TD.v)}" autocomplete="off"></label><div class="oxf-pv"><span class="note" id="oxftpv"></span><span>${+D.disc?'<button type="button" class="btn g s" data-a="oxfT0">בלי הנחה</button> ':''}<button type="button" class="btn g s" data-a="oxfTX">ביטול</button> <button type="button" class="btn s" data-a="oxfTok">אישור</button></span></div></div>`;
const tdPaint=()=>{const D=O.draft,e=document.getElementById('oxftdw'),hn=document.getElementById('oxfthint');if(hn)hn.hidden=!!TD;if(D&&e){e.innerHTML=tdH(D)+(+D.disc&&!TD?`<p class="note" style="margin:4px 2px">הנחה ${D.disc}% על כל ההזמנה</p>`:'')}};
document.addEventListener('click',e=>{const t=e.target;if(!t||!t.closest||!t.closest('.oxf #obsum')||!document.getElementById('oxftdw')||!mgr())return;const D=O.draft;if(!D)return;TD={d:D,m:'amt',v:''};tdPaint();setTimeout(()=>{const x=document.getElementById('oxftv');if(x)x.focus()},0)});
ACT.oxfTm=el=>{if(!TD)return;TD.m=el.dataset.m;TD.v='';tdPaint()};
ACT.oxfTX=()=>{TD=null;tdPaint()};
INP.oxfTv=el=>{if(!TD)return;TD.v=el.value;const D=O.draft,e=document.getElementById('oxftpv');if(!D||!e)return;const c=tdCalc(D);e.textContent=c.err||c.txt||''};
const discSet=d=>{try{if(typeof INP.obDisc==='function')INP.obDisc({value:String(d)})}catch(e){}};
ACT.oxfTok=()=>{const D=O.draft;if(!TD||!D)return;const c=tdCalc(D);if(c.err||!(c.d>=0))return toast(c.err||'הקלידו מספר');TD=null;discSet(c.d);tdPaint()};
ACT.oxfT0=()=>{TD=null;discSet(0);tdPaint()};
INP.oxfSup=el=>{const D=O.draft,it=D&&D.items[+el.dataset.n];if(it)it.sup=el.value};
ACT.oxfFree=()=>{const D=O.draft;if(!D)return;const n=String(D.q||'').trim().slice(0,80);D.items.push({n,qty:'1',price:'',sup:''});D.q='';rerender();
 setTimeout(()=>{const i=D.items.length-1,e=document.querySelector(`#oxlines input[data-k="${n?'price':'n'}"][data-n="${i}"]`);if(e)e.focus()},0)};
ACT.oxfCustX=()=>{const D=O.draft;if(!D)return;const go2=()=>{O.draft=null;F.q='';rerender()};if(D.items.length)return ask('להחליף לקוח? ההזמנה תתחיל מחדש',go2,'כן, החלף');go2()};
ACT.oxfDisc=()=>{const e=document.getElementById('oxfdisc');if(e){e.hidden=!e.hidden;const i=e.querySelector('input');if(!e.hidden&&i)i.focus()}};
// סך השורה מתעדכן בהקלדה (הסיכום הכללי – כמו קודם, בקבצים האחרים)
{const f=INP.oxLn;if(f)INP.oxLn=el=>{const D0=O.draft,i0=D0&&D0.items[+el.dataset.n];if(i0&&el.dataset.k==='price'){delete i0.dk;delete i0.lp;delete i0.dp}f(el);try{const D=O.draft,i=+el.dataset.n,it=D&&D.items[i],t=document.querySelector(`[data-oxft="${i}"]`);if(it&&t)t.textContent=ils(ltot(D,it));const b=window.__obBiz;if(b&&typeof b.sumPaint==='function')b.sumPaint()}catch(e){}}}
// הדבקת רשימה (כמה שורות) בשורת המוצר → זיהוי הרשימה הקיים
{const f=INP.oxQ;if(f)INP.oxQ=el=>{const v=String(el.value||'');if(el.closest&&el.closest('.oxf')&&/\n/.test(v.trim())&&window.__osS&&typeof ACT.osRun==='function'){const S=window.__osS,D=O.draft;S.t=v.trim();S.L=null;S.r=null;if(D)D.q='';el.value='';go('osList');setTimeout(()=>ACT.osRun(),0);return}
 f(el);el.style.height='auto';el.style.height=Math.min(el.scrollHeight,160)+'px'}}
document.addEventListener('keydown',e=>{const t=e.target;if(e.key==='Enter'&&t&&t.id==='oxq'&&t.closest('.oxf')){e.preventDefault()}
 if(e.key==='Enter'&&t&&t.id==='oxfq'){e.preventDefault();t.blur()}},true);
{const f=window.__oxRedraw;window.__oxRedraw=()=>{f&&f();paintLines()}}
/* שלב ב' (16.12.2026): ספק בשורה (sup), תצוגת הנחה (dk/lp/dp) ושיוך לסניפים (brs) – שדות חדשים בשרת. אם האפליקציה מגיעה לטלפון לפני עדכון השרת
   ("שדה לא מוכר"), שולחים שוב פעם אחת בצורה הישנה: הספק בשם השורה, בלי תצוגת ההנחה (המחיר לא משתנה), בלי שיוך לסניפים. */
{const f0=window.fnCall;if(typeof f0==='function'&&!f0.__oxf){const NEWK=/שדה לא מוכר ב(פריט|פרטי לקוח): (sup|dk|lp|dp|brs)/;
 const old=(n,d)=>{const x=JSON.parse(JSON.stringify(d||{}));(x.items||[]).forEach(it=>{if(it.sup){const t=' (ספק: '+it.sup+')';it.n=String(it.n||'').slice(0,Math.max(1,80-t.length))+t;delete it.sup}delete it.dk;delete it.lp;delete it.dp});if(x.cust)delete x.cust.brs;return x};
 const g=async function(n,d){try{return await f0.apply(this,arguments)}catch(e){if(/^(createOrder|updateOrder|saveCust)$/.test(n)&&NEWK.test(String(e&&e.message||''))){const a=[].slice.call(arguments);a[1]=old(n,d);if(n==='saveCust'&&d&&d.cust&&Object.keys(a[1].cust||{}).length===0)throw new Error('השיוך לסניפים יפעל אחרי עדכון השרת');return f0.apply(this,a)}throw e}};
 g.__oxf=1;window.fnCall=g}}

/* ---------- הרכבת המסך ---------- */
const HID=['data-a="oxFree"','data-a="osOpen"','data-a="oxWs"'];
function itemsH(D,tp,B){const fr=tp.content,X=[];
 const cc=fr.querySelector('input[data-k="fn"]');const cust=cc&&cc.closest('.card');if(cust)cust.remove();
 const q=fr.getElementById('oxq'),ql=q&&q.closest('label');const hits=fr.getElementById('oxhits');const lines=fr.getElementById('oxlines');
 const note=fr.querySelector('input[data-i="oxD"][data-k="note"]'),nl=note&&note.closest('label');
 const save=fr.querySelector('[data-a="oxSave"]'),drop=fr.querySelector('[data-a="oxDrop"]');
 const disc=fr.querySelector('input[data-i="obDisc"]'),dl=disc&&disc.closest('label');
 const sum=fr.getElementById('obsum'),tot=fr.getElementById('oxtot'),totC=tot&&tot.closest('.card');
 if(!ql||!hits||!lines||!save)return null;
 const take=n=>{if(n&&n.parentNode){n.parentNode.removeChild(n);return n.outerHTML}return ''};
 [ql,hits,lines,nl,save,drop,dl,sum,totC].forEach(n=>{if(n&&n.parentNode)n.parentNode.removeChild(n)});
 fr.querySelectorAll('.sec').forEach(s=>{if(/מוצרים/.test(s.textContent))s.remove()});
 HID.forEach(a=>fr.querySelectorAll('['+a+']').forEach(n=>n.remove()));
 const rest=[...fr.childNodes].map(n=>n.nodeType===1?n.outerHTML:n.textContent.trim()?esc(n.textContent):'').join('').trim();
 const c=(C().L||[]).find(x=>x.id===D.custId)||null;
 const nmTx=D.cName||[D.fn,D.ln].filter(Boolean).join(' ')||D.name||'',sub=[D.phone,c?(c.addr||[c.st,c.city].filter(Boolean).join(', ')):''].filter(Boolean).map(esc).join(' · ');
 const brN=B.length>1&&D.br?(B.find(b=>b.id===D.br)||{}).n:'',brCh=brN&&brFor(D,B).length>1;
 const head=`<div class="card oxf-cust"><div class="m"><b>${esc(nmTx)}</b> ${D.wholesale===true?'<span class="tag t1">לקוח עסקי</span>':'<span class="tag">פרטי</span>'}<small>${sub}${brN?' · סניף '+esc(brN):''}</small></div><div class="row">${brCh?'<button type="button" class="btn g s" data-a="oxfBrChg">סניף</button>':''}${D.custId?`<button type="button" class="btn g s" data-a="go" data-v="ocCard" data-arg="${esc(D.custId)}">כרטיס</button>`:''}<button type="button" class="btn g s" data-a="oxfCustX">החלף</button></div></div>`;
 const qH=`<div class="oxf-row"><label class="f"><span>מוצר – שם, ספק, ברקוד, או הדבקת רשימה</span><textarea data-i="oxQ" id="oxq" class="oxf-q" rows="1" autocomplete="off" enterkeyhint="search">${esc(D.q||'')}</textarea></label><button type="button" class="btn g" data-a="oxfFree">＋ הוסף שורה</button></div>`;
 const T=D.items.length?D.items.reduce((s,it)=>s+ltot(D,it),0):0;
 const sumH=sum?sum.outerHTML:'',totH=totC?(sum?totC.outerHTML.replace('<div class="card"','<div class="card" hidden'):totC.outerHTML):`<b id="oxtot" hidden>${ils(T)}</b>`;
 if(TD&&TD.d!==D)TD=null;const discH=dl?`<div id="oxfdisc" hidden>${dl.outerHTML}</div><div id="oxftdw">${tdH(D)}${+D.disc&&!TD?`<p class="note" style="margin:4px 2px">הנחה ${D.disc}% על כל ההזמנה</p>`:''}</div>${sum&&mgr()?'<p class="note" id="oxfthint" style="margin:0 2px 6px">מנהל: לחיצה על הסכום – הנחה על כל ההזמנה</p>':''}`:'';
 return `<div class="oxf${mgr()?' oxf-m':''}">${head}${qH}${hits.outerHTML}<div id="oxlines" data-oxf="1">${linesH(D)}</div>
 ${D.items.length?`<div class="sec"><h3>סיכום ההזמנה (${D.items.length} שורות)</h3></div>`:''}${sumH}${totH}${discH}${nl?nl.outerHTML.replace(/<span>[^<]*<\/span>/,'<span>הערה להזמנה (לא להקליד פרטי אשראי)</span>'):''}
 ${rest?`<details style="margin:8px 0"><summary class="note" style="min-height:44px;display:flex;align-items:center">פרטים נוספים להזמנה</summary>${rest}</details>`:''}
 ${save.outerHTML}${drop?drop.outerHTML.replace('style="margin-top:8px"','style="margin-top:8px"'):''}</div>`}
function privH(tp){const fr=tp.content,cc=fr.querySelector('input[data-k="fn"]'),card=cc&&cc.closest('.card');if(!card)return null;
 card.querySelectorAll('#obbox,[data-a="oxShip"],#oxship,select[data-k="br"]').forEach(n=>{const l=n.closest('label');(l&&card.contains(l)?l:n).remove()});
 card.querySelectorAll('p.note').forEach(p=>{if(/^סניף:/.test(p.textContent.trim()))p.remove()});
 const D=O.draft,bh=allBr().length>1?`<div class="card"><p class="note" style="margin:0 0 4px">לאיזה סניף הלקוח שייך? (אפשר כמה)</p>${brChips(D&&Array.isArray(D.cBrs)?D.cBrs:[],'oxfPBr')}</div>`:'';
 return `<div class="oxf"><div class="sec"><h3>לקוח פרטי חדש</h3></div>${card.outerHTML.replace('והלקוח יישמר עם ההזמנה','ולוחצים "שמור לקוח"')}${bh}<button class="btn w" data-a="oxfSaveP">שמור לקוח</button><button type="button" class="btn g w" style="margin-top:8px" data-a="oxfBack">חזרה לחיפוש</button></div>`}
const v0=V.oxNew;
V.oxNew=function(){const r=v0.apply(this,arguments);try{const D=O.draft;if(window.__oxFlowOff||!r||!r.h||!D||r.h.indexOf('data-a="oxSave"')<0)return r;st();
 if(F.d!==D){F.d=D;F.q='';F.srv=null} // הזמנה חדשה – חיפוש לקוח ריק
 const tp=document.createElement('template');tp.innerHTML=r.h;const B=brOpts(tp);
 if(!D.custId){if(D.fNew==='t')return Object.assign({},r,{s:'לקוח חדש',h:typeH()});
  if(D.fNew==='p'){const h=privH(tp);if(h)return Object.assign({},r,{s:'פרטי הלקוח',h})}
  if(!C().L&&typeof window.__ocLoad==='function'&&!F.ld){F.ld=1;Promise.resolve(window.__ocLoad()).catch(()=>{}).then(()=>{F.ld=0;if(cur().v==='oxNew'&&O.draft&&!O.draft.custId){const h=document.getElementById('oxfhits');if(h)h.innerHTML=cHitsH()}})}
  setTimeout(()=>{const e=document.getElementById('oxfq');if(e&&!document.querySelector('#dlg[open]')&&document.activeElement!==e&&!F.q)e.focus()},0);
  return Object.assign({},r,{s:'בחירת לקוח',h:custH()})}
 const BF=B.length>1?brFor(D,B):B;
 if(B.length>1&&!D.br){if(BF.length===1){setBr(D,BF[0].id);return V.oxNew.apply(this,arguments)}return Object.assign({},r,{s:'בחירת סניף',h:brH(BF,D)})}
 const h=itemsH(D,tp,B);if(!h)return r;
 if(D.q)setTimeout(()=>{const e=document.getElementById('oxq');if(e&&e.closest('.oxf')&&typeof INP.oxQ==='function'&&!document.getElementById('oxhits').innerHTML.trim())INP.oxQ(e)},0);
 return Object.assign({},r,{s:'מוצרים',h})}catch(e){try{console.warn('ox-flow',e)}catch(x){}return r}};
})();
