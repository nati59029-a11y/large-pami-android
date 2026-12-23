/* AR:LEDGER – כרטיס חשבון לקוח, כרטסת, דוח חובות והגדרות תזכורות תשלום (משימה 2026-11-14_הזמנות-לקוח-עסקי-וחשבוניות, שלב 5). קובץ עצמאי, נטען אחרי ar-inv.js.
   בלי "מסמכים פעילים" (arcfg/main.on) – אין שום שינוי במסכים ואין שום שאילתה חדשה.
   - כרטיס הלקוח: כפתור "כרטיס חשבון וכרטסת" ← מסך arLed עם לשוניות: כל החשבוניות, פתוחות, קבלות, כרטסת (103). המסמכים נטענים רק בפתיחת המסך.
     כרטסת (104): תאריך, מסמך, חובה, זכות, יתרה מצטברת (ArCalc.ledger – אותו חישוב כמו cust.ar.bal בשרת), סינון לפי תאריכים וסוג מסמך.
     ייצוא PDF (arStatement בשרת) ו-Excel (ספריית xlsx הקיימת), ושליחה ללקוח במייל / ווטסאפ (105). מנהל: תזכורות ללקוח (כיבוי, ימים לפני) וסיכום חודשי אוטומטי.
   - דוח חובות (107, 109): כל החשבוניות הפתוחות (ardoc open>0), לפי לקוח, עם סינון לפי תאריכים, סוג מסמך ושם לקוח. Excel. מנהל ועובד עם הזמנות (106).
     16.12.2026: למעלה – רק מסמכי האפליקציה (לפי לקוח). למטה, בנפרד – "חובות מכספית (מיובא)" (ob/old): שורה לכל מסמך, עם עריכה למנהל (arImpEdit:
     סכום, תאריך לתשלום, מספר מסמך, הערה, ביטול חוב בודד). סכום לכל חלק ושורת סה"כ. באקסל – גיליון נפרד לכספית.
   - הגדרות (מנהל): "תזכורות תשלום" (arcfg/rem – setRemCfg): הפעלה, שעה, ימים לפני / אחרי, חזרה חודשית, תקרה יומית, נוסח, סיכום יומי, וסיכומי הימים האחרונים.
   כל כתיבה – דרך השרת (functions/ar.js). קריאה – ardoc / cust לפי החוקים הקיימים. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined'||!window.__ox||!window.__arDocs||!window.ArCalc)return;
const AD=window.__arDocs,R=AD.R,AC=window.ArCalc;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const on=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders')&&wp('ord');
const mgr=()=>isA()||!!(SY&&SY.sa);
const live=()=>!!(R.cfg&&R.cfg.on);
const dec=d=>Object.assign({id:idOf(d)},Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,fvj(v)])));
const err=e=>toast(e&&e.message||'הפעולה נכשלה');
const rid=()=>{const a=new Uint8Array(12);crypto.getRandomValues(a);return 'r'+[...a].map(x=>x.toString(36).padStart(2,'0')).join('').slice(0,22)};
const ag=a=>ils((a||0)/100);
const dd=d=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d||''));return m?`${m[3]}/${m[2]}/${m[1].slice(2)}`:''};
const TN={inv:'חשבונית מס',ir:'חשבונית מס קבלה',rc:'קבלה',cr:'זיכוי',ob:'יתרת פתיחה',old:'מסמך מיובא'};
/* שלב 6 (ar-import.js): מסמך מיובא – ob / old, צד לפי k; old מוצג ונסנן לפי הסוג המקורי (ot) */
const XN={inv:'חשבונית (מיובא)',rc:'קבלה (מיובא)',cr:'זיכוי (מיובא)'},isX=x=>x.t==='ob'||x.t==='old',isDr=x=>x.t==='inv'||(isX(x)&&x.k==='dr'),isCrd=x=>['rc','cr'].includes(x.t)||(isX(x)&&x.k==='cr'),tnOf=r=>(r.t==='old'&&XN[r.ot])||TN[r.t]||r.t||'',tOf=r=>r.t==='old'?r.ot:r.t;
const redraw=v=>{const a=document.activeElement;if(cur().v===v&&!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))&&!document.querySelector('#dlg[open]'))rerender()};
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'});
const lateOf=due=>{if(!due)return 0;const a=Date.parse(due+'T00:00:00Z'),b=Date.parse(today()+'T00:00:00Z');return Math.round((b-a)/864e5)};
async function runQ(coll,f,lim){const sq={from:[{collectionId:coll}],limit:lim||500};if(f)sq.where={fieldFilter:{field:{fieldPath:f[0]},op:f[1],value:f[2]}};
 const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:sq})});return(r||[]).filter(x=>x.document).map(x=>dec(x.document))}
const S={c:{},cu:{},tab:{},f:{},debt:undefined,df:{q:'',from:'',to:'',t:'inv'},rem:undefined};
const TABS=[['all','חשבוניות'],['open','פתוחות'],['rc','קבלות'],['led','כרטסת']];

