/* חיסכון לפי עובד וממתין לזיכויים (29.11.2026, משימה 2026-11-29_חיסכון-עובדים-וזיכויים). קובץ עצמאי, נטען אחרי pricing.js.
   - "השוואת מחירים" (V.piSav, פירוט לעובד V.piSavE): כמה כל עובד חסך לחנות בירידות מחיר שהוא דאג להן – לפי חודש ו-24 החודשים האחרונים.
     רואים: מנהל, ועובד עם המתג sav ("רואה השוואת מחירים"). עובד שהמתג דלוק אצלו רואה את כל העובדים. השרת (piSavList) אוכף.
   - "ממתין לזיכויים" (V.piCred): שורות "צריך חשבונית זיכוי" מתמחור החשבוניות, עם "התקבל זיכוי" (piCredClose). רואים: מנהל, ועובד עם המתג crd.
     מנהל בלבד: "סגור (התקבל חלקית)" על שורה שהתקבל בה רק חלק מהסכום.
   - חיבור אוטומטי: חשבונית זיכוי של ספק שהמנהל שומר בהוצאות (או מאשר מעובד) – אם לספק יש זיכויים ממתינים, מחברים (piCredLink):
     סכום זהה לשורה אחת (±1 ₪) או לסך כל השורות של הספק – מחובר לבד; אחרת חלון "לחבר לזיכויים ממתינים?". עוטף את נקודות השמירה בלבד,
     אחרי שהשמירה הרגילה הסתיימה, בתוך try – ההוצאה עצמה לא משתנה ולא נחסמת.
   הכניסה: כפתורים במסך "חשבוניות לתמחור" ובמקומות שבהם מופיעה המשבצת שלו (מדף, הזמנות, בית העובד). */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined'||typeof FRM==='undefined'||!window.PI)return;
