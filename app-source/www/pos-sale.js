/* POS:M1 – קופה, מסך המכירה (ש1; אפיון ב 1.1, ב 3 מסך 1–2, ד U1–U17, א 5.7–5.9). נטען אחרי pos-calc.js ו-pos-base.js (שלב 0).
   כל החישובים – PosCalc של שלב 0 (pos-calc.js): שורה = unit×qty פחות הנחה, הנחת חשבון מתחלקת יחסית, מע"מ 18% כלול. אגורות בלבד.
   מבנה: פס עליון (קופאי, משמרת, תפריט מכירה/החזרה/השהיות, המכירות שלי ויעד, מכירה אחרונה, יציאה) · חיפוש קבוע ·
   לשוניות קטגוריה + אריחים (רשימה וירטואלית – אלפי מוצרים בלי האטה) · עגלה (שם, כמות, מחיר, הנחה, מלאי, X) · לקוח, הערה, הנחה (אחראי ומעלה),
   השהיה, ביטול עגלה, כפתור תשלום עם הסכום. במאוזן – עגלה ואריחים זה לצד זה; במאונך – עגלה למעלה ואריחים למטה (U12).
   16.12.2026 (בעל העסק – מסך חדש): העגלה משמאל; בצד ימין אין רשימת מוצרים פתוחה – רק כפתורים קבועים (cat.tiles: מועדפים / קטגוריות / מוצרים),
    חיפוש שנפתח כרשימה נפתחת רק כשמקלידים, וקטגוריה נפתחת כרשימה עם "חזרה". שורת פעולות: הנחה, הערה, השהיה, שאילתה, חבר מועדון, לכבוד.
    מתחת לסכום – כפתורי אמצעי התשלום (מזומן / אשראי / צ'ק / הקפה) שפותחים את מסך התשלום בלשונית שלהם, בלי כפתור "תשלום" נפרד.
    "מסך לקוח" עבר להגדרות (hwCustPanel).
   במסך הקופה אין שום הגדרה (ה 5.10): ההגדרות נקראות רק דרך PosUI.cfg (PosCfg של ש4). הנתונים – רק דרך PosData. */
