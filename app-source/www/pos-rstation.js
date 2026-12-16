/* POS:M7 – pos-rstation.js – תחנת הדפסת קבלות (7.12.2026). המכשיר עם מדפסת הקבלות (בדרך כלל מחשב עם Chrome, 'win' / 'serial';
   או אנדרואיד עם USB / בלוטות' / רשת) מדפיס קבלות שקופה אחרת (טאבלט / טלפון בלי מדפסת, מדפסת {type:'remote'}) שולחת בענן.
   השולח – pos-devices.js (remotePrint). כאן – רק צד התחנה:
     הגדרה במכשיר "המכשיר הזה = תחנת הדפסת קבלות" (localStorage 'lp-pos-rst': {on, biz} – לעסק שבו הופעלה). מותר רק כשיש למכשיר מדפסת מקומית (לא 'remote').
     כשהיא דולקת והמשתמש מורשה לקופה (pos / posMgr, בעסק עם התוספת): לולאה ברקע בכל מסך – כל 3 שניות – גם כשהלשונית ברקע (16.12: היה 15 שניות ברקע, ו-Chrome מאט שעונים של לשונית ברקע עד פעם בדקה – הקבלה הגיעה באיחור;
     עכשיו השעון רץ ב-Worker, ש-Chrome לא מאט כך, ו-setTimeout רגיל נשאר כגיבוי).
     "דופק" b/{bizId}/posprns/main {by, at, on, name} כל 30 שניות (השולח: אין עדכון 90 שניות = אין תחנה).
     תפיסה אטומית של עבודה 'new' ב-posprnq (PATCH עם currentDocument.updateTime; החוקים: new → taken רק עם tk = המשתמש), הדפסה
     ב-LpPosHw.print דרך התור של Devices (לא מתערבב עם הדפסה מקומית), ואז done / err (code: PAPER_OUT / OFFLINE / ERROR / expired).
     עבודה ישנה מ-10 דקות (לפי שעון השרת – createTime) לא מודפסת: err 'expired' – כדי שלא יצאו פתאום קבלות ישנות.
     אף פעם לא פותחים מגירה (drawer:false, גם אם הגיע אחרת). השולח מוחק את המסמך אחרי שקרא את התשובה; התחנה מנקה done / err בני 2 דקות ומעלה,
     ו-new / taken תקועות בנות 15 דקות ומעלה. סימון done / err שנכשל (ניתוק) – ננסה שוב, לא נבלע.
     נקודה קטנה בפינת המסך (לא מודפסת) מראה את מצב התחנה. window.PosRst = {cfg, setCfg, why, state, station}. */
