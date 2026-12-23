/* OX-OFFLINE (22.12.2026, בקשת בעל העסק): הזמנות עובדות גם בלי אינטרנט. קובץ עצמאי, נטען לפני orders-staff.js (עוטף את fnCall הבסיסי).
   - בלי חיבור: הזמנה חדשה (וגם לקוח חדש שלה), עריכת פריטים, שינוי סטטוס, ליקוט ו"הלקוח אישר" נשמרים בתור במכשיר (lp-oxq|עסק|משתמש) ומוצגים מיד על ההזמנה (ovl).
   - כשהחיבור חוזר (online / חזרה לאפליקציה / כל 15 שניות) – flush שולח לפי הסדר. כישלון של פעולה עוצר רק את ההזמנה שלה.
   - לא דורסים אף אחד: לפני שליחה קוראים את ההזמנה מהשרת ומשווים למה שהעובד ראה (op.b פריטים, op.st סטטוס). השתנתה – הפעולה מחכה להחלטה בכרטיס ההזמנה.
     updateOrder נשלח עם ver, orderPick עם upd (השרת בודק שוב). ניסיון חוזר לא מכפיל: createOrder ו-orderPick לפי reqId, השאר – בדיקה אם השינוי כבר שם.
   - מחיר שלא הוקלד ביד בהזמנה/הוספה בלי חיבור לא נשלח – השרת קובע (מחיר קבוע ללקוח, סיטונאי, מבצע), ובמסך מוצג "משוער".
   - 22.12.2026: גם ביטול הזמנה, הפקת חשבונית (המספר והתאריך נקבעים בשרת ברגע השליחה), "טופל" ללקוח עסקי (orderFin: תצוגה מקדימה והפקה, רק אם הסכום כמו שהעובד ראה)
     והסתרת מוצר (prodOn).
   - 23.12.2026: גם "סמן שולם" ידני (מזומן, העברה, טלפון, אחר) – השרת מפיק את הקבלה / חשבונית מס קבלה בשליחה; עם אסמכתא (OXQ.paid) הצילום נשמר ב-IndexedDB (op.pf).
     קבלה מכרטיס הלקוח וזיכוי – rc-q.js.
   - לא נכנסים לתור: תשלום בקישור (method link) וחיוב מול מסגרת (amt) – רק עם חיבור. פרטי כרטיס אשראי לעולם לא נשמרים כאן. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined'||typeof window.fnCall!=='function')return;
const base=window.fnCall;
const QN={createOrder:1,updateOrder:1,setOrderStatus:1,orderPick:1,orderPickOk:1,saveCust:1,cancelOrder:1,arIssue:1,orderFin:1,prodOn:1,markOrderPaid:1};
const TMO=25000,TICK=15000;
const O=()=>window.__ox||{};
const n3=x=>Math.round(x*1000)/1000,r2=x=>Math.round((x+Number.EPSILON)*100)/100;
const cl=x=>JSON.parse(JSON.stringify(x));
const off=()=>typeof navigator!=='undefined'&&navigator.onLine===false;
const offE=()=>{const e=new Error('אין חיבור לאינטרנט');e.offline=true;return e};
const QK=()=>{try{return SY&&SY.uid?'lp-oxq|'+(SY.bizId||'')+'|'+SY.uid:''}catch(e){return ''}};
/* Q.L = הפעולות לפי סדר; Q.m = לקוח זמני → המזהה שקיבל בשרת */
const Q={k:null,L:[],m:{},fl:0,cur:null,n:0};
function ld(){const k=QK();if(Q.k===k)return;Q.k=k;Q.L=[];Q.m={};if(!k)return;try{const v=JSON.parse(localStorage.getItem(k)||'null');if(v&&Array.isArray(v.L)){Q.L=v.L;Q.m=v.m||{}}}catch(e){}}
function sv(){if(!Q.k)return true;try{if(!Q.L.length&&!Object.keys(Q.m).length)localStorage.removeItem(Q.k);else localStorage.setItem(Q.k,JSON.stringify({L:Q.L,m:Q.m}));return true}catch(e){return false}}
const oidOf=(n,d)=>n==='createOrder'?'o'+d.reqId:n==='saveCust'?'':n==='arIssue'?String(d.ord||''):n==='prodOn'?'prod:'+d.id:String(d.id||'');
const ofO=id=>{ld();return Q.L.filter(x=>x.o===id)};
const pend=id=>ofO(id).length>0;
const isTmp=id=>typeof id==='string'&&/^tmpq/.test(id);
const srv=id=>(O().L0||[]).find(x=>x.id===id);
const prod=id=>(O().P||[]).find(p=>p.id===id);
const prP=(p,br)=>{const v=p&&p.bp&&typeof p.bp==='object'?p.bp[br]:undefined;return typeof v==='number'?v:(+(p&&p.price)||0)};
const snap=L=>(L||[]).map(x=>({k:x.pid||'n:'+(x.n||''),q:n3(+x.qty||0),p:x.price==null?null:Math.round(x.price*100),l:x.nc===true?1:0}));
/* אותם פריטים? מחיר חסר (null) מתאים לכל מחיר */
const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>x.k===b[i].k&&x.q===b[i].q&&(x.l||0)===(b[i].l||0)/* ללא קרטון */&&(x.p==null||b[i].p==null||x.p===b[i].p));

