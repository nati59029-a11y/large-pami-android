/* ספיישל פרינט – שלב 7א: שלד תצוגה (תוספת sp). נטען אחרי bake-cost.js. מסך אחד V.sp עם לשוניות:
   ראשי, לקוחות, חבילות, ניהול (מנהל), הדפסה חדשה, יומן. מקור העיצוב והזרימות: special-print-original.html.
   מי רואה: רק כש-bzF('sp') && bzB() ובלי מצב ניהול. מנהל/מנהל־על תמיד; עובד – רק עם perms.sp.
   נתונים: קריאה בלבד מ-b/{bizId}/spc,spp,spl,spcfg דרך fsx. כל כתיבה רק דרך פונקציות השרת (שכבת SP.api למטה – נקודה אחת להתאמת החוזה).
   כסף: אגורות (שלמים) ב-spp.bal/price ו-spl.cost; בתצוגה שקלים. ערכי מחירון (spcfg/main.types/items) – שקלים עשרוניים כמו במקור (הנחה, לאישור מול sp.js בשרת).
   עלות בתצוגה (preview) היא הערכה בלבד; השרת מחשב ומחייב. אין חיבור – צפייה בלבד, פעולות כסף חסומות.
   הטעינה ב-index.html והתפריט (SP.menuHtml) – בשלב 7ב. */
(function(){'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined'||typeof FRM==='undefined'||typeof fsx!=='function'||typeof bzF!=='function'||typeof fnCall!=='function')return;
const ID=/^[A-Za-z0-9_-]{1,40}$/;
const VAT=0.18,MINP=20,YEARS=5;
const feat=()=>{try{return !!(bzF('sp')&&bzB()&&!SY.mg)}catch(e){return false}};
const mgr=()=>{try{return isA()||!!(SY&&SY.sa)}catch(e){return false}};
const on=()=>{try{return feat()&&(mgr()||(isW()&&!!SY.perms&&SY.perms.sp===true))}catch(e){return false}};
const bid=()=>String(SY&&SY.bizId||'');
const who=()=>(SY&&SY.uid||'')+'|'+bid();
const CK=()=>'lp-sp-'+bid();
const rd=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}};
const wr=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return false}};
const rid=p=>{const a=new Uint8Array(10);crypto.getRandomValues(a);return (p||'k')+[...a].map(x=>x.toString(36).padStart(2,'0')).join('').slice(0,18)};
const m=a=>'₪'+((+a||0)/100).toFixed(2);   /* אגורות -> שקלים */
const ms=v=>'₪'+(+v||0).toFixed(2);        /* שקלים (ערכי מחירון) */
const ag=v=>Math.round((+v||0)*100);
const num=s=>{s=String(s==null?'':s).trim().replace(',','.');if(s==='')return null;const v=parseFloat(s);return isFinite(v)?v:NaN};
const tms=v=>typeof v==='number'?v:(Date.parse(v)||0);
const d10=v=>typeof v==='string'?v.slice(0,10):'';
const dl=d=>Math.ceil((new Date(d)-new Date(today()))/864e5);
const ts=at=>at?new Date(at).toLocaleString('he-IL',{dateStyle:'short',timeStyle:'short'}):'';
const waNum=t=>{let d=String(t||'').replace(/\D/g,'');if(d.startsWith('00'))d=d.slice(2);if(d.startsWith('0'))d='972'+d.slice(1);return d};
const isBk=()=>{try{return cur().v==='sp'}catch(e){return false}};
const dOpen=()=>!!document.querySelector('#dlg[open]');
const typing=()=>{const a=document.activeElement;return !!(a&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))};
const redraw=()=>{try{if(isBk()&&!dOpen()&&!typing())rerender()}catch(e){}};
const biz=()=>Object.assign({n:'ספיישל פרינט',ph:''},(D.cfg&&D.cfg.biz)||{});
const COLS=['#00a0e0','#e6007e','#ffd200','#9aa0a6','#7c3aed','#f97316','#16a34a'];
const ICONS={basic:'🖨️',inst:'🏫',ads:'📢',bw:'⚫'};

/* ---------- עיצוב (רק משתני הערכה הקיימים) ---------- */
try{if(!document.getElementById('sp-css')){const st=document.createElement('style');st.id='sp-css';st.textContent=
'.sp-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}.sp-tabs .chip{flex:1 1 30%;min-width:0;justify-content:center;min-height:40px;padding:0 6px;font-size:.85rem;white-space:nowrap}'
+'.sp-sum{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin:0 0 10px}'
+'.sp-sum>div{border:1px solid var(--line);border-radius:12px;background:var(--card);padding:6px 8px;min-width:0}'
+'.sp-sum small{display:block;color:var(--mut);font-size:.72rem;font-weight:600}.sp-sum b{display:block;font-size:.95rem;overflow-wrap:anywhere}'
+'.sp-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin:0 0 12px}'
+'.sp-tile{border:1px solid var(--line);border-top:5px solid var(--c,var(--line));border-radius:14px;background:var(--card);padding:10px;text-align:start;cursor:pointer;color:inherit;font:inherit;min-width:0}'
+'.sp-tile.on{outline:2px solid var(--c,var(--line))}.sp-tile h3{margin:4px 0}.sp-tile .pr{font-weight:800;font-size:1.1rem}'
+'.sp-chips{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}.sp-chips span{border:1px solid var(--line);border-radius:999px;padding:1px 8px;font-size:.75rem;color:var(--mut)}'
+'.sp-pc{border:1px solid var(--line);border-inline-start:5px solid var(--c,var(--line));border-radius:14px;background:var(--card);padding:10px;margin:0 0 10px;min-width:0}'
+'.sp-pc .big{font-size:1.4rem;font-weight:800}.sp-bar{height:8px;border-radius:6px;background:var(--line);overflow:hidden;margin:6px 0}.sp-bar i{display:block;height:100%}'
+'.sp-row{display:flex;gap:8px;align-items:flex-start;border-bottom:1px solid var(--line);padding:8px 2px}.sp-row:last-child{border:0}'
+'.sp-row .m{flex:1;min-width:0}.sp-row .m b{display:block;overflow-wrap:anywhere}.sp-row small{display:block;color:var(--mut);font-size:.78rem;overflow-wrap:anywhere}.sp-row .v{text-align:left;white-space:nowrap;font-weight:700}'
+'.sp-acts{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.sp-acts .btn,.sp-acts a.btn{flex:1 1 auto;min-width:0;text-align:center;text-decoration:none}'
+'.sp-wa{background:#15803d;color:#fff;border-color:#15803d}'
+'.sp-h{width:100%;border-collapse:collapse;font-size:.82rem}.sp-h td,.sp-h th{border-bottom:1px solid var(--line);padding:6px 4px;text-align:right}.sp-h .n{text-align:left;white-space:nowrap}'
+'.sp-pv{margin-top:8px;font-weight:600}.sp-er{color:var(--bad);font-weight:600;margin-top:4px}.sp-void{opacity:.5;text-decoration:line-through}'
+'.sp-cb{display:flex;gap:8px;align-items:center;margin:6px 0}.sp-cb input{width:22px;height:22px}';
document.head.appendChild(st)}}catch(e){}

/* ---------- שכבת קריאות לשרת (נקודה אחת להתאמת החוזה) ----------
   כל פונקציה מחזירה Promise<{ok:true,r:<תשובה>}|{ok:false,msg}>. reqId נוצר כאן לפעולות כסף (אותו reqId = חיוב אחד).
   שמות השדות הם ההנחה של שלב 7א; אם החוזה בשרת שונה – משנים רק את המילונים שכאן. */
