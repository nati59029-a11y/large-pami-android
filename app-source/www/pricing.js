/* תמחור מחשבונית ספק, שלב 3 (משימה 2026-11-12_תמחור-חשבונית-ספק): כל חשבונית ספק (או תעודת משלוח) שנשמרת עם צילום
   נכנסת גם ל"חשבוניות לתמחור" בענן (pinv, דרך פונקציית השרת piCreate). קובץ עצמאי, נטען אחרי index.html (וגם אחרי pricing-calc.js
   ו-pricing-lines.js). לא משנה שום קוד קיים: רק עוטף (wrap) את נקודות השמירה, ותמיד אחרי שהשמירה הרגילה הסתיימה.
   נקודות השמירה: FRM.scanok (סריקה ישנה + סריקה אחידה trInv לתמונה), FRM.addsave (קובץ סרוק שנשמר בטופס הרגיל – trInv ל-PDF,
   המסך האחיד), bqSaveOne (תור הסריקה המרובה + מסמכים ששותפו לאפליקציה – siToBq), awJoin (חשבונית סרוקה שחוברה לתשלום שממתין לה),
   inbDrop (המנהל דחה את ההוצאה של העובד → piVoid).
   הוצאה שעובד שולח למנהל (pushItem) נכנסת לתמחור בשרת (piInbox, מ-22.11.2026) – לא כאן; בקשות ישנות של עובד שכבר בתור (lp-piq) מסתיימות כרגיל.
   התנאים: מחובר לחשבון (מנהל / עובד), תוספת "מדף" או "הזמנות" פעילה, קטגוריה מסוג ספק (beh==='sup'), חשבונית (לא זיכוי) עם צילום.
   הכול ברקע ובתוך try: ההוצאה עצמה (S.tx) לא משתנה, וכשל כאן לא מפריע לשמירה.
   תור (localStorage, lp-piq לפי העסק): בלי רשת הבקשה ממתינה ונשלחת אחר כך (בחזרת הרשת / כל דקה / בפתיחה). בכל בקשה אחת:
   1. זיהוי השורות – scanDocument kind:'invlines' (הצילום נקרא מהקובץ השמור במכשיר, fget), פענוח – PricingLines.invLines.
      התוצאה נשמרת בתור, כך שכשל בשליחה לא גורם לזיהוי נוסף (מכסה).
   2. piCreate עם מזהה בקשה קבוע לפי הקובץ (rqOf) – לחיצה כפולה / ניסיון חוזר / אותו קובץ פעמיים = מסמך אחד.
   3. (שלב 4) צילום החשבונית לענן – piImg בחלקים (pinv/{id}/p/{k}); אחרי piCreate מוצלח (cr) ניסיון חוזר מעלה רק את הצילום.
   במכשיר נשמר גם קישור מהחשבונית לקובץ המקומי (PI.img, lp-piimg) – גיבוי לתצוגה במסך התמחור כשהצילום עוד לא עלה. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof FRM==='undefined'||typeof S==='undefined')return;
const QK=LK('lp-piq'),DK=LK('lp-pidone'),IK=LK('lp-piimg');
const PI={busy:0,cand:new Set(),log:[]};window.PI=PI;
/* ניסיונות חוזרים: 30 שניות ועד שעה; מכסת זיהוי יומית – שעה; עד 40 ניסיונות ואז מוותרים */
PI.dl=[30e3,60e3,120e3,300e3,600e3,1800e3,3600e3];PI.max=40;PI.wait=3000;PI.tmo=120000;
const rd=k=>{try{const v=JSON.parse(localStorage.getItem(k));return v&&typeof v==='object'?v:null}catch(e){return null}};
const wr=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const qGet=()=>{const v=rd(QK);return Array.isArray(v)?v:[]};
const qSet=L=>wr(QK,L);
const done=()=>{const v=rd(DK);return Array.isArray(v)?v:[]};
const markDone=rq=>{const L=done().filter(x=>x!==rq);L.push(rq);wr(DK,L.slice(-300))};
/* מזהה בקשה לפי הקובץ: אותו קובץ = אותה חשבונית לתמחור (בשרת: pinv/'i'+reqId). עובד: 'o'+מזהה ההוצאה; המנהל מחשב אותו דבר בדחייה */
const rqOf=fid=>{let s=('pi'+String(fid||'')).replace(/[^A-Za-z0-9_-]/g,'').slice(0,40);while(s.length<8)s+='0';return s};
PI.rqOf=rqOf;
const ID_OK=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,40}$/.test(v);
const DATE_OK=v=>typeof v==='string'&&/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);
/* 26.11.2026: supNoPr (index.html) – prOff, או ספק עם סוג בלי 'רגיל' כשתוספת האפייה דלוקה. בלי הפונקציה (גרסה ישנה של index.html) – רק prOff */
const noPr=s=>{try{return typeof supNoPr==='function'?supNoPr(s):!!(s&&s.prOff)}catch(e){return !!(s&&s.prOff)}};
function on(){try{return(isA()||isW())&&(bzF('shelf')||bzF('orders'))&&typeof PricingLines!=='undefined'}catch(e){return false}}
PI.on=on;
const fnc=(n,d)=>{if(SY&&SY.sa&&SY.bizId)d=Object.assign({bizId:SY.bizId},d);return fnCall(n,d)};

/* ---------- הכנסה לתור ---------- */
function add(j){try{if(!on()||!j||!j.rq)return;const L=qGet();if(L.some(x=>x.rq===j.rq&&x.t===j.t)||(j.t==='c'&&done().includes(j.rq)))return;
 j.n=0;j.nx=Date.now()+PI.wait;j.at=Date.now();L.push(j);qSet(L);
 if(j.t==='c'&&j.fid){const m=rd(IK)||{};m['i'+j.rq]=j.fid;const ks=Object.keys(m);if(ks.length>300)delete m[ks[0]];wr(IK,m)}
 later(PI.wait)}catch(e){}}
PI.img=id=>{const m=rd(IK)||{};return m[id]||''};
/* הוצאה של המנהל שנשמרה עם קובץ סרוק */
function fromTx(t,fid){try{if(!t||!fid||t.noStock)return;const c=cat(t.cat);if(!c||c.beh!=='sup')return;
 if((t.kind||'inv')!=='inv'||!(num(t.amt)>0))return;
 const s=t.sub?subById(t.sub):null;if(noPr(s))return;/* ספק שכבוי לתמחור, או ספק אפייה/אריזה בלי 'רגיל' (supNoPr, 26.11.2026) */
 add({t:'c',rq:rqOf(fid),fid,sup:s&&s.name||'',supId:ID_OK(t.sub)?t.sub:'',inv:s_(t.inv||'')||(t.dn?String(t.note||'').replace(/^ת\. משלוח\s*/,''):''),date:DATE_OK(t.date)?t.date:''})}catch(e){}}
const fromNew=(n0,fid)=>{try{if(!fid)return;for(const t of S.tx.slice(n0))if(t&&t.file===fid)fromTx(t,fid)}catch(e){}};

/* ---------- הוווים (עטיפה בלבד; הקוד המקורי רץ קודם וללא שינוי) ---------- */
{const o=FRM.scanok;if(typeof o==='function')FRM.scanok=function(form,ev){let n0=0,fid=null;try{n0=S.tx.length;fid=A&&A.fid||null;if(fid)PI.cand.add(fid)}catch(e){}
 const r=o.apply(this,arguments);fromNew(n0,fid);return r}}
{const o=FRM.addsave;if(typeof o==='function')FRM.addsave=function(form,ev){let n0=0,fid=null;try{n0=S.tx.length;const c=A&&!A.edit&&A.fid?cat(A.cat):null;if(c&&c.beh==='sup'){fid=A.fid;PI.cand.add(fid)}}catch(e){}
 const r=o.apply(this,arguments);fromNew(n0,fid);return r}}
if(typeof bqSaveOne==='function'){const o=bqSaveOne;bqSaveOne=function(it){let n0=0;try{n0=S.tx.length;if(it&&it.fid)PI.cand.add(it.fid)}catch(e){}
 const r=o.apply(this,arguments);if(r)fromNew(n0,it&&it.fid);return r}}
{const o=ACT.bqAw;if(typeof o==='function')ACT.bqAw=function(el){try{const it=(BQ||[]).find(x=>x.id===el.dataset.id);if(it&&it.fid)PI.cand.add(it.fid)}catch(e){}return o.apply(this,arguments)}}
/* חשבונית סרוקה שחוברה לתשלום בהעברה שממתין לה: הרשומה הקיימת (e) מקבלת את הקובץ. רק קובץ שהגיע מאחת מנקודות הסריקה שלמעלה (PI.cand) –
   לא אישור הוצאה של עובד (inbOk), שכבר נכנסה לתמחור בשליחה */
if(typeof awJoin==='function'){const o=awJoin;awJoin=function(e,t,fid,fx){const r=o.apply(this,arguments);
 try{if(fid&&!fx&&(PI.cand.has(fid)||PI.aw>0)&&e)fromTx(Object.assign({},e,{file:fid,kind:'inv',amt:num(e.amt)>0?e.amt:num(t&&t.amt),inv:e.inv||t&&t.inv,dn:t&&t.dn,note:t&&t.note}),fid)}catch(x){}return r}}
/* מסך "סריקה" (V.scan) – "שמירה כחשבונית" (ACT.qSave), וחשבונית שהגיעה עם צילום לתשלום שממתין לה (FRM.awatt). הקובץ נוצר בתוך הפונקציה:
   qSave – לפי הרשומות החדשות עם file; חיבור לתשלום (awOffer) – הקובץ נרשם ב-PI.cand. awatt – awJoin בזמן הקריאה (PI.aw) */
{const o=ACT.qSave;if(typeof o==='function')ACT.qSave=async function(el){let n0=0;try{n0=S.tx.length;if(el&&el.dataset&&el.dataset.fid)PI.cand.add(el.dataset.fid)}catch(e){}
 const r=await o.apply(this,arguments);
 try{for(const t of S.tx.slice(n0))if(t&&t.file)fromTx(t,t.file);if(typeof AWP!=='undefined'&&AWP&&AWP.fid)PI.cand.add(AWP.fid)}catch(e){}return r}}
{const o=FRM.awatt;if(typeof o==='function')FRM.awatt=async function(){PI.aw=(PI.aw||0)+1;try{return await o.apply(this,arguments)}finally{PI.aw--}}}
/* עובד: ההוצאה נשלחה למנהל (inbox) → לתמחור. מ-22.11.2026 (שלב 2) הטלפון של העובד כבר לא מזהה בעצמו: השרת עושה את זה מיד כשה-inbox נוצר
   (טריגר piInbox / piInboxB, firebase/functions/pricing-inbox.js – אותם תנאים ואותו מזהה rqOf('o'+id)). כך אין זיהוי כפול (מכסה ועלות).
   בקשות שכבר ממתינות בתור של עובד מגרסה קודמת (lp-piq) – לא נמחקות וממשיכות כרגיל: אם השרת כבר יצר את החשבונית, piCreate מחזיר dup
   ולא נוצרת כפילות; אם השרת דילג (למשל הצילום לא נמצא) – הבקשה מהטלפון משלימה. אין יותר הוק על pushItem. */
/* מנהל דחה הוצאה של עובד → החשבונית יוצאת מהתמחור (piVoid). אותו מזהה כמו אצל העובד: הקובץ שלו הוא 'o'+מזהה ההוצאה */
if(typeof inbDrop==='function'){const o=inbDrop;inbDrop=function(id){let it=null;try{it=(S.inbox||[]).find(x=>x.id===id)||null}catch(e){}
 const r=o.apply(this,arguments);
 try{const d=it&&it.d;if(isA()&&d&&!d.repl&&!d.reg&&d.kind!=='check'&&it.file&&num(d.amt)>0&&ID_OK(id)){const c=cat(d.cat);if(c&&c.beh==='sup')add({t:'v',rq:rqOf('o'+id)})}}catch(e){}
 return r}}

/* 23.11.2026: "שלח לתמחור" – מנהל שולח ידנית הוצאה של ספק עם צילום (למשל חשבונית שלא נכנסה). אותו מזהה (rqOf של הקובץ),
   כך שחשבונית שכבר בתמחור לא תיכנס פעמיים (השרת מחזיר dup). הצילום נקרא מהטלפון */
