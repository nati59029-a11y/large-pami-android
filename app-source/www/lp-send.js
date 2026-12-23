/* LP-SEND (22.12.2026, בקשת בעל העסק): מה שנשמר בלי אינטרנט נשלח לבד, גם כשהאפליקציה סגורה.
   - שלושה תורים: דפי משוב (FBL.out), הוצאות וצ'קים של עובד (lp-outbox) ומסמכים "שלח למנהל לטיפול" (lp-mqq, חדש – קודם נכשל בלי חיבור).
   - כשהאפליקציה על המסך – המסכים שולחים (fbPush, flush, mqPush), כמו קודם. כשהיא לא על המסך או סגורה – אנדרואיד שולח (תוסף LpSend, LpSendJob):
     hand() מעביר לו עותק מוכן של כל פריט, sync() קורא מה הוא כבר שלח ומוציא מהתור.
   - התור שבמכשיר הוא המקור. כל מסמך נוצר בענן במזהה קבוע, ולכן שליחה כפולה לא יוצרת כפילות.
   - בדפדפן / APK ישן בלי התוסף: רק התור, שנשלח כשהאפליקציה פתוחה. */
(function(){
'use strict';
const NOW='__LP_NOW__',RID='__LP_ID__',MQK=LK('lp-mqq');
const nT={integerValue:NOW};
const plug=()=>{try{const C=window.Capacitor;if(!C||!(C.isNativePlatform&&C.isNativePlatform())||(C.isPluginAvailable&&!C.isPluginAvailable('LpSend')))return null;return(C.Plugins&&C.Plugins.LpSend)||null}catch(e){return null}};
const S0={bad:0,h:null,t:0,sy:null,had:0};
const hash=s=>{let a=5381,b=52711;for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=(a*33^c)>>>0;b=(b*31+c)>>>0}return a.toString(36)+b.toString(36)};
const lim=(p,ms)=>new Promise((ok,no)=>{const t=setTimeout(()=>no(new Error('time')),ms);p.then(v=>{clearTimeout(t);ok(v)},e=>{clearTimeout(t);no(e)})});
/* אנדרואיד שולח עכשיו במקום המסכים */
const bg=()=>!!(document.hidden&&!S0.bad&&plug());
const note=()=>plug()?'יישלח לבד כשיהיה אינטרנט, גם אם האפליקציה סגורה.':'יישלח לבד כשיהיה אינטרנט והאפליקציה פתוחה.';

/* ---------- "שלח למנהל לטיפול": תור במכשיר ---------- */
const mqAll=()=>{try{const a=JSON.parse(localStorage.getItem(MQK));return Array.isArray(a)?a.filter(x=>x&&idOk(x.id)):[]}catch(e){return[]}};
const mqSet=a=>{if(a.length)localStorage.setItem(MQK,JSON.stringify(a));else localStorage.removeItem(MQK)};
const mqL=()=>mqAll().filter(x=>x.uid===SY.uid);
const mqUpd=it=>{try{mqSet(mqAll().map(x=>x.f===it.f?it:x))}catch(e){}};
const fdel=async k=>{try{const d=await idb();await new Promise(z=>{const t=d.transaction('f','readwrite');t.objectStore('f').delete(k);t.oncomplete=z;t.onerror=z})}catch(e){}};
async function mqAdd(o,v){const it={id:o.id,k:o.k,np:o.np,uid:SY.uid,at:Date.now(),f:'mqf:'+o.id};
 await fput(it.f,v);try{mqSet(mqAll().filter(x=>x.f!==it.f).concat(it))}catch(e){fdel(it.f);throw new Error('אין מקום לשמור במכשיר')}
 later();await mqPush();return mqL().find(x=>x.f===it.f)||null}
function mqSent(it,id){try{mqSet(mqAll().filter(x=>x.f!==it.f))}catch(e){}fdel(it.f);mqOutSet(mqOut().filter(x=>x!==id).concat(id));MQ.mat=0;later()}
const has=async(p,fld)=>{try{const d=await fsx(p);return!fld||gv(d,fld)===SY.uid}catch(e){if(e.offline)throw e;return false}};
async function mqOne(it){const v=await fget(it.f);if(!v){const e=new Error('הצילום חסר');e.gone=1;throw e}
 for(let go=0;go<2;go++){let late=0;
  if(!it.s){try{await mqPostDoc(it.id,it.k,it.np)}catch(e){if(e.code!==409&&!(e.code===403&&await has('/mq/'+it.id,'uid')))throw e}
   it.s=1;mqUpd(it)}
  for(let i=0;i<it.np&&!late;i++){try{await mqPostPart(it.id,i,v)}catch(e){if(e.code===409)continue;if(e.code!==403)throw e;if(await has('/mq/'+it.id+'/p/'+i))continue;if(go)throw e;late=1}}
  if(!late)return it.id;
  /* השרת מקבל את הצילום רק 15 דקות אחרי פתיחת המסמך: החיבור נפל באמצע – מתחילים מחדש במזהה חדש */
  it.id='q'+uid();delete it.s;mqUpd(it)}}
let mb=null;
function mqPush(){if(mb)return mb;if(!isW()||bg()||!mqL().length)return Promise.resolve(0);
 mb=(async()=>{await sync();let n=0;for(const it of mqL()){try{const id=await mqOne(it);mqSent(it,id);n++}catch(e){if(e.gone){mqSet(mqAll().filter(x=>x.f!==it.f));toast('מסמך אחד לא נשלח: הצילום לא נמצא במכשיר');continue}
   it.err=e.offline?'':e.code===403?'השרת לא קיבל את המסמך (אין הרשאה). הוא שמור במכשיר.':'השליחה נכשלה.';mqUpd(it);if(e.offline)break}}return n})().catch(()=>0).then(n=>{mb=null;return n});return mb}
const card=()=>{const L=mqL();if(!L.length)return'';const e=L.find(x=>x.err);return`<div class="card" id="lpsmq"><b>${L.length>1?L.length+' מסמכים ממתינים':'מסמך אחד ממתין'} לשליחה למנהל</b><p class="note">${esc(e?e.err+' ':'')}${note()}</p><button class="btn g" data-a="lpsNow">נסה לשלוח עכשיו</button></div>`};
ACT.lpsNow=async()=>{if(navigator.onLine===false)return toast('אין חיבור לאינטרנט. '+note());toast('שולח…');const n=await mqPush();toast(n?'נשלחו '+n:'עוד לא נשלח');rerender()};

/* ---------- העברה לאנדרואיד ---------- */
const post=(p,id)=>FSB()+p+'?documentId='+encodeURIComponent(id);
const J=f=>JSON.stringify({fields:f});
/* כל פריט: { id, sig, make() → [[method, flags, url, body]…] או null } */
function items(){const L=[];if(!SY.uid||!SY.refresh||SY.mg)return L;
 if(fbRole()&&bzF('feedback'))for(const r of FBL.out)L.push({id:'fb-'+r.id,q:'fb',r,sig:hash(JSON.stringify([r.f,r.by,r.at,r.st||'ok',r.upd||0,r.man||0])),make:()=>mkFb(r)});
 if(isW()){for(const it of obGet())L.push({id:'ob-'+it.id,q:'ob',r:it,sig:hash(JSON.stringify([it.created,it.data])),make:()=>mkOb(it)});
  for(const it of mqL())L.push({id:'mq-'+it.id,q:'mq',r:it,sig:it.id,make:()=>mkMq(it)})}
 if(window.LPS)LPS.exts.forEach(x=>L.push(...x.items()));
 return L.filter(x=>/^[A-Za-z0-9_-]{1,118}$/.test(x.id))}
async function mkFb(r){
 if(r.upd)return[['PATCH','',FSB()+'/fb/'+r.id+'?updateMask.fieldPaths=data&updateMask.fieldPaths=st',J({data:sv(fbRecJ(r)),st:sv('ok')})]];
 const img=r.hi?(await fget('fb:'+r.id))||'':'';
 if(fbAdmin())return[['PATCH','',FSB()+'/fb/'+r.id,J({data:sv(fbRecJ(r)),img:sv(img),owner:sv(SY.uid),at:sv(r.at),st:sv(r.st||'ok')})]];
 const S=[];let hp=r.hp||0;
 if(r.hi&&!hp){let hu='';try{hu=await fget('fbhi:'+r.id)||''}catch(e){}const n=Math.ceil(hu.length/CH);if(n&&n<=6){for(let k=0;k<n;k++)S.push(['POST','O',post('/chunks','fbhi_'+r.id+'_'+k),J({owner:sv(SY.uid),data:sv(hu.slice(k*CH,(k+1)*CH))})]);hp=n}}
 S.push(['POST','',post('/fb',r.id),J({data:sv(fbRecJ(Object.assign({},r,{hp}))),img:sv(img),owner:sv(SY.uid),at:sv(r.at),st:sv('new')})]);return S}
async function mkOb(it){let file='';if(it.fileId){try{file=await fget(it.fileId)||''}catch(e){}}if(!file&&!it.nopic)return null;
 const n=Math.max(1,Math.ceil(file.length/CH));if(n>12)return null;const S=[];
 for(let k=0;k<n;k++)S.push(['POST','O',post('/chunks',it.id+'_'+k),J({owner:sv(SY.uid),data:sv(file.slice(k*CH,(k+1)*CH))})]);
 S.push(['POST','TO',post('/inbox',it.id),J(Object.assign(obFlds(it,n),{t:nT}))]);
 const c=it.data&&it.data.repl?null:coFlds(it);if(c)S.push(['POST','TSU',post('/cashout',it.id),J(Object.assign(c,{t:nT}))]);return S}
async function mkMq(it){const v=await fget(it.f);if(!v)return null;
 const S=[['POST','TU',FSB()+'/mq?documentId='+RID,J({uid:sv(SY.uid),by:sv(fbBy()),t:nT,st:sv('new'),k:sv(it.k),np:iv(it.np)})]];
 for(let i=0;i<it.np;i++)S.push(['POST','ER',FSB()+'/mq/'+RID+'/p?documentId='+i,J({data:sv(v.slice(i*CH,(i+1)*CH))})]);return S}
const list=async P=>{const r=(await lim(P.list(),8000))||{};S0.v=r.v||1;return r.items||[]};/* v2: אנדרואיד יודע לשלוח גם מחיקה */
function later(){if(!plug())return;clearTimeout(S0.t);S0.t=setTimeout(()=>{hand()},navigator.onLine===false||document.hidden?50:1500)}
/* מעביר לאנדרואיד מה שעוד לא אצלו, ומוחק משם מה שכבר לא בתור */
function hand(){const P=plug();if(!P)return Promise.resolve();if(S0.h){S0.ag=1;return S0.h}
 S0.h=(async()=>{const u=SY.uid;if(!items().length&&!S0.had)return;S0.had=1;await sync();const L=items();
  const N=new Map((await list(P)).map(x=>[x.id,x]));
  for(const x of L){const o=N.get(x.id);if(o&&o.sig===x.sig&&o.uid===u)continue;const st=await x.make();if(!st)continue;if(SY.uid!==u)return;
   await P.begin({id:x.id});for(let k=0;k<st.length;k++)await P.body({id:x.id,k,body:st[k][3]});if(SY.uid!==u)return;
   await P.commit({id:x.id,uid:u,sig:x.sig,steps:st.map(s=>s.slice(0,3).join('\t')),refresh:SY.refresh,tokenUrl:`https://securetoken.googleapis.com/v1/token?key=${FB.apiKey}`})}
  const q=new Set(items().map(x=>x.id)),gone=[...N.keys()].filter(id=>!q.has(id)&&N.get(id).st!=='done');if(gone.length)await P.del({ids:gone});
  if(!q.size&&!N.size)S0.had=0;S0.bad=0})().catch(()=>{/* התור עצמו שמור; המסכים ישלחו גם ברקע */S0.bad=1}).then(()=>{S0.h=null;if(S0.ag){S0.ag=0;later()}});return S0.h}
/* מה אנדרואיד כבר שלח – יוצא מהתור */
function sync(){const P=plug();if(!P)return Promise.resolve(0);if(S0.sy)return S0.sy;
 S0.sy=(async()=>{const A=await list(P);let on=0;/* משימות וחוסרים (offline-q.js): גם פריט שנשלח רק בחלקו */A.forEach(x=>{const h=LPS.exts.find(z=>z.re.test(x.id));if(h&&(x.st==='done'||x.step>0))on+=h.got(x)});
  const D=A.filter(x=>x.st==='done');if(!D.length)return on;const M=new Map(items().map(x=>[x.id,x]));let n=D.some(d=>/^[oc]q-/.test(d.id))&&on?1:0,co=0;
  for(const d of D){const x=M.get(d.id);if(!x||x.q==='oq'||x.q==='cq'||d.uid!==SY.uid)continue;
   if(x.q==='mq'){const m=/^id ([A-Za-z0-9_-]{1,80})$/.exec(d.msg||'');mqSent(x.r,m?m[1]:x.r.id);n++;continue}
   if(x.sig!==d.sig)continue;/* הפריט השתנה אחרי ההעברה – נשלח שוב */
   if(x.q==='fb')fbSentOk(x.r);else{obSet(obGet().filter(o=>o.id!==x.r.id));if(/^soft 403/.test(d.msg||''))co=1}n++}
  S0.had=1;await P.del({ids:D.map(x=>x.id)});
  if(n&&!document.hidden){toast(co?CO_NO:on?'מה שחיכה במכשיר נשלח':n>1?n+' פריטים נשלחו למנהל':'פריט אחד נשלח למנהל');redraw()}return n})().catch(()=>0).then(n=>{S0.sy=null;return n});return S0.sy}
const redraw=()=>{try{const a=document.activeElement;if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))return;if(isW()&&document.body.classList.contains('wk')){if(WS==='home')rerender()}else if(cur().v==='fb')rerender()}catch(e){}};
/* יציאה מהחשבון: שום דבר לא נשלח בלי משתמש מחובר. התורים עצמם נשארים כמו קודם */
function out(){clearTimeout(S0.t);const P=plug();if(P)Promise.resolve(P.clear()).catch(()=>{});S0.had=0}