const SPN={cust:'spCust',cfgSet:'spCfgSet',load:'spLoad',use:'spUse',void:'spVoid',adj:'spAdj',imp:'spImport',send:'spSend'};
async function call(name,data,money){
 if(!on())return{ok:false,msg:'אין הרשאה'};
 if(D.busy)return{ok:false,msg:'פעולה קודמת עדיין מתבצעת'};
 if(navigator.onLine===false){toast('אין חיבור – אפשר רק לצפות. פעולות כסף דורשות חיבור לאינטרנט');return{ok:false,msg:'אין חיבור'}}
 const d=Object.assign({},data);if(money&&!d.reqId)d.reqId=rid('r');
 D.busy=1;
 try{const r=await fnCall(SPN[name]||name,d);return{ok:true,r,reqId:d.reqId}}
 catch(e){return{ok:false,msg:(e&&e.offline)?'אין חיבור לאינטרנט':String((e&&e.message)||e),offline:!!(e&&e.offline)}}
 finally{D.busy=0}}
const API={
 cust:d=>call('cust',d),                                   /* {id?, n, ph, em, noMail?, off?} -> {id} */
 cfgType:(key,v)=>call('cfgSet',{op:'type',key,v}),         /* v:{n,ic,price,pay,c,b,a3c,thin,thick,col} (שקלים) */
 cfgTypeDel:key=>call('cfgSet',{op:'typeDel',key}),
 cfgItem:(id,v)=>call('cfgSet',{op:'item',id,v}),           /* v:{n,price,mode:'page'|'unit',pk?} */
 cfgItemDel:id=>call('cfgSet',{op:'itemDel',id}),
 load:d=>call('load',d,1),                                  /* {c, t, start, reqId} -> {id} */
 use:d=>call('use',d,1),                                    /* {p,size,mode,paper,qty,act?,item?,iq?,note,reqId} -> {id,cost,bal} */
 void:d=>call('void',d,1),                                  /* {l} */
 adj:d=>call('adj',d,1),                                    /* {p, bal(אגורות), note} */
 imp:d=>call('imp',d,1),                                    /* {mode:'c'|'p', rows:[[..]]} -> {added,skipped,made,err[]} */
 send:d=>call('send',d,1)                                   /* 7ב */
};

/* ---------- נתונים ---------- */
const fresh=()=>({who:who(),C:null,P:null,L:null,cfg:null,b:0,err:'',at:0,off:0,tab:'home',sel:{},q:'',busy:0});
let D=fresh();
const chk=()=>{if(D.who!==who())D=fresh()};
const decC=d=>{const f=d.fields||{};return{id:idOf(d),n:String(fvj(f.n)||''),ph:String(fvj(f.ph)||''),em:String(fvj(f.em)||''),noMail:fvj(f.noMail)===true,off:fvj(f.off)===true,at:tms(fvj(f.at))}};
const decP=d=>{const f=d.fields||{};return{id:idOf(d),c:String(fvj(f.c)||''),t:String(fvj(f.t)||''),start:d10(fvj(f.start)),exp:d10(fvj(f.exp)),price:+fvj(f.price)||0,bal:+fvj(f.bal)||0,at:tms(fvj(f.at))}};
const decL=d=>{const f=d.fields||{};return{id:idOf(d),p:String(fvj(f.p)||''),c:String(fvj(f.c)||''),k:String(fvj(f.k)||'use'),size:String(fvj(f.size)||''),mode:String(fvj(f.mode)||''),paper:String(fvj(f.paper)||'reg'),qty:+fvj(f.qty)||0,cost:+fvj(f.cost)||0,item:String(fvj(f.item)||''),note:String(fvj(f.note)||''),at:tms(fvj(f.at)),by:String(fvj(f.by)||''),void:fvj(f.void)===true,reqId:String(fvj(f.reqId)||'')}};
function decCfg(d){const f=(d&&d.fields)||{},o={};Object.keys(f).forEach(k=>{o[k]=fvj(f[k])});
 const tp={};Object.entries(o.types||{}).forEach(([k,v])=>{if(ID.test(k)&&v&&typeof v==='object')tp[k]=v});
 const it=[];const src=o.items;
 if(Array.isArray(src))src.forEach(v=>{if(v&&ID.test(String(v.id||'')))it.push(v)});
 else if(src&&typeof src==='object')Object.entries(src).forEach(([k,v])=>{if(ID.test(k)&&v&&typeof v==='object')it.push(Object.assign({id:k},v))});
 return Object.assign({},o,{types:tp,items:it})}
const LP={ps:300};
async function listAll(path,q){const out=[];let tk='';
 for(let i=0;i<1000;i++){const j=await fsx(path+'?pageSize='+LP.ps+(q||'')+(tk?'&pageToken='+encodeURIComponent(tk):''));((j&&j.documents)||[]).forEach(d=>out.push(d));tk=j&&j.nextPageToken;if(!tk)break}
 return out}
const cacheSave=()=>{if(D.C)wr(CK(),{at:D.at,C:[...D.C.values()],P:[...D.P.values()],L:(D.L||[]).slice(0,300),cfg:D.cfg})};
function cacheLoad(){const c=rd(CK(),null);if(!c||!Array.isArray(c.C))return false;
 D.C=new Map(c.C.filter(x=>x&&ID.test(x.id)).map(x=>[x.id,x]));D.P=new Map((c.P||[]).filter(x=>x&&ID.test(x.id)).map(x=>[x.id,x]));D.L=(c.L||[]).filter(x=>x&&ID.test(x.id));D.cfg=c.cfg||null;D.at=+c.at||0;return true}
async function load(force){chk();if(D.b||!on())return;if(!force&&D.C&&Date.now()-D.at<30e3)return;D.b=1;D.err='';
 try{const[c,p,l,g]=await Promise.all([listAll('/spc'),listAll('/spp'),listAll('/spl','&orderBy=at%20desc'),fsx('/spcfg/main').catch(e=>{if(e&&e.code===404)return null;throw e})]);
  D.C=new Map(c.map(decC).filter(x=>ID.test(x.id)).map(x=>[x.id,x]));D.P=new Map(p.map(decP).filter(x=>ID.test(x.id)).map(x=>[x.id,x]));
  D.L=l.map(decL).filter(x=>ID.test(x.id)).sort((a,b)=>b.at-a.at);D.cfg=decCfg(g);D.at=Date.now();D.off=0;cacheSave()}
 catch(e){if(e&&e.code===403)D.err='no';else{D.off=e&&e.offline?1:0;D.err=D.off?'':'הטעינה נכשלה'}if(!D.C&&!cacheLoad()&&D.off){D.C=new Map();D.P=new Map();D.L=[]}}
 finally{D.b=0;redraw()}}
const custs=()=>[...(D.C?D.C.values():[])].filter(c=>!c.off).sort((a,b)=>a.n.localeCompare(b.n,'he'));
const packsL=()=>[...(D.P?D.P.values():[])];
const cust=id=>D.C&&D.C.get(id)||null;
const pack=id=>D.P&&D.P.get(id)||null;
const types=()=>(D.cfg&&D.cfg.types)||{};
const items=()=>(D.cfg&&D.cfg.items)||[];
const tn=k=>(types()[k]&&types()[k].n)||'?';
const icOf=(k,P)=>(P&&P.ic)||ICONS[k]||'📦';
const colOf=P=>/^#[0-9a-fA-F]{3,8}$/.test(String(P&&P.col||''))?P.col:'var(--acc)';
const lg=()=>D.L||[];
const logsOf=pid=>lg().filter(l=>l.p===pid&&!l.void);