/* ---------- מה מוצג: השינויים שבתור מעל ההזמנות מהשרת ---------- */
function mkItems(op,o,ws){const old=o&&o.items||[],br=o&&o.br,used=new Set();
 return(op.d.items||[]).map((x,i)=>{const mt=(y,k)=>!used.has(k)&&(x.pid?y.pid===x.pid:!y.pid&&y.n===x.n);let j=old.findIndex((y,k)=>mt(y,k)&&(y.nc===true)===(x.nc===true));if(j<0)j=old.findIndex(mt);const y=j>=0?old[j]:null;if(j>=0)used.add(j);const p=x.pid?prod(x.pid):null;
  const it=Object.assign({},y||{},x);it.n=x.n||(y&&y.n)||(p&&p.name)||'מוצר';
  if(x.price==null){it.price=op.est&&typeof op.est[i]==='number'?op.est[i]:y&&y.price!=null?y.price:prP(p,br);it.np=1}else delete it.np;
  if(!x.dk){delete it.dk;delete it.lp;delete it.dp}
  if(it.nc!==true)delete it.nc;else delete it.ct;/* 22.12.2026: לקוח סיטונאי – קרטון סגור בכל מוצר, אלא אם נבחר "ללא קרטון" */if(ws&&!it.nc&&!it.ct&&!it.adj&&p&&Number.isInteger(p.ct)&&p.ct>=2&&Number.isInteger(n3(x.qty/p.ct)))it.ct=p.ct;return it})}
function sums(o){const t=r2(o.items.reduce((s,x)=>s+Math.round(x.qty*x.price*100),0)/100);o.total=t;
 if(o.vm&&window.ArCalc){const v=typeof o.vr==='number'?o.vr:(O().cfg&&typeof O().cfg.vat==='number'?O().cfg.vat:ArCalc.VAT0),s=ArCalc.totals(t,o.vm,v,o.disc);Object.assign(o,{gross:s.gross,net:s.net,vat:s.vat,vr:v})}return o}
function apply(o,op){const d=op.d;
 if(op.n==='createOrder'){const c=Object.assign({},d.cust);c.addr=c.addr||[c.st,c.city,c.fl&&'קומה '+c.fl,c.apt&&'דירה '+c.apt].filter(Boolean).join(', ');if(c.ship)c.ship=Object.assign({},c.ship,{addr:c.ship.addr||[c.ship.st,c.ship.city].filter(Boolean).join(', ')});
  const x={id:op.o,no:'טרם נשלחה',loc:1,status:'new',at:op.t,upd:op.t,br:d.br||'_',cust:c,custId:d.custId||'',note:d.note||'',vm:op.ws?'ex':'inc',src:'staff',byName:''};if(d.disc)x.disc=d.disc;x.items=mkItems(op,x,op.ws);return sums(x)}
 if(!o)return o;const x=Object.assign({},o);
 if(op.n==='updateOrder'){if(d.items){x.items=mkItems(op,o,o.vm==='ex'&&!!o.custId);sums(x)}if(d.cust)x.cust=Object.assign({},o.cust,d.cust);if(d.note!==undefined)x.note=d.note}
 else if(op.n==='setOrderStatus')x.status=d.status;
 else if(op.n==='orderPick'){const chg=d.l.some(m=>['rm','rep','part'].includes(m.act));x.pk={st:chg?'chg':'ok',rq:d.reqId,at:op.t,sum:{it:cl(o.items||[]),t:o.total,g:o.gross},l:d.l.map(m=>m.act==='rep'?Object.assign({},m,{rep:{pid:m.pid,n:(prod(m.pid)||{}).name||''}}):m)}}
 else if(op.n==='cancelOrder'){x.status='cancel';x.cancel={at:op.t,reason:d.reason}}
 else if(op.n==='markOrderPaid'){x.status=o.shp?'done':'paid';x.paid={method:d.method,last4:d.last4,conf:d.conf,at:op.t,amt:o.gross!=null&&o.vm?o.gross:o.total}}
 else if(op.n==='orderPickOk')x.pk=Object.assign({},o.pk,{st:'ok',okAt:op.t});
 return x}