(function(root){
'use strict';
if(typeof document==='undefined')return;
const UI=()=>root.PosUI,D=()=>root.PosData,PC=()=>root.PosCalc;
const ROW=60;
const S={open:false,sess:null,cats:[],cat:'',view:'tiles',q:'',res:[],dd:[],ddq:'',hi:-1,tok:0,cart:[],sel:'',cust:null,note:'',manDisc:null,last:null,chg:null,mine:null,undo:null,busy:0,parkN:0,pend:null,ask:null,rst:false,later:[]};
let R=null,VL=null,scan=null,undoT=0,seq=0,cartT=0;
const stk=v=>typeof v==='number'&&Number.isFinite(v);/* מלאי מוצג רק כשהוא מספר (לא "מלאי undefined") */
const role=()=>(S.sess&&S.sess.cashier&&S.sess.cashier.role)||'cashier';
const can=need=>UI().atLeast(role(),need);
const view=k=>(UI().cfg('cashierView')||[]).includes(k);

/* ---------- חישוב העגלה (PosCalc + מבצעים של ש2) ---------- */
function calc(){const lines=UI().Promo.apply(S.cart.map(l=>Object.assign({},l)),{cust:S.cust});
 if(!lines.length)return{lines:[],items:0,sub:0,disc:0,gross:0,vat:0,net:0};
 const inp=lines.map(l=>({unit:l.unit,qty:l.qty,disc:Math.min(l.unit*l.qty,(l.pdisc||0)+(l.mdisc?l.mdisc.amt:0))}));
 let o={};if(S.manDisc)o.disc=S.manDisc.amt;let r;
 try{r=PC().sale(inp,o)}catch(e){S.manDisc=null;r=PC().sale(inp,{})}
 return{lines:lines.map((l,i)=>Object.assign(l,r.lines[i])),items:lines.reduce((s,l)=>s+l.qty,0),sub:r.sub,disc:r.disc,sdisc:r.sdisc,gross:r.gross,vat:r.vat,net:r.net}}

/* ---------- פתיחה וסגירה ---------- */
async function open(){if(S.open)return;if(!D()||!PC()||!UI()){if(typeof root.toast==='function')root.toast('רכיבי הקופה לא נטענו');return}
 S.open=true;S.rst=true;R=document.createElement('div');R.className='pos-app';R.id='pos';R.setAttribute('dir','rtl');R.setAttribute('role','application');R.setAttribute('aria-label','קופה');
 document.body.append(R);document.body.classList.add('pos-on');UI().setRoot(R);scan=root.PosScan.ScanDetector();
 R.addEventListener('click',onClick);R.addEventListener('input',onInput);R.addEventListener('change',onChange);
 R.addEventListener('focusin',ev=>{const t=ev.target;if(t&&t.dataset&&t.dataset.pq!=null)try{t.select()}catch(e){}});/* 8.12.2026: נגיעה בכמות – הכמות מסומנת, מקלידים חדשה */
 document.addEventListener('keydown',onKey,true);root.addEventListener('resize',drawVL);NET_EV.forEach(n=>root.addEventListener(n,netPaint));
 try{S.sess=await D().getSession()}catch(e){S.sess=null}try{S.cats=await D().getCategories()}catch(e){S.cats=[]}
 frame();await refresh();await tiles();try{root.PosCustomer&&root.PosCustomer.mount(R.querySelector('#posCust'));custPanel()}catch(e){}cust();focusQ();cartRestore().catch(()=>{S.rst=false})}
async function close(){if(!S.open)return;
 /* מכירה ששולמה ועוד לא נשמרה – נשארת שמורה במכשיר ומוצעת שוב בכניסה הבאה לקופה */
 if(S.pend){cartSave(true);S.cart=[];S.pend=null;S.cust=null;S.note='';S.manDisc=null;S.undo=null}
 /* 15.12.2026: יציאה מהקופה לא מוחקת את העגלה – היא נשמרת במכשיר וחוזרת בכניסה הבאה לקופה */
 else if(S.cart.length){const c=CS();if(c)c.save(S.cart,{cust:S.cust||null,note:S.note||'',manDisc:S.manDisc||null,pend:null});D().log('cartKeep',{n:S.cart.length,why:'exit'});S.cart=[];S.cust=null;S.note='';S.manDisc=null;S.undo=null}
 else if(!S.rst)cartDrop();
 clearTimeout(cartT);S.open=false;S.rst=false;document.removeEventListener('keydown',onKey,true);root.removeEventListener('resize',drawVL);NET_EV.forEach(n=>root.removeEventListener(n,netPaint));R.remove();R=null;VL=null;UI().setRoot(null);document.body.classList.remove('pos-on');try{root.PosCustomer&&root.PosCustomer.unmount()}catch(e){}}
function back(){if(!S.open)return false;if(UI().closeTop())return true;if(S.q){setQ('');return true}if(S.view==='cat'){showTiles();return true}close();return true}
/* 16.12.2026: מסך לקוח – לפי ההגדרה hwCustPanel (לא כפתור בקופה), ורק במסך רחב; בטלפון הוא היה מכסה את כל הקופה */
function custPanel(){const P=root.PosCustomer;if(!P)return;let wide=false;try{wide=!!(root.matchMedia&&root.matchMedia('(min-width: 1100px)').matches)}catch(e){}const want=!!UI().cfg('hwCustPanel')&&wide;if(P.shown()!==want)P.toggle(want)}

/* ---------- שלד ---------- */
function frame(){R.innerHTML=`<header class="pos-top" id="posTop"></header>
<div class="pos-main">
 <section class="pos-prod" aria-label="מוצרים">
  <div class="pos-search"><input id="posQ" type="search" inputmode="search" autocomplete="off" enterkeyhint="search" placeholder="סריקה או הקלדת שם, מק&quot;ט או ברקוד" aria-label="חיפוש מוצר, מק&quot;ט או ברקוד" role="combobox" aria-expanded="false" aria-controls="posDd" aria-autocomplete="list"><span class="pos-cnt" id="posCnt" aria-live="polite"></span>
   <div class="pos-dd" id="posDd" role="listbox" aria-label="תוצאות חיפוש" hidden></div></div>
  <div class="pos-tiles" id="posTiles" role="group" aria-label="קטגוריות ומוצרים קבועים"></div>
  <div class="pos-catv" id="posCatV" hidden><div class="pos-clh"><button class="pos-b g" data-pa="tiles" aria-label="חזרה לכפתורים">→ חזרה</button><h3 id="posCatN"></h3><small id="posCatC"></small></div>
   <div class="pos-vl" id="posVl" role="listbox" aria-label="מוצרים"><div class="pos-vl-in" id="posVlIn"></div></div></div>
  <div class="pos-tools" id="posTools" role="group" aria-label="פעולות"></div>
 </section>
 <section class="pos-cart" id="posCart" aria-label="עגלה"></section>
 <aside class="pos-cust" id="posCust" hidden aria-label="מסך לקוח"></aside>
</div>`;
 VL=R.querySelector('#posVl');VL.addEventListener('scroll',()=>requestAnimationFrame(drawVL),{passive:true});top();cart()}

/* ---------- פס עליון ---------- */
function top(){const el=R&&R.querySelector('#posTop');if(!el)return;const{E,fmt,hm,cfg}=UI();const s=S.sess||{},c=s.cashier||{},sh=s.shift||{},m=S.mine||{sales:0,total:0},goal=cfg('dailyGoal');
 const pct=goal?Math.max(0,Math.min(100,Math.round(m.total*100/goal))):0;
 el.innerHTML=`<div class="pos-who"><b>קופאי ${E(c.no||'')}</b><small>משמרת ${E(sh.no||'–')}${sh.openedAt?' · מ-'+hm(sh.openedAt):''}${s.dev?' · '+E(s.dev):''}</small><span class="pos-netw" id="posNet">${netH()}</span></div>
 <nav class="pos-menu" aria-label="תפריט"><button class="on" data-pa="nav" data-v="sale" aria-current="page">מכירה</button><button data-pa="nav" data-v="ret">החזרה</button><button data-pa="nav" data-v="park">השהיות${S.parkN?` <b class="pos-bdg">${S.parkN}</b>`:''}</button><button data-pa="nav" data-v="hist" aria-label="חשבוניות קודמות – מכירות היום והדפסה חוזרת">חשבוניות קודמות</button></nav>
 ${view('myRep')?`<div class="pos-mine" aria-label="המכירות שלי היום"><small>המכירות שלי</small><b>${fmt(m.total)}</b><small>${m.sales} מכירות</small>${goal?`<span class="pos-goal" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="יעד יומי ${pct}%"><i style="width:${pct}%"></i></span>`:''}</div>`:''}
 <div class="pos-acts"><button class="pos-b g c0" data-pa="last" ${S.last?'':'disabled'} aria-label="מכירה אחרונה – עותק, קבלת מתנה ושליחה">מכירה אחרונה</button><button class="pos-b g c2" data-pa="drawer" aria-label="פתיחת מגירה בלי מכירה">פתח מגירה</button><button class="pos-b g bad" data-pa="exit" aria-label="יציאה מהקופה">יציאה</button></div>`}
/* 8.12.2026: חיווי רשת ומכירות שממתינות לשליחה (PosData.net של pos-data; בלי – לפי navigator.onLine). מתעדכן באירוע lp-pos-net ובשינוי רשת */
const NET_EV=['lp-pos-net','online','offline'];
function netSt(){let s=null;try{if(typeof D().net==='function')s=D().net()}catch(e){}const up=root.navigator.onLine!==false&&!(s&&s.net==='off');
 return{up,err:!!(s&&s.net==='err'),n:s&&Number.isInteger(s.pending)?s.pending:0}}
function netH(){const x=netSt(),ok=x.up&&!x.err;return`<i class="pos-netd ${ok?'on':'off'}" aria-hidden="true"></i><small role="status">${x.err?'בעיה בשליחה':x.up?'מחובר':'אין רשת'}${x.n?' · '+x.n+' מכירות ממתינות':''}</small>`}
function netPaint(){const el=R&&R.querySelector('#posNet');if(!el)return;const h=netH();if(el.innerHTML!==h)el.innerHTML=h}
/* 8.12.2026: "פתח מגירה" בלי מכירה – לפי ההגדרה cash.noSale (כולם / אחראי / מנהל); תפקיד נמוך – חלון אישור (act 'drawer'). נרשם ביומן */
async function noSale(){const{cfg,toast}=UI();if(S.busy){toast(BUSY_MSG,'bad');return}const need=cfg('cash.noSale')||'all';
 const ap=need==='all'?{ok:true,by:'self'}:await UI().approve({role:role(),need:need==='mgr'?'mgr':'lead',act:'drawer',text:'פתיחת מגירה בלי מכירה'});if(!ap.ok)return;
 let r=null;try{r=await UI().Dev.openDrawer('noSale')}catch(e){r={ok:false}}const ok=!(r&&r.ok===false);
 D().log('drawer',Object.assign({why:'noSale',by:ap.by||'self',ok},ap.ap?{ap:ap.ap}:{},r&&r.code?{code:r.code}:{}));
 toast(ok?'המגירה נפתחה':((r&&r.msg)||'המגירה לא נפתחה'),ok?undefined:'bad')}
async function refresh(){try{S.mine=await D().myStats((S.sess&&S.sess.cashier||{}).id)}catch(e){}try{S.parkN=(await D().parked()).length}catch(e){}top()}

/* ---------- אריחים, קטגוריות וחיפוש ---------- */
/* 16.12.2026: כפתורים קבועים (cat.tiles בהגדרות): 'fav' = מועדפים, 'c:<קטגוריה>', 'p:<מוצר>' – בסדר שנבחר. ריק = מועדפים וכל הקטגוריות.
   קטגוריה / מוצר שנמחקו – פשוט לא מוצגים. "סכום חופשי" תמיד ראשון (כשמותר – freeAmt) */
async function tiles(){const{E,fmt,cfg}=UI();const T=cfg('cat.tiles');const L=Array.isArray(T)&&T.length?T:['fav'].concat(S.cats.map(c=>'c:'+c.id));const out=[];
 for(const x of L){const v=String(x||'');if(v==='fav')out.push({k:'fav',n:'מועדפים',ci:0});
  else if(v.startsWith('c:')){const i=S.cats.findIndex(c=>String(c.id)===v.slice(2));if(i>=0)out.push({k:'c',id:S.cats[i].id,n:S.cats[i].name,ci:i%8})}
  else if(v.startsWith('p:')){let p=null;try{p=await D().getProduct(v.slice(2))}catch(e){}if(p)out.push({k:'p',id:p.id,n:p.name,pr:p.price,free:!!(p.free||p.gen),ci:Math.max(0,S.cats.findIndex(c=>c.id===p.cat))%8})}}
 const el=R&&R.querySelector('#posTiles');if(!el)return;
 el.innerHTML=(cfg('freeAmt')?'<button class="pos-t sp" data-pa="free" aria-label="סכום חופשי – פריט כללי">סכום חופשי<small>פריט כללי</small></button>':'')+
  out.map(t=>t.k==='p'?`<button class="pos-t pp c${t.ci}" data-pa="addp" data-v="${E(t.id)}" aria-label="${E(t.n)}${t.free?'':', '+fmt(t.pr)}">${E(t.n)}<small>${t.free?'מחיר ידני':fmt(t.pr)}</small></button>`
   :`<button class="pos-t c${t.ci}" data-pa="cat" data-v="${t.k==='fav'?'fav':E(t.id)}" aria-label="${E(t.n)}">${E(t.n)}</button>`).join('')+
  (out.length?'':'<p class="pos-note">אין קטגוריות. סורקים ברקוד או מקלידים שם מוצר.</p>')}
/* קטגוריה (או מועדפים) – רשימה במקום הכפתורים, עם "חזרה" */
async function showCat(cat){S.cat=cat;S.view='cat';const{cfg}=UI();let L=[],n='מועדפים';
 if(cat==='fav'){const fixed=[{id:'_free',name:'סכום חופשי',free:true}];for(const pid of cfg('svcPids')||[]){const p=await D().getProduct(pid);if(p)fixed.push(p)}
  L=fixed.concat(await D().favorites(cfg('cat.favMax')||24))}
 else{L=await D().byCat(cat);const c=S.cats.find(x=>String(x.id)===String(cat));n=c?c.name:''}
 if(!R||S.cat!==cat||S.view!=='cat')return;S.res=L;R.querySelector('#posCatN').textContent=n;R.querySelector('#posCatC').textContent=L.length+' מוצרים';
 R.querySelector('#posTiles').hidden=true;R.querySelector('#posCatV').hidden=false;list()}
function showTiles(){S.view='tiles';S.cat='';S.res=[];if(!R)return;R.querySelector('#posCatV').hidden=true;R.querySelector('#posTiles').hidden=false}
function setQ(v){const q=R.querySelector('#posQ');if(q)q.value=v;doSearch(v)}
/* חיפוש: רשימה נפתחת מתחת לשדה, רק כשמקלידים. ↑↓ בוחרים, Enter מוסיף, Esc סוגר */
async function doSearch(q){q=String(q||'').trim();S.q=q;const t=++S.tok;if(!q){S.dd=[];S.ddq='';S.hi=-1;dd();return}
 let r=[];try{r=await D().search(q,UI().cfg('searchMax')||10)}catch(e){}if(t!==S.tok||!R)return;S.dd=r||[];S.ddq=q;S.hi=S.dd.length?0:-1;dd()}
const hlq=s=>{const{E}=UI();const t=String(s==null?'':s),q=S.q,i=q?t.toLowerCase().indexOf(q.toLowerCase()):-1;return i<0?E(t):E(t.slice(0,i))+'<mark>'+E(t.slice(i,i+q.length))+'</mark>'+E(t.slice(i+q.length))};
function rowIn(p,hl){const{E,fmt}=UI(),st=view('stock');return`<span class="n"><span class="nn">${hl?hlq(p.name):E(p.name)}</span><small>${p.free?'מוצר כללי – מקלידים מחיר':p.gen?'מחיר ידני':E(p.barcode||p.sku||'')}${st&&!p.free&&!p.svc&&!p.gen&&stk(p.stock)?` · מלאי ${p.stock}`:''}</small></span><b class="p">${p.free||p.gen?'₪ ?':fmt(p.price)}</b>`}
const catIx=p=>Math.max(0,S.cats.findIndex(c=>c.id===p.cat))%8;
function dd(){const el=R&&R.querySelector('#posDd');if(!el)return;const{E,fmt}=UI(),q=R.querySelector('#posQ'),cn=R.querySelector('#posCnt'),on=!!S.q;
 el.hidden=!on;if(q)q.setAttribute('aria-expanded',String(on));if(cn)cn.textContent=on?(S.dd.length?S.dd.length+' תוצאות':'לא נמצא'):'';
 if(!on){el.innerHTML='';if(q)q.removeAttribute('aria-activedescendant');return}
 el.innerHTML=S.dd.length?S.dd.map((p,i)=>`<button class="pos-row c${catIx(p)}${i===S.hi?' hi':''}" id="posDd${i}" role="option" aria-selected="${i===S.hi}" data-pa="add" data-src="dd" data-i="${i}" aria-label="${E(p.name)}${p.free?'':', '+fmt(p.price)}">${rowIn(p,true)}</button>`).join('')+'<div class="pos-ddf">חצים ↑↓ לבחירה · Enter להוספה · Esc לסגירה</div>':'<div class="pos-empty">לא נמצאו מוצרים</div>';
 if(q){if(S.hi>=0)q.setAttribute('aria-activedescendant','posDd'+S.hi);else q.removeAttribute('aria-activedescendant')}
 const h=el.querySelector('.hi');if(h&&h.scrollIntoView)h.scrollIntoView({block:'nearest'})}
function list(){const inn=R.querySelector('#posVlIn');inn.style.height=(S.res.length*ROW)+'px';VL.scrollTop=0;drawVL()}
function drawVL(){if(!VL||!R)return;const{E,fmt}=UI();const inn=R.querySelector('#posVlIn'),h=VL.clientHeight||400,n=S.res.length;
 if(!n){inn.innerHTML='<div class="pos-empty">אין מוצרים</div>';return}
 const s=Math.max(0,Math.floor(VL.scrollTop/ROW)-6),e=Math.min(n,s+Math.ceil(h/ROW)+12);let html='';
 for(let i=s;i<e;i++){const p=S.res[i];
  html+=`<button class="pos-row c${catIx(p)}" role="option" data-pa="add" data-i="${i}" style="transform:translateY(${i*ROW}px)" aria-label="${E(p.name)}${p.free?'':', '+fmt(p.price)}">${rowIn(p,false)}</button>`}
 inn.innerHTML=html}
function focusQ(){const q=R&&R.querySelector('#posQ');if(q&&!UI().UI.stack.length)try{q.focus({preventScroll:true})}catch(e){}}

/* ---------- הוספה לעגלה ---------- */
async function addP(p,qty){const{E,fmt,cfg,modal,parseAmt}=UI();qty=qty||1;
 if(p.variants){const v=await modal(`<div class="pos-sh"><h2>${E(p.name)} – בחירה</h2></div><div class="pos-rl">${p.variants.filter(Boolean).map(x=>`<button class="pos-kv pos-pick" data-v="${E(x.id)}" aria-label="${E(x.name)}"><span>${E(x.name)}${view('stock')&&stk(x.stock)?` <small>מלאי ${x.stock}</small>`:''}</span><b>${fmt(x.price)}</b></button>`).join('')}</div><button class="pos-b g w" data-v="no">ביטול</button>`,{label:'בחירת וריאציה'});
  if(!v||v==='no')return;p=p.variants.find(x=>x&&x.id===v);if(!p)return}
 if(p.free||p.gen){if(!cfg('freeAmt'))return;const v=await modal(`<div class="pos-sh"><h2>סכום חופשי</h2></div><label class="pos-f"><span>שם (לא חובה)</span><input id="fName" maxlength="40" aria-label="שם הפריט"></label><label class="pos-f"><span>מחיר (₪)</span><input id="fAmt" data-autof inputmode="decimal" dir="ltr" aria-label="מחיר"></label><div class="pos-row2"><button class="pos-b g" data-v="no">ביטול</button><button class="pos-b" data-v="ok" data-def>הוספה</button></div>`,
   {label:'סכום חופשי',read:(w,v)=>v==='ok'?{n:w.querySelector('#fName').value.trim(),a:parseAmt(w.querySelector('#fAmt').value)}:null,check:(w)=>{const a=parseAmt(w.querySelector('#fAmt').value);if(!(a>0)){UI().toast('מחיר לא תקין','bad');return false}}});
  if(!v)return;const g=await D().getProduct('gen');return push({id:'gen',name:v.n||'פריט כללי',unit:v.a,gen:true,stock:null,barcode:'',min:0,base:g},qty)}
 return push({id:p.id,name:p.name,unit:p.price,stock:p.stock,barcode:p.barcode,min:p.min||0,fromPos:p.fromPos},qty)}
function push(p,qty){const{cfg,toast,fmt}=UI();
 /* 8.12.2026: סריקה בזמן שהמכירה ששולמה נשמרת (למשל המתנה למסמך של לקוח עסקי) – לא נעלמת בשקט: נכנסת לעגלה הבאה */
 if(S.busy&&S.pend){S.later.push([p,qty]);toast('הפריט יתווסף למכירה הבאה – המכירה הקודמת נשמרת','warn');return}
 if(view('stock')&&stk(p.stock)&&p.stock-qty-inCart(p.id)<0&&cfg('inv.zero')==='warn')toast('אין במלאי ('+(p.stock-inCart(p.id))+') – המכירה ממשיכה','warn');
 const i=p.gen?-1:S.cart.findIndex(l=>l.pid===p.id&&!l.mdisc);let key;
 if(i>=0){S.cart[i]=Object.assign({},S.cart[i],{qty:S.cart[i].qty+qty});key=S.cart[i].key}else{key='l'+(++seq);S.cart.push({key,pid:p.id,name:p.name,unit:p.unit,qty,stock:p.stock,barcode:p.barcode,min:p.min,gen:!!p.gen})}
 if(S.ask){S.ask=null;toast('הקבלה לא הודפסה – אפשר להדפיס אותה ב"מכירה אחרונה"')}S.sel=key;S.chg=null;if(cfg('bc.beep'))UI().Dev.beep('ok');
 const sec=cfg('uiUndoSec')||0;if(sec){S.undo={key,qty,name:p.name,until:Date.now()+sec*1000};clearTimeout(undoT);undoT=setTimeout(()=>{S.undo=null;cart()},sec*1000)}
 cart();cust();UI().say('נוסף '+p.name+'. סה"כ '+fmt(calc().gross));
 const el=R.querySelector('.pos-line[data-k="'+key+'"]');if(el)el.scrollIntoView({block:'nearest'})}
const inCart=pid=>S.cart.filter(l=>l.pid===pid).reduce((s,l)=>s+l.qty,0);
function undo(){const u=S.undo;if(!u||Date.now()>u.until)return;const i=S.cart.findIndex(l=>l.key===u.key);if(i>=0){const l=S.cart[i];if(l.qty>u.qty)S.cart[i]=Object.assign({},l,{qty:l.qty-u.qty});else S.cart.splice(i,1)}
 S.undo=null;clearTimeout(undoT);D().log('undoAdd',{pid:u.key});cart();cust();UI().say('ההוספה בוטלה')}

/* ---------- עגלה ---------- */
function cart(){const el=R&&R.querySelector('#posCart');if(!el)return;const{E,fmt}=UI();const t=calc(),st=view('stock'),disc=canDisc();
 el.innerHTML=`${S.cust||S.note?`<div class="pos-cbar">${S.cust?`<span class="pos-chip">${S.cust.once?'לכבוד: ':'חבר מועדון: '}${E(S.cust.name)}</span><button class="pos-ib x" data-pa="uncust" aria-label="הסרת ${S.cust.once?'השם לחשבונית':'הלקוח'} מהמכירה">✕</button>`:''}${S.note?'<small>יש הערה</small>':''}</div>`:''}
 <div class="pos-lines" id="posLines">${t.lines.length?t.lines.map(l=>`<div class="pos-line${l.key===S.sel?' sel':''}" data-k="${l.key}">
  <div class="n"><b>${E(l.name)}</b><small>${fmt(l.unit)}${l.gen?` <button class="pos-lnk" data-pa="price" data-k="${l.key}" aria-label="שינוי מחיר ${E(l.name)}">שינוי מחיר</button>`:''}${st&&stk(l.stock)?` · מלאי ${l.stock-inCart(l.pid)}`:''}${l.pdisc?` · <span class="pos-promo">מבצע −${fmt(l.pdisc)}</span>`:''}${l.mdisc?` · <span class="pos-promo">הנחה −${fmt(l.mdisc.amt)}</span>`:''}</small></div>
  <div class="q"><button class="pos-ib" data-pa="qty" data-k="${l.key}" data-d="-1" aria-label="הפחתת כמות ${E(l.name)}">−</button><input class="pos-qn" inputmode="numeric" data-pq="${l.key}" value="${l.qty}" aria-label="כמות ${E(l.name)}"><button class="pos-ib" data-pa="qty" data-k="${l.key}" data-d="1" aria-label="הוספת כמות ${E(l.name)}">+</button></div>
  <b class="t">${fmt(l.tot)}</b><button class="pos-ib x" data-pa="del" data-k="${l.key}" aria-label="מחיקת ${E(l.name)}">✕</button></div>`).join(''):
  S.chg!=null?`<div class="pos-chg" role="status"><small>עודף ללקוח</small><b id="posChg">${fmt(S.chg)}</b><small>אפשר לסרוק את המכירה הבאה</small>${S.ask?`<div class="pos-row2" role="group" aria-label="להדפיס קבלה?"><span>להדפיס קבלה?</span><button class="pos-b g" data-pa="rcptN" aria-label="לא להדפיס קבלה">לא</button><button class="pos-b" data-pa="rcptY" aria-label="הדפסת קבלה">כן</button></div>`:''}</div>`:'<div class="pos-empty">העגלה ריקה. סורקים ברקוד או בוחרים מוצר.</div>'}</div>
 ${S.undo?`<div class="pos-undo" role="status"><span>נוסף: ${E(S.undo.name)}</span><button class="pos-b g" data-pa="undo" aria-label="ביטול ההוספה האחרונה">בטל</button></div>`:''}
 <div class="pos-sum">${t.disc?`<div class="pos-kv"><span>לפני הנחות</span><b>${fmt(t.sub)}</b></div><div class="pos-kv"><span>הנחות${S.manDisc?` <button class="pos-lnk" data-pa="undisc" aria-label="ביטול הנחת החשבון">ביטול הנחת חשבון</button>`:''}</span><b>−${fmt(t.disc)}</b></div>`:''}
  <div class="pos-tot"><span>לתשלום <small>${t.items} פריטים · מתוכו מע"מ ${fmt(t.vat)}${S.note?' · יש הערה':''}</small></span><b id="posTotal">${fmt(t.gross)}</b></div>
  ${S.pend?`<p class="pos-err" role="alert">התשלום (${fmt(S.pend.t.gross)}) נגבה, אבל המכירה עוד לא נשמרה – לחצו "שמירה חוזרת"</p>`:''}
  <div class="pos-payrow">${S.pend?'':payH(t)}
  <div class="pos-row2"><button class="pos-b g bad" data-pa="clear" ${(S.cart.length||S.pend)&&!S.busy?'':'disabled'} aria-label="ביטול כל העגלה">בטל עגלה</button>${S.pend?`<button class="pos-b big" id="posPay" data-pa="pay" ${S.busy?'disabled':''} aria-label="שמירה חוזרת של המכירה ששולמה ${fmt(S.pend.t.gross)}">שמירה חוזרת ${fmt(S.pend.t.gross)}</button>`:''}</div></div></div>`;
 tools();cartSave()}
/* 16.12.2026: כפתורי אמצעי התשלום מתחת לסכום – כל כפתור פותח את מסך התשלום בלשונית שלו (בלי כפתור "תשלום" נפרד).
   רק אמצעים פעילים (payOn); "הקפה" – כשההגדרה partialPay מאפשרת. אמצעים אחרים (ביט, העברה, שובר…) – בלשוניות שבמסך התשלום.
   אם אף אחד מהשלושה לא פעיל – כפתור "תשלום" אחד. F12 – מסך התשלום בלי לשונית */
function payH(t){const{fmt,cfg}=UI(),on=cfg('payOn')||[],off=t.gross>0&&!S.busy?'':'disabled';
 const M=[['cash','מזומן',1],['card','אשראי',1],['check',"צ'ק",0]].filter(x=>on.includes(x[0]));if(cfg('partialPay')==='debt')M.push(['debt','הקפה',0]);
 if(!M.some(x=>x[0]!=='debt'))M.unshift(['','תשלום',1]);
 return`<div class="pos-pm" role="group" aria-label="תשלום – ${fmt(t.gross)}">${M.map(([m,n,pr])=>`<button class="pos-b big pm-${m||'any'}" data-pa="payM" data-v="${m}" ${off} aria-label="${m?'תשלום ב'+n:n} ${fmt(t.gross)}">${n}</button>`).join('')}</div>`}
/* 16.12.2026: שורת הפעולות בצד המוצרים */
function tools(){const el=R&&R.querySelector('#posTools');if(!el)return;const n=S.cart.length;
 el.innerHTML=`${canDisc()?`<button class="pos-b g c3" data-pa="disc" ${n?'':'disabled'} aria-label="הנחה">הנחה</button>`:''}<button class="pos-b g c2" data-pa="note" aria-label="הערה למכירה">${S.note?'הערה ✓':'הערה'}</button><button class="pos-b g c6" data-pa="park" ${n&&!S.busy?'':'disabled'} aria-label="השהיית העגלה">השהיה</button><button class="pos-b g c7" data-pa="query" aria-label="שאילתה – מחיר ומלאי בלי להוסיף למכירה">שאילתה</button><button class="pos-b g c1" data-pa="club" aria-label="חבר מועדון – בחירת לקוח">חבר מועדון</button>${UI().cap('custName')?'<button class="pos-b g c4" data-pa="once" aria-label="לכבוד – שם לחשבונית בלי כרטיס לקוח">לכבוד</button>':''}`}
function cust(){try{if(!root.PosCustomer)return;const t=calc();root.PosCustomer.update(S.chg!=null&&!S.cart.length?{scr:'done',total:S.last?S.last.gross+(S.last.rnd||0):0,change:S.chg}:{scr:S.cart.length?'sale':'idle',lines:t.lines.map(l=>({name:l.name,qty:l.qty,price:l.unit,tot:l.tot})),total:t.gross,items:t.items})}catch(e){}}
async function delLine(key){const l=S.cart.find(x=>x.key===key);if(!l)return;if(UI().cfg('uiConfirmDel')&&!(await UI().confirmBox('למחוק את '+l.name+' מהעגלה?','מחיקה',{bad:1})))return;
 S.cart=S.cart.filter(x=>x.key!==key);D().log('lineDel',{pid:l.pid,qty:l.qty,unit:l.unit});cart();cust()}
const BUSY_MSG='המכירה נשמרת – רגע…';
async function clearCart(){if(S.busy){UI().toast(BUSY_MSG,'bad');return}
 if(S.pend){const p=S.pend;if(!(await UI().confirmBox('המכירה שולמה ועוד לא נשמרה. לבטל אותה בכל זאת? אם מבטלים – יש להחזיר ללקוח את התשלום שנגבה ('+UI().fmt(p.t.gross)+').','בטל מכירה',{bad:1}))||S.pend!==p)return;
  D().log('pendDrop',{reqId:p.reqId,gross:p.t.gross});S.pend=null;S.cart=[];S.cust=null;S.note='';S.manDisc=null;S.undo=null;cartDrop();cart();cust();UI().say('המכירה בוטלה');return}
 if(!S.cart.length)return;if(UI().cfg('confirmClearCart')&&!(await UI().confirmBox('לבטל את כל העגלה?','בטל עגלה',{bad:1})))return;
 D().log('cartClear',{n:S.cart.length,gross:calc().gross});S.cart=[];S.cust=null;S.note='';S.manDisc=null;S.undo=null;cartDrop();cart();cust();UI().say('העגלה בוטלה')}
function setQty(key,q){q=Math.floor(+q);const i=S.cart.findIndex(l=>l.key===key);if(i<0)return;if(!(q>0)){delLine(key);return}S.cart[i]=Object.assign({},S.cart[i],{qty:Math.min(q,99999)});S.sel=key;cart();cust()}

/* ---------- הנחה ידנית (ס7, נ7–נ8): רק אחראי ומעלה. אחראי עד discMax.lead; מעבר – מנהל. מתחת למחיר מינימום – מנהל בלבד ---------- */
/* POS:W2 (איחוד): עם חלון האישור האמיתי של ש5 (PosApprove) – גם קופאי מבקש הנחה, והאחראי / המנהל מאשר בקוד שלו */
const canDisc=()=>can(UI().cfg('discRoles')||'lead')||!!root.PosApprove;
async function discount(){const{E,fmt,cfg,modal,parseAmt}=UI();if(!canDisc()||!S.cart.length)return;const sel=S.cart.find(l=>l.key===S.sel)||S.cart[S.cart.length-1];
 const v=await modal(`<div class="pos-sh"><h2>הנחה</h2></div>
  <div class="pos-seg" role="radiogroup" aria-label="על מה ההנחה"><button type="button" role="radio" aria-checked="true" data-sc="line">שורה: ${E(sel.name)}</button><button type="button" role="radio" aria-checked="false" data-sc="all">כל העגלה</button></div>
  <div class="pos-quick pos-dpre" role="group" aria-label="הנחה מוכנה">${[5,10].map(x=>`<button type="button" class="pos-b g" data-pp="${x}" aria-label="הנחה ${x}%">${x}%</button>`).join('')}</div>
  <div class="pos-grid2"><label class="pos-f"><span>אחוז</span><input id="dPct" inputmode="decimal" dir="ltr" data-autof aria-label="הנחה באחוזים"></label><label class="pos-f"><span>או סכום (₪)</span><input id="dAmt" inputmode="decimal" dir="ltr" aria-label="הנחה בשקלים"></label></div>
  <label class="pos-f"><span>סיבה</span><select id="dWhy" aria-label="סיבת ההנחה">${(cfg('discWhy')||['אחר']).map(x=>`<option>${E(x)}</option>`).join('')}</select></label>
  <div class="pos-row2"><button class="pos-b g" data-v="no">ביטול</button><button class="pos-b" data-v="ok" data-def>אישור הנחה</button></div>`,
  {label:'הנחה',init:w=>w.addEventListener('click',ev=>{const b=ev.target.closest('[data-sc]');if(b)w.querySelectorAll('[data-sc]').forEach(x=>x.setAttribute('aria-checked',String(x===b)));
    const pp=ev.target.closest('[data-pp]');if(pp){w.querySelector('#dPct').value=pp.dataset.pp;w.querySelector('#dAmt').value='';}}),/* 8.12.2026: 5% / 10% ממלאים את האחוז; התקרות והאישור – כמו בהקלדה */
   read:(w,v)=>v==='ok'?{sc:w.querySelector('[data-sc][aria-checked=true]').dataset.sc,pct:w.querySelector('#dPct').value.trim(),amt:w.querySelector('#dAmt').value.trim(),why:w.querySelector('#dWhy').value}:null});
 if(!v)return;const t=calc();const line=t.lines.find(l=>l.key===sel.key);const base=v.sc==='line'?line.unit*line.qty-(line.pdisc||0):t.lines.reduce((s,l)=>s+l.tot,0);
 let amt,pct=null;if(v.pct){pct=Number(v.pct.replace(',','.'));if(!(pct>0&&pct<=100)){UI().toast('אחוז לא תקין','bad');return}amt=PC().pctOf(base,pct)}else{amt=parseAmt(v.amt);if(!(amt>0)){UI().toast('סכום לא תקין','bad');return}}
 if(amt>base){UI().toast('ההנחה גדולה מהסכום','bad');return}
 const eff=base?amt*100/base:0,max=(cfg('discMax')||{}).lead||0;let need=eff>max+1e-9?'mgr':'lead';
 /* סבב 3: כל ההנחות הידניות יחד (אחרי ההנחה החדשה) מעל התקרה של אחראי – רק מנהל מאשר (כמו בשרת: PosCalc.discAudit) */
 const tot=t.lines.reduce((s,l)=>s+(v.sc==='line'&&l.key===sel.key?amt:l.mdisc?l.mdisc.amt:0),0)+(v.sc==='all'?amt:S.manDisc?S.manDisc.amt:0),bp=t.lines.reduce((s,l)=>s+l.base-(l.pdisc||0),0);
 if(bp>0&&tot*100/bp>PC().discCap('lead',dcfg())+1e-9)need='mgr';
 const minOk=v.sc==='line'?(line.unit*line.qty-(line.pdisc||0)-amt)>=(sel.min||0)*line.qty:true;if(!minOk)need='mgr';
 const apRef=v.sc==='line'?'l:'+(sel.gen?'gen':sel.pid):'cart';/* POS:W2: האישור קשור לשורה / לעגלה ולאחוז */
 const ap=await UI().approve({role:role(),need,act:'disc',pct:eff,ref:apRef,text:'הנחה של '+fmt(amt)+(eff?' ('+Math.round(eff*10)/10+'%)':'')});if(!ap.ok)return;
 const rec={amt,why:v.why,by:ap.by};if(pct!=null)rec.pct=pct;if(ap.ap)Object.assign(rec,apMeta(ap,eff,apRef,need));/* POS:W2: מזהה האישור – השרת בודק אותו */
 if(v.sc==='line'){const i=S.cart.findIndex(l=>l.key===sel.key);S.cart[i]=Object.assign({},S.cart[i],{mdisc:rec})}else S.manDisc=rec;
 D().log(minOk?'disc':'discOvr',Object.assign({sc:v.sc},rec));cart();cust()}
async function linePrice(key){const{modal,parseAmt}=UI();const l=S.cart.find(x=>x.key===key);if(!l||!l.gen)return;/* א 5.8: שינוי מחיר רק בשורת מוצר כללי */
 const v=await modal(`<div class="pos-sh"><h2>מחיר – ${UI().E(l.name)}</h2></div><label class="pos-f"><span>מחיר (₪)</span><input id="pAmt" data-autof inputmode="decimal" dir="ltr" aria-label="מחיר"></label><div class="pos-row2"><button class="pos-b g" data-v="no">ביטול</button><button class="pos-b" data-v="ok" data-def>שמירה</button></div>`,{label:'שינוי מחיר',read:(w,v)=>v==='ok'?parseAmt(w.querySelector('#pAmt').value):null});
 if(!(v>0))return;const i=S.cart.findIndex(x=>x.key===key);S.cart[i]=Object.assign({},l,{unit:v});cart();cust()}

/* ---------- לקוח, הערה, השהיות ---------- */
async function pickCust(mode){const c=await root.PosCust.pick({cur:S.cust,mode:mode||''});if(c===null)return;S.cust=c||null;cart();cust()}
/* 16.12.2026: "שאילתה" – מחיר ומלאי של מוצר (הקלדה או סריקה), בלי להוסיף למכירה */
async function query(){const{modal,E,fmt,cfg}=UI();const st=view('stock');let tok=0;
 await modal(`<div class="pos-sh"><h2>שאילתה – מחיר ומלאי</h2></div><label class="pos-f"><span>שם, מק"ט או ברקוד (אפשר לסרוק)</span><input id="qQ" data-autof autocomplete="off" aria-label="חיפוש מוצר לבדיקת מחיר"></label>
  <div class="pos-rl" id="qL" aria-live="polite"><p class="pos-note">שום דבר לא נוסף למכירה.</p></div><button class="pos-b g w" data-v="no">סגירה</button>`,
  {label:'שאילתה',cls:'wide',init:w=>{const L=w.querySelector('#qL');
   const show=r=>{L.innerHTML=r.length?r.map(p=>`<div class="pos-kv"><span>${E(p.name)}<small dir="ltr">${E(p.barcode||p.sku||'')}</small>${st&&stk(p.stock)?`<small>מלאי ${p.stock}</small>`:''}</span><b>${p.free||p.gen?'מחיר ידני':fmt(p.price)}</b></div>`).join(''):'<div class="pos-empty">לא נמצא</div>'};
   const go=async q=>{q=String(q||'').trim();const t=++tok;if(!q){L.innerHTML='<p class="pos-note">שום דבר לא נוסף למכירה.</p>';return}let r=[];try{const b=await D().byBarcode(q);r=b?[b]:await D().search(q,cfg('searchMax')||10)}catch(e){}if(t===tok&&w.isConnected)show(r||[])};
   w.addEventListener('input',ev=>{if(ev.target.id==='qQ')go(ev.target.value)});
   w.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&ev.target.id==='qQ')ev.preventDefault()});
   w._scan=code=>{const i=w.querySelector('#qQ');if(i)i.value=code;go(code)}}})}