(function(root){
'use strict';
if(typeof window==='undefined'||!root.document)return;
const KEY='lp-pos-rst',OLD=10*60000,HB=30000,CLEAN=60000,KEEP=2*60000,STUCK=15*60000,RETRY=(root.LpRstT&&+root.LpRstT.retry)||1000;
const now=()=>Date.now();
/* ההגדרה שייכת לעסק שבו הופעלה (biz) – מעבר לעסק אחר לא הופך את המכשיר לתחנה שלו */
const cfg=()=>{try{const o=JSON.parse(localStorage.getItem(KEY)||'null')||{};return{on:o.on===true&&!!SY&&o.biz===SY.bizId}}catch(e){return{on:false}}};
const H=()=>root.LpPosHw||null,D=()=>root.Devices||null;
/* מורשה לקופה – כמו כניסה לקופה (pos-base.js seller), בעסק b עם התוספת pos */
function can(){try{return !!SY&&!!SY.refresh&&!SY.mg&&bzF('pos')&&bzB()&&(!!SY.sa||((isW()||isA())&&(wp('pos')||wp('posMgr'))))}catch(e){return false}}
/* למה אי אפשר להיות תחנה ('' = אפשר). p – המדפסת (ברירת מחדל: של המכשיר) */
function why(p){if(!can())return'למשתמש הזה אין הרשאת קופה בעסק הזה';const h=H();if(p===undefined)p=h&&h.printer?h.printer():null;
 if(!p)return'כדי להפעיל תחנה – בחרו קודם מדפסת קבלות שמחוברת למכשיר הזה';
 if(p.type==='remote')return'המכשיר הזה שולח קבלות לתחנה אחרת – כדי שיהיה תחנה, בחרו מדפסת שמחוברת אליו';return''}
const fld=o=>{const f={};for(const k in o){const v=o[k];f[k]=typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?{integerValue:String(Math.round(v))}:{stringValue:String(v)}}return f};
const fv=(d,k)=>{const v=d&&d.fields&&d.fields[k];return v?('stringValue' in v?v.stringValue:'integerValue' in v?+v.integerValue:'booleanValue' in v?v.booleanValue:undefined):undefined};
const did=d=>String(d&&d.name||'').split('/').pop();
const mask=ks=>ks.map(k=>'updateMask.fieldPaths='+k).join('&');
const W={busy:0,lk:0,err:'',last:'',hb:0,hbOn:null,cl:0,t:null,n:0,pf:[]}; // pf – סימוני done / err שלא נשמרו (ניתוק) – ננסים שוב בכל סבב
function label(){let s='';try{const h=H();s=h&&h.web&&h.web()?'מחשב':'מכשיר אנדרואיד';const o=JSON.parse(localStorage.getItem('lp-pos-dev')||'null');if(o&&o.bizId===SY.bizId&&/^K\d{1,4}$/.test(o.dev||''))s+=' '+o.dev}catch(e){}return s.slice(0,60)}
function state(){const c=cfg();if(!c.on)return{col:'',msg:'כבויה'};if(!can())return{col:'#888',msg:'אין הרשאה / לא מחובר'};
 if(W.err)return{col:'#e0483e',msg:W.err};if(W.busy)return{col:'#e6b422',msg:'מדפיס קבלה…'};return{col:'#2fae5b',msg:'פעילה'+(W.last?' · '+W.last:'')}}
function dot(){let e=document.getElementById('rstDot');const s=state();
 if(!s.col){if(e)e.remove();return}
 if(!e){if(!document.body)return;e=document.createElement('div');e.id='rstDot';e.setAttribute('aria-hidden','true');
  e.style.cssText='position:fixed;left:18px;bottom:4px;width:10px;height:10px;border-radius:2px;z-index:2147483000;pointer-events:none;opacity:.85;box-shadow:0 0 0 1px #0008';
  const st=document.createElement('style');st.textContent='@media print{#rstDot{display:none!important}}';e.appendChild(st);document.body.appendChild(e)}
 e.style.background=s.col;e.title='תחנת הדפסת קבלות: '+s.msg}
async function beat(on,force){if(!can())return;if(!force&&W.hbOn===on&&now()-W.hb<HB)return;
 await fsx('/posprns/main',{method:'PATCH',body:JSON.stringify({fields:fld({by:SY.uid,at:now(),on,name:label()})})});W.hb=now();W.hbOn=on}
const setDoc=(id,f,pre)=>fsx('/posprnq/'+id+'?'+mask(Object.keys(f))+'&'+pre,{method:'PATCH',body:JSON.stringify({fields:fld(f)})});
/* סימון התוצאה: 3 ניסיונות (אחרי 1 ו-2 שניות); עדיין נכשל (בלי רשת) – נשמר ב-W.pf ונשלח שוב בסבבים הבאים, כדי שהשולח יקבל תשובה.
   404 / 403 / 400 = המסמך נמחק או שהמצב כבר לא מאפשר – אין טעם לנסות שוב */
const fatal=e=>!!(e&&[400,403,404].includes(e.code));
async function fin(id,st,code){const f=code?{st,code,ts:now()}:{st,ts:now()};
 for(let i=0;i<3;i++){try{await setDoc(id,f,'currentDocument.exists=true');return true}catch(e){if(fatal(e))return false;if(i<2)await new Promise(r=>setTimeout(r,RETRY*(i+1)))}}
 W.pf=W.pf.filter(x=>x.id!==id);W.pf.push({id,f});return false}
async function finRetry(){const L=W.pf.splice(0);for(const x of L){try{await setDoc(x.id,x.f,'currentDocument.exists=true')}catch(e){if(!fatal(e))W.pf.push(x)}}}
function codeOf(e){const d=D();let c=d&&d._t&&d._t.codeOf?d._t.codeOf(e):'ERROR';if(c==='NO_PRINTER')c='OFFLINE';return['PAPER_OUT','OFFLINE','ERROR'].includes(c)?c:'ERROR'}
/* עבודה אחת: תפיסה (אטומית) → בדיקת גיל → הדפסה → done / err */
async function one(doc){const id=did(doc);if(!/^[A-Za-z0-9_-]{8,40}$/.test(id)||!doc.updateTime)return;
 try{await setDoc(id,{st:'taken',tk:SY.uid,ts:now()},'currentDocument.updateTime='+encodeURIComponent(doc.updateTime))}catch(e){return} /* תחנה אחרת תפסה / השולח ביטל */
 const ct=Date.parse(doc.createTime||'')||+fv(doc,'at')||0;
 if(!(now()-ct<OLD))return fin(id,'err','expired');
 let rc=null;try{rc=JSON.parse(String(fv(doc,'rc')||''))}catch(e){}
 if(!rc||typeof rc!=='object'||!Array.isArray(rc.lines))return fin(id,'err','ERROR');
 rc.drawer=false;delete rc.width; /* אף פעם לא פותחים מגירה מרחוק; רוחב – של המדפסת בתחנה */
 const h=H(),d=D();W.busy=1;dot();
 try{const run=()=>h.print(rc,{});const r=d&&typeof d.serial==='function'?await d.serial(run):await run();
  if(r&&r.printed===false){W.err='המדפסת לא זמינה';return fin(id,'err','OFFLINE')}
  W.err='';W.n++;W.last='הודפסה קבלה '+new Date().toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'});return fin(id,'done')}
 catch(e){const c=codeOf(e);W.err=d&&d.msg?d.msg(c):'ההדפסה נכשלה';return fin(id,'err',c)}
 finally{W.busy=0;dot()}}
const qry=(op,v)=>fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'posprnq'}],where:{fieldFilter:{field:{fieldPath:'st'},op,value:v}},limit:op==='IN'?30:10}})});
async function poll(){const r=await qry('EQUAL',{stringValue:'new'});
 return(r||[]).filter(x=>x&&x.document).map(x=>x.document).sort((a,b)=>(Date.parse(a.createTime)||0)-(Date.parse(b.createTime)||0))}