function ovl(L){ld();if(!Array.isArray(L)||!Q.L.some(x=>x.o))return L;const M=new Map(L.map(o=>[o.id,o])),nw=[];
 for(const op of Q.L){if(!op.o)continue;let o=M.get(op.o);if(op.n==='createOrder'){if(o)continue;o=apply(null,op);nw.unshift(op.o)}else o=apply(o,op);if(o){o.oq=1;M.set(op.o,o)}}
 return nw.map(id=>M.get(id)).concat(L.map(o=>M.get(o.id)))}
/* מוצרים שהוסתרו / הוחזרו ועוד לא נשלחו */
function prods(){ld();const X=O(),T=Q.L.filter(x=>x.n==='prodOn');if(!T.length||!X.P)return;const M=new Map(T.map(x=>[x.d.id,x.d.on]));if(X.P.some(p=>M.has(p.id)&&(p.on!==false)!==M.get(p.id))){X.P=X.P.map(p=>M.has(p.id)?Object.assign({},p,{on:M.get(p.id)}):p);X.sm=null}}
function show(){prods();const X=O();if(X.L){if(!X.L0)X.L0=X.L;X.L=ovl(X.L0)}}
const redraw=()=>{try{const v=cur().v,a=document.activeElement;if(!/^ox/.test(v)||(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.closest('#main')))return;rerender()}catch(e){}};
/* לקוח חדש שנשמר במכשיר – מופיע בחיפוש הלקוחות עד שהשרת נותן לו מזהה */
function custs(){try{ld();const C=window.__oc;if(!C)return;const T=Q.L.filter(x=>x.n==='saveCust'&&x.tmp);if(!T.length)return;C.L=C.L||[];const b=window.__obBiz&&window.__obBiz.B;
 T.forEach(x=>{const c=Object.assign({},x.d.cust,{id:x.tmp,name:x.d.cust.name||[x.d.cust.fn,x.d.cust.ln].filter(Boolean).join(' ')});if(!C.L.some(y=>y.id===x.tmp))C.L.push(c);if(b&&b.c)b.c[x.tmp]=c})}catch(e){}}

/* ---------- כניסה לתור ---------- */
/* הטפסים (orders-staff.js) אומרים אילו מחירים לא הוקלדו ביד: O.np = { k: reqId / מזהה הזמנה, np: [..], ws } */
function prices(n,d,op){if(!Array.isArray(d.items))return;const h=O().np,k=n==='createOrder'?d.reqId:d.id,on=h&&h.k===k&&h.np.length===d.items.length;op.est=d.items.map(x=>typeof x.price==='number'?x.price:null);
 if(on){op.ws=!!h.ws;d.items.forEach((x,i)=>{if(h.np[i]&&x.pid){delete x.price;delete x.dk;delete x.lp;delete x.dp}})}}