PI.send=id=>{try{const t=S.tx.find(x=>x.id===id);if(!t||!t.file)return toast('אין צילום להוצאה הזו');const c=cat(t.cat);if(!c||c.beh!=='sup')return toast('רק הוצאה של ספק');
 if(!on())return toast('תמחור לא פעיל בעסק');const rq=ID_OK(t.src)?rqOf('o'+t.src):rqOf(t.file);/* הוצאה של עובד: אותו מזהה כמו בשרת */{/* 25.11.2026: בקשה שעוד ממתינה בתור – מנסים שוב עכשיו (במקום "כבר נשלחה"). בקשה שהסתיימה (גם בכשל) – אפשר לשלוח שוב;
   אם החשבונית כבר בתמחור השרת מחזיר dup ולא נוצרת כפילות, ואם נוצרה בלי שורות (rf) – היא מתמלאת */
 const L=qGet(),q=L.find(x=>x.rq===rq&&x.t==='c');if(q){q.nx=0;qSet(L);later(300);closeDlg();return toast('ההוצאה כבר בתור לתמחור – מנסה שוב עכשיו')}
 if(done().includes(rq))wr(DK,done().filter(x=>x!==rq))}
 const s=t.sub?subById(t.sub):null;if(noPr(s))return toast(s.prOff?'הספק מסומן "לא נכנס לתמחור" בכרטיס הספק':'ספק אפייה / אריזה (בלי "רגיל") – לא נכנס לתמחור. אפשר לשנות בכרטיס הספק');
 add({t:'c',rq,fid:t.file,sup:s&&s.name||'',supId:ID_OK(t.sub)?t.sub:'',inv:s_(t.inv||''),date:DATE_OK(t.date)?t.date:''});closeDlg();toast('נשלח לתמחור – יופיע ברשימה בעוד דקה-שתיים')}catch(e){toast('השליחה נכשלה')}};
ACT.piSend=el=>PI.send(el.dataset.id);
if(typeof txDlg==='function'){const o=txDlg;txDlg=function(id){const r=o.apply(this,arguments);try{const t=S.tx.find(x=>x.id===id),c=t&&cat(t.cat);
 if(isA()&&on()&&t&&t.file&&c&&c.beh==='sup'&&!noPr(t.sub?subById(t.sub):null)){const d=$('#dlg');if(d&&!d.querySelector('[data-a=piSend]'))d.insertAdjacentHTML('beforeend',`<button type="button" class="btn g w" style="margin-top:8px" data-a="piSend" data-id="${esc(id)}">שלח לתמחור</button>`)}}catch(e){}return r}}

/* ---------- ביצוע (אחד בכל פעם) ---------- */
const PERM_RS=['feature-off','no-perm','manager-only','bad-req','bad-lines','bad-field','bad-date','bad-id','bad-barcode','bad-unit','closed','img-big','bad-img','bad-part','not-owner'];
async function pages(fid){const v=await fget(fid);if(!v||typeof v!=='string')throw Object.assign(new Error('הקובץ לא נמצא במכשיר'),{perm:1});
 let L;if(v.startsWith('PAGES:')){try{L=JSON.parse(v.slice(6))}catch(e){L=[]}}else L=[v];
 L=L.filter(x=>typeof x==='string'&&/^data:/.test(x)).slice(0,4);if(!L.length)throw Object.assign(new Error('הקובץ לא נקרא'),{perm:1});
 const out=[];for(const u of L){if(/^data:application\/pdf/.test(u)){out.push({mime_type:'application/pdf',data:u.split(',')[1]});break}
  let x=u;try{x=await ocrDown(u,1800)}catch(e){}out.push({mime_type:'image/jpeg',data:x.split(',')[1]})}
 return out}
/* שמירת התקדמות של בקשה בתור (כדי שניסיון חוזר ימשיך מאותה נקודה) */
const jSet=(j,o)=>{Object.assign(j,o);const L=qGet(),k=L.findIndex(y=>y.rq===j.rq&&y.t===j.t);if(k>=0){Object.assign(L[k],o);qSet(L)}};
/* שלב 4: צילום החשבונית לענן (piImg → pinv/{id}/p/{k}), כדי שכל מי שמטפל יראה אותו. העמודים כמו לזיהוי (מוקטנים, עד 4; PDF – כמו שהוא).
   בחלקים של IMG_CH תווים, עד IMG_MAX חלקים (כמו בשרת). צילום גדול מדי / קובץ שלא נמצא – מדלגים (החשבונית עצמה כבר בענן) */
const IMG_CH=700000,IMG_MAX=8;PI.ch=IMG_CH;
async function upImg(j,P){if(!P){try{P=await pages(j.fid)}catch(e){if(e&&e.perm)return;throw e}}
 const pdf=P.find(p=>p.mime_type==='application/pdf'),U=(pdf?[pdf]:P).map(p=>'data:'+p.mime_type+';base64,'+p.data);
 const du=U.length===1?U[0]:'PAGES:'+JSON.stringify(U),np=Math.ceil(du.length/PI.ch);if(!np||np>IMG_MAX)return;
 for(let k=0;k<np;k++)await fnc('piImg',{id:'i'+j.rq,k,np,data:du.slice(k*PI.ch,(k+1)*PI.ch)})}
/* מע"מ העסק (ordcfg/main.vat, כמו במודול ההזמנות) – רק לחשבונית שהמחירים בה כוללים מע"מ. לא נקרא / אין – ברירת המחדל */
let VAT=null;async function vatOf(){if(VAT!=null)return VAT;try{const d=await fsx('/ordcfg/main');const v=d&&d.fields&&d.fields.vat?fvj(d.fields.vat):null;VAT=typeof v==='number'&&v>=0&&v<=100?v:undefined}catch(e){return undefined}return VAT}
async function run(j){
 if(j.t==='v'){await fnc('piVoid',{id:'i'+j.rq});return}
 let P0=null;
 if(j.cr){if(j.fid)await upImg(j);return}
 if(!j.r){P0=await pages(j.fid);const parts=P0.map(p=>({inline_data:p}));
  const ai=ps=>shAIcall({contents:[{parts:[{text:''}].concat(ps)}],generationConfig:{responseMimeType:'application/json',temperature:0}},'srv',PI.tmo,false,'invlines');
  let x;try{x=PricingLines.invLines(String(await ai(parts)||''),await vatOf())}
  catch(e){/* 25.11.2026: חשבונית של כמה עמודים שלא הספיקה בזמן – מזהים עמוד-עמוד ומחברים את השורות */
   if(parts.length<2||!(e&&(e.ab||e.http===504||e.rs==='time-budget'||e.rs==='timeout'||e.st==='DEADLINE_EXCEEDED')))throw e;
   x={sup:'',inv:'',date:'',lines:[]};for(let pk=0;pk<parts.length;pk++){const p=parts[pk],y=PricingLines.invLines(String(await ai([p])||''),await vatOf());(y.lines||[]).forEach(l=>{if(l.bx)l.bx[0]=pk});/* עמוד שזוהה לבד – מספר העמוד האמיתי */x.sup=x.sup||y.sup;x.inv=x.inv||y.inv;x.date=x.date||y.date;x.lines=x.lines.concat(y.lines||[])}}
  j.r={sup:x.sup,inv:x.inv,date:x.date,lines:x.lines};
  const L=qGet(),k=L.findIndex(y=>y.rq===j.rq&&y.t===j.t);if(k>=0){L[k].r=j.r;qSet(L)}}
 const r=j.r,d={reqId:j.rq,sup:String(j.sup||r.sup||'').slice(0,60),inv:String(j.inv||r.inv||'').slice(0,30),date:DATE_OK(j.date)?j.date:(DATE_OK(r.date)?r.date:''),lines:(r.lines||[]).slice(0,100)};
 if(ID_OK(j.supId))d.supId=j.supId;
 try{await fnc('piCreate',d)}catch(e){/* 15.12.2026: שרת ישן שלא מכיר bx (מיקום השורה בצילום) – שולחים שוב בלי */if((e&&(e.reason||e.rs))!=='bad-field'||!d.lines.some(l=>l&&l.bx))throw e;d.lines=d.lines.map(l=>{const o=Object.assign({},l);delete o.bx;return o});await fnc('piCreate',d)}
 jSet(j,{cr:1});try{window.hsOnInv&&window.hsOnInv(Object.assign({id:'i'+j.rq},d))}catch(e){}/* חוסרים, שלב 2: ברקע, לא מעכב ולא מפיל */
 if(j.fid)await upImg(j,P0)}
/* שגיאה: קבועה (לא מנסים שוב) או זמנית. ביטול שעוד לא מצא את המסמך (העובד עוד לא שלח אותו) – מנסים עוד כמה פעמים */
function kind(j,e){const rs=e&&(e.reason||e.rs)||'';
 if(e&&e.perm)return'perm';
 if(rs==='no-pinv')return j.t==='v'&&j.n<8?'tmp':'perm';
 if(PERM_RS.includes(rs))return'perm';
 if(e&&e.ab)return'tmp'; /* הזיהוי לא ענה בזמן: השרת כבר הוריד מהמכסה – נספר כניסיון, ההמתנה גדלה (סבב 1, ליקוי 1) */
 if(e&&(e.offline||e.net))return'net';
 if(e&&(e.http===429||e.st==='RESOURCE_EXHAUSTED'))return'quota';
 if(e&&(e.http===400||e.http===401||e.http===403||e.st==='PERMISSION_DENIED'||e.st==='INVALID_ARGUMENT'))return'perm';
 return'tmp'}
async function pump(){if(PI.busy||!on())return;if(typeof navigator!=='undefined'&&navigator.onLine===false)return;
 const now=Date.now(),j=qGet().find(x=>!(x.nx>now));if(!j)return;
 PI.busy=1;let res='ok';
 try{await run(j)}catch(e){res=kind(j,e);PI.log.push({rq:j.rq,t:j.t,res,msg:String(e&&e.message||e).slice(0,120)});if(PI.log.length>50)PI.log.shift()}
 finally{PI.busy=0}
 try{let L=qGet();const k=L.findIndex(x=>x.rq===j.rq&&x.t===j.t);
  if(res==='ok'||res==='perm'){if(k>=0)L.splice(k,1);if(j.t==='c')markDone(j.rq)}
  else if(k>=0){const x=L[k];x.n=(x.n||0)+1;/* כל כשל נספר (גם רשת) – ההמתנה גדלה עד שעה, ואחרי PI.max מוותרים; בלי רשת בכלל (navigator.onLine) לא מנסים */if(x.n>=PI.max){L.splice(k,1);if(j.t==='c')markDone(j.rq)}
   else x.nx=Date.now()+(res==='quota'?3600e3:PI.dl[Math.min(Math.max(0,x.n-1),PI.dl.length-1)])}
  qSet(L)}catch(e){}
 if(res==='ok'||res==='perm')later(50)}
PI.pump=()=>pump().catch(()=>{});
let tmr=0;function later(ms){clearTimeout(tmr);tmr=setTimeout(PI.pump,ms)}
PI.q=qGet;PI.add=add;
try{window.addEventListener('online',()=>later(1000));setInterval(()=>{if(qGet().length)PI.pump()},60e3);later(8000)}catch(e){}
})();

/* ===== שלב 4: מסך התמחור – V.pi (רשימת החשבוניות הפתוחות) ו-V.piEd (עריכה) =====
   רשימה: pinv עם st='new' (קריאה לפי החוקים – מנהל, או עובד עם מתג prc). חשבונית שנעולה אצל מישהו אחר (lk פחות מ-30 דקות) –
   "בטיפול של X" ואי אפשר להיכנס, גם למנהל (החלטה 6).
   עריכה: כניסה = piClaim; כל PI.beatMs piBeat; כל שינוי – piDraft אחרי PI.draftMs (debounce) כדי שאחר יוכל להמשיך; יציאה מהמסך
   (חזרה / מעבר לשונית – piEd כבר לא ב-NAV) = טיוטה אחרונה + piRelease. מעבר קדימה ממסך התמחור (למשל פתק מדף, שלב 6) לא משחרר.
   סיום = piFinish אחרי אישור (כמה מוצרים יעודכנו / ייווצרו / יחידות למלאי), מזהה בקשה קבוע לכניסה (ניסיון חוזר לא מכפיל).
   מימין בכל שורה – מה שזוהה (שם, ברקוד, כמות, במארז, בקרטון, עלות לפני מע"מ) + תגית ההתאמה; משמאל – מחיר לצרכן כולל מע"מ,
   % רווח, סיטונאי לפני מע"מ ("מהמלאי" / "חושב אוטומטית"), "רק קרטונים סגורים", הדפסה (שלב 6). עסק עם מדף בלבד – בלי סיטונאי וקרטונים.
   כל החישובים – PricingCalc (אותו קוד כמו בשרת). */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined'||typeof INP==='undefined'||!window.PI||typeof PricingCalc==='undefined')return;