async function note(){const{modal,E}=UI();const v=await modal(`<div class="pos-sh"><h2>הערה למכירה</h2></div><label class="pos-f"><span>מודפסת בקבלה</span><input id="nTxt" data-autof maxlength="120" value="${E(S.note)}" aria-label="הערה"></label><div class="pos-row2"><button class="pos-b g" data-v="no">ביטול</button><button class="pos-b" data-v="ok" data-def>שמירה</button></div>`,{label:'הערה',read:(w,v)=>v==='ok'?w.querySelector('#nTxt').value.trim():null});
 if(v!=null){S.note=v;cart()}}
const PEND_MSG='יש מכירה ששולמה ועוד לא נשמרה – לחצו "שמירה חוזרת" או בטלו אותה';
async function park(){const{modal}=UI();if(!S.cart.length)return;if(S.busy){UI().toast(BUSY_MSG,'bad');return}if(S.pend){UI().toast(PEND_MSG,'bad');return}const v=await modal(`<div class="pos-sh"><h2>השהיית עגלה</h2></div><label class="pos-f"><span>שם (לא חובה)</span><input id="kName" data-autof maxlength="30" aria-label="שם לעגלה המושהית"></label><div class="pos-row2"><button class="pos-b g" data-v="no">ביטול</button><button class="pos-b" data-v="ok" data-def>השהיה</button></div>`,{label:'השהיה',read:(w,v)=>v==='ok'?w.querySelector('#kName').value.trim():null});
 if(v==null)return;const s=S.sess||{};await D().park({name:v,lines:S.cart,cust:S.cust,note:S.note,manDisc:S.manDisc,gross:calc().gross,dev:s.dev,shift:(s.shift||{}).id,cashier:(s.cashier||{}).id});
 S.cart=[];S.cust=null;S.note='';S.manDisc=null;S.undo=null;cart();cust();refresh();UI().toast('העגלה הושהתה')}
