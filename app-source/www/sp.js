/* ספיישל פרינט – שלבים 7א+7ב: ממשק (תוספת sp). נטען אחרי sp-calc.js ו-bake-cost.js. מסך אחד V.sp עם לשוניות:
   ראשי, לקוחות, חבילות, ניהול (מנהל), הדפסה חדשה, יומן. מקור העיצוב והזרימות: special-print-original.html.
   מי רואה: רק כש-bzF('sp') && bzB() ובלי מצב ניהול. מנהל/מנהל־על תמיד; עובד – רק עם perms.sp.
   נתונים: קריאה בלבד מ-b/{bizId}/spc,spp,spl,spcfg דרך fsx. כל כתיבה רק דרך פונקציות השרת (שכבת SP.api למטה – נקודה אחת להתאמת החוזה).
   כסף: אגורות (שלמים) ב-spp.bal/price ו-spl.cost/amt; בתצוגה שקלים. ערכי מחירון (spcfg/main.types/items) – שקלים עשרוניים (כמו בשרת).
   עלות בתצוגה (preview) היא הערכה בלבד (SpCalc, זהה לשרת); השרת מחשב ומחייב. אין חיבור – צפייה בלבד, פעולות כסף חסומות.
   7ב: חוזה השרת בפועל (תוצרים/2-3, 4, 5, 6-8), הערכת עלות מ-SpCalc, הגדרות מייל / Gmail, מייל לפי מצב (אוטומטי/לשאול/כבוי), קישור לאזור אישי, PDF מקומי (vendor/html2pdf), כניסה בתפריט "עוד". */
(function(){'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined'||typeof FRM==='undefined'||typeof fsx!=='function'||typeof bzF!=='function'||typeof fnCall!=='function'||typeof SpCalc==='undefined')return;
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
const biz=()=>{const b=(D.cfg&&D.cfg.biz)||{};return{n:b.name||b.n||'ספיישל פרינט',ph:b.phone||b.ph||''}};
const COLS=['#00a0e0','#e6007e','#ffd200','#9aa0a6','#7c3aed','#f97316','#16a34a'];
const CHS=[['mail','מייל'],['wa','וואטסאפ'],['both','שניהם'],['none','בלי']];
const chOf=c=>['mail','wa','both','none'].includes(c&&c.ch)?c.ch:(c&&c.em?'mail':'none');
const chSel=(v,nm)=>`<label class="f"><span>איך לשלוח הודעות ללקוח</span><select name="${nm||'ch'}"><option value="">לפי ברירת מחדל (מייל אם יש כתובת)</option>${CHS.map(([k,t])=>`<option value="${k}"${v===k?' selected':''}>${t}</option>`).join('')}</select></label>`;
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
+'.sp-cb{display:flex;gap:8px;align-items:center;margin:6px 0}.sp-cb input{width:22px;height:22px}'
+'.sp-draft{white-space:pre-wrap;overflow-wrap:anywhere;max-height:40vh;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:8px;margin:8px 0;font-size:.85rem}'
+'.sp-ok{color:var(--inc);font-weight:600}.sp-url{width:100%;direction:ltr;font-size:.8rem}'
+'.sp-wt{border:1px solid var(--line);border-radius:10px;padding:6px 8px;margin:6px 0}.sp-wt b{display:block;margin-bottom:2px}'
+'.sp-pdf{position:fixed;left:-10000px;top:0;width:760px;background:#fff;color:#000;direction:rtl;padding:16px;font-family:Arial,sans-serif}.sp-pdf *{color:#000!important;background:transparent!important;border-color:#999!important;box-shadow:none!important}.sp-pdf .btn,.sp-pdf .sp-acts{display:none!important}'
+'.spx{--sp1:#00a0e0;--sp2:#e6007e;--sp3:#ffd200;--sp4:#1b1d22;--sp1t:#0b1a22;--sp2t:#fff;--pr:var(--sp1);--pk:var(--sp2);--yl:var(--sp3)}'
+'.sp-cmyk{height:6px;border-radius:3px;margin:0 0 10px;background:linear-gradient(90deg,var(--sp4) 25%,var(--sp3) 25% 50%,var(--sp2) 50% 75%,var(--sp1) 75%)}'
+'.sp-hd{display:flex;align-items:center;gap:10px;margin:0 0 10px}.sp-logo{width:38px;height:38px;border-radius:12px;flex:none;background:conic-gradient(var(--sp1) 0 25%,var(--sp2) 0 50%,var(--sp3) 0 75%,var(--sp4) 0);display:grid;place-items:center}.sp-logo i{width:18px;height:18px;border-radius:50%;background:var(--card)}'
+'.sp-hd b{display:block;font-size:1.05rem}.sp-hd small{display:block;color:var(--mut);font-size:.78rem}'
+'.spx .sp-tabs .chip.on,html[data-ds] .spx .sp-tabs .chip.on{background:var(--sp1);border-color:var(--sp1);color:var(--sp1t)}'
+'.spx .sp-sum>div{border-top:4px solid var(--sp1)}.spx .sp-sum>div:nth-child(2){border-top-color:var(--sp2)}.spx .sp-sum>div:nth-child(3){border-top-color:var(--sp3)}.spx .sp-sum>div:nth-child(4){border-top-color:var(--ink)}'
+'.spx .sp-sum>div:nth-child(1){background:color-mix(in srgb,var(--sp1) 10%,var(--card))}.spx .sp-sum>div:nth-child(2){background:color-mix(in srgb,var(--sp2) 10%,var(--card))}.spx .sp-sum>div:nth-child(3){background:color-mix(in srgb,var(--sp3) 16%,var(--card))}.spx .sp-sum>div:nth-child(4){background:color-mix(in srgb,var(--ink) 7%,var(--card))}'
+'.spx .sp-tile{border-top-width:7px;background:color-mix(in srgb,var(--c,var(--line)) 11%,var(--card))}.spx .sp-tile.on{outline-width:3px;background:color-mix(in srgb,var(--c,var(--line)) 22%,var(--card))}'
+'.spx .sp-tile>div:first-child{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;font-size:1.5rem;background:color-mix(in srgb,var(--c,var(--line)) 24%,transparent)}'
+'html .spx .sp-tile,html[data-ds] .spx .sp-tile{border-top-color:var(--c,var(--line))}html[data-ds] .spx .sp-tile.on{outline-color:var(--c,var(--line))}'
+'.spx .sp-chips span{background:var(--card)}.spx .sp-pc{background:color-mix(in srgb,var(--c,var(--line)) 8%,var(--card))}'
+'.spx .btn:not(.g):not(.r):not(.sp-wa),html[data-ds] .spx .btn:not(.g):not(.r):not(.sp-wa){background:var(--sp1);border-color:var(--sp1);color:var(--sp1t)}'
+'.spx .btn.g,html[data-ds] .spx .btn.g{background:color-mix(in srgb,var(--sp2) 9%,var(--card));border:2px solid var(--sp2);color:var(--ink)}'
+'.spx .sp-acts .btn:not(.g):not(.r):not(.sp-wa):nth-child(even){background:var(--sp2);border-color:var(--sp2);color:var(--sp2t)}'
+'.spx .tag{color:var(--ink);background:color-mix(in srgb,var(--sp1) 18%,var(--card));border-color:var(--sp1)}.spx .tag.t1{background:color-mix(in srgb,var(--sp3) 40%,var(--card));border-color:var(--sp3)}.spx .tag.t3{background:color-mix(in srgb,var(--inc) 20%,var(--card));border-color:var(--inc)}.spx .tag.t4{background:color-mix(in srgb,var(--bad) 20%,var(--card));border-color:var(--bad)}'
+'@media(min-width:901px){.sp-sum{grid-template-columns:repeat(4,minmax(0,1fr))}.sp-tabs .chip{flex:0 1 auto;padding:0 18px}.sp-tiles{grid-template-columns:repeat(3,minmax(0,1fr))}'
+'.sp-grid,#sp-cl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-items:start}.sp-grid .sp-pc{margin:0}'
+'#sp-cl .sp-row{border:1px solid var(--line);border-radius:12px;background:var(--bg);padding:10px}#sp-cl .sp-row:last-child{border:1px solid var(--line)}#sp-cl .empty{grid-column:1/-1}'
+'#sp-pf{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:20px;align-items:start}#sp-pf>h3{grid-column:1/-1}#sp-pf>label,#sp-pf>#sp-pg{grid-column:1}'
+'#sp-pf>.sp-pv{grid-column:2;grid-row:2/span 8;position:sticky;top:10px;border:1px solid var(--line);border-radius:12px;background:var(--bg);padding:12px;margin:0}#sp-pf>.btn{grid-column:1}'
+'.sp-h{font-size:.9rem}.sp-h th{color:var(--mut);font-weight:700;white-space:nowrap}.sp-h tr:nth-child(even) td{background:color-mix(in srgb,var(--line) 25%,transparent)}.sp-h td{padding:8px 8px}}';
document.head.appendChild(st)}}catch(e){}

/* ---------- שכבת קריאות לשרת (נקודה אחת להתאמת החוזה) ----------
   כל פונקציה מחזירה Promise<{ok:true,r:<תשובה>}|{ok:false,msg}>. reqId נוצר כאן לפעולות כסף (אותו reqId = חיוב אחד).
   שמות השדות הם ההנחה של שלב 7א; אם החוזה בשרת שונה – משנים רק את המילונים שכאן. */
const SPN={cust:'spCust',cfgSet:'spCfgSet',load:'spLoad',use:'spUse',void:'spVoid',adj:'spAdj',imp:'spImport',send:'spSend',gmail:'spGmail',link:'spLink'};
const PQ={};/* reqId שנשמר עד שהתקבלה תשובה מהשרת: ניסיון חוזר באותה פעולה לא יחייב פעמיים */
/* 2.12.2026 (משוב: "כל פעולה – אין חיבור לאינטרנט"): fnCall מסמן offline על כל כישלון של fetch – גם כשהאינטרנט תקין והשרת ענה בלי כותרות CORS
   (למשל 403/429/5xx של תשתית הפונקציות, לפני שהקוד רץ). כאן, רק כשהמכשיר מחובר: בדיקה שהשרת עונה בכלל (no-cors – תשובה "אטומה" = יש רשת),
   ואז ניסיון אחד באזור הישן (us-central1, אותו קוד בדיוק; reqId זהה – אין חיוב כפול). אם גם הוא נכשל – הודעה שמבחינה בין "אין אינטרנט" לבין "השרת לא ענה". */
const FN_OLD=()=>`https://us-central1-${FB.projectId}.cloudfunctions.net`;
async function fnOld(name,d){const t=await tok();let r,j=null;
 try{r=await fetch(FN_OLD()+'/'+name,{method:'POST',headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},body:JSON.stringify({data:d||{}})})}catch(e){const x=new Error('srv-net');x.offline=true;throw x}
 try{j=await r.json()}catch(e){}
 if(!r.ok||!j||j.error){const er=(j&&j.error)||{},x=new Error(admMsg(er,r.status));x.reason=er.details&&er.details.reason||'';throw x}return j.result}
async function fnSafe(name,d){try{return await fnCall(name,d)}catch(e){
 if(!(e&&e.offline)||navigator.onLine===false||EMU)throw e;
 let up=false;try{await fetch(FNB()+'/'+name,{method:'GET',mode:'no-cors',cache:'no-store'});up=true}catch(x){}
 if(!up)throw e;/* באמת אין רשת (או שהשרת חסום ברשת הזו) */
 const y=new Error('הפעולה נשלחה לשרת אבל התשובה לא הגיעה לדפדפן. ייתכן שהיא בוצעה – בדוק ברשימה לפני שתנסה שוב. פרטים: '+e.raw);y.srv=1;y.reason='srv-down';throw y}}