/* ---------- חישוב והערכת עלות (תצוגה בלבד; החיוב בשרת) ---------- */
function pkStatus(p){const d=dl(p.exp);
 if(p.exp&&d<0)return['פג תוקף','t4'];if(p.bal<=0)return['אזלה','t4'];
 if(d<=60||p.bal<p.price*0.1)return['לתשומת לב','t1'];return['פעילה','t3']}
const live=p=>pkStatus(p)[1]!=='t4';
const low=p=>live(p)&&p.bal<=p.price*0.1+1e-9;
function pvCost(x){/* מחזיר אגורות או null */
 const t=pack(x.p);if(!t)return null;
 if(x.act){const it=items().find(i=>i.id===x.act);if(!it)return null;return Math.round((it.mode==='unit'?it.price*x.qty:it.price*x.qty*(x.size==='A3'?2:1))*100)}
 const P=types()[t.t];if(!P)return null;const r=x.mode==='c'?P.c:P.b;if(r==null)return null;
 const add=x.paper==='thin'?(+P.thin||0):x.paper==='thick'?(+P.thick||0):0,f=x.size==='A3'?2:1;
 const base=x.size==='A3'?(x.mode==='c'&&P.a3c!=null?P.a3c:r*2):r;
 let c=Math.round(x.qty*(base+add*f)*100)/100;
 const it=x.item?items().find(i=>i.id===x.item):null;if(it)c+=it.mode==='unit'?it.price*(x.iq||1):it.price*x.qty*(x.size==='A3'?2:1);
 return Math.round(c*100)}
function pvCheck(x){const t=pack(x.p);if(!t)return'לא נבחרה חבילה.';
 if(x.act){const it=items().find(i=>i.id===x.act);if(!it)return'המוצר לא נמצא.';if(it.pk&&it.pk!==t.t)return'המוצר אינו שייך לחבילה זו.';if(x.qty<1)return'יש להזין כמות.'}
 else if(x.qty<MINP)return'מינימום להדפסה: '+MINP+' דפים.';
 if(t.exp&&dl(t.exp)<0)return'תוקף החבילה פג.';
 const c=pvCost(x);if(c==null)return x.act?'המוצר לא נמצא.':x.mode==='c'?'החבילה אינה כוללת הדפסת צבע.':'החבילה אינה כוללת הדפסת שחור־לבן.';
 if(c>t.bal)return'היתרה ('+m(t.bal)+') אינה מספיקה לעלות '+m(c)+'.';return null}
const opT=l=>l.item&&!l.size?l.qty+' × פעילות':l.qty+' × '+l.size+' '+(l.mode==='c'?'צבע':'ש״ל');
const opM=l=>l.qty+' דפי '+l.size+' '+(l.mode==='c'?'צבע':'ש״ל');
const PN={reg:'רגיל',thin:'כרומו דק',thick:'כרומו עבה'};

/* ---------- הודעות (WhatsApp / העתקה) ---------- */
function hist(p){const L=logsOf(p.id).slice(0,5);return L.length?'\n\nהיסטוריה אחרונה:\n'+L.map(l=>'• '+ts(l.at).split(',')[0]+' – '+opM(l)+' – '+m(l.cost)).join('\n'):''}
const sign=()=>'\n\n'+biz().n+(biz().ph?' · '+biz().ph:'');
function useMsg(l){const p=pack(l.p)||{},c=cust(p.c)||{};
 return 'שלום '+(c.n||'')+',\nהשתמשת כעת בחבילת ההדפסה ('+tn(p.t)+') בסך '+m(l.cost)+' – '+opM(l)+'.\n\nיתרתך: '+m(p.bal)+'\nהחבילה בתוקף עד: '+p.exp+hist(p)+sign()}
function renewMsg(p){const c=cust(p.c)||{};
 return 'שלום '+(c.n||'')+',\nיתרת חבילת ההדפסה שלך ('+tn(p.t)+') ירדה ל־'+m(p.bal)+' בלבד – כ־'+Math.round(p.bal/(p.price||1)*100)+'% מהחבילה.\nהתוקף עד: '+p.exp+'\n\nהאם תרצה לחדש את החבילה?\nנשמח לעמוד לרשותך.'+sign()}
function stmt(p){const c=cust(p.c)||{},d=dl(p.exp);
 let t='שלום '+(c.n||'')+',\nעדכון יתרה – '+biz().n+'\nחבילה: '+tn(p.t)+'\nיתרה נוכחית: '+m(p.bal)+' (מתוך '+m(p.price)+', לפני מע״מ)\nתוקף עד: '+p.exp;
 if(d<0)t+='\nתוקף החבילה פג.';else if(d<=60)t+='\nשימו לב: נותרו '+d+' ימים לתוקף החבילה.';
 if(p.bal<p.price*0.1)t+='\nהיתרה עומדת להיגמר – אפשר לחדש חבילה.';
 return t+hist(p)+sign()}
function repMsg(c){const ps=packsL().filter(p=>p.c===c.id),ids=new Set(ps.map(p=>p.id)),L=lg().filter(l=>ids.has(l.p)&&!l.void),lv=ps.filter(live);
 let t='שלום '+c.n+',\nעדכון פעילות בחבילות ההדפסה שלך:\n\nיתרה כוללת: '+m(lv.reduce((a,p)=>a+p.bal,0))+'\nסה״כ נוצל: '+m(L.reduce((a,l)=>a+l.cost,0));
 lv.forEach(p=>{t+='\n• '+tn(p.t)+': יתרה '+m(p.bal)+', בתוקף עד '+p.exp});
 if(L.length)t+='\n\nהדפסות אחרונות:\n'+L.slice(0,8).map(l=>'• '+ts(l.at).split(',')[0]+' – '+opM(l)+' – '+m(l.cost)).join('\n');
 return t+sign()}
const copyBtn=t=>`<button class="btn g" data-a="spCopy" data-x="${esc(encodeURIComponent(t))}">📋 העתק הודעה</button>`;
function links(c,t){const o=[],w=waNum(c.ph);
 if(w.length>=11)o.push(`<a class="btn sp-wa" target="_blank" rel="noopener" href="${esc('https://wa.me/'+w+'?text='+encodeURIComponent(t))}">וואטסאפ</a>`);
 o.push(copyBtn(t));return o.join('')}
ACT.spCopy=el=>{const t=decodeURIComponent(el.dataset.x||'');const ok=()=>toast('ההודעה הועתקה');
 const fb=()=>{const a=document.createElement('textarea');a.value=t;document.body.appendChild(a);a.select();try{document.execCommand('copy');ok()}catch(e){toast('ההעתקה נחסמה בדפדפן')}a.remove()};
 try{navigator.clipboard.writeText(t).then(ok,fb)}catch(e){fb()}};

/* ---------- מסך ראשי ---------- */
const TABS=[['home','🏠','ראשי'],['cust','👥','לקוחות'],['packs','📦','חבילות'],['types','⚙️','ניהול'],['print','🖨️','הדפסה'],['log','📋','יומן']];
function head(){let h='';
 if(D.err==='no')h+='<div class="card"><p>אין גישה לנתוני ספיישל פרינט בענן (ההרשאה או התוספת עוד לא הופעלו).</p></div>';
 else if(D.err)h+=`<div class="card"><p>${esc(D.err)}</p><button class="btn g" data-a="spRe">נסה שוב</button></div>`;
 if(D.off)h+='<p class="note">אין חיבור – מוצגים הנתונים האחרונים מהמכשיר. אפשר לצפות בלבד; פעולות כסף דורשות חיבור.</p>';
 return h}