const PI=window.PI,ID_OK=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,40}$/.test(v);
const fnc=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return fnCall(n,d)};
const feat=()=>{try{return bzF('shelf')||bzF('orders')}catch(e){return false}};
const mgr=()=>{try{return isA()||!!(SY&&SY.sa)}catch(e){return false}};
const wp=k=>{try{return isW()&&!!(SY&&SY.perms&&typeof SY.perms==='object'&&SY.perms[k]===true)}catch(e){return false}};
const canSav=()=>feat()&&(mgr()||wp('sav')),canCrd=()=>feat()&&(mgr()||wp('crd'));
const ymNow=()=>{try{return new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'}).slice(0,7)}catch(e){return new Date().toISOString().slice(0,7)}};
const YM_OK=v=>typeof v==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
const ymH=ym=>{try{return mfmt(ym)}catch(e){return ym}};
const sh=v=>ils(Number(v)||0);
const errOf=e=>e&&e.offline?e.message:String(e&&e.message||'הטעינה נכשלה');
const re=v=>{try{if(cur().v===v)rerender()}catch(e){}};

/* ---------- השוואת מחירים ---------- */
const SV={ym:'',d:{},b:0,err:''};PI.sav=SV;
async function svLoad(ym,force){if(SV.b||(!force&&SV.d[ym]&&Date.now()-SV.d[ym].t<30e3))return;SV.b=1;SV.err='';
 try{const r=await fnc('piSavList',{ym});SV.d[ym]={t:Date.now(),r}}catch(e){SV.err=errOf(e)}finally{SV.b=0}re('piSav');re('piSavE')}
const svDeny=t=>({t,h:'<div class="empty">אין לך הרשאה להשוואת מחירים. פנה למנהל.</div>'});
function svData(){if(!SV.ym)SV.ym=ymNow();const x=SV.d[SV.ym];if(!x&&!SV.b&&!SV.err)svLoad(SV.ym);return x&&x.r}
const svHead=()=>`<div class="card"><label class="f"><span>חודש</span><input type="month" data-c="psYm" value="${esc(SV.ym)}" max="${esc(ymNow())}"></label>${SV.err?`<p class="note">${esc(SV.err)}</p><button class="btn g w" data-a="psRe">נסה שוב</button>`:''}</div>`;
V.piSav=()=>{const T='השוואת מחירים';if(!canSav())return svDeny(T);const r=svData();
 if(!r)return{t:T,h:svHead()+(SV.err?'':'<div class="empty">טוען…</div>')};
 const L=(r.emps||[]).slice().sort((a,b)=>((b.m||{})[SV.ym]||0)-((a.m||{})[SV.ym]||0)||b.all-a.all);
 const tot=L.reduce((a,e)=>a+((e.m||{})[SV.ym]||0),0);
 return{t:T,s:'כמה כל עובד חסך לחנות בירידות מחיר',h:svHead()
  +(L.length?L.map(e=>`<button class="li" data-a="psEmp" data-id="${esc(e.emp)}"><div class="m"><b>${esc(e.name||'עובד')}</b><small>24 החודשים האחרונים: ${sh(e.all)}</small></div><div class="a">${sh((e.m||{})[SV.ym]||0)}</div></button>`).join('')
   +`<p class="note">סה"כ ב${esc(ymH(SV.ym))}: <b>${sh(tot)}</b> (לפני מע"מ)</p>`:'<div class="empty">עוד אין חיסכון רשום. בתמחור חשבונית, כשהעלות יורדת, בוחרים "מי הוריד את המחיר?"</div>')
  +(r.more?'<p class="note">מוצגות רק 10,000 השורות הראשונות.</p>':'')+'<button class="btn g s w" style="margin-top:8px" data-a="psRe">רענן</button>'}};
CHG.psYm=el=>{const v=String(el.value||'');if(!YM_OK(v))return;SV.ym=v;SV.err='';rerender()};
ACT.psRe=()=>{SV.err='';svLoad(SV.ym||ymNow(),true)};
ACT.psEmp=el=>{if(ID_OK(el.dataset.id))go('piSavE',el.dataset.id)};
V.piSavE=emp=>{const T='חיסכון לפי עובד';if(!canSav())return svDeny(T);const r=svData();
 if(!r)return{t:T,h:SV.err?`<div class="card"><p class="note">${esc(SV.err)}</p><button class="btn g w" data-a="psRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'};
 const e=(r.emps||[]).find(x=>x.emp===emp)||{name:'עובד',all:0,m:{}},R=(r.rows||[]).filter(x=>x.emp===emp);
 const G=new Map();for(const x of R){const k=x.pid+'|'+x.hi+'|'+x.lo;if(!G.has(k))G.set(k,{x,L:[],s:0});const g=G.get(k);g.L.push(x);g.s+=Number(x.total)||0}
 const sum=R.reduce((a,x)=>a+(Number(x.total)||0),0);
 const grp=[...G.values()].map(g=>`<div class="card"><b>${esc(g.x.pn||'מוצר')}</b>${g.x.sup?`<small style="display:block;color:var(--mut)">ספק: ${esc(g.x.sup)}</small>`:''}<p style="margin:6px 0">ירד מ-${sh(g.x.hi)} ל-${sh(g.x.lo)} ליחידה (חיסכון ${sh(g.x.unit)} ליחידה)</p>`
  +g.L.map(x=>`<div class="li" style="cursor:default"><div class="m"><b>${x.date?esc(dfmt(x.date)):''}${x.inv?' · חשבונית '+esc(x.inv):''}</b><small>כמות ${esc(String(x.qty))}</small></div><div class="a">${sh(x.total)}</div></div>`).join('')
  +`<p class="note" style="margin:6px 0 0">סה"כ למוצר: <b>${sh(g.s)}</b></p></div>`).join('');
 return{t:T,s:e.name||'',h:svHead()+(grp||`<div class="empty">אין חיסכון ב${esc(ymH(SV.ym))}</div>`)
  +`<div class="card"><b>סה"כ ב${esc(ymH(SV.ym))}: ${sh(sum)}</b><small style="display:block;color:var(--mut)">24 החודשים האחרונים: ${sh(e.all)} · הסכומים לפני מע"מ</small></div>`}};

/* ---------- ממתין לזיכויים ---------- */
const CR={r:null,b:0,err:'',t:0};PI.cred=CR;
async function crLoad(force){if(CR.b||(!force&&CR.r&&Date.now()-CR.t<30e3))return CR.r;CR.b=1;CR.err='';
 try{CR.r=await fnc('piCredList',{});CR.t=Date.now()}catch(e){CR.err=errOf(e)}finally{CR.b=0}re('piCred');return CR.r}
const rest=c=>Math.max(0,(Number(c.diffInc)||0)-(Number(c.lnk)||0));
const lnkH=c=>Array.isArray(c.links)&&c.links.length?`<small style="display:block;color:var(--mut)">חובר להוצאות: ${c.links.map(k=>`${sh(k.amt)}${k.inv?' · זיכוי '+esc(k.inv):''}${k.date?' · '+esc(dfmt(k.date)):''}`).join(' | ')}</small>`:'';
function crRow(c,open){const part=(Number(c.lnk)||0)>0&&rest(c)>1;
 return`<div class="card"><b>${esc(c.sup||'ספק')} – צריך חשבונית זיכוי על ${esc(c.pn||'מוצר')}</b>`
  +`<p style="margin:6px 0">קודם ${sh(c.oldEx)}, עכשיו ${sh(c.newEx)}, כמות ${esc(String(c.qty))} ← הפרש ${sh(c.diffEx)} לפני מע"מ, <b>${sh(c.diffInc)}</b> אחרי מע"מ</p>`
  +`<small style="display:block;color:var(--mut)">${[c.inv?'חשבונית '+esc(c.inv):'',c.date?esc(dfmt(c.date)):'',c.byName?'נרשם ע"י '+esc(c.byName):''].filter(Boolean).join(' · ')}</small>`
  +(open&&part?`<span class="tag t1">התקבל חלקית ${sh(c.lnk)} מתוך ${sh(c.diffInc)}</span>`:'')+lnkH(c)
  +(open?`<div class="row" style="margin-top:8px;flex-wrap:wrap">${part&&!mgr()?'<small style="color:var(--mut)">התקבל חלקית – רק המנהל סוגר</small>':`<button class="btn grow" data-a="pcDone" data-id="${esc(c.id)}">התקבל זיכוי</button>`}${part&&mgr()?`<button class="btn g grow" data-a="pcPart" data-id="${esc(c.id)}">סגור (התקבל חלקית)</button>`:''}</div>`
   :`<small style="display:block;color:var(--mut)">${c.pc?`נסגר חלקית: התקבל ${sh(c.got)}, חסר ${sh(c.rest)}`:'התקבל'}${c.cName?' · '+esc(c.cName):''}${c.cAt?' · '+esc(dfmt(new Date(c.cAt).toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'}))):''}${c.note?' · מס׳ '+esc(c.note):''}</small>`)+'</div>'}
V.piCred=()=>{const T='ממתין לזיכויים';if(!canCrd())return{t:T,h:'<div class="empty">אין לך הרשאה לממתין לזיכויים. פנה למנהל.</div>'};
 if(!CR.r){if(!CR.b&&!CR.err)crLoad();return{t:T,h:CR.err?`<div class="card"><p class="note">${esc(CR.err)}</p><button class="btn g w" data-a="pcRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 if(!CR.b&&Date.now()-CR.t>=30e3)setTimeout(()=>crLoad(),0);
 const O=CR.r.open||[],D=CR.r.done||[],tot=O.reduce((a,c)=>a+rest(c),0);
 return{t:T,s:O.length?`${O.length} ממתינים · ${sh(tot)} אחרי מע"מ`:'',h:(CR.err?`<p class="note">${esc(CR.err)}</p>`:'')
  +(O.length?O.map(c=>crRow(c,true)).join(''):'<div class="empty">אין זיכויים ממתינים</div>')
  +(D.length?`<h3 style="margin:14px 0 6px">נסגרו לאחרונה</h3>`+D.map(c=>crRow(c,false)).join(''):'')
  +'<button class="btn g s w" style="margin-top:8px" data-a="pcRe">רענן</button>'}};
ACT.pcRe=()=>{CR.err='';crLoad(true)};
const crFind=id=>((CR.r&&CR.r.open)||[]).find(c=>c.id===id);
ACT.pcDone=el=>{const c=crFind(el.dataset.id);if(!c)return;
 dlg(`<h3>התקבל זיכוי</h3><p class="note">${esc(c.sup||'')} · ${esc(c.pn||'')} · ${sh(c.diffInc)} אחרי מע"מ</p><form data-f="pcDoneF"><input type="hidden" name="id" value="${esc(c.id)}"><label class="f"><span>מספר חשבונית הזיכוי (רשות)</span><input name="note" maxlength="40" autocomplete="off"></label><div class="row"><button class="btn grow">סמן שהתקבל</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
ACT.pcPart=el=>{const c=crFind(el.dataset.id);if(!c||!mgr())return;
 dlg(`<h3>סגירה חלקית</h3><p class="note">${esc(c.sup||'')} · ${esc(c.pn||'')}: התקבל ${sh(c.lnk)} מתוך ${sh(c.diffInc)}. ההפרש (${sh(rest(c))}) לא יחכה יותר לזיכוי.</p><form data-f="pcDoneF"><input type="hidden" name="id" value="${esc(c.id)}"><input type="hidden" name="part" value="1"><label class="f"><span>הערה / מספר חשבונית (רשות)</span><input name="note" maxlength="40" autocomplete="off"></label><div class="row"><button class="btn grow">סגור (התקבל חלקית)</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.pcDoneF=async f=>{const x=fd(f),b=f.querySelector('button');if(!ID_OK(x.id))return;b.disabled=true;
 try{const d={id:x.id,note:String(x.note||'').trim().slice(0,40)};if(x.part)d.part=true;await fnc('piCredClose',d);closeDlg();toast(x.part?'הזיכוי נסגר חלקית':'סומן: התקבל זיכוי ✓');await crLoad(true)}
 catch(e){b.disabled=false;toast(errOf(e))}};

/* ---------- כניסה ---------- */
const crN=()=>{if(!canCrd())return 0;if(!CR.b&&(!CR.r||Date.now()-CR.t>120e3)&&!CR.err)crLoad().then(()=>{try{if(['pi','shelf','ox','wk'].includes(cur().v)&&!document.querySelector('#dlg[open]'))rerender()}catch(e){}});return CR.r&&CR.r.open?CR.r.open.length:0};
const ent=st=>{const a=canSav(),c=canCrd();if(!a&&!c)return'';const n=c?crN():0;
 return`<div class="row" style="gap:8px;flex-wrap:wrap;${st||''}">${a?`<button class="btn g grow" data-a="go" data-v="piSav">השוואת מחירים</button>`:''}${c?`<button class="btn g grow" data-a="go" data-v="piCred">ממתין לזיכויים${n?` <span class="tag t1">${n}</span>`:''}</button>`:''}</div>`};
PI.savEnt=ent;
const wrapV=(k,fn)=>{const o=V[k];if(typeof o==='function')V[k]=function(){const r=o.apply(this,arguments);try{if(r&&typeof r.h==='string'&&!r.h.includes('data-v="piSav"')&&!r.h.includes('data-v="piCred"'))fn(r)}catch(e){}return r}};
wrapV('pi',r=>{r.h=ent('margin-bottom:10px')+r.h});
wrapV('shelf',r=>{if(bzF('shelf'))r.h+=ent('margin-top:8px')});
wrapV('ox',r=>{if(bzF('orders')&&r.h.includes('data-v="oxNew"'))r.h+=ent('margin-top:8px')});
wrapV('wk',r=>{if(isW()&&WS==='home'){const m='<button class="btn g" style="width:100%;margin-top:14px" data-a="updChk">',b=ent('margin-top:8px');r.h=r.h.includes(m)?r.h.replace(m,()=>b+m):r.h+b}});

/* ---------- חיבור חשבונית זיכוי מההוצאות (מנהל) ---------- */
const HK=LK('lp-crlnk'),hdone=()=>{try{const v=JSON.parse(localStorage.getItem(HK));return Array.isArray(v)?v:[]}catch(e){return[]}};
const hmark=id=>{try{const L=hdone().filter(x=>x!==id);L.push(id);localStorage.setItem(HK,JSON.stringify(L.slice(-300)))}catch(e){}};
const isCr=t=>t&&t.t==='exp'&&t.kind==='credit'&&!t.x&&ID_OK(t.id)&&ID_OK(t.sub)&&Math.abs(Number(t.amt)||0)>0.004;
const PEND={};
async function crChk(L){if(!mgr()||!feat())return;
 for(const t of L.filter(isCr)){if(hdone().includes(t.id))continue;
  let r=null;try{r=await crLoad(true)}catch(e){}if(!r)return;hmark(t.id);
  const O=(r.open||[]).filter(c=>c.supId===t.sub&&rest(c)>0);if(!O.length)continue;
  const amt=Math.round(Math.abs(Number(t.amt))*100)/100,one=O.filter(c=>Math.abs(rest(c)-amt)<=1),all=O.reduce((a,c)=>a+rest(c),0);
  const ids=one.length===1?[one[0].id]:O.length>1&&Math.abs(all-amt)<=1?O.map(c=>c.id):null;
  if(ids){try{await link(t,ids,amt);toast('חשבונית הזיכוי חוברה לזיכוי הממתין')}catch(e){toast('חיבור הזיכוי נכשל: '+errOf(e))}continue}
  PEND[t.id]={t,amt,O,pre:one.length?one[0].id:''};choose(t.id,0)}}
PI.crChk=crChk;
async function link(t,ids,amt){const d={ids,txId:t.id,supId:t.sub,amt};if(t.inv)d.inv=String(t.inv).slice(0,30);if(/^\d{4}-\d{2}-\d{2}$/.test(String(t.date||'')))d.date=t.date;
 const r=await fnc('piCredLink',d);crLoad(true);return r}
function choose(id,n){const p=PEND[id];if(!p)return;if(document.querySelector('#dlg[open]')){if(n<20)setTimeout(()=>choose(id,n+1),1500);return}
 let sn='';try{sn=(subById(p.t.sub)||{}).name||''}catch(e){}
 dlg(`<h3>לחבר לזיכויים ממתינים?</h3><p class="note">חשבונית זיכוי ${sh(p.amt)}${sn?' מ'+esc(sn):''}. סמנו את השורות שהיא מכסה (אפשר גם חלקית – השורה תישאר פתוחה עד שיתקבל כל הסכום).</p><form data-f="crLnkF"><input type="hidden" name="tx" value="${esc(id)}">`
  +p.O.map(c=>`<label class="cb"><input type="checkbox" name="c" value="${esc(c.id)}"${c.id===p.pre?' checked':''}> ${esc(c.pn||'מוצר')} · ${sh(rest(c))}${(Number(c.lnk)||0)>0?` (התקבל ${sh(c.lnk)} מתוך ${sh(c.diffInc)})`:''}${c.inv?' · חשבונית '+esc(c.inv):''}</label>`).join('')
  +`<div class="row" style="margin-top:10px"><button class="btn grow">חבר</button><button type="button" class="btn g grow" data-a="closeDlg">לא עכשיו</button></div></form>`)}
FRM.crLnkF=async f=>{const id=f.elements.tx.value,p=PEND[id];if(!p)return closeDlg();const ids=[...f.querySelectorAll('input[name=c]:checked')].map(x=>x.value).filter(ID_OK);if(!ids.length)return toast('סמנו לפחות שורה אחת, או "לא עכשיו"');
 const b=f.querySelector('button');b.disabled=true;
 try{const r=await link(p.t,ids,p.amt);delete PEND[id];closeDlg();toast(r&&r.closed?'חשבונית הזיכוי חוברה לזיכוי הממתין':'נרשם זיכוי חלקי – השורה נשארת פתוחה')}
 catch(e){b.disabled=false;toast('חיבור הזיכוי נכשל: '+errOf(e))}};
/* נקודות השמירה – עטיפה בלבד: אחרי שהשמירה הרגילה הסתיימה בודקים את ההוצאות החדשות (S.tx.slice(n0)) */
const after=(n0)=>{try{const L=S.tx.slice(n0);if(L.some(isCr))setTimeout(()=>crChk(L).catch(()=>{}),300)}catch(e){}};
const hook=(get,set)=>{const o=get();if(typeof o!=='function')return;set(function(){let n0=0;try{n0=S.tx.length}catch(e){}const r=o.apply(this,arguments);
 try{if(r&&typeof r.then==='function')r.then(()=>after(n0),()=>{});else after(n0)}catch(e){}return r})};
hook(()=>FRM.scanok,f=>FRM.scanok=f);
hook(()=>FRM.addsave,f=>FRM.addsave=f);
hook(()=>ACT.qSave,f=>ACT.qSave=f);
hook(()=>ACT.inbOk,f=>ACT.inbOk=f);/* הוצאה של עובד שהמנהל אישר */
if(typeof bqSaveOne==='function')hook(()=>bqSaveOne,f=>{bqSaveOne=f});
})();