async function parks(){const{modal,E,fmt,hm}=UI();const L=await D().parked();
 const v=await modal(`<div class="pos-sh"><h2>עגלות מושהות</h2></div><div class="pos-rl">${L.length?L.map(k=>`<button class="pos-kv pos-pick" data-v="${E(k.id)}" aria-label="${E(k.name||'ללא שם')} ${fmt(k.gross)}"><span>${E(k.name||'ללא שם')} <small>${hm(k.at)} · ${k.lines.length} שורות${k.st==='flag'?' · <b class="pos-flag">לטיפול</b>':''}</small></span><b>${fmt(k.gross)}</b></button>`).join(''):'<div class="pos-empty">אין עגלות מושהות</div>'}</div><button class="pos-b g w" data-v="no">סגירה</button>`,{label:'עגלות מושהות'});
 if(!v||v==='no')return;if(S.busy){UI().toast(BUSY_MSG,'bad');return}if(S.pend){UI().toast(PEND_MSG,'bad');return}if(S.cart.length){UI().toast('יש עגלה פתוחה – השהו או סיימו אותה קודם','bad');return}const k=await D().unpark(v);if(!k)return;
 S.cart=k.lines.map(l=>Object.assign({},l,{key:'l'+(++seq)}));S.cust=k.cust||null;S.note=k.note||'';S.manDisc=k.manDisc||null;S.chg=null;cart();cust();refresh()}

