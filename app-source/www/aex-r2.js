/* 21.12.2026 – אליאקספרס, סבב 2 שלב 6: מסכים לשאלה ותשובה, ביטול אוטומטי ו"מאושר מראש". קובץ עצמאי, נטען אחרי aex-req-ui.js ו-aex-set.js ועוטף את המסכים שלהם.
   פועל רק מול שרת של סבב 2 (aexMe().v >= 2). בשרת ישן שום דבר לא משתנה.
   שרת: aexAct (ask / ans), aexGet / aexList (q, qo, qn, cx.auto, pre), aexCfgGet / aexCfgSet (pre), aexMe (pre של העובד). סכומים בשרת באגורות; כאן – שקלים. */
(function(){
'use strict';
if(!window.AexReq||typeof ACT==='undefined'||typeof V==='undefined'||typeof FRM==='undefined')return;
const R=window.AexReq,X=R.state,money=R.money,toAg=R.toAg;
const GEN='הפעולה נכשלה, נסה שוב';
const READY=['המחיר עודכן','אפשר להחליף לדגם אחר','דחוף'];
const on=()=>{try{return!!(SY&&SY.biz&&SY.biz.features&&SY.biz.features.aex===true)}catch(e){return false}};
const v2=()=>on()&&!!X.me&&X.me.v>=2;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const msg=e=>e&&e.message||GEN;
const when=t=>{try{return t?new Date(t).toLocaleString('he-IL',{dateStyle:'short',timeStyle:'short'}):''}catch(e){return''}};
const tag=(t,c)=>`<span class="tag ${c}">${t}</span>`;
const preTag=()=>tag('מאושר מראש','t3');
/* ממתינים לתשובה שלי: מנהל – העובד ענה / כתב; עובד – המנהל שאל על בקשה שלו */
const myTurn=(r,mgr)=>mgr?r.qo==='mgr':r.qo==='emp'&&r.by===SY.uid;
let busy=0;
async function guard(el,fn){if(busy)return;busy=1;if(el)el.disabled=true;try{await fn()}finally{busy=0;if(el)el.disabled=false}}
const itemKey=u=>{try{const x=new URL(String(u||'').trim()),h=x.hostname.toLowerCase();if(x.protocol!=='https:'||!['aliexpress.com','aliexpress.us','aliexpress.ru'].some(a=>h===a||h.endsWith('.'+a)))return null;const m=/^\/(?:item|i)\/(\d{6,20})\.html$/i.exec(x.pathname);return m?m[1]:null}catch(e){return null}};

/* ---------- רשימת הבקשות ומרכז האישורים ---------- */
{const f=V.aex;V.aex=function(){const r=f.apply(this,arguments);try{if(v2()&&X.L&&r&&typeof r.h==='string'){const M=!!X.me.mgr;
  for(const q of X.L){const t=(myTurn(q,M)?tag('ממתין לתשובתך','t1'):'')+(q.pre===true?preTag():'');if(!t)continue;
   const k=`data-arg="${esc(q.id)}"><div class="m"><b>`,a=r.h.indexOf(k);if(a<0)continue;const b=r.h.indexOf('</b>',a+k.length);if(b<0)continue;r.h=r.h.slice(0,b+4)+`<div>${t}</div>`+r.h.slice(b+4)}}}catch(e){}return r}}
{const f=window.__secAexH;window.__secAexH=function(){let h=f.apply(this,arguments);try{if(h&&v2())for(const q of X.w||[]){if(q.qo!=='mgr')continue;
  const k=`data-a="aexOpen" data-id="${esc(q.id)}">`,a=h.indexOf(k);if(a<0)continue;h=h.slice(0,a+k.length)+tag('ענה על השאלה','t1')+h.slice(a+k.length)}}catch(e){}return h}}

/* ---------- כרטיס בקשה: תגים, ביטול אוטומטי, שרשור הודעות ---------- */
function cardTop(d){const q=d.req,mgr=!!d.mgr,own=q.by===SY.uid,L=Array.isArray(q.q)?q.q:[];
 let h='';const tags=(myTurn(q,mgr)?tag('ממתין לתשובתך','t1'):q.qo==='emp'&&mgr?tag('ממתין לתשובת העובד','t1'):q.qo==='mgr'&&own?tag('ממתין לתשובת המנהל','t1'):'')+(Array.isArray(q.pre)?preTag():'');
 if(tags)h+=`<p style="margin:6px 0">${tags}</p>`;
 if(q.st==='cx'&&q.cx&&q.cx.auto===true)h+=`<div class="card"><b>בוטלה אוטומטית</b><p class="note" style="margin:4px 0 0">הבקשה לא טופלה שבוע, ולכן המערכת ביטלה אותה${q.cx.at?' ('+esc(when(q.cx.at))+')':''}. אם עדיין צריך את המוצר – לחצו "הזמן שוב".</p></div>`;
 const act=mgr?(['wait','ok'].includes(q.st)?'ask':q.st==='open'&&L.length?'ans':''):own&&['wait','ok','open'].includes(q.st)?'ans':'';
 const lbl=act==='ask'?'שאל':L.length?'ענה':'הודעה למנהל';
 if(L.length||act)h+=`<div class="sec"><h3>הודעות</h3></div>${L.length?`<div class="card">${L.map(m=>`<div style="margin:0 0 8px"><small class="note">${esc(m.name||'')}${m.mgr?' (מנהל)':''} · ${esc(when(m.t))}</small><div style="overflow-wrap:anywhere">${esc(m.msg||'')}</div></div>`).join('')}</div>`:''}${act?`<button class="btn g w" style="min-height:44px;margin-bottom:8px" data-a="aexR2Ask" data-id="${esc(q.id)}" data-act="${act}">${lbl}</button>`:''}`;
 return h}
/* קנייה שבוצעה (מנהל): "סמן כמאושר מראש" לכל מוצר שיש לו קישור ישיר */
const markH=d=>{if(!d.mgr||d.req.st!=='done')return'';return(d.req.lines||[]).map((l,i)=>itemKey(l.url)?`<button class="btn g w" style="min-height:44px;margin-top:8px" data-a="aexR2Mark" data-id="${esc(d.req.id)}" data-i="${i}">סמן כמאושר מראש${d.req.lines.length>1?' · '+esc(l.n||'מוצר'):''}</button>`:'').join('')};
{const f=V.aexC;V.aexC=function(id){const r=f.apply(this,arguments);try{const d=X.cards[id]&&X.cards[id].d;if(v2()&&d&&r&&typeof r.h==='string'){
  const a=r.h.indexOf('<div class="sec"><h3>מוצרים</h3></div>');if(a>=0)r.h=r.h.slice(0,a)+cardTop(d)+r.h.slice(a);
  const b=r.h.indexOf('<button class="btn g w" style="margin-top:8px" data-a="aexAgain"');if(b>=0)r.h=r.h.slice(0,b)+markH(d)+r.h.slice(b)}}catch(e){}return r}}
ACT.aexR2Ask=el=>{const id=el.dataset.id,act=el.dataset.act==='ask'?'ask':'ans',d=X.cards[id]&&X.cards[id].d;if(!d)return;
 dlg(`<h3>${act==='ask'?'שאלה לעובד':d.mgr?'תשובה לעובד':'תשובה למנהל'}</h3><form data-f="aexR2Msg"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="act" value="${act}">
 ${d.mgr?'':`<div class="chips">${READY.map(t=>`<button type="button" class="chip" style="min-height:44px" data-a="aexR2Rdy" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>`}
 <label class="f"><span>הודעה (עד 300 תווים)</span><textarea name="msg" maxlength="300" rows="3"></textarea></label>
 <div class="row"><button class="btn grow">שליחה</button><button type="button" class="btn g grow" data-a="closeDlg">חזרה</button></div></form>`)};
ACT.aexR2Rdy=el=>{const t=el.closest('form').querySelector('textarea');t.value=el.dataset.t};
FRM.aexR2Msg=f=>{const x=fd(f),m=String(x.msg||'').trim();if(!m)return toast('כתבו הודעה');
 guard(f.querySelector('.row .btn'),async()=>{try{await fnCall('aexAct',{id:x.id,act:x.act,msg:m})}catch(e){return toast(msg(e))}
  closeDlg();toast('ההודעה נשלחה');X.L=null;X.w=null;
  try{const d=await fnCall('aexGet',{id:x.id});X.cards[x.id]={d}}catch(e){delete X.cards[x.id]}rerender()})};

/* ---------- בקשה חדשה: המוצרים המאושרים מראש של העובד ---------- */
const mine=()=>v2()&&!X.me.mgr&&Array.isArray(X.me.pre)?X.me.pre:[];
/* תצוגה בלבד – השרת מחליט (גם סניף / מוצר קטלוג / "לא בוצעה") */
function match(d){const M=new Map(mine().map(p=>[itemKey(p.url),p]).filter(x=>x[0])),q=new Map();
 const ks=d.lines.map(l=>itemKey(l.url));d.lines.forEach((l,i)=>{if(ks[i])q.set(ks[i],(q.get(ks[i])||0)+(parseInt(l.qty,10)||0))});
 return d.lines.map((l,i)=>{const p=ks[i]&&M.get(ks[i]),u=toAg(l.unit),n=parseInt(l.qty,10);return!!(p&&u>0&&u<=p.unit&&n>0&&q.get(ks[i])<=p.max)})}
function verdict(d){const m=X.me;if(!mine().length||!['req','buy'].includes(m.lv)||!match(d).every(Boolean))return'';const est=R.estOf(d);
 return`סה"כ מוצהר: ${money(est)} · ${(m.used||0)+est>m.mon?'יעבור לאישור מנהל – מעל התקרה החודשית':'מאושר מראש – אפשר לשלם מיד'} (התצוגה להערכה בלבד, השרת מחליט)`}
const hint=ok=>ok?tag('✓ מאושר מראש – אפשר לקנות בלי אישור','t3'):'';
{const f=V.aexNew;V.aexNew=function(){const r=f.apply(this,arguments);try{const d=X.draft,L=mine();if(L.length&&d&&r&&typeof r.h==='string'&&r.h.includes('id="aexF"')){
  const ok=match(d);let i=0;r.h=r.h.replace(/<label class="f"><span>וריאציה/g,m=>`<div data-aexr2="${i}" style="margin-bottom:6px">${hint(ok[i++])}</div>`+m);
  const v=verdict(d);if(v)r.h=r.h.replace(/(<b id="aexEst">)[^<]*/,(_,a)=>a+esc(v));
  const list=`<div class="sec"><h3>מוצרים מאושרים מראש</h3></div>${L.map((p,j)=>`<button type="button" class="li" data-a="aexR2Use" data-i="${j}"><div class="m"><b>${esc(p.n||'מוצר '+(itemKey(p.url)||''))}</b><small>עד ${esc(String(p.max))} יח' בקנייה · עד ${esc(money(p.unit))} ליחידה</small></div><span class="tag t2">הוספה</span></button>`).join('')}`;
  const a=r.h.indexOf('<form data-f="aexReqF"');r.h=r.h.slice(0,a)+list+r.h.slice(a)}}catch(e){}return r}}
/* נרשם אחרי המאזין של aex-req-ui.js (שכבר עדכן את הטיוטה) */
document.addEventListener('input',e=>{const f=e.target&&e.target.closest&&e.target.closest('#aexF');if(!f||!X.draft||!mine().length)return;
 try{match(X.draft).forEach((ok,i)=>{const el=f.querySelector(`[data-aexr2="${i}"]`);if(el)el.innerHTML=hint(ok)});const v=verdict(X.draft),b=document.getElementById('aexEst');if(v&&b)b.textContent=v}catch(x){}});
ACT.aexR2Use=el=>{const p=mine()[+el.dataset.i],d=X.draft;if(!p||!d)return;
 const cat=tyNames().includes(p.cat)?p.cat:'';/* סוג המוצר מהרשימה; cb='pre' – ההצעה האוטומטית (לפי אותו קישור) מחזירה את אותו סוג */
 const line={n:p.n||'',url:p.url,var:'',qty:'1',unit:String(p.unit/100),stock:false,pn:'',pid:'',cat,cb:cat?'pre':'',cn:cat?p.url+'|'+(p.n||''):'',...(cat?{}:{fc:1})/* בלי סוג תקף – ההצעה הרגילה */};
 const i=d.lines.findIndex(l=>!String(l.n).trim()&&!l.url&&!l.unit);
 if(i>=0)d.lines[i]=line;else{if(d.lines.length>=30)return toast('עד 30 מוצרים בבקשה');d.lines.push(line)}
 R.saveDraft();rerender();toast('המוצר נוסף – עדכנו כמות ואת המחיר שרואים באליאקספרס')};

/* ---------- ניהול "מאושר מראש" (מנהל) ---------- */
const P={key:'',L:null,ty:null,can:false,err:'',ld:0};
/* שמות סוגי המוצרים: מהגדרות העסק (מנהל, אם נטענו) ואחרת מ-aexMe */
const tyNames=()=>((P.key===key()&&P.ty)||(X.me&&Array.isArray(X.me.ty)?X.me.ty:[])).map(t=>t.n);
const key=()=>((SY&&SY.bizId)||'')+':'+((SY&&SY.uid)||'');
async function loadP(force){if(P.key!==key())Object.assign(P,{key:key(),L:null,ty:null,err:'',ld:0});if(P.ld||(!force&&(P.L||P.err)))return;P.ld=1;P.err='';
 try{const r=await fnCall('aexCfgGet',{});P.L=r.pre||[];P.ty=Array.isArray(r.ty)?r.ty:null;P.can=r.canSet!==false}catch(e){P.L=null;P.err=msg(e)}P.ld=0;if(cur().v==='aexPre')rerender()}
const brs=()=>{try{return brAll().filter(b=>b.on)}catch(e){return[]}};
const brName=id=>{const b=brs().find(x=>x.id===id);return b?b.name:''};
/* e – שורה קיימת (עריכה, יש k) או ערכים ממולאים להוספה */
function preDlg(e){const set=!!e.k,B=brs(),TY=tyNames();
 /* סוג שהוסר מהרשימה נשאר כאפשרות – כדי ששמירה לא תמחק אותו בשקט */
 if(TY.length&&e.cat&&!TY.includes(e.cat))TY.push(e.cat);
 dlg(`<h3>${set?'עריכת מוצר מאושר מראש':'מוצר מאושר מראש'}</h3><form data-f="aexR2Pre"><input type="hidden" name="k" value="${esc(e.k||'')}">
 ${set?`<p class="note" dir="ltr" style="overflow-wrap:anywhere">${esc(e.url||'')}</p>`:`<label class="f"><span>קישור למוצר באליאקספרס</span><input name="url" dir="ltr" inputmode="url" autocomplete="off" placeholder="https://www.aliexpress.com/item/..." value="${esc(e.url||'')}"></label>`}
 <label class="f"><span>שם המוצר</span><input name="n" maxlength="120" autocomplete="off" value="${esc(e.n||'')}"></label>
 <label class="f"><span>כמות מרבית בקנייה אחת</span><input name="max" inputmode="numeric" dir="ltr" autocomplete="off" value="${esc(String(e.max||''))}"></label>
 <label class="f"><span>מחיר מרבי ליחידה (₪)</span><input name="unit" inputmode="decimal" dir="ltr" autocomplete="off" value="${e.unit?esc(String(e.unit/100)):''}"></label>
 ${TY.length?`<label class="f"><span>סוג מוצר (לרישום בהוצאות)</span><select name="cat"><option value="">ללא סוג</option>${TY.map(n=>`<option value="${esc(n)}"${e.cat===n?' selected':''}>${esc(n)}</option>`).join('')}</select></label>`:''}
 ${B.length>1?`<label class="f"><span>סניף / מחלקה</span><select name="br"><option value="">כל הסניפים</option>${B.map(b=>`<option value="${esc(b.id)}"${e.br===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}</select></label>`:''}
 <p class="note">עובדים עם הרשאת קנייה יקנו את המוצר בלי אישור, עד הכמות והמחיר האלה. התקרה החודשית של העובד עדיין חלה.</p>
 <div class="row"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">חזרה</button></div></form>`)}
FRM.aexR2Pre=f=>{const x=fd(f),n=String(x.n||'').trim(),max=String(x.max||'').trim(),unit=toAg(x.unit);
 if(!x.k&&!itemKey(x.url))return toast('צריך קישור ישיר לדף המוצר באליאקספרס (…/item/<מספר>.html)');
 if(!/^\d{1,3}$/.test(max)||+max<1)return toast('כמות מרבית: מספר שלם 1 עד 999');
 if(!unit)return toast('מחיר מרבי ליחידה: סכום בשקלים, גדול מאפס');
 const p=x.k?{op:'set',k:x.k,n,max:+max,unit}:{op:'add',url:String(x.url).trim(),n,max:+max,unit};if(x.br!==undefined)p.br=x.br;if(x.cat!==undefined&&(x.k||x.cat))p.cat=x.cat;
 guard(f.querySelector('.row .btn'),async()=>{try{await fnCall('aexCfgSet',{pre:p});closeDlg();toast('נשמר ברשימת "מאושר מראש"');P.L=null;P.err='';if(cur().v==='aexPre')rerender()}catch(e){toast(msg(e))}})};
ACT.aexR2Add=()=>preDlg({});
ACT.aexR2Edit=el=>{const e=(P.L||[]).find(x=>x.k===el.dataset.k);if(e)preDlg(e)};
ACT.aexR2Del=el=>{const k=el.dataset.k;ask('להסיר את המוצר מרשימת "מאושר מראש"? מעכשיו קנייה שלו תעבור את הבדיקה הרגילה.',()=>guard(null,async()=>{try{const r=await fnCall('aexCfgSet',{pre:{op:'del',k}});P.L=r.pre||[];toast('המוצר הוסר');rerender()}catch(e){toast(msg(e))}}),'כן, הסר')};
ACT.aexR2Mark=el=>{const d=X.cards[el.dataset.id]&&X.cards[el.dataset.id].d,i=+el.dataset.i,l=d&&d.req.lines[i];if(!l)return;
 const o=d.ord&&d.ord.lines&&d.ord.lines[i];/* המחיר ששולם בפועל ליחידה (כולל חלק מהמשלוח) – כך השרת בודק בדיווח הקנייה */
 preDlg({url:l.url,n:l.n,cat:l.cat,max:l.qty,unit:o&&o.amt>0?Math.ceil(o.amt/l.qty):l.unit})};
ACT.aexR2Rel=()=>{loadP(true);rerender()};
const needMe=()=>{if(on()&&!X.me&&!X.meLd&&!X.meErr)R.loadMe()};
V.aexPre=()=>{const T='מאושר מראש';needMe();if(!v2()||!X.me.mgr)return{t:T,h:`<div class="empty">${!X.me&&!X.meErr&&on()?'טוען…':'המסך לא זמין'}</div>`};
 loadP();if(P.err)return{t:T,h:`<div class="card"><p>${esc(P.err)}</p><button class="btn g" data-a="aexR2Rel">נסה שוב</button></div>`};
 if(!P.L)return{t:T,h:'<div class="empty">טוען…</div>'};
 return{t:T,s:'מוצרים קבועים בלי אישור',h:(P.can?'<button class="btn w" data-a="aexR2Add">＋ הוספת מוצר</button>':'')+(P.L.length?P.L.map(e=>`<div class="card" style="margin-top:8px"><b style="overflow-wrap:anywhere">${esc(e.n||'מוצר '+e.k)}</b><p class="note" style="margin:4px 0">עד ${esc(String(e.max))} יח' בקנייה · עד ${esc(money(e.unit))} ליחידה${brs().length>1?' · '+esc(e.br?brName(e.br)||'סניף אחר':'כל הסניפים'):''}${e.cat?' · סוג: '+esc(e.cat):''}</p>${e.url?`<p class="note" dir="ltr" style="margin:4px 0;overflow-wrap:anywhere">${esc(e.url)}</p>`:''}${P.can?`<div class="row" style="gap:8px"><button class="btn g grow" style="min-height:44px" data-a="aexR2Edit" data-k="${esc(e.k)}">עריכה</button><button class="btn g grow" style="min-height:44px" data-a="aexR2Del" data-k="${esc(e.k)}">הסרה</button></div>`:''}</div>`).join(''):'<div class="empty">אין עדיין מוצרים מאושרים מראש</div>')}};
{const f=V.aexSet;if(f)V.aexSet=function(){const r=f.apply(this,arguments);try{needMe();P.L=null;P.ty=null;P.err='';/* אולי שינו כאן את סוגי המוצרים – "מאושר מראש" ייטען מחדש */if(v2()&&X.me.mgr&&r&&typeof r.h==='string'&&r.h.includes('data-f="aexCF"'))r.h=`<button class="opt" data-a="go" data-v="aexPre"><span>מוצרים מאושרים מראש<small>מוצרים קבועים שהעובדים קונים בלי אישור, עד כמות ומחיר</small></span>${typeof ico==='function'?ico('chev'):''}</button>`+r.h}catch(e){}return r}}
window.AexR2={itemKey,match,verdict};
})();
