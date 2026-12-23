/* PO – רכש מספקים (3.12.2026, פרק 10 באפיון). קובץ עצמאי, נטען אחרי ord-pick.js (אחרי orders-staff.js).
   מסכים: V.poL (רשימת הזמנות רכש לפי סטטוס; data-arg "sup:<מזהה>" = היסטוריית רכש של ספק), V.poEd (יצירה ועריכה), V.poCard (כרטיס),
   V.poRcv (קליטת סחורה), V.poSug ("מה להזמין"). כפתור כניסה ברשימת ההזמנות (V.ox) ובחשבוניות לתמחור (V.pi), ובכרטיס ספק (V.card) – "היסטוריית רכש".
   הספק – כרטיס הספק הקיים (usSupSubs אצל המנהל, wkSubsAll אצל העובד). טלפון הספק – "טלפון / ווטסאפ" בהגדרות כרטיס הספק (רשות; אפשר להקליד בשליחה).
   כל כתיבה וקריאה – דרך פונקציות השרת (functions/po.js); ההרשאות נאכפות בשרת. כאן רק מה מוצג למי.
   ווטסאפ: קישור wa.me עם הודעה מוכנה – נפתח בטלפון, והמשתמש שולח בעצמו. "נשלחה" מסומן רק בלחיצה על "סימנתי ששלחתי"; לא מוצג שההודעה נשלחה או נקראה.
   רכיבי D1 בלבד (.li .card .btn .chip .f .tag .sec .empty .note), משתני ערכת נושא, בלי צבע קבוע. שורות עם flex-wrap – נוח בטלפון ובטאבלט. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const NB='_';
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const on=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders')&&(wp('ord')||wp('prc'));
const mgr=()=>isA()||!!(SY&&SY.sa);
const brs=()=>brAll().filter(b=>b.on);
const hasBr=()=>brs().length>0;
const myBrs=()=>{const m=brMineIds();return brs().filter(b=>!m||m.includes(b.id))};
const bn=id=>id===NB||!id?'':brNm(id);
const rid=()=>{const a=new Uint8Array(12);crypto.getRandomValues(a);return 'r'+[...a].map(x=>x.toString(36).padStart(2,'0')).join('').slice(0,22)};
const tm=t=>{if(!t)return '';const d=new Date(t);return d.toLocaleDateString('he-IL',{day:'numeric',month:'numeric',year:'2-digit'})+' '+d.toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'})};
const n3=x=>Math.round(x*1000)/1000;
const num=v=>{const x=Number(String(v==null?'':v).replace(',','.').trim());return String(v==null?'':v).trim()!==''&&Number.isFinite(x)?x:null};
const ST={draft:'טיוטה',wait:'ממתינה לאישור מנהל',ok:'מאושרת',sent:'נשלחה לספק',part:'התקבלה חלקית',rcv:'התקבלה',cancel:'בוטלה'};
const STT={draft:'',wait:' t1',ok:' t3',sent:' t3',part:' t1',rcv:'',cancel:' t4'};
const FL=[['open','פתוחות'],['draft','טיוטה'],['wait','ממתינות לאישור'],['ok','מאושרות'],['sent','נשלחו'],['part','חלקיות'],['rcv','התקבלו'],['cancel','בוטלו'],['all','הכל']];
const OPEN=['draft','wait','ok','sent','part'];
const UN={u:'יחידה',pk:'אריזה',ct:'קרטון'};
const LOGA={create:'נוצרה',edit:'נערכה',submit:'נשלחה לאישור',approve:'אושרה',back:'הוחזרה לטיוטה',sent:'נשלחה לספק',recv:'קליטה',cancel:'ביטול'};
const GEN='הפעולה נכשלה, נסה שוב';
const OLDMSG='התכונה תפעל אחרי עדכון השרת';
const isOld=e=>!!e&&!e.offline&&(e.reason==='internal'||(!e.reason&&(e.message===GEN||e.message==='אין לך הרשאה לפעולה הזו')));
const err=e=>toast(!e?GEN:e.offline?e.message:isOld(e)?OLDMSG:(e.message||GEN));
const Q={L:null,lk:'',st:'open',c:{},ed:null,busy:0,sg:null,sbr:'',sel:{},ps:''};
const typing=()=>{const a=document.activeElement;return !!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.closest('#main'))};
const redraw=re=>{if(re.test(cur().v)&&!typing()&&!document.querySelector('#dlg[open]'))rerender()};
const loading=T=>({t:T,h:'<div class="empty">טוען…</div>'});
const deny=T=>({t:T,h:'<div class="empty">אין לך הרשאה להזמנות רכש (צריך הרשאת הזמנות או מלאי)</div>'});
const guard=async(el,fn)=>{if(Q.busy)return;Q.busy=1;if(el)el.disabled=true;try{return await fn()}finally{Q.busy=0;if(el)el.disabled=false}};

/* ---------- ספקים ומוצרים ---------- */
const sups=()=>{try{const L=(isW()&&typeof wkSubsAll==='function')?wkSubsAll():(typeof usSupSubs==='function'?usSupSubs():[]);return L.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'he'))}catch(e){return[]}};
const normS=v=>String(v||'').toLowerCase().replace(/בע["'״׳]?מ/g,'').replace(/[^\p{L}\p{N}]/gu,'');
const supById=id=>sups().find(s=>s.id===id)||null;
const supByName=nm=>{const k=normS(nm);if(!k)return null;return sups().find(s=>[s.name].concat(s.al||[]).some(x=>normS(x)===k))||null};
const prods=()=>{const O=window.__ox;return O&&Array.isArray(O.P)?O.P:null};
const prodOf=pid=>(prods()||[]).find(p=>p.id===pid)||null;
async function needProds(){if(prods())return;try{if(window.__oxLoadAll)await window.__oxLoadAll()}catch(e){}redraw(/^po/)}
const intl=p=>{let d=String(p||'').replace(/[^\d+]/g,'');if(d[0]==='+')d=d.slice(1);else if(d[0]==='0')d='972'+d.slice(1);return d};

/* ---------- טעינה ---------- */
async function listLoad(k,force){if(Q.ld||(!force&&Q.L&&Q.lk===k))return;Q.ld=1;Q.lerr='';
 try{const a=k&&k.startsWith('sup:')?{sup:k.slice(4)}:{};const r=await fnCall('poList',a);Q.L=r.L||[];Q.lk=k;Q.isM=!!r.mgr}
 catch(e){Q.L=[];Q.lk=k;Q.lerr=e&&e.offline?'אין חיבור לאינטרנט – נסו לרענן':(isOld(e)?OLDMSG:(e.message||GEN))}
 finally{Q.ld=0;redraw(/^poL/)}}
async function one(id){if(Q.c[id]&&Q.c[id].ld)return;Q.c[id]={ld:1};try{const r=await fnCall('poGet',{id});Q.c[id]=r}catch(e){Q.c[id]={err:e&&e.offline?'אין חיבור לאינטרנט':(isOld(e)?OLDMSG:(e.message||GEN))}}redraw(/^po(Card|Rcv)/)}
const drop=id=>{delete Q.c[id];Q.L=null};

/* ---------- כניסות ---------- */
const entry='<button class="btn g s w" style="margin-top:6px" data-a="go" data-v="poL">הזמנות רכש מספקים</button>';
{const f=V.ox;if(f)V.ox=()=>{const r=f();try{if(r&&r.h&&on()&&!r.h.includes('data-v="poL"'))r.h=r.h.replace('<div class="chips scroll-x nw" role="group" aria-label="סינון לפי סטטוס"',entry+'<div class="chips scroll-x nw" role="group" aria-label="סינון לפי סטטוס"')}catch(e){}return r}}
{const f=V.pi;if(f)V.pi=()=>{const r=f();try{if(r&&r.h&&on()&&!wp('ord')&&!r.h.includes('data-v="poL"'))r.h=entry+r.h}catch(e){}return r}}
{const f=V.card;if(f)V.card=id=>{const r=f(id);try{const u=typeof subById==='function'&&subById(id),c=u&&cat(u.cat);if(r&&r.h&&u&&c&&c.beh==='sup'&&on())r.h+=`<button class="btn g w" style="margin-top:8px" data-a="go" data-v="poL" data-arg="sup:${esc(id)}">היסטוריית רכש מהספק</button>`}catch(e){}return r}}
window.poOpen=id=>{if(!on())return;if(id){drop(id);go('poCard',String(id))}else go('poL')};

/* ---------- רשימה ---------- */
const inF=(p,k)=>k==='all'||(k==='open'?OPEN.includes(p.st):p.st===k);
const rowH=p=>`<button class="li" data-a="go" data-v="poCard" data-arg="${esc(p.id)}"><div class="m"><b>#${p.no} · ${esc(p.sup&&p.sup.name||'')}</b><small>${esc(tm(p.at))}${hasBr()&&p.br&&p.br!==NB?' · '+esc(bn(p.br)):''} · ${p.n} שורות${p.byName?' · '+esc(p.byName):''}</small></div><span class="tag${STT[p.st]||''}">${ST[p.st]||p.st}</span>${p.total?`<b class="a">${ils(p.total)}</b>`:''}</button>`;
V.poL=arg=>{const sp=arg&&String(arg).startsWith('sup:')?String(arg):'';const s=sp?supById(sp.slice(4)):null;const T=sp?'היסטוריית רכש'+(s?' · '+s.name:''):'הזמנות רכש';if(!on())return deny(T);
 if(!Q.L||Q.lk!==sp){listLoad(sp,true);return loading(T)}
 const cnt=k=>Q.L.filter(p=>inF(p,k)).length,L=Q.L.filter(p=>inF(p,sp?'all':Q.st));
 const chips=sp?'':`<div class="chips scroll-x nw" role="group" aria-label="סינון לפי סטטוס" style="margin:8px 0">${FL.map(([k,l])=>`<button class="chip ${Q.st===k?'on':''}" data-a="poSt" data-k="${k}" aria-pressed="${Q.st===k}">${l} ${cnt(k)}</button>`).join('')}</div>`;
 const wait=!sp&&mgr()&&cnt('wait')?`<div class="card" style="margin:8px 0;border-color:var(--acc)"><b>${cnt('wait')} הזמנות רכש ממתינות לאישור שלך</b></div>`:'';
 const top=`<div class="row" style="margin-bottom:8px;flex-wrap:wrap"><button class="btn grow" data-a="poNew"${sp?` data-sup="${esc(sp.slice(4))}"`:''}>${typeof ico==='function'?ico('plus'):''}הזמנת רכש חדשה</button>${sp?'':'<button class="btn g grow" data-a="go" data-v="poSug">מה להזמין</button>'}</div>`;
 const tot=sp&&L.length?`<div class="card" style="margin:8px 0"><div class="row" style="justify-content:space-between"><span>${L.length} הזמנות</span><b>${ils(Math.round(L.filter(p=>p.st!=='cancel').reduce((a,p)=>a+(p.total||0),0)*100)/100)} צפוי לפני מע"מ</b></div></div>`:'';
 return{t:T,s:sp?'כל הזמנות הרכש מהספק':'טיוטה, אישור, שליחה וקליטה',h:top+wait+chips+tot+(Q.lerr?`<div class="empty">${esc(Q.lerr)}</div>`:L.length?L.map(rowH).join(''):'<div class="empty">אין הזמנות רכש</div>')+'<button class="btn g s w" style="margin-top:8px" data-a="poRe">רענן</button>'}};
ACT.poSt=el=>{Q.st=el.dataset.k;rerender()};
ACT.poRe=()=>{Q.L=null;rerender()};

/* ---------- יצירה ועריכה ---------- */
const units=p=>{const o=['pk'];if(p&&p.pk>1)o.unshift('u');if(p&&p.ct>0)o.push('ct');return o};
const unitL=(p,u)=>u==='pk'?(p&&p.pk>1?`אריזה (${p.pk} יח׳)`:'יחידה / אריזה'):u==='ct'?`קרטון (${p&&p.ct||'?'} אריזות)`:'יחידה בודדת';
function edNew(o){Q.ed=Object.assign({id:null,ver:undefined,sup:'',br:hasBr()?(myBrs()[0]||{}).id||'':NB,lines:[],note:''},o||{});Q.ps=''}
ACT.poNew=el=>{if(!on())return;edNew({sup:el&&el.dataset&&el.dataset.sup||''});needProds();go('poEd')};
const lineH=(l,i)=>{const p=prodOf(l.pid)||{pk:l.pk,ct:l.ct,name:l.n};const U=units(p);if(!U.includes(l.unit))U.push(l.unit);
 return `<div class="li" style="cursor:default;flex-wrap:wrap;gap:6px"><div class="m" style="min-width:160px;flex:2"><b>${esc(l.n||p.name||'')}</b>${p.q?`<small>במלאי: ${n3(Object.values(p.q).reduce((a,v)=>a+(typeof v==='number'?v:0),0))}</small>`:''}</div>
 <label class="f" style="flex:1;min-width:80px;margin:0"><small class="note">כמות</small><input type="number" inputmode="decimal" min="0" step="any" value="${l.qty==null?'':esc(String(l.qty))}" data-i="poLq" data-k="${i}" style="min-height:44px"></label>
 <label class="f" style="flex:1;min-width:120px;margin:0"><small class="note">יחידה</small><select data-c="poLu" data-k="${i}" style="min-height:44px">${U.map(u=>`<option value="${u}"${l.unit===u?' selected':''}>${esc(unitL(p,u))}</option>`).join('')}</select></label>
 <label class="f" style="flex:1;min-width:90px;margin:0"><small class="note">מחיר צפוי ליחידה (לפני מע"מ)</small><input type="number" inputmode="decimal" min="0" step="any" value="${l.price==null?'':esc(String(l.price))}" data-i="poLp" data-k="${i}" style="min-height:44px"></label>
 <button class="btn g s" data-a="poLx" data-k="${i}" aria-label="הסר שורה" style="min-height:44px">✕</button></div>`};
V.poEd=()=>{const E=Q.ed,T=E&&E.id?'עריכת הזמנת רכש':'הזמנת רכש חדשה';if(!on())return deny(T);if(!E)return{t:T,h:'<div class="empty">אין טיוטה פתוחה</div>'};
 const S=sups(),P=prods();
 const supSel=`<label class="f"><span>ספק (מכרטיסי הספקים)</span><select data-c="poSup" style="min-height:44px"><option value="">בחרו ספק…</option>${S.map(s=>`<option value="${esc(s.id)}"${E.sup===s.id?' selected':''}>${esc(s.name)}</option>`).join('')}</select></label>${S.length?'':'<p class="note">אין כרטיסי ספקים. מנהל מוסיף ספק בהוצאות → ספקים.</p>'}`;
 const brSel=hasBr()?`<label class="f"><span>סניף מקבל</span><select data-c="poBr" style="min-height:44px">${myBrs().map(b=>`<option value="${esc(b.id)}"${E.br===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}</select></label>`:'';
 const qq=normS(Q.ps);const hits=P&&qq?P.filter(p=>p.on!==false&&(normS(p.name).includes(qq)||String(p.barcode||'')===Q.ps.trim())).slice(0,20):[];
 const srch=`<div class="sec"><h3>הוספת מוצר</h3></div><label class="f"><span>חיפוש לפי שם או ברקוד</span><input data-i="poPs" value="${esc(Q.ps)}" autocomplete="off" style="min-height:44px"></label>${!P?'<div class="note">טוען מוצרים…</div>':hits.map(p=>`<button class="li" data-a="poAdd" data-id="${esc(p.id)}"><div class="m"><b>${esc(p.name)}</b><small>${p.sup?esc(p.sup)+' · ':''}${p.pk>1?'אריזה '+p.pk+' · ':''}${p.ct?'קרטון '+p.ct:''}</small></div><span class="tag">הוסף</span></button>`).join('')}`;
 const tot=Math.round(E.lines.reduce((a,l)=>a+(num(l.qty)!=null&&num(l.price)!=null?num(l.qty)*num(l.price):0),0)*100)/100;
 return{t:T,s:E.id?'#'+(E.no||''):'',h:`<div class="card">${supSel}${brSel}<label class="f"><span>הערה לספק (רשות)</span><textarea data-i="poNote" maxlength="300" rows="2">${esc(E.note||'')}</textarea></label></div>
 <div class="sec"><h3>שורות (${E.lines.length})</h3></div>${E.lines.length?E.lines.map(lineH).join(''):'<div class="empty">עדיין אין שורות – חפשו מוצר למטה</div>'}
 ${tot?`<div class="card" style="margin:8px 0"><div class="row" style="justify-content:space-between"><span>סה״כ צפוי לפני מע"מ</span><b class="amt">${ils(tot)}</b></div></div>`:''}
 <div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="btn grow" data-a="poSave">שמור טיוטה</button><button class="btn g grow" data-a="poSave" data-sub="1">${mgr()?'שמור ואשר':'שמור ושלח לאישור מנהל'}</button></div>${srch}`}};
INP.poPs=el=>{Q.ps=el.value;clearTimeout(Q.pst);Q.pst=setTimeout(()=>{const a=document.activeElement,pos=a&&a.selectionStart;rerender();const n=document.querySelector('[data-i="poPs"]');if(n){n.focus();try{n.setSelectionRange(pos,pos)}catch(e){}}},250)};
INP.poNote=el=>{if(Q.ed)Q.ed.note=el.value};
INP.poLq=el=>{const l=Q.ed&&Q.ed.lines[+el.dataset.k];if(l)l.qty=el.value};
INP.poLp=el=>{const l=Q.ed&&Q.ed.lines[+el.dataset.k];if(l)l.price=el.value};
CHG.poLu=el=>{const l=Q.ed&&Q.ed.lines[+el.dataset.k];if(l){l.unit=el.value;rerender()}};
CHG.poSup=el=>{if(Q.ed)Q.ed.sup=el.value};
CHG.poBr=el=>{if(Q.ed)Q.ed.br=el.value};
ACT.poLx=el=>{if(Q.ed){Q.ed.lines.splice(+el.dataset.k,1);rerender()}};
ACT.poAdd=el=>{const p=prodOf(el.dataset.id);if(!p||!Q.ed)return;Q.ed.lines.push({pid:p.id,n:p.name,qty:'',unit:'pk',price:'',pk:p.pk,ct:p.ct});Q.ps='';rerender()};
ACT.poSave=el=>{const E=Q.ed;if(!E)return;const sub=el.dataset.sub==='1';
 if(!E.sup)return toast('בחרו ספק');const s=supById(E.sup);if(!s&&!E.supN)return toast('הספק לא נמצא בכרטיסי הספקים');
 if(!E.lines.length)return toast('הוסיפו לפחות שורה אחת');
 const lines=[];for(const [i,l] of E.lines.entries()){const q=num(l.qty),pr=num(l.price);if(q==null||q<=0)return toast(`שורה ${i+1}: כמות חייבת להיות גדולה מ-0`);if(pr!=null&&pr<0)return toast(`שורה ${i+1}: מחיר לא תקין`);lines.push(Object.assign({pid:l.pid,qty:q,unit:l.unit||'pk'},pr!=null?{price:pr}:{}))}
 const a={sup:{id:E.sup,name:(s&&s.name)||E.supN},br:hasBr()?E.br:NB,lines,note:String(E.note||'').trim()};
 if(E.id){a.id=E.id;if(typeof E.ver==='number')a.ver=E.ver}else a.reqId=E.rq||(E.rq=rid());
 guard(el,async()=>{try{const r=await fnCall('poSave',a);if(sub)await fnCall('poAct',{id:r.id,act:'submit'});Q.ed=null;drop(r.id);
   toast(sub?(mgr()?`הזמנת רכש #${r.no} אושרה`:`הזמנת רכש #${r.no} נשלחה לאישור מנהל`):`טיוטה #${r.no} נשמרה`);
   const i=NAV.map(x=>x.v).lastIndexOf('poEd');if(i>=0&&i===NAV.length-1)NAV.pop();go('poCard',r.id)}
  catch(e){if(e&&e.reason==='stale'){toast('ההזמנה השתנתה בינתיים – נטענת מחדש');drop(E.id);Q.ed=null;go('poCard',E.id)}else err(e)}})};

