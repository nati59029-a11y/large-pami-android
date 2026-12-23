/* OFFLINE-Q (22.12.2026, שלב 2 של "עבודה בלי אינטרנט"): משימות (tasks), משימות פרטיות (ptk) וחוסרים (hsr). שלב 4: בקשות למנהל (rq), כולל תגובות ותמונות.
   עוטף את fsx: כתיבה לאוספים האלה בלי חיבור – או כשלאותו פריט כבר יש שינוי שמחכה – נשמרת בתור במכשיר ונחשבת הצלחה, והמסכים ממשיכים כרגיל.
   קריאה (שאילתה / רשימת תגובות ותמונות) מחזירה את מה שבשרת (או העותק השמור) עם השינויים שמחכים מעליו.
   שליחה: לפי הסדר בכל פריט. האפליקציה על המסך – מכאן (flush); לא על המסך או סגורה – אנדרואיד (lp-send.js / LpSend).
   - החותמות נקבעות ברגע השליחה (הכללים מקבלים רק זמן קרוב לשעון השרת): NOW, וגם "באיחור" (LATE) לפי היעד.
   - מי שנשלח ראשון קובע: משימה שכבר נלקחה / פריט שהשתנה בינתיים – השינויים שלנו לא דורסים, והמשתמש מקבל הודעה (notes) עם מה שלא נשמר.
   - 22.12.2026: גם מחיקת משימה, העברה לעובד אחר וביטול תפיסה (מנהל). אם מצב המשימה השתנה בינתיים (למשל בוצעה) – לא דורסים. סימון "נקרא" ומחיקת תגובה – לא בתור. */