/* ---------- תשלום וסיום ---------- */
/* POS:W2 (סבב 2): אישור הנחה תקף 30 דקות (לפי שעון השרת) ורק לקופאי שקיבל אותו. לפני התשלום – אישור שפג או של משתמש אחר
   (למשל עגלה מושהית) מתבקש מחדש; בלי אישור – ההנחה יורדת והקופאי רואה את הסכום החדש לפני שגובים */
const apMeta=(ap,pct,ref,need)=>({ap:ap.ap,apAt:ap.at||Date.now(),apFor:ap.for||'',apPct:pct,apRef:ref,apNeed:need,apRole:ap.role==='manager'||ap.role==='mgr'?'mgr':'lead',apMgr:ap.need==='mgr'});
const AP_KEYS=['ap','apAt','apFor','apPct','apRef','apNeed','apRole','apMgr'];
async function apFresh(){const A=root.PosApprove;if(!A||typeof A.fresh!=='function')return true;if(!(await apScope()))return false;const{fmt}=UI();let cut=false;
 const L=S.cart.map((l,i)=>l.mdisc&&l.mdisc.ap?{rec:l.mdisc,i}:null).filter(Boolean);if(S.manDisc&&S.manDisc.ap)L.push({rec:S.manDisc,i:-1});
 for(const x of L){if(A.fresh(x.rec))continue;
  const ap=await UI().approve({role:role(),need:x.rec.apNeed||'lead',act:'disc',pct:x.rec.apPct,ref:x.rec.apRef,text:'האישור להנחה של '+fmt(x.rec.amt)+' פג או ניתן למשתמש אחר – נדרש אישור מחדש'});
  if(ap.ok&&ap.ap){Object.assign(x.rec,apMeta(ap,x.rec.apPct,x.rec.apRef,x.rec.apNeed));continue}
  if(ap.ok){AP_KEYS.forEach(k=>delete x.rec[k]);continue}
  cut=true;if(x.i<0)S.manDisc=null;else{const l=Object.assign({},S.cart[x.i]);delete l.mdisc;S.cart[x.i]=l}}
 if(cut){D().log('discOff',{why:'apExpired'});cart();cust();UI().toast('הנחה בלי אישור תקף הוסרה – בדקו את הסכום ולחצו שוב על תשלום','warn');return false}
 return apScope()}
/* POS:W2 (סבב 3): לפני התשלום – אותה בדיקת סמכות הנחה שהשרת מריץ (PosCalc.discAudit, אותו קובץ): האחוז הנוכחי לא מעל מה שאושר, האישור
   לאותה שורה / לעגלה, וכל ההנחות יחד לא מעל התקרה של התפקיד הגבוה ביותר שאישר. העגלה השתנתה אחרי האישור (פריט הוסר, כמות ירדה, נוסף מבצע
   או לקוח מועדון) או שנוספה הנחה שנייה – מבקשים אישור חדש עם האחוז הנוכחי; בלי אישור – ההנחה יורדת והקופאי רואה את הסכום החדש לפני שגובים */
const dcfg=()=>({discMax:UI().cfg('discMax'),discRoles:UI().cfg('discRoles')});
const apOf=r=>r&&r.ap?{id:r.ap,role:r.apRole||(r.apNeed==='mgr'?'mgr':'lead'),pct:typeof r.apPct==='number'?r.apPct:null,ref:r.apRef||null,need:(r.apMgr!=null?r.apMgr:r.apNeed==='mgr')?'manager':null}:null;
function discIn(t){const rnd=PC().rnd;
 const L=t.lines.map(l=>{const md=l.mdisc?l.mdisc.amt:0;return{base:l.base,pd:l.pdisc||0,md,ref:'l:'+(l.gen?'gen':l.pid),below:l.min>0&&(md>0||l.sd>0)&&l.fin<rnd(l.min*l.qty),ap:apOf(l.mdisc)}});
 return{L,c:S.manDisc?{sd:t.sdisc||0,below:L.some((x,i)=>x.below&&t.lines[i].sd>0),ap:apOf(S.manDisc)}:null}}
function discPct(d,at){if(at>=0){const x=d.L[at],b=x.base-x.pd;return b>0?x.md*100/b:100}const b=d.L.reduce((s,x)=>s+x.base-x.pd-x.md,0);return b>0?d.c.sd*100/b:100}
async function apScope(){const{fmt}=UI();let last=null;
 for(let n=0;n<4;n++){const t=calc();if(!t.lines.length)return true;const d=discIn(t);const r=PC().discAudit(role(),d.L,d.c,dcfg());if(r.ok)return true;
  let at=r.at;if(at===-2)at=d.c&&d.c.sd>0?-1:d.L.map((x,i)=>x.md>0?i:-9).filter(i=>i>=0).pop();if(at==null)return true;
  const i=at>=0?S.cart.findIndex(l=>l.key===t.lines[at].key):-1,rec=at>=0?(S.cart[i]||{}).mdisc:S.manDisc;if(!rec)return true;
  const pct=r.at===at?r.pct:discPct(d,at),ref=at>=0?d.L[at].ref:'cart';
  const need=r.at===-2||r.code==='below-min'||(r.code==='disc-over'&&r.ap)||last===rec?'mgr':'lead';
  const ap=await UI().approve({role:role(),need,act:'disc',pct:Math.min(100,pct),ref,text:'ההנחה של '+fmt(rec.amt)+' חורגת ממה שאושר (עכשיו '+Math.round(pct*10)/10+'%'+(r.at===-2?' – יחד עם ההנחות האחרות':'')+') – נדרש אישור חדש. לתשלום: '+fmt(t.gross)});
  if(ap.ok&&ap.ap){Object.assign(rec,apMeta(ap,pct,ref,need));last=rec;D().log('discReAp',{ref,pct,by:ap.by});continue}
  if(ap.ok&&last!==rec){AP_KEYS.forEach(k=>delete rec[k]);last=rec;continue}
  if(at<0)S.manDisc=null;else{const l=Object.assign({},S.cart[i]);delete l.mdisc;S.cart[i]=l}
  D().log('discOff',{why:'apScope',ref});cart();cust();UI().toast('ההנחה חרגה ממה שאושר והוסרה. לתשלום עכשיו: '+fmt(calc().gross)+' – בדקו ולחצו שוב על תשלום','warn');return false}
 UI().toast('ההנחות לא אושרו – בדקו אותן ולחצו שוב על תשלום','bad');return false}
