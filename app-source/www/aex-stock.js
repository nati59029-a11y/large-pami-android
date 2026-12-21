/* 21.12.2026 – אליאקספרס, סבב 1 שלב G2: מלאי חסר ו"להזמין שוב", הצעות מינימום לפי קצב מכירות. קובץ עצמאי, נטען אחרי aex-set.js.
   מסכים: V.lowqL – התראות מלאי חסר פתוחות (lowqList): מוצר, סניף, יש / מינימום, "להזמין שוב", "טופל". נפתח גם מלחיצה על התראה k:'lowq' (window.lowqOpen).
          V.aexMinS – הצעות מינימום (מנהל): aexMinSug לסניף, אישור לשורה / למסומנות (aexMinSet – כותב את "מלאי מינימום" של המוצר בסניף, minQ),
            "דחה" לשורה (aexMinSet op:'rej' – ההצעה לא מוצגת 30 יום לאותו מוצר וסניף).
   "להזמין שוב": יש קנייה קודמת מאליאקספרס (ax מהשרת) ומסך הבקשה של שלב E זמין (window.aexNewReq, או הטיוטה של aex-req-ui.js) – טופס בקשה ממולא
     (שם, קישור, מחיר ליחידה מהקנייה הקודמת, כמות, "למלאי", סניף);
     אחרת – הזמנת רכש רגילה ממולאת (window.poNewWith ב-po.js), אם יש הרשאה. כמות מוצעת = מינימום − יש − בדרך (לפחות 1). הכול ניתן לשינוי בטופס.
   ההרשאות נאכפות בשרת (lowq-push.js, min-sug.js). רכיבי העיצוב הקיימים בלבד (.card .li .btn .chip .f .note .sec .tag .empty). */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const NB='_';
const GEN='הפעולה נכשלה, נסה שוב';
const OLDMSG='התכונה תפעל אחרי עדכון השרת';
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const isOld=e=>!!e&&!e.offline&&(e.reason==='internal'||(!e.reason&&(e.message===GEN||e.message==='אין לך הרשאה לפעולה הזו')));
const msg=e=>!e?GEN:e.offline?(e.message||'אין חיבור לאינטרנט'):isOld(e)?OLDMSG:(e.message||GEN);
const mgr=()=>{try{return(typeof isA==='function'&&isA())||!!(SY&&SY.sa)}catch(e){return false}};
const brs=()=>{try{return brAll().filter(b=>b.on)}catch(e){return[]}};
const bn=id=>!id||id===NB?'':(typeof brNm==='function'?brNm(id):id);
const n3=x=>typeof x==='number'&&isFinite(x)?String(Math.round(x*1000)/1000):'?';
const note=t=>`<p class="note">${t}</p>`;
const typing=()=>{const a=document.activeElement;return !!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.closest('#main'))};
const redraw=re=>{try{if(re.test(cur().v)&&!typing()&&!document.querySelector('#dlg[open]'))rerender()}catch(e){}};
const X={L:null,err:'',ld:0,busy:0,s:{},sbr:'',sel:{}};
const guard=async(el,fn)=>{if(X.busy)return;X.busy=1;if(el)el.disabled=true;try{return await fn()}finally{X.busy=0;if(el)el.disabled=false}};

/* ---------- מלאי חסר ---------- */
async function lqLoad(force){if(X.ld||(!force&&(X.L||X.err)))return;X.ld=1;X.err='';
 try{const r=await fnCall('lowqList',{});X.L=r.L||[];X.mgr=!!r.mgr}catch(e){X.L=null;X.err=msg(e)}X.ld=0;redraw(/^lowqL$/)}
const sugQ=x=>{const w=x.ax&&typeof x.ax.way==='number'?x.ax.way:0;const v=Math.ceil((x.min||0)-(x.q||0)-w-1e-9);return v>=1?v:1};
/* פתיחת טופס בקשה ממולא של שלב E: window.aexNewReq(lines, o) אם קיימת; אחרת – דרך הטיוטה של aex-req-ui.js (AexReq.state.draft + V.aexNew),
   באותו מבנה של "קנה שוב" בכרטיס הבקשה. pn = שם המוצר בקטלוג (שם הקישור למוצר במלאי נשמר לפיו). */
