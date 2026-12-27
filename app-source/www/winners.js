/* "מעקב זוכים" (27.12.2026, בקשת בעל העסק): סיכום לכל שבוע – מי זכה, האם קיבלו הודעה, והאם כבר לקחו את הזיכוי.
   מסך V.wnr. נטען אחרי yemot-line.js. הנתונים וההרשאות: functions/yemot-win.js (lineWinners). "קיבלו הודעה" מסומן בשרת לבד כשהמשימה "יש להתקשר לעדכן" נסגרת. */
(function(root){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined'||!root.ylApi)return;
const A=root.ylApi,X={L:null,at:0,b:0,err:'',f:'',me:null,meAt:0,staff:null};
root.__wnr=X;
const on=()=>cur().v==='wnr';
const mgr=()=>isA();
const has=()=>{try{return bzF('yemot')}catch(e){return false}};
const can=()=>has()&&(mgr()||!!(X.me&&X.me.can));
const err=e=>toast(A.errMsg(e));
const S0='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
const IC={ok:S0+'<path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',gift:S0+'<rect x="4" y="10" width="16" height="10" rx="1.5"/><path d="M3 7h18v3H3zM12 7v13M12 7c-2-4-6-3.500-5-1 .5 1 2.500 1 5 1zM12 7c2-4 6-3.500 5-1-.5 1-2.500 1-5 1z"/></svg>'};
{const s=document.createElement('style');s.textContent=`
.wn-sum{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 14px}.wn-sum button{min-height:78px;padding:8px 6px;border:1px solid var(--line);border-radius:var(--r-l,18px);background:var(--card);color:var(--ink);font:inherit;cursor:pointer;text-align:center;line-height:1.25}.wn-sum b{display:block;font-size:1.5rem;font-variant-numeric:tabular-nums}.wn-sum span{font-size:.82rem;color:var(--mut)}.wn-sum button.on{border-color:var(--acc);box-shadow:inset 0 0 0 1px var(--acc)}
.wn-c{margin-bottom:10px}.wn-h{display:flex;gap:10px;align-items:baseline}.wn-h b{flex:1;min-width:0;font-size:1.12rem;overflow-wrap:anywhere}.wn-h i{font-style:normal;font-weight:700;flex:none}
.wn-s{list-style:none;margin:12px 0 0;padding:0}.wn-s li{display:flex;gap:10px;align-items:center;min-height:44px;padding:4px 0;color:var(--mut)}.wn-s li>span:first-child{width:26px;height:26px;border-radius:50%;border:2px solid var(--line);flex:none;display:flex;align-items:center;justify-content:center}.wn-s svg{width:16px;height:16px}.wn-s li.y{color:var(--ink)}.wn-s li.y>span:first-child{background:var(--acc);border-color:var(--acc);color:var(--onacc)}.wn-s li div{flex:1;min-width:0}.wn-s small{display:block;color:var(--mut)}.wn-s .chip{flex:none;min-height:44px}
.wn-u{border:0;background:none;color:var(--mut);font:inherit;font-size:.86rem;text-decoration:underline;min-height:44px;padding:0 6px;cursor:pointer;flex:none}
.wn-ck{display:flex;align-items:center;gap:12px;min-height:50px;border-bottom:1px solid var(--line);cursor:pointer}.wn-ck input{width:22px;height:22px;margin:0;flex:none;accent-color:var(--acc)}`;document.head.append(s)}
const st=w=>w.paid?'paid':w.told?'told':'new';
const LB={new:'מחכים להודעה',told:'קיבלו הודעה, ממתינים שיקחו את הזיכוי',paid:'קיבלו את הזיכוי'};
const ils2=n=>n==null?'':Number(n).toLocaleString('he-IL',{minimumFractionDigits:n%1?2:0,maximumFractionDigits:2})+' ₪';
const dm=t=>new Date(t).toLocaleDateString('he-IL',{day:'numeric',month:'numeric',timeZone:'Asia/Jerusalem'});
const wkL=wk=>{const f=d=>{const m=/^\d{4}-(\d{2})-(\d{2})$/.exec(d);return +m[2]+'.'+ +m[1]};return f(wk)+' עד '+f(A.addDays(wk,6))};
const put=w=>{if(!X.L)return;const i=X.L.findIndex(z=>z.id===w.id);if(i<0)X.L.unshift(w);else X.L[i]=w;X.L.sort((a,b)=>a.wk<b.wk?1:a.wk>b.wk?-1:(b.at||0)-(a.at||0))};
const call=d=>A.call('lineWinners',d);
/* ---------- טעינה, והכנסה חד־פעמית של השבועות הקודמים מההודעות שבקו ---------- */
function wkOf(c){const d=A.isoDay(new Date(c.at)),sun=A.addDays(d,-new Date(d+'T12:00:00Z').getUTCDay());for(const n of [0,-7])if(A.wPr({to:A.addDays(sun,n+6)})===c.pr)return A.addDays(sun,n);return sun}
function pageOf(c,wk){try{const L=(FBL.cache||[]).filter(x=>{const d=A.wDay(x);return d>=wk&&d<=A.addDays(wk,6)&&A.wFam(x.f&&x.f.name)===c.fam});return L.length===1?L[0].f:{}}catch(e){return{}}}
async function load(force){if(X.b||(!force&&X.L&&Date.now()-X.at<6e4))return;X.b=1;X.err='';
 try{let r=await call({op:'list'});if(Array.isArray(r.imp)&&mgr()){if(r.imp.length&&typeof fbLoad==='function')await fbLoad().catch(()=>{});
   await call({op:'imp',L:r.imp.map(c=>{const wk=wkOf(c),f=pageOf(c,wk);return{itm:c.itm,wk,name:f.name||'',phone:f.phone||'',amt:f.amt&&isFinite(+f.amt)?f.amt:'',inv:f.inv||''}})});if(r.imp.length)r=await call({op:'list'})}
  X.L=r.L;X.uid=r.uid;X.staff=r.staff||null;X.at=Date.now()}
 catch(e){if(!X.L)X.err=A.errMsg(e);X.at=Date.now()}finally{X.b=0;if(on()){if(!document.querySelector('#dlg[open]'))rerender()}else if(cur().v==='yl'){const b=document.getElementById('wnBox'),f=b&&b.dataset.f;if(f)b.innerHTML=root.wnrBox(f);document.querySelectorAll('[data-wno]').forEach(o=>{o.outerHTML=root.wnrOpt()})}}}
async function meLoad(){if(mgr()||!has()||X.mb||(X.me&&Date.now()-X.meAt<3e5))return;X.mb=1;X.meAt=Date.now();try{const o=can();X.me=await call({op:'me'});if(can()!==o&&['wk','wnr'].includes(cur().v))rerender()}catch(e){X.me=X.me||{can:false}}finally{X.mb=0}}
/* ---------- המסך ---------- */
const by=o=>`${o.task?'המשימה נסגרה':'סומן'}${o.byN?' · '+esc(o.byN):''} · ${dm(o.t)}`;
const card=w=>{const s=st(w),tel=String(w.phone||'').replace(/\D/g,''),un=k=>mgr()||w[k].by===X.uid?`<button type="button" class="wn-u" data-a="wnUn" data-id="${esc(w.id)}" data-s="${k}">ביטול</button>`:'';
 return `<div class="card wn-c"><div class="wn-h"><b>משפחת ${esc(w.fam)}</b>${w.amt!=null?`<i>${ils2(w.amt)}</i>`:''}</div>
 <p class="note" style="margin:2px 0 0">${w.name&&w.name!==w.fam?esc(w.name)+' · ':''}${tel?`<a href="tel:${esc(tel)}" dir="ltr">${esc(w.phone)}</a>`:'בלי טלפון'}${w.inv?' · חשבונית '+esc(w.inv):''}</p>
 <span class="tag ${s==='paid'?'t2':'t1'}" style="margin-top:8px;display:inline-block">${LB[s]}</span>
 <ul class="wn-s"><li class="${w.told?'y':''}"><span>${w.told?IC.ok:''}</span><div>קיבלו הודעה${w.told?`<small>${by(w.told)}</small>`:w.task?`<small>${w.task.wait?'המשימה ממתינה לאישור':'המשימה פתוחה'}${w.task.n?' · '+esc(w.task.n):''}</small>`:''}</div>${w.told?un('told'):`<button type="button" class="chip" data-a="wnMk" data-id="${esc(w.id)}" data-s="told">סימון</button>`}</li>
 <li class="${w.paid?'y':''}"><span>${w.paid?IC.ok:''}</span><div>קיבלו את הזיכוי${w.paid?`<small>${by(w.paid)}</small>`:''}</div>${w.paid?un('paid'):`<button type="button" class="chip${w.told?' on':''}" data-a="wnMk" data-id="${esc(w.id)}" data-s="paid">סימון</button>`}</li></ul>
 ${mgr()?`<button type="button" class="wn-u" data-a="wnEd" data-id="${esc(w.id)}" style="padding:0">עריכת הפרטים</button>`:''}</div>`};
V.wnr=()=>{const T='מעקב זוכים';if(!has())return{t:T,h:'<div class="empty">המסך לא פעיל בעסק הזה</div>'};if(!mgr()&&!X.me){meLoad();return{t:T,h:'<div class="empty">טוען…</div>'}}
 if(!can())return{t:T,h:'<div class="empty">אין לך גישה למעקב הזוכים. מנהל העסק יכול לפתוח לך אותו.</div>'};
 load();if(X.err)return{t:T,h:`<div class="card"><p class="note">${esc(X.err)}</p><button type="button" class="btn g" data-a="wnRe">נסה שוב</button></div>`};if(!X.L)return{t:T,h:'<div class="empty">טוען…</div>'};
 const n={new:0,told:0,paid:0};X.L.forEach(w=>n[st(w)]++);const L=X.L.filter(w=>!X.f||st(w)===X.f),wks=[...new Set(L.map(w=>w.wk))],q=(k,t)=>`<button type="button" class="${X.f===k?'on':''}" aria-pressed="${X.f===k}" data-a="wnF" data-v="${k}"><b>${n[k]}</b><span>${t}</span></button>`;
 return{t:T,s:X.L.length===1?'זוכה אחד':X.L.length+' זוכים',h:`<div class="wn-sum">${q('new','מחכים להודעה')}${q('told','ממתינים לזיכוי')}${q('paid','קיבלו זיכוי')}</div>
 ${wks.map(k=>{const G=L.filter(w=>w.wk===k);return `<div class="sec"><h3>${esc(G[0].pr||'שבוע')} <small class="note">${wkL(k)}</small></h3></div>${G.map(card).join('')}`}).join('')||`<div class="empty">${X.f?'אין זוכים במצב הזה':'עוד אין זוכים במעקב. זוכה נוסף לכאן כשפותחים לו משימה או כשההודעה עליו עולה לקו.'}</div>`}
 ${mgr()&&X.staff?`<button type="button" class="btn g w" style="margin-top:14px" data-a="wnSt">מי מהעובדים רואה ומסמן</button>`:''}`}};
ACT.wnRe=()=>{X.err='';X.L=null;X.at=0;rerender()};ACT.wnF=el=>{X.f=X.f===el.dataset.v?'':el.dataset.v;rerender()};
ACT.wnGo=()=>go('wnr');
const get=id=>(X.L||[]).find(w=>w.id===id);
async function mark(id,s,v){try{const r=await call({op:'mark',id,s,v});put(r.w);toast(v?(s==='paid'?'✓ סומן שקיבלו את הזיכוי':'✓ סומן שקיבלו הודעה'):'הסימון בוטל')}catch(e){err(e);X.at=0}rerender()}
ACT.wnMk=el=>{const w=get(el.dataset.id),s=el.dataset.s;if(!w)return;if(s==='told'){el.disabled=true;return mark(w.id,s,true)}ask(`משפחת ${w.fam} קיבלה את הזיכוי${w.amt!=null?' ('+ils2(w.amt)+')':''}?`,()=>{closeDlg();mark(w.id,s,true)},'כן, קיבלו')};
ACT.wnUn=el=>{const w=get(el.dataset.id),s=el.dataset.s;if(!w)return;ask(s==='paid'?'לבטל את הסימון "קיבלו את הזיכוי"?':'לבטל את הסימון "קיבלו הודעה"?',()=>{closeDlg();mark(w.id,s,false)},'ביטול הסימון')};
ACT.wnEd=el=>{const w=get(el.dataset.id);if(!w)return;const f=(n,l,v,x)=>`<label class="f"><span>${l}</span><input name="${n}" value="${esc(v==null?'':v)}" autocomplete="off" ${x||''}></label>`;
 dlg(`<h3>עריכת פרטי הזוכה</h3><form data-f="wnEd" data-id="${esc(w.id)}">${f('fam','שם המשפחה',w.fam,'required maxlength="40"')}${f('name','שם מלא',w.name,'maxlength="60"')}${f('phone','טלפון',w.phone,'type="tel" dir="ltr" maxlength="30"')}${f('amt','סכום הזיכוי (₪)',w.amt,'inputmode="decimal" dir="ltr" maxlength="10"')}${f('inv','מספר חשבונית',w.inv,'dir="ltr" maxlength="40"')}
 <div class="row" style="margin-top:12px"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div><button type="button" class="btn g w" style="margin-top:10px" data-a="wnDel" data-id="${esc(w.id)}">הסרה מהמעקב</button></form>`)};
FRM.wnEd=async f=>{const b=f.querySelector('.btn');b.disabled=true;try{const r=await call({op:'save',id:f.dataset.id,fam:f.fam.value,name:f.elements.name.value,phone:f.phone.value,amt:f.amt.value,inv:f.inv.value});put(r.w);closeDlg();toast('✓ נשמר');rerender()}catch(e){b.disabled=false;err(e)}};
ACT.wnDel=el=>{const w=get(el.dataset.id);if(w)ask(`להסיר את משפחת ${w.fam} מהמעקב? ההודעה בקו לא נמחקת.`,async()=>{closeDlg();try{await call({op:'del',id:w.id});X.L=X.L.filter(z=>z.id!==w.id);toast('הוסר מהמעקב')}catch(e){err(e)}rerender()},'הסרה')};
ACT.wnSt=()=>dlg(`<h3>מי מהעובדים רואה ומסמן</h3><p class="note">עובד מסומן יקבל בבית כפתור "מעקב זוכים", ויוכל לסמן שהמשפחה קיבלה הודעה או זיכוי. הוא יראה את השם, הטלפון והסכום.</p><div style="max-height:50dvh;overflow:auto">${X.staff.map(z=>`<label class="wn-ck"><input type="checkbox" data-c="wnSt" value="${esc(z.uid)}"${z.on?' checked':''}><span>${esc(z.name)}</span></label>`).join('')||'<p class="note">אין עובדים פעילים</p>'}</div><button type="button" class="btn w" style="margin-top:12px" data-a="closeDlg">סיום</button>`);
CHG.wnSt=async el=>{const v=el.checked;el.disabled=true;try{await call({op:'staff',uid:el.value,v});const z=X.staff.find(q=>q.uid===el.value);if(z)z.on=v}catch(e){el.checked=!v;err(e)}finally{el.disabled=false}};
/* ---------- מתוך "זוכה השבוע" (yemot-line.js): שמירה במעקב, ומצב הזוכה של הדף ---------- */
root.wnrSave=async(p,quiet)=>{if(!p||!p.fid||!p.fam)return null;try{const r=await call(Object.assign({op:'save'},p));put(r.w);X.at=0;if(cur().v==='yl'&&cur().a==='w'){const el=document.getElementById('wnBox');if(el)el.innerHTML=root.wnrBox(p.fid)}return r.w}catch(e){if(!quiet)err(e);else toast('הזוכה לא נוסף למעקב. אפשר להוסיף בכפתור "הוספה למעקב הזוכים".');return null}};
root.wnrBox=fid=>{if(!X.L){setTimeout(()=>load(),0);return ''}const w=X.L.find(z=>z.fid===fid);return w?`<button type="button" class="opt" data-a="wnGo" style="margin:12px 0 0"><span>במעקב: ${LB[st(w)]}<small>למעקב הזוכים</small></span>${ico('chev')}</button>`:`<button type="button" class="btn g w" data-a="ylWAdd" style="margin-top:10px">הוספה למעקב הזוכים</button>`};
root.wnrOpt=()=>{if(!X.L&&!X.err)setTimeout(()=>load(),0);const n=X.L?X.L.filter(w=>!w.paid).length:0;return `<button type="button" class="opt" data-wno="1" data-a="wnGo" style="min-height:84px"><span style="font-size:1.1rem;font-weight:800">מעקב זוכים<small>מי קיבל הודעה ומי כבר לקח את הזיכוי, לפי שבועות</small></span>${n?`<span class="tag t1">${n}</span>`:''}${ico('chev')}</button>`};
/* ---------- בית העובד: כפתור רק למי שהמנהל בחר ---------- */
{const w=V.wk;if(w)V.wk=function(){const r=w.apply(this,arguments);try{if(typeof WS==='undefined'||WS==='home'){meLoad();if(can()&&!mgr()&&r&&typeof r.h==='string')r.h+=`<div style="margin-top:14px">${root.wnrOpt()}</div>`}}catch(e){}return r}}
})(window);