function enq(n,d0){ld();const d=cl(d0||{});
 if(!Q.k)throw offE();
 if(n==='saveCust'){const ex=isTmp(d.id)&&Q.L.find(x=>x.tmp===d.id);if(ex){Object.entries(d.cust||{}).forEach(([k,v])=>{if(v!==''&&v!=null)ex.d.cust[k]=v});if(!sv())throw full();return{id:ex.tmp,q:1}}
  const op={n,d,o:'',t:Date.now()};if(!d.id)op.tmp='tmpq'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);Q.L.push(op);if(!sv()){Q.L.pop();throw full()}custs();return{id:d.id||op.tmp,q:1}}
 const id=oidOf(n,d),P=ofO(id),last=P[P.length-1];
 if(n==='prodOn'&&last&&last!==Q.cur){last.d.on=d.on;delete last.fail;if(!sv())throw full();show();return{ok:true,q:1}}
 if((n==='arIssue'||n==='orderFin'||n==='cancelOrder'||n==='markOrderPaid')&&last&&last.n===n)return{ok:true,q:1};/* כבר ממתין */
 /* ביטול הזמנה שעוד לא נשלחה – פשוט נמחקת מהמכשיר */if(n==='cancelOrder'&&P[0]&&P[0].n==='createOrder'&&P[0]!==Q.cur&&!P[0].tr){pfDel(P);Q.L=Q.L.filter(x=>x.o!==id);sv();show();return{ok:true,q:1,del:1}}
const op={n,d,o:id,t:Date.now()};delete d.ver;delete d.upd;prices(n,d,op);
 if(n==='updateOrder'&&last&&last!==Q.cur&&(last.n==='updateOrder'||last.n==='createOrder')){/* עריכה נוספת לפני שנשלח – אותה פעולה מתעדכנת */
  const bk=cl(last);if(d.items){last.d.items=d.items;last.est=op.est}if(d.note!==undefined)last.d.note=d.note;if(d.cust)last.d.cust=Object.assign({},last.d.cust,d.cust);delete last.fail;last.tr=0;if(!sv()){Object.assign(last,bk);throw full()}}
 else{const s=srv(id);if(n==='orderFin'||n==='arIssue'||n==='markOrderPaid'){const w=(O().L||[]).find(x=>x.id===id);if(w)op.tot=w.gross!=null?w.gross:w.total}if(s&&!P.length){op.b=snap(s.items);op.st=s.status}else if(s&&P.length){op.b=snap(s.items);op.st=s.status}Q.L.push(op);if(!sv()){Q.L.pop();throw full()}}
 show();const o=(O().L||[]).find(x=>x.id===id)||{};
 if(!off())setTimeout(()=>flush(),50);
 return n==='setOrderStatus'?{ok:true,status:d.status,q:1}:n==='orderPick'?{ok:true,st:o.pk&&o.pk.st,q:1}:n==='arIssue'||n==='orderFin'||n==='cancelOrder'||n==='prodOn'||n==='markOrderPaid'?{ok:true,q:1}:{ok:true,id,no:'',total:o.total,gross:o.gross,warn:[],q:1}}
/* צילומי אסמכתא של "סמן שולם" */
const pfDel=L=>{L.forEach(x=>{if(x.pf)idb().then(d=>{d.transaction('f','readwrite').objectStore('f').delete(x.pf)}).catch(()=>{})})};
async function paid(d,du){const k='oxpf:'+d.id+':'+Date.now().toString(36);if(ofO(d.id).some(x=>x.n==='markOrderPaid'))return{ok:true,q:1};await fput(k,du);const r=enq('markOrderPaid',d),op=ofO(d.id).find(x=>x.n==='markOrderPaid');op.pf=k;if(!sv()){Q.L=Q.L.filter(x=>x!==op);sv();show();pfDel([op]);throw full()}return r}
const full=()=>new Error('אין מקום לשמור במכשיר – הפעולה לא נשמרה. פנו מקום או נסו כשיש חיבור');
const reId=d=>{ld();if(d&&d.custId&&Q.m[d.custId])d=Object.assign({},d,{custId:Q.m[d.custId]});if(d&&d.id&&Q.m[d.id])d=Object.assign({},d,{id:Q.m[d.id]});return d};
const canQ=(n,d)=>{if(n==='markOrderPaid'&&!(d&&d.method&&d.method!=='link'&&d.amt===undefined))return false;if(n==='arIssue'&&!(d&&d.ord&&d.reqId))return false;if(!Object.prototype.hasOwnProperty.call(QN,n)||!d)return false;if(n==='saveCust'){if(isTmp(d.id)||d.fill===true||d.asNew===true)return true;const D=O().draft;return !!(D&&d.id&&D.custId===d.id)}return true};
const race=p=>new Promise((ok,no)=>{const t=setTimeout(()=>no(offE()),TMO);p.then(v=>{clearTimeout(t);ok(v)},e=>{clearTimeout(t);no(e)})});
window.fnCall=async function(n,d){const a=[].slice.call(arguments);d=a[1]=reId(d);
 if(!canQ(n,d)){/* פעולה אחרת על הזמנה שיש לה שינויים שלא נשלחו (תשלום, חשבונית, ביטול…) – קודם השינויים */
  const id=d&&typeof d==='object'&&(d.id||d.ordId||d.ord);if(typeof id==='string'&&pend(id)){await flush();if(pend(id))throw off()?offE():new Error('להזמנה הזו יש שינויים שעוד לא נשלחו לשרת. קודם הם צריכים להישלח')}
  return base.apply(this,a)}
 const id=oidOf(n,d);if(off()||(id&&pend(id))||isTmp(d.custId)||isTmp(d.id))return enq(n,d);
 try{const p=base.apply(this,a);return await(n==='saveCust'&&d.asNew?p:race(p))}catch(e){if(!e||!e.offline)throw e;return enq(n,d)}};