(function(){
'use strict';
if(typeof window.fsx!=='function'||!window.LPS)return;
const base=window.fsx,NOW='__LP_NOW__',QK=LK('lp-oq'),NK=LK('lp-oqn');
/* [1] אוסף, [2] מזהה, [3] תת-אוסף ("c", "p", "c/<תגובה>/p"), [4] מזהה בתוכו, [5] פרמטרים */
const PH=/^\/(tasks|ptk|hsr|rq)(?:\/([A-Za-z0-9_-]{1,80})(?:\/(c\/[A-Za-z0-9_-]{1,80}\/p|c|p)(?:\/([A-Za-z0-9_-]{1,80}))?)?)?(?:\?(.*))?$/;
const dir=x=>x.slice(0,x.lastIndexOf('/')),last=x=>x.slice(x.lastIndexOf('/')+1);
const TF={sub:1,ok:1,clt:1,cAt:1,cr:1,sa:1,nd:1,t:1,ut:1,aAt:1};
const off=()=>typeof navigator!=='undefined'&&navigator.onLine===false;
const offE=()=>{const e=new Error('אין חיבור לאינטרנט');e.offline=true;return e};
const cl=x=>JSON.parse(JSON.stringify(x));
const rd=k=>{try{const a=JSON.parse(localStorage.getItem(k));return Array.isArray(a)?a:[]}catch(e){return[]}};
const wr=(k,a)=>{if(a.length)localStorage.setItem(k,JSON.stringify(a));else localStorage.removeItem(k)};
/* פריט בתור: { c אוסף, id, u משתמש, b מסמך כפי שנראה (או null ביצירה), nm שם לתצוגה, S:[צעד] }; צעד: { k, m, p נתיב, s תת-מסמך, f שדות, x מסכה, t זמן, big:{שדה: מפתח קובץ} } */
const all=()=>rd(QK),mine=()=>all().filter(x=>x.u===SY.uid);
const get=(c,id)=>mine().find(x=>x.c===c&&x.id===id);
const put=it=>{const a=all(),i=a.findIndex(x=>x.u===it.u&&x.c===it.c&&x.id===it.id);if(!it.S.length){if(i>=0)a.splice(i,1)}else if(i>=0)a[i]=it;else a.push(it);wr(QK,a)};
const fdel=async k=>{try{const d=await idb();await new Promise(z=>{const t=d.transaction('f','readwrite');t.objectStore('f').delete(k);t.oncomplete=z;t.onerror=z})}catch(e){}};
const dropF=S=>S.forEach(s=>Object.values(s.big||{}).forEach(fdel));
const RAW={};/* המסמכים שנראו לאחרונה בשאילתות: "אוסף/מזהה" → מסמך */
/* אחרי כתיבה שהצליחה השרת מחזיר את המסמך המלא – זה מה ש"נראה" מעכשיו (בלי תמונות) */
const seen=(c,id,sub,r)=>{if(!sub&&r&&r.fields&&r.updateTime){const f={};for(const k in r.fields){const v=r.fields[k];f[k]=v&&typeof v.stringValue==='string'&&v.stringValue.length>3000?{stringValue:'x'}:v}RAW[c+'/'+id]=Object.assign({},r,{fields:f})}return r};
const BIG={};/* תמונות שבתור, לתצוגה בלי קריאה חוזרת מהדיסק */
const dName=(c,id)=>'x/documents/'+c+'/'+id;

/* ---------- מה מוצג ---------- */
const fv=s=>{const f=Object.assign({},s.f);for(const k in s.big||{})f[k]={stringValue:BIG[s.big[k]]||''};return f};
function doc(it){let d=it.b?cl(it.b):null;for(const s of it.S){if(s.s)continue;if(s.m==='DELETE')return null;if(!d)d={name:dName(it.c,it.id),fields:{},updateTime:''};d.fields=d.fields||{};(s.x||Object.keys(s.f)).forEach(k=>{if(k in s.f||(s.big&&k in s.big)){if(s.big&&k in s.big)d.fields[k]={stringValue:'x'};else d.fields[k]=s.f[k]}else delete d.fields[k]})}return d}
const val=v=>v?('stringValue'in v?v.stringValue:'integerValue'in v?String(v.integerValue):'booleanValue'in v?v.booleanValue:undefined):undefined;
function hit(w,d){if(!w)return true;if(w.compositeFilter)return w.compositeFilter.op==='AND'&&w.compositeFilter.filters.every(x=>hit(x,d));const f=w.fieldFilter;if(f&&f.op==='IN')return((f.value.arrayValue||{}).values||[]).some(v=>val(v)===val(d.fields&&d.fields[f.field.fieldPath]));return!!f&&f.op==='EQUAL'&&val(d.fields&&d.fields[f.field.fieldPath])===val(f.value)}
function overQ(sq,r){const c=sq.from[0].collectionId,Q=mine().filter(x=>x.c===c),R=(r||[]).filter(x=>x.document);R.forEach(x=>{RAW[c+'/'+idOf(x.document)]=x.document});if(!Q.length)return r;
 const M=new Map(Q.map(x=>[x.id,x]));return R.filter(x=>!M.has(idOf(x.document))).concat(Q.map(it=>{const fr=R.find(x=>idOf(x.document)===it.id);const d=doc(fr?Object.assign({},it,{b:fr.document}):it);return d&&hit(sq.where,d)?{document:d}:null}).filter(Boolean))}

/* ---------- כניסה לתור ---------- */
const label=(c,d)=>{const f=d&&d.fields||{};return String(val(f.txt)||val(f.n)||(c==='hsr'?'חוסר':c==='rq'?'בקשה למנהל':'משימה')).slice(0,80)};
async function enq(P,m,body){const[,c,id0,sub,sid0,qs]=P,q=new URLSearchParams(qs||''),dq=q.get('documentId'),id=id0||dq,sid=sub?(sid0||dq):'';
 const u=SY.uid,now=Date.now(),F=body&&body.fields||{},s={k:now.toString(36)+Math.random().toString(36).slice(2,6),m,t:now,f:{}};if(sub)s.s=sub+'/'+sid;
 const mk=q.getAll('updateMask.fieldPaths');if(mk.length)s.x=mk;else if(m==='PATCH'&&!sub)s.x=Object.keys(F);
 for(const k in F){const v=F[k];if(v&&typeof v.stringValue==='string'&&v.stringValue.length>3000){const fk='oq:'+s.k+k;await fput(fk,v.stringValue);BIG[fk]=v.stringValue;(s.big=s.big||{})[k]=fk}else s.f[k]=v}
 if(SY.uid!==u)throw offE();
 let it=get(c,id);if(!it){const b=m==='POST'&&!sub?null:RAW[c+'/'+id]||null;if(!b&&!(m==='POST'&&!sub)){dropF([s]);throw offE()}it={c,id,u,b:b?cl(b):null,S:[]}}
 /* מחיקה של משימה שעוד לא נשלחה – פשוט יוצאת מהמכשיר */if(m==='DELETE'&&!sub&&!it.b&&!it.sent&&!it.tr){const o=it.S;it.S=[];put(it);dropF(o);LPS.later();return{}}
 it.S.push(s);{const z=doc(it);if(z)it.nm=label(c,z);else if(!it.nm)it.nm=label(c,it.b)}try{put(it)}catch(e){dropF([s]);throw new Error('אין מקום לשמור במכשיר – הפעולה לא נשמרה')}
 LPS.later();if(!off())setTimeout(flush,1500);else{clearTimeout(enq.t);enq.t=setTimeout(()=>{if(mine().length)toast('נשמר במכשיר – יישלח לבד כשיהיה אינטרנט')},1800)}
 return{name:dName(c,id)+(sub?'/'+s.s:''),fields:F,updateTime:''}}

window.fsx=fsx=async function(path,opt,root){
 const m=String(opt&&opt.method||'GET').toUpperCase();
 if(root||!SY.uid||SY.mg)return base.apply(this,arguments);
 if(path===':runQuery'){let sq=null;try{sq=JSON.parse(opt.body).structuredQuery}catch(e){}const c=sq&&sq.from&&sq.from[0]&&sq.from[0].collectionId;if(!/^(tasks|ptk|hsr|rq)$/.test(c||''))return base.apply(this,arguments);
  let r;try{r=await base.apply(this,arguments)}catch(e){if(!(e&&e.offline)||!mine().some(x=>x.c===c))throw e;r=[]}return overQ(sq,r)}
 const P=PH.exec(path);if(!P)return base.apply(this,arguments);
 const c=P[1],id=P[2],sub=P[3],sid=P[4],q=P[5]||'';
 if(m==='GET'){const it=id&&get(c,id);if(!it||!sub){return base.apply(this,arguments)}
  const L=it.S.filter(s=>s.s&&dir(s.s)===sub);if(!L.length&&!off())return base.apply(this,arguments);
  for(const s of L)for(const k of Object.values(s.big||{}))if(!BIG[k])BIG[k]=await fget(k).catch(()=>'')||'';
  const D=L.filter(s=>s.m!=='DELETE').map(s=>({name:dName(c,id)+'/'+s.s,fields:fv(s)}));
  if(sid){const d=D.filter(x=>idOf(x)===sid).pop();return d||base.apply(this,arguments)}
  let r;try{r=await base.apply(this,arguments)}catch(e){if(!e.offline&&e.code!==404&&e.code!==403)throw e;r={}}
  const ids=new Set(D.map(idOf));return Object.assign({},r,{documents:((r&&r.documents)||[]).filter(x=>!ids.has(idOf(x))).concat(D)})}
 /* לא בתור: מחיקה (חוץ מהחלפת תמונה של חוסר), סימון "נקרא" */
 const can=(m==='POST'||m==='PATCH'||(m==='DELETE'&&(sub?sub==='p'&&(c==='hsr'||c==='tasks'):c==='tasks'||c==='ptk')))&&!/fieldPaths=rd\./.test(q)&&(id||/documentId=/.test(q));
 const eid=id||(new URLSearchParams(q)).get('documentId');
 if(!can){if(id&&get(c,id)&&!/fieldPaths=rd\./.test(q)){await flush();if(get(c,id))throw off()?offE():new Error('יש בפריט הזה שינויים שעוד לא נשלחו. נסה שוב בעוד רגע')}return base.apply(this,arguments)}
 let b=null;if(m!=='DELETE')b=JSON.parse(opt.body);
 if(off()||get(c,eid))return enq(P,m,b);
 try{return seen(c,eid,sub,await base.apply(this,arguments))}catch(e){if(!e||!e.offline)throw e;return enq(P,m,b)}};

/* ---------- בניית הבקשה: זמן השליחה במקום זמן ההקשה ---------- */
const dlOf=d=>{const f=d&&d.fields||{},n=k=>f[k]?+f[k].integerValue||0:null,dl=n('dl');return dl===null||dl<0?n('due')||0:dl};
/* T: מספר (שליחה מכאן) או null (לאנדרואיד – סימונים שהוא מחליף) */
function build(it,s,T){const at=o=>T==null?NOW+(o?'+'+o+'__':''):String(T+o),near=v=>Math.abs(+v-s.t)<120000;
 const st=(v,k,top)=>{if(!v||typeof v!=='object')return v;if('integerValue'in v&&TF[k]&&near(v.integerValue))return{integerValue:at(0)};
  if(top&&k==='due'&&s.m==='POST'&&'integerValue'in v)return{integerValue:at(+v.integerValue-s.t)};
  if(v.mapValue)return{mapValue:{fields:Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([a,b])=>[a,st(b,a)]))}};
  if(v.arrayValue&&k==='h'){const A=v.arrayValue.values||[];return{arrayValue:{values:A.map((x,i)=>i===A.length-1?st(x,''):x)}}}return v};
 const f=Object.fromEntries(Object.entries(s.f).map(([k,v])=>[k,st(v,k,1)]));
 if(it.c==='tasks'&&!s.s&&val(s.f.st)==='done'&&s.f.sub&&s.f.late){const dl=dlOf(doc(Object.assign({},it,{S:it.S.slice(0,it.S.indexOf(s))})));f.late={stringValue:!dl?'':T==null?'__LP_LATE:'+dl+'__':T>dl?'1':''}}
 return f}