/* ---------- כרטיס הלקוח: כניסה לכרטיס החשבון ---------- */
{const f=V.ocCard;if(f)V.ocCard=id=>{const r=f(id);try{if(!r||!r.h||!on()||!live())return r;
 r.h+=`<button class="btn g w" style="margin-top:8px" data-a="go" data-v="arLed" data-arg="${esc(id)}">כרטיס חשבון וכרטסת</button>`}catch(e){}return r}}

/* ---------- כרטיס חשבון: לשוניות ---------- */
async function loadC(cid){try{const [L,c]=await Promise.all([runQ('ardoc',['cust','EQUAL',{stringValue:cid}],1000),fsx('/cust/'+cid).catch(()=>null)]);S.c[cid]=L;S.cu[cid]=c?dec(c):{}}catch(e){S.c[cid]=[];S.cu[cid]=S.cu[cid]||{}}}
function rowL(x){const sg=isCrd(x)?-1:1;const h=window.__arInv&&window.__arInv.rowH;if(h)return h(x);
 return `<div class="li"><div class="grow"><b>${esc(tnOf(x))}${x.no!==''&&x.no!=null?' #'+esc(x.no):''}</b><br><small class="note">${dd(x.d)}</small></div><b dir="ltr">${ag(sg*x.gross)}</b></div>`}
function ledH(cid,L){const f=S.f[cid]||{},lg=AC.ledger(L,f.from||'',f.to||'');const rows=lg.rows.filter(r=>!f.t||f.t===tOf(r)||(f.t==='inv'&&r.t==='ir'));
 const td='style="padding:6px 4px;white-space:normal"',tn='class="n" style="padding:6px 4px"';
 return `<form class="card" data-f="arLedF"><input type="hidden" name="cid" value="${esc(cid)}"><div class="row" style="gap:6px;align-items:end"><label class="f grow" style="margin:0"><span>מתאריך</span><input type="date" name="from" value="${esc(f.from||'')}"></label><label class="f grow" style="margin:0"><span>עד תאריך</span><input type="date" name="to" value="${esc(f.to||'')}"></label></div>
  <div class="row" style="gap:6px;align-items:end;margin-top:6px"><label class="f grow" style="margin:0"><span>סוג מסמך</span><select name="t"><option value="">הכול</option><option value="inv"${f.t==='inv'?' selected':''}>חשבוניות</option><option value="rc"${f.t==='rc'?' selected':''}>קבלות</option><option value="cr"${f.t==='cr'?' selected':''}>זיכויים</option></select></label><button class="btn g">סינון</button></div></form>
  <div class="tw" id="arled"><table style="font-size:.78rem;table-layout:fixed"><thead><tr><th ${td}>תאריך</th><th ${td}>מסמך</th><th ${tn}>חובה</th><th ${tn}>זכות</th><th ${tn}>יתרה</th></tr></thead><tbody>
  ${f.from?`<tr><td ${td}>${dd(f.from)}</td><td ${td}>יתרת פתיחה</td><td ${tn}></td><td ${tn}></td><td ${tn} dir="ltr">${ag(lg.open)}</td></tr>`:''}
  ${rows.map(r=>`<tr><td ${td}>${dd(r.d)}</td><td ${td}>${esc((tnOf(r)+' '+(r.no||'')).trim())}</td><td ${tn} dir="ltr">${r.dr?ag(r.dr):''}</td><td ${tn} dir="ltr">${r.cr?ag(r.cr):''}</td><td ${tn} dir="ltr">${ag(r.bal)}</td></tr>`).join('')||`<tr><td colspan="5" ${td}>אין תנועות בטווח</td></tr>`}
  </tbody></table></div><p class="note" style="margin:6px 0">סה״כ חובה ${ag(lg.dr)} · סה״כ זכות ${ag(lg.cr)} · יתרה לסוף התקופה <b dir="ltr">${ag(lg.end)}</b></p>
  <div class="row"><button class="btn g grow" data-a="arLedPdf" data-id="${esc(cid)}">${shLb('PDF')}</button>${window.A4P?A4P.pb('arLedPdf',`data-id="${esc(cid)}"`):''}<button class="btn g grow" data-a="arLedXls" data-id="${esc(cid)}">${shLb('אקסל')}</button><button class="btn g grow" data-a="arLedSend" data-id="${esc(cid)}">שליחה ללקוח</button></div>`}