/* ---------- שליחה ---------- */
const dec=d=>Object.assign({id:idOf(d)},Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,fvj(v)])));
async function getO(id){const d=await race(fsx('/ord/'+encodeURIComponent(id)));if(DC.stale)throw offE();return dec(d)}
const perm=(m,r)=>{const e=new Error(m);e.reason=r||'local';return e};
const conf=()=>{const e=new Error('ההזמנה השתנתה בינתיים (מישהו אחר עדכן אותה). השינוי שלכם עוד לא נשלח');e.conf=1;return e};
async function send(op){const d=reId(op.d);
 if(op.n==='prodOn'){/* הפרטים נקראים מהשרת, כדי לא לדרוס שם או מחיר שהשתנו */let c;try{c=dec(await race(fsx('/prod/'+encodeURIComponent(d.id))))}catch(e){if(e&&e.code===404)throw perm('המוצר כבר לא קיים');throw e}if(DC.stale)throw offE();if((c.on!==false)===d.on)return{ok:true};return race(base('saveProduct',{id:d.id,name:c.name,price:c.price,barcode:c.barcode||'',on:d.on}))}
 if(op.n==='saveCust'){const r=await base(op.n,d);if(op.tmp&&r&&r.id)Q.m[op.tmp]=r.id;return r}
 if(op.n==='createOrder'){const x=Object.assign({},d);if(isTmp(x.custId))delete x.custId;return race(base(op.n,x))}
 let o;try{o=await getO(op.o)}catch(e){if(e&&(e.code===404||e.code===403))throw perm(e.code===404?'ההזמנה לא נמצאה בשרת':'אין הרשאה להזמנה הזו');throw e}
 if(op.n==='updateOrder'){if(d.items&&!d.cust&&d.note===undefined&&same(snap(d.items),snap(o.items)))return{ok:true};if(d.items&&!op.ok&&op.b&&!same(op.b,snap(o.items)))throw conf();return race(base(op.n,Object.assign({},d,{ver:o.upd})))}
 if(op.n==='setOrderStatus'){if(o.status===d.status||(d.status==='out'&&o.status==='wait_pay'&&o.shp))return{ok:true};if(!op.ok&&op.st&&o.status!==op.st)throw conf();return race(base(op.n,d))}
 if(op.n==='cancelOrder'){if(o.status==='cancel')return{ok:true};if(!op.ok&&op.st&&o.status!==op.st)throw conf();return race(base(op.n,d))}
 if(op.n==='arIssue'){if(o.inv&&o.inv.id)return{ok:true};if(!op.ok&&op.b&&!same(op.b,snap(o.items)))throw conf();return base(op.n,d)}
 if(op.n==='markOrderPaid'){if(['paid','out','done'].includes(o.status))return{ok:true};if(!op.ok&&op.b&&!same(op.b,snap(o.items)))throw conf();
  const g=o.vm&&typeof o.gross==='number'?o.gross:o.total;if(!op.go&&typeof op.tot==='number'&&Math.abs(g-op.tot)>=0.02){const e=new Error('סכום ההזמנה הוא '+ils(g)+', ובמכשיר היה '+ils(op.tot)+'. התשלום עוד לא נרשם');e.conf=1;throw e}
  if(op.pf&&!op.d.proofId){const v=await fget(op.pf);if(!v)throw perm('צילום האסמכתא לא נמצא במכשיר. בטלו כאן וסמנו שוב');op.d.proofId=d.proofId=await window.__arInv.proofSend(v);sv()}
  return base(op.n,d)}
 if(op.n==='orderFin'){if(o.inv&&o.inv.id)return{ok:true};if(!op.ok&&op.b&&!same(op.b,snap(o.items)))throw conf();
  const pv=await base('orderInvPv',{id:op.o}),g=pv&&typeof pv.gross==='number'?pv.gross/100:null;/* הסכום שונה ממה שהעובד ראה – לא מפיקים בלי אישור */
  if(!op.go&&g!=null&&typeof op.tot==='number'&&Math.abs(g-op.tot)>=0.02){const e=new Error('סכום החשבונית יוצא '+ils(g)+', ובמכשיר היה '+ils(op.tot)+'. החשבונית עוד לא הופקה');e.conf=1;throw e}
  return base('orderPickFin',{id:op.o,sig:pv.sig})}
 if(op.n==='orderPick'){const mine=o.pk&&o.pk.rq===d.reqId;if(!mine&&!op.ok&&op.b&&!same(op.b,snap(o.items)))throw conf();return race(base(op.n,Object.assign({},d,{upd:o.upd})))}
 return race(base(op.n,d))}
