/* RC-Q (23.12.2026, בקשת בעל העסק): קבלה (arReceipt) וזיכוי (arCredit) גם בלי אינטרנט. נטען אחרי ar-inv.js.
   - בלי חיבור: הבקשה נשמרת במכשיר (lp-rcq|עסק|משתמש; צילום האסמכתא ב-IndexedDB) ומוצגת בכרטיס הלקוח, בהזמנות ובבית. המספר והתאריך נקבעים בשרת ברגע השליחה.
   - כשהחיבור חוזר (online / חזרה לאפליקציה / כל 15 שניות) – לפי הסדר: העלאת האסמכתא ואז הפקה. reqId קבוע, ולכן ניסיון חוזר לא מפיק פעמיים (arcfg/req_* בשרת).
   - השרת בודק הכול שוב. סירב (החשבונית כבר נסגרה, זוכתה…) – הפריט מחכה להחלטה, והבאים של אותו לקוח מחכים אחריו.
   - זיכוי עם החזר כסף: אם היתרה הפתוחה של החשבונית שונה ממה שהמכשיר הציג – סכום ההחזר היה משתנה, ולכן שואלים לפני ההפקה.
   - ardx: עותק תצוגה של המסמכים האחרונים והפתוחים (dev-cache לא שומר ardoc בכוונה – ar-inc כותב ממנו ליומן; העותק כאן לא מגיע לשם). */