const rid=()=>{const a=new Uint8Array(12);crypto.getRandomValues(a);return 'a'+[...a].map(x=>x.toString(36).padStart(2,'0')).join('').slice(0,22)};
const reqOk=()=>typeof window.aexNewReq==='function'||!!(window.AexReq&&window.AexReq.state&&typeof V.aexNew==='function');
function newReq(lines,o){if(typeof window.aexNewReq==='function')return window.aexNewReq(lines,o);
 const A=window.AexReq;A.state.draft={reqId:rid(),br:o.br&&o.br!==NB?o.br:'',note:'',lines:lines.map(l=>({n:l.n||'',url:l.url||'',var:'',qty:String(l.qty),unit:l.unit?String(Math.round(l.unit)/100):'',stock:true,pn:l.pn||'',pid:l.pid||''}))};
 try{if(typeof window.__oxLoadAll==='function')window.__oxLoadAll()}catch(e){}go('aexNew')}
const canAex=x=>!!(x.ax&&reqOk());
const canPo=()=>typeof window.poNewWith==='function'&&(typeof window.poCan!=='function'||window.poCan());
const lqRow=x=>{const b=bn(x.br),ax=x.ax,way=ax&&ax.way>0?` · בדרך ${n3(ax.way)}`:'';
 const again=canAex(x)||canPo()?`<button class="btn s" data-a="lqAgain" data-id="${esc(x.id)}" style="min-height:44px">להזמין שוב</button>`:'';
 return`<div class="li" style="cursor:default;flex-wrap:wrap;gap:6px"><div class="m" style="min-width:160px;flex:2"><b>${esc(x.n||'מוצר')}</b>
 <small>${b?esc(b)+' · ':''}יש ${esc(n3(x.q))} · מינימום ${esc(n3(x.min))}${esc(way)}</small>${ax?`<small>נקנה בעבר מאליאקספרס${ax.n&&ax.n!==x.n?': '+esc(ax.n):''}</small>`:''}</div>
 ${again}<button class="btn s g" data-a="lqDone" data-id="${esc(x.id)}" style="min-height:44px">טופל</button></div>`};
V.lowqL=()=>{const T='מלאי חסר';lqLoad();
 if(X.err)return{t:T,h:`<div class="card"><p>${esc(X.err)}</p><button class="btn g" data-a="lqRe">נסה שוב</button></div>`};
 if(!X.L)return{t:T,h:'<div class="empty">טוען…</div>'};
 const L=X.L;
 return{t:T,s:L.length?`${L.length} מוצרים מתחת למינימום`:'',h:`${L.length?L.map(lqRow).join(''):'<div class="empty">אין מוצרים מתחת למינימום</div>'}
 <div class="row" style="gap:8px;margin-top:10px"><button class="btn g grow" data-a="lqRe">רענון</button>${mgr()?'<button class="btn g grow" data-a="go" data-v="aexMinS">הצעות מינימום לפי מכירות</button>':''}</div>
 ${note('"טופל" מסיר את המוצר מהרשימה. כשהמלאי עולה מעל המינימום (קליטה, החזרה, ספירה) – הוא יורד מהרשימה לבד.')}`}};
ACT.lqRe=()=>{X.L=null;X.err='';lqLoad(true);rerender()};
ACT.lqDone=el=>{const id=el.dataset.id;guard(el,async()=>{try{await fnCall('lowqDone',{id});X.L=(X.L||[]).filter(x=>x.id!==id);toast('סומן "טופל"');rerender()}catch(e){toast(msg(e))}})};
ACT.lqAgain=el=>{const x=(X.L||[]).find(y=>y.id===el.dataset.id);if(!x)return;const qty=sugQ(x);
 if(canAex(x)){const l=Object.assign({n:String(x.ax.n||x.n||'').slice(0,120),qty,stock:true,pid:x.pid},x.ax.url?{url:x.ax.url}:{});
  if(x.ax.unit>0)l.unit=x.ax.unit;
  try{newReq([Object.assign({pn:x.n||''},l)],{br:x.br||NB,src:'lowq',lowq:x.id});return}catch(e){}}
 if(canPo()){try{if(window.poNewWith({br:x.br||NB,lines:[{pid:x.pid,n:x.n||'',qty}]})!==false)return}catch(e){}}
 toast('אין אפשרות להזמין מכאן. פנו למנהל.')};