async function pay(q){if(S.busy)return;if(S.pend)return retry();const t0=calc();if(!(t0.gross>0))return;
 /* הקפה – רק לחבר מועדון עם מסגרת (PayCalc.toDebt בודק שוב במסך התשלום) */
 if(q==='debt'&&!(S.cust&&!S.cust.once&&(S.cust.limit||0)>0)){UI().toast('הקפה רק לחבר מועדון עם מסגרת הקפה – בחרו קודם "חבר מועדון"','bad');return}/* ס18: אין תשלום בעגלה ריקה */
 S.busy=1;/* נגד כניסה כפולה (F12 / לחיצה כפולה) – כבר לפני חלון האישור, ועד שהמכירה נשמרה או בוטלה */
 try{
  if(!(await apFresh()))return;const t=calc();
  /* POS:W2 (איחוד): קופה שנותקה מרחוק / מושבתת / מחכה לאישור מכשיר (ש7) – לא מתחילים תשלום */
  try{const DV=root.Devices;if(DV&&typeof DV.blocked==='function'&&DV.blocked()){UI().toast((DV.msg&&DV.msg('BLOCKED'))||'הקופה חסומה למכירה. פנו למנהל','bad');return}}catch(e){}
  cartSave(true);
  const r=await root.PosPay.open({gross:t.gross,cust:S.cust&&!S.cust.once?S.cust:null,role:role(),start:['cash','card','check','debt'].includes(q)?q:''});if(!r)return;
  await finish({reqId:UI().reqId(),t,r,cust:S.cust,note:S.note||'',manDisc:S.manDisc});
 }finally{S.busy=0;cart()}}
/* שמירה חוזרת של מכירה ששולמה ולא נשמרה: אותו reqId ואותם תשלומים – התור במכשיר והשרת (posreq) מזהים אותו, ולכן אין מכירה כפולה */
const sigOf=t=>JSON.stringify([t.gross,(t.lines||[]).map(l=>[l.pid,l.qty,l.unit,l.tot])]);
async function retry(){const p=S.pend;S.busy=1;
 try{if(sigOf(calc())!==sigOf(p.t)&&!(await UI().confirmBox('העגלה השתנתה אחרי שהתשלום נגבה. לשמור את המכירה כפי ששולמה ('+UI().fmt(p.t.gross)+')?','שמירת המכירה ששולמה')))return;
  if(S.pend!==p)return;await finish(p)}finally{S.busy=0;cart()}}
/* p: {reqId, t (העגלה המחושבת ששולמה), r (תוצאת חלון התשלום), cust, note, manDisc} */
async function finish(p){const{cfg,toast,fmt}=UI();const t=p.t,r=p.r,s=S.sess||{};
 S.busy=1;S.pend=p;cart();/* הכפתורים "בטל עגלה" / "השהיה" מושבתים עד שהשמירה מסתיימת */cartSave(true);/* התשלום נגבה: עד שהמכירה נשמרה – נשמר גם במכשיר (גם אם האפליקציה נסגרת עכשיו) */
 const once=p.cust&&p.cust.once&&UI().cap('custName')?String(p.cust.name||'').trim().slice(0,80):'';/* שרת ישן – בלי השם (השדה לא נשלח) */
 const sale={reqId:p.reqId,dev:s.dev,shift:(s.shift||{}).id,cashier:(s.cashier||{}).id,cust:p.cust&&!p.cust.once?p.cust.id:null,note:p.note||'',
  lines:t.lines.map(l=>{const o={pid:l.pid,name:l.name,unit:l.unit,qty:l.qty,disc:l.disc,tot:l.tot,sd:l.sd,fin:l.fin};if(l.pdisc){o.pdisc=l.pdisc;o.promo=l.promo}if(l.mdisc)o.mdisc=l.mdisc;if(l.stock!=null)o.stk=l.stock;if(l.gen)o.gen=true;return o}),
  sub:t.sub,sdisc:t.sdisc||0,gross:t.gross,net:t.net,vat:t.vat,pays:r.pays,chg:r.chg,debt:r.debt};if(p.manDisc)sale.manDisc=p.manDisc;if(once)sale.custName=once;
 if(Number.isInteger(r.rnd)&&r.rnd)sale.rnd=r.rnd;/* 8.12.2026 עיגול מזומן: gross נשאר סכום השורות; ששולם = gross + rnd */
 let res;try{res=await D().saveSale(sale)}catch(e){S.busy=0;if(S.later.length){S.later=[];toast('פריטים שנסרקו בזמן השמירה לא נוספו – סרקו אותם שוב אחרי השמירה','warn')}cart();toast('המכירה לא נשמרה: '+(e&&e.message||'שגיאה')+'. התשלום שנגבה נשמר – לחצו "שמירה חוזרת"','bad');return}
 const bc=p.cust&&!p.cust.once?p.cust:null,doc=Object.assign({},sale,res,{cashierNo:(s.cashier||{}).no,cashierName:String((s.cashier||{}).name||'').slice(0,40),custObj:bc,fmt:bc&&bc.biz?cfg('rcptBizFmt'):'r'+(cfg('rcptWidth')||80)});
 S.last=doc;S.pend=null;if(r.pays.some(x=>x.m==='cash'))UI().Dev.openDrawer('cash');
 /* הקופאי משוחרר מיד (העגלה מתרוקנת, אפשר לסרוק את המכירה הבאה). הקבלה – ברקע, אחרי שמספר המסמך הרשמי הגיע (עם רשת עד 6 שניות; בלי רשת – "ממתין למסמך", כמו קודם) */
 const mode=cfg('rcptPrint'),ready=docsFor(doc);
 /* לקוח עסקי (PosBizDoc): כמו קודם – מחכים למספר המסמך (עד 6 שניות) לפני שמשחררים, כדי שחלון "איך לתת את המסמך" יופיע מיד */
 if(bc&&bc.biz&&root.PosBizDoc)await ready;
 S.cart=[];S.cust=null;S.note='';S.manDisc=null;S.undo=null;S.chg=r.chg||0;S.ask=mode==='ask'?{doc,bc,ready}:null;S.busy=0;cartDrop();cart();cust();refresh();focusQ();
 UI().say('המכירה נשמרה. '+(r.chg?'עודף '+fmt(r.chg):''));
 if(S.later.length){const L=S.later;S.later=[];L.forEach(([x,q])=>push(x,q))}
 if(mode==='always')ready.then(()=>rcptOut(doc,bc))}
/* מספר המסמך הרשמי לפני הדפסה (PD.waitDocs של pos-w2). בלי – מדפיסים מיד, כמו קודם */
function docsFor(doc){let W=null;try{W=D()&&D().waitDocs}catch(e){}if(typeof W!=='function'||!doc.docPend)return Promise.resolve();
 return Promise.resolve().then(()=>W(doc,6000)).then(x=>{if(Array.isArray(x)&&x.length){doc.docs=x;doc.docPend=false}}).catch(()=>{})}
/* קופה גל 3: לקוח עסקי – לפי הכרטיס (PosBizDoc: A4 / שליחה / חלון בחירה). לקוח פרטי – קבלה בקופה כמו היום */
function rcptOut(doc,bc){if(doc.printed)return;/* 8.12.2026: לא פעמיים (הדפסה אוטומטית + "הדפסת קבלה" לפני שהמסמך הגיע) */const BD=root.PosBizDoc;doc.printed=true;try{if(!BD||BD.thermalNow(bc,doc))UI().Dev.print({kind:'sale',doc})}catch(e){}try{if(BD)BD.after(doc,bc)}catch(e){}}
/* הדפסת קבלה 'ask': שאלה קטנה מתחת לעודף – לא חוסמת את המכירה הבאה (נעלמת כשמוסיפים פריט) */
function rcptAsk(yes){const a=S.ask;S.ask=null;cart();if(yes&&a)a.ready.then(()=>rcptOut(a.doc,a.bc))}
/* ---------- עגלה פתוחה שנשמרת במכשיר (PosData.cart → PosOffline.cart): נשמרת בכל שינוי, ומוצעת שוב בכניסה לקופה
   אחרי שהאפליקציה נסגרה באמצע מכירה. נמחקת כשהמכירה נשמרה או בוטלה ---------- */
const CS=()=>{try{const d=D();return d&&typeof d.cart==='function'?d.cart():null}catch(e){return null}};
function cartSave(now){clearTimeout(cartT);cartT=0;
 const go=()=>{cartT=0;if(!S.open||S.rst)return;const c=CS();if(!c)return;if(!S.cart.length&&!S.pend){c.clear();return}
  c.save(S.cart,{cust:S.cust||null,note:S.note||'',manDisc:S.manDisc||null,pend:S.pend||null})};
 if(now)go();else cartT=setTimeout(go,400)}
function cartDrop(){clearTimeout(cartT);cartT=0;const c=CS();if(c)c.clear()}
async function cartRestore(){const c=CS();if(!c||S.cart.length||S.pend){S.rst=false;return}
 let L=[],x=null;try{L=c.load();x=typeof c.meta==='function'?c.meta():null}catch(e){}
 const okL=l=>l&&typeof l==='object'&&typeof l.qty==='number'&&l.qty>0&&Number.isInteger(l.unit);
 L=(L||[]).filter(okL);const pd=x&&x.pend,pend=pd&&typeof pd.reqId==='string'&&pd.t&&Array.isArray(pd.t.lines)&&pd.r&&Array.isArray(pd.r.pays)?pd:null;
 if(!L.length&&!pend){S.rst=false;c.clear();return}
 /* מכירה ששולמה – אולי נשמרה רגע לפני שהאפליקציה נסגרה: אם היא כבר ברשימת המכירות במכשיר (אותו reqId) – לא שואלים */
 if(pend){let sv=null;try{sv=((await D().getSales())||[]).find(z=>z&&z.reqId===pend.reqId)}catch(e){}
  if(sv){S.rst=false;c.clear();D().log('cartRestore',{pend:true,saved:sv.no});UI().toast('המכירה האחרונה כבר נשמרה ('+(sv.id||sv.no)+')');return}}
 /* עגלה רגילה (בלי תשלום) – חוזרת בלי שאלה; מי שלא רוצה אותה לוחץ "בטל עגלה" */
 const ok=!pend||await UI().confirmBox('נמצאה מכירה שלא הסתיימה – להמשיך?'+(pend?' התשלום ('+UI().fmt(pend.t.gross)+') כבר נגבה ועוד לא נשמר. אם לא ממשיכים – יש להחזיר אותו ללקוח.':''),'המשך המכירה');
 /* מכירה ששולמה: "ביטול" / חזרה / Esc לא מוחקים. מחיקה רק באישור שני ומפורש; אחרת היא נטענת למסך ("שמירה חוזרת" או "בטל עגלה") ונשארת שמורה */
 let drop=!ok;if(!ok&&pend&&S.open)drop=await UI().confirmBox('למחוק את המכירה ששולמה ('+UI().fmt(pend.t.gross)+')? המכירה לא תירשם, ויש להחזיר ללקוח את התשלום ידנית.','בטל מכירה – הכסף הוחזר',{bad:1});
 S.rst=false;if(!S.open)return;
 if(S.cart.length||S.pend){cartSave(true);return}
 if(drop){D().log(pend?'pendDrop':'cartClear',pend?{reqId:pend.reqId,gross:pend.t.gross,why:'restore'}:{n:L.length,why:'restore'});c.clear();return}
 S.cart=L.map(l=>Object.assign({},l,{key:'l'+(++seq)}));S.sel='';S.cust=x&&x.cust||null;S.note=x&&typeof x.note==='string'?x.note:'';S.manDisc=x&&x.manDisc||null;S.pend=pend;S.chg=null;S.ask=null;
 D().log('cartRestore',{n:S.cart.length,pend:!!pend});cart();cust();UI().toast(pend?'המכירה שוחזרה – לחצו "שמירה חוזרת"':'העגלה מהפעם הקודמת חזרה')}