/* ניקוי: done / err שהשולח לא מחק (יצא מהמסך, נגמר הזמן) – אחרי 2 דקות. new / taken תקועות (תחנה שנסגרה באמצע, ביטול שנכשל) –
   אחרי 15 דקות (createTime של השרת, וגם at – החוקים מתירים מחיקה לפי at), כדי שהקבלה (אולי עם שם לקוח) לא תישאר בענן */
async function clean(){W.cl=now();try{const r=await qry('IN',{arrayValue:{values:['done','err','new','taken'].map(v=>({stringValue:v}))}});
 for(const x of(r||[])){const doc=x&&x.document;if(!doc)continue;const st=fv(doc,'st');
  const old=st==='done'||st==='err'?now()-(Date.parse(doc.updateTime)||now())>KEEP:now()-(Date.parse(doc.createTime)||now())>STUCK&&now()-(+fv(doc,'at')||now())>STUCK+60000;
  if(old)await fsx('/posprnq/'+did(doc),{method:'DELETE'}).catch(()=>{})}}catch(e){}}
const hidden=()=>document.visibilityState==='hidden';
/* שעון שלא מואט ברקע: Worker קטן (Blob) שולח הודעה כשהזמן עבר. בלי Worker (או שנכשל) – setTimeout רגיל.
   גם setTimeout גיבוי תמיד רץ במקביל; מה שמגיע ראשון מפעיל את הסבב, והשני מתבטל (tok) */
let WK=null,tok=0;
try{if(typeof Worker==='function'&&root.Blob&&root.URL&&typeof URL.createObjectURL==='function'){
 WK=new Worker(URL.createObjectURL(new Blob(['let t=0;onmessage=e=>{clearTimeout(t);const d=e.data||{};if(d.ms>=0)t=setTimeout(()=>postMessage(d.k),d.ms)}'],{type:'text/javascript'})));
 WK.onmessage=e=>fire(e.data);WK.onerror=()=>{WK=null}}}catch(e){WK=null}
function fire(k){if(k!==tok)return;tok=0;clearTimeout(W.t);W.t=null;tick()}
function sched(ms){const k=++tok;clearTimeout(W.t);W.t=setTimeout(()=>fire(k),ms);if(WK){try{WK.postMessage({k,ms})}catch(e){WK=null}}}
async function tick(){let wait=15000,lk=0;
 try{const c=cfg();
  if(!c.on||!can()){W.err='';if(c.on===false&&W.hbOn===true){try{await beat(false,true)}catch(e){}}return}
  if(W.lk){wait=3000;return}W.lk=lk=1;
  const w=why();if(w){W.err=w;return}
  const h=H();if(!h||!(await h.available())){W.err='אין חיבור למדפסת במכשיר הזה';return}
  if(navigator.onLine===false){W.err='אין חיבור לאינטרנט';wait=30000;return}
  try{await beat(true,false)}catch(e){W.err='אין חיבור לענן – בדקו את האינטרנט';wait=30000;return}
  let L;try{L=await poll()}catch(e){W.err='אין חיבור לענן – בדקו את האינטרנט';wait=30000;return}
  if(!W.busy)W.err='';
  if(W.pf.length)await finRetry();
  for(const doc of L)await one(doc);
  if(now()-W.cl>CLEAN)await clean();
  wait=L.length?300:3000}
 catch(e){W.busy=0;wait=30000}
 finally{if(lk)W.lk=0;dot();sched(wait)}}
function kick(ms){sched(ms||0)}
function setCfg(o){const on=!!(o&&o.on===true);try{localStorage.setItem(KEY,JSON.stringify({on,biz:String(SY&&SY.bizId||'')}))}catch(e){}W.err='';dot();
 if(!on){W.hbOn=null;beat(false,true).catch(()=>{})}else W.hbOn=null;kick(300)}
document.addEventListener('visibilitychange',()=>{if(!hidden()&&cfg().on)kick(200)});
root.addEventListener('lp-biz-change',()=>{W.hbOn=null;W.hb=0;W.cl=0;W.err='';kick(3000)});
sched(6000);
root.PosRst={cfg,setCfg,why,state,can,W,station:f=>{const d=D();return d&&typeof d.station==='function'?d.station(f):Promise.resolve(null)}};
})(window);