const pathOf=(it,s)=>{const b='/'+it.c;if(s.s)return s.m==='POST'?b+'/'+it.id+'/'+dir(s.s)+'?documentId='+encodeURIComponent(last(s.s)):b+'/'+it.id+'/'+s.s;
 if(s.m==='DELETE')return b+'/'+it.id;
 return s.m==='POST'?b+'?documentId='+encodeURIComponent(it.id):b+'/'+it.id+'?'+(s.x||[]).map(k=>'updateMask.fieldPaths='+encodeURIComponent(k)).join('&')+'&currentDocument.exists=true'};
async function full(it,s,T){const f=build(it,s,T);for(const k in s.big||{}){const v=await fget(s.big[k]);if(!v){const e=new Error('הצילום לא נמצא במכשיר');e.gone=1;throw e}f[k]={stringValue:v}}return f}

/* ---------- שליחה מהמסך ---------- */
const noteAdd=(it,why)=>{const cm=it.S.filter(s=>s.s&&s.s[0]==='c').map(s=>val(s.f.txt)).filter(Boolean);try{wr(NK,rd(NK).concat({u:it.u,n:it.nm,w:why,cm,p:it.S.some(s=>s.big)?1:0,t:Date.now()}).slice(-20))}catch(e){}};
const eqv=(a,b)=>JSON.stringify(a===undefined?null:a)===JSON.stringify(b===undefined?null:b);
/* השרת כבר במצב שרצינו? (התשובה של ניסיון קודם אבדה) – משווים רק שדות שאינם זמן */
const same=(s,d)=>(s.x||Object.keys(s.f)).every(k=>TF[k]||k==='h'||k==='od'||k==='late'||(s.big&&k in s.big)||eqv(s.f[k],d.fields&&d.fields[k])||(!val(s.f[k])&&!val(d.fields&&d.fields[k])));
async function cur1(it){try{return await base('/'+it.c+'/'+it.id)}catch(e){if(e.offline)throw e;return null}}
async function one(it,s){const go=async f=>base(pathOf(it,s),s.m==='DELETE'?{method:'DELETE'}:{method:s.m,body:JSON.stringify({fields:f})});
 let f=s.m==='DELETE'?null:await full(it,s,Date.now());
 const hx=it.c==='hsr'&&!s.s&&s.m==='PATCH';let d=null;
 if(hx){/* חוסר: השתנה אצל מישהו אחר מאז שנראה – לא דורסים. ההיסטוריה (h) נבנית על מה שבשרת */
  d=await cur1(it);if(DC.stale&&off())throw offE();if(!d)throw Object.assign(new Error('הפריט כבר לא קיים'),{conf:1});if(same(s,d)&&(s.f.st||s.f.n))return;
  const u0=it.b&&it.b.fields&&it.b.fields.ut,u1=d.fields&&d.fields.ut;if(it.b&&!it.sent&&!eqv(u0,u1)&&!eqv(it.b.fields.st,d.fields.st))throw Object.assign(new Error('הפריט עודכן בינתיים על ידי מישהו אחר'),{conf:1});
  if(it.b&&!it.sent&&!eqv(u0,u1)&&(s.f.n||s.f.vr&&!eqv(it.b.fields.vr,d.fields.vr)&&!eqv(s.f.vr,d.fields.vr)))throw Object.assign(new Error('הפריט נערך בינתיים על ידי מישהו אחר'),{conf:1});
  if(f.h){const H=(d.fields.h&&d.fields.h.arrayValue&&d.fields.h.arrayValue.values)||[],L=f.h.arrayValue.values;f.h={arrayValue:{values:H.concat(L[L.length-1]).slice(-Math.max(L.length,H.length+1))}}}}
 try{seen(it.c,it.id,s.s,await go(f))}catch(e){if(e.offline||!e.code||e.code>=500||e.code===429||e.code===401)throw e;if(e.code===409)return;if(s.m==='DELETE'&&e.code===404)return;
  if(s.s){let x=null;try{x=await base('/'+it.c+'/'+it.id+'/'+s.s)}catch(z){if(z.offline)throw z}if(x&&s.m!=='DELETE'&&val(x.fields&&x.fields.uid)===SY.uid)return}
  else if(d=await cur1(it)){if(same(s,d))return;
   if(it.c==='rq'&&s.f.st&&fbAdmin()&&it.b&&!it.sent&&!eqv(it.b.fields.st,d.fields.st))throw Object.assign(new Error('מנהל אחר כבר טיפל בבקשה'),{conf:1});
   if(it.c==='tasks'){const ow=val(d.fields.ow);if(ow&&ow!==SY.uid&&!fbAdmin())throw Object.assign(new Error('המשימה כבר נלקחה על ידי '+(val(d.fields.owN)||'עובד אחר')),{conf:1});
    if(val(d.fields.st)!=='open'&&s.f.st&&!fbAdmin())throw Object.assign(new Error('המשימה כבר נסגרה'),{conf:1});
    /* נכתבה בה הערה בינתיים: "בוצע" הופך להמתנה לאישור המנהל, כמו ב-ACT.tkDone */
    if(e.code===403&&val(s.f.st)==='done'&&!fbAdmin()){await base('/tasks/'+it.id+'?updateMask.fieldPaths=st&updateMask.fieldPaths=sub&updateMask.fieldPaths=doneBy&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:{st:sv('wait'),sub:iv(Date.now()),doneBy:s.f.doneBy}})});return}}}
  throw Object.assign(new Error(e.code===404?'הפריט כבר לא קיים':'השרת לא קיבל את השינוי. ייתכן שהפריט השתנה בינתיים'),{conf:1})}}
/* מנהל שהעביר / ביטל תפיסה / מחק: אם המשימה השתנתה מאז (בוצעה, ממתינה לאישור, הוחזרה) – לא נוגעים בה */
const mgrOp=it=>it.c==='tasks'&&fbAdmin()&&it.S.some(s=>!s.s&&(s.m==='DELETE'||(s.x||[]).includes('ow')));
async function pre(it){if(it.sent||!it.b||!mgrOp(it))return;const d=await cur1(it),del=it.S.some(s=>!s.s&&s.m==='DELETE');if(!d){if(del)return;throw Object.assign(new Error('המשימה כבר נמחקה'),{conf:1})}
 if(!eqv(it.b.fields.st,d.fields.st))throw Object.assign(new Error('המשימה השתנתה בינתיים ('+({done:'בוצעה',wait:'ממתינה לאישור',open:'נפתחה שוב'}[val(d.fields.st)]||'עודכנה')+')'),{conf:1})}
let FP=null;
function flush(){if(FP)return FP;if(off()||LPS.bg()||!mine().length)return Promise.resolve(0);FP=run().catch(()=>0).then(n=>{FP=null;return n});return FP}
async function run(){const u=SY.uid;await LPS.sync();let n=0,bad=0;
 for(const k of mine().map(x=>[x.c,x.id])){for(let g=0;g<200;g++){if(SY.uid!==u)return n;const it=get(k[0],k[1]);if(!it||!it.S.length)break;const s=nOrd(it)[0];
   try{await pre(it);await one(it,s);n++;const x=get(k[0],k[1]);if(!x)break;x.S=x.S.filter(z=>z.k!==s.k);x.sent=1;put(x);dropF([s])}
   catch(e){if(e.offline)return end(n,bad);if(!e.conf&&!e.gone){const x=get(k[0],k[1]);if(x){x.tr=(x.tr||0)+1;if(x.tr>=20){noteAdd(x,'השליחה נכשלה שוב ושוב');dropF(x.S);x.S=[];bad++}put(x)}break}
    const x=get(k[0],k[1])||it;noteAdd(x,e.message);dropF(x.S);x.S=[];put(x);bad++;break}}}
 return end(n,bad)}
function end(n,bad){if(n||bad){LPS.later();if(n&&!bad)toast(n>1?'השינויים שחיכו נשלחו':'השינוי שחיכה נשלח');refresh()}notes();return n}
function refresh(){try{TK.at=0;tkLoad().catch(()=>{})}catch(e){}try{if(isW()){RQ.mat=0;rqMine().catch(()=>{})}else if(isA()){RQ.at=0;rqLoad().catch(()=>{})}}catch(e){}try{if(cur().v==='hs'&&ACT.hsRe){const d=document.querySelector('#dlg[open]');if(!d)ACT.hsRe()}}catch(e){}}
/* הודעה על מה שלא התקבל – נשארת עד "הבנתי" */
function notes(){try{if(document.hidden)return;const L=rd(NK).filter(x=>x.u===SY.uid);if(!L.length||document.querySelector('#dlg[open]'))return;
 dlg(`<h3>שינויים שלא נשמרו</h3><p class="note">עבדת בלי אינטרנט, ובינתיים הפריטים האלה השתנו:</p><div style="max-height:50vh;overflow:auto">${L.map(x=>`<div class="card" style="margin:0 0 8px"><b style="white-space:pre-wrap">${esc(x.n)}</b><p class="note" style="margin:4px 0 0">${esc(x.w)}.${x.p?' התמונות שצילמת לא נשלחו.':''}</p>${(x.cm||[]).map(c=>`<p style="margin:4px 0 0;white-space:pre-wrap">התגובה שכתבת: ${esc(c)}</p>`).join('')}</div>`).join('')}</div><button class="btn w" data-a="oqOk">הבנתי</button>`)}catch(e){}}
ACT.oqOk=()=>{wr(NK,rd(NK).filter(x=>x.u!==SY.uid));closeDlg()};
ACT.oqNow=async()=>{if(off())return toast('אין חיבור לאינטרנט. '+LPS.note());toast('שולח…');await flush();rerender()};

/* ---------- אנדרואיד ---------- */
/* חוסר עם יותר משינוי מצב אחד (כל אחד נבנה על ההיסטוריה שבשרת) או החלפת תמונה – נשלח רק מהמסך */
/* הסדר לאנדרואיד: בהעברה של מנהל – קודם המשימה עצמה (עם תנאי שלא השתנתה), ורק אז מחיקת תמונות הביצוע הישנות */
const nOrd=it=>mgrOp(it)?it.S.filter(s=>!(s.s&&s.m==='DELETE')).concat(it.S.filter(s=>s.s&&s.m==='DELETE')):it.S;
const natOk=it=>(LPS.v()>=2||!it.S.some(s=>s.m==='DELETE'))&&!(it.c==='hsr'&&it.S.filter(s=>s.f.h).length>1);
const sigOf=it=>nOrd(it).map(s=>s.k).join('.');
LPS.exts.push({re:/^oq-/,items:()=>mine().filter(natOk).map(it=>({id:'oq-'+it.c+'-'+it.id,q:'oq',r:it,sig:sigOf(it),make:async()=>{const L=[],W=nOrd(it);for(const s of W){let p=pathOf(it,s);
   if(!s.s&&W[0]===s&&mgrOp(it)&&!it.sent&&it.b&&it.b.updateTime){const u='currentDocument.updateTime='+encodeURIComponent(it.b.updateTime);p=s.m==='DELETE'?p+'?'+u:p.replace('currentDocument.exists=true',u)}
   if(it.c==='hsr'&&!s.s&&s.m==='PATCH'&&!it.sent&&it.S[0]===s&&it.b&&it.b.updateTime)p=p.replace('currentDocument.exists=true','currentDocument.updateTime='+encodeURIComponent(it.b.updateTime));
   L.push([s.m,'T'+(s.s&&s.m==='POST'?'U':''),FSB()+p,s.m==='DELETE'?'':JSON.stringify({fields:await full(it,s,null)})])}return L}})),
 /* מה אנדרואיד כבר שלח מהפריט: d.sig = הצעדים שנמסרו, d.step = כמה מהם נשלחו */
 got:d=>{const m=/^oq-(tasks|ptk|hsr|rq)-(.+)$/.exec(d.id);if(!m||d.uid!==SY.uid)return 0;const it=get(m[1],m[2]);if(!it)return 0;const K=String(d.sig||'').split('.'),S=new Set(d.st==='done'?K:K.slice(0,+d.step||0));
  const go=it.S.filter(s=>S.has(s.k));if(!go.length)return 0;it.S=it.S.filter(s=>!S.has(s.k));it.sent=1;put(it);dropF(go);if(d.st==='done')setTimeout(refresh,100);return go.length}});

/* ---------- תצוגה ומתי ---------- */
const bar=c=>{const L=mine().filter(x=>c.includes(x.c));return L.length?`<div class="card" id="oqbar" role="status" style="border-color:var(--acc);margin-bottom:10px"><b>${L.length>1?L.length+' פריטים ממתינים':'פריט אחד ממתין'} לשליחה</b><p class="note" style="margin:4px 0 0">${L.slice(0,4).map(x=>esc(x.nm.slice(0,40))).join(' · ')}${L.length>4?' ועוד':''}</p><p class="note" style="margin:4px 0 8px">${LPS.note()}</p><button type="button" class="btn g s" data-a="oqNow">נסה לשלוח עכשיו</button></div>`:''};
function wrap(){[['tk',['tasks','ptk']],['hs',['hsr']],['rq',['rq']]].forEach(([v,c])=>{const f=V[v];if(f)V[v]=function(){const r=f.apply(this,arguments);try{const h=bar(c);if(h&&r&&r.h)r.h=h+r.h}catch(e){}return r}})}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wrap);else setTimeout(wrap,0);
setTimeout(notes,6000);
window.OQ={flush,n:()=>mine().length,notes,mine,build};
})();