const PC=PricingCalc,PI=window.PI,LOCK_MS=30*60e3;
const BC_RE=/^[0-9A-Za-z-]{3,30}$/,ID_OK=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,40}$/.test(v);
const KEYS=['n','bc','sku','qty','unit','pk','ct','cost','raw','chk','pid','nw','skip','price','wp','wpSrc','cto','nm','cat','sub','dn','dnN','up','rc','dk','dt','bg','bx'];/* rc/dk/dt/bg (15.12.2026): מבצעים בקנייה – pricing-deal.js, רק מול שרת שמכיר (dl) *//* dn/dnN/up (29.11.2026): מי הוריד את המחיר (כרטיס עובד במשכורות) / עלייה – "במודע" (ok) או "צריך זיכוי" (cr); השרת מחליט לפי העלות במלאי *//* cat/sub (26.11.2026) – קטגוריה ותת קטגוריה למוצר חדש; נשלחים רק כשהשרת מכיר אותם (e.cats) *//* nm – "שם במלאי" (שלב 2, 2026-11-14): שינוי שם; השם הקודם נשמר בשרת ככינוי */
const fnc=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return fnCall(n,d)};
const rid=()=>{const a=new Uint8Array(12);crypto.getRandomValues(a);return 'r'+[...a].map(x=>x.toString(36).padStart(2,'0')).join('').slice(0,22)};
const r2=x=>Math.round(x*100)/100,r3=x=>Math.round(x*1000)/1000;
const LOST=['locked','closed','no-pinv','no-perm','feature-off'];
PI.beatMs=60e3;PI.draftMs=1500;
/* מי רואה: מנהל / מנהל־על, או עובד שהמתג prc דולק אצלו במפורש (כבוי כברירת מחדל, גם בלארג' פעמי – החלטה 5). השרת והחוקים אוכפים */
const can=()=>{try{return(isA()||!!(SY&&SY.sa)||(isW()&&!!(SY.perms&&SY.perms.prc===true)))&&(bzF('shelf')||bzF('orders'))}catch(e){return false}};
PI.can=can;
/* "הדפס מחיר" / "הדפס מבצע" – PI.prP / PI.prS: החיבור למדף (שלב 6), בסוף הקובץ. בלי מודול המדף (הזמנות בלבד) – הכפתורים מוסתרים */
const shelfOk=()=>{try{return bzF('shelf')&&typeof V.shAdd==='function'&&typeof V.shPromo==='function'&&typeof FRM.shadd==='function'&&typeof FRM.shpromo==='function'&&typeof shpNew==='function'&&typeof shPrice==='function'}catch(e){return false}};
PI.shelf=shelfOk;
const deny=t=>({t,h:'<div class="empty">אין לך הרשאה לעדכון מחירים ומלאי</div>'});
const fresh=lk=>!!lk&&typeof lk.t==='number'&&Date.now()-lk.t<LOCK_MS;
const lkOther=x=>fresh(x.lk)&&x.lk.uid!==SY.uid;
const money=v=>v==null?'':String(v);

/* ---------- עיצוב (מוזרק פעם אחת; רק משתני הערכה הקיימים – כהה/זהב לפי ערכת העסק) ---------- */
try{if(!document.getElementById('pi-css')){const st=document.createElement('style');st.id='pi-css';st.textContent=
'.pil{border:1px solid var(--line);border-radius:14px;background:var(--card);padding:10px;margin:0 0 10px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;min-width:0}'
+'.pil.ck{border-color:var(--warn)}.pil>div{min-width:0}'
+'.pil .pr{border-inline-start:1px solid var(--line);padding-inline-start:10px}'
+'@media (max-width:600px){.pil{grid-template-columns:minmax(0,1fr)}.pil .pr{border-inline-start:0;padding-inline-start:0;border-top:1px dashed var(--line);padding-top:8px}}'
+'.pil .g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.pil .g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}'
+'.pil label.pf{display:block;margin:0 0 6px;min-width:0;font-size:.8rem;color:var(--mut);font-weight:600}'
+'.pil label.pf input{display:block;min-height:40px;padding:4px 8px;width:100%;min-width:0;border-radius:10px;font-size:.95rem;color:var(--ink);text-align:right}'
+'.pil label.pf input[dir=ltr]{text-align:left}.pil input.bad{border-color:var(--bad);border-width:2px}'
+'.pil .hd{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-bottom:6px}.pil .tag{white-space:normal}'
+'.pil .no{font-weight:800;color:var(--acc)}'
+'.pil .cch{display:block;margin:0 0 6px;padding:4px 8px;border-radius:10px;font-weight:800;border:2px solid currentColor}'
+'.pil .cch.up{color:var(--bad)}.pil .cch.down{color:var(--inc)}'
+'.pil .sm{display:block;font-size:.75rem;color:var(--mut);margin-top:2px;overflow-wrap:anywhere}'
+'.pil .mg{display:block;font-weight:800;margin:-2px 0 6px}.pil .mg.neg{color:var(--exp)}'
+'.pil .lkb{min-height:34px;padding:0 10px;border-radius:999px;border:1.5px solid var(--acc);background:transparent;color:var(--acc);cursor:pointer;font:inherit;font-size:.8rem;font-weight:700}'
+'.pil .cb{display:flex;align-items:center;gap:8px;font-size:.88rem;font-weight:600;margin:2px 0 4px}'
+'.pil .bt{display:flex;gap:6px;margin-top:6px}.pil .bt .btn{flex:1;min-width:0;min-height:40px;padding:0 6px;font-size:.85rem}'
+'.pi-row>svg{width:20px;height:20px;color:var(--mut);transform:scaleX(-1);flex:none}.pi-row[disabled]{opacity:.78;cursor:not-allowed}.pi-hdr small{display:block;color:var(--mut)}'
+'.pi-it{margin-bottom:10px}.pi-it>.li{margin-bottom:0}.pi-act{display:flex;gap:6px;margin-top:4px}.pi-act .btn{flex:1;min-width:0;min-height:36px;padding:0 8px;font-size:.82rem}'
+'.pi-sl{max-height:55vh;overflow:auto;margin:8px 0}.pi-sl .li{min-height:44px;padding:8px 12px;margin-bottom:6px}'
+'.pil label.pf select{display:block;min-height:40px;width:100%;min-width:0;border-radius:10px;font-size:.95rem}.pil .pup{margin:0 0 6px}.pil .pup.need{outline:2px solid var(--bad);border-radius:10px;padding:2px 6px}'
+'.pi-fin{margin-top:8px}.pil.sk{display:block;opacity:.55;padding:8px 10px}.pil.sk .hd{margin:0}';
document.head.append(st)}}catch(e){}

/* ---------- רשימה ---------- */
const LS={L:null,b:0,err:'',at:0};PI.ls=LS;
async function lload(force){if(LS.b)return;if(!force&&LS.L&&Date.now()-LS.at<10e3)return;LS.b=1;LS.err='';
 try{const F=['sup','inv','date','n','at','byName','lk','np'].map(f=>({fieldPath:f}));
  const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'pinv'}],select:{fields:F},where:{fieldFilter:{field:{fieldPath:'st'},op:'EQUAL',value:{stringValue:'new'}}},limit:300}})});
  LS.L=(r||[]).filter(x=>x.document&&ID_OK(idOf(x.document))).map(x=>{const f=fvj({mapValue:x.document})||{};
   return{id:idOf(x.document),sup:String(f.sup||''),inv:String(f.inv||''),date:String(f.date||''),n:+f.n||0,at:+f.at||0,byName:String(f.byName||''),lk:f.lk&&typeof f.lk==='object'?f.lk:null,np:+f.np||0}})
   .sort((a,b)=>b.at-a.at);LS.at=Date.now()}
 catch(e){LS.err=e.offline?e.message:(e.code===403?'אין הרשאה לחשבוניות לתמחור (ייתכן שהכללים בשרת עוד לא עודכנו)':'הטעינה נכשלה: '+String(e.message||''))}
 finally{LS.b=0}
 try{if(cur().v==='pi')rerender()}catch(e){}}
PI.lload=lload;
const rowH=x=>{const o=lkOther(x),me=fresh(x.lk)&&x.lk.uid===SY.uid;
 const meta=[x.date?dfmt(x.date):'',x.inv?'מס׳ '+esc(x.inv):'',x.n===1?'שורה אחת':x.n+' שורות'].filter(Boolean).join(' · ');
 return `<button class="li pi-row" ${o?'disabled aria-disabled="true"':`data-a="piOpen" data-id="${esc(x.id)}"`}><div class="m"><b>${esc(x.sup||'ספק לא ידוע')}</b><small>${meta}</small></div>`
  +(o?`<span class="tag t1">בטיפול של ${esc(String(x.lk.name||'משתמש אחר'))}</span>`:me?'<span class="tag t2">אצלך</span>':'')+(o?'':ico('chev'))+'</button>'};
/* מחק / שינוי ספק (16.11.2026): מתחת לכל חשבונית שלא בטיפול של אחר. "מחק" – למנהל בלבד (piVoid בשרת): מוציא מרשימת התמחור בלי לגעת במלאי
   ובהוצאה עצמה. "שינוי ספק" – נכנס לרגע לחשבונית (piClaim), שומר ספק חדש עם אותן שורות (piDraft) ויוצא (piRelease) */
const canDel=()=>{try{return isA()||!!(SY&&SY.sa)}catch(e){return false}};
const itemH=x=>{const o=lkOther(x),id=esc(x.id);
 return`<div class="pi-it">${rowH(x)}${o?'':`<div class="pi-act"><button type="button" class="btn g s" data-a="piSup" data-id="${id}">שינוי ספק</button>${canDel()?`<button type="button" class="btn g s" data-a="piDel" data-id="${id}" style="color:var(--bad)">מחק</button>`:''}</div>`}</div>`};