/* ---------- מתי ---------- */
let kb=0;
async function kick(){if(kb||document.hidden||!SY.uid||SY.mg||navigator.onLine===false)return;kb=1;
 try{await sync();const a=isW()?obGet().length+mqL().length:0;if(FBL.out.length)await fbPush();if(isW()){if(obGet().length)await flush();await mqPush();if(window.OQ)await OQ.flush();if(window.CQ)await CQ.flush();if(a!==obGet().length+mqL().length)redraw()}else{if(window.OQ)await OQ.flush();if(window.CQ)await CQ.flush()}if(window.OQ)OQ.notes()}catch(e){}finally{kb=0}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)hand();else setTimeout(kick,300)});
window.addEventListener('online',()=>setTimeout(kick,300));
setInterval(()=>{if(FBL.out.length||(window.OQ&&OQ.n())||(window.CQ&&CQ.n())||(isW()&&(obGet().length||mqL().length)))kick()},60000);
setTimeout(()=>{S0.had=1;kick().then(later);if(navigator.onLine===false)later()},3500);
{const P=plug();if(P&&P.addListener)try{P.addListener('sent',()=>{sync()})}catch(e){}}
window.LPS={v:()=>S0.v||1,exts:[],bg,note,card,later,hand,sync,out,kick,mqAdd,mqPush,mqN:()=>mqL().length};
})();