window.lowqOpen=()=>{X.L=null;X.err='';go('lowqL')};

/* ---------- הצעות מינימום (מנהל) ---------- */
async function sLoad(br,force){const k=br||NB;const c=X.s[k];if(c&&(c.ld||(!force&&(c.d||c.err))))return;X.s[k]={ld:1};
 try{const d=await fnCall('aexMinSug',k===NB?{}:{br:k});X.s[k]={d};const S={};for(const x of d.L||[])S[x.pid]={on:true,v:String(x.sug)};X.sel[k]=S}
 catch(e){X.s[k]={err:msg(e)}}redraw(/^aexMinS$/)}
const sRow=(x,S)=>{const o=S[x.pid]||{on:false,v:String(x.sug)};
 return`<div class="li" style="cursor:default;flex-wrap:wrap;gap:6px"><label style="display:flex;align-items:center;min-height:44px"><input type="checkbox" data-c="amsOn" data-k="${esc(x.pid)}"${o.on?' checked':''} aria-label="סימון ${esc(x.n)}"></label>
 <div class="m" style="min-width:150px;flex:2"><b>${esc(x.n||'מוצר')}</b><small>נמכרו ${esc(n3(x.net))} ב-30 יום${x.web?` (מהן ${esc(n3(x.web))} באתר)`:''}${x.ret?` (אחרי ${esc(n3(x.ret))} החזרות)`:''} · יש ${esc(n3(x.q))} · מינימום היום ${x.min==null?'—':esc(n3(x.min))}</small></div>
 <label class="f" style="flex:1;min-width:90px;margin:0"><small class="note">מינימום מוצע</small><input type="number" inputmode="numeric" min="1" step="1" value="${esc(o.v)}" data-i="amsQ" data-k="${esc(x.pid)}" style="min-height:44px"></label>
 <button class="btn s" data-a="amsOk" data-k="${esc(x.pid)}" style="min-height:44px">אישור</button>
 <button class="btn s g" data-a="amsRej" data-k="${esc(x.pid)}" style="min-height:44px" aria-label="דחיית ההצעה ל${esc(x.n||'מוצר')}">דחה</button></div>`};
V.aexMinS=()=>{const T='הצעות מינימום';if(!mgr())return{t:T,h:'<div class="empty">המסך מיועד למנהל</div>'};
 const B=brs();if(B.length&&!B.some(b=>b.id===X.sbr))X.sbr=B[0].id;if(!B.length)X.sbr=NB;
 const k=X.sbr;sLoad(k);const c=X.s[k]||{ld:1};
 const chips=B.length>1?`<div class="chips scroll-x nw" role="group" aria-label="סניף">${B.map(b=>`<button class="chip ${b.id===k?'on':''}" data-a="amsBr" data-k="${esc(b.id)}" aria-pressed="${b.id===k}">${esc(b.name)}</button>`).join('')}</div>`:'';
 if(c.err)return{t:T,h:chips+`<div class="card"><p>${esc(c.err)}</p><button class="btn g" data-a="amsRe">נסה שוב</button></div>`};
 if(!c.d)return{t:T,h:chips+'<div class="empty">מחשב לפי המכירות…</div>'};
 const d=c.d,S=X.sel[k]||{},n=d.L.filter(x=>S[x.pid]&&S[x.pid].on).length;
 return{t:T,s:B.length?bn(k):'',h:`${chips}${note(`החישוב: מכירות בקופה ובאתר ב-${esc(d.days)} הימים האחרונים פחות החזרות, לפי זמן הגעה של ${esc(d.lead)} ימים (בהגדרות אליאקספרס) + ${esc(Math.round(d.safe*100))}% ביטחון. שום דבר לא משתנה בלי אישור.`)}
 ${d.cut?note('יש הרבה מכירות – החישוב נעשה על חלק מהן.'):''}${d.hid?note(`${esc(d.hid)} הצעות שנדחו לא מוצגות (עד 30 יום מהדחייה).`):''}
 ${d.L.length?d.L.map(x=>sRow(x,S)).join('')+`<button class="btn w" data-a="amsAll" style="margin-top:10px;min-height:44px"${n?'':' disabled'}>אישור המסומנים (${n})</button>`:'<div class="empty">אין הצעות חדשות – המינימום תואם את קצב המכירות</div>'}
 <button class="btn g w" data-a="amsRe" style="margin-top:8px">חישוב מחדש</button>
 ${note('המינימום נשמר בשדה "מלאי מינימום" של המוצר בסניף (כמו בעריכת מוצר בקופה). רף של רכש מספקים לא משתנה.')}`}};