function stats(){const lv=packsL().filter(live),used=lg().filter(l=>!l.void).reduce((a,l)=>a+l.cost,0);
 return`<div class="sp-sum"><div><small>לקוחות</small><b>${custs().length}</b></div><div><small>חבילות פעילות</small><b>${lv.length}</b></div>
 <div><small>יתרת לקוחות כוללת</small><b>${m(lv.reduce((a,p)=>a+p.bal,0))}</b></div><div><small>עד כה נוצלו</small><b>${m(used)}</b></div></div>`}
V.sp=()=>{const T='ספיישל פרינט';if(!on())return{t:T,h:'<div class="empty">המסך זמין כשהתוספת "ספיישל פרינט" פעילה, למנהל ולעובד עם הרשאה</div>'};
 chk();if(!D.C&&!D.b){cacheLoad();load(1)}else load();
 let tab=D.tab;if(tab==='types'&&!mgr())tab='home';
 const body=D.C?({home:vHome,cust:vCust,packs:vPacks,types:vTypes,print:vPrint,log:vLog,rep:vRep}[tab]||vHome)():(D.err?'':'<div class="empty">טוען…</div>');
 const tabs=TABS.filter(t=>t[0]!=='types'||mgr()).map(([k,i,l])=>`<button class="chip${tab===k?' on':''}" data-a="spTab" data-k="${k}" aria-pressed="${tab===k}">${i} ${l}</button>`).join('');
 setTimeout(()=>{try{if(tab==='print')pvUpd();if(tab==='packs')sellInfo()}catch(e){}},0);
 return{t:T,s:'כרטיסיות הדפסה',h:head()+`<div class="sp-tabs" role="tablist">${tabs}</div>`+(tab==='home'||tab==='cust'||tab==='packs'?stats():'')+body}};
ACT.spTab=el=>{D.tab=TABS.some(t=>t[0]===el.dataset.k)?el.dataset.k:'home';rerender();window.scrollTo(0,0)};
ACT.spRe=()=>{D.err='';load(1);rerender()};
const setTab=k=>{D.tab=k;rerender();window.scrollTo(0,0)};

/* ראשי: אריחי סוגי חבילות + מכירה */
function vHome(){const k0=D.sel.sellT,P0=types()[k0],T=types();let panel='';
 if(P0){const pr=ag(P0.price),t=Math.round(pr*(1+VAT));
  const co=custs().map(c=>`<option value="${esc(c.id)}">${esc(c.n)}</option>`).join('');
  panel=`<form class="card" data-f="spSell" style="border-top:5px solid ${esc(colOf(P0))}"><h3>${esc(icOf(k0,P0))} מכירת ${esc(P0.n)} – ${m(pr)} + מע״מ</h3><input type="hidden" name="t" value="${esc(k0)}">
  ${custs().length?`<label class="f"><span>לקוח קיים</span><select name="c"><option value="">—</option>${co}</select></label>`:''}
  ${fld(custs().length?'או לקוח חדש – שם':'שם הלקוח','n','','text','maxlength="80"')}${fld('טלפון (ללקוח חדש)','ph','','tel','dir="ltr" maxlength="20"')}${fld('אימייל (ללקוח חדש)','em','','email','dir="ltr" maxlength="120"')}${fld('תאריך רכישה','d',today(),'date','required')}
  <p class="note">כולל מע״מ: <b>${m(t)}</b> · עד ${+P0.pay||1} תשלומים של <b>${m(t/(+P0.pay||1))}</b> · תוקף ${YEARS} שנים</p>
  <div class="sp-acts"><button class="btn w">✔ מכור חבילה</button><button type="button" class="btn g" data-a="spCancelT">ביטול</button></div></form>`}
 const tiles=Object.entries(T).map(([k,P])=>{const ch=[];
  if(P.c!=null)ch.push('A4 צבע '+ms(P.c));if(P.a3c!=null)ch.push('A3 צבע '+ms(P.a3c));if(P.b!=null)ch.push('A4 ש״ל '+ms(P.b));
  const n=packsL().filter(p=>p.t===k).length;
  return`<button class="sp-tile${k0===k?' on':''}" style="--c:${esc(colOf(P))}" data-a="spPickT" data-id="${esc(k)}"><div>${esc(icOf(k,P))}</div><h3>${esc(P.n)}</h3><div class="pr">${ms(P.price)} <small>+ מע״מ</small></div>
  <div class="sp-chips">${ch.map(x=>`<span>${esc(x)}</span>`).join('')}<span>${YEARS} שנים</span><span>עד ${+P.pay||1} תשלומים</span></div><div class="note">${n?'נמכרו '+n:'עדיין לא נמכרה'}</div></button>`}).join('');
 const rc=packsL().sort((a,b)=>b.at-a.at).slice(0,5).map(p=>`<div class="sp-row"><div class="m"><b>${esc((cust(p.c)||{}).n||'?')}</b><small>${esc(tn(p.t))} · ${esc(p.start)}</small></div><div class="v">${m(p.bal)}<small>יתרה</small></div></div>`).join('');
 return renewList()+panel+(tiles?`<p><b>בחר חבילה למכירה</b></p><div class="sp-tiles">${tiles}</div>`:'<div class="empty">עדיין לא הוגדרו סוגי חבילות'+(mgr()?'. אפשר להוסיף בלשונית "ניהול".':'. פנה למנהל.')+'</div>')+(rc?`<div class="card"><h3>מכירות אחרונות</h3>${rc}</div>`:'')}
ACT.spPickT=el=>{D.sel.sellT=el.dataset.id;rerender();window.scrollTo(0,0)};
ACT.spCancelT=()=>{D.sel.sellT=null;rerender()};
async function sellFlow(f){/* f: t, c?, n?, ph?, em?, d */
 const P=types()[f.t];if(!P)return toast('סוג חבילה לא נמצא');let cid=f.c||'';const n=String(f.n||'').trim();
 if(n){const r=await API.cust({n,ph:String(f.ph||'').trim(),em:String(f.em||'').trim()});if(!r.ok)return toast('הלקוח לא נשמר: '+r.msg);cid=r.r&&r.r.id||'';if(!cid)return toast('הלקוח לא נשמר')}
 if(!cid)return toast('בחר לקוח או הזן שם לקוח חדש');
 const r=await API.load({c:cid,t:f.t,start:f.d||today()});
 if(!r.ok)return toast('המכירה לא נשמרה: '+r.msg);
 D.sel.sellT=null;await load(1);toast('החבילה "'+P.n+'" נמכרה');rerender()}
FRM.spSell=form=>{sellFlow(fd(form))};
function sellInfo(){const s=document.querySelector('#sp-st'),o=document.querySelector('#sp-si');if(!s||!o)return;const P=types()[s.value];if(!P)return;
 const pr=ag(P.price),t=Math.round(pr*(1+VAT));o.innerHTML='מחיר כולל מע״מ: <b>'+m(t)+'</b> · עד '+(+P.pay||1)+' תשלומים של <b>'+m(t/(+P.pay||1))+'</b> · תוקף '+YEARS+' שנים · יתרת פתיחה '+m(pr)}
CHG.spSellInfo=()=>sellInfo();