/* מכירה אחרונה (ס17): עותק, קבלת מתנה, שליחה */
/* POS:W2: מספר המסמך הרשמי מהשרת (docs), לא מספר המכירה הפנימי (ב מ8). עוד אין – "ממתין למסמך" */
const DOCN={ir:'חשבונית מס קבלה',inv:'חשבונית מס',rc:'קבלה',cr:'חשבונית זיכוי'};
const docTxt=d=>Array.isArray(d.docs)&&d.docs.length?d.docs.map(x=>(DOCN[x.t]||x.t)+' '+x.no).join(' · '):(root.PosData&&root.PosData.isMock?(d.doc==='inv+rc'?'חשבונית מס + קבלה':'חשבונית מס קבלה')+' מס\' '+d.no:'ממתין למסמך');
function rcptHtml(d,gift){const{E,fmt,hm,dmy,M_NAME}=UI();return`<div class="pos-rcpt${gift?' gift':''}" aria-label="${gift?'קבלת מתנה':'קבלה'}"><p class="pos-note">${E(docTxt(d))} · ${dmy(d.at)} ${hm(d.at)} · קופאי ${E(d.cashierNo||'')}</p>${d.custName&&!d.cust&&!gift?`<p class="pos-note">לכבוד: ${E(d.custName)}</p>`:''}
 ${d.lines.map(l=>`<div class="pos-kv"><span>${E(l.name)}${l.qty!==1?` <small>${l.qty}${gift?'':' × '+fmt(l.unit)}</small>`:''}</span>${gift?'':`<b>${fmt(l.tot)}</b>`}</div>${!gift&&l.disc?`<div class="pos-kv sm"><span>הנחה</span><b>−${fmt(l.disc)}</b></div>`:''}`).join('')}
 ${gift?'<p class="pos-note">קבלת מתנה – בלי מחירים</p>':`${d.sdisc?`<div class="pos-kv"><span>הנחת חשבון</span><b>−${fmt(d.sdisc)}</b></div>`:''}${d.rnd?`<div class="pos-kv"><span>עיגול</span><b>${d.rnd>0?'+':'−'}${fmt(Math.abs(d.rnd))}</b></div>`:''}<div class="pos-kv big"><span>סה"כ</span><b id="rcptTotal">${fmt(d.gross+(d.rnd||0))}</b></div><div class="pos-kv"><span>מתוכו מע"מ 18%</span><b>${fmt(d.rnd&&PC()?PC().vatIn(d.gross+d.rnd).vat:d.vat)}</b></div>
 ${d.pays.map(p=>`<div class="pos-kv"><span>${E(M_NAME[p.m])}</span><b>${fmt(p.amt)}</b></div>`).join('')}${d.debt?`<div class="pos-kv"><span>הקפה</span><b>${fmt(d.debt)}</b></div>`:''}${d.chg?`<div class="pos-kv"><span>עודף</span><b>${fmt(d.chg)}</b></div>`:''}`}
 ${d.note?`<p class="pos-note">${E(d.note)}</p>`:''}<p class="pos-note">${UI().cfg('rcptQr')?'[QR להורדת הקבלה] ':''}${UI().cfg('rcptBarcode')?'[ברקוד מסמך '+E(((UI().cfg('bc.prefixes')||{}).rcpt||'')+d.no)+']':''}</p></div>`}
async function last(){const{modal}=UI();const d=S.last;if(!d)return;
 const v=await modal(`<div class="pos-sh"><h2>מכירה אחרונה</h2></div>${rcptHtml(d,false)}<div class="pos-grid2">${d.printed?'':'<button class="pos-b g" data-v="orig">הדפסת קבלה</button>'}<button class="pos-b g" data-v="copy">הדפסת עותק</button>${UI().cfg('giftRcpt')?'<button class="pos-b g" data-v="gift">קבלת מתנה</button>':''}<button class="pos-b g" data-v="send">שליחה ללקוח</button>${root.PosBizDoc&&d.custObj&&d.custObj.biz?'<button class="pos-b g" data-v="a4">הדפסת A4</button>':''}<button class="pos-b" data-v="no" data-def>סגירה</button></div>`,{label:'מכירה אחרונה',cls:'wide'});
 if(v==='orig'){if(S.ask&&S.ask.doc===d){S.ask=null;cart()}await docsFor(d);if(!d.printed){rcptOut(d,d.custObj);UI().toast('נשלח להדפסה')}}/* קבלה שלא הודפסה ('ask' / 'never') */
 if(v==='copy'){UI().Dev.print({kind:'sale',doc:d,copy:true});D().log('reprint',{no:d.no});UI().toast('נשלח להדפסה')}
 if(v==='gift'){UI().Dev.print({kind:'gift',doc:d});D().log('giftRcpt',{no:d.no});await modal(`<div class="pos-sh"><h2>קבלת מתנה</h2></div>${rcptHtml(d,true)}<button class="pos-b w" data-v="no" data-def>סגירה</button>`,{label:'קבלת מתנה'})}
 if(v==='a4'&&root.PosBizDoc)await root.PosBizDoc.a4Again(d);
 if(v==='send'){D().log('send',{no:d.no});if(root.PosBizDoc)await root.PosBizDoc.resend(d);else UI().toast('השליחה הדיגיטלית תגיע עם מודול הקבלות')}}