let FP=null;
function flush(){ld();if(FP)return FP;if(!Q.L.length||off())return Promise.resolve();FP=run().catch(()=>{}).then(()=>{FP=null});return FP}
async function run(){const key=Q.k,stop=new Set();let done=0;const made=[];
 for(let g=0;g<500;g++){if(QK()!==key)return;const op=Q.L.find(x=>!stop.has(x));if(!op)break;stop.add(op);
  if(op.fail||op.conf){if(op.o)Q.L.forEach(x=>{if(x.o===op.o)stop.add(x)});continue}
  if(op.n==='createOrder'&&isTmp(op.d.custId)&&!Q.m[op.d.custId]&&Q.L.some(x=>x.tmp===op.d.custId)){Q.L.forEach(x=>{if(x.o===op.o)stop.add(x)});continue}/* הלקוח שלה עוד לא נשמר */
  Q.cur=op;
  try{const r=await send(op);if(QK()!==key)return;const i=Q.L.indexOf(op);if(i>=0)Q.L.splice(i,1);pfDel([op]);if(op.n==='markOrderPaid'&&window.__arInv)window.__arInv.fresh();const nx=op.o&&Q.L.find(x=>x.o===op.o);if(nx)nx.ok=1;done++;if(op.n==='createOrder')made.push(r);sv()}
  catch(e){if(QK()!==key)return;op.tr=(op.tr||0)+1;
   if(e&&e.offline){sv();break}
   if(e&&(e.conf||e.reason==='stale')){op.conf=1;op.why=e.message}else if(e&&e.reason){op.fail=1;op.why=e.message+(/^need-(alloc|vm)$/.test(e.reason)?' – בטלו כאן את ההמתנה, והפיקו שוב מכרטיס ההזמנה':'')}else{op.why=e&&e.message||'השליחה נכשלה';if(op.tr>=6)op.fail=1}
   if(op.o)Q.L.forEach(x=>{if(x.o===op.o)stop.add(x)});sv()}
  finally{Q.cur=null}}
 if(!Object.keys(Q.m).length||!Q.L.length){/* המיפוי נשמר עד שגם הטיוטה הפתוחה לא צריכה אותו */const D=O().draft;if(D&&Q.m[D.custId])D.custId=Q.m[D.custId];if(!Q.L.length)Q.m={};sv()}
 show();
 if(done){toast(done===1?'השינוי שחיכה נשלח':'נשלחו '+done+' שינויים שחיכו');if(window.__oc)window.__oc.at=0;try{if(window.__oxLoad)await window.__oxLoad(true)}catch(e){}made.forEach(r=>{try{if(window.__arAfterSave)window.__arAfterSave(r)}catch(e){}})}
 else if(Q.L.some(x=>x.fail||x.conf))redraw()}