/* לקוחות */
function vCust(){const q=D.q.trim().toLowerCase(),L=custs().filter(c=>!q||(c.n+' '+c.ph+' '+c.em).toLowerCase().includes(q));
 const rows=L.map(c=>{const ps=packsL().filter(p=>p.c===c.id&&live(p));
  return`<div class="sp-row"><div class="m"><b>${esc(c.n)}${c.noMail?' <span class="tag t4">בלי מיילים</span>':''}</b><small>${esc(c.ph||'ללא טלפון')} · ${esc(c.em||'ללא אימייל')}</small><small>${ps.length} חבילות פעילות · ${m(ps.reduce((a,p)=>a+p.bal,0))}</small>
  <div class="sp-acts"><button class="btn" data-a="spSellFor" data-id="${esc(c.id)}">＋ חבילה</button><button class="btn g" data-a="spRep" data-id="${esc(c.id)}">📄 דו״ח</button><button class="btn g" data-a="spCustEd" data-id="${esc(c.id)}">עריכה</button></div></div></div>`}).join('');
 return`<form class="card" data-f="spCustAdd"><h3>➕ לקוח חדש</h3>${fld('שם','n','','text','required maxlength="80"')}${fld('טלפון נייד','ph','','tel','dir="ltr" maxlength="20" placeholder="05X-XXXXXXX"')}${fld('אימייל','em','','email','dir="ltr" maxlength="120"')}<button class="btn w">הוסף לקוח</button></form>
 <div class="card"><h3>הלקוחות שלי</h3><label class="f"><input data-i="spQ" placeholder="🔍 חיפוש לפי שם, טלפון או אימייל" value="${esc(D.q)}"></label>
 <div id="sp-cl">${rows||`<div class="empty">${custs().length?'לא נמצאו לקוחות.':'עדיין אין לקוחות. הוסף את הלקוח הראשון למעלה.'}</div>`}</div></div>`}
INP.spQ=el=>{D.q=el.value;const pos=el.selectionStart;rerender();const n=document.querySelector('[data-i=spQ]');if(n){n.focus();try{n.setSelectionRange(pos,pos)}catch(e){}}};
FRM.spCustAdd=async form=>{const f=fd(form),n=String(f.n||'').trim();if(!n)return toast('יש להזין שם לקוח');
 const r=await API.cust({n,ph:String(f.ph||'').trim(),em:String(f.em||'').trim()});
 if(!r.ok)return toast('הלקוח לא נשמר: '+r.msg);await load(1);toast('הלקוח "'+n+'" נוסף');rerender()};
ACT.spCustEd=el=>{const c=cust(el.dataset.id);if(!c)return;
 dlg(`<h3>עריכת לקוח</h3><form data-f="spCustSave"><input type="hidden" name="id" value="${esc(c.id)}">${fld('שם','n',c.n,'text','required maxlength="80"')}${fld('טלפון','ph',c.ph,'tel','dir="ltr" maxlength="20"')}${fld('אימייל','em',c.em,'email','dir="ltr" maxlength="120"')}
 <label class="sp-cb"><input type="checkbox" name="noMail" value="1"${c.noMail?' checked':''}><span>לא לשלוח ללקוח מיילים</span></label><button class="btn w">שמור</button></form>
 ${mgr()?`<button class="btn r w" style="margin-top:8px" data-a="spCustOff" data-id="${esc(c.id)}">הסתר לקוח</button>`:''}`)};
FRM.spCustSave=async form=>{const f=fd(form);if(!ID.test(f.id||''))return;const n=String(f.n||'').trim();if(!n)return toast('יש להזין שם');
 const r=await API.cust({id:f.id,n,ph:String(f.ph||'').trim(),em:String(f.em||'').trim(),noMail:f.noMail==='1'});
 if(!r.ok)return toast('השמירה נכשלה: '+r.msg);closeDlg();await load(1);toast('נשמר');rerender()};
ACT.spCustOff=el=>{const id=el.dataset.id;if(packsL().some(p=>p.c===id))return toast('לא ניתן להסתיר לקוח שיש לו חבילות');
 ask('להסתיר את הלקוח? הנתונים נשמרים בענן.',async()=>{const r=await API.cust({id,off:true});closeDlg();if(!r.ok)return toast('הפעולה נכשלה: '+r.msg);await load(1);toast('הלקוח הוסתר');rerender()},'הסתר')};
ACT.spSellFor=el=>{D.sel.cust=el.dataset.id;D.tab='packs';rerender();window.scrollTo(0,0)};
ACT.spRep=el=>{D.sel.rep=el.dataset.id;D.tab='rep';rerender();window.scrollTo(0,0)};

/* חבילות */
function vPacks(){const T=types(),co=custs().map(c=>`<option value="${esc(c.id)}"${D.sel.cust===c.id?' selected':''}>${esc(c.n)}</option>`).join('');
 const po=Object.entries(T).map(([k,v])=>`<option value="${esc(k)}">${esc(v.n)} – ${ms(v.price)} + מע״מ</option>`).join('');
 const sell=custs().length&&po?`<form class="card" data-f="spSell2"><h3>🛒 מכירת חבילה</h3><label class="f"><span>לקוח</span><select name="c">${co}</select></label>
  <label class="f"><span>חבילה</span><select name="t" id="sp-st" data-c="spSellInfo">${po}</select></label>${fld('תאריך רכישה','d',today(),'date','required')}<div class="sp-pv" id="sp-si"></div><button class="btn w" style="margin-top:8px">מכור חבילה</button></form>`
  :'<div class="card empty">כדי למכור חבילה צריך לקוח וסוג חבילה.</div>';
 const cards=packsL().sort((a,b)=>a.exp<b.exp?-1:1).map(p=>{const[s,c]=pkStatus(p),P=T[p.t]||{},pct=Math.max(0,Math.min(100,p.price?p.bal/p.price*100:0)),cu=cust(p.c)||{};
  return`<div class="sp-pc" style="--c:${esc(colOf(P))}"><div class="sp-row" style="border:0;padding:0"><div class="m"><b>${esc(cu.n||'?')}</b><small>${esc(P.n||'?')}</small></div><span class="tag ${c}">${s}</span></div>
  <div class="big">${m(p.bal)}</div><div class="sp-bar"><i style="width:${pct}%;background:${esc(colOf(P))}"></i></div>
  <small class="note">מתוך ${m(p.price)} · תוקף עד ${esc(p.exp)} (${dl(p.exp)} ימים)</small>
  <div class="sp-acts">${links(cu,stmt(p))}<button class="btn g" data-a="spRep" data-id="${esc(p.c)}">📄 דו״ח</button>${mgr()?`<button class="btn g" data-a="spAdjDlg" data-id="${esc(p.id)}">תיקון יתרה</button>`:''}</div></div>`}).join('');
 return renewList()+sell+cards}
FRM.spSell2=form=>{sellFlow(fd(form))};
ACT.spAdjDlg=el=>{const p=pack(el.dataset.id);if(!p||!mgr())return;
 dlg(`<h3>תיקון יתרה – ${esc((cust(p.c)||{}).n||'')}</h3><p class="note">יתרה נוכחית ${m(p.bal)}. הפעולה נרשמת ביומן.</p><form data-f="spAdj"><input type="hidden" name="p" value="${esc(p.id)}">
 ${fld('יתרה חדשה (₪)','bal',(p.bal/100).toFixed(2),'text','inputmode="decimal" dir="ltr" required')}${fld('סיבה','note','','text','required maxlength="120"')}<button class="btn w">שמור</button></form>`)};