(function(){
'use strict';
if(!window.__arInv||!window.__arDocs||typeof window.fnCall!=='function')return;
const AI=window.__arInv,AD=window.__arDocs,R=AD.R;
const off=()=>typeof navigator!=='undefined'&&navigator.onLine===false;
const KEY=()=>{try{return SY&&SY.uid?'lp-rcq|'+(SY.bizId||'')+'|'+SY.uid:''}catch(e){return ''}};
const all=()=>{try{const k=KEY(),a=k?JSON.parse(localStorage.getItem(k)||'[]'):[];return Array.isArray(a)?a:[]}catch(e){return[]}};
const wr=a=>{const k=KEY();if(!k)throw new Error('אין משתמש מחובר');if(a.length)localStorage.setItem(k,JSON.stringify(a));else localStorage.removeItem(k)};
const get=id=>all().find(x=>x.id===id);
const upd=it=>{try{wr(all().map(x=>x.id===it.id?it:x))}catch(e){}};
const fdel=async k=>{if(!k)return;try{const d=await idb();await new Promise(z=>{const t=d.transaction('f','readwrite');t.objectStore('f').delete(k);t.oncomplete=z;t.onerror=z})}catch(e){}};
const drop=it=>{try{wr(all().filter(x=>x.id!==it.id))}catch(e){}fdel(it.pf)};
const NM={rc:'קבלה',cr:'זיכוי'};
const ag=a=>ils((a||0)/100);
let CUR='';
/* o: { k, d (מה שנשלח לשרת), cust, nm (שם הלקוח), amt (אגורות), no (מספר החשבונית), open }; du = האסמכתא */
async function add(o,du){const id=o.d.reqId;if(get(id))return;const it=Object.assign({},o,{id,at:Date.now()});if(du){it.pf='rcq:'+id;await fput(it.pf,du)}
 try{wr(all().concat(it))}catch(e){fdel(it.pf);throw new Error('אין מקום לשמור במכשיר – הפעולה לא נשמרה')}
 if(!off())setTimeout(flush,1500)}
const call=(n,d)=>{if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const no=(m,w)=>Object.assign(new Error(m),{stop:1,w});
async function one(it){
 if(it.pf&&!it.d.proofId){const v=await fget(it.pf);if(!v)throw no('צילום האסמכתא לא נמצא במכשיר. מחקו ורשמו שוב');it.d.proofId=await AI.proofSend(v);upd(it)}
 if(it.k==='cr'&&it.d.refund&&!it.go&&typeof it.open==='number'){const x=await AI.doc1(it.d.inv);if(!x)throw no('החשבונית לא נמצאה');
  if((x.open||0)!==it.open&&!(await sent(it)))throw no('מצב התשלום של החשבונית השתנה בינתיים (פתוח לתשלום '+ag(x.open)+', ובמכשיר היה '+ag(it.open)+'), ולכן סכום ההחזר עשוי להיות שונה. הזיכוי עוד לא הופק','go')}
 return call(it.k==='rc'?'arReceipt':'arCredit',it.d)}
/* התשובה של ניסיון קודם אבדה? המסמך עצמו שומר את מזהה הבקשה (req) */
async function sent(it){try{return (await AI.runQ('ardoc',['ref','EQUAL',{stringValue:it.d.inv}],300)).some(x=>x.req===it.id)}catch(e){if(e&&e.offline)throw e;return false}}
let FP=null;
function flush(){if(FP)return FP;if(off()||!KEY()||SY.mg||document.hidden||!all().some(x=>!x.err))return Promise.resolve(0);
 FP=run().catch(()=>0).then(n=>{FP=null;return n});return FP}
async function run(){const key=KEY(),bad=new Set();let n=0,chg=0;
 for(const x of all()){if(KEY()!==key)break;const it=get(x.id);if(!it)continue;const g=it.cust||it.d.inv;if(it.err)bad.add(g);if(bad.has(g))continue;CUR=it.id;
  try{const r=await one(it);if(KEY()!==key)break;drop(it);n++;
   toast(it.k==='rc'?`קבלה #${r.no} הופקה${r.draft?' (טיוטה)':''} · ${it.nm||''}${r.left>0?' · זכות '+ag(r.left):''}`:`זיכוי #${r.no} הופק${r.draft?' (טיוטה)':''} · ${it.nm||''}${r.rs?' · הוחזר למלאי':''}`)}
  catch(e){if(KEY()!==key)break;if(e&&e.offline)break;bad.add(g);it.tr=(it.tr||0)+1;const rs=e&&(e.details&&e.details.reason||e.reason);it.why=e&&e.message||'השליחה נכשלה';
   if(e.stop||rs||it.tr>=6){it.err=it.why;it.fx=e.w||(it.k==='rc'&&rs==='bad-alloc'&&it.d.alloc?'free':it.k==='cr'&&rs==='nothing-paid'?'cr':'');chg=1}upd(it)}
  finally{CUR=''}}
 if(n){AI.fresh();try{if(window.__oc)window.__oc.at=0;if(window.__oxLoad&&/^(ox|oc)/.test(cur().v))await window.__oxLoad(true)}catch(e){}pool(1)}
 if(n||chg)redraw();return n}
const redraw=()=>{try{const a=document.activeElement;if((a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))||document.querySelector('#dlg[open]'))return;if(/^(ox|oc|home)/.test(cur().v))rerender()}catch(e){}};

/* ---------- עותק תצוגה של המסמכים, לשימוש בלי חיבור ---------- */
const PL={k:'',L:null,t:0,b:0};
const FLD=['id','t','ser','no','d','due','dueX','cust','custSnap','lines','vm','rate','net','vat','gross','open','st','draft','disc','k','ot','ref','li','rf','pay','void','at','proof'];
const slim=x=>{const o={};for(const f of FLD)if(x[f]!==undefined)o[f]=x[f];if(Array.isArray(o.lines))o.lines=o.lines.map(l=>({n:l.n,q:l.q,p:l.p}));return o};
function save(){let L=PL.L.slice().sort((a,b)=>((b.open>0)-(a.open>0))||(b.at||0)-(a.at||0));while(L.length>1&&JSON.stringify(L).length>2.4e6)L=L.slice(0,Math.floor(L.length*.7));PL.L=L;DC.sput('ardx',{L,t:PL.t})}
async function read(){const k=KEY();if(PL.k===k&&PL.L)return PL.L;PL.k=k;PL.L=null;PL.t=0;
 await new Promise(z=>{const t=setTimeout(z,2000);DC.sfill('ardx',v=>{if(PL.k===k&&!PL.L&&v&&Array.isArray(v.L)){PL.L=v.L;PL.t=+v.t||0}clearTimeout(t);z()},1);DC.swait('ardx').then(()=>{clearTimeout(t);z()})});
 return PL.L||[]}
/* מסמכים שנטענו עכשיו מהשרת (לקוח אחד) – מתעדכנים גם בעותק */
async function keep(cid,L){try{const k=KEY(),P=await read();if(KEY()!==k)return;const h=new Set(L.map(x=>x.id));PL.L=P.filter(x=>x.cust!==cid&&!h.has(x.id)).concat(L.map(slim));save()}catch(e){}}
const HR6=6*36e5;
async function pool(force){if(PL.b||off()||!(R.cfg&&R.cfg.on)||SY.mg)return;PL.b=1;
 try{const k=KEY();await read();if(!force&&Date.now()-PL.t<HR6)return;
  const q=async s=>((await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:Object.assign({from:[{collectionId:'ardoc'}]},s)})}))||[]).filter(x=>x.document).map(x=>AI.dec(x.document));
  const [a,b]=await Promise.all([q({orderBy:[{field:{fieldPath:'at'},direction:'DESCENDING'}],limit:300}),q({where:{fieldFilter:{field:{fieldPath:'open'},op:'GREATER_THAN',value:{integerValue:'0'}}},limit:500})]);
  if(KEY()!==k)return;const M=new Map((PL.L||[]).filter(x=>!(x.open>0)).map(x=>[x.id,x]));a.concat(b).forEach(x=>M.set(x.id,slim(x)));PL.L=[...M.values()];PL.t=Date.now();save()}catch(e){}finally{PL.b=0}}