async function call(name,data,money){
 if(!on())return{ok:false,msg:'אין הרשאה'};
 if(D.busy&&Date.now()-D.busy<45e3)return{ok:false,msg:'פעולה קודמת עדיין מתבצעת'};/* חיבור תקוע לא נועל את המסך יותר מ־45 שניות */
 if(navigator.onLine===false){toast('אין חיבור – אפשר רק לצפות. פעולות כסף דורשות חיבור לאינטרנט');return{ok:false,msg:'אין חיבור',offline:true}}
 const d=Object.assign({},data);let sg='';
 if(money&&!d.reqId){sg=name+'|'+JSON.stringify(d);d.reqId=PQ[sg]||(PQ[sg]=rid('r'))}
 const bt=D.busy=Date.now();
 try{const r=await fnSafe(SPN[name]||name,d);if(sg)delete PQ[sg];return{ok:true,r,reqId:d.reqId}}
 catch(e){if(sg&&e&&e.reason&&e.reason!=='internal'&&e.reason!=='srv-down')delete PQ[sg];if(e&&e.reason==='expired'){setTimeout(()=>{try{load(1)}catch(x){}},0);return{ok:false,msg:EXPM,reason:'expired'}}
  return{ok:false,msg:(e&&e.offline)?'אין חיבור לאינטרנט':String((e&&e.message)||e),reason:(e&&e.reason)||'',offline:!!(e&&e.offline)}}
 finally{if(D.busy===bt)D.busy=0}}