FRM.spAdj=async form=>{const f=fd(form),v=num(f.bal);if(!ID.test(f.p||''))return;if(v==null||isNaN(v)||v<0)return toast('יתרה לא תקינה');if(!String(f.note||'').trim())return toast('חסרה סיבה');
 const r=await API.adj({p:f.p,bal:ag(v),note:String(f.note).trim()});if(!r.ok)return toast('התיקון נכשל: '+r.msg);closeDlg();await load(1);toast('היתרה עודכנה');rerender()};
function renewList(){const L=packsL().filter(low);if(!L.length)return'';
 return`<div class="card" style="border-top:5px solid var(--bad)"><h3>🔔 חבילות עם יתרה של 10% ומטה – הצעת חידוש</h3>`+L.map(p=>{const c=cust(p.c)||{};
  return`<div class="sp-row"><div class="m"><b>${esc(c.n||'?')}</b><small>${esc(tn(p.t))} · ${m(p.bal)} מתוך ${m(p.price)}</small><div class="sp-acts">${links(c,renewMsg(p))}</div></div></div>`}).join('')+'</div>'}

/* הדפסה חדשה */
const optP=(q,selId)=>{const t=(q||'').trim().toLowerCase();return packsL().filter(live).filter(p=>{const c=cust(p.c)||{};return !t||(c.n+' '+c.ph+' '+c.em).toLowerCase().includes(t)})
 .map(p=>`<option value="${esc(p.id)}"${p.id===selId?' selected':''}>${esc((cust(p.c)||{}).n||'?')} · ${esc(tn(p.t))} · יתרה ${m(p.bal)}</option>`).join('')};
const actOpts=t=>'<option value="">הדפסה רגילה (A4 / A3)</option>'+items().filter(i=>!i.pk||i.pk===t).map(i=>`<option value="${esc(i.id)}">📦 ${esc(i.n)} – ${ms(i.price)}${i.mode==='unit'?' ליחידה':' לדף'}</option>`).join('');
const itemOpts=t=>items().filter(i=>!i.pk||i.pk===t).map(i=>`<option value="${esc(i.id)}">${esc(i.n)} – ${ms(i.price)}${i.mode==='unit'?' ליח׳':' לדף'}</option>`).join('');
function lastCard(){const l=D.sel.lastReq&&lg().find(x=>x.reqId===D.sel.lastReq&&!x.void);if(!l)return'';const p=pack(l.p),c=p&&cust(p.c);if(!c)return'';
 return`<div class="card" style="border-top:5px solid var(--inc)"><h3>✅ נרשם – שלח הודעה ללקוח</h3><div class="sp-acts">${links(c,useMsg(l))}</div></div>`}
function vPrint(){const act=packsL().filter(live);
 if(!act.length)return'<div class="card empty">אין חבילות זמינות להדפסה. מכור חבילה ללקוח קודם.</div>';
 const sp=D.sel.pack&&act.some(p=>p.id===D.sel.pack)?D.sel.pack:act[0].id,t0=(pack(sp)||act[0]).t;
 const pp=pack(D.sel.renew);const rn=pp&&low(pp)?`<div class="card" style="border-top:5px solid var(--bad)"><h3>⚠️ היתרה ירדה ל־10% – שלח הצעת חידוש</h3><div class="sp-acts">${links(cust(pp.c)||{},renewMsg(pp))}</div></div>`:'';
 return`${rn}${lastCard()}<form class="card" data-f="spPrint" id="sp-pf"><h3>🖨️ רישום הדפסה</h3>
 <label class="f"><span>🔍 חיפוש לקוח</span><input name="q" data-i="spPcq" placeholder="שם, טלפון או אימייל" autocomplete="off"></label>
 <label class="f"><span>חבילה</span><select name="p" data-c="spPv">${optP('',sp)}</select></label>
 <label class="f"><span>סוג פעילות</span><select name="act" data-c="spPv">${actOpts(t0)}</select></label>
 <div id="sp-pg"><label class="f"><span>גודל</span><select name="size" data-c="spPv"><option>A4</option><option>A3</option></select></label>
 <label class="f"><span>הדפסה</span><select name="mode" data-c="spPv"><option value="c">צבע</option><option value="b">שחור־לבן</option></select></label>
 <label class="f"><span>נייר</span><select name="paper" data-c="spPv"><option value="reg">רגיל</option><option value="thin">כרומו דק</option><option value="thick">כרומו עבה</option></select></label>
 <label class="f"><span>פריט נוסף</span><select name="item" data-c="spPv"><option value="">ללא</option>${itemOpts(t0)}</select></label>
 <label class="f"><span>כמות יחידות (לפריט ביחידות)</span><input name="iq" type="number" min="1" value="1" data-i="spPv"></label></div>
 <label class="f"><span id="sp-ql">כמות דפים</span><input name="qty" type="number" min="1" value="20" data-i="spPv"></label>
 ${fld('הערה (אופציונלי)','note','','text','maxlength="120"')}<div class="sp-pv" id="sp-pv"></div><button class="btn w" style="margin-top:8px">רשום הדפסה</button></form>`}
function curPrint(){const F=document.querySelector('#sp-pf');if(!F)return null;const f=fd(F),act=f.act||'';
 return{p:f.p||'',size:f.size||'A4',mode:f.mode||'c',paper:f.paper||'reg',qty:parseInt(f.qty)||0,act,item:act?'':(f.item||''),iq:parseInt(f.iq)||1,note:String(f.note||'').trim()}}
function pvUpd(){const el=document.querySelector('#sp-pv');if(!el)return;const x=curPrint();if(!x)return;
 const g=document.querySelector('#sp-pg');if(g)g.style.display=x.act?'none':'';const ql=document.querySelector('#sp-ql');if(ql)ql.textContent=x.act?'כמות':'כמות דפים';
 if(!x.p){el.textContent='';return}const c=pvCost(x),e=pvCheck(x);
 el.innerHTML=(c!=null?'עלות (הערכה): <b>'+m(c)+'</b> · יתרה אחרי: <b>'+m((pack(x.p)||{}).bal-c)+'</b>':'שילוב לא זמין בחבילה זו')+(e?`<div class="sp-er">${esc(e)}</div>`:'')+'<div class="note">החיוב הסופי מחושב בשרת.</div>'}
CHG.spPv=()=>pvUpd();INP.spPv=()=>pvUpd();
INP.spPcq=el=>{const s=document.querySelector('#sp-pf [name=p]');if(!s)return;s.innerHTML=optP(el.value,'');pvUpd()};
FRM.spPrint=async form=>{const x=curPrint();if(!x)return;const e=pvCheck(x);if(e)return toast(e);
 const was=pack(x.p),r=await API.use({p:x.p,size:x.size,mode:x.mode,paper:x.paper,qty:x.qty,act:x.act||undefined,item:x.item||undefined,iq:x.iq,note:x.note});
 if(!r.ok)return toast('ההדפסה לא נרשמה: '+r.msg);
 D.sel.pack=x.p;D.sel.lastReq=r.reqId;await load(1);const now=pack(x.p);D.sel.renew=(was&&now&&was.bal>was.price*0.1&&low(now))?x.p:null;
 const rr=r.r||{};toast('נרשם'+(rr.cost!=null?'. נוכה '+m(rr.cost)+', יתרה '+m(rr.bal!=null?rr.bal:(now||{}).bal):'')+(D.sel.renew?' · היתרה ירדה ל־10%!':''));rerender()};