V.arLed=cid=>{const T='כרטיס חשבון';if(!on())return{t:T,h:'<div class="empty">אין לך הרשאה להזמנות</div>'};
 if(R.cfg===undefined){AD.cfgL().then(()=>redraw('arLed'));return{t:T,h:'<div class="empty">טוען…</div>'}}
 if(!live())return{t:T,h:'<div class="empty">מסמכים ללקוח כבויים</div>'};
 if(!cid)return{t:T,h:'<div class="empty">לא נבחר לקוח</div>'};
 if(S.c[cid]===undefined){S.c[cid]=null;loadC(cid).then(()=>redraw('arLed'));return{t:T,h:'<div class="empty">טוען…</div>'}}
 if(S.c[cid]===null)return{t:T,h:'<div class="empty">טוען…</div>'};
 const L=S.c[cid],c=S.cu[cid]||{},a=c.ar||{},tab=S.tab[cid]||'all',nm=c.bn||c.name||'';
 const open=L.filter(x=>isDr(x)&&x.open>0&&!x.void);
 let h=`<div class="card"><b>${esc(nm)}</b><div class="row" style="justify-content:space-between;margin-top:6px"><span>יתרה לתשלום</span><b dir="ltr" id="arbal">${ag(a.bal||0)}</b></div>
  <p class="note" style="margin:4px 0 0">${open.length} חשבוניות פתוחות${a.cr>0?' · יתרת זכות '+ag(a.cr):''}${open.length&&lateOf(open.map(x=>x.dueX||x.due).sort()[0])>0?' · <b style="color:var(--bad)">באיחור</b>':''}</p></div>
  <div class="chips scroll-x nw" role="tablist" style="margin:8px 0">${TABS.map(([k,l])=>`<button class="chip ${tab===k?'on':''}" role="tab" aria-selected="${tab===k}" data-a="arLedT" data-id="${esc(cid)}" data-k="${k}">${l}</button>`).join('')}</div>`;
 if(tab==='led')h+=ledH(cid,L);
 else{const P=tab==='open'?open:tab==='rc'?L.filter(x=>tOf(x)==='rc'):L.filter(x=>['inv','ir','cr'].includes(x.t)||(isX(x)&&tOf(x)!=='rc'));
  h+=P.length?P.slice().sort((x,y)=>(y.at||0)-(x.at||0)).slice(0,200).map(rowL).join(''):'<div class="empty">אין מסמכים</div>'}
 if(mgr()){const rm=c.rem||{};h+=`<div class="sec"><h3>תזכורות וסיכום חודשי ללקוח</h3></div><form class="card" data-f="arCRemF"><input type="hidden" name="cid" value="${esc(cid)}">
  <label class="row" style="gap:8px;align-items:center;min-height:44px"><input type="checkbox" name="on"${rm.on===false?'':' checked'}> תזכורות תשלום ללקוח</label>
  <label class="f"><span>ימים לפני המועד (ריק = לפי הגדרות העסק)</span><input name="b" inputmode="numeric" value="${Number.isInteger(rm.b)?rm.b:''}" dir="ltr"></label>
  <label class="row" style="gap:8px;align-items:center;min-height:44px"><input type="checkbox" name="invM"${c.invM?' checked':''}> סיכום חודשי אוטומטי ללקוח</label>
  <button class="btn w">שמור</button></form>`;try{if(window.__secTh&&window.__secTh.rulesH)h+=window.__secTh.rulesH(cid)}catch(e){}/* כללי "תטפלי בזה" (sec-th.js) – רק כשהשרת תומך */}
 return{t:T,s:nm,h}};