V.pi=()=>{const T='חשבוניות לתמחור';if(!can())return deny(T);
 if(!LS.L){if(!LS.b&&!LS.err)lload();return{t:T,h:LS.err?`<div class="card"><p class="note">${esc(LS.err)}</p><button class="btn g w" data-a="piRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 if(!LS.b&&!LS.err&&Date.now()-LS.at>=10e3)setTimeout(()=>lload(),0);
 return{t:T,s:'מחירים ומלאי מחשבוניות ספק',h:(LS.err?`<p class="note">${esc(LS.err)}</p>`:'')
  +(LS.L.length?LS.L.map(itemH).join(''):'<div class="empty">אין חשבוניות לתמחור</div>')+'<button class="btn g s w" style="margin-top:8px" data-a="piRe">רענן</button>'}};
ACT.piRe=()=>{LS.err='';lload(true)};
ACT.piOpen=el=>{const id=el.dataset.id;if(ID_OK(id))go('piEd',id)};
const lsGet=id=>(LS.L||[]).find(x=>x.id===id);
/* רשימת הספקים לשינוי ספק (22.11.2026): אצל עובד אין S.subs – לוקחים את הספקים שהמנהל פרסם לעובדים (wkSubsAll), כמו ב-hs.js */
let SUPQ='';const supList=()=>{try{const W=typeof isW==='function'&&isW(),L=W?(typeof wkSubsAll==='function'?wkSubsAll():[]):(typeof usSupSubs==='function'?usSupSubs():[]);return L.sort((a,b)=>heCmp(a.name,b.name))}catch(e){return[]}};
const supItems=id=>{const q=SUPQ.trim(),L=supList().filter(s=>!q||String(s.name||'').includes(q)||(s.al||[]).some(a=>String(a).includes(q))).slice(0,200);
 return L.length?L.map(s=>`<button type="button" class="li" data-a="piSup2" data-id="${esc(id)}" data-v="${esc(s.id)}"><div class="m"><b>${esc(s.name)}</b>${(s.al||[]).length?`<small>גם: ${esc(s.al.join(', '))}</small>`:''}</div></button>`).join(''):'<div class="empty">לא נמצא ספק</div>'};
ACT.piSup=el=>{const x=lsGet(el.dataset.id);if(!x)return;if(!supList().length)return toast('אין ספקים ברשימה');SUPQ='';
 dlg(`<h3>שינוי ספק</h3><p class="note">עכשיו: ${esc(x.sup||'ספק לא ידוע')}</p><input data-i="piSupQ" data-id="${esc(x.id)}" placeholder="חיפוש ספק" autocomplete="off" style="width:100%"><div class="pi-sl" id="piSl">${supItems(x.id)}</div><button type="button" class="btn g w" data-a="closeDlg">ביטול</button>`)};
INP.piSupQ=el=>{SUPQ=String(el.value||'');const b=document.getElementById('piSl');if(b)b.innerHTML=supItems(el.dataset.id)};
/* שינוי ספק גם בהוצאה המקורית (החלטת המשתמש 16.11.2026): רק אצל מנהל (העובד לא מחזיק את ההוצאות). ההוצאה – לפי הקובץ שלה
   (pinv = 'i'+rqOf(file)) או, בהוצאה של עובד שאושרה, לפי src ('i'+rqOf('o'+src)). משתנים רק הספק (sub) והקטגוריה שלו (cat); חודש התשלום לא משתנה */
const txOf=id=>{try{const q=PI.rqOf;return(S.tx||[]).find(t=>t&&((t.file&&'i'+q(t.file)===id)||(t.src&&'i'+q('o'+t.src)===id)))||null}catch(e){return null}};
function txSup(id,s){try{if(!canDel()||!s||!s.id)return false;const t=txOf(id);if(!t||t.sub===s.id)return false;const c=cat(s.cat);if(!c||c.beh!=='sup')return false;
 t.sub=s.id;t.cat=s.cat;save();return true}catch(e){return false}}
PI.txOf=txOf;
ACT.piSup2=async el=>{const id=el.dataset.id,s=supList().find(v=>v.id===el.dataset.v),x=lsGet(id);closeDlg();if(!s||!x||!ID_OK(id))return;
 if(s.name===x.sup)return toast('זה כבר הספק של החשבונית');
 let claimed=false;try{const r=await fnc('piClaim',{id});claimed=true;
  const lines=(Array.isArray(r&&r.inv&&r.inv.lines)?r.inv.lines:[]).map(l=>{const o={};for(const k of KEYS)if(l&&l[k]!=null)o[k]=l[k];return o});
  await fnc('piDraft',{id,rev:Number.isInteger(r&&r.rev)?r.rev:0,lines,sup:String(s.name||'').slice(0,60),supId:ID_OK(s.id)?s.id:''});
  x.sup=String(s.name||'');toast('הספק עודכן ל'+x.sup+(txSup(id,s)?' – גם בהוצאה':''))}
 catch(e){toast(e&&e.offline?e.message:'שינוי הספק נכשל: '+String(e&&e.message||''))}
 finally{if(claimed)try{await fnc('piRelease',{id})}catch(e){}LS.at=0;try{if(cur().v==='pi'){rerender();lload(true)}}catch(e){}}};
ACT.piDel=el=>{const id=el.dataset.id,x=lsGet(id);if(!x||!ID_OK(id)||!canDel())return;
 ask(`למחוק את החשבונית של ${x.sup||'ספק לא ידוע'} מרשימת התמחור?`,async()=>{
  try{await fnc('piVoid',{id});LS.L=(LS.L||[]).filter(v=>v.id!==id);toast('החשבונית נמחקה מרשימת התמחור')}
  catch(e){toast(e&&e.offline?e.message:'המחיקה נכשלה: '+String(e&&e.message||''))}
  LS.at=0;try{if(cur().v==='pi'){rerender();lload(true)}}catch(e){}},'כן, מחק')};

/* ---------- עריכה: מצב ---------- */
let E=null;PI.ed=()=>E;PI.shelfOk=()=>!!E&&!!E.L&&!E.lost&&!E.fin&&shelfOk();
const prodOf=(e,i)=>{const l=e.L[i],m=e.M[i]||{};if(!l||!l.pid)return null;if(m.m&&m.m.pid===l.pid)return m.m;return(m.oth||[]).find(o=>o.pid===l.pid)||null};
/* הצעות קישור לשורה: ההתאמה של השרת (ברקוד+ספק / קוד ספק / שם) ואותו ברקוד אצל ספק אחר */
const cands=(e,i)=>{const m=e.M[i]||{},L=[];if(m.m&&m.k!=='pid')L.push(m.m);else if(m.m&&m.k==='pid'&&e.S0[i])L.push(m.m);for(const o of m.oth||[])if(!L.some(x=>x.pid===o.pid))L.push(o);return L};
/* 15.12.2026: במבצע – הסיטונאי, אחוז הרווח והשוואת העלות לפי העלות הרגילה (כמו מה שנשמר במלאי) */
const regL=l=>l&&l.dk!=='fix'&&l.rc!=null&&l.cost!=null&&l.rc>l.cost?l.rc:l&&l.cost;
const reg=(e,i)=>{const l=e.L[i];if(!e.dl||!l||l.cost==null)return regL(l);try{const p=PC.dealPlan(e.L).L[i];return p?p.reg:l.cost}catch(x){return l.cost}};PI.reg=reg;
function autoWp(e,l){if(!e.ord)return;if(l.wpSrc==='auto'||l.wp==null){const w=PC.wsDefault(e.dl?(e.L&&e.L.indexOf(l)>=0?reg(e,e.L.indexOf(l)):regL(l)):l.cost);if(w!=null){l.wp=w;l.wpSrc='auto'}else if(l.wpSrc==='auto'){delete l.wp;delete l.wpSrc}}}
/* קישור למוצר: ממלא מהמלאי מה שעוד לא הוזן (מחיר לצרכן, סיטונאי אם חושב אוטומטית, "קרטונים סגורים") */
function link(e,i,p){const l=e.L[i];l.pid=p.pid;delete l.nw;
 if(l.price==null&&p.price!=null)l.price=p.price;
 if(e.ord){if((l.wp==null||l.wpSrc==='auto')&&p.wp!=null){l.wp=p.wp;l.wpSrc='stock'}if(l.cto==null&&typeof p.cto==='boolean')l.cto=p.cto}}
function unlink(e,i){const l=e.L[i];delete l.pid;l.nw=true;if(l.wpSrc==='stock'){delete l.wp;l.wpSrc='auto';autoWp(e,l)}}
/* שמות נוספים לאותו ספק (19.11.2026): בכרטיס הספק (s.al) אפשר לרשום שמות נוספים – למשל "פלאס" (השם בכספית) לספק "נטו".
   השרת משווה ספק לפי השם בלבד, ולכן מוצר עם אותו ברקוד שרשום על "פלאס" חוזר כ"קיים אצל ספק אחר" (k:'otherSup').
   כאן: אם הספק של המוצר הוא שם של אותו ספק – ההצעה הופכת ל"מוצר קיים" (k:'bc') ומקושרת כברירת מחדל (אפשר לבטל). */
const normSup=v=>String(v||'').toLowerCase().replace(/בע["'״׳]?מ/g,'').replace(/\bltd\b/g,'').replace(/[^\p{L}\p{N}]/gu,'');
function supSet(inv){const out=new Set(),n0=normSup(inv&&inv.sup),id=inv&&inv.supId;let L=[];
 try{L=L.concat(typeof usSupSubs==='function'?usSupSubs():[])}catch(x){}try{L=L.concat(typeof wkSubsAll==='function'?wkSubsAll():[])}catch(x){} /* כרטיסי המנהל + מה שפורסם לעובדים */
 for(const s of L){const g=[s.name].concat(Array.isArray(s.al)?s.al:[]).map(normSup).filter(Boolean);if(g.length<2)continue;
  if((id&&s.id===id)||(n0&&g.includes(n0)))g.forEach(x=>out.add(x))}
 return out}
function supAlias(M,inv){try{const set=supSet(inv);if(!set.size)return;
 for(const m of M){if(!m||m.m||m.k!=='otherSup'||!Array.isArray(m.oth))continue;const j=m.oth.findIndex(o=>o&&set.has(normSup(o.sup)));if(j<0)continue;
  m.m=m.oth[j];m.k='bc';m.oth=m.oth.filter((o,k)=>k!==j)}}catch(x){}}
function init(e,r){const inv=r.inv||{};e.inv=inv;e.cats=Array.isArray(r.cats)?r.cats:null;e.sv=r.sav===1;e.rev=Number.isInteger(r.rev)&&r.rev>=0?r.rev:0;e.gen=(e.gen||0)+1;e.vat=typeof r.vat==='number'?r.vat:PC.VAT0;e.ord=r.ord!==false;e.until=r.until||0;e.pcat=r.pcat===1&&!!e.cats;e.pro=r.pro===1&&e.ord;e.dl=r.dl===1&&e.ord;/* 15.12.2026: מבצעים בקנייה (pricing-deal.js) *//* 2.12.2026: קטגוריה גם במוצר קיים / מבצע מהשורה (pricing-promo.js) – רק מול שרת שמכיר */
 e.M=Array.isArray(r.m)?r.m:[];e.S0=[];e.B=[];supAlias(e.M,inv);const AB=[];
 e.L=[];(Array.isArray(inv.lines)?inv.lines:[]).forEach((l0,i)=>{const l={};for(const k of KEYS)if(l0&&l0[k]!=null)l[k]=l0[k];e.L[i]=l;const m=e.M[i]||{};
  e.S0[i]=m.m&&['bc','sku','name','al'].includes(m.k)?m.k:(m.k==='pid'?'pid':'');
  if(!l.pid&&!l.nw&&m.m&&['bc','sku','name','al'].includes(m.k)){link(e,i,m.m);delete l.cat;delete l.sub;if(m.k==='bc')AB.push(i)}/* הצעה – מקושרת כברירת מחדל; אפשר לבטל ("מוצר חדש") */
  else if(l.pid&&m.m&&m.m.pid===l.pid)link(e,i,m.m);
  if(!e.ord){delete l.wp;delete l.wpSrc;delete l.cto;delete l.nm}else autoWp(e,l);
  e.B[i]=l.unit==='ct'?{n:l.ct?l.qty/l.ct:l.qty,cp:l.ct&&l.cost!=null?l.cost*l.ct:null}:null});bcChk(e,AB);if(e.dl&&PI.dealInit){PI.dealInit(e);e.L.forEach(l=>autoWp(e,l))}}/* סבב 1, ליקוי 6: הסיטונאי האוטומטי מחושב שוב אחרי זיהוי המבצעים (עלות רגילה) *//* שורת קרטונים: מספר הקרטונים ומחיר קרטון – לשינוי כמות בקרטון */
/* 3.12.2026 (חשבונית פאלאס 1759372: שורת מגבונים קיבלה בסריקה את הברקוד של צלחת מרק ונכנסה למלאי שלה): בדיקת שיוך לפי ברקוד שנעשה עכשיו (AB).
   1. כמה שורות עם אותו ברקוד ושמות שונים – רק השורה שהכי דומה בשם למוצר נשארת מקושרת; השאר – "מוצר חדש" + "לבדיקה" (אפשר "קשר למוצר קיים").
   2. השם בחשבונית לא דומה בכלל לשם במלאי (ProdMatch, ציון < 0.35) – נשאר מקושר, מסומן "לבדיקה", ואזהרה במסך הסיום. */
const BCX='ברקוד זהה לשורה אחרת בחשבונית – לבדוק לאיזה מוצר שייכת השורה',BCN='השם בחשבונית שונה מהמוצר שנמצא לפי הברקוד – לבדוק את ההתאמה';
function bcSim(n,m){try{const P=window.ProdMatch;if(!P||!m)return 1;const r=P.search(P.index([{id:'x',name:m.name||'',al:m.al||[]}]),n,{min:0,limit:1})[0];return r?r.s:0}catch(x){return 1}}
function bcChk(e,AB){try{if(!AB.length)return;const K=window.ProdMatch?window.ProdMatch.key:(x=>String(x||'').trim());e.BK=e.BK||new Set();
 const by=new Map();e.L.forEach((l,i)=>{if(l.bc&&!l.skip){if(!by.has(l.bc))by.set(l.bc,[]);by.get(l.bc).push(i)}});
 for(const i of AB){const l=e.L[i],m=(e.M[i]||{}).m;if(!l.pid||!m||l.pid!==m.pid)continue;
  const G=(by.get(l.bc)||[]).filter(j=>K(e.L[j].n)!==K(l.n));
  if(G.length){const best=[i].concat(G).map(j=>[j,bcSim(e.L[j].n,m)]).sort((a,b)=>b[1]-a[1])[0][0];if(best!==i){unlink(e,i);l.chk=BCX;e.BK.add(i);continue}}
  if(bcSim(l.n,m)<0.35){l.chk=BCN;e.BK.add(i)}}}catch(x){}}
/* השורות לשליחה (piDraft / piFinish): רק השדות שהשרת מכיר, בלי ערכים ריקים. עסק בלי הזמנות (מדף בלבד) – בלי כמות, מארז וקרטון (אין מלאי) */
const NO_STOCK=['qty','pk','ct','wp','wpSrc','cto','nm'];
function out(e){return e.L.map(l=>{const o={};for(const k of KEYS){const v=l[k];if(v==null||v==='')continue;if((k==='cat'||k==='sub')&&(!e.cats||!e.ord||(l.pid&&!e.pcat)))continue;if((k==='dn'||k==='dnN'||k==='up')&&(!e.sv||!e.ord||!l.pid))continue;if((k==='rc'||k==='dk'||k==='dt'||k==='bg'||k==='bx')&&!e.dl)continue;if(!e.ord&&NO_STOCK.includes(k))continue;if(k==='nw'||k==='skip'){if(v===true)o[k]=true;continue}if(k==='cto'){if(e.ord&&typeof v==='boolean')o[k]=v;continue}
  if((k==='wp'||k==='wpSrc')&&!e.ord)continue;if(k==='bc'&&!BC_RE.test(v))continue;o[k]=v}if(!o.n)o.n='';if(e.ord&&o.qty==null)o.qty=0;return o})}
PI.out=()=>E?out(E):null;
async function start(id){const e={id,rq:rid(),busy:1};E=e;
 try{const r=await fnc('piClaim',{id});if(E!==e){fnc('piRelease',{id}).catch(()=>{});return}/* כבר יצאו מהמסך */
  init(e,r);e.busy=0;beat(e)}
 catch(x){if(E!==e)return;e.busy=0;e.err=x&&x.message||'הכניסה לחשבונית נכשלה';if(x&&x.offline)e.err='אין חיבור לאינטרנט – אי אפשר להיכנס לחשבונית';LS.at=0}
 if(E===e&&cur().v==='piEd'&&cur().a===id)rerender()}
function beat(e){clearInterval(e.bt);e.bt=setInterval(async()=>{if(E!==e||e.fin){clearInterval(e.bt);return}
 try{await fnc('piBeat',{id:e.id})}catch(x){if(await resync(e,x)==='same'&&e.dirty)draft(e)}},PI.beatMs)}
/* סבב 1 לשלב 4 (דריסה שקטה): כל שמירה בשרת נושאת את גרסת השורות שהמסך טען (rev). הנעילה כבר לא אצלי (not-locked – פגה) או שהגרסה
   השתנתה (conflict) – נכנסים מחדש (piClaim) וטוענים את השורות מהשרת:
   'same'     – אף אחד לא ערך בינתיים (אותה גרסה): ממשיכים בשקט, והשינויים שבמסך נשמרים.
   'reloaded' – מישהו אחר ערך: השורות שלו נטענות למסך עם הודעה, והשורות הישנות שבמסך לא נשלחות.
   false      – תקלה זמנית (רשת) / לא קשור; או שהחשבונית כבר לא אצלי (בטיפול של אחר, נסגרה) – e.lost והעריכה נחסמת. */
async function resync(e,x){const rs=x&&x.reason||'';if(!rs||(x&&x.offline))return false;
 if((rs==='not-locked'||rs==='conflict')&&(e.rc=(e.rc||0)+1)<=5){let r=null;try{r=await fnc('piClaim',{id:e.id})}catch(y){x=y}
  if(r){const v=Number.isInteger(r.rev)?r.rev:0;if(v===e.rev)return'same';
   init(e,r);e.dirty=0;clearTimeout(e.dt);e.note='עובד אחר ערך את החשבונית – נטענה הגרסה שלו. בדקו את השורות לפני שממשיכים.';
   if(E===e&&cur().v==='piEd')rerender();return'reloaded'}}
 const r2=x&&x.reason||'';if(!LOST.includes(r2)&&r2!=='not-locked'&&r2!=='conflict')return false;
 e.lost=x.message||'החשבונית כבר לא אצלך';clearInterval(e.bt);clearTimeout(e.dt);if(E===e&&cur().v==='piEd')rerender();return false}
/* שמירות לשרת אחת אחרי השנייה (כל אחת מעלה את rev) */
const chain=(e,fn)=>(e.q=(e.q||Promise.resolve()).then(fn,fn));
function draft(e){clearTimeout(e.dt);return chain(e,()=>draft1(e))}
async function draft1(e){if(!e.dirty||e.fin||e.lost||!e.L)return;e.dirty=0;
 try{const r=await fnc('piDraft',{id:e.id,rev:e.rev,lines:out(e)});if(r&&Number.isInteger(r.rev))e.rev=r.rev;e.rc=0}
 catch(x){e.dirty=1;const st=await resync(e,x);if(st==='same')return draft1(e);if(!st&&!e.lost&&E===e)e.dt=setTimeout(()=>draft(e),Math.max(PI.draftMs,5000))}}
const dirty=()=>{if(!E||!E.L||E.lost||E.fin)return;E.dirty=1;if(E.note){E.note='';const n=document.getElementById('piNote');if(n)n.remove()}clearTimeout(E.dt);const e=E;E.dt=setTimeout(()=>draft(e),PI.draftMs)};
/* יציאה מהמסך: piEd כבר לא ב-NAV (חזרה / לשונית). מעבר קדימה (piEd עדיין ב-NAV) – הנעילה נשארת */
function leave(){const e=E;E=null;if(!e)return;clearInterval(e.bt);clearTimeout(e.dt);if(e.fin||e.busy||e.err)return;
 (async()=>{if(!e.lost){try{if(e.dirty&&e.L)await draft(e);else await e.q}catch(x){}if(!e.lost)try{await fnc('piRelease',{id:e.id})}catch(x){}}
  LS.at=0;try{if(cur().v==='pi')lload(true)}catch(x){}})()}
PI.leave=leave;
{const r0=render;render=function(){const x=r0.apply(this,arguments);try{if(E&&!NAV.some(n=>n.v==='piEd'&&n.a===E.id))leave()}catch(e){}return x}}
try{document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&E&&E.dirty)draft(E)})}catch(e){}

/* ---------- עריכה: תצוגה ---------- */
const TAGS={bc:'מוצר קיים',pid:'מוצר קיים',sku:'הותאם לפי קוד ספק',name:'הותאם לפי שם – לבדוק',al:'הותאם לפי שם קודם – לבדוק'};
function tagH(e,i){const l=e.L[i],m=e.M[i]||{},p=prodOf(e,i),C=cands(e,i),dis=e.lost?' disabled':'';
 if(l.pid){const k=m.m&&m.m.pid===l.pid?(e.S0[i]||'pid'):'oth';
  const t=k==='oth'?`<span class="tag t3">מוצר קיים${p&&p.sup?' · ספק: '+esc(p.sup):''}</span>`:`<span class="tag ${k==='name'||k==='al'?'t1':'t3'}">${TAGS[k]||'מוצר קיים'}</span>`;
  return t+(p&&p.name&&p.name!==l.n?`<small class="sm">במלאי: ${esc(p.name)}</small>`:'')+`<button type="button" class="lkb" data-a="piUnl" data-x="${i}"${dis}>בטל התאמה – מוצר חדש</button>`}
 const o=(m.oth||[])[0];
 return(o&&!l.nw?`<span class="tag t1">קיים אצל ספק אחר: ${esc(o.sup||'')}</span>`:'')+'<span class="tag t2">מוצר חדש</span>'+(C.length?`<button type="button" class="lkb" data-a="piLnk" data-x="${i}"${dis}>קשר למוצר קיים</button>`:'')}
/* 29.11.2026: כרטיסי העובדים במשכורות (קטגוריה מסוג עובד) – אצל המנהל מהנתונים שלו, אצל עובד ממה שהמנהל פרסם (cfgLocal) */
const emps=()=>{try{const L=[];if(typeof isA==='function'&&isA()&&typeof S!=='undefined'&&S&&Array.isArray(S.cats))S.cats.filter(c=>c.kind==='exp'&&c.beh==='emp'&&!c.hid&&!c.off).forEach(c=>subsOf(c.id).forEach(x=>L.push({id:x.id,name:x.name})));
 else(cfgLocal().cats||[]).filter(c=>c&&c.beh==='emp').forEach(c=>(c.subs||[]).forEach(x=>L.push({id:x.id,name:x.name})));
 return L.filter(x=>ID_OK(x.id)).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'he'))}catch(x){return[]}};
PI.emps=emps;
const cchD=(e,i)=>{const l=e.L[i],p=prodOf(e,i);if(!p||p.costx==null||l.cost==null)return'';return PC.costChange(reg(e,i),p.costx)};
function cchH(e,i){const l=e.L[i],p=prodOf(e,i),d=cchD(e,i);if(!d)return'';const dis=e.lost?' disabled':'';
 const b=`<span class="cch ${d}">${d==='up'?'↑ העלות עלתה':'↓ העלות ירדה'} · קודם ${ils(p.costx)}</span>`;if(!e.sv||!e.ord)return b;/* שרת ישן (בלי sav ב-piClaim) – רק הסימון, כמו קודם */
 if(d==='down'){const L=emps();if(l.dn&&!L.some(x=>x.id===l.dn))L.push({id:l.dn,name:l.dnN||'עובד'});
  return b+`<label class="pf"><span>מי הוריד את המחיר?</span><select data-c="piDn" data-x="${i}"${dis}><option value="">אף אחד / לא ידוע</option>${L.map(x=>`<option value="${esc(x.id)}"${l.dn===x.id?' selected':''}>${esc(x.name)}</option>`).join('')}</select></label>`}
 return b+`<div class="pup" id="piu${i}"><label class="cb"><input type="radio" name="piUp${i}" value="ok" data-c="piUp" data-x="${i}"${l.up==='ok'?' checked':''}${dis}>המחיר עלה במודע</label><label class="cb"><input type="radio" name="piUp${i}" value="cr" data-c="piUp" data-x="${i}"${l.up==='cr'?' checked':''}${dis}>צריך חשבונית זיכוי</label></div>`}
function mgH(e,i){const l=e.L[i],m=PC.marginInc(l.price,reg(e,i),e.vat);return m==null?'רווח: —':`רווח: ${m}%`}
const wsrc=l=>l.wpSrc==='stock'?'מהמלאי':l.wpSrc==='auto'?'חושב אוטומטית (עלות × 1.5)':l.wpSrc==='man'?'הוזן ידנית':'';
const fld=(lb,i,k,v,a)=>`<label class="pf"><span>${lb}</span><input data-i="piF" data-x="${i}" data-k="${k}" value="${esc(money(v))}" autocomplete="off" ${a||''}${E&&E.lost?' disabled':''}></label>`;
/* 26.11.2026: מוצר חדש – קטגוריה חובה, תת קטגוריה רשות, ואפשר לפתוח חדשה (cat-pick.js). רק כשהשרת שולח את רשימת הקטגוריות */
if(window.CatPick)CatPick.reg('pi',{cats:()=>E&&E.cats||[],set:(cat,sub,b)=>{if(!E||!E.L||E.lost)return;const w=b&&b.closest('.pil'),i=w?+String(w.id).replace('pil',''):-1,l=E.L[i];if(!l)return;
 const p=l.pid?prodOf(E,i):null,n0=p?CatPick.norm(E.cats,p.cat,p.sub):{cat:'',sub:''};/* 2.12.2026: מוצר קיים – נשלח רק שינוי; חזרה לקטגוריה שבמלאי / "בחרו" = בלי שינוי */
 if(l.pid&&(!cat||(n0.cat===cat&&(n0.sub||'')===(sub||'')))){if(l.cat==null&&l.sub==null)return;delete l.cat;delete l.sub;dirty();return}
 if((l.cat||'')===(cat||'')&&(l.sub||'')===(sub||''))return;if(cat)l.cat=cat;else delete l.cat;if(sub)l.sub=sub;else delete l.sub;dirty()}});
const catH=(e,l,i)=>{if(!e.ord||!e.cats||!window.CatPick)return'';if(!l.pid)return CatPick.h('pi',l.cat,l.sub,{nm:false});if(!e.pcat)return'';
 const p=prodOf(e,i)||{};return CatPick.h('pi',l.cat||p.cat,l.cat?l.sub:p.sub,{nm:false,req:false})+(l.cat?'<small class="sm" style="margin-top:-4px">הקטגוריה תשתנה במלאי בסיום</small>':'')};/* 2.12.2026: גם מוצר קיים – הקטגוריה שבמלאי, ואפשר לשנות */
function lineH(e,l,i){const dis=e.lost?' disabled':'',p=prodOf(e,i);
 const L=`<div><div class="hd"><span class="no">${i+1}.</span>${tagH(e,i)}<button type="button" class="lkb" data-a="piSkip" data-x="${i}" data-v="1"${dis}>דלג על השורה</button></div>${l.chk?`<span class="tag t1">לבדיקה: ${esc(l.chk)}</span>`:''}
  ${fld('שם',i,'n',l.n,'maxlength="60"')}
  ${e.ord?`${fld('שם במלאי',i,'nm',l.nm,`maxlength="60" placeholder="${esc(p&&p.name||l.n||'')}"`)}<small class="sm" style="margin-top:-4px">${p?'שינוי כאן משנה את השם במלאי. השם הקודם יישמר ככינוי ויזוהה גם בהמשך':'אפשר לתת למוצר שם אחר במלאי. השם מהחשבונית יישמר ככינוי'}${p&&Array.isArray(p.al)&&p.al.length?' · כינויים: '+esc(p.al.slice(0,5).join(', ')):''}</small>`:''}
  ${e.ord?'':`<div class="g2">${fld('ברקוד',i,'bc',l.bc,'dir="ltr" inputmode="numeric" maxlength="30"')}${fld('עלות לפני מע"מ',i,'cost',l.cost,'inputmode="decimal"')}</div>`}
  ${!e.ord?'':`<div class="g2">${fld('ברקוד',i,'bc',l.bc,'dir="ltr" inputmode="numeric" maxlength="30"')}${fld('כמות למלאי',i,'qty',l.qty,'inputmode="decimal"')}</div>
  <div class="g3">${fld('במארז',i,'pk',l.pk,`inputmode="numeric"${p&&p.pk?` placeholder="${esc(String(p.pk))}"`:''}`)}${fld('מארזים בקרטון',i,'ct',l.ct,`inputmode="numeric"${p&&p.ct?` placeholder="${esc(String(p.ct))}"`:''}`)}${fld('עלות לפני מע"מ',i,'cost',l.cost,'inputmode="decimal"')}</div>`}
  ${catH(e,l,i)}<span id="pic${i}">${cchH(e,i)}</span>${e.dl&&PI.dealH?`<div id="pid${i}">${PI.dealH(e,l,i)}</div>`:''}${l.raw?`<small class="sm">בחשבונית: ${esc(l.raw)}</small>`:''}</div>`;
 const R=`<div class="pr">${fld('מחיר לצרכן כולל מע"מ',i,'price',l.price,'inputmode="decimal"')}<b class="mg" id="pim${i}">${mgH(e,i)}</b>
  ${e.ord?`${fld('מחיר סיטונאי לפני מע"מ',i,'wp',l.wp,'inputmode="decimal"')}<small class="sm" id="pis${i}" style="margin-top:-4px;margin-bottom:6px">${wsrc(l)}</small>
  <label class="cb"><input type="checkbox" data-c="piCto" data-x="${i}"${l.cto?' checked':''}${dis}>רק קרטונים סגורים</label>`:''}
  ${shelfOk()?`<div class="bt"><button type="button" class="btn g s" data-a="piPrP" data-x="${i}"${dis}>הדפס מחיר</button><button type="button" class="btn g s" data-a="piPrS" data-x="${i}"${dis}>הדפס מבצע</button></div>`:''}${e.pro&&PI.proH?PI.proH(e,l,i):''}</div>`;
 return`<div class="pil${l.chk?' ck':''}" id="pil${i}">${L}${R}</div>`}
/* שורה שדילגו עליה (פיקדון, דמי משלוח…): מעומעמת, עם "החזר". לא נספרת בסיום, לא נוצר ממנה מוצר ולא נוספת כמות (skip בשרת) */
function lineX(e,l,i){if(!l.skip)return lineH(e,l,i);const dis=e.lost?' disabled':'';
 return`<div class="pil sk" id="pil${i}"><div class="hd"><span class="no">${i+1}.</span><b>${esc(l.n||l.bc||'')}</b><span class="tag">דילוג – לא ייכנס למלאי</span><button type="button" class="lkb" data-a="piSkip" data-x="${i}" data-v="0"${dis}>החזר</button></div></div>`}
V.piEd=id=>{const T='תמחור חשבונית';if(!can())return deny(T);
 if(!E||E.id!==id){if(E)leave();start(id);return{t:T,h:'<div class="empty">נכנס לחשבונית…</div>'}}
 if(E.err)return{t:T,h:`<div class="card"><p><b>${esc(E.err)}</b></p><button class="btn g w" data-a="back">חזרה</button></div>`};
 if(E.busy||!E.L)return{t:T,h:'<div class="empty">נכנס לחשבונית…</div>'};
 const v=E.inv,img=(+v.np>0)||!!PI.img(E.id);
 const hdr=`<div class="card pi-hdr"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><div style="min-width:0;flex:1"><b>${esc(v.sup||'ספק לא ידוע')}</b><small>${[v.inv?'חשבונית '+esc(v.inv):'',v.date?dfmt(v.date):'',(E.L.length===1?'שורה אחת':E.L.length+' שורות')].filter(Boolean).join(' · ')}</small>${v.byName?`<small>נשלחה על ידי ${esc((window.NM&&window.NM.byPfx&&window.NM.byPfx(v.byName))||v.byName)}</small>`:''}</div>${img?'<button type="button" class="btn g s" data-a="piImgV">צילום החשבונית</button>':'<small class="note">אין צילום</small>'}</div>${E.ord?'':'<small class="note" style="display:block;margin-top:6px">עסק בלי הזמנות: בלי מחיר סיטונאי ובלי עדכון מלאי</small>'}</div>`;
 const lostH=E.lost?`<div class="card" style="border-color:var(--bad)"><b>${esc(E.lost)}</b><p class="note">אי אפשר להמשיך לערוך. חזרו לרשימה.</p></div>`:E.note?`<div class="card" id="piNote" role="status" style="border-color:var(--warn)"><b>${esc(E.note)}</b></div>`:'';
 return{t:T,s:v.sup||'',h:lostH+hdr+(E.L.length?(PI.oneH&&PI.oneOn(E)?PI.oneH(E):(PI.oneBar?PI.oneBar(E):'')+E.L.map((l,i)=>lineX(E,l,i)).join('')):'<div class="empty">לא זוהו שורות בחשבונית</div>')/* 15.12.2026: מוצר אחד בכל פעם – pricing-one.js */
  +(E.lost?'':`<button type="button" class="btn w pi-fin${PI.oneOn&&PI.oneOn(E)&&E.one&&E.one.i<E.L.length-1?' g':''}" data-a="piFin">סיום ושמירה</button>`)}};
PI.lineX=(e,i)=>lineX(e,e.L[i],i);

/* ---------- עריכה: פעולות ---------- */
const isOn=el=>document.activeElement===el;
function upd(i){if(!E||!E.L[i])return;const l=E.L[i],q=(k)=>document.querySelector(`#pil${i} input[data-k="${k}"]`);
 const a=document.getElementById('pim'+i);if(a){a.textContent=mgH(E,i);const m=PC.marginInc(l.price,reg(E,i),E.vat);a.classList.toggle('neg',m!=null&&m<0)}
 const c=document.getElementById('pic'+i);if(c)c.innerHTML=cchH(E,i);
 const s=document.getElementById('pis'+i);if(s)s.textContent=wsrc(l);
 for(const k of ['wp','qty','cost']){const x=q(k);if(x&&!isOn(x))x.value=money(l[k])}if(E.dl&&PI.dealRf)PI.dealRf(i)}
INP.piF=el=>{if(!E||!E.L||E.lost)return;const i=+el.dataset.x,k=el.dataset.k,l=E.L[i];if(!l)return;const v=String(el.value||''),t=v.trim(),n=PC.num(t);let ok=true;
 if(k==='n')l.n=v.slice(0,60);
 else if(k==='nm'){if(t)l.nm=v.slice(0,60);else delete l.nm}
 else if(k==='bc'){ok=!t||BC_RE.test(t);if(ok){if(t)l.bc=t;else delete l.bc}}
 else if(k==='pk'||k==='ct'){ok=!t||(n!=null&&Number.isInteger(n)&&n>0&&n<=100000);if(ok){if(t)l[k]=n;else delete l[k];
   const B=E.B[i];if(k==='ct'&&B&&t){l.qty=r3(B.n*n);if(B.cp!=null){const c=PC.packCost(B.cp,n);if(c!=null)l.cost=c}autoWp(E,l)}}}
 else{const max=k==='qty'?100000:1000000;ok=!t||(n!=null&&n<=max);if(ok){if(t)l[k]=k==='qty'?r3(n):r2(n);else delete l[k];
   if(k==='qty'&&E.B[i])E.B[i].n=l.ct?l.qty/l.ct:(l.qty||0);
   if(k==='cost'){if(E.B[i])E.B[i].cp=l.ct&&l.cost!=null?l.cost*l.ct:null;autoWp(E,l)}
   if(k==='wp'){if(t)l.wpSrc='man';else delete l.wpSrc}}}
 el.classList.toggle('bad',!ok);upd(i);if(ok)dirty()};
CHG.piDn=el=>{if(!E||!E.L||E.lost)return;const l=E.L[+el.dataset.x];if(!l)return;const v=String(el.value||'');if(v&&ID_OK(v)){l.dn=v;const x=emps().find(y=>y.id===v);if(x&&x.name)l.dnN=String(x.name).slice(0,60)}else{delete l.dn;delete l.dnN}dirty()};
CHG.piUp=el=>{if(!E||!E.L||E.lost)return;const i=+el.dataset.x,l=E.L[i];if(!l)return;l.up=el.value==='cr'?'cr':'ok';const w=document.getElementById('piu'+i);if(w)w.classList.remove('need');dirty()};
CHG.piCto=el=>{if(!E||!E.L||E.lost)return;const l=E.L[+el.dataset.x];if(!l)return;l.cto=!!el.checked;dirty()};
ACT.piSkip=el=>{if(!E||!E.L||E.lost)return;const l=E.L[+el.dataset.x];if(!l)return;if(el.dataset.v==='1')l.skip=true;else delete l.skip;dirty();rerender()};
ACT.piUnl=el=>{if(!E||E.lost)return;const i=+el.dataset.x;if(!E.L[i])return;unlink(E,i);dirty();rerender()};
ACT.piLnk=el=>{if(!E||E.lost)return;const i=+el.dataset.x,C=cands(E,i);if(!C.length)return;
 if(C.length===1){link(E,i,C[0]);delete E.L[i].cat;delete E.L[i].sub;dirty();rerender();return}
 dlg(`<h3>קישור למוצר קיים</h3><p class="note">${esc(E.L[i].n||'')}</p>${C.map(p=>`<button type="button" class="li" data-a="piLnk2" data-x="${i}" data-id="${esc(p.pid)}"><div class="m"><b>${esc(p.name)}</b><small>${p.sup?'ספק: '+esc(p.sup):'בלי ספק'}${p.price!=null?' · '+ils(p.price):''}</small></div></button>`).join('')}<button type="button" class="btn g w" data-a="closeDlg">ביטול</button>`)};
ACT.piLnk2=el=>{if(!E||E.lost)return;const i=+el.dataset.x,p=cands(E,i).find(x=>x.pid===el.dataset.id);closeDlg();if(!p)return;link(E,i,p);delete E.L[i].cat;delete E.L[i].sub;dirty();rerender()};
ACT.piPrP=el=>PI.prP(+el.dataset.x);
ACT.piPrS=el=>PI.prS(+el.dataset.x);
ACT.piImgV=async()=>{if(!E||!E.inv)return;const id=E.id,np=+E.inv.np||0;
 if(np>0){toast('טוען צילום...');let du='';try{for(let k=0;k<np;k++){const c=await fsx('/pinv/'+id+'/p/'+k);du+=gv(c,'data')}}catch(e){return toast(e.offline?e.message:'טעינת הצילום נכשלה')}
  return viewImg('','Invoice_'+id,du)}
 const f=PI.img(id);if(f)return viewImg(f,'Invoice_'+id);toast('אין צילום לחשבונית הזו')};
/* סיום: בדיקה, ואז אישור קצר עם מה שיקרה במלאי */
function sums(e){const up=new Set(),nw=new Set();let q=0;
 e.L.forEach((l,i)=>{if(l.skip)return;if(l.pid)up.add(l.pid);else nw.add(l.bc?'b:'+l.bc:'n:'+i);q+=l.qty||0});return{up:up.size,nw:nw.size,q:r3(q)}}
/* בדיקת שורה לפני סיום (וגם לפני "הבא" במסך מוצר אחד בכל פעם – pricing-one.js). מחזירה הודעה או '' */
function lineChk(i){const l=E.L[i];if(!l||l.skip)return'';const need=()=>{const w=document.getElementById('piu'+i);if(w){w.classList.add('need');try{w.scrollIntoView({block:'center'})}catch(x){}}};
 if(!String(l.n||'').trim()&&!l.pid)return`שורה ${i+1}: חסר שם מוצר`;
 if(E.ord&&!l.pid&&l.price==null)return`שורה ${i+1}: חסר מחיר לצרכן למוצר חדש`;
 if(E.ord&&E.cats&&!l.pid&&!l.cat)return`שורה ${i+1}: בחרו קטגוריה למוצר החדש`;
 if(E.sv&&E.ord&&l.pid&&cchD(E,i)==='up'&&!l.up){need();return`שורה ${i+1}: העלות עלתה – בחרו "המחיר עלה במודע" או "צריך חשבונית זיכוי"`}
 if(E.sv&&E.ord&&l.pid&&l.up==='cr'&&cchD(E,i)==='up'&&!(l.qty>0)){need();return`שורה ${i+1}: "צריך חשבונית זיכוי" – חסרה כמות`}
 return''}
PI.lineChk=lineChk;
ACT.piFin=()=>{if(!E||!E.L||E.lost||E.fin)return;
 if(document.querySelector('.pil input.bad'))return toast('יש שדה עם ערך לא תקין (מסומן באדום)');
 for(let i=0;i<E.L.length;i++){const m=lineChk(i);if(m){if(PI.oneGo)PI.oneGo(i);return toast(m)}}
 const s=sums(E),B=E.ord&&s.q>0&&typeof brList==='function'?brList():[];
 const brH=B.length>1?`<label class="f"><span>לאיזה סניף נכנס המלאי</span><select name="br" data-c="piRxBr">${B.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label>`:B.length===1?`<input type="hidden" name="br" value="${esc(B[0].id)}"><p class="note">סניף: ${esc(B[0].name)}</p>`:'';
 const bk=E.BK?[...E.BK].filter(i=>E.L[i]&&!E.L[i].skip&&E.L[i].chk).map(i=>i+1):[];/* 3.12.2026: שורות ששויכו לפי ברקוד ונראות חשודות */
 const bkH=bk.length?`<p style="color:var(--bad);font-weight:700">שימו לב: ${bk.length===1?'שורה '+bk[0]+' מסומנת':'שורות '+bk.join(', ')+' מסומנות'} "לבדיקה" – שיוך לפי ברקוד שנראה לא מתאים. ודאו שהמלאי נכנס למוצר הנכון.</p>`:'';
 const body=bkH+(E.ord?`<p>יעודכנו <b id="piSU">${s.up}</b> מוצרים קיימים · ייווצרו <b id="piSN">${s.nw}</b> מוצרים חדשים · יתווספו <b id="piSQ">${s.q}</b> יחידות למלאי.</p>`:'<p>החשבונית תיסגר. בעסק בלי הזמנות אין מלאי בענן לעדכן.</p>');
 dlg(`<h3>סיום ושמירה</h3>${body}<form data-f="piFinF">${brH}${E.ord&&s.q>0?'<div id="piRx" class="note" style="margin:6px 0">בודק קליטות מול הזמנות רכש…</div>':''}<p class="note">אחרי הסיום החשבונית יוצאת מהרשימה לכולם.</p><div class="row"><button class="btn grow">אישור ושמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`);if(E.ord&&s.q>0)rxShow(E)};
/* 3.12.2026 (החלטת בעל העסק – קליטה מול הזמנת רכש גוברת): מה שכבר נקלט מול הזמנת רכש של אותו ספק לא נכנס שוב למלאי.
   piPoRx מחזיר את הקליטות שעוד לא קוזזו (אוטומטי לפי ספק, מוצר ותאריך; או לפי הזמנות שנבחרו ידנית – e.rxPo). הקיזוז עצמו – בשרת, ב-piFinish */
function rxBr(){const f=document.querySelector('#dlg form[data-f="piFinF"]'),b=f&&f.elements.br;return b?b.value:undefined}
async function rxShow(e){const box=()=>document.getElementById('piRx');let r=null;
 try{const d={id:e.id};const br=rxBr();if(br)d.br=br;if(e.rxPo&&e.rxPo.length)d.po=e.rxPo;r=await fnc('piPoRx',d)}catch(x){const b=box();if(b)b.textContent='';return}/* שרת ישן / שגיאה – בלי הודעה; הקיזוז נעשה בשרת ממילא */
 const b=box();if(!b||E!==e)return;const need=new Map();e.L.forEach(l=>{if(!l.skip&&l.pid&&l.qty>0)need.set(l.pid,r3((need.get(l.pid)||0)+l.qty))});
 const by=new Map();(r.L||[]).forEach(x=>{if(!need.has(x.pid))return;if(!by.has(x.pid))by.set(x.pid,[]);by.get(x.pid).push(x)});
 const rows=[];let tot=0;for(const [pid,L] of by){let q=need.get(pid),take=0;const nos=[];for(const x of L){if(q<=0)break;const t=Math.min(q,x.q);q=r3(q-t);take=r3(take+t);nos.push(x.no)}if(!take)continue;tot=r3(tot+take);const l=e.L.find(y=>y.pid===pid);rows.push(`<div>${esc(l&&(l.nm||l.n)||'')}: נקלט כבר בהזמנת רכש מס' ${[...new Set(nos)].join(', ')} – ${take} יחידות לא ייכנסו שוב למלאי</div>`)}
 const man=`<button type="button" class="btn g s" style="margin-top:6px" data-a="piRxPick">${e.rxPo&&e.rxPo.length?'שינוי הזמנות רכש שנבחרו ('+e.rxPo.length+')':'בחירת הזמנת רכש ידנית'}</button>`;
 b.innerHTML=(rows.length?`<b>קליטה מול הזמנת רכש</b>${rows.join('')}<div>סה"כ ${tot} יחידות כבר במלאי; רק העודף ייכנס.</div>`:(e.rxPo&&e.rxPo.length?'אין בהזמנות שנבחרו קליטה פתוחה למוצרים האלה.':'לא נמצאה קליטה מול הזמנת רכש לשורות האלה.'))+man;
 const q=document.getElementById('piSQ');if(q)q.textContent=String(r3(Math.max(0,sums(e).q-tot)))}
ACT.piRxPick=async el=>{const e=E;if(!e)return;el.disabled=true;let L=[];try{const r=await fnc('poList',{});L=(r.L||[]).filter(x=>x.st==='part'||x.st==='rcv').slice(0,30)}catch(x){el.disabled=false;return toast(x&&x.message||'הטעינה נכשלה')}el.disabled=false;
 const b=document.getElementById('piRx');if(!b)return;const sel=new Set(e.rxPo||[]);
 b.insertAdjacentHTML('beforeend',`<div id="piRxL" style="margin-top:6px">${L.length?L.map(x=>`<label style="display:flex;gap:6px;align-items:center;min-height:40px"><input type="checkbox" value="${esc(x.id)}"${sel.has(x.id)?' checked':''}> #${x.no} · ${esc(x.sup&&x.sup.name||'')}${x.st==='part'?' · חלקית':''}</label>`).join('')+'<button type="button" class="btn s" data-a="piRxOk">החלה</button> <button type="button" class="btn g s" data-a="piRxAuto">אוטומטי (לפי ספק)</button>':'<p class="note">אין הזמנות רכש שנקלטו</p>'}</div>`);el.remove()};
ACT.piRxOk=()=>{const e=E;if(!e)return;e.rxPo=[...document.querySelectorAll('#piRxL input:checked')].map(i=>i.value).slice(0,10);rxShow(e)};
ACT.piRxAuto=()=>{const e=E;if(!e)return;e.rxPo=[];rxShow(e)};
CHG.piRxBr=()=>{if(E)rxShow(E)};
FRM.piFinF=async f=>{if(!E||!E.L||E.fin)return;const e=E,x=fd(f),b=f.querySelector('button');b.disabled=true;clearTimeout(e.dt);
 /* קודם הטיוטה שבדרך (כל שמירה מעלה את rev); אם בינתיים נטענה גרסה של עובד אחר – לא מסיימים, המשתמש בודק קודם */
 const g0=e.gen;try{if(e.dirty)await draft(e);else await e.q}catch(z){}
 if(e.lost||e.gen!==g0){closeDlg();if(e.gen!==g0)toast(e.note||'החשבונית נטענה מחדש');return}
 const d={id:e.id,reqId:e.rq,rev:e.rev,lines:out(e)};if(x.br)d.br=x.br;if(e.rxPo&&e.rxPo.length)d.po=e.rxPo;/* 3.12.2026: הזמנות רכש שנבחרו ידנית לקיזוז */
 try{const r=await chain(e,()=>fnc('piFinish',d));e.fin=1;clearInterval(e.bt);closeDlg();
  toast(e.ord?`נשמר: ${r&&r.updated||0} עודכנו, ${r&&r.added||0} נוספו, ${r&&r.qty||0} יחידות למלאי`+(r&&r.po?` · ${r.po} כבר נקלטו בהזמנת רכש`:'')+(r&&r.cr?` · ${r.cr===1?'שורה אחת נוספה':r.cr+' שורות נוספו'} ל"ממתין לזיכויים"`:''):'החשבונית נסגרה');
  if(LS.L)LS.L=LS.L.filter(y=>y.id!==e.id);LS.at=0;if(e.ord&&typeof window.__oxReload==='function')window.__oxReload(); /* 3.12.2026: המלאי החדש מופיע מיד בחיפוש בהזמנה */
  if(cur().v==='piEd'&&NAV.length>1)goBack();else{E=null;rerender()}}
 catch(y){b.disabled=false;const st=await resync(e,y);if(e.lost||st==='reloaded')closeDlg();
  toast(st==='reloaded'?e.note:st==='same'?'החיבור לחשבונית חודש – לחצו שוב על "אישור ושמירה"':(y&&y.message||'השמירה נכשלה'))}};

/* ---------- שלב 6: "הדפס מחיר" / "הדפס מבצע" – פתק במודול המדף וחזרה לחשבונית ----------
   ממלאים את SHF (פתק מחיר) / SHP (מבצע) מהשורה – שם, פירוט (מהזיכרון של המדף, אם יש), מחיר לצרכן כולל מע"מ, ברקוד – ועוברים
   ל-shAdd / shPromo עם סימון חזרה (RT). piEd נשאר ב-NAV, ולכן הנעילה והפעימה ממשיכות; טיוטה נשמרת לפני המעבר.
   FRM.shadd / FRM.shpromo / ACT.shCancel עטופים בלי לשנות אותם: רק כשיש סימון חזרה תקף (המסך הקודם הוא אותה חשבונית) –
   אחרי שהפתק נכנס לטיוטה (גם אחרי "הדף מלא – המשך") או בביטול: goBack() לחשבונית ולאותה גלילה. מחיר ששונה בפתק מחיר (לא במבצע)
   חוזר לשורה (% הרווח מחושב מחדש). מדף רגיל (בלי סימון) – בדיוק כמו קודם. */
let RT=null;PI.rt=()=>RT;
const rtOk=v=>{if(!RT||!E||E.id!==RT.id||RT.v!==v||cur().v!==v)return false;const p=NAV[NAV.length-2];return!!p&&p.v==='piEd'&&p.a===RT.id};
function rtBack(r){if(RT!==r)return;RT=null;if(cur().v!==r.v)return;goBack();if(cur().v==='piEd'&&cur().a===r.id)window.scrollTo(0,r.y)}
function toShelf(i,k,pr){if(!E||!E.L||E.lost||E.fin||!shelfOk())return;const l=E.L[i];if(!l||l.skip)return;
 if(E.dirty)draft(E);
 const bc=BC_RE.test(l.bc||'')?l.bc:'',n=String(l.n||'').trim().slice(0,60),p=l.price!=null?String(l.price):'';
 let d='';try{const m=bc&&SH.bc&&SH.bc[bc];d=m&&m.d||((SH.cat||[]).find(x=>x&&x.n===n&&x.d)||{}).d||''}catch(e){}
 try{shSync().catch(()=>{})}catch(e){}
 SHS={price:{},promo:{}};
 if(k==='price')SHF={mode:'form',n,d,p,edit:-1,bc};
 else{SHP=Object.assign(shpNew(),{mode:'form',kind:'B',n,d,bc,reg:p,now:''});/* הנחה: מבצע לפריט, "מחיר רגיל" = המחיר שבשורה */
  /* 2.12.2026: מבצע שמור (pricing-promo.js) – הפתק מתמלא ממנו: כמות במחיר → "3 ב-10", מחיר / אחוז → מחיר מבצע לפריט; "בתוקף עד" = סוף המבצע */
  try{if(pr&&typeof pr==='object'){const P=x=>String(r2(x/100));if(pr.type==='nForX'&&pr.cnt>=2&&pr.price>0)Object.assign(SHP,{kind:'A',k:String(pr.cnt),tot:P(pr.price),unit:'',uTouched:0});
   else if(pr.type==='fixed'&&pr.price>0)SHP.now=P(pr.price);else if(pr.type==='pct'&&pr.pct>0&&l.price>0)SHP.now=String(r2(l.price*(100-pr.pct)/100));
   if(typeof pr.to==='string'&&pr.to)SHP.vf=pr.to}}catch(e){}}
 const v=k==='price'?'shAdd':'shPromo';RT={id:E.id,i,k,v,gen:E.gen,y:window.scrollY||0};
 go(v,'pi')}
PI.prP=i=>toShelf(i,'price');
PI.prS=(i,pr)=>toShelf(i,'promo',pr===undefined&&PI.proOf?PI.proOf(i):pr);
/* 2.12.2026: גישה למסך המבצע (pricing-promo.js) – החשבונית הפתוחה, המוצר בשורה, טיוטה וציור מחדש */
PI.ed=()=>E;PI.prodOf=i=>E?prodOf(E,i):null;PI.dirty=dirty;PI.upd=upd;PI.autoWp=autoWp;PI.save=()=>{if(E&&E.dirty)draft(E)};
/* אישור הפתק: f0 מוסיף לטיוטה וקורא ל-fin מיד, או (דף מלא) פותח חלון ו-fin רץ ב"המשך" (SHW.go). הפתק נוסף = SHF/SHP הוחלף */
function wrapF(name,v,st){const f0=FRM[name];if(typeof f0!=='function')return;
 FRM[name]=function(){if(!rtOk(v))return f0.apply(this,arguments);
  const r=RT,s0=st==='F'?SHF:SHP,np=st==='F'&&SHF?shPrice(SHF.p):'',w0=typeof SHW!=='undefined'?SHW:null;
  const done=()=>{if(RT!==r)return;
   if(np&&E&&E.id===r.id&&E.gen===r.gen&&E.L&&E.L[r.i]&&!E.lost&&!E.fin&&+np!==E.L[r.i].price){E.L[r.i].price=r2(+np);dirty()}
   rtBack(r)};
  const x=f0.apply(this,arguments);
  if((st==='F'?SHF:SHP)!==s0)done();/* fin איפס את הטופס (V.shPromo יוצר SHP חדש מיד) */
  else if(typeof SHW!=='undefined'&&SHW&&SHW!==w0&&typeof SHW.go==='function'){const g=SHW.go;SHW.go=function(){const y=g.apply(this,arguments);done();return y}}
  return x}}
wrapF('shadd','shAdd','F');wrapF('shpromo','shPromo','P');
{const c0=ACT.shCancel;if(typeof c0==='function')ACT.shCancel=function(){const v=cur().v;if(!rtOk(v))return c0.apply(this,arguments);
 const r=RT,x=c0.apply(this,arguments);rtBack(r);return x}}

/* ===== שלב 7: נקודות כניסה למסך התמחור =====
   רק למי ש-can() (מנהל / מנהל־על, או עובד עם המתג prc). מדף (V.shelf, אם המדף פעיל) – משבצת; הזמנות (V.ox, אם ההזמנות פעילות) – כפתור;
   עסק עם שניהם – בשניהם. מנהל: סעיף ב"לטיפול" (todoC / V.todo, עטיפה כמו במשימות ובבקשות) עם מונה, ו"בטיפול של X".
   עובד עם prc: גם בבית העובד (V.wk). המונה = החשבוניות הפתוחות (st:'new') – חשבונית שסיימו לטפל בה יוצאת מהשאילתה.
   טעינה: אותה שאילתה של הרשימה (lload, שדות מעטים), רק כשמגיעים לאחד המסכים האלה, ולא יותר מפעם בדקה (מטמון קצר).
   piN(1) – מהמטמון בלבד, בלי טעינה: todoC נקראת גם ממסך ה-+ (adTiles), ושם לא טוענים. ב"לטיפול" הטעינה דרך V.todo, ואחריה ציור מחדש מעדכן גם את todoC. */
const CNV=['shelf','ox','todo','wk','home'];let CNT=0;
function piN(c){if(!can())return null;const t=Date.now();
 if(!c&&!LS.b&&(!LS.L||t-LS.at>60e3)&&t-CNT>60e3){CNT=t;Promise.resolve(lload()).then(()=>{try{if(CNV.includes(cur().v)&&!document.querySelector('#dlg[open]'))rerender()}catch(e){}})}
 return LS.L?LS.L.length:null}
PI.n=piN;
const piBusy=()=>{const o=(LS.L||[]).filter(lkOther);return o.length?'בטיפול של '+[...new Set(o.map(x=>String(x.lk.name||'משתמש אחר')))].join(', '):''};
const piOpt=(sm,st)=>{const n=piN(),b=piBusy();return`<button class="opt" data-a="go" data-v="pi"${st?` style="${st}"`:''}><span>חשבוניות לתמחור<small>${esc([sm,b].filter(Boolean).join(' · '))}</small></span>${n?`<span class="tag t1">${n}</span>`:''}${ico('chev')}</button>`};
{const o=V.shelf;if(typeof o==='function')V.shelf=function(){const r=o.apply(this,arguments);
 try{if(r&&typeof r.h==='string'&&bzF('shelf')&&can()){const i=r.h.lastIndexOf('</div>');if(i>=0)r.h=r.h.slice(0,i)+piOpt('מחירים חדשים מחשבוניות ספק','min-height:92px;margin:0')+r.h.slice(i)}}catch(e){}return r}}
{const o=V.ox;if(typeof o==='function')V.ox=function(){const r=o.apply(this,arguments);
 try{if(r&&typeof r.h==='string'&&r.h.includes('data-v="oxNew"')&&bzF('orders')&&can()){const m='<div class="row" style="margin-bottom:8px">',b=piOpt('עלות, מחיר וסיטונאי מחשבוניות ספק','margin-bottom:8px');
  const k=r.h.lastIndexOf(m,r.h.indexOf('data-v="oxNew"'));/* אחרי שורת "הזמנה חדשה" – גם כשלפניה כותרת היום (dayH מ-main) */
  if(k>=0){const i=r.h.indexOf('</div>',k)+6;r.h=r.h.slice(0,i)+b+r.h.slice(i)}else r.h=b+r.h}}catch(e){}return r}}
if(typeof todoC==='function'){const o=todoC;todoC=function(){const r=o.apply(this,arguments);try{const n=isA()?piN(1):0;r.pi=n||0;r.n+=r.pi}catch(e){r.pi=0}return r}}
{const o=V.todo;if(typeof o==='function')V.todo=function(){const r=o.apply(this,arguments);
 try{if(isA()&&can()&&r&&typeof r.h==='string'){const n=piN();if(n){const sm=[n===1?'חשבונית אחת ממתינה לעדכון מחירים':n+' חשבוניות ממתינות לעדכון מחירים',piBusy()].filter(Boolean).join(' · ');
  r.h=adSec('חשבוניות לתמחור')+adOpt('pi','חשבוניות ספק לתמחור',esc(sm),n)+r.h}}}catch(e){}return r}}
{const o=V.wk;if(typeof o==='function')V.wk=function(){const r=o.apply(this,arguments);
 try{if(isW()&&WS==='home'&&r&&typeof r.h==='string'&&can()){const m='<button class="btn g" style="width:100%;margin-top:14px" data-a="updChk">',b=piOpt('עדכון מחירים ומלאי מחשבוניות ספק','margin-top:8px');
  r.h=r.h.includes(m)?r.h.replace(m,()=>b+m):r.h+b}}catch(e){}return r}}

/* ===== החלטה 8 (הורחב 19.11.2026, הכרעת בעל העסק): מסך "הרשאות עובדים: תמחור ושלוחות" (V.piStf) – עד שני מתגים לכל עובד =====
   "עדכון מחירים ומלאי" (prc) – רק כשתוספת מדף או הזמנות פעילה; "שלוחות הקו" (yl) – רק כשתוספת yemot פעילה (מנהל־על מפעיל את התוספות).
   מנהל העסק (או מנהל־על בתוך העסק) בלבד, בכל עסק: legacy (כניסה ממסך העובדים V.sync) ומבנה b (כניסה ממסך "עובדים" V.staff).
   השרת (setStaffPrc עם key) משנה רק את המתג שנשלח ובודק שהתוספת פעילה. שאר ההרשאות – בלי שינוי
   26.11.2026: מתג שלישי "עלות מוצרי אפייה" (bake) – רק כשתוספת bake פעילה ורק במבנה b */
const SK=[['prc','עדכון מחירים ומלאי',()=>bzF('shelf')||bzF('orders')],['yl','שלוחות הקו',()=>bzF('yemot')],['bake','עלות מוצרי אפייה',()=>bzF('bake')&&bzB()],/* 27.11.2026: חוסרים (תוספת suppliers) */['hsA','אישור חוסרים (מאשר, עורך ודוחה חוסרים של עובדים)',()=>bzF('suppliers')],['hsD','מכניס חוסרים ישירות (בלי אישור מנהל)',()=>bzF('suppliers')],/* 29.11.2026 */['sav','רואה השוואת מחירים (חיסכון לפי עובד)',()=>bzF('shelf')||bzF('orders')],['crd','רואה ממתין לזיכויים',()=>bzF('shelf')||bzF('orders')],/* 29.11.2026: ספיישל פרינט (תוספת sp) */['sp','ספיישל פרינט (כרטיסיות הדפסה)',()=>bzF('sp')&&bzB()],/* 30.11.2026: שליח (ord-fin.js) */['dlv','שליח – רואה משלוחים ומסמן "הגיע"',()=>bzF('orders')]];
const lgT=()=>{try{const SN={prc:'תמחור',yl:'שלוחות',bake:'אפייה',hsA:'חוסרים',hsD:'חוסרים',sav:'תמחור',crd:'תמחור',sp:'ספיישל פרינט',dlv:'משלוחים'},L=[...new Set(lgKeys().map(x=>SN[x[0]]))];return'הרשאות עובדים: '+(L.length?L.slice(0,-1).join(', ')+(L.length>1?' ו':'')+L[L.length-1]:'תמחור ושלוחות')}catch(e){return'הרשאות עובדים: תמחור ושלוחות'}};
const lgKeys=()=>{try{return SK.filter(x=>x[2]())}catch(e){return[]}};
const lgOn=()=>{try{return isA()&&lgKeys().length>0}catch(e){return false}};
const LG={L:null,b:0,err:''},UID_OK=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
async function lgLoad(){if(LG.b)return;LG.b=1;LG.err='';
 try{const j=await fsx('/staff?pageSize=300');LG.L=((j&&j.documents)||[]).map(d=>{const f=fvj({mapValue:d})||{},p=f.perms,P=!!(p&&typeof p==='object'&&!Array.isArray(p));
   return{uid:idOf(d),name:String(f.name||''),email:String(f.email||''),role:String(f.role||''),active:f.active===true,prc:P&&p.prc===true,yl:P&&p.yl===true,bake:P&&p.bake===true,hsA:P&&p.hsA===true,hsD:P&&p.hsD===true,sav:P&&p.sav===true,crd:P&&p.crd===true,sp:P&&p.sp===true,dlv:P&&p.dlv===true}})
  .filter(u=>UID_OK(u.uid)&&u.role!=='manager'&&u.uid!==SY.uid).sort((a,b)=>(a.name||a.email).localeCompare(b.name||b.email,'he'))}
 catch(e){LG.err=e&&e.offline?e.message:'טעינת רשימת העובדים נכשלה'}
 finally{LG.b=0;try{if(cur().v==='piStf')rerender()}catch(e){}}}
V.piStf=()=>{const T=lgT();if(!lgOn())return{t:T,h:'<div class="empty">המסך הזה למנהל העסק בלבד, כשתוספת מדף, הזמנות, קו טלפוני או עלות מוצרי אפייה פעילה</div>'};
 if(!LG.L&&!LG.err&&!LG.b)lgLoad();
 const K=lgKeys(),row=u=>`<div class="card" style="padding:10px 12px;margin:0 0 8px"><b>${esc(u.name||u.email||u.uid)}</b>${u.active?'':' <span class="tag t4">מושבת</span>'}${u.email&&u.name?`<small style="display:block;color:var(--mut)"><bdi dir="ltr">${esc(u.email)}</bdi></small>`:''}`
  +K.map(([k,t])=>`<label class="cb" style="margin:6px 0 0"><input type="checkbox" data-c="piPrc" data-k="${k}" data-uid="${esc(u.uid)}"${u[k]?' checked':''}> ${t}</label>`).join('')+'</div>';
 const N=K.map(([k])=>k==='dlv'?'"שליח" – העובד רואה רק את ההזמנות שממתינות למשלוח (שם, כתובת, טלפון, בלי מחירים) ומסמן "הגיע".':k==='sp'?'"ספיישל פרינט" – העובד רואה לקוחות, חבילות ויתרות, ורושם הדפסות ומכירת חבילות. תיקון יתרה, ביטול, הגדרות ומייל – למנהל בלבד.':k==='sav'?'"רואה השוואת מחירים" – העובד רואה כמה כל עובד חסך לחנות בירידות מחיר, לפי חודש.':k==='crd'?'"רואה ממתין לזיכויים" – העובד רואה את הזיכויים שצריך לקבל מספקים ומסמן "התקבל זיכוי".':k==='hsA'?'"אישור חוסרים" – העובד מאשר, עורך ודוחה חוסרים שעובדים פתחו.':k==='hsD'?'"מכניס חוסרים ישירות" – חוסר שהעובד פותח נכנס מיד לרשימה, בלי אישור.':k==='prc'?'"עדכון מחירים ומלאי" – העובד רואה את "חשבוניות לתמחור", כולל עלות ומחיר סיטונאי של מוצרי החשבונית, ומעדכן מחירים ומלאי.':k==='bake'?'"עלות מוצרי אפייה" – העובד רואה ועורך פריטי קנייה, רכיבים ומוצרים, כולל עלויות ומחירי קנייה של חומרי האפייה (מחיקה – למנהל בלבד).':'"שלוחות הקו" – העובד רואה את המשבצת "שלוחות הקו" ושולח לשלוחות המתכונים, המבצעים והעדכונים (שעות, הודעת פתיחה והגדרות הקו – למנהל בלבד).').join(' ');
 return{t:T,s:'מי רואה מה',h:`<p class="note">${N} כל המתגים כבויים כברירת מחדל. שאר ההרשאות לא משתנות.</p>`
  +(LG.err?`<div class="card"><p>${esc(LG.err)}</p><button class="btn g" data-a="piLgRe">נסה שוב</button></div>`:LG.L?(LG.L.length?LG.L.map(row).join(''):'<div class="empty">אין עובדים</div>'):'<div class="empty">טוען…</div>')}};
ACT.piLgRe=()=>{LG.L=null;LG.err='';rerender()};
if(typeof CHG!=='undefined')CHG.piPrc=async el=>{const uid=el.dataset.uid,key=['yl','bake','hsA','hsD','sav','crd','sp','dlv'].includes(el.dataset.k)?el.dataset.k:'prc',u=(LG.L||[]).find(x=>x.uid===uid);if(!u||!lgOn()||!lgKeys().some(x=>x[0]===key))return;const on=!!el.checked,nm=u.name||u.email||'העובד';el.disabled=true;
 try{await fnc('setStaffPrc',{uid,on,key});u[key]=on;toast(on?'✓ '+nm+(key==='hsA'?' מאשר חוסרים של עובדים':key==='hsD'?' מכניס חוסרים בלי אישור':key==='yl'?' רואה את שלוחות הקו':key==='bake'?' רואה ועורך את עלות מוצרי האפייה':key==='sp'?' עובד עם ספיישל פרינט (לקוחות, חבילות והדפסות)':key==='sav'?' רואה את השוואת המחירים':key==='dlv'?' מסמן משלוחים שהגיעו':key==='crd'?' רואה את הממתין לזיכויים':' יכול לעדכן מחירים ומלאי'):'המתג כובה ל'+nm)}
 catch(e){el.checked=!on;toast(e&&e.offline?'אין חיבור לאינטרנט':(e&&e.message)||'השמירה נכשלה')}finally{el.disabled=false}};
const lgIt=()=>`<button class="opt" data-a="go" data-v="piStf" style="margin-top:8px"><span>${lgT()}<small>מתג לכל עובד: ${lgKeys().map(x=>x[1]).join(' · ')}</small></span>${ico('chev')}</button>`;
/* הכניסה: במסך העובדים של לארג' פעמי (V.sync של המנהל, legacy) */
{const o=V.sync;if(typeof o==='function')V.sync=function(){const r=o.apply(this,arguments);
 try{if(lgOn()&&!bzB()&&r&&typeof r.h==='string'){const m='<button class="btn grow" style="width:100%;margin-top:8px" data-a="syPull">',it=lgIt();
  if(r.h.includes(m))r.h=r.h.replace(m,()=>it+m)}}catch(e){}return r}}
/* ובמסך "עובדים" של עסק במבנה b (V.staff) – בראש המסך */
{const o=V.staff;if(typeof o==='function')V.staff=function(){const r=o.apply(this,arguments);
 try{if(lgOn()&&bzB()&&r&&typeof r.h==='string'&&!r.h.includes('data-v="piStf"'))r.h=lgIt()+r.h}catch(e){}return r}}
})();
