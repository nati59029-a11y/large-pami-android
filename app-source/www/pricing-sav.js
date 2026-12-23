/* חיסכון לפי עובד וממתין לזיכויים (29.11.2026, משימה 2026-11-29_חיסכון-עובדים-וזיכויים). קובץ עצמאי, נטען אחרי pricing.js.
   - "השוואת מחירים" (V.piSav, פירוט לעובד V.piSavE): כמה כל עובד חסך לחנות בירידות מחיר שהוא דאג להן – לפי חודש ו-24 החודשים האחרונים.
     רואים: מנהל, ועובד עם המתג sav ("רואה השוואת מחירים"). עובד שהמתג דלוק אצלו רואה את כל העובדים. השרת (piSavList) אוכף.
   - "ממתין לזיכויים" (V.piCred – רשימת ספקים, V.piCredS – מוצרי הספק, V.piCredSend – עריכה ושליחה): שורות "צריך חשבונית זיכוי" מתמחור החשבוניות, עם "התקבל זיכוי" (piCredClose). רואים: מנהל, ועובד עם המתג crd.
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
 try{CR.r=await fnc('piCredList',{});live(CR.r.open);live(CR.r.done);CR.t=Date.now()}catch(e){CR.err=errOf(e)}finally{CR.b=0}re('piCred');re('piCredS');return CR.r}
/* חשבונית מקושרת: מספר ותאריך עדכניים מההוצאה (מנהל), גם אם תוקנו אחרי הקישור */
const live=L=>{(L||[]).forEach(c=>{const t=c&&c.txi&&txG(c.txi);if(t){if(t.inv)c.inv=String(t.inv).slice(0,30);if(t.date)c.date=t.date}});return L};
const rest=c=>Math.max(0,(Number(c.diffInc)||0)-(Number(c.lnk)||0));
const lnkH=c=>Array.isArray(c.links)&&c.links.length?`<small style="display:block;color:var(--mut)">חובר להוצאות: ${c.links.map(k=>`${sh(k.amt)}${k.inv?' · זיכוי '+esc(k.inv):''}${k.date?' · '+esc(dfmt(k.date)):''}`).join(' | ')}</small>`:'';
/* 22.12.2026 (בקשת בעל העסק): לפי ספקים, סטטוס לכל מוצר (לא נשלח / נשלח לספק / הספק דחה + סיבה / התקבל זיכוי), שרשור תשובות, עריכה לכל מוצר
   ושליחת הרשימה לספק אחרי עריכה. הכול דרך piCredUpd (שרת v:2). האפליקציה לא יודעת אם הודעה נשלחה – "נשלח" מסומן רק אחרי אישור המשתמש. */