/* הגדרות (מחירון, פריטים, מייל): השרת מחליף את כל המפה / הרשימה, לכן קוראים קודם את המצב העדכני ומשנים רק את הנדרש */
async function cfgBase(){const g=await fsx('/spcfg/main').catch(e=>{if(e&&e.code===404)return null;throw e});return decCfg(g)}
const SRV_T=['n','price','pay','c','b','a3c','thin','thick','col','ic'];
const srvType=P=>{const o={};SRV_T.forEach(k=>{if(P[k]===undefined||(k==='a3c'&&P[k]==null))return;o[k]=P[k]});
 if(!/^(#[0-9a-fA-F]{3,8}|var\(--[a-z]{1,10}\))$/.test(String(o.col||'')))delete o.col;return o};
const srvTypes=T=>Object.fromEntries(Object.entries(T).map(([k,P])=>[k,srvType(P)]));
const srvItem=i=>{const o={id:i.id,name:i.n,price:i.price,mode:i.mode};if(i.pk)o.pk=i.pk;return o};
async function cfgWrite(fn){if(!on()||!mgr())return{ok:false,msg:'אין הרשאה'};
 let b;try{b=await cfgBase()}catch(e){return{ok:false,msg:(e&&e.offline)?'אין חיבור לאינטרנט':'קריאת ההגדרות נכשלה',offline:!!(e&&e.offline)}}
 const x=fn(b);if(x.err)return{ok:false,msg:x.err};return call('cfgSet',x.d)}
async function importRows(mode,rows,hdr){/* השרת מקבל עד 100 שורות בקריאה; בראש כל קבוצה שורת כותרת, כדי ששורת נתונים ששמה מתחיל ב"שם/לקוח" לא תידלג */
 const out={added:0,skipped:0,made:0,err:[]};
 for(let i=0;i<rows.length;i+=99){const chunk=rows.slice(i,i+99);
  const r=await call('imp',{mode,rows:[['שם']].concat(chunk),line0:Math.max(1,i+(hdr?2:1)),reqId:rid('r')});
  if(!r.ok)return{ok:false,msg:r.msg,part:out};
  const o=r.r||{};out.added+=o.added||0;out.skipped+=o.skipped||0;out.made+=o.made||0;(o.err||[]).forEach(e=>out.err.push(e))}
 return{ok:true,r:out}}
const API={
 cust:d=>d.id?(d.off?call('cust',{op:'del',id:d.id}):call('cust',Object.assign({op:'set'},d))):call('cust',Object.assign({op:'add'},d),1),
 custAll:()=>call('cust',{op:'delAll',sure:'all'},1),            /* 2.12: מחיקה רכה של כל הלקוחות (מנהל) -> {n,batch} */
 undel:d=>call('cust',Object.assign({op:'undel'},d)),               /* 2.12: {id} | {batch} – שחזור לקוח שנמחק (מנהל) -> {n} */
 cfgType:(key,v)=>cfgWrite(b=>{const t=Object.assign({},b.types);t[key]=v;return{d:{types:srvTypes(t)}}}),   /* v:{n,ic,price,pay,c,b,a3c,thin,thick,col} (שקלים) */
 cfgTypeDel:key=>cfgWrite(b=>{if(b.items.some(i=>i.pk===key))return{err:'יש מוצרים ששייכים לסוג הזה. מחקו אותם קודם.'};const t=Object.assign({},b.types);delete t[key];
  return Object.keys(t).length?{d:{types:srvTypes(t)}}:{err:'חייב להישאר סוג חבילה אחד לפחות'}}),
 cfgItem:(id,v)=>cfgWrite(b=>{const o=Object.assign({id},v);const L=b.items.some(i=>i.id===id)?b.items.map(i=>i.id===id?o:i):b.items.concat([o]);return{d:{items:L.map(srvItem)}}}),   /* v:{n,price,mode:'page'|'unit',pk?} */
 cfgItemDel:id=>cfgWrite(b=>({d:{items:b.items.filter(i=>i.id!==id).map(srvItem)}})),
 cfgMinp:v=>call('cfgSet',{minp:v}),   /* 2.12: מינימום דפים להדפסה רגילה, 0–1000 (מנהל) */
 cfgMail:v=>call('cfgSet',{mail:v}),
 cfgMsg:(mail,wa)=>call('cfgSet',{mail:mail,wa:wa}),   /* הודעות ללקוח: מצבי מייל + תבניות וואטסאפ (wa מחליף את כל המפה) */
 load:d=>call('load',d,1),                                  /* {c | cust:{n,ph,em}, t, start} -> {id,p,c,price,bal,exp,mail?} */
 use:d=>call('use',d,1),                                    /* {p,size,mode,paper,qty,act?,item?,iq?,note} -> {id,cost,bal,low,mail?} */
 void:d=>call('void',d,1),                                  /* {l} -> {id,cost,bal,mail?} */
 adj:d=>call('adj',d,1),                                    /* {p, delta(אגורות), note} או {p, to, note} או (2.12) {p, start} -> {id,bal,c,mail?,exp?} */
 imp:(mode,rows,hdr)=>importRows(mode,rows,hdr),            /* -> {added,skipped,made,err[]} */
 send:d=>call('send',d,1),                                  /* {kind:'use|load|void|adj|rep|link|pl',l|c,reqId,ch?:'mail',op?:'text'} -> {st:'sent|fail|none|dup|text',via?,fb?,wa?} */
 gmail:d=>call('gmail',d),                                  /* {op:'status|connect|disconnect|test'} (מנהל) */
 link:d=>call('link',d)                                     /* {op:'make|renew|void|status', c} (מנהל) */
};

/* ---------- נתונים ---------- */
const fresh=()=>({who:who(),C:null,P:null,L:null,cfg:null,b:0,err:'',at:0,off:0,tab:'home',sel:{},q:'',busy:0,gmS:null,gmBusy:'',gmMsg:'',gmTry:0});
let D=fresh();
const chk=()=>{if(D.who!==who())D=fresh()};
const decC=d=>{const f=d.fields||{};return{id:idOf(d),n:String(fvj(f.n)||''),ph:String(fvj(f.ph)||''),em:String(fvj(f.em)||''),ch:String(fvj(f.ch)||''),noMail:fvj(f.noMail)===true,off:fvj(f.off)===true,at:tms(fvj(f.at))}};
const decP=d=>{const f=d.fields||{};return{id:idOf(d),c:String(fvj(f.c)||''),t:String(fvj(f.t)||''),start:d10(fvj(f.start)),exp:d10(fvj(f.exp)),price:+fvj(f.price)||0,bal:+fvj(f.bal)||0,tn:String(fvj(f.tn)||''),wiped:+fvj(f.wiped)||0,wipedOn:d10(fvj(f.wipedOn)),at:tms(fvj(f.at))}};
const decL=d=>{const f=d.fields||{};return{id:idOf(d),p:String(fvj(f.p)||''),c:String(fvj(f.c)||''),k:String(fvj(f.k)||'use'),size:String(fvj(f.size)||''),mode:String(fvj(f.mode)||''),paper:String(fvj(f.paper)||'reg'),qty:+fvj(f.qty)||0,cost:+fvj(f.cost)||0,item:String(fvj(f.item)||''),act:String(fvj(f.act)||''),actName:String(fvj(f.actName)||''),itemName:String(fvj(f.itemName)||''),iq:+fvj(f.iq)||0,amt:+fvj(f.amt)||0,bal:+fvj(f.bal)||0,wiped:+fvj(f.wiped)||0,note:String(fvj(f.note)||''),at:tms(fvj(f.at)),by:String(fvj(f.by)||''),void:fvj(f.void)===true,reqId:String(fvj(f.reqId)||'')}};
function decCfg(d){const f=(d&&d.fields)||{},o={};Object.keys(f).forEach(k=>{o[k]=fvj(f[k])});
 const tp={};Object.entries(o.types||{}).forEach(([k,v])=>{if(ID.test(k)&&v&&typeof v==='object')tp[k]=v});
 const dt=!Object.keys(tp).length;/* אין מחירון שמור: השרת משתמש בסוגי ברירת המחדל של המקור */
 const mg=SpCalc.migCfg({types:dt?null:tp,items:Array.isArray(o.items)?o.items:[],mig:o.mig});/* 1.12.2026: הגירת mig25–27 בזיכרון, כמו בשרת */
 const it=[];const src=mg.items;/* בשרת: מערך {id,name,price,a3?,mode,pk?,ic?}; בתצוגה n=name */
 src.forEach(v=>{if(v&&typeof v==='object'&&ID.test(String(v.id||'')))it.push(Object.assign({},v,{n:String(v.name||v.n||'')}))});
 return Object.assign({},o,{types:mg.types,items:it,defTypes:dt})}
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
const colOf=P=>/^(#[0-9a-fA-F]{3,8}|var\(--[a-z]{1,10}\))$/.test(String(P&&P.col||''))?P.col:'var(--acc)';
const lg=()=>D.L||[];
const logsOf=pid=>lg().filter(l=>l.p===pid&&!l.void&&l.k==='use');

/* ---------- חישוב והערכת עלות (תצוגה בלבד; החיוב בשרת) ---------- */
const td=()=>SpCalc.ilDay();
function pkStatus(p){const s=SpCalc.pkStatus(p,td());return[s[0],{bad:'t4',warn:'t1',ok:'t3'}[s[1]]||'t3']}
const live=p=>SpCalc.live(p,td());
const expd=p=>!!p.exp&&SpCalc.daysLeft(p.exp,td())<0;
const EXPM='הכרטיסייה פגה – אפשר למכור כרטיסייה חדשה';
const low=p=>SpCalc.isLow(p,td());
function pvCost(x){/* אגורות או null – SpCalc, זהה לשרת (תצוגה בלבד) */
 const t=pack(x.p);if(!t)return null;return SpCalc.totAg(x,types()[t.t],items())}
function pvCheck(x){const t=pack(x.p);if(!t)return'לא נבחרה חבילה.';const e=SpCalc.checkUse(x,t,types()[t.t],items(),td(),D.cfg&&D.cfg.minp);return e?e.msg:null}
const opT=l=>l.act?l.qty+' × '+(l.actName||'פעילות'):l.qty+' × '+l.size+' '+(l.mode==='c'?'צבע':'ש״ל')+(l.item?' + '+(l.itemName||'פריט'):'');
const opM=l=>l.act?l.qty+' × '+(l.actName||'פעילות'):l.qty+' דפי '+l.size+' '+(l.mode==='c'?'צבע':'ש״ל')+(l.item?' + '+(l.itemName||'פריט'):'');
const KN={load:'טעינה',adj:'תיקון יתרה',void:'ביטול',exp:'נמחקה בתום התוקף',imp:'ייבוא'};
const kn=l=>l.k==='use'?opT(l):(l.k==='exp'?'היתרה ('+m(l.wiped||-l.amt)+') נמחקה בתום התוקף':(KN[l.k]||l.k));
const amtOf=l=>l.k==='use'?m(l.cost):(l.amt?(l.amt>0?'+':'−')+m(Math.abs(l.amt)):'—');
const wipeNote=p=>p.wiped>0?'<p class="sp-er">היתרה ('+esc(m(p.wiped))+') נמחקה בתום התוקף'+(p.wipedOn?' ('+esc(p.wipedOn)+')':'')+'</p>':'';
const PN={reg:'רגיל',thin:'כרומו דק',thick:'כרומו עבה'};

/* ---------- הודעות (WhatsApp / העתקה) ---------- */
function hist(p){const L=logsOf(p.id).slice(0,5);return L.length?'\n\nהיסטוריה אחרונה:\n'+L.map(l=>'• '+ts(l.at).split(',')[0]+' – '+opM(l)+' – '+m(l.cost)).join('\n'):''}
const sign=()=>'\n\n'+biz().n+(biz().ph?' · '+biz().ph:'');
function useMsg(l){const p=pack(l.p)||{},c=cust(p.c)||{};
 return 'שלום '+(c.n||'')+',\nהשתמשת כעת בחבילת ההדפסה ('+tn(p.t)+') בסך '+m(l.cost)+' – '+opM(l)+'.\n\nיתרתך: '+m(p.bal)+'\nהחבילה בתוקף עד: '+p.exp+hist(p)+sign()}
function renewMsg(p){const c=cust(p.c)||{};
 return 'שלום '+(c.n||'')+',\nיתרת חבילת ההדפסה שלך ('+tn(p.t)+') ירדה ל־'+m(p.bal)+' בלבד – כ־'+Math.round(p.bal/(p.price||1)*100)+'% מהחבילה.\nהתוקף עד: '+p.exp+'\n\nהאם תרצה לחדש את החבילה?\nנשמח לעמוד לרשותך.'+sign()}
function stmt(p){const c=cust(p.c)||{},d=dl(p.exp);
 let t='שלום '+(c.n||'')+',\nעדכון יתרה – '+biz().n+'\nחבילה: '+tn(p.t)+'\nיתרה נוכחית: '+m(p.bal)+' (מתוך '+m(p.price)+')\nתוקף עד: '+p.exp;
 if(d<0)t+='\nתוקף החבילה פג.';else if(d<=60)t+='\nשימו לב: נותרו '+d+' ימים לתוקף החבילה.';
 if(p.bal<p.price*0.1)t+='\nהיתרה עומדת להיגמר – אפשר לחדש חבילה.';
 return t+hist(p)+sign()}
function repMsg(c){const ps=packsL().filter(p=>p.c===c.id),ids=new Set(ps.map(p=>p.id)),L=lg().filter(l=>ids.has(l.p)&&!l.void&&l.k==='use'),lv=ps.filter(live);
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
const TABS=[['home','🏠','ראשי'],['cust','👥','לקוחות'],['packs','📦','חבילות'],['types','⚙️','ניהול'],['print','🖨️','הדפסה'],['log','📋','יומן'],['mail','✉️','מייל']];
function head(){let h='';
 if(D.err==='no')h+='<div class="card"><p>אין גישה לנתוני ספיישל פרינט בענן (ההרשאה או התוספת עוד לא הופעלו).</p></div>';
 else if(D.err)h+=`<div class="card"><p>${esc(D.err)}</p><button class="btn g" data-a="spRe">נסה שוב</button></div>`;
 if(D.off)h+='<p class="note">אין חיבור – מוצגים הנתונים האחרונים מהמכשיר. אפשר לצפות בלבד; פעולות כסף דורשות חיבור.</p>';
 return h}
function stats(){const lv=packsL().filter(live),used=lg().filter(l=>!l.void&&l.k==='use').reduce((a,l)=>a+l.cost,0);
 return`<div class="sp-sum"><div><small>לקוחות</small><b>${custs().length}</b></div><div><small>חבילות פעילות</small><b>${lv.length}</b></div>
 <div><small>יתרת לקוחות כוללת</small><b>${m(lv.reduce((a,p)=>a+p.bal,0))}</b></div><div><small>עד כה נוצלו</small><b>${m(used)}</b></div></div>`}
V.sp=()=>{const T='ספיישל פרינט';if(!on())return{t:T,h:'<div class="empty">המסך זמין כשהתוספת "ספיישל פרינט" פעילה, למנהל ולעובד עם הרשאה</div>'};
 chk();if(!D.C&&!D.b){cacheLoad();load(1)}else load();
 let tab=D.tab;if((tab==='types'||tab==='mail')&&!mgr())tab='home';
 const body=D.C?({home:vHome,cust:vCust,packs:vPacks,types:vTypes,print:vPrint,log:vLog,rep:vRep,mail:vMail}[tab]||vHome)():(D.err?'':'<div class="empty">טוען…</div>');
 const tabs=TABS.filter(t=>(t[0]!=='types'&&t[0]!=='mail')||mgr()).map(([k,i,l])=>`<button class="chip${tab===k?' on':''}" data-a="spTab" data-k="${k}" aria-pressed="${tab===k}">${i} ${l}</button>`).join('');
 setTimeout(()=>{try{if(tab==='print'){pfRestore();pvUpd()}if(tab==='packs')sellInfo();if(tab==='mail'&&!D.gmTry)gmStatus()}catch(e){}},0);
 return{t:T,s:'כרטיסיות הדפסה',h:`<div class="spx"${spBr()}><div class="sp-cmyk"></div><div class="sp-hd"><span class="sp-logo"><i></i></span><div><b>${T}</b><small>כרטיסיות הדפסה</small></div></div>`+head()+`<div class="sp-tabs" role="tablist">${tabs}</div>`+(tab==='home'||tab==='cust'||tab==='packs'?stats():'')+body+'</div>'}};
/* מיתוג עסק (--acc/--acc2 נקבעים על ה-root רק אם יש מיתוג): sp1/sp2 נלקחים מהם; צהוב ושחור נשארים מהמקור */
function spBr(){try{const s=document.documentElement.style;return s.getPropertyValue('--acc')&&s.getPropertyValue('--acc2')?' style="--sp1:var(--acc);--sp2:var(--acc2);--sp1t:var(--onacc);--sp2t:var(--ink)"':''}catch(e){return''}}
ACT.spTab=el=>{D.tab=TABS.some(t=>t[0]===el.dataset.k)?el.dataset.k:'home';if(D.tab==='mail'){D.gmTry=0;D.gmS=null;D.gmMsg=''}rerender();window.scrollTo(0,0)};
ACT.spRe=()=>{D.err='';load(1);rerender()};
const setTab=k=>{D.tab=k;rerender();window.scrollTo(0,0)};

/* ראשי: אריחי סוגי חבילות + מכירה */
function vHome(){const k0=D.sel.sellT,P0=types()[k0],T=types();let panel='';
 if(P0){const pr=ag(P0.price),t=Math.round(pr*(1+VAT));
  const co=custs().map(c=>`<option value="${esc(c.id)}">${esc(c.n)}</option>`).join('');
  panel=`<form class="card" data-f="spSell" style="border-top:5px solid ${esc(colOf(P0))}"><h3>${esc(icOf(k0,P0))} מכירת ${esc(P0.n)} – ${m(pr)}</h3><input type="hidden" name="t" value="${esc(k0)}">
  ${custs().length?`<label class="f"><span>לקוח קיים</span><select name="c"><option value="">—</option>${co}</select></label>`:''}
  ${fld(custs().length?'או לקוח חדש – שם':'שם הלקוח','n','','text','maxlength="80"')}${fld('טלפון (ללקוח חדש)','ph','','tel','dir="ltr" maxlength="20"')}${fld('אימייל (ללקוח חדש)','em','','email','dir="ltr" maxlength="120"')}${chSel('','ch').replace('ללקוח','ללקוח חדש')}${fld('תאריך רכישה','d',today(),'date','required')}
  <p class="note">לתשלום: <b>${m(t)}</b> · עד ${+P0.pay||1} תשלומים של <b>${m(t/(+P0.pay||1))}</b> · תוקף ${YEARS} שנים</p>
  <div class="sp-acts"><button class="btn w">✔ מכור חבילה</button><button type="button" class="btn g" data-a="spCancelT">ביטול</button></div></form>`}
 const tiles=Object.entries(T).map(([k,P])=>{const ch=[];
  if(P.c!=null)ch.push('A4 צבע '+ms(P.c));if(P.a3c!=null)ch.push('A3 צבע '+ms(P.a3c));if(P.b!=null)ch.push('A4 ש״ל '+ms(P.b));
  const n=packsL().filter(p=>p.t===k).length;
  return`<button class="sp-tile${k0===k?' on':''}" style="--c:${esc(colOf(P))}" data-a="spPickT" data-id="${esc(k)}"><div>${esc(icOf(k,P))}</div><h3>${esc(P.n)}</h3><div class="pr">${ms(P.price)}</div>
  <div class="sp-chips">${ch.map(x=>`<span>${esc(x)}</span>`).join('')}<span>${YEARS} שנים</span><span>עד ${+P.pay||1} תשלומים</span></div><div class="note">${n?'נמכרו '+n:'עדיין לא נמכרה'}</div></button>`}).join('');
 const rc=packsL().sort((a,b)=>b.at-a.at).slice(0,5).map(p=>`<div class="sp-row"><div class="m"><b>${esc((cust(p.c)||{}).n||'?')}</b><small>${esc(tn(p.t))} · ${esc(p.start)}</small></div><div class="v">${m(p.bal)}<small>יתרה</small></div></div>`).join('');
 return renewList()+panel+(tiles?`<p><b>בחר חבילה למכירה</b></p><div class="sp-tiles">${tiles}</div>`:'<div class="empty">עדיין לא הוגדרו סוגי חבילות'+(mgr()?'. אפשר להוסיף בלשונית "ניהול".':'. פנה למנהל.')+'</div>')+(rc?`<div class="card"><h3>מכירות אחרונות</h3>${rc}</div>`:'')}
ACT.spPickT=el=>{D.sel.sellT=el.dataset.id;rerender();window.scrollTo(0,0)};
ACT.spCancelT=()=>{D.sel.sellT=null;rerender()};
async function sellFlow(f){/* f: t, c?, n?, ph?, em?, d */
 const P=types()[f.t];if(!P)return toast('סוג חבילה לא נמצא');const n=String(f.n||'').trim(),ex=String(f.c||'');
 if(!n&&!ex)return toast('בחר לקוח או הזן שם לקוח חדש');
 const d={t:f.t,start:f.d||today()};if(n){d.cust={n,ph:String(f.ph||'').trim(),em:String(f.em||'').trim()};if(f.ch)d.cust.ch=f.ch}else d.c=ex;
 const r=await API.load(d);
 if(!r.ok)return toast('המכירה לא נשמרה: '+r.msg);
 const mm=(r.r||{}).mail;D.sel.sellT=null;await load(1);toast('החבילה "'+P.n+'" נמכרה'+mailSfx(mm));rerender();mailDraft(mm)}
FRM.spSell=form=>{sellFlow(fd(form))};
function sellInfo(){const s=document.querySelector('#sp-st'),o=document.querySelector('#sp-si');if(!s||!o)return;const P=types()[s.value];if(!P)return;
 const pr=ag(P.price),t=Math.round(pr*(1+VAT));o.innerHTML='לתשלום: <b>'+m(t)+'</b> · עד '+(+P.pay||1)+' תשלומים של <b>'+m(t/(+P.pay||1))+'</b> · תוקף '+YEARS+' שנים · יתרת פתיחה '+m(pr)}
CHG.spSellInfo=()=>sellInfo();

/* לקוחות */
function vCust(){const q=D.q.trim().toLowerCase(),L=custs().filter(c=>!q||(c.n+' '+c.ph+' '+c.em).toLowerCase().includes(q));
 const rows=L.map(c=>{const ps=packsL().filter(p=>p.c===c.id&&live(p));
  return`<div class="sp-row"><div class="m"><b>${esc(c.n)}${c.noMail?' <span class="tag t4">בלי מיילים</span>':''}</b><small>${esc(c.ph||'ללא טלפון')} · ${esc(c.em||'ללא אימייל')}</small><small>${ps.length} חבילות פעילות · ${m(ps.reduce((a,p)=>a+p.bal,0))} · ערוץ: ${esc((CHS.find(x=>x[0]===chOf(c))||[])[1])}</small>
  <div class="sp-acts">${sendBtns('rep',c.id,1)}<button class="btn" data-a="spSellFor" data-id="${esc(c.id)}">＋ חבילה</button><button class="btn g" data-a="spRep" data-id="${esc(c.id)}">📄 דו״ח</button><button class="btn g" data-a="spCustEd" data-id="${esc(c.id)}">עריכה</button>${`<button class="btn g" data-a="spLinkDlg" data-id="${esc(c.id)}">🔗 אזור אישי</button>`}</div></div></div>`}).join('');
 return`<form class="card" data-f="spCustAdd"><h3>➕ לקוח חדש</h3>${fld('שם','n','','text','required maxlength="80"')}${fld('טלפון נייד','ph','','tel','dir="ltr" maxlength="20" placeholder="05X-XXXXXXX"')}${fld('אימייל','em','','email','dir="ltr" maxlength="120"')}${chSel('')}<button class="btn w">הוסף לקוח</button></form>
 <div class="card"><h3>הלקוחות שלי</h3><label class="f"><input data-i="spQ" placeholder="🔍 חיפוש לפי שם, טלפון או אימייל" value="${esc(D.q)}"></label>
 <div id="sp-cl">${rows||`<div class="empty">${custs().length?'לא נמצאו לקוחות.':'עדיין אין לקוחות. הוסף את הלקוח הראשון למעלה.'}</div>`}</div></div>`+(mgr()?'':pListCard())}
INP.spQ=el=>{D.q=el.value;const pos=el.selectionStart;rerender();const n=document.querySelector('[data-i=spQ]');if(n){n.focus();try{n.setSelectionRange(pos,pos)}catch(e){}}};
FRM.spCustAdd=async form=>{const f=fd(form),n=String(f.n||'').trim();if(!n)return toast('יש להזין שם לקוח');
 const nc={n,ph:String(f.ph||'').trim(),em:String(f.em||'').trim()};if(f.ch)nc.ch=f.ch;const r=await API.cust(nc);
 if(!r.ok)return toast('הלקוח לא נשמר: '+r.msg);await load(1);toast('הלקוח "'+n+'" נוסף');rerender()};
ACT.spCustEd=el=>{const c=cust(el.dataset.id);if(!c)return;
 dlg(`<h3>עריכת לקוח</h3><form data-f="spCustSave"><input type="hidden" name="id" value="${esc(c.id)}">${fld('שם','n',c.n,'text','required maxlength="80"')}${fld('טלפון','ph',c.ph,'tel','dir="ltr" maxlength="20"')}${fld('אימייל','em',c.em,'email','dir="ltr" maxlength="120"')}${chSel(c.ch)}
 <label class="sp-cb"><input type="checkbox" name="noMail" value="1"${c.noMail?' checked':''}><span>לא לשלוח ללקוח מיילים</span></label><button class="btn w">שמור</button></form>
 ${mgr()?`<button class="btn r w" style="margin-top:8px" data-a="spCustOff" data-id="${esc(c.id)}">הסתר לקוח</button>`:''}`)};
FRM.spCustSave=async form=>{const f=fd(form);if(!ID.test(f.id||''))return;const n=String(f.n||'').trim();if(!n)return toast('יש להזין שם');
 const uc={id:f.id,n,ph:String(f.ph||'').trim(),em:String(f.em||'').trim(),noMail:f.noMail==='1'};if(f.ch)uc.ch=f.ch;const r=await API.cust(uc);
 if(!r.ok)return toast('השמירה נכשלה: '+r.msg);closeDlg();await load(1);toast('נשמר');rerender()};
ACT.spCustOff=el=>{const id=el.dataset.id;if(packsL().some(p=>p.c===id))return toast('לא ניתן להסתיר לקוח שיש לו חבילות');
 ask('להסתיר את הלקוח? הנתונים נשמרים בענן.',async()=>{const r=await API.cust({id,off:true});closeDlg();if(!r.ok)return toast('הפעולה נכשלה: '+r.msg);await load(1);toast('הלקוח הוסתר');rerender()},'הסתר')};
ACT.spSellFor=el=>{D.sel.cust=el.dataset.id;D.tab='packs';rerender();window.scrollTo(0,0)};
ACT.spRep=el=>{D.sel.rep=el.dataset.id;D.tab='rep';rerender();window.scrollTo(0,0)};

/* חבילות */
function vPacks(){const T=types(),co=custs().map(c=>`<option value="${esc(c.id)}"${D.sel.cust===c.id?' selected':''}>${esc(c.n)}</option>`).join('');
 const po=Object.entries(T).map(([k,v])=>`<option value="${esc(k)}">${esc(v.n)} – ${ms(v.price)}</option>`).join('');
 const sell=custs().length&&po?`<form class="card" data-f="spSell2"><h3>🛒 מכירת חבילה</h3><label class="f"><span>לקוח</span><select name="c">${co}</select></label>
  <label class="f"><span>חבילה</span><select name="t" id="sp-st" data-c="spSellInfo">${po}</select></label>${fld('תאריך רכישה','d',today(),'date','required')}<div class="sp-pv" id="sp-si"></div><button class="btn w" style="margin-top:8px">מכור חבילה</button></form>`
  :'<div class="card empty">כדי למכור חבילה צריך לקוח וסוג חבילה.</div>';
 const cards=packsL().sort((a,b)=>a.exp<b.exp?-1:1).map(p=>{const[s,c]=pkStatus(p),P=T[p.t]||{},pct=Math.max(0,Math.min(100,p.price?p.bal/p.price*100:0)),cu=cust(p.c)||{};
  return`<div class="sp-pc" style="--c:${esc(colOf(P))}"><div class="sp-row" style="border:0;padding:0"><div class="m"><b>${esc(cu.n||'?')}</b><small>${esc(P.n||'?')}</small></div><span class="tag ${c}">${s}</span></div>
  <div class="big">${m(p.bal)}</div><div class="sp-bar"><i style="width:${pct}%;background:${esc(colOf(P))}"></i></div>
  <small class="note">מתוך ${m(p.price)} · תוקף עד ${esc(p.exp)} (${dl(p.exp)} ימים)</small>${wipeNote(p)}
  <div class="sp-acts">${links(cu,stmt(p))}<button class="btn g" data-a="spRep" data-id="${esc(p.c)}">📄 דו״ח</button>${mgr()&&!expd(p)?`<button class="btn g" data-a="spAdjDlg" data-id="${esc(p.id)}">תיקון יתרה</button>`:''}</div>${expd(p)?`<p class="sp-er">${EXPM}</p>`:''}</div>`}).join('');
 return renewList()+sell+(cards?'<div class="sp-grid">'+cards+'</div>':'')}
FRM.spSell2=form=>{sellFlow(fd(form))};
ACT.spAdjDlg=el=>{const p=pack(el.dataset.id);if(!p||!mgr())return;if(expd(p))return toast(EXPM);
 dlg(`<h3>תיקון יתרה – ${esc((cust(p.c)||{}).n||'')}</h3><p class="note">יתרה נוכחית ${m(p.bal)}. הפעולה נרשמת ביומן.</p><form data-f="spAdj"><input type="hidden" name="p" value="${esc(p.id)}">
 ${fld('יתרה חדשה (₪)','bal',(p.bal/100).toFixed(2),'text','inputmode="decimal" dir="ltr" required')}${fld('סיבה','note','','text','required maxlength="120"')}<button class="btn w">שמור</button></form>
 ${custs().filter(c=>c.id!==p.c).length?`<form data-f="spXfer" class="card" style="margin-top:10px"><h3>העברה ללקוח אחר</h3><p class="note">החבילה כולה (עם היתרה) עוברת ללקוח שנבחר. ההיסטוריה נשמרת.</p><input type="hidden" name="p" value="${esc(p.id)}"><label class="f"><span>לקוח</span><select name="to">${custs().filter(c=>c.id!==p.c).map(c=>`<option value="${esc(c.id)}">${esc(c.n)}</option>`).join('')}</select></label>${fld('סיבה (אופציונלי)','note','','text','maxlength="120"')}<button class="btn w">העבר</button></form>`:''}`)};
FRM.spAdj=async form=>{const f=fd(form),v=num(f.bal),p=pack(f.p);if(!p||!ID.test(f.p||''))return;if(v==null||isNaN(v)||v<0)return toast('יתרה לא תקינה');if(!String(f.note||'').trim())return toast('חסרה סיבה');
 const delta=ag(v)-p.bal;if(!delta)return toast('היתרה לא השתנתה');
 const r=await API.adj({p:f.p,delta,note:String(f.note).trim()});if(!r.ok)return toast('התיקון נכשל: '+r.msg);const mm=(r.r||{}).mail;closeDlg();await load(1);toast('היתרה עודכנה'+mailSfx(mm));rerender();mailDraft(mm)};
FRM.spXfer=async form=>{const f=fd(form),p=pack(f.p);if(!p||!ID.test(f.p||'')||!ID.test(f.to||''))return toast('בחר לקוח להעברה');
 const r=await API.adj({p:f.p,to:f.to,note:String(f.note||'').trim()});if(!r.ok)return toast('ההעברה נכשלה: '+r.msg);const mm=(r.r||{}).mail;closeDlg();await load(1);toast('החבילה הועברה ל'+((cust(f.to)||{}).n||'לקוח אחר')+mailSfx(mm));rerender();mailDraft(mm)};
function renewList(){const L=packsL().filter(low);if(!L.length)return'';
 return`<div class="card" style="border-top:5px solid var(--bad)"><h3>🔔 חבילות עם יתרה של 10% ומטה – הצעת חידוש</h3>`+L.map(p=>{const c=cust(p.c)||{};
  return`<div class="sp-row"><div class="m"><b>${esc(c.n||'?')}</b><small>${esc(tn(p.t))} · ${m(p.bal)} מתוך ${m(p.price)}</small><div class="sp-acts">${links(c,renewMsg(p))}</div></div></div>`}).join('')+'</div>'}

/* הדפסה חדשה */
const optP=(q,selId)=>{const t=(q||'').trim().toLowerCase();return packsL().filter(live).filter(p=>{const c=cust(p.c)||{};return !t||(c.n+' '+c.ph+' '+c.em).toLowerCase().includes(t)})
 .map(p=>`<option value="${esc(p.id)}"${p.id===selId?' selected':''}>${esc((cust(p.c)||{}).n||'?')} · ${esc(tn(p.t))} · יתרה ${m(p.bal)}</option>`).join('')};
const actOpts=t=>'<option value="">הדפסה רגילה (A4 / A3)</option>'+items().filter(i=>!i.pk||i.pk===t).map(i=>`<option value="${esc(i.id)}">📦 ${esc(i.n)} – ${ms(i.price)}${i.mode==='unit'?' ליחידה':' לדף'}</option>`).join('');
const itemOpts=t=>items().filter(i=>!i.pk||i.pk===t).map(i=>`<option value="${esc(i.id)}">${esc(i.n)} – ${ms(i.price)}${i.mode==='unit'?' ליח׳':' לדף'}</option>`).join('');
function lastCard(){const l=D.sel.lastReq&&lg().find(x=>x.reqId===D.sel.lastReq&&!x.void);if(!l)return'';const p=pack(l.p),c=p&&cust(p.c);if(!c)return'';
 return`<div class="card" style="border-top:5px solid var(--inc)"><h3>✅ נרשם – שלח הודעה ללקוח</h3><div class="sp-acts">${sendBtns('use',l.id)}${links(c,useMsg(l))}</div></div>`}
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
 <label class="f"><span>כמות</span><input name="iq" type="number" min="1" value="1" data-i="spPv"></label></div>
 <label class="f"><span id="sp-ql">כמות דפים</span><input name="qty" type="number" min="0" value="20" data-i="spPv"></label>
 ${fld('הערה (אופציונלי)','note','','text','maxlength="120"')}<div class="sp-pv" id="sp-pv"></div><button class="btn w" style="margin-top:8px">רשום הדפסה</button></form>`}
function curPrint(){const F=document.querySelector('#sp-pf');if(!F)return null;const f=fd(F),act=f.act||'';
 return{p:f.p||'',size:f.size||'A4',mode:f.mode||'c',paper:f.paper||'reg',qty:parseInt(f.qty)||0,act,item:act?'':(f.item||''),iq:parseInt(f.iq)||1,note:String(f.note||'').trim()}}
/* ערכי טופס ההדפסה נשמרים בזיכרון: הצגה מחדש של המסך (נתונים שהגיעו, רענון) לא מוחקת מה שהוקלד */
function pfSave(){const F=document.querySelector('#sp-pf');if(!F)return;D.sel.pf=fd(F);if(ID.test(D.sel.pf.p||''))D.sel.pack=D.sel.pf.p}
function pfRestore(){const F=document.querySelector('#sp-pf'),v=D.sel.pf;if(!F||!v)return;
 const q=F.querySelector('[name=q]');if(q&&v.q){q.value=v.q;const s=F.querySelector('[name=p]');if(s)s.innerHTML=optP(v.q,'')}
 ['p','act','size','mode','paper','item','iq','qty','note'].forEach(k=>{const e=F.querySelector('[name='+k+']');if(!e||v[k]===undefined)return;
  if(e.tagName!=='SELECT'||[...e.options].some(o=>o.value===v[k]))e.value=v[k]})}
function pvUpd(){const el=document.querySelector('#sp-pv');if(!el)return;pfSave();const x=curPrint();if(!x)return;
 const g=document.querySelector('#sp-pg');if(g)g.style.display=x.act?'none':'';const ql=document.querySelector('#sp-ql');if(ql)ql.textContent=x.act?'כמות':'כמות דפים';
 if(!x.p){el.textContent='';return}const c=pvCost(x),e=pvCheck(x);
 el.innerHTML=(c!=null?'עלות (הערכה): <b>'+m(c)+'</b> · יתרה אחרי: <b>'+m((pack(x.p)||{}).bal-c)+'</b>':'שילוב לא זמין בחבילה זו')+(e?`<div class="sp-er">${esc(e)}</div>`:'')+'<div class="note">החיוב הסופי מחושב בשרת.</div>'}
CHG.spPv=()=>pvUpd();INP.spPv=()=>pvUpd();
INP.spPcq=el=>{const s=document.querySelector('#sp-pf [name=p]');if(!s)return;s.innerHTML=optP(el.value,'');pvUpd()};
FRM.spPrint=async form=>{const x=curPrint();if(!x)return;const e=pvCheck(x);if(e)return toast(e);
 const was=pack(x.p),r=await API.use({p:x.p,size:x.size,mode:x.mode,paper:x.paper,qty:x.qty,act:x.act||undefined,item:x.item||undefined,iq:x.iq,note:x.note});
 if(!r.ok)return toast('ההדפסה לא נרשמה: '+r.msg);
 D.sel.pf=null;D.sel.pack=x.p;D.sel.lastReq=r.reqId;await load(1);const now=pack(x.p);D.sel.renew=(was&&now&&was.bal>was.price*0.1&&low(now))?x.p:null;
 const rr=r.r||{};toast('נרשם'+(rr.cost!=null?'. נוכה '+m(rr.cost)+', יתרה '+m(rr.bal!=null?rr.bal:(now||{}).bal):'')+(D.sel.renew?' · היתרה ירדה ל־10%!':'')+mailSfx(rr.mail));rerender();mailDraft(rr.mail)};

/* יומן פעולות */
function vLog(){const L=lg();if(!L.length)return'<div class="card empty">אין עדיין פעולות.</div>';
 const rows=L.slice(0,300).map(l=>{const p=pack(l.p),c=p&&cust(p.c),rs=['use','load','void','adj'].includes(l.k)&&!l.void&&(l.k==='use'||l.k==='load'||mgr());
  return`<tr class="${l.void?'sp-void':''}"><td>${esc(ts(l.at))}</td><td>${esc((c||{}).n||'?')}</td><td>${esc(p?tn(p.t):'')}</td><td>${esc(kn(l))}</td><td>${l.k==='use'&&l.size?esc(PN[l.paper]||''):'—'}</td><td class="n">${amtOf(l)}</td><td>${esc(l.note)}</td><td>${l.void?'<span class="tag t4">בוטל</span>':(l.k==='use'&&mgr()&&!expd(p||{})?`<button class="btn g" data-a="spVoid" data-id="${esc(l.id)}">ביטול</button>`:'')}${rs?sendBtns(l.k,l.id,0,1):''}</td></tr>`}).join('');
 return`<div class="card"><h3>יומן פעולות</h3><div class="tw"><table class="sp-h"><tr><th>זמן</th><th>לקוח</th><th>חבילה</th><th>פעולה</th><th>נייר</th><th>סכום</th><th>הערה</th><th></th></tr>${rows}</table></div>${L.length>300?'<p class="note">מוצגות 300 הפעולות האחרונות.</p>':''}</div>`}
ACT.spVoid=el=>{const id=el.dataset.id;if(!mgr()||!ID.test(id))return;const lo=lg().find(x=>x.id===id),po=lo&&pack(lo.p);if(po&&expd(po))return toast(EXPM);
 ask('לבטל את הפעולה? הסכום יוחזר ליתרת החבילה.',async()=>{closeDlg();const r=await API.void({l:id});if(!r.ok)return toast('הביטול נכשל: '+r.msg);const mm=(r.r||{}).mail;await load(1);toast('הפעולה בוטלה'+mailSfx(mm));rerender();mailDraft(mm)},'בטל פעולה')};

/* דו״ח לקוח (תצוגה; PDF בשלב 7ב) */
function vRep(){const c=cust(D.sel.rep);if(!c){D.tab='cust';return vCust()}
 const ps=packsL().filter(p=>p.c===c.id),ids=new Set(ps.map(p=>p.id)),L=lg().filter(l=>ids.has(l.p));
 const ok=L.filter(l=>!l.void&&l.k==='use'),used=ok.reduce((a,l)=>a+l.cost,0),bal=ps.filter(live).reduce((a,p)=>a+p.bal,0);
 const pr=ps.map(p=>`<tr><td>${esc(tn(p.t))}</td><td>${esc(p.start)}</td><td>${esc(p.exp)}</td><td class="n">${m(p.price)}</td><td class="n"><b>${m(p.bal)}</b></td><td>${esc(pkStatus(p)[0])}${p.wiped>0?' (נמחקו '+esc(m(p.wiped))+' בתום התוקף)':''}</td></tr>`).join('')||'<tr><td colspan="6">אין חבילות</td></tr>';
 const lr=L.map(l=>`<tr class="${l.void?'sp-void':''}"><td>${esc(ts(l.at))}</td><td>${esc(tn((pack(l.p)||{}).t))}</td><td>${esc(kn(l))}</td><td class="n">${amtOf(l)}</td><td>${esc(l.note)}</td></tr>`).join('')||'<tr><td colspan="5">אין פעולות</td></tr>';
 return`<div class="sp-acts"><button class="btn g" data-a="spTab" data-k="cust">→ חזרה ללקוחות</button><button class="btn g" data-a="spPdf">⬇️ PDF</button>${sendBtns('rep',c.id,1)}${`<button class="btn g" data-a="spLinkDlg" data-id="${esc(c.id)}">🔗 אזור אישי</button>`}</div>
 <div id="sp-rep"><div class="card"><h3>דו״ח פעילות – ${esc(c.n)}</h3><p class="note">${esc(c.ph||'—')} · ${esc(c.em||'—')}</p>
 <div class="sp-sum"><div><small>יתרה בחבילות פעילות</small><b>${m(bal)}</b></div><div><small>סך הכול נוצל</small><b>${m(used)}</b></div></div>
 <div class="sp-acts">${links(c,repMsg(c))}</div></div>
 <div class="card"><h3>חבילות</h3><div class="tw"><table class="sp-h"><tr><th>חבילה</th><th>רכישה</th><th>תוקף</th><th>מחיר</th><th>יתרה</th><th>סטטוס</th></tr>${pr}</table></div></div>
 <div class="card"><h3>היסטוריה</h3><div class="tw"><table class="sp-h"><tr><th>זמן</th><th>חבילה</th><th>פעולה</th><th>סכום</th><th>הערה</th></tr>${lr}</table></div></div></div>`}

/* ניהול (מנהל): סוגי חבילות, מחירון, מוצרים, ייבוא */
function vTypes(){const T=types();
 const fl=(l,n,v,ph)=>fld(l,n,v==null?'':v,'text',`inputmode="decimal" dir="ltr" placeholder="${esc(ph||'')}"`);
 const rows=Object.entries(T).map(([k,P])=>`<form class="card" data-f="spType" style="border-top:5px solid ${esc(colOf(P))}"><input type="hidden" name="key" value="${esc(k)}"><input type="hidden" name="col" value="${esc(P.col||'')}">
  ${fld('אייקון','ic',icOf(k,P),'text','maxlength="4"')}${fld('שם החבילה','n',P.n,'text','required maxlength="60"')}${fl('מחיר החבילה','price',P.price)}${fl('מס׳ תשלומים מקסימלי','pay',P.pay)}
  ${fl('A4 צבע, ₪ לדף','c',P.c,'לא כלול')}${fl('A4 ש״ל, ₪ לדף','b',P.b,'לא כלול')}${fl('A3 צבע, ₪ לדף','a3c',P.a3c,'ריק = כפול מ־A4')}${fl('תוספת כרומו דק, ₪ לדף','thin',P.thin)}${fl('תוספת כרומו עבה, ₪ לדף','thick',P.thick)}
  <div class="sp-acts"><button class="btn">שמור</button><button type="button" class="btn r" data-a="spTypeDel" data-id="${esc(k)}">מחק סוג</button></div></form>`).join('');
 const mo=v=>`<option value="page"${v==='page'?' selected':''}>לכל דף (A3 כפול)</option><option value="unit"${v==='unit'?' selected':''}>ליחידה</option><option value="batch"${v==='batch'?' selected':''}>לכל 250 דף</option>`;
 const pkO=sel=>'<option value="">לכל החבילות</option>'+Object.entries(T).map(([k,P])=>`<option value="${esc(k)}"${sel===k?' selected':''}>${esc(P.n)}</option>`).join('');
 const irows=items().map(it=>`<form class="sp-row" data-f="spItem" style="align-items:flex-end"><input type="hidden" name="id" value="${esc(it.id)}"><div class="m">
  ${fld('שם','n',it.n,'text','required maxlength="60"')}${fl('מחיר ₪','price',it.price)}<label class="f"><span>חיוב</span><select name="mode">${mo(it.mode)}</select></label><label class="f"><span>שייך לחבילה</span><select name="pk">${pkO(it.pk||'')}</select></label>
  <div class="sp-acts"><button class="btn">שמור</button><button type="button" class="btn r" data-a="spItemDel" data-id="${esc(it.id)}">מחק</button></div></div></form>`).join('')||'<div class="empty">עדיין אין מוצרים או סוגי פעילות. הוסף את הראשון למעלה.</div>';
 return`<form class="card" data-f="spItem"><h3>🧩 מוצר או סוג פעילות חדש</h3><p class="note">A5, כרטיסי ביקור, בנרים, סריקה, למינציה ועוד. נבחרים במסך "הדפסה" ומחויבים מיתרת החבילה.</p>
 ${fld('שם','n','','text','required maxlength="60"')}${fl('מחיר ₪','price','')}<label class="f"><span>חיוב</span><select name="mode">${mo('page')}</select></label><label class="f"><span>שייך לחבילה</span><select name="pk">${pkO('')}</select></label><button class="btn w">➕ הוסף</button></form>
 <div class="card"><h3>המוצרים וסוגי הפעילות</h3>${irows}</div>
 ${pListCard()}
 <form class="card" data-f="spType"><h3>➕ סוג חבילה חדש</h3><input type="hidden" name="key" value="">${fld('שם','n','','text','required maxlength="60" placeholder="למשל: חבילת מודעות A4"')}${fl('מחיר','price','')}${fl('תשלומים','pay','10')}${fl('A4 צבע ₪','c','','ריק = לא כלול')}${fl('A4 ש״ל ₪','b','','ריק = לא כלול')}
 <button class="btn w">הוסף סוג חבילה</button><p class="note">A3 מחושב כפול מ־A4 אלא אם הוגדר מחיר A3. שינוי מחיר משפיע רק על מכירות חדשות והדפסות, לא על יתרות קיימות.</p></form>`+rows+vImport()}
function pListCard(){const co=custs().map(c=>`<option value="${esc(c.id)}">${esc(c.n)}</option>`).join('');
 if(!co)return'<div class="card"><h3>📤 שלח מחירון ללקוח</h3><div class="empty">אין לקוחות ברשימה</div></div>';
 const to=Object.entries(types()).map(([k,v])=>`<option value="${esc(k)}">${esc(v.n)}</option>`).join('');
 return`<div class="card"><h3>📤 שלח מחירון ללקוח</h3><p class="note">הנמען הוא הלקוח שנבחר (המייל או הטלפון שבכרטיס שלו).</p>
 <label class="f"><span>לקוח</span><select id="sp-plc">${co}</select></label><label class="f"><span>סוג חבילה</span><select id="sp-plt"><option value="">כל החבילות</option>${to}</select></label>
 <label class="f"><span>הנחה באחוזים (אופציונלי)</span><input id="sp-pld" inputmode="decimal" dir="ltr" maxlength="5"></label>
 <div class="sp-acts"><button class="btn g" data-a="spPlSend" data-ch="mail">✉️ שלח במייל</button><button class="btn sp-wa" data-a="spPlSend" data-ch="wa">💬 שלח בוואטסאפ</button></div></div>`}
FRM.spType=async form=>{const f=fd(form),n=String(f.n||'').trim();if(!n)return toast('יש להזין שם');
 const g=k=>{const v=num(f[k]);return v},isNew=!f.key,key=isNew?rid('t'):f.key;if(!ID.test(key))return;
 const v={n,price:g('price'),pay:g('pay')==null?1:Math.max(1,Math.round(g('pay'))),c:g('c'),b:g('b'),a3c:g('a3c'),thin:g('thin')==null?(isNew?0.2:0):g('thin'),thick:g('thick')==null?(isNew?0.5:0):g('thick'),ic:String(f.ic||'').trim(),col:f.col||COLS[Object.keys(types()).length%COLS.length]};
 if(Object.entries(v).some(([k,x])=>['price','pay','c','b','a3c','thin','thick'].includes(k)&&typeof x==='number'&&(isNaN(x)||x<0)))return toast('מספר לא תקין');
 if(!(v.price>0))return toast('יש להזין מחיר חבילה');if(v.c==null&&v.b==null&&v.a3c==null)return toast('יש להגדיר לפחות מחיר אחד לדף (A4 צבע, A4 שחור־לבן או A3 צבע)');
 const r=await API.cfgType(key,v);if(!r.ok)return toast('השמירה נכשלה: '+r.msg);await load(1);toast('נשמר');rerender()};
ACT.spTypeDel=el=>{const k=el.dataset.id;if(packsL().some(p=>p.t===k))return toast('לא ניתן למחוק סוג שנמכרו ממנו חבילות');
 ask('למחוק את סוג החבילה?',async()=>{closeDlg();const r=await API.cfgTypeDel(k);if(!r.ok)return toast('המחיקה נכשלה: '+r.msg);await load(1);toast('הסוג נמחק');rerender()},'מחק')};
FRM.spItem=async form=>{const f=fd(form),n=String(f.n||'').trim(),pr=num(f.price);if(!n||pr==null||isNaN(pr)||pr<0)return toast('יש להזין שם ומחיר');
 const id=ID.test(f.id||'')?f.id:rid('i'),v={n,price:pr,mode:f.mode==='unit'||f.mode==='batch'?f.mode:'page'};if(f.pk&&ID.test(f.pk))v.pk=f.pk;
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
 let rows=parseTable(txt),hdr=false;if(rows.length&&/שם|לקוח|name|customer/i.test(rows[0][0]||'')&&!/^\d/.test(rows[0][0])){rows=rows.slice(1);hdr=true}
 if(!rows.length)return toast('אין שורות לייבוא');if(rows.length>2000)return toast('יותר מ־2000 שורות – פצלו לקבצים');
 const r=await API.imp(md,rows,hdr);if(!r.ok){if(r.part&&(r.part.added||r.part.made))await load(1);return toast('הייבוא נעצר: '+r.msg+(r.part&&r.part.added?' (כבר נוספו '+r.part.added+')':''))}
 const o=r.r||{};D.sel.impres=esc('נוספו '+(o.added||0)+', דולגו '+(o.skipped||0)+(o.made?', נוצרו לקוחות '+o.made:'')+((o.err&&o.err.length)?'. שגיאות: '+o.err.slice(0,10).join(' | '):''));
 await load(1);toast('הייבוא הסתיים');rerender()};

/* ---------- מייל ללקוח: תשובת הפעולה (mail) – אוטומטי / לשאול / כבוי ---------- */
const MW={'ch-none':'ערוץ הלקוח הוא "בלי"','no-addr':'ללקוח אין כתובת מייל','no-mail':'ללקוח מסומן "בלי מיילים"','no-cust':'הלקוח לא נמצא'};
const WW={'no-tpl':'אין תבנית וואטסאפ מאושרת','no-wa':'וואטסאפ העסק לא מחובר','no-token':'וואטסאפ העסק לא מחובר','no-phone':'אין מספר טלפון ללקוח','stopped':'השליחה האוטומטית נעצרה','limit':'הגעת למכסה היומית','no-link':'אין קישור פעיל לאזור האישי','wa-rejected':'וואטסאפ דחה את ההודעה','wa-quota':'מכסת וואטסאפ מלאה','wa-network':'תקלת רשת בוואטסאפ','wa-timeout':'וואטסאפ לא ענה בזמן'};
/* תיאור קצר של תשובת שליחה: איפה נשלח, ואם הייתה נפילה למייל */
/* 6.12.2026: מיילים יוצאים רק מה-Gmail של העסק – בלי Gmail מחובר לא נשלח מייל */
function gmWhy(w){w=String(w||'');return /gmail-none/.test(w)?'Gmail של העסק לא מחובר – חברו בהגדרות המייל':/gmail-expired/.test(w)?'החיבור ל-Gmail של העסק פג – חברו מחדש בהגדרות המייל':''}
function viaTxt(o){const v=String(o&&o.via||''),w=/^wa/.test(v),ml=/gmail|smtp/.test(v);
 let t=w&&ml?'בוואטסאפ ובמייל':w?'בוואטסאפ':'במייל';
 if(o&&o.fb)t='במייל (לא נשלח בוואטסאפ: '+(WW[o.wa&&o.wa.why]||(o.wa&&o.wa.why)||'לא ידוע')+')';return t}
function mailSfx(mm){if(!mm||typeof mm!=='object')return'';
 if(mm.st==='sent')return mm.via&&(/wa/.test(mm.via)||mm.fb)?' · נשלח ללקוח '+viaTxt(mm):' · נשלח מייל ללקוח';
 if(mm.st==='ask')return' · המייל מחכה לאישור שלך';
 if(mm.st==='none')return MW[mm.why]?' · לא נשלח מייל: '+MW[mm.why]:'';
 if(mm.st==='fail'||mm.st==='bad'||mm.st==='err'){const g=gmWhy(mm.why||(mm.mail&&mm.mail.why));return' · המייל לא נשלח ('+(g||'אפשר לשלוח שוב מהיומן')+')'}
 return''}
function mailDraft(mm){if(!mm||mm.st!=='ask'||!ID.test(String(mm.l||''))||!['use','load','void','adj'].includes(mm.kind))return;
 D.sel.draft={kind:mm.kind,l:mm.l,reqId:rid('s'),subj:String(mm.subj||''),text:String(mm.text||''),res:'',busy:0};draftDlg()}
function draftDlg(){const d=D.sel.draft;if(!d)return;
 dlg(`<h3>✉️ הודעה ללקוח – אישור לפני שליחה</h3><p class="note">נושא: <b>${esc(d.subj)}</b></p><div class="sp-draft" id="sp-dtx">${esc(d.text)}</div><div class="sp-pv" id="sp-dres">${esc(d.res)}</div>
 <div class="sp-acts"><button class="btn w" data-a="spDraftSend"${d.busy?' disabled':''}>${d.busy?'שולח…':'שלח'}</button><button class="btn g" data-a="spDraftSkip">אל תשלח</button></div>`)}
function sendMsg(r){if(!r.ok)return{done:0,msg:'השליחה נכשלה: '+r.msg};const o=r.r||{};
 if(o.st==='sent')return{done:1,msg:(o.via&&(/wa/.test(o.via)||o.fb)?'ההודעה נשלחה ללקוח '+viaTxt(o):'המייל נשלח ללקוח')};if(o.st==='dup')return{done:1,msg:'ההודעה כבר נשלחה'};
 if(o.st==='none')return{done:1,msg:'לא נשלח: '+(MW[o.why]||(o.wa&&WW[o.why]?'וואטסאפ – '+WW[o.why]:0)||(o.why==='ch-none'?'ערוץ הלקוח הוא "בלי"':o.why==='no-link'?'אין קישור פעיל – צרו קישור קודם':'אין כתובת מייל ללקוח'))};
 if(o.st==='fail'&&o.wa&&o.wa.why)return{done:0,retry:1,msg:'השליחה נכשלה (וואטסאפ: '+(WW[o.wa.why]||o.wa.why)+')'};
 const g=gmWhy(o.why||(o.mail&&o.mail.why));return{done:0,retry:1,msg:g?'המייל לא נשלח: '+g:'השליחה נכשלה – אפשר לנסות שוב'}}
ACT.spDraftSend=async()=>{const d=D.sel.draft;if(!d||d.busy)return;d.busy=1;d.res='';draftDlg();
 const r=await API.send({kind:d.kind,l:d.l,reqId:d.reqId});d.busy=0;const x=sendMsg(r);
 if(x.retry)d.reqId=rid('s');
 if(x.done){D.sel.draft=null;closeDlg();toast(x.msg);return}
 d.res=x.msg;draftDlg()};
ACT.spDraftSkip=()=>{D.sel.draft=null;closeDlg();toast('המייל לא נשלח')};
/* שליחה ידנית: "שלח במייל" (spSend ch:'mail') ו"שלח בוואטסאפ" (spSend op:'text' -> קישור wa.me) */
const sendBtns=(k,id,cu,short)=>{const a=`data-k="${esc(k)}" data-id="${esc(id)}"${cu?' data-cu="1"':''}`;
 return`<button class="btn g" data-a="spSendMail" ${a} aria-label="שלח במייל">${short?'✉️':'✉️ שלח במייל'}</button><button class="btn sp-wa" data-a="spSendWa" ${a} aria-label="שלח בוואטסאפ">${short?'💬':'💬 שלח בוואטסאפ'}</button>`};
const SK=['use','load','void','adj','rep','link'];
function waGo(o){const w=String(o.wa||'');const u='https://wa.me/'+(/^\d{8,15}$/.test(w)?w:'')+'?text='+encodeURIComponent(String(o.text||''));
 try{const C=window.Capacitor;if(C&&C.isNativePlatform&&C.isNativePlatform()){window.open(u,'_system');return}
  const x=window.open(u,'_blank');if(x){try{x.opener=null}catch(e){}return}}catch(e){}
 dlg(`<h3>💬 שליחה בוואטסאפ</h3><p class="note">הדפדפן חסם פתיחה אוטומטית. לחצו כדי לפתוח את וואטסאפ עם ההודעה.</p><div class="sp-acts"><a class="btn sp-wa" target="_blank" rel="noopener" href="${esc(u)}">פתח וואטסאפ</a><button class="btn g" data-a="closeDlg">סגור</button></div>`)}
async function manual(wa,d,el){if(el)el.disabled=true;
 try{const r=await API.send(wa?Object.assign({op:'text'},d):Object.assign({ch:'mail'},d));
  if(!wa)return toast(sendMsg(r).msg);
  if(!r.ok)return toast('השליחה נכשלה: '+r.msg);const o=r.r||{};
  if(o.st==='none')return toast(sendMsg(r).msg);
  if(o.st!=='text'||!o.text)return toast('לא התקבל נוסח הודעה');
  waGo(o);if(!/^\d{8,15}$/.test(String(o.wa||'')))toast('אין מספר טלפון תקין בכרטיס הלקוח – בחרו איש קשר בוואטסאפ')}
 finally{if(el)try{el.disabled=false}catch(e){}}}
function sendBy(wa,el){const k=el.dataset.k,id=el.dataset.id;if(!SK.includes(k)||!ID.test(id||''))return;
 return manual(wa,el.dataset.cu?{kind:k,c:id}:{kind:k,l:id},el)}
ACT.spSendMail=el=>sendBy(false,el);ACT.spSendWa=el=>sendBy(true,el);
ACT.spPlSend=el=>{if(!mgr())return;const c=(document.querySelector('#sp-plc')||{}).value,t=(document.querySelector('#sp-plt')||{}).value||'',ds=String((document.querySelector('#sp-pld')||{}).value||'').trim();
 if(!ID.test(c||''))return toast('בחרו לקוח');const d={kind:'pl',c,t};if(ds!==''){const v=num(ds);if(v==null||isNaN(v)||v<0||v>100)return toast('הנחה צריכה להיות בין 0 ל־100');d.d=v}
 return manual(el.dataset.ch==='wa',d,el)};
ACT.spResend=async el=>{const id=el.dataset.id,k=el.dataset.k;if(!ID.test(id||'')||!['use','load','void','adj'].includes(k))return;el.disabled=true;
 try{const r=await API.send({kind:k,l:id});toast(sendMsg(r).msg)}finally{el.disabled=false}};
ACT.spRepMail=async el=>{const c=cust(D.sel.rep);if(!c)return;el.disabled=true;
 try{const r=await API.send({kind:'rep',c:c.id});toast(sendMsg(r).msg)}finally{el.disabled=false}};

/* ---------- קישור לאזור אישי (מנהל) ---------- */
const urlOk=u=>typeof u==='string'&&/^https?:\/\/[^\s<>"']+$/.test(u);/* באמולטור הכתובת http */
function lkDlg(){const L=D.sel.lk;if(!L)return;const c=cust(L.c);if(!c)return;const canMail=!!c.em&&!c.noMail,b=L.busy?' disabled':'';
 const msg=L.url?'שלום '+c.n+',\nהקישור לאזור האישי שלך (יתרה והיסטוריה):\n'+L.url+sign():'';
 dlg(`<h3>🔗 אזור אישי – ${esc(c.n)}</h3><p class="note">${L.st==null?'בודק…':L.st>0?'קישורים פעילים: '+L.st:'אין קישור פעיל'}</p>${L.msg?`<p class="sp-pv">${esc(L.msg)}</p>`:''}
 ${L.url?`<label class="f"><span>הקישור (מוצג פעם אחת, אחר כך אי אפשר לראות אותו שוב)</span><input class="sp-url" readonly value="${esc(L.url)}"></label><div class="sp-acts">${copyBtn(L.url).replace('העתק הודעה','העתק קישור')}${links(c,msg)}</div>`:''}
 <div class="sp-acts"><button class="btn" data-a="spLkDo" data-op="make"${b}>צור קישור</button><button class="btn" data-a="spLkDo" data-op="mk-send"${b}${canMail?'':' disabled'}>צור קישור ושלח במייל</button></div>
 <div class="sp-acts">${sendBtns('link',c.id,1)}</div><p class="note">השליחה הידנית דורשת קישור פעיל (לחצו "צור קישור" קודם).</p>
 ${canMail?'':'<p class="note">לשליחה במייל צריך כתובת אימייל בכרטיס הלקוח, והלקוח לא מסומן "בלי מיילים".</p>'}
 ${mgr()?`<div class="sp-acts"><button class="btn g" data-a="spLkDo" data-op="renew"${b}>קישור חדש (מבטל את הקודמים)</button><button class="btn r" data-a="spLkDo" data-op="void"${b}>בטל את כל הקישורים</button></div>`:''}
 <button class="btn g w" data-a="closeDlg">סגור</button>`)}
ACT.spLinkDlg=async el=>{const id=el.dataset.id;if(!ID.test(id||'')||!cust(id))return;D.sel.lk={c:id,st:null,url:'',msg:'',busy:0};lkDlg();
 const r=await API.link({op:'status',c:id}),L=D.sel.lk;if(!L||L.c!==id)return;
 if(r.ok)L.st=+(r.r||{}).n||0;else{L.st=0;L.msg='בדיקת המצב נכשלה: '+r.msg}lkDlg()};
async function lkRun(op){const L=D.sel.lk;if(!L||L.busy||((op==='renew'||op==='void')&&!mgr()))return;L.busy=1;L.msg='';L.url='';lkDlg();
 const sv=op==='mk-send'?'make':op,r=await API.link({op:sv,c:L.c});L.busy=0;
 if(!r.ok){L.msg='הפעולה נכשלה: '+r.msg;return lkDlg()}
 const o=r.r||{};if(o.n!=null)L.st=+o.n||0;
 if(sv==='void')L.msg='כל הקישורים בוטלו';
 else{if(!urlOk(o.url)){L.msg='לא התקבל קישור';return lkDlg()}L.url=o.url;L.msg=op==='renew'?'נוצר קישור חדש; הקודמים בוטלו':'נוצר קישור'}
 if(op==='mk-send'){L.busy=1;L.msg+=' · שולח מייל…';lkDlg();const s=await API.send({kind:'rep',c:L.c});L.busy=0;L.msg=L.msg.replace(' · שולח מייל…','')+' · '+sendMsg(s).msg}
 lkDlg()}
ACT.spLkDo=el=>{const op=el.dataset.op;if(!['make','mk-send','renew','void'].includes(op))return;
 if(op==='renew')return ask('ליצור קישור חדש? כל הקישורים הקודמים של הלקוח יפסיקו לעבוד.',()=>{lkDlg();lkRun(op)},'צור חדש');
 if(op==='void')return ask('לבטל את כל הקישורים של הלקוח? הם יפסיקו לעבוד.',()=>{lkDlg();lkRun(op)},'בטל');
 lkRun(op)};

/* ---------- הגדרות מייל / Gmail (מנהל) ---------- */
const MK=[['use','הדפסה'],['load','מכירת חבילה'],['void','ביטול הדפסה'],['adj','תיקון או העברת יתרה'],['low','תזכורת: יתרה נמוכה'],['exp','תזכורת: תפוגה קרובה']];
const WK=MK.concat([['rep','דוח פעילות'],['link','קישור לאזור אישי'],['pl','מחירון']]);
const WP=['n','biz','link','tn','bal','exp','what','amt','pct','days','tot','used','pl'];
const WN=/^[a-z0-9_]{1,512}$/,WL=/^[a-z]{2,3}(_[A-Za-z]{2})?$/;
const waTpl=k=>{const t=D.cfg&&D.cfg.wa&&D.cfg.wa.tpl&&D.cfg.wa.tpl[k];return t&&typeof t==='object'?{n:String(t.n||''),lang:String(t.lang||''),p:Array.isArray(t.p)?t.p.join(','):''}:{n:'',lang:'',p:''}};
const MI=[['bal','היתרה'],['hist','היסטוריה אחרונה'],['exp','תוקף החבילה'],['link','קישור לאזור האישי (אם נוצר ללקוח)']];
const MDEF={modes:{use:'ask',load:'auto',void:'ask',adj:'ask',low:'off',exp:'off'},inc:{bal:true,hist:true,exp:true,link:true},name:''};
function mailCfg(){const x=(D.cfg&&D.cfg.mail)||{},o={modes:{},inc:{},name:typeof x.name==='string'?x.name:''};
 MK.forEach(([k])=>{const v=x.modes&&x.modes[k];o.modes[k]=['auto','ask','off'].includes(v)&&!((k==='low'||k==='exp')&&v==='ask')?v:MDEF.modes[k]});
 MI.forEach(([k])=>{o.inc[k]=x.inc&&typeof x.inc[k]==='boolean'?x.inc[k]:MDEF.inc[k]});return o}
const openExt=u=>{try{const C=window.Capacitor;if(C&&C.isNativePlatform&&C.isNativePlatform())window.open(u,'_system');else window.open(u,'_blank','noopener')}catch(e){location.href=u}};
const GB={st:'בודק מצב…',con:'מכין קישור…',test:'שולח מייל בדיקה…',off:'מנתק…'};
function vMail(){if(!mgr())return'<div class="empty">הגדרות מייל זמינות למנהל בלבד</div>';
 const g=D.gmS,gm=g?g.gm:((D.cfg&&D.cfg.gm)||null),mc=mailCfg(),bz=D.gmBusy?' disabled':'';
 let st;if(!g&&D.gmBusy==='st')st='בודק…';else if(g&&g.configured===false)st='החיבור ל-Gmail עדיין לא הוגדר בשרת';else if(!gm)st='לא מחובר';
 else if(gm.st==='ok')st='<span class="sp-ok">מחובר</span> · <bdi dir="ltr">'+esc(gm.addr)+'</bdi>';else st='<b class="sp-er">החיבור פג</b> – חברו מחדש · <bdi dir="ltr">'+esc(gm.addr)+'</bdi>';
 const sel=(k,v)=>{const o=(k==='low'||k==='exp')?[['auto','אוטומטי'],['off','כבוי']]:[['auto','אוטומטי'],['ask','לשאול לפני שליחה'],['off','כבוי']];
  return`<label class="f"><span>${esc(MK.find(x=>x[0]===k)[1])}</span><select name="m_${k}">${o.map(([a,t])=>`<option value="${a}"${v===a?' selected':''}>${t}</option>`).join('')}</select></label>`};
 return`<div class="card"><h3>✉️ חיבור Gmail</h3><p>מצב: <b>${st}</b></p>${D.gmBusy?`<p class="note" id="sp-gmb">${esc(GB[D.gmBusy]||'')}</p>`:''}${D.gmMsg?`<p class="sp-pv" id="sp-gmm">${esc(D.gmMsg)}</p>`:''}
 <p class="note">המיילים ללקוחות יוצאו רק מהכתובת שתחברו. כל עוד אין Gmail מחובר – מיילים ללקוחות לא יישלחו בכלל (לא מכתובת אחרת). החיבור נפתח בדפדפן של הטלפון; אחרי האישור חזרו לאפליקציה ולחצו "רענון".</p>
 <div class="sp-acts"><button class="btn w" data-a="spGmCon"${bz}>${gm?'חבר מחדש':'חבר Gmail'}</button><button class="btn g" data-a="spGmRef"${bz}>רענון</button>
 <button class="btn g" data-a="spGmTest"${bz}${gm&&gm.st==='ok'?'':' disabled'}>שלח מייל בדיקה</button>${gm?`<button class="btn r" data-a="spGmOff"${bz}>נתק</button>`:''}</div></div>
 <form class="card" data-f="spMailSave"><h3>הודעות ללקוח</h3><p class="note">המצבים חלים על כל הערוצים (מייל / וואטסאפ): הם קובעים אם הודעה יוצאת, וערוץ הלקוח (בכרטיס הלקוח) קובע לאן. "לשאול" – אחרי הפעולה תוצג טיוטה ותאשרו לפני שליחה. לא נשלח מייל ללקוח שמסומן "בלי מיילים" או בלי כתובת אימייל.</p>
 ${MK.map(([k])=>sel(k,mc.modes[k])).join('')}<h3 style="margin-top:12px">מה לכלול במייל</h3>${MI.map(([k,t])=>`<label class="sp-cb"><input type="checkbox" name="i_${k}" value="1"${mc.inc[k]?' checked':''}><span>${esc(t)}</span></label>`).join('')}
 ${fld('שם השולח (אופציונלי)','name',mc.name,'text','maxlength="60" placeholder="ברירת מחדל: שם העסק"')}
 <h3 style="margin-top:12px">תבנית וואטסאפ לכל סוג הודעה</h3><p class="note">שם התבנית כפי שאושרה ב-Meta (אותיות קטנות באנגלית, ספרות וקו תחתי). בלי תבנית מאושרת לסוג ההודעה – נשלח מייל במקום (אם יש ללקוח כתובת). פרמטרים (אופציונלי): רשימה מופרדת בפסיקים לפי סדר {{1}},{{2}}… מתוך: ${WP.join(', ')}. ריק = סדר ברירת המחדל.</p>
 ${WK.map(([k,t])=>{const w=waTpl(k);return`<div class="sp-wt"><b>${esc(t)}</b>${fld('שם התבנית','wn_'+k,w.n,'text','dir="ltr" maxlength="80" placeholder="למשל: sp_print"')}${fld('שפה','wl_'+k,w.lang,'text','dir="ltr" maxlength="6" placeholder="he"')}${fld('פרמטרים','wp_'+k,w.p,'text','dir="ltr" maxlength="120" placeholder="n,what,amt,bal,exp,biz"')}</div>`}).join('')}
 <button class="btn w">שמור הגדרות הודעות</button></form>`}
FRM.spMailSave=async form=>{if(!mgr())return;const f=fd(form),mc={modes:{},inc:{},name:String(f.name||'').trim()};
 if(mc.name.length>60||/[\r\n<>"\\]/.test(mc.name))return toast('שם השולח לא תקין (בלי < > " \\ ועד 60 תווים)');
 MK.forEach(([k])=>{mc.modes[k]=f['m_'+k]});MI.forEach(([k])=>{mc.inc[k]=f['i_'+k]==='1'});
 const tpl={};
 for(const[k,t]of WK){const n=String(f['wn_'+k]||'').trim();if(!n)continue;if(!WN.test(n))return toast('שם תבנית לא תקין ('+t+'): אותיות קטנות באנגלית, ספרות וקו תחתי בלבד');
  const o={n},lg2=String(f['wl_'+k]||'').trim();if(lg2){if(!WL.test(lg2))return toast('שפה לא תקינה ('+t+'), למשל he');o.lang=lg2}
  const ps=String(f['wp_'+k]||'').split(',').map(x=>x.trim()).filter(Boolean);if(ps.length){if(ps.length>10||ps.some(x=>!WP.includes(x)))return toast('פרמטר לא מוכר ('+t+')');o.p=ps}
  tpl[k]=o}
 const r=await API.cfgMsg(mc,{tpl});if(!r.ok)return toast('השמירה נכשלה: '+r.msg);await load(1);toast('הגדרות ההודעות נשמרו');rerender()};
const inMail=()=>isBk()&&D.tab==='mail';
async function gmDo(busy,fn){if(D.gmBusy||!mgr()||!on())return;D.gmBusy=busy;D.gmMsg='';if(inMail())rerender();
 try{await fn()}finally{D.gmBusy='';if(inMail()&&!dOpen())rerender()}}
function gmStatus(){D.gmTry=1;return gmDo('st',async()=>{const r=await API.gmail({op:'status'});if(r.ok)D.gmS=r.r;else D.gmMsg='בדיקת המצב נכשלה: '+r.msg})}
ACT.spGmRef=()=>{D.gmTry=1;gmStatus()};
ACT.spGmCon=()=>gmDo('con',async()=>{const r=await API.gmail({op:'connect'});
 if(!r.ok){D.gmMsg='החיבור נכשל: '+r.msg;return}const u=(r.r||{}).url;if(!urlOk(u)){D.gmMsg='לא התקבל קישור לחיבור';return}
 openExt(u);D.gmMsg='אשרו ב-Google בדפדפן, ואז חזרו לאפליקציה ולחצו "רענון".'});
ACT.spGmTest=()=>gmDo('test',async()=>{const r=await API.gmail({op:'test'});
 if(!r.ok){D.gmMsg='הבדיקה נכשלה: '+r.msg;return}D.gmMsg=(r.r||{}).sent?'מייל בדיקה נשלח לכתובת שחוברה. בדקו שהגיע.':'מייל הבדיקה לא נשלח. נסו לחבר מחדש.'});
ACT.spGmOff=()=>ask('לנתק את Gmail? המיילים ללקוחות יפסיקו לצאת מהכתובת הזו.',()=>{closeDlg();gmDo('off',async()=>{const r=await API.gmail({op:'disconnect'});
 if(!r.ok){D.gmMsg='הניתוק נכשל: '+r.msg;return}D.gmS=null;D.gmTry=0;D.gmMsg='Gmail נותק.';await load(1)})},'נתק');

/* ---------- דו״ח לקוח ל-PDF (הרכיב נטען רק בלחיצה; עותק מקומי ב-vendor/html2pdf) ---------- */
let H2P=null;
function loadH2P(){if(window.html2pdf)return Promise.resolve();if(H2P)return H2P;
 H2P=new Promise((ok,no)=>{const s=document.createElement('script');s.src='vendor/html2pdf/html2pdf.bundle.min.js';s.onload=()=>ok();s.onerror=()=>{H2P=null;s.remove();no(new Error('טעינת רכיב ה-PDF נכשלה'))};document.head.appendChild(s)});return H2P}
ACT.spPdf=async el=>{const c=cust(D.sel.rep),src=document.getElementById('sp-rep');if(!c||!src||D.pdf)return;D.pdf=1;el.disabled=true;toast('מכין PDF…');let w;
 try{await loadH2P();w=document.createElement('div');w.className='sp-pdf';w.innerHTML='<h2>'+esc(biz().n)+'</h2>'+src.innerHTML;document.body.appendChild(w);
  const buf=await window.html2pdf().set({margin:8,html2canvas:{scale:2},jsPDF:{unit:'mm',format:'a4'}}).from(w).outputPdf('arraybuffer');
  const nm='דוח-'+String(c.n).replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,40)+'.pdf';
  if(typeof saveFile==='function')await saveFile(nm,new Uint8Array(buf),'application/pdf');else toast('השמירה אינה זמינה')}
 catch(e){toast('יצירת ה-PDF נכשלה')}finally{if(w)w.remove();D.pdf=0;try{el.disabled=false}catch(e){}}};

/* ---------- כניסה ויצוא ---------- */
/* 29.11.2026: משבצת במסך ה-+ למנהל העסק */window.spTile=()=>on()&&mgr()?`<button class="tile" data-a="addGo" data-v="sp" style="font-size:1rem">${ico('doc')}ספיישל פרינט</button>`:'';
const opt=()=>`<button class="opt" data-a="go" data-v="sp"><span>ספיישל פרינט<small>לקוחות, חבילות, הדפסות ויומן</small></span>${ico('chev')}</button>`;
{const o=V.more;if(typeof o==='function')V.more=function(){const r=o.apply(this,arguments);try{if(on()&&r&&typeof r.h==='string'&&r.h.includes('<div class="mlist">')&&!r.h.includes('data-v="sp"'))r.h=r.h.replace('<div class="mlist">',()=>'<div class="mlist">'+opt())}catch(e){}return r}}
{const o=V.wkMore;if(typeof o==='function')V.wkMore=function(){const r=o.apply(this,arguments);try{if(on()&&r&&typeof r.h==='string'&&!r.h.includes('data-v="sp"'))r.h=`<div class="mlist" style="margin-bottom:12px">${opt()}</div>`+r.h}catch(e){}return r}}
window.SP={on,feat,mgr,api:API,fn:fnSafe,names:SPN,load,menuHtml:opt,st:()=>D,reset:()=>{D=fresh()},preview:{cost:pvCost,check:pvCheck},parseTable};
window.addEventListener('online',()=>{try{D.off=0;if(on()&&isBk())load(1)}catch(e){}});
document.addEventListener('visibilitychange',()=>{try{if(!document.hidden&&on()&&isBk()){load(1);if(D.tab==='mail'&&mgr())gmStatus()}}catch(e){}});
})();