ACT.amsBr=el=>{X.sbr=el.dataset.k;rerender()};
ACT.amsRe=()=>{const k=X.sbr||NB;delete X.s[k];sLoad(k,true);rerender()};
CHG.amsOn=el=>{const S=X.sel[X.sbr||NB];if(S){S[el.dataset.k]=S[el.dataset.k]||{v:''};S[el.dataset.k].on=el.checked;const b=document.querySelector('[data-a="amsAll"]');if(b){const n=Object.values(S).filter(o=>o.on).length;b.disabled=!n;b.textContent=`אישור המסומנים (${n})`}}};
INP.amsQ=el=>{const S=X.sel[X.sbr||NB];if(S){S[el.dataset.k]=S[el.dataset.k]||{on:true};S[el.dataset.k].v=el.value}};
const qOf=v=>{const s=String(v==null?'':v).trim();if(!/^\d{1,7}$/.test(s))return null;const n=Number(s);return n>=1&&n<=1e6?n:null};
async function save(el,pids){const k=X.sbr||NB,S=X.sel[k]||{},c=X.s[k],L=[];
 for(const pid of pids){const x=c&&c.d&&c.d.L.find(y=>y.pid===pid);const v=qOf(S[pid]&&S[pid].v);if(v==null)return toast(`"${x?x.n:pid}": מינימום – מספר שלם 1 ומעלה`);L.push({pid,min:v})}
 if(!L.length)return toast('סמנו לפחות מוצר אחד');
 await guard(el,async()=>{try{let n=0;for(let i=0;i<L.length;i+=100){const r=await fnCall('aexMinSet',Object.assign({L:L.slice(i,i+100)},k===NB?{}:{br:k}));n+=r.n||0}
  toast(n?`נשמר מינימום ל-${n} מוצרים`:'לא היה שינוי');const D=c.d;D.L=D.L.filter(y=>!pids.includes(y.pid));for(const p of pids)delete S[p];X.L=null;rerender()}catch(e){toast(msg(e))}})}
ACT.amsOk=el=>save(el,[el.dataset.k]);
/* "דחה": ההצעה לא תוצג 30 יום לאותו מוצר ולאותו סניף (aexMinSet op:'rej' – נשמר בשרת, עם רישום ביומן המוצר). המינימום של המוצר לא משתנה */
ACT.amsRej=el=>{const k=X.sbr||NB,pid=el.dataset.k,c=X.s[k],x=c&&c.d&&c.d.L.find(y=>y.pid===pid);if(!x)return;
 guard(el,async()=>{try{await fnCall('aexMinSet',Object.assign({op:'rej',L:[{pid,sug:x.sug}]},k===NB?{}:{br:k}));
  c.d.L=c.d.L.filter(y=>y.pid!==pid);c.d.hid=(c.d.hid||0)+1;const S=X.sel[k];if(S)delete S[pid];toast('ההצעה נדחתה ל-30 יום');rerender()}catch(e){toast(msg(e))}})};
ACT.amsAll=el=>{const S=X.sel[X.sbr||NB]||{},c=X.s[X.sbr||NB];save(el,((c&&c.d&&c.d.L)||[]).filter(x=>S[x.pid]&&S[x.pid].on).map(x=>x.pid))};

/* כניסה למנהל במסך הגדרות אליאקספרס: "מלאי חסר" ו"הצעות מינימום" (לעובדים – כפתור "מלאי חסר (N)" במסך הבית, aex-req-ui.js) */
{const f=V.aexSet;if(typeof f==='function')V.aexSet=a=>{const r=f(a);try{if(r&&r.h&&mgr()&&r.s&&!r.h.includes('data-v="aexMinS"'))r.h=`<div class="row" style="gap:8px;margin-bottom:8px"><button class="btn g grow" data-a="go" data-v="lowqL">מלאי חסר</button><button class="btn g grow" data-a="go" data-v="aexMinS">הצעות מינימום</button></div>`+r.h}catch(e){}return r}}
})();