const NEWS=()=>!!(CR.r&&CR.r.v>=2),MAN=()=>!!(CR.r&&CR.r.v>=3);/* v 3 – השרת מכיר זיכוי ידני (23.12.2026) */
const RS={ret:'סחורה שהוחזרה',dmg:'סחורה פגומה',miss:'חסר במשלוח',price:'הפרש מחיר',other:'אחר'};
const addB=k=>MAN()?`<button class="btn g w" style="margin-bottom:12px" data-a="pcAdd"${k?` data-k="${esc(k)}"`:''}>+ הוספת זיכוי ידנית</button>`:'';
/* החשבונית המקושרת בהוצאות – רק אצל מנהל (העובד לא מחזיק את ההוצאות) */
const txG=id=>{try{return mgr()&&id?(S.tx||[]).find(t=>t&&t.id===id&&!t.x)||null:null}catch(e){return null}};
const WST={'':['לא נשלח','t1'],sent:['נשלח לספק','t2'],rej:['הספק דחה','t4']},wst=c=>WST[c.wst]?c.wst:'';
const dt=t=>{try{const d=new Date(t);return d.toLocaleDateString('he-IL',{timeZone:'Asia/Jerusalem',day:'numeric',month:'numeric'})+' '+d.toLocaleTimeString('he-IL',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit'})}catch(e){return''}};
const nm=v=>String(v||'').replace(/\s+/g,' ').trim();
const crid=()=>'q'+Date.now().toString(36)+Math.random().toString(36).slice(2,10);
/* קבוצות לפי ספק; שורה בלי מזהה ספק מצטרפת לספק עם אותו שם */
function crG(){const O=(CR.r&&CR.r.open)||[],N=new Map(),G=new Map();O.forEach(c=>{if(c.supId&&nm(c.sup))N.set(nm(c.sup),c.supId)});
 O.forEach(c=>{const k=c.supId||N.get(nm(c.sup))||'n:'+nm(c.sup);if(!G.has(k))G.set(k,{k,id:c.supId||N.get(nm(c.sup))||'',name:nm(c.sup)||'ספק לא ידוע',L:[]});G.get(k).L.push(c)});
 G.forEach(g=>{const D=new Set();g.dup=new Set();g.L.sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(a.inv).localeCompare(String(b.inv))||(a.at||0)-(b.at||0)||String(a.id).localeCompare(String(b.id)));
  g.L.forEach(c=>{if(!c.inv)return;const q=c.man?['m',c.inv,c.pn,c.diffInc].join('|'):[c.inv,c.pid||c.pn,c.oldEx,c.newEx,c.qty].join('|');if(D.has(q))g.dup.add(c.id);else D.add(q)});g.sum=g.L.reduce((a,c)=>a+rest(c),0)});
 return[...G.values()].sort((a,b)=>a.name.localeCompare(b.name,'he'))}
const crGf=k=>crG().find(g=>g.k===k);
const TK={sent:'סומן: נשלח לספק',new:'הוחזר ל"לא נשלח"',rej:'הספק דחה',sup:'הספק ענה',us:'אנחנו',edit:'השורה נערכה',rm:'הוסר'};
const thH=t=>`<div style="padding:7px 10px;margin:5px 0;border-radius:10px;border:1px solid var(--line);${t.k==='us'?'margin-inline-start:18px':t.k==='sup'||t.k==='rej'?'margin-inline-end:18px;border-inline-start:4px solid var(--warn)':''}"><small style="color:var(--mut)"><b>${esc(TK[t.k]||'')}</b> · ${t.k==='us'||t.k==='sup'?'נרשם ע"י ':''}${esc(t.name||'')} · ${esc(dt(t.at))}</small>${t.x?`<div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(t.x)}</div>`:''}</div>`;
function crRow(c,open,dup){const part=(Number(c.lnk)||0)>0&&rest(c)>1,w=wst(c),T=Array.isArray(c.th)?c.th:[],id=esc(c.id),M=T.filter(t=>t.k==='sup'||t.k==='us');
 return`<div class="card" data-cr="${id}"><div class="row" style="justify-content:space-between;align-items:flex-start;gap:8px"><b style="min-width:0;overflow-wrap:anywhere">${open?'':esc(c.sup||'ספק')+' – '}${esc(c.pn||'מוצר')}</b>${open?`<span class="tag ${WST[w][1]}">${WST[w][0]}</span>`:''}</div>`
  +(dup?'<p style="margin:4px 0;color:var(--bad);font-weight:700">אולי כפול: אותו מוצר מאותה חשבונית כבר מופיע ברשימה</p>':'')
  +(c.man?`<p style="margin:6px 0">${esc(RS[c.rs]||RS.other)} · <b>${sh(c.diffInc)}</b> כולל מע"מ</p>`:`<p style="margin:6px 0">קודם ${sh(c.oldEx)}, עכשיו ${sh(c.newEx)}, כמות ${esc(String(c.qty))} ← הפרש ${sh(c.diffEx)} לפני מע"מ, <b>${sh(c.diffInc)}</b> אחרי מע"מ</p>`)
  +`<small style="display:block;color:var(--mut)">${[c.inv?'חשבונית '+esc(c.inv):'',c.date?esc(dfmt(c.date)):'',c.byName?'נרשם ע"י '+esc(c.byName):'',open&&w==='sent'&&c.sAt?'נשלח '+esc(dt(c.sAt)):'',c.or?'נערך':''].filter(Boolean).join(' · ')}</small>`
  +(txG(c.txi)?`<button type="button" class="btn g s" style="margin-top:6px" data-a="tx" data-id="${esc(c.txi)}">פתיחת החשבונית המקושרת</button>`:'')
  +(open&&w==='rej'&&c.why?`<p style="margin:6px 0"><b>סיבת הדחייה:</b> ${esc(c.why)}</p>`:'')
  +(open&&part?`<span class="tag t1">התקבל חלקית ${sh(c.lnk)} מתוך ${sh(c.diffInc)}</span>`:'')+lnkH(c)
  +(open&&M.length?thH(M[M.length-1]):'')
  +(open?(NEWS()?`<div class="chips" role="group" aria-label="סטטוס" style="margin-top:8px">${['','sent','rej'].map(k=>`<button type="button" class="chip${w===k?' on':''}" aria-pressed="${w===k}" data-a="pcSt" data-id="${id}" data-st="${k||'new'}">${WST[k][0]}</button>`).join('')}${part&&!mgr()?'':`<button type="button" class="chip" data-a="pcDone" data-id="${id}">התקבל זיכוי</button>`}</div>
   <div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="btn g s grow" data-a="pcTh" data-id="${id}">תשובות והערות${M.length?' ('+M.length+')':''}</button><button class="btn g s grow" data-a="pcEd" data-id="${id}">עריכה</button>${part&&mgr()?`<button class="btn g s grow" data-a="pcPart" data-id="${id}">סגור (התקבל חלקית)</button>`:''}</div>${part&&!mgr()?'<small style="color:var(--mut)">התקבל חלקית – רק המנהל סוגר</small>':''}`
   :`<div class="row" style="margin-top:8px;flex-wrap:wrap">${part&&!mgr()?'<small style="color:var(--mut)">התקבל חלקית – רק המנהל סוגר</small>':`<button class="btn grow" data-a="pcDone" data-id="${id}">התקבל זיכוי</button>`}${part&&mgr()?`<button class="btn g grow" data-a="pcPart" data-id="${id}">סגור (התקבל חלקית)</button>`:''}</div>`)
   :`<small style="display:block;color:var(--mut)">${c.pc?`נסגר חלקית: התקבל ${sh(c.got)}, חסר ${sh(c.rest)}`:'התקבל זיכוי'}${c.cName?' · '+esc(c.cName):''}${c.cAt?' · '+esc(dfmt(new Date(c.cAt).toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'}))):''}${c.note?' · מס׳ '+esc(c.note):''}</small>${T.length?`<details><summary class="note" style="min-height:40px;display:flex;align-items:center">היסטוריה ותשובות (${T.length})</summary>${T.map(thH).join('')}</details>`:''}`)+'</div>'}
const crWait=T=>{if(!canCrd())return{t:T,h:'<div class="empty">אין לך הרשאה לממתין לזיכויים. פנה למנהל.</div>'};
 if(!CR.r){if(!CR.b&&!CR.err)crLoad();return{t:T,h:CR.err?`<div class="card"><p class="note">${esc(CR.err)}</p><button class="btn g w" data-a="pcRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 return null};
const crOld=()=>{if(!CR.b&&Date.now()-CR.t>=30e3)setTimeout(()=>crLoad(),0)};
const cntH=L=>['','sent','rej'].map(k=>{const n=L.filter(c=>wst(c)===k).length;return n?`<span class="tag ${WST[k][1]}">${WST[k][0]} ${n}</span>`:''}).join('');
V.piCred=()=>{const T='ממתין לזיכויים',x=crWait(T);if(x)return x;crOld();
 const O=CR.r.open||[],D=CR.r.done||[],G=crG(),tot=O.reduce((a,c)=>a+rest(c),0);
 return{t:T,s:O.length?`${O.length} ממתינים · ${sh(tot)} אחרי מע"מ`:'',h:(CR.err?`<p class="note">${esc(CR.err)}</p>`:'')
  +addB()+(G.length?G.map(g=>`<button class="li" data-a="go" data-v="piCredS" data-arg="${esc(g.k)}"><div class="m"><b>${esc(g.name)}</b><small>${g.L.length===1?'מוצר אחד':g.L.length+' מוצרים'}${g.dup.size?` · <span style="color:var(--bad)">${g.dup.size} אולי כפולים</span>`:''}</small><div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px">${cntH(g.L)}</div></div><div class="a">${sh(g.sum)}<small>אחרי מע"מ</small></div></button>`).join(''):'<div class="empty">אין זיכויים ממתינים</div>')
  +(D.length?`<details><summary style="min-height:48px;display:flex;align-items:center;font-weight:700">נסגרו לאחרונה (${D.length})</summary>${D.map(c=>crRow(c,false)).join('')}</details>`:'')
  +'<button class="btn g s w" style="margin-top:8px" data-a="pcRe">רענן</button>'}};
V.piCredS=k=>{const x=crWait('זיכויים מספק');if(x)return x;crOld();const g=crGf(k);
 if(!g)return{t:'זיכויים מספק',h:'<div class="empty">אין זיכויים ממתינים לספק הזה</div>'};
 return{t:g.name,s:`${g.L.length===1?'מוצר אחד':g.L.length+' מוצרים'} · ${sh(g.sum)} אחרי מע"מ`,h:(CR.err?`<p class="note">${esc(CR.err)}</p>`:'')
  +(NEWS()?`<button class="btn w" style="margin-bottom:12px" data-a="pcSend" data-k="${esc(k)}">עריכה ושליחת הרשימה לספק</button>`:'')+(g.id?addB(g.k):'')
  +g.L.map(c=>crRow(c,true,g.dup.has(c.id))).join('')}};
/* שינוי בשרת: השורות שחזרו מחליפות את המקומיות (בלי טעינה מחדש) */
async function crUpd(d){const r=await fnc('piCredUpd',Object.assign({rq:crid()},d)),M=new Map(((r&&r.rows)||[]).map(c=>[c.id,c]));
 if(CR.r){const O=CR.r.open||[],H=new Set(O.map(c=>c.id));CR.r.open=O.map(c=>M.get(c.id)||c).concat([...M.values()].filter(c=>!H.has(c.id))).filter(c=>c.st==='open');live(CR.r.open)}['piCred','piCredS','piCredSend'].forEach(re);return r}
const crFail=(e,b)=>{if(b)b.disabled=false;toast(errOf(e));if(e&&e.reason==='closed'){closeDlg();crLoad(true)}};
ACT.pcSt=async el=>{const c=crFind(el.dataset.id),to=el.dataset.st;if(!c)return;if((wst(c)||'new')===to&&to!=='rej')return;
 if(to==='rej')return dlg(`<h3>הספק דחה</h3><p class="note">${esc(c.pn||'')} · ${sh(c.diffInc)} אחרי מע"מ</p><form data-f="pcRejF"><input type="hidden" name="id" value="${esc(c.id)}"><label class="f"><span>למה הספק דחה? (חובה)</span><textarea name="x" rows="3" maxlength="500" required></textarea></label><div class="row"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`);
 el.disabled=true;try{await crUpd({op:'st',ids:[c.id],to});toast(to==='sent'?'סומן: נשלח לספק':'סומן: לא נשלח')}catch(e){crFail(e,el)}};
FRM.pcRejF=async f=>{const x=fd(f),t=String(x.x||'').trim(),b=f.querySelector('button');if(!t)return toast('כתבו למה הספק דחה');b.disabled=true;
 try{await crUpd({op:'st',ids:[x.id],to:'rej',note:t});closeDlg();toast('סומן: הספק דחה')}catch(e){crFail(e,b)}};
const thDlg=c=>dlg(`<h3>תשובות והערות</h3><p class="note">${esc(c.sup||'')} · ${esc(c.pn||'')}</p><div id="pcThL" style="max-height:42vh;overflow:auto">${(c.th||[]).map(thH).join('')||'<p class="note">עוד לא נרשם כלום.</p>'}</div>
 <form data-f="pcThF"><input type="hidden" name="id" value="${esc(c.id)}"><div class="row" style="gap:18px"><label class="cb"><input type="radio" name="who" value="sup" checked>הספק ענה</label><label class="cb"><input type="radio" name="who" value="us">אנחנו כתבנו</label></div>
 <label class="f"><span>טקסט</span><textarea name="x" rows="3" maxlength="500" required></textarea></label><div class="row"><button class="btn grow">הוספה</button><button type="button" class="btn g grow" data-a="closeDlg">סגירה</button></div></form>`);
const thEnd=()=>{const b=document.getElementById('pcThL');if(b)b.scrollTop=b.scrollHeight};
ACT.pcTh=el=>{const c=crFind(el.dataset.id);if(c){thDlg(c);thEnd()}};
FRM.pcThF=async f=>{const x=fd(f),t=String(x.x||'').trim(),b=f.querySelector('button');if(!t)return toast('כתבו את התשובה');b.disabled=true;
 try{await crUpd({op:'msg',id:x.id,who:x.who==='us'?'us':'sup',txt:t});const c=crFind(x.id);if(c&&document.querySelector('#dlg[open] form[data-f="pcThF"]')){thDlg(c);thEnd()}toast('נרשם')}catch(e){crFail(e,b)}};
ACT.pcEd=el=>{const c=crFind(el.dataset.id);if(!c)return;if(c.man&&MAN())return mnDlg(c);const n=(l,k,v)=>`<label class="f grow"><span>${l}</span><input name="${k}" inputmode="decimal" value="${esc(String(v))}" autocomplete="off" required></label>`;
 dlg(`<h3>עריכת מוצר לזיכוי</h3><form data-f="pcEdF"><input type="hidden" name="id" value="${esc(c.id)}"><label class="f"><span>שם המוצר</span><input name="pn" maxlength="60" value="${esc(c.pn||'')}" autocomplete="off" required></label>
 <div class="row">${n('מחיר קודם לפני מע"מ','oldEx',c.oldEx)}${n('מחיר בחשבונית לפני מע"מ','newEx',c.newEx)}</div><div class="row">${n('כמות','qty',c.qty)}<label class="f grow"><span>מספר חשבונית</span><input name="inv" maxlength="30" value="${esc(c.inv||'')}" autocomplete="off"></label></div>
 <p class="note">משנה רק את בקשת הזיכוי. המלאי והעלות לא משתנים.</p><div class="row"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div>${mgr()?`<button type="button" class="btn g w" style="margin-top:8px;color:var(--bad);border-color:var(--bad)" data-a="pcRm" data-id="${esc(c.id)}">הסרה מהרשימה</button>`:''}</form>`)};
const nu=v=>{const t=String(v==null?'':v).replace(',','.').replace(/[₪\s]/g,'');return t!==''&&isFinite(+t)?+t:NaN};
FRM.pcEdF=async f=>{const x=fd(f),b=f.querySelector('button'),o=nu(x.oldEx),n=nu(x.newEx),q=nu(x.qty);if(!nm(x.pn))return toast('כתבו שם מוצר');if(!(o>=0&&n>=0&&q>0))return toast('מחיר או כמות לא תקינים');if(!(n>o))return toast('המחיר בחשבונית צריך להיות גבוה מהמחיר הקודם');b.disabled=true;
 try{await crUpd({op:'edit',id:x.id,pn:nm(x.pn),oldEx:o,newEx:n,qty:q,inv:nm(x.inv)});closeDlg();sdFix();toast('נשמר')}catch(e){crFail(e,b)}};
ACT.pcRm=el=>{const c=crFind(el.dataset.id);if(!c||!mgr())return;dlg(`<h3>להסיר מהרשימה?</h3><p class="note">${esc(c.pn||'')} · ${sh(c.diffInc)}. לא נחכה יותר לזיכוי הזה.</p><form data-f="pcRmF"><input type="hidden" name="id" value="${esc(c.id)}"><label class="f"><span>סיבה (חובה)</span><input name="x" maxlength="200" value="${(crG().find(g=>g.dup.has(c.id)))?'רשום פעמיים':''}" autocomplete="off" required></label><div class="row"><button class="btn r grow">הסרה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.pcRmF=async f=>{const x=fd(f),b=f.querySelector('button'),t=nm(x.x);if(!t)return toast('כתבו סיבה');b.disabled=true;try{await crUpd({op:'rm',id:x.id,note:t});closeDlg();sdFix();toast('הוסר מהרשימה')}catch(e){crFail(e,b)}};

/* ---------- זיכוי ידני (23.12.2026, בקשת בעל העסק) ----------
   החזרה / פגום / חסר ועוד – בלי תמחור חשבונית. בוחרים ספק בחיפוש, ואפשר לקשר לחשבונית מההוצאות (חיפוש לפי מספר, סכום או תאריך; בחירת חשבונית
   בוחרת גם את הספק). ההוצאה עצמה לא משתנה. עובד לא מחזיק את ההוצאות – הוא מקליד מספר חשבונית. שמירה: piCredUpd op add / edm. */
const MN={};PI.credMan=MN;
const mnSubs=()=>{try{return(isW()?wkSubsAll():usSupSubs()).filter(x=>ID_OK(x.id)).sort((a,b)=>heCmp(a.name,b.name))}catch(e){return[]}};
const mnTx=()=>{try{return mgr()?S.tx.filter(t=>isSupT(t)&&t.kind!=='credit'&&ID_OK(t.id)&&t.sub):[]}catch(e){return[]}};
const mnTxS=t=>{try{return subById(t.sub)||null}catch(e){return null}};
const mnLi=(a,id,b,sm,x)=>`<button type="button" class="li" data-a="${a}" data-id="${esc(id)}"><div class="m"><b>${b}</b>${sm?`<small>${sm}</small>`:''}</div>${x||''}</button>`;
const mnMore=n=>n>0?`<p class="note">ועוד ${n}. הקלידו עוד כדי לצמצם.</p>`:'';
const mnSL=()=>{const q=nm(MN.sq).toLowerCase();if(!q)return'';const L=mnSubs().filter(x=>[x.name].concat(x.al||[]).some(v=>String(v||'').toLowerCase().includes(q)));
 return L.length?L.slice(0,20).map(x=>mnLi('mnS',x.id,esc(x.name),(x.al||[]).length?'גם: '+esc(x.al.join(', ')):'')).join('')+mnMore(L.length-20):'<p class="note">לא נמצא ספק בשם הזה</p>'};
const mnIL=()=>{const q=nm(MN.iq).toLowerCase(),n=q.replace(/[₪,\s]/g,'');if(!q&&!MN.sid)return'';
 const L=mnTx().filter(t=>{const s=mnTxS(t);if(!s||(MN.sid&&s.id!==MN.sid))return false;if(!q)return true;
  return String(t.inv||'').toLowerCase().includes(q)||dfmt(t.date).includes(q)||(/^\d+(\.\d*)?$/.test(n)&&Math.abs(Number(t.amt)||0).toFixed(2).startsWith(n))||(!MN.sid&&String(s.name||'').toLowerCase().includes(q))})
  .sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))),K=q?20:6;
 return(L.length?L.slice(0,K).map(t=>mnLi('mnI',t.id,t.inv?'חשבונית '+esc(t.inv):t.dn?'תעודת משלוח':'בלי מספר',[MN.sid?'':esc((mnTxS(t)||{}).name||''),dfmt(t.date)].filter(Boolean).join(' · '),`<div class="a">${sh(t.amt)}</div>`)).join('')+mnMore(L.length-K):`<p class="note">${q?'לא נמצאה חשבונית כזו':'אין חשבוניות של הספק הזה'}</p>`)
  +(q&&/\d/.test(q)&&!L.some(t=>String(t.inv||'').toLowerCase()===q)?`<button type="button" class="btn g s w" data-a="mnNo">רישום "${esc(nm(MN.iq))}" כמספר חשבונית, בלי קישור</button>`:'')};
const mnSel=(b,sm,a)=>`<div class="row" style="justify-content:space-between;align-items:center;gap:8px;border:1px solid var(--line);border-radius:12px;padding:8px 12px;margin-bottom:12px"><div style="min-width:0;overflow-wrap:anywhere"><b>${b}</b>${sm?`<small style="display:block;color:var(--mut)">${sm}</small>`:''}</div>${a?`<button type="button" class="btn g s" data-a="${a}">שינוי</button>`:''}</div>`;
const mnSr=(l,k,v,ph,box,h)=>`<label class="f" style="margin-bottom:6px"><span>${l}</span><input type="search" data-i="${k}" value="${esc(v||'')}" placeholder="${ph}" maxlength="60" autocomplete="off" enterkeyhint="search"></label><div class="pi-sl" id="${box}" style="max-height:34vh;margin:0 0 12px">${h}</div>`;
const mnPk=()=>(MN.sid?'<b class="note">ספק</b>'+mnSel(esc(MN.sn),'',MN.id?'':'mnSx'):mnSr('ספק','mnSQ',MN.sq,'חיפוש ספק לפי שם','mnSl',mnSL()))
 +(!mgr()?`<label class="f"><span>מספר חשבונית (רשות)</span><input data-i="mnInv" value="${esc(MN.inv)}" maxlength="30" autocomplete="off"></label>`
  :MN.tx||MN.inv?'<b class="note">חשבונית</b>'+mnSel(MN.inv?'חשבונית '+esc(MN.inv):'חשבונית בלי מספר',MN.tx?['מקושרת',MN.date?dfmt(MN.date):'',MN.ta!=null?sh(MN.ta):''].filter(Boolean).join(' · '):'בלי קישור לחשבונית באפליקציה','mnIx')
  :mnSr('חשבונית (רשות)','mnIQ',MN.iq,'חיפוש לפי מספר, סכום או תאריך','mnIl',mnIL()));
const mnDraw=()=>{const b=document.getElementById('mnPk');if(b)b.innerHTML=mnPk()},mnSet=(i,h)=>{const b=document.getElementById(i);if(b)b.innerHTML=h};
function mnDlg(c,g){Object.keys(MN).forEach(k=>delete MN[k]);if(c)live([c]);const t=c&&txG(c.txi);
 Object.assign(MN,{id:c?c.id:'',sid:c?c.supId:g?g.id:'',sn:c?c.sup:g?g.name:'',tx:c&&c.txi||'',inv:c&&c.inv||'',date:c&&c.date||'',ta:t?t.amt:null,sq:'',iq:'',rq:'',pk:''});
 dlg(`<h3>${c?'עריכת זיכוי':'הוספת זיכוי ידנית'}</h3><form data-f="mnF"><div id="mnPk">${mnPk()}</div>
 <label class="f"><span>סיבה</span><select name="rs" required><option value="">בחרו סיבה</option>${Object.keys(RS).map(k=>`<option value="${k}"${c&&c.rs===k?' selected':''}>${RS[k]}</option>`).join('')}</select></label>
 <label class="f"><span>על מה הזיכוי</span><input name="pn" maxlength="60" value="${esc(c?c.pn||'':'')}" placeholder="למשל: 2 קרטונים כוסות" autocomplete="off" required></label>
 <label class="f"><span>סכום הזיכוי כולל מע"מ (₪)</span><input class="amt" name="amt" inputmode="decimal" value="${c?esc(String(c.diffInc)):''}" autocomplete="off" required></label>
 <div class="row"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div>${c&&mgr()?`<button type="button" class="btn g w" style="margin-top:8px;color:var(--bad);border-color:var(--bad)" data-a="pcRm" data-id="${esc(c.id)}">הסרה מהרשימה</button>`:''}</form>`)}
ACT.pcAdd=el=>{if(!canCrd()||!MAN())return;mnDlg(null,el.dataset.k?crGf(el.dataset.k):null)};
/* Enter בשדות החיפוש לא שולח את הטופס */document.addEventListener('keydown',e=>{const t=e.target;if(e.key==='Enter'&&t&&t.dataset&&(t.dataset.i==='mnSQ'||t.dataset.i==='mnIQ')){e.preventDefault();t.blur()}});
INP.mnSQ=el=>{MN.sq=el.value;mnSet('mnSl',mnSL())};INP.mnIQ=el=>{MN.iq=el.value;mnSet('mnIl',mnIL())};INP.mnInv=el=>{const v=nm(el.value);if(v!==MN.inv)Object.assign(MN,{inv:v,tx:'',date:''})};/* עובד ששינה מספר – הקישור הקודם כבר לא נכון */
ACT.mnS=el=>{const s=mnSubs().find(x=>x.id===el.dataset.id);if(!s)return;Object.assign(MN,{sid:s.id,sn:s.name,sq:''});mnDraw()};
ACT.mnSx=()=>{Object.assign(MN,{sid:'',sn:''});if(MN.tx)Object.assign(MN,{tx:'',inv:'',date:'',ta:null});mnDraw()};
ACT.mnI=el=>{const t=mnTx().find(x=>x.id===el.dataset.id),s=t&&mnTxS(t);if(!s)return;if(MN.id&&s.id!==MN.sid)return;Object.assign(MN,{sid:s.id,sn:s.name,tx:t.id,inv:String(t.inv||'').slice(0,30),date:/^\d{4}-\d{2}-\d{2}$/.test(t.date||'')?t.date:'',ta:t.amt,iq:'',sq:''});mnDraw()};
ACT.mnNo=()=>{Object.assign(MN,{tx:'',inv:nm(MN.iq).slice(0,30),date:'',ta:null,iq:''});mnDraw()};
ACT.mnIx=()=>{Object.assign(MN,{tx:'',inv:'',date:'',ta:null,iq:''});mnDraw()};
/* 1,180 = אלף מאה ושמונים; 11,80 = 11.80 */
const mnA=v=>{const t=String(v||'').replace(/[₪\s]/g,'');return nu(/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t)?t.replace(/,/g,''):t)};
FRM.mnF=async f=>{const x=fd(f),b=f.querySelector('button:not([type])'),a=mnA(x.amt);if(!MN.sid)return toast('בחרו ספק מהרשימה');if(!RS[x.rs])return toast('בחרו סיבה');if(!nm(x.pn))return toast('כתבו על מה הזיכוי');if(!(a>0))return toast('סכום לא תקין');if(mgr()&&nm(MN.iq))return toast('בחרו חשבונית מהרשימה, או מחקו את מה שכתבתם בחיפוש');
 const mk=()=>Object.assign({pn:nm(x.pn),rs:x.rs,amt:Math.round(a*100)/100,inv:MN.inv,date:MN.date,txId:MN.tx},MN.id?{op:'edm',id:MN.id}:{op:'add',supId:MN.sid,sup:String(MN.sn||'').slice(0,60)});
 /* אותו תוכן אחרי תקלת רשת – אותו מזהה, כדי שלא יירשם פעמיים. תוכן שונה – קודם בודקים אם הניסיון הקודם בכל זאת נשמר, ואז עורכים אותו */
 let d=mk(),k=JSON.stringify(d);b.disabled=true;
 if(MN.pk&&MN.pk!==k&&!MN.id){const t0=Date.now();await crLoad(true);if(!(CR.t>=t0)){b.disabled=false;return toast('אין תשובה מהשרת. נסו שוב בעוד רגע')}
  const o=crFind('m_'+MN.rq);if(o&&o.supId!==MN.sid){closeDlg();return toast('הזיכוי הקודם כבר נשמר אצל '+(o.sup||'הספק הקודם')+'. בדקו את הרשימה')}if(o){MN.id=o.id;d=mk();k=JSON.stringify(d)}}
 if(MN.pk!==k){MN.pk=k;MN.rq=crid()}
 try{await crUpd(Object.assign({rq:MN.rq},d));closeDlg();sdFix();toast(d.op==='add'?'הזיכוי נוסף לרשימה':'נשמר')}catch(e){crFail(e,b)}};

/* ---------- עריכה ושליחה לספק ---------- */
const SD={k:'',sel:new Set(),txt:'',man:false,ph:''};PI.credSend=SD;
const sdG=()=>crGf(SD.k),sdL=()=>{const g=sdG();return g?g.L.filter(c=>SD.sel.has(c.id)):[]};
function credTx(L){const I=new Map();L.forEach(c=>{const k=c.inv?'חשבונית '+c.inv+(c.date?' מתאריך '+dfmt(c.date):''):c.date?'תאריך '+dfmt(c.date):'בלי מספר חשבונית';if(!I.has(k))I.set(k,[]);I.get(k).push(c)});
 let n=0;const part=L.some(c=>(Number(c.lnk)||0)>0);let biz='';try{biz=bzNm()}catch(e){}
 return'שלום,\nנבקש חשבונית זיכוי'+(L.some(c=>c.man)?'':' על הפרשי מחיר')+':\n'+[...I].map(([h,A])=>'\n'+h+'\n'+A.map(c=>c.man?`${++n}. ${c.pn||''}\n${c.rs==='other'?'':(RS[c.rs]||'')+'. '}סכום ${sh(c.diffInc)} כולל מע"מ${(Number(c.lnk)||0)>0?` (כבר התקבלו ${sh(c.lnk)})`:''}`:`${++n}. ${c.pn||'מוצר'}\nכמות ${c.qty}, מחיר קודם ${sh(c.oldEx)}, חויבנו ${sh(c.newEx)}. הפרש ${sh(c.diffEx)} לפני מע"מ${(Number(c.lnk)||0)>0?` (כבר התקבלו ${sh(c.lnk)} כולל מע"מ)`:''}`).join('\n')).join('\n')
  +'\n\n'+(part?'':`סה"כ לפני מע"מ: ${sh(L.reduce((a,c)=>a+(Number(c.diffEx)||0),0))}\n`)+`${part?'יתרה לזיכוי':'סה"כ'} כולל מע"מ: ${sh(L.reduce((a,c)=>a+rest(c),0))}\n\nתודה,\n${biz}`}
/* אחרי שינוי: הודעה שלא נערכה ביד נבנית מחדש; הודעה שנערכה נשארת, עם כפתור לעדכון */
const sdFix=()=>{if(!SD.k)return;const g=sdG(),A=new Set(g?g.L.map(c=>c.id):[]);[...SD.sel].forEach(i=>{if(!A.has(i))SD.sel.delete(i)});if(!SD.man)SD.txt=credTx(sdL());else SD.old=true;re('piCredSend')};
ACT.pcSend=el=>{const g=crGf(el.dataset.k);if(!g)return;let L=g.L.filter(c=>!g.dup.has(c.id)&&!wst(c));if(!L.length)L=g.L.filter(c=>!g.dup.has(c.id)&&wst(c)==='sent');Object.assign(SD,{k:g.k,sel:new Set(L.map(c=>c.id)),man:false,old:false});SD.txt=credTx(sdL());go('piCredSend',g.k)};
V.piCredSend=k=>{const T='שליחה לספק',x=crWait(T);if(x)return x;const g=crGf(k);if(!g||SD.k!==k)return{t:T,h:'<div class="empty">חזרו לרשימת הספק ולחצו שוב על "עריכה ושליחה"</div>'};const L=sdL();
 return{t:T,s:g.name,h:`<div class="card"><b>מה לשלוח</b><p class="note" style="margin:4px 0">${L.length} מתוך ${g.L.length} מסומנים · ${sh(L.reduce((a,c)=>a+rest(c),0))} אחרי מע"מ</p>
  ${g.L.map(c=>`<div class="row" style="border-top:1px solid var(--line);padding:6px 0;align-items:center;gap:8px"><label class="cb grow" style="min-width:0;font-weight:400"><input type="checkbox" data-c="pcSel" value="${esc(c.id)}"${SD.sel.has(c.id)?' checked':''}><span style="min-width:0;overflow-wrap:anywhere"><b>${esc(c.pn||'מוצר')}</b><small style="display:block;color:var(--mut)">${sh(rest(c))} · ${WST[wst(c)][0]}${c.inv?' · חשבונית '+esc(c.inv):''}${g.dup.has(c.id)?' · <span style="color:var(--bad)">אולי כפול</span>':''}</small></span></label><button class="btn g s" data-a="pcEd" data-id="${esc(c.id)}">עריכה</button></div>`).join('')}</div>
  <div class="card"><label class="f"><span>ההודעה לספק (אפשר לערוך)</span><textarea data-i="pcTxt" rows="14" style="width:100%;box-sizing:border-box">${esc(SD.txt)}</textarea></label>${SD.old?'<p style="color:var(--bad);margin:4px 0">הרשימה השתנתה, וההודעה שערכת לא התעדכנה.</p>':''}${SD.man?'<button class="btn g s w" data-a="pcTxRe">בנה את ההודעה מחדש מהרשימה</button>':''}</div>
  <button class="btn w" data-a="pcWa"${L.length?'':' disabled'}>שליחה בוואטסאפ</button><div class="row" style="margin-top:8px"><button class="btn g grow" data-a="pcShr"${L.length?'':' disabled'}>מייל / שיתוף</button><button class="btn g grow" data-a="pcCp"${L.length?'':' disabled'}>העתקה</button></div>`}};
CHG.pcSel=el=>{if(el.checked)SD.sel.add(el.value);else SD.sel.delete(el.value);sdFix()};
INP.pcTxt=el=>{SD.txt=el.value;if(!SD.man){SD.man=true}};
ACT.pcTxRe=()=>{SD.man=false;SD.old=false;SD.txt=credTx(sdL());rerender()};
const sdOk=()=>{if(!sdL().length)toast('סמנו לפחות מוצר אחד');else if(!SD.txt.trim())toast('ההודעה ריקה');else return true;return false};
/* האפליקציה לא יודעת אם ההודעה נשלחה – שואלים */
const sentAsk=()=>{const L=sdL().map(c=>c.id),k=SD.k;if(!L.length)return;SD.ask={ids:L,k};dlg(`<h3>שלחת את ההודעה לספק?</h3><p class="note">אם כן, ${L.length===1?'המוצר יסומן':L.length+' המוצרים יסומנו'} "נשלח לספק".</p><div class="row"><button class="btn grow" data-a="pcSentOk">כן, נשלח</button><button class="btn g grow" data-a="closeDlg">עוד לא</button></div>`)};
ACT.pcSentOk=async el=>{const a=SD.ask;if(!a)return;el.disabled=true;try{for(let i=0;i<a.ids.length;i+=200)await crUpd({op:'st',ids:a.ids.slice(i,i+200),to:'sent'});SD.ask=null;closeDlg();if(cur().v==='piCredSend')goBack();toast('סומן: נשלח לספק')}catch(e){crFail(e,el)}};
const phN=v=>{const d=String(v||'').replace(/\D/g,'');return /^0\d{8,9}$/.test(d)?'972'+d.slice(1):d},phG=v=>/^972\d{8,9}$/.test(phN(v));
ACT.pcWa=async el=>{const g=sdG();if(!g||!sdOk())return;el.disabled=true;let ph='';try{const s=g.id&&subById(g.id);ph=s&&s.ph||''}catch(e){}
 if(!ph&&ID_OK(g.id))try{const d=await fsx('/hsph/'+g.id);ph=d&&d.fields&&d.fields.ph&&d.fields.ph.stringValue||''}catch(e){}el.disabled=false;SD.ph=ph;
 dlg(`<h3>שליחה בוואטסאפ</h3><form data-f="pcWaF"><label class="f"><span>הטלפון של ${esc(g.name)}</span><input name="ph" type="tel" inputmode="tel" dir="ltr" maxlength="20" value="${esc(ph)}" autocomplete="off" required></label><p class="note">וואטסאפ ייפתח עם ההודעה מוכנה, והשליחה עצמה שם. טלפון חדש נשמר לפעם הבאה.</p><div class="row"><button class="btn grow">פתיחת וואטסאפ</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.pcWaF=f=>{const v=fd(f).ph,g=sdG();if(!phG(v))return toast('מספר טלפון לא תקין');const ph=phN(v),u='https://wa.me/'+ph+'?text='+encodeURIComponent(SD.txt);closeDlg();
 if(u.length>30000)return toast('הרשימה ארוכה מדי לקישור וואטסאפ. השתמשו ב"מייל / שיתוף" או שלחו בחלקים.');
 if(g&&ID_OK(g.id)&&ph!==phN(SD.ph))try{fsx('/hsph/'+g.id,{method:'PATCH',body:JSON.stringify({fields:{ph:{stringValue:ph},n:{stringValue:g.name.slice(0,60)},byN:{stringValue:fbBy().slice(0,100)},t:{integerValue:String(Date.now())}}})}).catch(()=>{})}catch(e){}
 window.open(u,'_system');setTimeout(sentAsk,600)};
ACT.pcShr=async()=>{if(!sdOk())return;const C=window.Capacitor,t='בקשה לחשבונית זיכוי';
 try{if(typeof isNat==='function'&&isNat()&&C.Plugins.Share)await C.Plugins.Share.share({title:t,text:SD.txt,dialogTitle:'שליחה לספק'});else if(navigator.share)await navigator.share({title:t,text:SD.txt});else window.open('mailto:?subject='+encodeURIComponent(t)+'&body='+encodeURIComponent(SD.txt),'_blank')}
 catch(e){if(/cancel|abort/i.test(String(e&&(e.name+' '+e.message))))return;return toast('השיתוף נכשל')}sentAsk()};
ACT.pcCp=async()=>{if(!sdOk())return;try{await navigator.clipboard.writeText(SD.txt);toast('ההודעה הועתקה')}catch(e){const a=document.querySelector('textarea[data-i="pcTxt"]');if(a){a.focus();a.select()}return toast('סמנו והעתיקו ידנית')}sentAsk()};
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