/* ---------- כרטיס ---------- */
const lineTxt=l=>`${n3(l.qty)} × ${UN[l.unit]||l.unit}${typeof l.price==='number'?' · '+ils(l.price)+' ליחידה':''}`;
V.poCard=id=>{const T='הזמנת רכש';if(!on())return deny(T);const c=Q.c[id];if(!c||c.ld){if(!c)one(id);return loading(T)}if(c.err)return{t:T,h:`<div class="empty">${esc(c.err)}</div><button class="btn g w" data-a="poRef" data-id="${esc(id)}">נסה שוב</button>`};
 const p=c.po,M=c.mgr,st=p.st;
 const lines=(p.lines||[]).map(l=>`<div class="li" style="cursor:default;flex-wrap:wrap"><div class="m"><b>${esc(l.n)}</b><small>${esc(lineTxt(l))}${l.got?' · התקבלו '+n3(l.got):''}</small></div>${typeof l.price==='number'?`<b class="a">${ils(Math.round(l.qty*l.price*100)/100)}</b>`:''}</div>`).join('');
 const b=(a,l,g,x)=>`<button class="btn${g?' g':''} grow" data-a="${a}" data-id="${esc(id)}"${x||''}>${l}</button>`;
 const acts=[];
 if(st==='draft'){acts.push(b('poEdit','ערוך',1));acts.push(M?b('poDo','אשר',0,' data-act="approve"'):b('poDo','שלח לאישור מנהל',0,' data-act="submit"'))}
 if(st==='wait'){if(M){acts.push(b('poDo','אשר',0,' data-act="approve"'));acts.push(b('poBack','החזר לטיוטה',1))}acts.push(b('poEdit','ערוך',1))}
 if(st==='ok'){acts.push(b('poWa','שליחה לספק בווטסאפ',0));acts.push(b('poPdf','מסמך PDF / שיתוף',1));if(window.A4P)acts.push(b('a4As','הדפסה',1,' data-x="poPdf"'));acts.push(b('poMark','סימנתי ששלחתי לספק',1));if(M)acts.push(b('poEdit','ערוך',1))}
 if(['ok','sent','part'].includes(st))acts.push(b('poRcvGo','קליטת סחורה',st==='ok'));
 if(['sent','part','rcv'].includes(st)){acts.push(b('poPdf','מסמך PDF',1));if(window.A4P)acts.push(b('a4As','הדפסה',1,' data-x="poPdf"'))}
 const canX=(st==='draft'||st==='wait')||(M&&['ok','sent','part'].includes(st));
 const ap=p.ap?`<p class="note" style="margin:4px 0 0">אושרה על ידי ${esc(p.ap.name||'')} · ${esc(tm(p.ap.at))}</p>`:'';
 const sn=p.sent?`<p class="note" style="margin:4px 0 0">סומנה "נשלחה לספק" על ידי ${esc(p.sent.name||'')} · ${esc(tm(p.sent.at))} (סימון ידני – אין אישור מסירה מווטסאפ)</p>`:'';
 const cx=p.cx?`<p class="note" style="margin:4px 0 0;color:var(--bad)">בוטלה על ידי ${esc(p.cx.name||'')} · ${esc(tm(p.cx.at))}${p.cx.why?' · '+esc(p.cx.why):''}</p>`:'';
 const rv=(c.rv||[]).map(r=>`<div class="card" style="margin:6px 0"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><b>קליטה · ${esc(tm(r.t))}</b><small>${esc(r.name)}${r.inv?' · חשבונית '+esc(r.inv):''}</small></div>${(r.lines||[]).map(x=>`<div class="note">${esc(x.n)}: התקבלו ${n3(x.q)}${x.dq?` · <b>${x.dq>0?'עודף':'חסר'} ${Math.abs(x.dq)}</b> מול ההזמנה`:''}${typeof x.pa==='number'?' · '+ils(x.pa):''}${x.dp?` · <b>הפרש מחיר ${x.dp>0?'+':''}${ils(x.dp)}</b>`:''}</div>`).join('')}${r.img?`<button class="btn g s" style="margin-top:6px" data-a="poImgV" data-id="${esc(id)}" data-rq="${esc(r.id)}">צילום החשבונית</button>`:''}</div>`).join('');
 const lg=(c.log||[]).map(x=>`<div class="note" style="padding:6px 0;border-bottom:1px solid var(--line)">${esc(tm(x.t))} · ${esc(x.name||'')} · ${esc(LOGA[x.act]||x.act)}${x.note?' – '+esc(x.note):''}</div>`).join('');
 return{t:'הזמנת רכש #'+p.no,s:ST[st],h:`<div class="card"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><b>${esc(p.sup&&p.sup.name||'')}</b><span class="tag${STT[st]||''}">${ST[st]||st}</span></div>
 <p class="note" style="margin:6px 0 0">${esc(tm(p.at))}${hasBr()&&p.br&&p.br!==NB?' · לסניף '+esc(bn(p.br)):''}${p.byName?' · יצר/ה '+esc(p.byName):''}</p>${p.note?`<p style="margin:6px 0 0">${esc(p.note)}</p>`:''}${ap}${sn}${cx}</div>
 <div class="sec"><h3>שורות</h3></div>${lines}${p.total?`<div class="card" style="margin:8px 0"><div class="row" style="justify-content:space-between"><span>סה״כ צפוי לפני מע"מ</span><b class="amt">${ils(p.total)}</b></div></div>`:''}
 ${st==='wait'&&!M?'<p class="note">ממתינה לאישור מנהל. שליחה לספק – רק אחרי אישור.</p>':''}${st==='draft'?'<p class="note">טיוטה – עדיין לא נשלחה לאישור.</p>':''}
 ${acts.length?`<div class="row" style="margin-top:10px;flex-wrap:wrap;gap:6px">${acts.join('')}</div>`:''}
 ${rv?`<div class="sec"><h3>קליטות</h3></div>${rv}`:''}
 ${canX?`<button class="btn g w" style="margin-top:14px" data-a="poX" data-id="${esc(id)}">${st==='part'?'סגור – היתרה לא תתקבל':'בטל הזמנת רכש'}</button>`:''}
 <details style="margin-top:12px"><summary>יומן שינויים (${(c.log||[]).length})</summary>${lg||'<div class="note">אין</div>'}</details>
 <button class="btn g s w" style="margin-top:8px" data-a="poRef" data-id="${esc(id)}">רענן</button>`}};
ACT.poRef=el=>{drop(el.dataset.id);rerender()};
const after=async(id,msg)=>{toast(msg);drop(id);await one(id)};
ACT.poDo=el=>{const id=el.dataset.id,act=el.dataset.act;guard(el,async()=>{try{const r=await fnCall('poAct',{id,act});await after(id,r.st==='ok'?'הזמנת הרכש אושרה':r.st==='wait'?'נשלחה לאישור מנהל':'עודכן')}catch(e){err(e);drop(id);one(id)}})};
ACT.poBack=el=>{const id=el.dataset.id;dlg(`<h3>החזרה לטיוטה</h3><form data-f="poBackF"><input type="hidden" name="id" value="${esc(id)}"><label class="f"><span>מה לתקן (רשות)</span><input name="note" maxlength="200"></label><div class="row"><button class="btn grow">החזר</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.poBackF=f=>{const x=fd(f);closeDlg();guard(null,async()=>{try{await fnCall('poAct',Object.assign({id:x.id,act:'back'},x.note?{note:x.note}:{}));await after(x.id,'הוחזרה לטיוטה')}catch(e){err(e)}})};
ACT.poX=el=>{const id=el.dataset.id;dlg(`<h3>ביטול הזמנת רכש</h3><form data-f="poXF"><input type="hidden" name="id" value="${esc(id)}"><label class="f"><span>סיבה</span><input name="note" maxlength="200" required></label><div class="row"><button class="btn r grow">כן, בטל</button><button type="button" class="btn g grow" data-a="closeDlg">חזרה</button></div></form>`)};
FRM.poXF=f=>{const x=fd(f);if(!String(x.note||'').trim())return toast('כתבו סיבה');closeDlg();guard(null,async()=>{try{await fnCall('poAct',{id:x.id,act:'cancel',note:x.note});await after(x.id,'הזמנת הרכש בוטלה')}catch(e){err(e)}})};
ACT.poEdit=el=>{const c=Q.c[el.dataset.id];if(!c||!c.po)return;const p=c.po;edNew({id:c.po.id,no:p.no,ver:p.upd,sup:p.sup&&p.sup.id||'',supN:p.sup&&p.sup.name||'',br:p.br||NB,note:p.note||'',lines:(p.lines||[]).map(l=>({pid:l.pid,n:l.n,qty:l.qty,unit:l.unit,price:typeof l.price==='number'?l.price:''}))});needProds();go('poEd')};
ACT.poPdf=el=>{if(el.dataset.busy)return;el.dataset.busy='1';return(async()=>{try{const r=await fnCall('poPdf',{id:el.dataset.id});await dxShareDU('data:application/pdf;base64,'+r.b64,'הזמנת רכש '+r.no)}catch(e){err(e)}finally{delete el.dataset.busy}})()};
const waText=p=>{const L=(p.lines||[]).map((l,i)=>`${i+1}. ${l.n} – ${n3(l.qty)} ${UN[l.unit]||''}`);const b=hasBr()&&p.br&&p.br!==NB?`\nלסניף: ${bn(p.br)}`:'';
 return `שלום, הזמנת רכש מס׳ ${p.no}${b}\n${L.join('\n')}${p.note?'\nהערה: '+p.note:''}\nתודה`};
ACT.poWa=el=>{const c=Q.c[el.dataset.id];if(!c||!c.po)return;const p=c.po,s=supById(p.sup&&p.sup.id);
 dlg(`<h3>שליחה לספק בווטסאפ</h3><form data-f="poWaF"><input type="hidden" name="id" value="${esc(p.id||el.dataset.id)}"><label class="f"><span>טלפון הספק</span><input name="ph" value="${esc(s&&s.ph||'')}" dir="ltr" inputmode="tel" required maxlength="20"></label>
 <p class="note">${s&&s.ph?'':'אפשר לשמור את הטלפון בהגדרות כרטיס הספק. '}הקישור פותח את ווטסאפ עם הודעה מוכנה – השליחה עצמה נעשית בטלפון. כדאי לצרף גם את מסמך ה-PDF (כפתור "מסמך PDF / שיתוף").</p>
 <div class="row"><button class="btn grow">פתח את ווטסאפ</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.poWaF=f=>{const x=fd(f),c=Q.c[x.id];const d=intl(x.ph);if(d.length<11)return toast('מספר טלפון לא תקין');closeDlg();
 window.open('https://wa.me/'+d+'?text='+encodeURIComponent(waText(c.po)),'_system');
 setTimeout(()=>dlg(`<h3>שלחת את ההודעה לספק?</h3><p class="note">האפליקציה לא יודעת אם ההודעה נשלחה או נקראה. סמנו "נשלחה" רק אחרי ששלחתם בפועל.</p><div class="row"><button class="btn grow" data-a="poMark" data-id="${esc(x.id)}" data-ok="1">כן, סמן "נשלחה לספק"</button><button class="btn g grow" data-a="closeDlg">עוד לא</button></div>`),600)};
ACT.poMark=el=>{const id=el.dataset.id;const go1=()=>guard(null,async()=>{try{await fnCall('poAct',{id,act:'sent'});await after(id,'סומנה "נשלחה לספק"')}catch(e){err(e)}});
 if(el.dataset.ok){closeDlg();return go1()}ask('לסמן שהזמנת הרכש נשלחה לספק? (סמנו רק אחרי ששלחתם בפועל)',go1,'כן, נשלחה')};
ACT.poImgV=el=>{if(el.dataset.busy)return;el.dataset.busy='1';(async()=>{try{const r=await fnCall('poGet',{id:el.dataset.id,img:el.dataset.rq});let L=[r.du];if(String(r.du).startsWith('PAGES:')){try{L=JSON.parse(r.du.slice(6))}catch(e){}}
  dlg(`<h3>צילום חשבונית הספק</h3>${L.filter(u=>/^data:image\//.test(u)).map(u=>`<img src="${esc(u)}" alt="צילום" style="max-width:100%;display:block;margin:6px 0">`).join('')}<button class="btn g w" data-a="closeDlg">סגור</button>`)}catch(e){err(e)}finally{delete el.dataset.busy}})()};

/* ---------- קליטת סחורה ---------- */
ACT.poRcvGo=el=>{const id=el.dataset.id;if(Q.c[id]&&Q.c[id].po&&Q.c[id].po.ext&&Q.c[id].po.ext.src==='aex')delete Q.c[id];Q.rc={id,v:{},img:null,inv:'',rq:rid()};go('poRcv',id)};
/* אליאקספרס שלב F (21.12.2026): הזמנת רכש שנוצרה מקנייה באליאקספרס (ext.src 'aex') – עלות נחיתה ליחידה (הסכום ששולם על השורה כולל חלק יחסי מהמשלוח ÷ כמות). תצוגה בלבד */
const aexLc=(p,i)=>{const e=p&&p.ext;return e&&e.src==='aex'&&Array.isArray(e.lc)&&typeof e.lc[i]==='number'?' · עלות נחיתה '+ils(e.lc[i]/100)+' ליחידה (אליאקספרס, כולל משלוח)':''};
/* אליאקספרס סבב 2 שלב 5: יחידות בהחזרה בשורה (c.rt מהשרת – t: כל ההחזרות שלא נדחו, nc: "לא הגיע" / "חסר בחבילה"). רק nc מוריד מהכמות המוצעת – פגום / לא תואם הגיעו פיזית */
const rtN=(c,k,i)=>{const a=c&&c.rt&&c.rt[k];return Array.isArray(a)&&a[i]>0?a[i]:0};
const aexRt=(c,i)=>rtN(c,'t',i)?' · '+n3(rtN(c,'t',i))+" יח' בהחזרה":'';
const sugQ=(c,l,i)=>String(Math.max(0,n3(l.qty-(l.got||0)-rtN(c,'nc',i))));
V.poRcv=id=>{const T='קליטת סחורה';if(!on())return deny(T);const c=Q.c[id];if(!c||c.ld){if(!c)one(id);return loading(T)}if(c.err||!c.po)return{t:T,h:`<div class="empty">${esc(c.err||'לא נמצא')}</div>`};
 if(!Q.rc||Q.rc.id!==id)Q.rc={id,v:{},img:null,inv:'',rq:rid()};const R=Q.rc,p=c.po;
 if(!['ok','sent','part'].includes(p.st))return{t:T,h:`<div class="empty">אי אפשר לקלוט בהזמנה במצב "${esc(ST[p.st]||p.st)}"</div>`};
 const rows=(p.lines||[]).map((l,i)=>{const v=R.v[i]||(R.v[i]={q:sugQ(c,l,i),pr:typeof l.price==='number'?String(l.price):''});
  return `<div class="li" style="cursor:default;flex-wrap:wrap;gap:6px"><div class="m" style="min-width:160px;flex:2"><b>${esc(l.n)}</b><small>הוזמן ${n3(l.qty)} ${UN[l.unit]||''}${l.got?' · התקבל '+n3(l.got):''}${typeof l.price==='number'?' · צפוי '+ils(l.price):''}${aexLc(p,i)}${aexRt(c,i)}</small></div>
  <label class="f" style="flex:1;min-width:90px;margin:0"><small class="note">התקבל עכשיו (${UN[l.unit]||''})</small><input type="number" inputmode="decimal" min="0" step="any" value="${esc(v.q)}" data-i="poRq" data-k="${i}" style="min-height:44px"></label>
  <label class="f" style="flex:1;min-width:90px;margin:0"><small class="note">מחיר בפועל ליחידה (לפני מע"מ)</small><input type="number" inputmode="decimal" min="0" step="any" value="${esc(v.pr)}" data-i="poRp" data-k="${i}" style="min-height:44px"></label></div>`}).join('');
 return{t:'קליטה · הזמנת רכש #'+p.no,s:(p.sup&&p.sup.name)||'',h:`<p class="note">הכמות נכנסת למלאי${hasBr()&&p.br&&p.br!==NB?' בסניף '+esc(bn(p.br)):''} (קרטון / יחידה מומרים ליחידות מלאי), ועלות הקנייה במלאי מתעדכנת לפי המחיר בפועל. 0 = לא הגיע.</p>
 <div class="row" style="flex-wrap:wrap;gap:6px;margin:6px 0"><button class="btn g s" data-a="poRall">הכול התקבל</button><button class="btn g s" data-a="poRnone">אפס הכול</button></div>${rows}
 <div class="card" style="margin-top:8px"><label class="f"><span>מספר חשבונית / תעודת משלוח (רשות)</span><input data-i="poRinv" value="${esc(R.inv)}" maxlength="30" style="min-height:44px"></label>
 <button class="btn g w" data-a="poRimg">${R.img?'✓ צולמה חשבונית – החלפה':'צילום חשבונית הספק (רשות)'}</button></div>
 <button class="btn w" style="margin-top:10px" data-a="poRcvSave" data-id="${esc(id)}">שמור קליטה</button>`}};
INP.poRq=el=>{const v=Q.rc&&Q.rc.v[+el.dataset.k];if(v)v.q=el.value};
INP.poRp=el=>{const v=Q.rc&&Q.rc.v[+el.dataset.k];if(v)v.pr=el.value};
INP.poRinv=el=>{if(Q.rc)Q.rc.inv=el.value};
ACT.poRall=()=>{const c=Q.rc&&Q.c[Q.rc.id];if(!c)return;(c.po.lines||[]).forEach((l,i)=>{Q.rc.v[i]=Object.assign(Q.rc.v[i]||{},{q:sugQ(c,l,i)})});rerender()};
ACT.poRnone=()=>{if(!Q.rc)return;Object.values(Q.rc.v).forEach(v=>{v.q='0'});rerender()};
ACT.poRimg=()=>{let i=document.getElementById('poImgIn');if(!i){i=document.createElement('input');i.type='file';i.id='poImgIn';i.accept='image/*';i.hidden=true;i.dataset.c='poImgPick';document.body.append(i)}i.value='';i.click()};
CHG.poImgPick=el=>{const f=el.files&&el.files[0];if(!f||!Q.rc)return;const r=new FileReader();r.onload=async()=>{let du=String(r.result||'');try{if(typeof ocrDown==='function')du=await ocrDown(du,1800)}catch(e){}if(!/^data:image\//.test(du))return toast('הקובץ אינו תמונה');Q.rc.img=du;rerender()};r.readAsDataURL(f)};
const IMG_CH=700000,IMG_MAX=8;
ACT.poRcvSave=el=>{const R=Q.rc,id=el.dataset.id,c=Q.c[id];if(!R||!c||!c.po)return;
 const lines=[];for(const [k,v] of Object.entries(R.v)){const q=num(v.q),pr=num(v.pr);if(v.q!==''&&(q==null||q<0))return toast('כמות לא תקינה');if(pr!=null&&pr<0)return toast('מחיר לא תקין');if(q>0)lines.push(Object.assign({i:+k,qty:q},pr!=null?{price:pr}:{}))}
 if(!lines.length)return toast('לא סומנה כמות שהתקבלה');
 guard(el,async()=>{try{const r=await fnCall('poRecv',Object.assign({id,reqId:R.rq,lines},String(R.inv||'').trim()?{inv:String(R.inv).trim()}:{}));
   let im='';if(R.img){const np=Math.ceil(R.img.length/IMG_CH);if(np>IMG_MAX)im=' · הצילום גדול מדי ולא נשמר';else{try{for(let k=0;k<np;k++)await fnCall('poImg',{id,rq:R.rq,k,np,data:R.img.slice(k*IMG_CH,(k+1)*IMG_CH)})}catch(e){im=' · שמירת הצילום נכשלה'}}}
   const df=(r.rows||[]).filter(x=>x.dq||x.dp).length;Q.rc=null;
   const i=NAV.map(x=>x.v).lastIndexOf('poRcv');if(i>=0&&i===NAV.length-1)NAV.pop();
   try{if(window.__oxReload)window.__oxReload()}catch(e){}
   await after(id,(r.dup?'הקליטה כבר נשמרה':`נקלט למלאי · ${ST[r.st]||r.st}`)+(df?` · ${df} שורות עם הפרשים`:'')+im);go('poCard',id)}
  catch(e){err(e)}})};

/* ---------- מה להזמין ---------- */
async function sugLoad(br){Q.sg={ld:1};try{const r=await fnCall('poSuggest',hasBr()?{br}:{});Q.sg={L:r.L||[],br};Q.sel={}}catch(e){Q.sg={err:e&&e.offline?'אין חיבור לאינטרנט':(isOld(e)?OLDMSG:(e.message||GEN))}}redraw(/^poSug/)}
const supOpts=x=>{const m=new Map();(x.sups||[]).forEach(s=>{if(s.id&&!m.has(s.id))m.set(s.id,{id:s.id,name:(supById(s.id)||{}).name||s.name,last:s.last})});const bn0=supByName(x.sup);if(bn0&&!m.has(bn0.id))m.set(bn0.id,{id:bn0.id,name:bn0.name});return[...m.values()]};
V.poSug=()=>{const T='מה להזמין';if(!on())return deny(T);const B=myBrs();if(!Q.sbr)Q.sbr=hasBr()?(B[0]||{}).id||'':NB;
 if(!Q.sg||(!Q.sg.ld&&!Q.sg.err&&Q.sg.br!==Q.sbr)){sugLoad(Q.sbr);return loading(T)}if(Q.sg.ld)return loading(T);
 const bc=hasBr()&&B.length>1?`<div class="chips scroll-x nw" role="group" aria-label="סניף" style="margin:8px 0">${B.map(b=>`<button class="chip ${Q.sbr===b.id?'on':''}" data-a="poSbr" data-id="${esc(b.id)}" aria-pressed="${Q.sbr===b.id}">${esc(b.name)}</button>`).join('')}</div>`:'';
 if(Q.sg.err)return{t:T,h:bc+`<div class="empty">${esc(Q.sg.err)}</div><button class="btn g w" data-a="poSre">נסה שוב</button>`};
 const S=sups(),L=Q.sg.L;
 const rows=L.map(x=>{const o=Q.sel[x.pid]||(Q.sel[x.pid]={on:x.rec>0,q:String(x.rec||''),sup:(supOpts(x)[0]||{}).id||''});const so=supOpts(x),oth=S.filter(s=>!so.some(y=>y.id===s.id));
  const why=[x.short?`חסר להזמנות ${x.short}`:'',x.below?`מתחת לרף (${x.min})`:'',x.onOrd?`כבר בהזמנת רכש ${x.onOrd}`:''].filter(Boolean).join(' · ');
  const lp=so.filter(s=>typeof s.last==='number').map(s=>`${esc(s.name)}: ${ils(s.last)}`).join(' · ')||(typeof x.cost==='number'?'עלות במלאי '+ils(x.cost)+' (לפני מע"מ)':'מחיר אחרון לא ידוע');
  return `<div class="li" style="cursor:default;flex-wrap:wrap;gap:6px"><label style="display:flex;align-items:center;gap:6px;min-height:44px"><input type="checkbox" data-c="poSon" data-k="${esc(x.pid)}"${o.on?' checked':''} style="width:22px;height:22px"></label>
  <div class="m" style="min-width:160px;flex:2"><b>${esc(x.n)}</b><small>זמין ${n3(x.q-x.r)} (במלאי ${n3(x.q)}, שמור ${n3(x.r)}) · ${esc(why)}</small><small>${lp}</small></div>
  <label class="f" style="flex:1;min-width:80px;margin:0"><small class="note">כמות (יח׳ מלאי)</small><input type="number" inputmode="decimal" min="0" step="any" value="${esc(o.q)}" data-i="poSq" data-k="${esc(x.pid)}" style="min-height:44px"></label>
  <label class="f" style="flex:1;min-width:130px;margin:0"><small class="note">ספק</small><select data-c="poSsup" data-k="${esc(x.pid)}" style="min-height:44px"><option value="">בחרו…</option>${so.map(s=>`<option value="${esc(s.id)}"${o.sup===s.id?' selected':''}>${esc(s.name)}${typeof s.last==='number'?' · '+ils(s.last):''}</option>`).join('')}${oth.length?'<option disabled>──────</option>':''}${oth.map(s=>`<option value="${esc(s.id)}"${o.sup===s.id?' selected':''}>${esc(s.name)}</option>`).join('')}</select></label>
  <button class="btn g s" data-a="poMinE" data-k="${esc(x.pid)}" style="min-height:44px">רף</button></div>`}).join('');
 return{t:T,s:'מוצרים מתחת לרף או שחסרים להזמנות',h:bc+`<p class="note">כמות מומלצת = עד רף המינימום + החוסר להזמנות פתוחות, פחות מה שכבר בהזמנות רכש פתוחות. רף מינימום – בכפתור "רף" ליד מוצר${mgr()?' (גם כללי לכל הסניפים)':''}.</p>
 ${L.length?rows:'<div class="empty">אין מוצרים שצריך להזמין</div>'}
 ${L.length?'<button class="btn w" style="margin-top:10px" data-a="poSmk">צור טיוטות רכש מהמסומנים (לפי ספק)</button>':''}
 <div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="btn g grow" data-a="poMinAdd">הגדרת רף למוצר אחר</button><button class="btn g grow" data-a="poSre">רענן</button></div>`}};
ACT.poSbr=el=>{Q.sbr=el.dataset.id;Q.sg=null;rerender()};
ACT.poSre=()=>{Q.sg=null;rerender()};
CHG.poSon=el=>{const o=Q.sel[el.dataset.k];if(o)o.on=el.checked};
INP.poSq=el=>{const o=Q.sel[el.dataset.k];if(o)o.q=el.value};
CHG.poSsup=el=>{const o=Q.sel[el.dataset.k];if(o)o.sup=el.value};
ACT.poSmk=el=>{const L=(Q.sg&&Q.sg.L)||[],by=new Map();
 for(const x of L){const o=Q.sel[x.pid];if(!o||!o.on)continue;const q=num(o.q);if(q==null||q<=0)return toast(`"${x.n}": כמות חייבת להיות גדולה מ-0`);if(!o.sup)return toast(`"${x.n}": בחרו ספק`);
  const s=(x.sups||[]).find(y=>y.id===o.sup);if(!by.has(o.sup))by.set(o.sup,[]);by.get(o.sup).push(Object.assign({pid:x.pid,qty:q,unit:'pk'},s&&typeof s.last==='number'?{price:s.last}:{}))}
 if(!by.size)return toast('סמנו לפחות מוצר אחד');
 guard(el,async()=>{const done=[];try{for(const [sid,lines] of by){const s=supById(sid);for(let k=0;k<lines.length;k+=100){const r=await fnCall('poSave',{reqId:rid(),sup:{id:sid,name:(s&&s.name)||sid},br:Q.sbr||NB,lines:lines.slice(k,k+100)});done.push(r.no)}}
  toast(`נוצרו ${done.length} טיוטות רכש: #${done.join(', #')}`);Q.L=null;Q.st='draft';Q.sg=null;go('poL')}catch(e){err(e);if(done.length)toast(`נוצרו ${done.length} טיוטות לפני השגיאה`)}})};
const minDlg=(pid,name,cur0)=>dlg(`<h3>רף מינימום · ${esc(name||'')}</h3><form data-f="poMinF"><input type="hidden" name="pid" value="${esc(pid)}">
 ${hasBr()?`<label class="f"><span>לאיזה סניף</span><select name="br" style="min-height:44px">${myBrs().map(b=>`<option value="${esc(b.id)}"${Q.sbr===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}${mgr()?'<option value="*">כל הסניפים (כללי)</option>':''}</select></label>`:'<input type="hidden" name="br" value="_">'}
 <label class="f"><span>כמות מינימום (ריק = ללא רף)</span><input name="min" type="number" inputmode="decimal" min="0" step="any" value="${cur0==null?'':esc(String(cur0))}"></label>
 <div class="row"><button class="btn grow">שמור</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`);
ACT.poMinE=el=>{const x=((Q.sg&&Q.sg.L)||[]).find(y=>y.pid===el.dataset.k);if(x)minDlg(x.pid,x.n,x.min)};
ACT.poMinAdd=()=>{needProds();dlg(`<h3>רף מינימום למוצר</h3><label class="f"><span>חיפוש מוצר</span><input data-i="poMinS" autocomplete="off" style="min-height:44px"></label><div id="poMinR"></div><button class="btn g w" data-a="closeDlg">סגור</button>`)};
INP.poMinS=el=>{const q=normS(el.value),P=prods()||[],box=document.getElementById('poMinR');if(!box)return;const H=q?P.filter(p=>normS(p.name).includes(q)).slice(0,15):[];
 box.innerHTML=H.map(p=>`<button class="li" data-a="poMinP" data-k="${esc(p.id)}"><div class="m"><b>${esc(p.name)}</b>${p.min?`<small>רף: ${esc(Object.entries(p.min).map(([k,v])=>(k==='*'?'כללי':bn(k)||'')+' '+v).join(' · '))}</small>`:''}</div></button>`).join('')||(q?'<div class="note">לא נמצא</div>':'')};
ACT.poMinP=el=>{const p=prodOf(el.dataset.k);if(!p)return;closeDlg();minDlg(p.id,p.name,p.min&&(p.min[Q.sbr]!=null?p.min[Q.sbr]:p.min['*']))};
FRM.poMinF=f=>{const x=fd(f),v=String(x.min||'').trim()===''?null:num(x.min);if(v!=null&&v<0)return toast('כמות לא תקינה');closeDlg();
 guard(null,async()=>{try{await fnCall('poMin',{pid:x.pid,br:x.br||NB,min:v});toast(v==null?'הרף הוסר':'הרף נשמר');try{const p=prodOf(x.pid);if(p){p.min=Object.assign({},p.min||{});if(v==null)delete p.min[x.br];else p.min[x.br]=v}}catch(e){}Q.sg=null;redraw(/^poSug/)}catch(e){err(e)}})};
/* G2 (21.12.2026) "להזמין שוב" ממלאי חסר (aex-stock.js): טיוטת הזמנת רכש ממולאת. o = { br, lines:[{ pid, n, qty }] }. false = אין הרשאה */
window.poCan=()=>on();
window.poNewWith=o=>{if(!on())return false;o=o||{};const b=o.br&&o.br!==NB&&myBrs().some(x=>x.id===o.br)?o.br:undefined;
 edNew(Object.assign(b?{br:b}:{},{lines:(o.lines||[]).slice(0,100).map(l=>{const p=prodOf(l.pid)||{};return{pid:l.pid,n:l.n||p.name||'',qty:l.qty==null?'':l.qty,unit:'pk',price:'',pk:p.pk,ct:p.ct}})}));needProds();go('poEd');return true};
window.__po={Q,ST,waText,units};
})();