const tick=()=>{try{if(document.hidden||off()||!SY.uid||SY.mg)return;flush();if(PL.t&&PL.k===KEY()&&Date.now()-PL.t<HR6)return;if(window.__ox&&window.__ox.L&&!window.__ox.sc&&AI.on()){if(R.cfg===undefined)AD.cfgL();else pool()}}catch(e){}};
setInterval(tick,15000);
window.addEventListener('online',()=>setTimeout(()=>{AI.fresh(1);redraw();tick()},400));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(tick,400)});

/* ---------- תצוגה ---------- */
const btn=(a,t,id,g)=>`<button type="button" class="btn${g?' g':''} s grow" data-a="${a}" data-id="${esc(id)}">${t}</button>`;
const ttl=x=>NM[x.k]+(x.amt?' '+ag(x.amt):'')+(x.nm?' · '+esc(x.nm):'')+(x.k==='cr'&&x.no?' · חשבונית #'+esc(x.no):'');
function card(f){const L=all().filter(f||(()=>true));if(!L.length)return'';
 return `<div class="card rcqbar" role="status" style="border-color:var(--acc);margin-bottom:10px"><b>${L.some(x=>x.err)?'קבלות וזיכויים – צריך החלטה':'קבלות וזיכויים שממתינים לחיבור'}</b>${L.map(x=>`<p class="note" style="margin:6px 0 0"><b>${ttl(x)}</b>${x.err?`<br><span style="color:var(--bad)">לא הופק: ${esc(x.err)}</span>`:''}</p><div class="row" style="margin-top:6px;flex-wrap:wrap">${x.err?(x.fx==='free'?btn('rcqFree','להפיק בלי לבחור חשבוניות',x.id):x.fx==='cr'?btn('rcqCr','להפיק כיתרת זכות, בלי החזר',x.id):btn('rcqRe',x.fx==='go'?'להפיק בכל זאת':'נסה שוב',x.id)):''}${btn('rcqRm','מחיקה מהמכשיר',x.id,1)}</div>`).join('')}
 ${L.some(x=>!x.err)?'<p class="note" style="margin:8px 0 0">יופק לבד כשיהיה חיבור והאפליקציה פתוחה. המספר והתאריך ייקבעו אז.</p>':''}</div>`}
const go1=(el,f)=>{const x=get(el.dataset.id);if(!x)return rerender();f(x);delete x.err;delete x.fx;x.tr=0;upd(x);rerender();if(off())return toast('אין חיבור – יופק כשהחיבור יחזור');flush().then(redraw)};
ACT.rcqRe=el=>go1(el,x=>{if(x.fx==='go')x.go=1});
ACT.rcqFree=el=>go1(el,x=>{delete x.d.alloc});
ACT.rcqCr=el=>go1(el,x=>{delete x.d.refund});
ACT.rcqRm=el=>{const x=get(el.dataset.id);if(!x)return;ask(`למחוק מהמכשיר ${x.k==='rc'?'את הקבלה':'את הזיכוי'}${x.amt?' ('+ag(x.amt)+')':''}? ${x.k==='rc'?'התשלום לא יירשם.':'הזיכוי לא יופק.'}`,()=>{if(CUR===x.id)return toast('נשלח עכשיו – נסו שוב בעוד רגע');drop(x);rerender()},'כן, מחק')};
function wrap(){
 {const f=V.ocCard;if(f)V.ocCard=function(id){const r=f.apply(this,arguments);try{const h=card(x=>x.cust===id);if(h&&r&&r.h)r.h=h+r.h}catch(e){}return r}}
 {const f=V.oxOrd;if(f)V.oxOrd=function(id){const r=f.apply(this,arguments);try{const o=(window.__ox.L||[]).find(x=>x.id===id),h=o&&o.inv&&card(x=>x.k==='cr'&&x.d.inv===o.inv.id);if(h&&r&&r.h)r.h=h+r.h}catch(e){}return r}}
 {const f=V.ox;if(f)V.ox=function(){const r=f.apply(this,arguments);try{const h=card();if(h&&r&&r.h)r.h=h+r.h}catch(e){}return r}}
 if(window.LPS&&LPS.card){const c=LPS.card;LPS.card=()=>c()+card()}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wrap);else setTimeout(wrap,0);
/* כמה כבר מחכה לכל חשבונית (קבלות עם בחירת חשבוניות) */
const paidOf=inv=>all().filter(x=>x.k==='rc').reduce((s,x)=>s+((x.d.alloc||[]).filter(a=>a.inv===inv).reduce((t,a)=>t+Math.round(a.amt*100),0)),0);
window.RCQ={off,add,flush,n:()=>all().length,all,card,docs:read,at:()=>PL.t,keep,pool,paidOf,cr:inv=>all().some(x=>x.k==='cr'&&x.d.inv===inv)};
})();