/* יומן פעולות */
function vLog(){const L=lg();if(!L.length)return'<div class="card empty">אין עדיין פעולות.</div>';
 const rows=L.slice(0,300).map(l=>{const p=pack(l.p),c=p&&cust(p.c),kk=l.k==='load'?'טעינה':l.k==='adj'?'תיקון יתרה':l.k==='void'?'ביטול':'';
  return`<tr class="${l.void?'sp-void':''}"><td>${esc(ts(l.at))}</td><td>${esc((c||{}).n||'?')}</td><td>${esc(p?tn(p.t):'')}</td><td>${esc(kk||opT(l))}</td><td>${l.k==='use'&&l.size?esc(PN[l.paper]||''):'—'}</td><td class="n">${m(l.cost)}</td><td>${esc(l.note)}</td><td>${l.void?'<span class="tag t4">בוטל</span>':(l.k==='use'&&mgr()?`<button class="btn g" data-a="spVoid" data-id="${esc(l.id)}">ביטול</button>`:'')}</td></tr>`}).join('');
 return`<div class="card"><h3>יומן פעולות</h3><div class="tw"><table class="sp-h"><tr><th>זמן</th><th>לקוח</th><th>חבילה</th><th>פעולה</th><th>נייר</th><th>עלות</th><th>הערה</th><th></th></tr>${rows}</table></div>${L.length>300?'<p class="note">מוצגות 300 הפעולות האחרונות.</p>':''}</div>`}
ACT.spVoid=el=>{const id=el.dataset.id;if(!mgr()||!ID.test(id))return;
 ask('לבטל את הפעולה? הסכום יוחזר ליתרת החבילה.',async()=>{closeDlg();const r=await API.void({l:id});if(!r.ok)return toast('הביטול נכשל: '+r.msg);await load(1);toast('הפעולה בוטלה');rerender()},'בטל פעולה')};

/* דו״ח לקוח (תצוגה; PDF בשלב 7ב) */
function vRep(){const c=cust(D.sel.rep);if(!c){D.tab='cust';return vCust()}
 const ps=packsL().filter(p=>p.c===c.id),ids=new Set(ps.map(p=>p.id)),L=lg().filter(l=>ids.has(l.p));
 const ok=L.filter(l=>!l.void),used=ok.reduce((a,l)=>a+l.cost,0),bal=ps.filter(live).reduce((a,p)=>a+p.bal,0);
 const pr=ps.map(p=>`<tr><td>${esc(tn(p.t))}</td><td>${esc(p.start)}</td><td>${esc(p.exp)}</td><td class="n">${m(p.price)}</td><td class="n"><b>${m(p.bal)}</b></td><td>${pkStatus(p)[0]}</td></tr>`).join('')||'<tr><td colspan="6">אין חבילות</td></tr>';
 const lr=L.map(l=>`<tr class="${l.void?'sp-void':''}"><td>${esc(ts(l.at))}</td><td>${esc(tn((pack(l.p)||{}).t))}</td><td>${esc(l.k==='use'?opT(l):l.k)}</td><td class="n">${m(l.cost)}</td><td>${esc(l.note)}</td></tr>`).join('')||'<tr><td colspan="5">אין פעולות</td></tr>';
 return`<div class="sp-acts"><button class="btn g" data-a="spTab" data-k="cust">→ חזרה ללקוחות</button></div>
 <div class="card"><h3>דו״ח פעילות – ${esc(c.n)}</h3><p class="note">${esc(c.ph||'—')} · ${esc(c.em||'—')}</p>
 <div class="sp-sum"><div><small>יתרה בחבילות פעילות</small><b>${m(bal)}</b></div><div><small>סך הכול נוצל</small><b>${m(used)}</b></div></div>
 <div class="sp-acts">${links(c,repMsg(c))}</div></div>
 <div class="card"><h3>חבילות</h3><div class="tw"><table class="sp-h"><tr><th>חבילה</th><th>רכישה</th><th>תוקף</th><th>מחיר</th><th>יתרה</th><th>סטטוס</th></tr>${pr}</table></div></div>
 <div class="card"><h3>היסטוריה</h3><div class="tw"><table class="sp-h"><tr><th>זמן</th><th>חבילה</th><th>פעולה</th><th>עלות</th><th>הערה</th></tr>${lr}</table></div></div>`}

/* ניהול (מנהל): סוגי חבילות, מחירון, מוצרים, ייבוא */
function vTypes(){const T=types();
 const fl=(l,n,v,ph)=>fld(l,n,v==null?'':v,'text',`inputmode="decimal" dir="ltr" placeholder="${esc(ph||'')}"`);
 const rows=Object.entries(T).map(([k,P])=>`<form class="card" data-f="spType" style="border-top:5px solid ${esc(colOf(P))}"><input type="hidden" name="key" value="${esc(k)}"><input type="hidden" name="col" value="${esc(P.col||'')}">
  ${fld('אייקון','ic',icOf(k,P),'text','maxlength="4"')}${fld('שם החבילה','n',P.n,'text','required maxlength="60"')}${fl('מחיר החבילה (ללא מע״מ)','price',P.price)}${fl('מס׳ תשלומים מקסימלי','pay',P.pay)}
  ${fl('A4 צבע, ₪ לדף','c',P.c,'לא כלול')}${fl('A4 ש״ל, ₪ לדף','b',P.b,'לא כלול')}${fl('A3 צבע, ₪ לדף','a3c',P.a3c,'ריק = כפול מ־A4')}${fl('תוספת כרומו דק, ₪ לדף','thin',P.thin)}${fl('תוספת כרומו עבה, ₪ לדף','thick',P.thick)}
  <div class="sp-acts"><button class="btn">שמור</button><button type="button" class="btn r" data-a="spTypeDel" data-id="${esc(k)}">מחק סוג</button></div></form>`).join('');
 const mo=v=>`<option value="page"${v==='page'?' selected':''}>לכל דף (A3 כפול)</option><option value="unit"${v==='unit'?' selected':''}>ליחידה</option>`;
 const pkO=sel=>'<option value="">לכל החבילות</option>'+Object.entries(T).map(([k,P])=>`<option value="${esc(k)}"${sel===k?' selected':''}>${esc(P.n)}</option>`).join('');
 const irows=items().map(it=>`<form class="sp-row" data-f="spItem" style="align-items:flex-end"><input type="hidden" name="id" value="${esc(it.id)}"><div class="m">
  ${fld('שם','n',it.n,'text','required maxlength="60"')}${fl('מחיר ₪','price',it.price)}<label class="f"><span>חיוב</span><select name="mode">${mo(it.mode)}</select></label><label class="f"><span>שייך לחבילה</span><select name="pk">${pkO(it.pk||'')}</select></label>
  <div class="sp-acts"><button class="btn">שמור</button><button type="button" class="btn r" data-a="spItemDel" data-id="${esc(it.id)}">מחק</button></div></div></form>`).join('')||'<div class="empty">עדיין אין מוצרים או סוגי פעילות. הוסף את הראשון למעלה.</div>';
 return`<form class="card" data-f="spItem"><h3>🧩 מוצר או סוג פעילות חדש</h3><p class="note">A5, כרטיסי ביקור, בנרים, סריקה, למינציה ועוד. נבחרים במסך "הדפסה" ומחויבים מיתרת החבילה.</p>
 ${fld('שם','n','','text','required maxlength="60"')}${fl('מחיר ₪','price','')}<label class="f"><span>חיוב</span><select name="mode">${mo('page')}</select></label><label class="f"><span>שייך לחבילה</span><select name="pk">${pkO('')}</select></label><button class="btn w">➕ הוסף</button></form>
 <div class="card"><h3>המוצרים וסוגי הפעילות</h3>${irows}</div>
 <form class="card" data-f="spType"><h3>➕ סוג חבילה חדש</h3><input type="hidden" name="key" value="">${fld('שם','n','','text','required maxlength="60" placeholder="למשל: חבילת מודעות A4"')}${fl('מחיר (ללא מע״מ)','price','')}${fl('תשלומים','pay','10')}${fl('A4 צבע ₪','c','','ריק = לא כלול')}${fl('A4 ש״ל ₪','b','','ריק = לא כלול')}
 <button class="btn w">הוסף סוג חבילה</button><p class="note">A3 מחושב כפול מ־A4 אלא אם הוגדר מחיר A3. שינוי מחיר משפיע רק על מכירות חדשות והדפסות, לא על יתרות קיימות.</p></form>`+rows+vImport()}