ACT.arLedT=el=>{S.tab[el.dataset.id]=el.dataset.k;rerender()};
FRM.arLedF=f=>{const x=fd(f);if(x.from&&x.to&&x.from>x.to)return toast('טווח תאריכים לא תקין');S.f[x.cid]={from:x.from||'',to:x.to||'',t:x.t||''};rerender()};
ACT.arLedPdf=async el=>{const cid=el.dataset.id,f=S.f[cid]||{};el.disabled=true;try{const r=await fnCall('arStatement',Object.assign({cust:cid},f.from?{from:f.from}:{},f.to?{to:f.to}:{}));await dxShareDU('data:application/pdf;base64,'+r.b64,'כרטסת')}catch(e){err(e)}finally{el.disabled=false}};
ACT.arLedXls=el=>{const cid=el.dataset.id,f=S.f[cid]||{},L=S.c[cid]||[],lg=AC.ledger(L,f.from||'',f.to||''),c=S.cu[cid]||{};
 const rows=[['תאריך','מסמך','מספר','חובה','זכות','יתרה']];if(f.from)rows.push([f.from,'יתרת פתיחה','','','',lg.open/100]);
 lg.rows.filter(r=>!f.t||f.t===tOf(r)||(f.t==='inv'&&r.t==='ir')).forEach(r=>rows.push([r.d,tnOf(r),r.no,r.dr/100,r.cr/100,r.bal/100]));
 xlsOrCsv('כרטסת-'+String(c.bn||c.name||cid).replace(/[\\/:*?"<>|]/g,'').slice(0,40),{'כרטסת':rows},1)};
ACT.arLedSend=el=>{const cid=el.dataset.id;dlg(`<h3>שליחת כרטסת ללקוח</h3><form data-f="arLedSF"><input type="hidden" name="cid" value="${esc(cid)}"><input type="hidden" name="q" value="${rid()}">
  <label class="row" style="gap:8px;align-items:center;min-height:44px"><input type="radio" name="what" value="led" checked> כרטסת (לפי הסינון)</label><label class="row" style="gap:8px;align-items:center;min-height:44px"><input type="radio" name="what" value="open"> פירוט יתרה פתוחה בלבד</label>
  <div class="row"><button class="btn grow" name="ch" value="mail">מייל</button><button class="btn g grow" name="ch" value="wa">ווטסאפ</button></div><button type="button" class="btn g w" style="margin-top:8px" data-a="closeDlg">ביטול</button></form>`)};
FRM.arLedSF=async(f,ev)=>{const x=fd(f),s=ev&&ev.submitter,ch=(s&&s.value)||'mail',fl=S.f[x.cid]||{};const p={cust:x.cid,ch,reqId:x.q};if(x.what==='open')p.open=true;else{if(fl.from)p.from=fl.from;if(fl.to)p.to=fl.to}
 for(const b of f.querySelectorAll('button'))b.disabled=true;try{const r=await fnCall('arStatement',p);closeDlg();const s0=(r.sent||[])[0];toast(s0&&s0.ok?'נשלח':'לא נשלח'+(s0&&s0.why?' ('+s0.why+')':''))}catch(e){for(const b of f.querySelectorAll('button'))b.disabled=false;err(e)}};
FRM.arCRemF=async f=>{const x=fd(f),b=f.querySelector('button');const bv=String(x.b||'').trim();if(bv&&!(/^\d+$/.test(bv)&&+bv<=60))return toast('ימים לפני: 0–60');
 b.disabled=true;try{await fnCall('setRemCfg',{cust:x.cid,rem:bv?{on:!!x.on,b:+bv}:{on:!!x.on},invM:!!x.invM});S.c[x.cid]=undefined;try{R.c[x.cid]=undefined}catch(e){}toast('נשמר');rerender()}catch(e){err(e)}finally{b.disabled=false}};

/* ---------- דוח חובות (107, 109) ---------- */
{const f=V.ox;if(f)V.ox=()=>{const r=f();try{if(!r||!r.h||!on())return r;if(R.cfg===undefined){AD.cfgL().then(()=>redraw('ox'));return r}if(!live())return r;
 const b='<button class="btn g s w" style="margin-top:6px" data-a="go" data-v="arDebt">דוח חובות לקוחות</button>',k='data-v="oxStock">מלאי</button></div>',i=r.h.indexOf(k);
 r.h=i>=0?r.h.slice(0,i+k.length)+b+r.h.slice(i+k.length):r.h+b}catch(e){}return r}}
V.arDebt=()=>{const T='דוח חובות לקוחות';if(!on())return{t:T,h:'<div class="empty">אין לך הרשאה להזמנות</div>'};
 if(R.cfg===undefined){AD.cfgL().then(()=>redraw('arDebt'));return{t:T,h:'<div class="empty">טוען…</div>'}}
 if(!live())return{t:T,h:'<div class="empty">מסמכים ללקוח כבויים</div>'};
 if(S.debt===undefined){S.debt=null;runQ('ardoc',['open','GREATER_THAN',{integerValue:'0'}],3000).then(L=>{S.debt=L.filter(x=>!x.void);redraw('arDebt')},()=>{S.debt=[];redraw('arDebt')});return{t:T,h:'<div class="empty">טוען…</div>'}}
 if(S.debt===null)return{t:T,h:'<div class="empty">טוען…</div>'};
 const G=debtRows(),tot=G.reduce((s,g)=>s+g.open,0),q=S.df,X=xRows(),xt=X.reduce((s,x)=>s+x.open,0),hasX=(S.debt||[]).some(isX),dr=q.t==='inv';
 const h=`<form class="card" data-f="arDebtF"><label class="f"><span>שם לקוח</span><input name="q" value="${esc(q.q)}" placeholder="חיפוש לפי שם"></label>
  <div class="row" style="gap:6px;align-items:end"><label class="f grow" style="margin:0"><span>מתאריך</span><input type="date" name="from" value="${esc(q.from)}"></label><label class="f grow" style="margin:0"><span>עד תאריך</span><input type="date" name="to" value="${esc(q.to)}"></label></div>
  <div class="row" style="gap:6px;align-items:end;margin-top:6px"><label class="f grow" style="margin:0"><span>סוג מסמך</span><select name="t"><option value="inv"${q.t==='inv'?' selected':''}>חשבוניות פתוחות (חוב)</option><option value="cr"${q.t==='cr'?' selected':''}>זכויות פתוחות (קבלות / זיכויים)</option></select></label><button class="btn g">סינון</button></div></form>
  ${hasX?`<div class="sec"><h3>${dr?'חובות מהאפליקציה':'זכויות מהאפליקציה'}</h3></div>`:''}
  <div class="card"><div class="row" style="justify-content:space-between"><span>${G.length} לקוחות</span><b dir="ltr" id="ardebt">${ag(tot)}</b></div></div>
  ${G.map(g=>`<button class="li" data-a="go" data-v="arLed" data-arg="${esc(g.cust)}"><div class="m"><b>${esc(g.name)}</b><small>${g.n} מסמכים${q.t==='inv'?' · הוותיק לתשלום עד '+dd(g.due)+(g.late>0?' · באיחור '+g.late+' ימים':''):''}</small></div><b class="a" dir="ltr">${ag(g.open)}</b></button>`).join('')||`<div class="empty">${dr?'אין חובות פתוחים':'אין זכויות פתוחות'}</div>`}
  ${hasX?`<div class="sec"><h3>${dr?'חובות מכספית (מיובא)':'זכויות מכספית (מיובא)'}</h3></div>
  <div class="card"><div class="row" style="justify-content:space-between"><span>${X.length} מסמכים</span><b dir="ltr" id="ardebtx">${ag(xt)}</b></div></div>
  <div id="arxl">${X.map(xRowH).join('')||`<div class="empty">${dr?'אין חובות מכספית':'אין זכויות מכספית'}</div>`}</div>
  <div class="card" style="border-color:var(--gold)"><div class="row" style="justify-content:space-between"><b>סה״כ (אפליקציה + כספית)</b><b dir="ltr" id="ardebtt">${ag(tot+xt)}</b></div></div>`:''}
  ${G.length||X.length?`<button class="btn g w" style="margin-top:8px" data-a="arDebtXls">${shLb('אקסל')}</button>`:''}<button class="btn g s w" style="margin-top:6px" data-a="arDebtRe">רענן</button>`;
 return{t:T,s:'חשבוניות פתוחות לפי לקוח',h}};
/* מסמך שעובר את הסינון (סוג / תאריכים / שם) */
const debtOk=x=>{const q=S.df,nq=String(q.q||'').trim().toLowerCase();if(q.t==='inv'?!isDr(x):!isCrd(x))return false;if(q.from&&x.d<q.from)return false;if(q.to&&x.d>q.to)return false;
 const nm=String((x.custSnap&&x.custSnap.name)||x.cust||'');return !(nq&&!nm.toLowerCase().includes(nq))};
/* החלק העליון – רק מסמכי האפליקציה (בלי ob/old), לפי לקוח */
function debtRows(){const q=S.df,M=new Map();
 for(const x of S.debt||[]){if(isX(x)||!debtOk(x))continue;const isInv=isDr(x);
  const nm=String((x.custSnap&&x.custSnap.name)||x.cust||'');
  const k=x.cust||'?';const g=M.get(k)||{cust:k,name:nm,open:0,n:0,due:''};g.open+=x.open;g.n++;const du=x.dueX||x.due||'';if(isInv&&du&&(!g.due||du<g.due))g.due=du;M.set(k,g)}
 return [...M.values()].map(g=>Object.assign(g,{late:lateOf(g.due)})).sort((a,b)=>b.open-a.open)}
/* החלק התחתון – מסמכים מיובאים מכספית (ob/old), שורה לכל מסמך: לקוח, מספר, תאריך, סכום פתוח */
function xRows(){return (S.debt||[]).filter(x=>isX(x)&&debtOk(x)).sort((a,b)=>String((a.custSnap&&a.custSnap.name)||a.cust||'').localeCompare(String((b.custSnap&&b.custSnap.name)||b.cust||''),'he')||String(a.d).localeCompare(String(b.d)))}
const xCur=x=>String(x.ext!=null?x.ext:(x.no!=null?x.no:''));/* המספר המוצג – כמו בשרת */
const xNo=x=>x.t==='ob'&&!xCur(x)?'יתרת פתיחה':(x.t==='ob'?'יתרת פתיחה ':'#')+xCur(x);
/* תיקון סבב 2 (החלטה 4): לקוח שמסונכרן מכספית – שינוי סכום / מחיקה מוציאים אותו מהסנכרון הלילי. הבדיקה בשרת (arImpEdit peek) */
const SYNC_W='הלקוח הזה מסונכרן כל לילה מכספית. שינוי הסכום או מחיקת החוב יוציאו אותו מהסנכרון: מעכשיו חובות חדשים שלו בכספית לא ייובאו לאפליקציה לבד. שינוי תאריך, מספר או הערה – לא משפיע על הסנכרון.';
function xRowH(x){const nm=String((x.custSnap&&x.custSnap.name)||x.cust||''),du=isDr(x)?(x.dueX||x.due||''):'',lt=du?lateOf(du):0;
 return `<div class="li" data-xid="${esc(x.id)}"><div class="m"><b>${esc(nm)}</b><small>${esc(xNo(x))} · ${dd(x.d)}${du?' · לתשלום עד '+dd(du)+(lt>0?' · באיחור '+lt+' ימים':''):''}${x.note&&x.note!=='מסמך מיובא'?' · '+esc(x.note):''}</small></div><b class="a" dir="ltr">${ag(x.open)}</b>${mgr()?`<button class="btn g s" style="flex:0 0 auto;margin-inline-start:6px" data-a="arXEd" data-id="${esc(x.id)}" aria-label="עריכה">עריכה</button>`:''}</div>`}
const xDoc=id=>(S.debt||[]).find(x=>x.id===id);
const xGone=x=>{S.debt=undefined;if(x&&x.cust){S.c[x.cust]=undefined;try{if(R.c)R.c[x.cust]=undefined}catch(e){}}};
ACT.arXEd=el=>{if(!mgr())return;const x=xDoc(el.dataset.id);if(!x)return;const used=(x.gross||0)-(x.open||0),dr=isDr(x),nm=String((x.custSnap&&x.custSnap.name)||x.cust||'');
 dlg(`<h3>עריכת ${dr?'חוב':'זכות'} מכספית</h3><p class="note" style="margin-top:0">${esc(nm)} · ${esc(xNo(x))} · ${dd(x.d)}</p>
  <p class="note" style="margin:0 0 6px">סכום המסמך <b dir="ltr">${ag(x.gross)}</b> · ${dr?'שולם / קוזז עד כה':'הוקצה עד כה'} <b dir="ltr">${ag(used)}</b> · ${dr?'נשאר לתשלום':'זכות פתוחה'} <b dir="ltr">${ag(x.open)}</b></p>
  <div id="arXSync"></div>
  <form data-f="arXEdF"><input type="hidden" name="id" value="${esc(x.id)}">
  <label class="f"><span>סכום המסמך (₪)${used>0?' – לפחות '+ag(used)+' ('+(dr?'כבר שולם / קוזז':'כבר הוקצה')+')':''}</span><input name="amt" inputmode="decimal" dir="ltr" value="${((x.gross||0)/100).toFixed(2)}" required></label>
  ${dr?`<label class="f"><span>תאריך לתשלום</span><input type="date" name="due" value="${esc(x.dueX||x.due||'')}"></label>`:''}
  <label class="f"><span>מספר מסמך${x.t==='ob'?' (אפשר ריק)':''}</span><input name="no" maxlength="30" dir="ltr" value="${esc(xCur(x))}"${x.t==='old'?' required':''}></label>
  <label class="f"><span>הערה</span><input name="note" maxlength="200" value="${esc(x.note||'')}"></label>
  <p class="note" style="margin:0 0 8px">כל שינוי נשמר בהיסטוריה של המסמך (מי, מתי, הערך הקודם והחדש). היתרה של הלקוח מתעדכנת לפי ההפרש.</p>
  <div class="row"><button class="btn grow">שמור</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div>
  <button type="button" class="btn r w" style="margin-top:8px" data-a="arXDel" data-id="${esc(x.id)}">מחיקת ה${dr?'חוב':'זכות'} (סימון מבוטל)</button></form>`);
 const syncH=()=>{const e=document.getElementById('arXSync');if(e&&x._sync)e.innerHTML=`<div class="card" style="border-color:var(--gold);margin:0 0 8px"><b>לקוח שמסונכרן מכספית</b><p class="note" style="margin:4px 0 0">${esc(SYNC_W)}</p></div>`};
 if(x._sync===undefined)fnCall('arImpEdit',{id:x.id,peek:true}).then(r=>{x._sync=!!(r&&r.sync);syncH()},()=>{});else syncH()};
FRM.arXEdF=async f=>{const v=fd(f),x=xDoc(v.id);if(!x)return closeDlg();const p={id:x.id};
 const a=String(v.amt||'').replace(/[,\s₪]/g,'');if(!/^\d+(\.\d{1,2})?$/.test(a)||!(+a>0))return toast('סכום לא תקין');const amt=Math.round(+a*100);const used=(x.gross||0)-(x.open||0);
 if(amt<used)return toast('הסכום לא יכול להיות קטן מ-'+ag(used));if(amt!==x.gross)p.amt=amt;
 if(isDr(x)&&v.due!==undefined&&v.due!==(x.dueX||x.due||'')){if(!/^\d{4}-\d{2}-\d{2}$/.test(v.due||''))return toast('תאריך לתשלום לא תקין');p.due=v.due}
 const no=String(v.no||'').trim();if(x.t==='old'&&!no)return toast('חסר מספר מסמך');if(no!==xCur(x))p.no=no;
 const nt=String(v.note||'').trim();if(nt!==String(x.note||''))p.note=nt;
 if(Object.keys(p).length<2){closeDlg();return toast('לא שונה דבר')}
 const save=async()=>{const b=f.querySelectorAll('button');b.forEach(e=>e.disabled=true);try{await fnCall('arImpEdit',p);closeDlg();xGone(x);toast('נשמר');rerender()}catch(e){b.forEach(e=>e.disabled=false);err(e)}};
 if(p.amt&&x._sync)return ask(SYNC_W+' לשמור את הסכום החדש?',save,'כן, לשמור');
 return save()};
ACT.arXDel=el=>{const x=xDoc(el.dataset.id);if(!x||!mgr())return;ask(`למחוק את ה${isDr(x)?'חוב':'זכות'} של ${String((x.custSnap&&x.custSnap.name)||'')} (${ag(x.open)})? המסמך יסומן כמבוטל ולא יימחק, ויוסר מהיתרה של הלקוח.${x._sync?' '+SYNC_W:''}`,async()=>{
 try{await fnCall('arImpEdit',{id:x.id,del:true,reason:'מחיקה מדוח החובות'});closeDlg();xGone(x);toast('בוטל');rerender()}catch(e){err(e)}},'כן, למחוק')};
FRM.arDebtF=f=>{const x=fd(f);if(x.from&&x.to&&x.from>x.to)return toast('טווח תאריכים לא תקין');S.df={q:String(x.q||''),from:x.from||'',to:x.to||'',t:x.t==='cr'?'cr':'inv'};rerender()};
ACT.arDebtRe=()=>{S.debt=undefined;rerender()};
ACT.arDebtXls=()=>{const G=debtRows(),rows=[['לקוח','מסמכים פתוחים','סכום פתוח','הוותיק לתשלום עד','ימי איחור']];G.forEach(g=>rows.push([g.name,g.n,g.open/100,g.due,g.late>0?g.late:0]));
 const X=xRows(),sh={'חובות':rows};if(X.length||(S.debt||[]).some(isX)){const tg=G.reduce((s,g)=>s+g.open,0),tx=X.reduce((s,x)=>s+x.open,0);rows.push(['סה״כ אפליקציה','',tg/100,'','']);
  const xr=[['לקוח','מספר מסמך','תאריך','לתשלום עד','סכום פתוח','הערה']];X.forEach(x=>xr.push([String((x.custSnap&&x.custSnap.name)||x.cust||''),xNo(x),x.d||'',isDr(x)?(x.dueX||x.due||''):'',x.open/100,x.note&&x.note!=='מסמך מיובא'?x.note:'']));
  xr.push(['סה״כ כספית','','','',tx/100,''],['סה״כ (אפליקציה + כספית)','','','',(tg+tx)/100,'']);sh['חובות מכספית']=xr}
 xlsOrCsv('דוח-חובות-'+today(),sh,1)};

/* ---------- הגדרות: תזכורות תשלום (מנהל) ---------- */
const TXT0='שלום {שם},\nתזכורת ידידותית: לפי הרישומים שלנו יתרה פתוחה לתשלום בסך {סכום}.\n{פירוט}\nאם התשלום כבר בוצע – תודה, ואפשר להתעלם מההודעה.\n{קישור}\n{עסק}';
{const f=V.arCfg;if(f)V.arCfg=()=>{const r=f();try{if(r&&r.h&&on()&&mgr())r.h+=live()?`<div class="row" style="margin-top:8px"><button class="btn g grow" data-a="go" data-v="arRemCfg">תזכורות תשלום</button><button class="btn g grow" data-a="go" data-v="arDebt">דוח חובות</button></div>`:`<button class="btn g w" style="margin-top:8px" data-a="go" data-v="arRemCfg">תזכורות תשלום – נוסח והגדרות</button>`}catch(e){}return r}}
const WHY={'no-to':'אין מייל','no-secrets':'מייל לא מוגדר בשרת','no-smtp':'מייל לא מוגדר בשרת','rate':'מכסת מייל','send':'שליחה נכשלה','bad-to':'מייל לא תקין'};
V.arRemCfg=()=>{const T='תזכורות תשלום';if(!on()||!mgr())return{t:T,h:'<div class="empty">למנהל בלבד</div>'};
 if(R.cfg===undefined){AD.cfgL().then(()=>redraw('arRemCfg'));return{t:T,h:'<div class="empty">טוען…</div>'}}
 if(S.rem===undefined){S.rem=null;fnCall('setRemCfg',{get:true}).then(r=>{S.rem=r||{cfg:{},sums:[]};redraw('arRemCfg')},e=>{S.rem={cfg:{},sums:[],err:1};redraw('arRemCfg')});return{t:T,h:'<div class="empty">טוען…</div>'}}
 if(S.rem===null)return{t:T,h:'<div class="empty">טוען…</div>'};
 const c=S.rem.cfg||{},st=Array.isArray(c.steps)?c.steps:[0,3,7,30];
 let h=(live()?'':'<div class="card" style="border-color:var(--gold)"><b>התזכורות עדיין לא נשלחות</b><p class="note" style="margin:4px 0 0">אפשר כבר עכשיו לקבוע את הנוסח וההגדרות. התזכורות יתחילו לצאת רק אחרי שמפעילים "מסמכים פעילים" בהגדרות אישור הזמנה.</p></div>')+`<form class="card" data-f="arRemF"><p class="note" style="margin-top:0">תזכורת נשלחת במייל ללקוח עם חשבונית פתוחה, רק ביום עסקים (לא בשישי, בשבת ובחג – עוברת ליום העסקים הבא). הודעה אחת ללקוח ביום, עם כל החשבוניות הפתוחות שלו. ווטסאפ – אחרי שתאושר תבנית ב-Meta.</p>
  <label class="row" style="gap:8px;align-items:center;min-height:44px"><input type="checkbox" name="on"${c.on?' checked':''}> <b>לשלוח תזכורות תשלום</b></label>
  <div class="row" style="gap:6px"><label class="f grow"><span>שעת שליחה (6–19)</span><input name="hour" inputmode="numeric" value="${Number.isInteger(c.hour)?c.hour:9}" dir="ltr"></label><label class="f grow"><span>ימים לפני המועד</span><input name="b" inputmode="numeric" value="${Number.isInteger(c.b)?c.b:3}" dir="ltr"></label></div>
  <label class="f"><span>ימים אחרי המועד (0 = ביום המועד), מופרדים בפסיק</span><input name="steps" value="${esc(st.join(', '))}" dir="ltr"></label>
  <div class="row" style="gap:6px"><label class="f grow"><span>חזרה כל X ימים (0 = בלי)</span><input name="mon" inputmode="numeric" value="${Number.isInteger(c.mon)?c.mon:30}" dir="ltr"></label><label class="f grow"><span>תקרה יומית</span><input name="cap" inputmode="numeric" value="${Number.isInteger(c.cap)?c.cap:200}" dir="ltr"></label></div>
  <label class="f"><span>נוסח ההודעה. אפשר לשנות כל מילה. המילים בסוגריים מתחלפות לבד: {שם} שם הלקוח · {סכום} היתרה לתשלום · {פירוט} רשימת החשבוניות · {קישור} קישור לתשלום · {עסק} שם העסק · {בנק} פרטי חשבון הבנק להעברה (מההגדרות; ריק אם לא מולאו)</span><textarea name="txt" id="arRemTxt" rows="9" maxlength="1500">${esc(c.txt||TXT0)}</textarea></label>
  <div class="row" style="gap:6px;margin-bottom:8px"><button type="button" class="btn g grow" data-a="arRemPv">תצוגה מקדימה</button><button type="button" class="btn g grow" data-a="arRemTx0">חזרה לנוסח המקורי</button></div>
  <label class="row" style="gap:8px;align-items:center;min-height:44px"><input type="checkbox" name="sum"${c.sum===false?'':' checked'}> סיכום יומי למנהל במייל</label><p class="note" style="margin:0 0 8px">למי נשלח ומי עדיין חייב – למייל העסק שבהגדרות אישור הזמנה.</p>
  <button class="btn w">שמור</button></form>`;
 const sums=(S.rem.sums||[]).slice().sort((a,b)=>String(b.d).localeCompare(String(a.d)));
 h+=`<div class="sec"><h3>סיכומים אחרונים</h3></div>`+(sums.length?sums.map(s=>`<div class="card"><b>${dd(s.d)}</b> <small class="note">נשלחו ${(s.sent||[]).filter(x=>x.ok).length} · לקוחות עם יתרה ${s.nOwe||(s.owe||[]).length} · ${ag(s.tot||0)}</small>
  ${(s.sent||[]).slice(0,50).map(x=>`<div class="row" style="justify-content:space-between"><span>${esc(x.name||x.cust)}</span><small class="note">${x.ok?'נשלח':'לא נשלח – '+esc(WHY[x.why]||x.why||'')}</small></div>`).join('')}</div>`).join(''):'<div class="empty">עוד לא נשלחו תזכורות</div>');
 return{t:T,h}};
FRM.arRemF=async f=>{const x=fd(f),b=f.querySelector('button');const n=(v,d)=>{const s=String(v==null?'':v).trim();return s===''?d:+s};
 const steps=String(x.steps||'').split(/[,\s]+/).filter(Boolean).map(Number);if(steps.some(v=>!Number.isInteger(v)))return toast('ימים אחרי המועד: מספרים שלמים');
 const t0=String(x.txt||'').replace(/\r\n?/g,'\n').trim();
 const p={on:!!x.on,sum:!!x.sum,hour:n(x.hour,9),b:n(x.b,3),steps,mon:n(x.mon,30),cap:n(x.cap,200),txt:t0===TXT0?'':t0}; // הנוסח המקורי נשמר ריק – כך עדכון עתידי של ברירת המחדל יגיע גם אליו
 const save=async()=>{b.disabled=true;try{await fnCall('setRemCfg',p);S.rem=undefined;toast('נשמר');rerender()}catch(e){err(e)}finally{b.disabled=false}};
 if(t0&&!/\{סכום\}/.test(t0))return ask('בנוסח אין {סכום} – הלקוח לא יראה בהודעה כמה הוא חייב. לשמור בכל זאת?',save,'כן, לשמור');
 return save()};
// תצוגה מקדימה של הנוסח – עם ערכי דוגמה בסוגריים מרובעים (לא נתוני העסק), כמו msgOf בשרת (ar-remind.js)
const remPv=t=>{const v={'שם':'[שם הלקוח]','סכום':'[₪1,170.00]','פירוט':'• חשבונית [1001] מיום [01/11/2026]: [₪1,170.00], לתשלום עד [30/11/2026]','קישור':'[לתשלום: קישור]','עסק':'[שם העסק]','בנק':'[להעברה בנקאית: פרטי החשבון]'};
 return (String(t||'').trim()||TXT0).replace(/\{(שם|סכום|פירוט|עסק|קישור|בנק)\}/g,(_,k)=>v[k]).replace(/\n{3,}/g,'\n\n').trim()};
ACT.arRemPv=()=>{const ta=document.getElementById('arRemTxt');dlg(`<h3>כך תיראה ההודעה</h3><p class="note" style="margin-top:0">בסוגריים מרובעים – דוגמה בלבד. בהודעה האמיתית יופיעו הפרטים של הלקוח.</p><div class="card" style="white-space:pre-wrap">${esc(remPv(ta?ta.value:''))}</div><button class="btn w" data-a="closeDlg">סגור</button>`)};
ACT.arRemTx0=()=>{const ta=document.getElementById('arRemTxt');if(ta){ta.value=TXT0;toast('הנוסח המקורי הוחזר – לא לשכוח לשמור')}};
window.__arLed={S,debtRows,xRows,remPv};
})();