/* 8.12.2026: "חשבוניות קודמות" – מכירות היום מהרשימה במכשיר (PosData.findSales/getSales; אין רשימה מהשרת), חיפוש לפי מספר / סכום / שם, והדפסת עותק */
const dayKey=t=>{const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
async function todaySales(){const d=D();let L=[];try{L=typeof d.findSales==='function'?await d.findSales({day:dayKey(Date.now())}):typeof d.getSales==='function'?await d.getSales():[]}catch(e){L=[]}
 return(L||[]).filter(x=>x&&Array.isArray(x.lines)&&!x.rej)}
function histFilter(L,q){q=String(q||'').trim();if(!q)return L;const lo=q.toLowerCase(),dg=q.replace(/\D/g,''),amt=/^[0-9]+([.,][0-9]{1,2})?$/.test(q)?UI().parseAmt(q):null;
 return L.filter(x=>(dg&&dg===q&&(String(x.no||'').includes(dg)||String(x.id||'').includes(dg)||(Array.isArray(x.docs)&&x.docs.some(y=>String(y.no||'').includes(dg)))))||(amt!=null&&(x.gross===amt||x.gross+(x.rnd||0)===amt))||
  (x.custName&&String(x.custName).toLowerCase().includes(lo))||x.lines.some(l=>String(l.name||'').toLowerCase().includes(lo)))}
async function hist(){const{modal,E,fmt,hm,cfg}=UI();const L=await todaySales();if(!S.open)return;
 const row=(x,i)=>`<button class="pos-kv pos-pick" data-v="s${i}" aria-label="מכירה ${E(x.no)} ${fmt(x.gross+(x.rnd||0))}"><span>${E(docTxt(x))} <small>${hm(x.at)}${x.custName?' · '+E(x.custName):''}${x.ecn?' · מוכר: '+E(x.ecn):''} · ${x.lines.length} שורות${x.sync&&x.sync!=='✓'?' · '+(x.sync==='T'?'תרגול':x.sync==='!'?'שגיאה':'ממתינה'):''}</small></span><b>${fmt(x.gross+(x.rnd||0))}</b></button>`;
 const listH=q=>{const F=histFilter(L,q);return F.length?F.map(x=>row(x,L.indexOf(x))).join(''):'<div class="pos-empty">'+(L.length?'לא נמצאה מכירה':'אין מכירות היום')+'</div>'};
 const v=await modal(`<div class="pos-sh"><h2>חשבוניות קודמות – היום</h2></div><label class="pos-f"><span>חיפוש: מספר, סכום או שם</span><input id="hQ" type="search" autocomplete="off" aria-label="חיפוש מכירה לפי מספר, סכום או שם"></label><div class="pos-rl" id="hL" aria-live="polite">${listH('')}</div><button class="pos-b g w" data-v="no">סגירה</button>`,
  {label:'חשבוניות קודמות',cls:'wide',init:w=>w.addEventListener('input',ev=>{if(ev.target.id==='hQ')w.querySelector('#hL').innerHTML=listH(ev.target.value)})});
 if(!v||v==='no'||!S.open)return;const x=L[+String(v).slice(1)];if(!x)return;
 const s=S.sess||{},me=s.cashier||{};const d=Object.assign({},x,{cashierNo:x.cashierNo!=null?x.cashierNo:(x.cashier&&x.cashier===me.id?me.no:''),cashierName:x.cashierName||(x.cashier&&x.cashier===me.id?String(me.name||'').slice(0,40):''),fmt:'r'+(cfg('rcptWidth')||80)});
 if(!(Array.isArray(d.docs)&&d.docs.length)&&d.sync!=='T')d.docPend=true;
 const a=await modal(`<div class="pos-sh"><h2>מכירה ${E(d.no)}</h2></div>${rcptHtml(d,false)}<div class="pos-grid2"><button class="pos-b g" data-v="copy">הדפסת עותק</button><button class="pos-b" data-v="no" data-def>סגירה</button></div>`,{label:'מכירה '+d.no,cls:'wide'});
 if(a!=='copy')return;await docsFor(d);UI().Dev.print({kind:'sale',doc:d,copy:true});D().log('reprint',{no:d.no,from:'hist'});UI().toast('נשלח להדפסה')}
async function ret(prefill){const r=await root.PosRet.open({role:role(),prefill});if(!r)return;
 /* POS:W2: החזרה שעוד לא אושרה בשרת (בלי רשת) – בתור: בלי קבלה, בלי מגירה ובלי כסף עד שהשרת מאשר (ב ה15). האישור מגיע בהודעה (pos-w2.js) */
 if(r.r&&r.r.pend){UI().toast('אין רשת – ההחזרה ממתינה לאישור השרת. אין להחזיר כסף עד שתופיע הודעה שאושרה','warn');refresh();return}
 UI().Dev.print({kind:'ret',doc:Object.assign({},r.ret,r.r)});
 /* המגירה – לפי מה שהשרת אישר במזומן (במצב תרגול – לפי החישוב במכשיר) */
 const cash=r.r&&Array.isArray(r.r.refunds)?r.r.refunds.filter(x=>x.m==='cash').reduce((a,x)=>a+x.amt,0):(r.ret.byM.cash||0);
 if(cash>0)UI().Dev.openDrawer('refund');UI().toast('ההחזרה נשמרה: '+UI().fmt(r.r&&r.r.amt!=null?r.r.amt:r.ret.total));
 /* 14.12.2026: החזר באשראי + מסוף במחשב החנות → זיכוי במסוף מכאן (השרת: סכום = ההחזר באשראי, פעם אחת) */
 const card=r.r&&Array.isArray(r.r.refunds)?r.r.refunds.filter(x=>x.m==='card').reduce((a,x)=>a+x.amt,0):0;
 if(card>0&&r.r.id&&root.PosPay&&root.PosPay.termRefund)try{await root.PosPay.termRefund({ret:r.r.id,amt:card})}catch(e){}
 refresh()}

/* ברקוד לא מוכר (א 5.7): הוספה מהירה – המוצר נוצר, נמכר באותה מכירה, מסומן fromPos והמנהל מקבל התראה */
async function unknown(code){const{cfg,modal,E,parseAmt,toast}=UI();if(cfg('bc.unknown')!=='quickAdd'||cfg('bc.cashierCreate')==='never'){toast('ברקוד לא מוכר: '+code,'bad');return}
 const v=await modal(`<div class="pos-sh"><h2>ברקוד לא מוכר</h2></div><p class="pos-note" dir="ltr">${E(code)}</p><label class="pos-f"><span>שם המוצר</span><input id="uName" data-autof maxlength="40" aria-label="שם המוצר"></label><label class="pos-f"><span>מחיר (₪)</span><input id="uAmt" inputmode="decimal" dir="ltr" aria-label="מחיר"></label><div class="pos-row2"><button class="pos-b g" data-v="no">ביטול</button><button class="pos-b" data-v="ok" data-def>הוספה ומכירה</button></div>`,
  {label:'הוספה מהירה',check:w=>{if(!w.querySelector('#uName').value.trim()||!(parseAmt(w.querySelector('#uAmt').value)>0)){toast('חסר שם או מחיר','bad');return false}},read:(w,v)=>v==='ok'?{name:w.querySelector('#uName').value.trim(),price:parseAmt(w.querySelector('#uAmt').value)}:null});
 if(!v)return;try{const p=await D().quickAdd({barcode:code,name:v.name,price:v.price});addP(p)}catch(e){toast(e&&e.message||'ההוספה נכשלה','bad')}}

/* ---------- אירועים ---------- */
function onClick(ev){if(S.q&&R&&!ev.target.closest('.pos-search,.pos-modal'))setQ('');/* לחיצה מחוץ לחיפוש סוגרת את הרשימה הנפתחת */
 const b=ev.target.closest('[data-pa]');if(!b||!R||!R.contains(b)||b.disabled||b.closest('.pos-modal'))return;const a=b.dataset.pa,k=b.dataset.k;
 switch(a){
  case'add':{const dd=b.dataset.src==='dd',p=(dd?S.dd:S.res)[+b.dataset.i];if(p){if(dd){setQ('');focusQ()}addP(p)}break}
  case'tiles':showTiles();break;
  case'free':addP({id:'_free',name:'סכום חופשי',free:true});break;
  case'addp':D().getProduct(b.dataset.v).then(p=>{if(p)addP(p);else UI().toast('המוצר לא נמצא','bad')}).catch(()=>{});break;
  case'payM':pay(b.dataset.v);break;
  case'club':pickCust('club');break;
  case'once':pickCust('once');break;
  case'uncust':S.cust=null;cart();cust();break;
  case'query':query();break;
  case'cat':showCat(b.dataset.v);break;
  case'qty':{const l=S.cart.find(x=>x.key===k);if(l)setQty(k,l.qty+ +b.dataset.d);break}
  case'del':delLine(k);break;
  case'clear':clearCart();break;
  case'undo':undo();break;
  case'price':linePrice(k);break;
  case'pay':pay();break;
  case'payQ':pay(b.dataset.v);break;
  case'drawer':noSale();break;
  case'rcptY':rcptAsk(true);break;
  case'rcptN':rcptAsk(false);break;
  case'cust':pickCust();break;
  case'note':note();break;
  case'disc':discount();break;
  case'undisc':S.manDisc=null;D().log('discOff',{});cart();cust();break;
  case'park':park();break;
  case'nav':if(b.dataset.v==='ret')ret();else if(b.dataset.v==='park')parks();else if(b.dataset.v==='hist')hist();break;
  case'last':last();break;
  case'exit':close();break;
 }}
function onInput(ev){const t=ev.target;if(t.id==='posQ'){const q=t.value;requestAnimationFrame(()=>{if(S.open&&q===t.value)doSearch(q)})}}
function onChange(ev){const t=ev.target;if(t.dataset&&t.dataset.pq!=null)setQty(t.dataset.pq,t.value)}
/* מקלדת (שלב הלכידה): סורק → הוספה (או לחלון ההחזרה); Enter בחיפוש → הוספה; F2 חיפוש, F9 השהיה, F12 תשלום; Esc – חזרה */
function onKey(ev){if(!S.open)return;const now=ev.timeStamp||performance.now(),t=ev.target,{cfg}=UI();
 const code=scan.feed(ev.key,now);
 if(code&&!(t&&t.id==='payCode')){ev.preventDefault();ev.stopPropagation();if(t&&t.tagName==='INPUT'&&typeof t.value==='string'){t.value=root.PosScan.unscan(t.value,code);if(t.id==='posQ')doSearch(t.value)}onScan(code);return}
 if(ev.key==='Escape'){ev.preventDefault();back();return}
 if(cfg('kbdKeys')&&!UI().UI.stack.length){if(ev.key==='F2'){ev.preventDefault();focusQ();return}if(ev.key==='F9'){ev.preventDefault();park();return}if(ev.key==='F12'){ev.preventDefault();pay();return}}
 if((ev.key==='ArrowDown'||ev.key==='ArrowUp')&&t&&t.id==='posQ'&&S.dd.length&&S.ddq===S.q){ev.preventDefault();S.hi=(S.hi+(ev.key==='ArrowDown'?1:-1)+S.dd.length)%S.dd.length;dd();return}
 if(ev.key==='Enter'&&t&&t.id==='posQ'){ev.preventDefault();enterQ(t);return}
 if(ev.key==='Enter'&&t&&t.dataset&&t.dataset.pq!=null){ev.preventDefault();setQty(t.dataset.pq,t.value);focusQ();return}
 if(!UI().UI.stack.length&&ev.key.length===1&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey&&!(t&&/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))focusQ()}
/* Enter בחיפוש: ברקוד מדויק → הוספה; אחרת – השורה המסומנת ברשימה הנפתחת (רק אם הרשימה היא של הטקסט הנוכחי) */
async function enterQ(t){const q=t.value.trim();if(!q)return;let p=await D().byBarcode(q);const cur=S.ddq===q;if(!p&&cur&&S.hi>=0)p=S.dd[S.hi]||null;if(!p&&cur&&S.dd.length===1)p=S.dd[0];if(p){addP(p);t.value='';doSearch('');return}
 if(/^\d{8,14}$/.test(q)){t.value='';doSearch('');return unknown(q)}UI().toast(cur&&S.dd.length?'בחרו מוצר מהרשימה':'לא נמצא: '+q)}
async function onScan(code){const top=UI().UI.stack[UI().UI.stack.length-1];if(top){if(typeof top._scan==='function')top._scan(code);else UI().toast('סיימו את החלון הפתוח לפני סריקה');return}
 const pre=(UI().cfg('bc.prefixes')||{}).rcpt;if(pre&&code.startsWith(pre)&&!(await D().byBarcode(code))){if(!S.cart.length)return ret(code);UI().toast('סריקת קבלה – סיימו קודם את העגלה');return}
 const p=await D().byBarcode(code);if(!p){if(UI().cfg('bc.beep'))UI().Dev.beep('bad');return unknown(code)}addP(p)}

/* ---------- חיבור לאפליקציה ---------- */
root.posOpen=open;root.posClose=()=>close();root.POS_DEBUG={S,calc};
if(typeof ACT!=='undefined')ACT.posOpen=()=>open();
/* כפתור חזרה / החלקה: בזמן שהקופה פתוחה – מטופלים בתוך הקופה */
if(typeof root.goBack==='function'){const g0=root.goBack;root.goBack=function(){if(S.open)return back();return g0.apply(this,arguments)}}
/* מסך "קופה" של שלב 0 (pos-base.js): כשהמכשיר רשום כקופה פעילה – כפתור פתיחה. בנתונים מדומים – כפתור תצוגה מקדימה גם בלי רישום */
if(typeof V!=='undefined'&&typeof V.pos==='function'){const p0=V.pos;V.pos=function(){const r=p0.apply(this,arguments);try{if(r&&typeof r.h==='string'&&!r.h.includes('התכונה לא פעילה')){
 const btn=`<button class="btn w" data-a="posOpen" style="margin-top:10px">פתיחת הקופה</button>`;
 if(r.h.includes('מסך המכירה ייפתח כאן בשלב הבא'))r.h=r.h.replace(/<p class="note" style="margin:0">מסך המכירה ייפתח כאן בשלב הבא\.<\/p>/,btn);
 else if(root.PosData&&root.PosData.isMock&&!r.h.includes('טוען'))r.h+=`<div class="card"><p class="note" style="margin:0">תצוגה מקדימה – נתונים מדומים בלבד, שום דבר לא נשמר בעסק.</p>${btn}</div>`}}catch(e){}return r}}
})(typeof window!=='undefined'?window:globalThis);