FRM.spType=async form=>{const f=fd(form),n=String(f.n||'').trim();if(!n)return toast('יש להזין שם');
 const g=k=>{const v=num(f[k]);return v},isNew=!f.key,key=isNew?rid('t'):f.key;if(!ID.test(key))return;
 const v={n,price:g('price'),pay:g('pay')==null?1:Math.max(1,Math.round(g('pay'))),c:g('c'),b:g('b'),a3c:g('a3c'),thin:g('thin')==null?(isNew?0.2:0):g('thin'),thick:g('thick')==null?(isNew?0.5:0):g('thick'),ic:String(f.ic||'').trim(),col:f.col||COLS[Object.keys(types()).length%COLS.length]};
 if(Object.entries(v).some(([k,x])=>['price','pay','c','b','a3c','thin','thick'].includes(k)&&typeof x==='number'&&(isNaN(x)||x<0)))return toast('מספר לא תקין');
 if(!(v.price>0))return toast('יש להזין מחיר חבילה');if(isNew&&v.c==null&&v.b==null)return toast('יש להגדיר מחיר לצבע או לשחור־לבן');
 const r=await API.cfgType(key,v);if(!r.ok)return toast('השמירה נכשלה: '+r.msg);await load(1);toast('נשמר');rerender()};
ACT.spTypeDel=el=>{const k=el.dataset.id;if(packsL().some(p=>p.t===k))return toast('לא ניתן למחוק סוג שנמכרו ממנו חבילות');
 ask('למחוק את סוג החבילה?',async()=>{closeDlg();const r=await API.cfgTypeDel(k);if(!r.ok)return toast('המחיקה נכשלה: '+r.msg);await load(1);toast('הסוג נמחק');rerender()},'מחק')};
FRM.spItem=async form=>{const f=fd(form),n=String(f.n||'').trim(),pr=num(f.price);if(!n||pr==null||isNaN(pr)||pr<0)return toast('יש להזין שם ומחיר');
 const id=ID.test(f.id||'')?f.id:rid('i'),v={n,price:pr,mode:f.mode==='unit'?'unit':'page'};if(f.pk&&ID.test(f.pk))v.pk=f.pk;
 const r=await API.cfgItem(id,v);if(!r.ok)return toast('השמירה נכשלה: '+r.msg);await load(1);toast('נשמר');rerender()};
ACT.spItemDel=el=>{const id=el.dataset.id;ask('למחוק את המוצר?',async()=>{closeDlg();const r=await API.cfgItemDel(id);if(!r.ok)return toast('המחיקה נכשלה: '+r.msg);await load(1);toast('המוצר נמחק');rerender()},'מחק')};

/* ייבוא CSV / הדבקה (הפענוח בדפדפן, האימות והשמירה בשרת) */
function vImport(){return`<div class="card"><h3>📥 ייבוא נתונים</h3><p class="note">ייבוא לקוחות או חבילות מקובץ CSV (בשמירה מאקסל: "CSV UTF-8") או הדבקה מאקסל. השורה הראשונה יכולה להיות כותרות.</p>
 <label class="f"><span>מה לייבא</span><select id="sp-impm"><option value="c">לקוחות (שם, טלפון, אימייל)</option><option value="p">חבילות (שם לקוח, סוג חבילה, תאריך רכישה, יתרה)</option></select></label>
 <label class="f"><span>קובץ CSV</span><input type="file" id="sp-impf" accept=".csv,.tsv,.txt"></label>
 <label class="f"><span>או הדבק שורות מאקסל</span><textarea id="sp-impt" rows="5" style="width:100%"></textarea></label>
 <button class="btn w" data-a="spImp">ייבא</button>${D.sel.impres?`<div class="sp-pv">${D.sel.impres}</div>`:''}
 <p class="note">בחבילות: סוג החבילה נקבע לפי השם. תאריך בפורמט 31/12/2026 או 2026-12-31. יתרה ריקה = יתרה מלאה.</p></div>`}
function parseTable(txt){txt=String(txt||'').replace(/^﻿/,'');
 const first=(txt.split(/\r?\n/).find(l=>l.trim())||''),delim=first.includes('\t')?'\t':((first.split(';').length>first.split(',').length)?';':',');
 const rows=[];let row=[],cur2='',inq=false;
 for(let i=0;i<txt.length;i++){const ch=txt[i];
  if(inq){if(ch==='"'){if(txt[i+1]==='"'){cur2+='"';i++}else inq=false}else cur2+=ch}
  else if(ch==='"'&&cur2==='')inq=true;else if(ch===delim){row.push(cur2);cur2=''}
  else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&txt[i+1]==='\n')i++;row.push(cur2);cur2='';rows.push(row);row=[]}else cur2+=ch}
 if(cur2!==''||row.length){row.push(cur2);rows.push(row)}
 return rows.map(r=>r.map(c=>c.trim())).filter(r=>r.some(c=>c!==''))}
ACT.spImp=async()=>{if(!mgr())return;const md=document.querySelector('#sp-impm').value==='p'?'p':'c',fl=document.querySelector('#sp-impf'),ta=document.querySelector('#sp-impt');
 let txt=ta.value;try{if(!txt.trim()&&fl.files&&fl.files[0])txt=await fl.files[0].text()}catch(e){return toast('קריאת הקובץ נכשלה')}
 let rows=parseTable(txt);if(rows.length&&/שם|לקוח|name|customer/i.test(rows[0][0]||'')&&!/^\d/.test(rows[0][0]))rows=rows.slice(1);
 if(!rows.length)return toast('אין שורות לייבוא');if(rows.length>2000)return toast('יותר מ־2000 שורות – פצלו לקבצים');
 const r=await API.imp({mode:md,rows});if(!r.ok)return toast('הייבוא נכשל: '+r.msg);
 const o=r.r||{};D.sel.impres=esc('נוספו '+(o.added||0)+', דולגו '+(o.skipped||0)+(o.made?', נוצרו לקוחות '+o.made:'')+((o.err&&o.err.length)?'. שגיאות: '+o.err.slice(0,10).join(' | '):''));
 await load(1);toast('הייבוא הסתיים');rerender()};

/* ---------- כניסה ויצוא ---------- */
const opt=()=>`<button class="opt" data-a="go" data-v="sp"><span>ספיישל פרינט<small>לקוחות, חבילות, הדפסות ויומן</small></span>${ico('chev')}</button>`;
window.SP={on,feat,mgr,api:API,names:SPN,load,menuHtml:opt,st:()=>D,reset:()=>{D=fresh()},preview:{cost:pvCost,check:pvCheck},parseTable};
window.addEventListener('online',()=>{try{D.off=0;if(on()&&isBk())load(1)}catch(e){}});
document.addEventListener('visibilitychange',()=>{try{if(!document.hidden&&on()&&isBk())load(1)}catch(e){}});
})();