/* ---------- רענון: עותק שמור לא נשאר תקוע על "מעדכן מהשרת" ---------- */
let KB=0;
async function kick(){if(KB)return;KB=1;try{const v=typeof cur==='function'?String(cur().v||''):'';if(typeof SY==='undefined'||!SY.uid||document.hidden)return;await flush();if(off())return;
  const X=O(),J=[];if((X.sc||X.off)&&/^(ox|oc|ob|home)/.test(v)&&window.__oxLoad)J.push(window.__oxLoad(true));
  const C=window.__oc,L=window.__ol;if(C&&C.sc&&/^(ox|oc|ob)/.test(v)&&window.__ocLoad)J.push(window.__ocLoad(true));if(L&&L.L&&L.L.sc&&/^ox/.test(v)&&L.load)J.push(L.load(true));await Promise.all(J)}catch(e){}finally{KB=0}}
window.addEventListener('online',()=>setTimeout(kick,300));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(kick,300)});
setInterval(kick,TICK);

/* ---------- תצוגה ---------- */
const NM={createOrder:'הזמנה חדשה',updateOrder:'שינוי בהזמנה',setOrderStatus:'שינוי סטטוס',orderPick:'סימון מלאי',orderPickOk:'אישור הלקוח',cancelOrder:'ביטול ההזמנה',arIssue:'הפקת חשבונית',orderFin:'הפקת חשבונית מס ושליחה ללקוח',prodOn:'הסתרת מוצר',markOrderPaid:'סימון שולם'};
const bar=id=>{const P=ofO(id);if(!P.length)return'';const b=P.find(x=>x.conf||x.fail),np=P.some(x=>(x.d.items||[]).some(i=>i.pid&&i.price==null)),a=(k,t,g)=>`<button type="button" class="btn${g?' g':''} grow" data-a="${k}" data-id="${esc(id)}">${t}</button>`;
 return `<div class="card" id="oxqbar" role="status" style="border-color:var(--acc);margin-bottom:8px"><b>${b?(b.conf?(b.n==='orderFin'&&/^סכום/.test(b.why||'')?'צריך אישור לחשבונית':b.n==='markOrderPaid'&&/^סכום/.test(b.why||'')?'צריך אישור לתשלום':'ההזמנה השתנתה בינתיים'):'השינוי לא התקבל בשרת'):'נשמר במכשיר – ממתין לשליחה'}</b><p class="note" style="margin:4px 0 0">${b?esc(NM[b.n]||'')+': '+esc(b.why||''):P.map(x=>NM[x.n]).filter((x,i,A)=>A.indexOf(x)===i).join(', ')+'. יישלח לבד כשיהיה חיבור.'}${np?' המחיר משוער – המחיר הסופי ייקבע בשליחה.':''}</p>${b?`<div class="row" style="margin-top:8px">${a('oxqGo',b.conf?(b.n==='orderFin'?'להפיק בכל זאת':b.n==='markOrderPaid'&&/^סכום/.test(b.why||'')?'לרשום תשלום על הסכום הזה':'לשלוח את השינוי שלי'):'נסה שוב')}${a('oxqDrop',P[0].n==='createOrder'?'למחוק את ההזמנה מהמכשיר':'לבטל את השינוי שלי',1)}</div>`:`<div class="row" style="margin-top:8px">${a('oxqNow','שלח עכשיו',1)}${a('oxqDrop',P[0].n==='createOrder'?'מחיקה מהמכשיר':'ביטול השינוי',1)}</div>`}</div>`};
ACT.oxqGo=el=>{ofO(el.dataset.id).forEach(x=>{if(x.conf)x.ok=x.go=1;delete x.conf;delete x.fail;delete x.why;x.tr=x.tr?1:0});sv();rerender();if(off())return toast('אין חיבור – יישלח כשהחיבור יחזור');flush().then(redraw)};
ACT.oxqNow=()=>{if(off())return toast('אין חיבור – יישלח כשהחיבור יחזור');toast('שולח…');flush().then(redraw)};
ACT.oxqDrop=el=>{const id=el.dataset.id,nw=(ofO(id)[0]||{}).n==='createOrder';ask(nw?'למחוק את ההזמנה מהמכשיר? היא עוד לא נשלחה ולא תישמר.':'לבטל את השינויים שעוד לא נשלחו? ההזמנה תחזור למה ששמור בשרת.',()=>{if(Q.cur&&Q.cur.o===id)return toast('השינוי נשלח עכשיו – נסו שוב בעוד רגע');pfDel(ofO(id));Q.L=Q.L.filter(x=>x.o!==id);sv();show();toast(nw?'ההזמנה נמחקה מהמכשיר':'השינויים בוטלו');if(nw&&cur().v==='oxOrd'){NAV.pop();render(0)}else rerender()},nw?'כן, מחק':'כן, בטל')};
function wrap(){
 {const f=V.oxOrd;if(f)V.oxOrd=function(id){const r=f.apply(this,arguments);try{const h=bar(id);if(h&&r&&r.h)r.h=h+r.h}catch(e){}return r}}
 {const f=V.oxPick;if(f)V.oxPick=function(id){const r=f.apply(this,arguments);try{const h=bar(id);if(h&&r&&r.h)r.h=h+r.h}catch(e){}return r}}
 {const f=V.ox;if(f)V.ox=function(){const r=f.apply(this,arguments);try{ld();const S=new Set(Q.L.filter(x=>x.o&&x.n!=='prodOn').map(x=>x.o)),bad=new Set(Q.L.filter(x=>x.o&&x.n!=='prodOn'&&(x.fail||x.conf)).map(x=>x.o)),cb=Q.L.find(x=>!x.o&&x.fail);
  if(r&&r.h&&(S.size||cb))r.h=`<div class="card" id="oxqsum" role="status" style="border-color:var(--acc);margin-bottom:8px"><b>${S.size===1?'הזמנה אחת ממתינה':S.size+' הזמנות ממתינות'} לשליחה</b><p class="note" style="margin:4px 0 0">${bad.size?`${bad.size===1?'אחת מהן צריכה':bad.size+' מהן צריכות'} החלטה שלכם – פתחו את ההזמנה המסומנת.`:'נשמר במכשיר ויישלח לבד כשיהיה חיבור.'}${cb?' שמירת לקוח חדש לא התקבלה: '+esc(cb.why||''):''}</p>${cb?'<button type="button" class="btn g s w" style="margin-top:6px" data-a="oxqCust">להמשיך בלי לשמור את הלקוח בכרטסת</button>':''}</div>`+r.h}catch(e){}return r}}
 /* מלאי: מוצרים שההסתרה / ההחזרה שלהם עוד לא נשלחה */
 ['oxStock','oxIna'].forEach(v=>{const f=V[v];if(f)V[v]=function(){prods();const r=f.apply(this,arguments);try{const L=Q.L.filter(x=>x.n==='prodOn'),b=L.find(x=>x.fail);if(L.length&&r&&r.h)r.h=`<div class="card" id="oxqprod" role="status" style="border-color:var(--acc);margin-bottom:8px"><b>${L.length===1?'שינוי אחד במלאי ממתין':L.length+' שינויים במלאי ממתינים'} לשליחה</b><p class="note" style="margin:4px 0 0">${b?esc((prod(b.d.id)||{}).name||'מוצר')+': '+esc(b.why||''):'הסתרה או החזרה של מוצר. יישלח לבד כשיהיה חיבור.'}</p>${b?`<div class="row" style="margin-top:8px"><button type="button" class="btn grow" data-a="oxqGo" data-id="${esc(b.o)}">נסה שוב</button><button type="button" class="btn g grow" data-a="oxqDrop" data-id="${esc(b.o)}">לבטל את השינוי</button></div>`:''}</div>`+r.h}catch(e){}return r}});
 {const f=window.__ocLoad;if(f)window.__ocLoad=async function(){const r=await f.apply(this,arguments);custs();return r}}
 custs()}
/* לקוח חדש שהשרת דחה (למשל ת"ז קיימת) – ההזמנה נשלחת בלי קישור לכרטסת, פרטי הלקוח נשארים בהזמנה */
ACT.oxqCust=()=>{Q.L=Q.L.filter(x=>x.o||!x.fail);sv();rerender();flush().then(redraw)};
const tag=o=>{if(!o||!o.oq)return'';const b=ofO(o.id).some(x=>x.fail||x.conf);return `<span class="tag"${b?' style="color:var(--bad);border-color:var(--bad)"':''}>${b?'צריך החלטה':'ממתין לשליחה'}</span>`};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wrap);else setTimeout(wrap,0);
window.OXQ={prods,paid,set:(n,d)=>enq(n,d),has:(id,n)=>ofO(id).some(x=>x.n===n),ovl,show,pend,flush,kick,tag,off,custs,q:()=>{ld();return Q}};
})();
