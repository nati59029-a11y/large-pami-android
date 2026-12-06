/* גיטי כסוכנת כללית – שלב 7 (פעולות בכרטיס, 3.12.2026). נטען מ-secretary.js (שורת טעינה בסוף הקובץ), אחרי ש-window.__sec קיים.
   1. ACTIONS – אותה רשימה סגורה בדיוק כמו בשרת (firebase/functions/lib/sec-agent-act.js; בדיקת תאומים tests/sec-agent-act.unit.test.js).
   2. כרטיס k:'act' בשיחה: "פתח טופס" פותח את הטופס הקיים של האפליקציה, ממולא (סכומים מאגורות – במחרוזת, בלי חישוב צף), ובעל העסק שומר
      בכפתור השמירה הקיים – אותו מסלול כמו ידנית. בקובץ הזה אין גישה ישירה ל-Firestore ואין מסלול כתיבה חדש (בדיקה סטטית).
      "שמירה הצליחה" מזוהה בעטיפה של פונקציות השמירה הקיימות (FRM.addsave / FRM.subnew – רשומה חדשה; saveCust / createOrder / ordDraft – הפונקציה
      הקיימת החזירה תשובה; עדכון מחיר – הקריאה החוזרת הקיימת של __oxEditP). רק אז נשלח secPrefs op:'actDone', והכרטיס מסומן "בוצע" ונעול.
      "בטל" או סגירת הטופס בלי שמירה – לא נשלח ולא נשמר כלום. טופס אחד לכל כרטיס; כרטיס שבוצע (גם במכשיר הזה בלבד – gactDone) לא נפתח שוב.
   3. "לבד" (החלטה 17, רק הוצאה/הכנסה): כרטיס auto:true מהשרת → op:'actAuto' (השרת בודק שוב ותופס בטרנזקציה) → הטופס הקיים נפתח, מתמלא ונשלח
      בכפתור "שמור" שלו (כל הבדיקות והשאלות הקיימות רצות). אם משהו חסר – הטופס נשאר פתוח להשלמה. "בטל רישום" פותח את פרטי הרשומה עם המחיקה הקיימת.
      (שלב 7ב: השרת כבר לא מסמן כרטיסים חדשים auto – המסלול הזה נשאר רק לכרטיסים ישנים, ופועל רק על תשובה מעשר הדקות האחרונות.)
   4. שלב 7ב (החלטה 21 – "לבד" עובד כל הזמן): כרטיס q:true = הרישום כבר נשמר בשרת בתור sec_actq. המכשיר קולט אותו לבד ל-S.tx, בלי לחיצה:
      actQ → בונה את הרשומה בדיוק כמו "שמור" ידני (detHtml של הטופס הקיים בטופס מנותק + CHG של השדות + readTx; אותן בדיקות חובה, כפילות ותשלום-ממתין
      כמו ב-FRM.addsave) → actClaim (תפיסה אטומית – מכשיר אחד) → S.tx.push במזהה הקבוע של הכרטיס + save() → actFin. מזהה שכבר ב-S.tx (או בפנקס gactQ) לא נוסף שוב.
      חסר פרט / כפילות / ספק לא מוכר → actMan, והכרטיס עובר ל"פתח טופס" (השלמה ידנית, actDone סוגר את התור). "בטל רישום": לא נקלט → actCancel בשרת;
      נקלט → פרטי הרשומה עם המחיקה הקיימת (txDlg). מתי: בפתיחה, בחזרה מרקע, אחרי תשובה של גיטי, במעבר מסך, ובזמן שהאפליקציה פתוחה כל 30 שניות –
      רק במכשיר שכבר ראה שגיטי-סוכנת דלוקה למשתמש (רמז מקומי lp-gactq). דגל כבוי ואין רמז – אין שום קריאה חדשה. */
(function(root){
'use strict';
/* ---------- 1. הרשימה הסגורה (תאום של השרת) ---------- */
function deepFreeze(o){if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.freeze(o);for(const k of Object.keys(o))deepFreeze(o[k])}return o}
const AG_MAX=50000000,PRICE_MAX=10000000;
const STR=(max,req)=>(req?{t:'str',max,req:true}:{t:'str',max});
const REF=(max,req)=>(req?{t:'ref',max,req:true}:{t:'ref',max});
const PAY=['cash','credit','transfer','check'];
const SCREENS=deepFreeze({
 ox:{label:'רשימת ההזמנות',need:'ord',feat:'orders',fields:{}},
 oxStock:{label:'מלאי',need:'ord',feat:'orders',fields:{}},
 ocList:{label:'לקוחות',need:'ord',feat:'orders',fields:{}},
});
const ACTIONS=deepFreeze({
 exp:{id:'exp',label:'רישום הוצאה',need:'expW',permType:'fin',money:true,screen:'add:exp',
  fields:{amt:{t:'agorot',req:true,min:-AG_MAX,max:AG_MAX,neg:'sup',nz:true},date:{t:'date'},sup:REF(60),cat:REF(60),inv:STR(30),desc:STR(80),note:STR(200),pay:{t:'enum',vals:PAY}}},
 inc:{id:'inc',label:'רישום הכנסה',need:'incW',permType:'fin',money:true,screen:'add:inc',
  fields:{amt:{t:'agorot',req:true,min:1,max:AG_MAX},date:{t:'date'},cat:REF(60),sub:REF(60),desc:STR(80),note:STR(200)}},
 sup:{id:'sup',label:'ספק חדש',need:'sup',money:false,screen:'add:sub',
  fields:{name:STR(60,true),cat:REF(60)}},
 cust:{id:'cust',label:'לקוח חדש',need:'ord',money:false,screen:'ocNew',feat:'orders',
  fields:{fn:STR(30),ln:STR(30),phone:STR(20,true),mail:STR(80),st:STR(80),city:STR(40)}},
 ordC:{id:'ordC',label:'הזמנת לקוח',need:'ord',money:false,screen:'oxNew',feat:'orders',
  fields:{fn:STR(30),ln:STR(30),phone:STR(20),q:STR(60),note:STR(200)}},
 ordS:{id:'ordS',label:'הזמנה מספק',need:'sup',permType:'ord',money:true,screen:'trOrd',
  fields:{sup:REF(60,true)}},
 prc:{id:'prc',label:'עדכון מחיר מוצר',need:'prc',money:true,screen:'oxEditP',feat:'orders',
  fields:{prod:REF(60,true),price:{t:'agorot',req:true,min:0,max:PRICE_MAX}}},
 open:{id:'open',label:'פתיחת מסך',need:null,money:false,screen:'open',
  fields:{scr:{t:'enum',req:true,vals:Object.keys(SCREENS)}}},
});
/* אגורות → "120" / "120.50" / "-35.10" – מחרוזת, בלי צף */
function agStr(ag){if(!Number.isSafeInteger(ag))return '';const a=Math.abs(ag),w=Math.floor(a/100),c=a%100;return (ag<0?'-':'')+w+(c?'.'+String(c).padStart(2,'0'):'')}
const FL={amt:'סכום',date:'תאריך',sup:'ספק',cat:'קטגוריה',sub:'תת-קטגוריה',inv:'חשבונית',desc:'תיאור',note:'הערה',pay:'תשלום',name:'שם',fn:'שם פרטי',ln:'שם משפחה',phone:'טלפון',mail:'מייל',st:'רחוב',city:'עיר',q:'מוצר',prod:'מוצר',price:'מחיר',scr:'מסך'};
const PAYL={cash:'מזומן',credit:'אשראי',transfer:'העברה',check:'צ\'ק'};
const PAYM={cash:'מזומן',credit:'אשראי',transfer:'העברה',check:'צ׳ק'};/* הערכים של METHODS בטופס */
function showOf(def,f){return Object.keys(def.fields).filter(k=>f[k]!==undefined).map(k=>{const s=def.fields[k];const v=s.t==='agorot'?'₪'+agStr(f[k]):k==='pay'?PAYL[f[k]]:k==='scr'?(SCREENS[f[k]]||{}).label:f[k];return [FL[k]||k,String(v)]})}
root.__secActDef={ACTIONS,SCREENS,agStr,showOf};

if(typeof ACT==='undefined')return;
const X=root.__sec;if(!X)return;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(typeof SY!=='undefined'&&SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return root.fnCall(n,d)};
const re=()=>{try{if(cur().v==='sec'&&!(typeof typing==='function'&&typing()))rerender()}catch(e){}};
const msg=e=>e&&e.message||'הפעולה נכשלה. נסו שוב.';
const norm=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
const Q=root.__secActS={no:{},busy:{},auto:{},open:null,watch:null,aq:[],arun:null,self:{},sync:{},inf:{},saving:null};
/* תיקון סבב 1: מזהה המכשיר – אותו מפתח ואותו פורמט כמו ב-secretary.js (lp-secdev). נשמר בתפיסה של "לבד" (adev) */
const dev=()=>{const k='lp-secdev';let v='';try{v=localStorage.getItem(k)||''}catch(e){}if(!/^[A-Za-z0-9_-]{6,64}$/.test(v)){const b=new Uint8Array(10);try{crypto.getRandomValues(b)}catch(e){for(let i=0;i<10;i++)b[i]=Math.random()*256|0}v='d'+[...b].map(x=>x.toString(16).padStart(2,'0')).join('');try{localStorage.setItem(k,v)}catch(e){}}return v};
const sheetA=()=>typeof A!=='undefined'?A:null;
const dlgOpen=()=>{const d=document.getElementById('dlg');return !!(d&&d.open)};
/* סוף טיפול בכרטיס (נשמר / בוטל / נסגר בלי שמירה): מנקים את המצב ומשחררים את התור של "לבד" */
function endOpen(id){if(Q.open&&(!id||Q.open.id===id))Q.open=null;if(Q.watch&&(!id||Q.watch.id===id))Q.watch=null;if(Q.arun&&(!id||Q.arun===id)){Q.arun=null;setTimeout(pump,400)}}
/* "לבד" נעצר במכשיר הזה לפני שמירה → כרטיס רגיל (בלי אזהרת "מכשיר אחר" – ידוע שלא נשמר כאן) */
function toManual(id,why){allAct(id).forEach(x=>{x.auto=false});Q.self[id]=1;if(Q.open&&Q.open.id===id)Q.open.auto=false;if(why)toast(why);re()}
const DK='gactDone';
const doneL=()=>{try{return JSON.parse(localStorage.getItem(DK)||'{}')||{}}catch(e){return {}}};
const doneSet=(id,tid)=>{try{const m=doneL();m[id]={tid:tid||'',t:Date.now()};const k=Object.keys(m).sort((a,b)=>m[b].t-m[a].t).slice(0,200),o={};k.forEach(x=>o[x]=m[x]);localStorage.setItem(DK,JSON.stringify(o))}catch(e){}};
const allAct=id=>(X.msgs||[]).concat(X.pc&&X.pc.L||[]).flatMap(m=>m.cards||[]).filter(c=>c&&c.k==='act'&&c.id===id);
const msgOf=mid=>(X.msgs||[]).find(m=>m&&m.id===mid);
/* שלב 8ב: אצל עובד (isW) – מה שהמסלול שלו אומר על הפעולה: { open } – פותח את המסך של העובד; { no } – אין לו מסלול (הסבר); null – כמו אצל מנהל */
/* תיקון 8ב סבב 1, ליקוי 1: כשל סגור – אצל עובד, אם המסלול שלו (__secActW) חסר / זורק / לא החזיר מסך, exp / inc / sup / ordS חסומות עם הסבר. אף פעם לא finOpen / supOpen אצל עובד */
const EW_IDS=['exp','inc','sup','ordS'];
const empW=def=>{let w=false;try{w=typeof isW==='function'&&!!isW()}catch(e){}if(!w||!def)return null;
 const fin=EW_IDS.includes(def.id);let r=null;try{const A=root.__secActW;r=A&&typeof A.of==='function'?A.of(def):null}catch(e){r=null}
 if(!fin)return r&&typeof r==='object'?r:null;
 if(r&&typeof r==='object'&&(typeof r.open==='function'||(typeof r.no==='string'&&r.no)))return r;
 return {no:'המסך של העובד לפעולה הזו לא נטען. אפשר לעשות אותה במסך הרגיל של האפליקציה, או לסגור ולפתוח את האפליקציה.'}};
const permOk=def=>{const need=def.need;try{return !need||typeof wp!=='function'||wp(need)}catch(e){return true}};
const featOk=def=>{try{return !def.feat||typeof bzF!=='function'||bzF(def.feat)}catch(e){return true}};

/* ---------- 2. הכרטיס ---------- */
function cardH(c,mid){const def=ACTIONS[c.a];if(!def||!c.f||typeof c.f!=='object')return '';
 const id=esc(c.id||''),m=esc(mid||''),loc=doneL()[c.id];
 const rows=showOf(def,c.f).map(([l,v])=>`<div><small class="note">${esc(l)}:</small> ${esc(v)}</div>`).join('');
 const sh=def.id==='open'?'':rows;
 if(c.q===true&&!(c.ast==='ok'||loc))return qCardH(c,mid,def,sh);
 if(c.ast==='ok'||loc){const tid=c.atid||(loc&&loc.tid)||'';const und=(c.aok||c.ast==='cl')&&tid&&(def.id==='exp'||def.id==='inc');
  return `<div class="card secdone" style="margin:6px 0 0;padding:8px" data-card="${id}" data-st="ok"><b>${c.aok?'נרשם לבד ✓':'בוצע ✓'}</b> <small class="note">${esc(def.label)}</small>${sh}${und?`<div class="secrow"><button class="chip" style="min-height:44px" data-a="secActUndo" data-tid="${esc(tid)}">בטל רישום</button></div>`:''}${Q.sync[c.id]||(loc&&c.ast!=='ok')?`<p class="note" style="margin:4px 0">נשמר באפליקציה, אבל הסימון בשיחה עוד לא עודכן.</p><div class="secrow"><button class="chip" style="min-height:44px" data-a="secActSync" data-id="${id}" data-mid="${m}">נסה שוב לעדכן</button></div>`:''}</div>`}
 if(Q.no[c.id])return `<div class="card secdone" style="margin:6px 0 0;padding:8px" data-card="${id}" data-st="no"><b>בוטל</b> <small class="note">${esc(def.label)} – לא נשמר כלום.</small></div>`;
 if(c.auto===true&&!c.ast){autoKick(c,mid);return `<div class="card" style="margin:6px 0 0;padding:8px" data-card="${id}"><b>${esc(def.label)} – ${Q.arun===c.id?'נרשם לבד לפי ההרשאה שלך…':'ממתין לרישום לבד (אחד אחרי השני)…'}</b>${sh}<p class="note" style="margin:4px 0">הטופס הקיים ייפתח וישמר. אם חסר פרט – הרישום לבד מתבטל והכרטיס עובר לאישור שלך.</p></div>`}
 const lbl0=def.id==='open'?'פתח את המסך':def.id==='ordS'?'הכן טיוטת הזמנה':'פתח טופס';
 const W=empW(def);/* שלב 8ב: עובד – המסלול שלו (www/sec-agent-staff.js: window.__secActW) */
 const lbl=W&&W.lbl?W.lbl:lbl0;
 const why=W&&W.no?W.no:!featOk(def)?'התוספת לא פעילה בעסק.':!permOk(def)?'אין לך הרשאה לפעולה הזו באפליקציה.':'';
 return `<div class="card" style="margin:6px 0 0;padding:8px" data-card="${id}"><b>${esc(def.label)}${def.id==='open'?': '+esc((SCREENS[c.f.scr]||{}).label||''):''}?</b>${sh}
 <p class="note" style="margin:4px 0">${why?esc(why):W&&W.note?esc(W.note):def.id==='open'?'המסך ייפתח.':def.id==='ordS'?'תיווצר טיוטה במרכז האישורים – באישור שלך נפתחת משימה. שום דבר לא נשלח לספק.':'הטופס הקיים ייפתח ממולא. אפשר לשנות כל שדה; נשמר רק כשלוחצים "שמור".'}${c.ast==='cl'?(Q.self[c.id]?' (הרישום לבד נעצר – לא נשמר כלום. אפשר להשלים בטופס.)':' <b>בטיפול במכשיר אחר / ייתכן שכבר נרשם.</b> בדקו ברשימת ההוצאות וההכנסות לפני שפותחים טופס.'):''}</p>
 <div class="secrow"><button class="chip" style="min-height:44px" data-a="secActGo" data-id="${id}" data-mid="${m}"${Q.busy[c.id]||why?' disabled':''}>${lbl}</button><button class="chip" style="min-height:44px" data-a="secActNo" data-id="${id}"${Q.busy[c.id]?' disabled':''}>בטל</button></div></div>`}
root.__secAct={cardH};

/* סימון "בוצע": קודם במכשיר (כדי שלא ייפתח שוב גם אם אין רשת), ואז בשרת */
async function done(id,mid,tid,P){P=P||(Q.open&&Q.open.id===id?Q.open:null);const au=!!(P&&P.auto);doneSet(id,tid);allAct(id).forEach(c=>{c.ast='ok';if(au)c.aok=true;if(tid)c.atid=tid});Q.busy[id]=0;endOpen(id);re();
 return sync(id,mid,tid,!au)}
/* תיקון סבב 1: כישלון בסימון בשרת לא נבלע – הודעה, ניסיון חוזר אחד אוטומטי וכפתור "נסה שוב לעדכן" בכרטיס */
async function sync(id,mid,tid,man,again){try{await fnCall('secPrefs',{op:'actDone',mid,id,...(tid?{tid}:{}),...(man?{man:true}:{})});delete Q.sync[id];allAct(id).forEach(c=>{c.ast='ok'});re();return true}
 catch(e){Q.sync[id]={mid,tid:tid||'',man:!!man};re();if(!again){toast('נשמר באפליקציה, אבל הסימון בשיחה לא עודכן (בעיית חיבור?). ננסה שוב.');setTimeout(()=>{if(Q.sync[id])sync(id,mid,tid,man,1)},8000)}else toast('הסימון בשיחה עדיין לא עודכן – אפשר ללחוץ "נסה שוב לעדכן" בכרטיס.');return false}}
ACT.secActSync=el=>{const id=el.dataset.id,mid=el.dataset.mid;if(!id||!mid)return;const s=Q.sync[id]||{tid:(doneL()[id]||{}).tid||'',man:true};sync(id,mid,s.tid,s.man,1)};
ACT.secActNo=el=>{const id=el.dataset.id;if(!id||Q.busy[id])return;Q.no[id]=1;endOpen(id);re()};
ACT.secActUndo=el=>{const tid=el.dataset.tid;const t=typeof S!=='undefined'&&S&&Array.isArray(S.tx)?S.tx.find(x=>x.id===tid):null;if(!t)return toast('הרישום לא נמצא במכשיר הזה (נרשם במכשיר אחר או כבר נמחק).');try{txDlg(tid)}catch(e){toast(msg(e))}};
ACT.secActGo=async el=>{const id=el.dataset.id,mid=el.dataset.mid;if(!id||!mid)return;const c=allAct(id)[0];if(!c||Q.busy[id])return;
 const loc=doneL()[id];if(c.ast==='ok'||loc){if(loc&&c.ast!=='ok')sync(id,mid,loc.tid,true,1);return}
 /* תיקון סבב 1: כרטיס שנתפס לרישום לבד ולא הושלם (מכשיר אחר / אפליקציה שנסגרה באמצע) – רק אחרי אישור */
 if(c.ast==='cl'&&!Q.self[id])return ask('הכרטיס בטיפול במכשיר אחר / ייתכן שכבר נרשם. בדקו ברשימת ההוצאות וההכנסות. לפתוח בכל זאת את הטופס?',()=>openFor(c,mid,false),'כן, פתח טופס');
 openFor(c,mid,false)};

/* ---------- פתיחת הטופס הקיים ---------- */
const fire=el=>{try{el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}catch(e){}};
function setV(f,n,v){if(!f||v===undefined||v===null||v==='')return false;const el=f.elements&&f.elements[n];if(!el||el.type==='hidden'||el.readOnly)return false;el.value=String(v);fire(el);return true}
const wait=async(fn,ms)=>{for(let i=0;i<(ms||5000)/100;i++){const r=fn();if(r)return r;await new Promise(z=>setTimeout(z,100))}return null};
async function openFor(c,mid,auto){const def=ACTIONS[c.a];if(!def)return;
 const W=empW(def);if(W&&W.no)return toast(W.no);
 if(!featOk(def))return toast('התוספת לא פעילה בעסק');if(!permOk(def))return toast('אין לך הרשאה לפעולה הזו באפליקציה');
 Q.open={id:c.id,mid,a:c.a,f:c.f,auto:!!auto,filled:0,A:null,until:Date.now()+30*60000};Q.watch=null;
 /* שלב 8ב: עובד – הוצאה / הכנסה במסלול של העובד (טופס ההוצאה שלו / סגירת קופה). "בוצע" רק אחרי שליחה מוצלחת שם */
 if(W&&W.open){try{return W.open(def,c,{done:tid=>done(c.id,mid,tid||''),end:()=>endOpen(c.id)})}catch(e){endOpen(c.id);return toast(msg(e))}}
 try{
  if(def.id==='exp'||def.id==='inc')return finOpen(def.id,c.f);
  if(def.id==='sup')return supOpen(c.f);
  if(def.id==='cust'){Q.watch={id:c.id,mid,fn:'saveCust',dlg:1,until:Date.now()+30*60000};await ACT.ocNew();const f=await wait(()=>document.querySelector('#dlg form[data-f=ocF]'));if(!f)return;['fn','ln','phone','mail','st','city'].forEach(k=>setV(f,k,c.f[k]));return}
  if(def.id==='ordC'){Q.watch={id:c.id,mid,fn:'createOrder',until:Date.now()+60*60000};go('oxNew');const ok=await wait(()=>document.querySelector('[data-i=oxD][data-k=phone]'));if(!ok)return;
   ['fn','ln','phone','note'].forEach(k=>{const el=document.querySelector(`[data-i=oxD][data-k=${k}]`);if(el&&c.f[k]){el.value=c.f[k];fire(el)}});
   if(c.f.q){const q=document.querySelector('[data-i=oxD][data-k=q],input[data-k=q]');if(q){q.value=c.f.q;fire(q)}}return}
  if(def.id==='ordS')return ordSOpen(c,mid);
  if(def.id==='prc')return prcOpen(c,mid);
  if(def.id==='open'){const s=SCREENS[c.f.scr];if(!s)return endOpen(c.id);go(c.f.scr);return done(c.id,mid,'')}
 }catch(e){endOpen(c.id);toast(msg(e))}}
/* הוצאה / הכנסה: האשף הקיים (openAdd). ספק / קטגוריה – רק התאמה מדויקת לקיים; אחרת בעל העסק בוחר (לא נוצר ספק חדש) */
function finOpen(type,f){let o={type},miss='';const P=Q.open;
 if(type==='exp'&&f.sup){const L=S.subs.filter(x=>!x.off&&norm(x.name)===norm(f.sup)&&cat(x.cat)&&cat(x.cat).kind==='exp');if(L.length===1)o={type,cat:L[0].cat,sub:L[0].id,pre:true};else miss='הספק "'+f.sup+'" לא נמצא בדיוק – בחרו ספק';}
 if(!o.sub&&f.cat){const L=catsOf(type).filter(x=>norm(x.name)===norm(f.cat));if(L.length===1){o={type,cat:L[0].id};if(f.sub){const s=subsOf(L[0].id).filter(x=>norm(x.name)===norm(f.sub));if(s.length===1)Object.assign(o,{sub:s[0].id,pre:true})}}else if(!miss)miss='הקטגוריה "'+f.cat+'" לא נמצאה – בחרו קטגוריה'}
 /* תיקון סבב 1: "לבד" רק כשהכרטיס מוביל ישר לטופס הפרטים (ספק / קטגוריה מדויקים). חסר פרט → לא נפתח כלום, הכרטיס עובר לאישור */
 const det=!!(o.sub||(o.cat&&cat(o.cat)&&cat(o.cat).beh==='free'));
 if(P&&P.auto&&(miss||!det)){endOpen(P.id);toManual(P.id,(miss||'חסר ספק או קטגוריה')+' – הרישום לבד בוטל. אפשר לפתוח את הטופס מהכרטיס.');return}
 openAdd(o);if(P&&Q.open===P)P.A=sheetA();if(miss)toast(miss);fillDet()}
function supOpen(f){const L=catsOf('exp').filter(x=>x.beh==='sup'),m=f.cat?L.filter(x=>norm(x.name)===norm(f.cat)):[],c=m.length===1?m[0]:L.length===1?L[0]:null;
 if(!c){openAdd({type:'exp'});toast('בחרו קטגוריית ספקים, ואז "ספק חדש"');return}
 openAdd({type:'exp',cat:c.id});const P=Q.open;if(P&&P.a==='sup')P.A=sheetA();if(A&&A.step!=='sub'){A.step='sub';sheetDraw()}else fillDet()}
/* תיקון סבב 1: ממלאים רק את הטופס שנפתח מהכרטיס (אותו אובייקט A של openAdd), פעם אחת, ובזמן מוגבל. טופס שנפתח אחר כך ידנית – ריק */
function fillDet(){const P=Q.open;if(!P||typeof A==='undefined'||!A||A.edit)return;if(Date.now()>P.until)return endOpen(P.id);if(!P.A||A!==P.A||P.filled)return;const s=document.querySelector('#sheet');if(!s)return;
 if(P.a==='sup'){const f=s.querySelector('form[data-f=subnew]');if(f&&!f.dataset.gact){f.dataset.gact=P.id;setV(f,'name',P.f.name);P.filled=1}return}
 if(A.step!=='det'||A.type!==P.a)return;const f=s.querySelector('form[data-f=addsave]');if(!f||f.dataset.gact)return;f.dataset.gact=P.id;
 setV(f,'amt',agStr(P.f.amt));if(P.f.date)setV(f,'date',P.f.date);setV(f,'inv',P.f.inv);setV(f,'desc',P.f.desc);setV(f,'note',P.f.note);
 if(P.f.pay&&f.elements.paynow){const pn=f.elements.paynow;pn.checked=true;fire(pn);const r=[...f.querySelectorAll('input[name=m]')].find(x=>x.value===PAYM[P.f.pay]);if(r){r.checked=true;fire(r)}}
 P.filled=1;
 /* שליחה אוטומטית – רק כאן, מיד אחרי המילוי מהכרטיס. אם הטופס לא נשמר (שדה חסר, שאלת כפילות וכו') – "לבד" מתבטל והטופס נשאר לבעל העסק */
 if(P.auto){const b=f.querySelector('button[name=go][value=done]');setTimeout(()=>{if(Q.open!==P||!P.auto)return;if(!f.isConnected||sheetA()!==P.A){endOpen(P.id);return toManual(P.id,'')}
  try{if(f.requestSubmit)f.requestSubmit(b);else b.click()}catch(e){}
  if(Q.open===P&&!doneL()[P.id])toManual(P.id,'הרישום לבד לא הושלם – השלימו את הטופס ושמרו בעצמכם, או סגרו.')},250)}}
/* עטיפות של הפונקציות הקיימות – רק מזהות "נשמר"; לא משנות את השמירה */
{const sd=root.sheetDraw;if(typeof sd==='function')root.sheetDraw=function(){const r=sd.apply(this,arguments);try{if(Q.open)fillDet()}catch(e){}return r}}
/* תיקון סבב 1: סגירת הטופס של הכרטיס בלי שמירה – המצב מתנקה ("לבד" שנעצר → כרטיס רגיל) */
{const sc=root.sheetClose;if(typeof sc==='function')root.sheetClose=function(){const P=Q.open,a0=sheetA();const r=sc.apply(this,arguments);
 try{if(P&&P.A&&a0===P.A&&Q.saving!==P&&!doneL()[P.id]){const au=P.auto;endOpen(P.id);if(au)toManual(P.id,'')}}catch(e){}return r}}
/* חלון (#dlg) של כרטיס – לקוח חדש / מחיר מוצר – נסגר בלי שמירה: מנקים (אם קריאת שמירה עוד בדרך – אחרי שהיא חוזרת) */
{const d=document.getElementById('dlg');if(d)d.addEventListener('close',()=>{setTimeout(()=>{try{if(d.open)return;const W=Q.watch,P=Q.open;
 if(W&&W.dlg){if(Q.inf[W.fn])W.closed=1;else endOpen(W.id)}else if(P&&P.a==='prc')endOpen(P.id)}catch(e){}},0)})}
if(typeof FRM!=='undefined'){
 const oa=FRM.addsave;if(typeof oa==='function')FRM.addsave=(form,ev)=>{const P=Q.open,gid=form&&form.dataset&&form.dataset.gact,n=S.tx.length,mine=!!(P&&gid===P.id);if(mine)Q.saving=P;let r;try{r=oa(form,ev)}finally{if(mine)Q.saving=null}
  try{if(mine){if(S.tx.length>n){const t=S.tx[S.tx.length-1];done(P.id,P.mid,t&&t.id||'',P)}else if(Q.open===P&&sheetA()!==P.A){const au=P.auto;endOpen(P.id);if(au)toManual(P.id,'')}}}catch(e){}return r};
 const os=FRM.subnew;if(typeof os==='function')FRM.subnew=(form,ev)=>{const P=Q.open,gid=form&&form.dataset&&form.dataset.gact,nm=form&&form.elements&&form.elements.name?String(form.elements.name.value||'').trim():'';const r=os(form,ev);
  try{if(P&&P.a==='sup'&&gid===P.id&&A&&A.sub){const sb=subById(A.sub);if(sb&&sb.name===nm)done(P.id,P.mid,sb.id)}}catch(e){}return r};
}
/* הפונקציות הקיימות בשרת (saveCust / createOrder / ordDraft) – "נשמר" רק כשהן החזירו תשובה תקינה, בזמן שטופס של כרטיס פתוח */
{const fc=root.fnCall;if(typeof fc==='function')root.fnCall=async function(n,d){Q.inf[n]=(Q.inf[n]||0)+1;let r;try{r=await fc.apply(this,arguments)}finally{Q.inf[n]--}
 try{const W=Q.watch;if(W&&Date.now()<W.until&&r&&(n===W.fn&&(!W.op||(d&&d.op===W.op))&&(!W.sup||(d&&norm(d.sup)===norm(W.sup)))))done(W.id,W.mid,typeof r.id==='string'?r.id.slice(0,40).replace(/[^A-Za-z0-9_-]/g,''):'');
  else if(W&&W.closed&&n===W.fn&&!Q.inf[n])endOpen(W.id)}catch(e){}return r}}
/* הזמנה מספק: אותו כפתור "הכן הזמנה" של לשונית הניתוחים (secPrefs op:'ordDraft' – הרשאה "הזמנה מספק", "עצור הכל" וכפילות נבדקים בשרת) */
function ordSOpen(c,mid){const TR=root.SecTrend;let fin=null,L=[];try{fin=typeof root.secFin==='function'?root.secFin({}):null;L=fin&&TR?TR.orderTips(fin,{today:today(),all:true}):[]}catch(e){}
 const x=L.filter(t=>norm(t.name)===norm(c.f.sup));endOpen(c.id);
 if(x.length!==1)return toast('אין מספיק היסטוריית חשבוניות מהספק "'+c.f.sup+'" במכשיר הזה כדי להכין טיוטה. אפשר לראות הצעות בלשונית "ניתוחים".');
 Q.watch={id:c.id,mid,fn:'secPrefs',op:'ordDraft',sup:x[0].name,until:Date.now()+5*60000};
 ACT.trOrd({dataset:{n:x[0].name,l:x[0].lastDate,e:String(x[0].every)}})}
/* עדכון מחיר: טופס המוצר הקיים (__oxEditP), והקריאה החוזרת שלו אחרי שמירה מוצלחת */
async function prcOpen(c,mid){if(typeof root.__oxEditP!=='function'){endOpen(c.id);return toast('מסך המוצרים לא זמין')}
 if(!(root.__ox&&root.__ox.P)&&typeof root.__oxLoadAll==='function')await root.__oxLoadAll();
 const L=((root.__ox&&root.__ox.P)||[]).filter(p=>p&&p.on!==false&&norm(p.name)===norm(c.f.prod));
 if(L.length!==1){endOpen(c.id);return toast(L.length?'נמצאו כמה מוצרים בשם "'+c.f.prod+'" – פתחו את המוצר במסך המלאי':'המוצר "'+c.f.prod+'" לא נמצא')}
 const ok=await root.__oxEditP(L[0].id,(pid)=>{if(!doneL()[c.id])done(c.id,mid,String(pid||'').slice(0,40).replace(/[^A-Za-z0-9_-]/g,''))});/* הקריאה החוזרת שייכת רק לעריכה הזו */
 if(!ok)return endOpen(c.id);const f=await wait(()=>document.querySelector('#dlg form[data-f=oxPF]'));if(f)setV(f,'price',agStr(c.f.price))}

/* ---------- 3. "לבד" ---------- */
/* תיקון סבב 1: תור – כרטיס "לבד" אחד בכל פעם; הבא מתחיל רק אחרי שהקודם נשמר / בוטל / נסגר, וכשאין טופס או חלון פתוחים */
function autoKick(c,mid){if(Q.auto[c.id])return;const m=msgOf(mid);if(!m||!(Date.now()-(m.t||0)<10*60000))return;/* רק תשובה שהגיעה עכשיו – לא היסטוריה */
 Q.auto[c.id]=1;Q.aq.push({c,mid});setTimeout(pump,300)}
function pump(){if(Q.arun)return;if(!Q.aq.length)return;
 if((Q.open&&Date.now()<Q.open.until)||sheetA()||dlgOpen())return void setTimeout(pump,1500);
 const n=Q.aq.shift(),m=msgOf(n.mid);
 if(!m||!(Date.now()-(m.t||0)<10*60000)||n.c.auto!==true||n.c.ast){if(n.c.auto===true&&!n.c.ast)toManual(n.c.id,'');return pump()}
 Q.arun=n.c.id;re();kick(n.c,n.mid)}
async function kick(c,mid){let r=null;try{r=await fnCall('secPrefs',{op:'actAuto',mid,id:c.id,dev:dev()})}catch(e){r=null}
 if(!r||r.auto!==true){allAct(c.id).forEach(x=>{x.auto=false;if(r&&r.taken)x.ast='cl';if(r&&r.already)x.ast='ok'});
  if(r&&r.taken){if(r.mine)Q.self[c.id]=0;toast('הכרטיס בטיפול במכשיר אחר / ייתכן שכבר נרשם – לא נרשם שוב.')}else if(!r)toast('הרישום לבד לא הופעל – אפשר לפתוח את הטופס מהכרטיס.');
  Q.arun=null;re();setTimeout(pump,400);return}
 allAct(c.id).forEach(x=>{x.ast='cl'});openFor(c,mid,true);if(!Q.open||Q.open.id!==c.id){endOpen(c.id);if(!doneL()[c.id]&&!Q.self[c.id])toManual(c.id,'')}}

/* ---------- 4. שלב 7ב: "לבד" בתור בענן – קליטה אוטומטית ל-S.tx ---------- */
const GQ=root.__secActQ={st:{},b:0,at:-1e9,again:0,busy:{},ms:30000,tm:0,v:'',may:null,pg:0,tried:{},cf:{}};
const mono=()=>{try{return performance.now()}catch(e){return Date.now()}};/* שעון מונוטוני להשהיות – לא מושפע משינוי שעון במכשיר */
const sy=()=>typeof SY!=='undefined'&&SY?SY:{};
const GQK=()=>'lp-gactq:'+(sy().bizId||'')+'|'+(sy().uid||'');
function gqHint(v){try{if(v===undefined)return localStorage.getItem(GQK())==='1';if(v)localStorage.setItem(GQK(),'1');else localStorage.removeItem(GQK())}catch(e){}return false}
/* פנקס מקומי: רישומים שנקלטו במכשיר הזה (גם אם הרשומה נמחקה אחר כך – לא נקלטת שוב). תיקון סבב 1: מפתח לפי עסק ומשתמש; המפתח הקודם (gactQ) עדיין נקרא ולא נמחק */
const GL0='gactQ',GLK=()=>'gactQ:'+(sy().bizId||'')+'|'+(sy().uid||'');
const gqRd=k=>{try{return JSON.parse(localStorage.getItem(k)||'{}')||{}}catch(e){return {}}};
const gqLed=()=>Object.assign({},gqRd(GL0),gqRd(GLK()));
const gqLedSet=id=>{try{const m=gqRd(GLK());m[id]=Date.now();const k=Object.keys(m).sort((a,b)=>m[b]-m[a]).slice(0,300),o={};k.forEach(x=>o[x]=m[x]);localStorage.setItem(GLK(),JSON.stringify(o))}catch(e){}};
/* תיקון סבב 1, ליקוי 6: סוג המכשיר – and (אפליקציית Android) / web. מחשב / דפדפן לא קולט כשלמנהל יש Android פעיל (השרת מחליט: may) */
const GK=()=>{try{return typeof isNat==='function'&&isNat()?'and':'web'}catch(e){return 'web'}};
const hasTx=id=>typeof S!=='undefined'&&S&&Array.isArray(S.tx)&&S.tx.some(t=>t&&t.id===id);
const gqOk=()=>{try{const b=sy().biz;return typeof S!=='undefined'&&!!S&&Array.isArray(S.tx)&&!!sy().uid&&typeof isA==='function'&&isA()&&!(typeof isW==='function'&&isW())&&!!(b&&b.features&&b.features.secretary===true)&&(typeof bzF!=='function'||bzF('secretary'))}catch(e){return false}};
const QWHY={sup:'הספק לא נמצא בדיוק באפליקציה',cat:'הקטגוריה לא נמצאה או שחסר ספק',req:'חסר פרט חובה בטופס (למשל מספר חשבונית או סניף)',form:'הטופס הקיים לא אישר את הפרטים',dup:'נראה שהרישום כבר קיים',aw:'יש תשלום שממתין לחשבונית מהספק הזה',act:'פעולה לא מוכרת',credit:'זיכוי (סכום שלילי) נרשם רק בטופס – כדי לבדוק התאמה לחשבונית',rel:'מכשיר אחר התחיל לקלוט את הרישום ולא סיים. בדקו ברשימה שם לפני שמשלימים, כדי שלא יירשם פעמיים',other:'חסר פרט'};
/* בניית הרשומה בדיוק כמו "שמור" בטופס הקיים (FRM.addsave), בלי להציג טופס. { t } | { err, why } | { wait } (טופס פתוח – מנסים שוב אחר כך) */
function gqBuild(x){const def=ACTIONS[x&&x.a],f=x&&x.f||{};
 if(!def||!['exp','inc'].includes(def.id)||!Number.isSafeInteger(f.amt))return {err:1,why:'act'};
 if(f.amt<0)return {err:1,why:'credit'};/* תיקון סבב 1 (הערה 3): זיכוי עובר בטופס – שם רצה התאמת הזיכוי לחשבונית (crChk) */
 if(typeof readTx!=='function'||typeof detHtml!=='function'||typeof fd!=='function')return {err:1,why:'form'};
 if(sheetA()||dlgOpen())return {wait:1};
 const type=def.id;let c=null,sub=null;
 /* ספק / קטגוריה – רק התאמה מדויקת לקיים (כמו finOpen). לא נוצר ספק או קטגוריה */
 if(type==='exp'&&f.sup){const L=S.subs.filter(z=>!z.off&&norm(z.name)===norm(f.sup)&&cat(z.cat)&&cat(z.cat).kind==='exp');if(L.length!==1)return {err:1,why:'sup'};c=cat(L[0].cat);sub=L[0].id}
 else if(f.cat){const L=catsOf(type).filter(z=>norm(z.name)===norm(f.cat));if(L.length!==1)return {err:1,why:'cat'};c=L[0];if(f.sub){const s2=subsOf(c.id).filter(z=>norm(z.name)===norm(f.sub));if(s2.length!==1)return {err:1,why:'cat'};sub=s2[0].id}}
 if(!c||c.kind!==type||(!sub&&c.beh!=='free'))return {err:1,why:'cat'};
 if(c.beh==='emp')return {err:1,why:'form'};/* משכורת – רק בטופס (חודש משכורת, אמצעי תשלום, תלושים) */
 const form=document.createElement('form');form.dataset.f='addsave';
 try{A={step:'det',type,cat:c.id,sub};form.innerHTML=detHtml(c,null)}catch(e){return {err:1,why:'form'}}finally{A=null}
 /* מילוי כמו בטופס: ערך + פעולת השינוי הקיימת של השדה (CHG – למשל תאריך מעדכן את חודש התשלום) */
 const chg=el=>{try{const k=el.dataset&&el.dataset.c;if(k&&typeof CHG!=='undefined'&&typeof CHG[k]==='function')CHG[k](el)}catch(e){}};
 const put=(n,v)=>{if(v===undefined||v===null||v==='')return;const el=form.elements[n];if(!el||el.type==='hidden'||el.readOnly||el.length)return;el.value=String(v);chg(el)};
 put('amt',agStr(f.amt));put('date',f.date);put('inv',f.inv);put('desc',f.desc);put('note',f.note);
 if(f.pay&&form.elements.paynow){const pn=form.elements.paynow;pn.checked=true;chg(pn);const r=[...form.querySelectorAll('input[name=m]')].find(z=>z.value===PAYM[f.pay]);if(r){r.checked=true;chg(r)}}
 if(!form.checkValidity())return {err:1,why:'req'};/* שדה חובה ריק – כמו שהדפדפן חוסם "שמור" */
 const r=readTx(fd(form),c,sub,null);
 if(!r||r.errs||!r.t||r.ccl||r.t.x)return {err:1,why:'form'};
 if(r.t.kind==='credit')return {err:1,why:'credit'};
 if(c.kind==='exp'){let mm=[];try{mm=dupMsg(dupOf(dupT(r.t)))}catch(e){}if(mm&&mm.length)return {err:1,why:'dup'}}
 if((c.beh==='sup'||c.beh==='fixed')&&r.t.kind==='inv'&&!r.t.dn&&!(r.t.pays||[]).length&&r.t.sub&&typeof awFor==='function'&&awFor(r.t.sub).length)return {err:1,why:'aw'};
 r.t.id=x.id;/* המזהה הקבוע של הכרטיס – אותו רישום לא נכנס פעמיים */
 return {t:r.t}}
const gqSet=(id,o)=>{GQ.st[id]=Object.assign({},GQ.st[id]||{id},o)};
async function gqFin(id){try{await fnCall('secPrefs',{op:'actFin',id,dev:dev(),tid:id});gqSet(id,{st:'ok',mine:true,tid:id});return true}catch(e){return false}}
async function gqMan(id,why){if(GQ.may!==true)return;/* רק המכשיר שקולט (הערה 4) */try{await fnCall('secPrefs',{op:'actMan',id,dev:dev(),why})}catch(e){}gqSet(id,{st:'man',why});allAct(id).forEach(c=>{c.auto=false})}
/* רישום אחד: 'in' נקלט עכשיו | 'man' עבר להשלמה | '' לא עכשיו */
async function gqOne(x){const id=x.id;
 if(hasTx(id)||gqLed()[id]){await gqFin(id);return ''}
 /* תיקון סבב 2, ליקוי 1: תפיסה תקועה (24 שעות) של מכשיר אחר – המכשיר הקולט מבקש לשחרר. השרת מעביר ל"חסר פרט" עם אזהרה (rel) ולא קולטים לבד – אולי כבר נקלט שם */
 if(x.st==='cl'&&!x.mine){if(!x.stale||GQ.may!==true)return '';let c=null;try{c=await fnCall('secPrefs',{op:'actClaim',id,dev:dev(),k:GK()})}catch(e){return ''}
  if(c&&c.st){gqSet(id,{st:c.st,why:c.why||'',stale:false});allAct(id).forEach(k=>{k.auto=false});return c.st==='man'?'man':''}return ''}
 if(GQ.may!==true)return '';/* ליקוי 6: לא המכשיר שקולט – לא נוגעים */
 const b=gqBuild(x);if(b.wait)return '';if(b.err){await gqMan(id,b.why);return 'man'}
 let c=null;try{c=await fnCall('secPrefs',{op:'actClaim',id,dev:dev(),k:GK()})}catch(e){return ''}
 if(!c||c.claimed!==true){if(c&&c.home){GQ.may=false;return ''}if(c&&c.already)gqSet(id,{st:'ok',mine:!!c.mine});else if(c&&c.taken)gqSet(id,{st:'cl',mine:false});else if(c&&c.st)gqSet(id,{st:c.st,why:c.why||''});return c&&c.why==='rel'?'man':''}
 if(hasTx(id)||gqLed()[id]){await gqFin(id);return ''}
 const b2=gqBuild(c.item||x);if(b2.wait)return '';/* נתפס כאן – יושלם בפעם הבאה (cl של המכשיר הזה) */
 if(b2.err){await gqMan(id,b2.why);return 'man'}
 S.tx.push(b2.t);gqLedSet(id);save();gqSet(id,{st:'ok',mine:true,tid:id});
 await gqFin(id);/* כישלון – בפעם הבאה הרישום כבר כאן, ורק הסימון נשלח שוב */
 return 'in'}
async function gqRun(){if(!gqOk())return;if(GQ.b){GQ.again=1;return}GQ.b=1;GQ.at=mono();let n=0,m=0,L=[];
 try{const ids=gqIds(),pg=!GQ.pg;/* purge – פעם אחת בכל פתיחה */
  const r=await fnCall('secPrefs',{op:'actQ',dev:dev(),k:GK(),...(ids.length?{ids}:{}),...(pg?{purge:true}:{})});if(pg)GQ.pg=1;
  L=r&&Array.isArray(r.items)?r.items:[];GQ.may=!!(r&&r.may===true);
  gqHint(!!(r&&r.on===true)||L.length>0);L.concat(r&&Array.isArray(r.known)?r.known:[]).forEach(x=>{if(x&&typeof x.id==='string')GQ.st[x.id]=x});
  (r&&Array.isArray(r.gone)?r.gone:[]).forEach(id=>{if(typeof id==='string'&&!GQ.st[id])GQ.st[id]={id,st:'gone'}});
  for(const x of L){if(!x||!(x.st==='new'||(x.st==='cl'&&(x.mine||(x.stale&&GQ.may===true)))))continue;const k=await gqOne(x);if(k==='in')n++;else if(k==='man')m++}}
 catch(e){if(e&&(e.reason==='bad-op'||e.reason==='rate-limit'))GQ.off=1}finally{GQ.b=0}/* שרת ישן שלא מכיר את התור – מפסיקים לבדוק עד הפתיחה הבאה (שם כל קריאה נספרת במונה) */
 if(n)toast(n===1?'נרשם לבד מגיטי ונכנס לרשימה ✓':'נכנסו '+n+' רישומים של גיטי לרשימה ✓');
 if(m)toast('גיטי רשמה, אבל חסר פרט – אפשר להשלים בכרטיס בשיחה עם גיטי');
 if(n||m){try{if(!(typeof typing==='function'&&typing()))rerender()}catch(e){}}else re();
 if(GQ.again){GQ.again=0;setTimeout(gqRun,500)}}
/* תיקון סבב 1, ליקוי 2: מזהי כרטיסי "לבד" בשיחה שהמצב שלהם עוד לא ידוע במכשיר (עד 40, החדשים קודם) */
const QFIN=['ok','can','ext','man','gone'];
function gqIds(){const o=[];try{const M=(X.msgs||[]).concat(X.pc&&X.pc.L||[]);for(let i=M.length-1;i>=0&&o.length<40;i--)(M[i]&&M[i].cards||[]).forEach(c=>{if(c&&c.k==='act'&&c.q===true&&typeof c.id==='string'&&!o.includes(c.id)&&!hasTx(c.id)&&!gqLed()[c.id]&&!(GQ.st[c.id]&&QFIN.includes(GQ.st[c.id].st))&&!QFIN.includes(c.qst)&&o.length<40)o.push(c.id)})}catch(e){}return o}
/* מתי: force – תשובה חדשה של גיטי / כרטיס חדש; אחרת רק עם הרמז, ולא יותר מפעם ב-5 שניות */
function gqKick(force){if(GQ.off)return;if(!force&&!gqHint())return;if(!force&&mono()-GQ.at<5000)return;if(!gqOk())return;gqRun()}
function gqSoon(ms){if(GQ.tm)return;GQ.tm=setTimeout(()=>{GQ.tm=0;const d=mono()-GQ.at;if(d<2000)return gqSoon(2000-d);gqKick(1)},ms||600)}/* טיימר אחד בכל פעם (רינדור חוזר לא דוחה אותו); גם בכפייה – לא יותר מפעם בשתי שניות */
/* בפתיחה: מחכים שהנתונים והמשתמש ייטענו (עד 30 שניות), ואז קליטה מיד */
{let i=0;const t=setInterval(()=>{i++;if(gqOk()){clearInterval(t);gqKick(0)}else if(i>60)clearInterval(t)},500)}
/* חזרה מרקע / חזרת אינטרנט */
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')gqKick(0)});
root.addEventListener('online',()=>gqKick(0));
/* בזמן שהאפליקציה פתוחה ומוצגת: בדיקה כל GQ.ms (אין האזנה ישירה – התור נגיש רק דרך השרת) */
(function tick(){setTimeout(()=>{try{if(document.visibilityState==='visible'&&mono()-GQ.at>=GQ.ms)gqKick(0)}catch(e){}tick()},5000)})();
/* מעבר מסך (רשימה, דוחות, בית…) – קליטה לפני שמציגים; וגם רמז מ"משימות ברקע" (jobList on:true = הדגל דלוק למשתמש) */
{const r0=root.render;if(typeof r0==='function')root.render=function(){const r=r0.apply(this,arguments);try{let v='';try{v=cur().v}catch(e){}
 const J=root.__secJobS;if(J&&J.list&&J.list.on===true&&!gqHint())gqHint(1);
 if(v!==GQ.v){GQ.v=v;gqKick(0)}}catch(e){}return r}}
/* הכרטיס בשיחה. המצב: נקלט כאן ← ידוע מהשרת (GQ.st) ← נשמר בכרטיס (qst, תיקון סבב 1 ליקוי 2) ← לא ידוע */
function qCardH(c,mid,def,sh){const id=esc(c.id||''),m=esc(mid||''),here=hasTx(c.id)||!!gqLed()[c.id];
 let x=GQ.st[c.id];if((!x||x.st==='gone')&&QFIN.includes(c.qst))x={id:c.id,st:c.qst,why:c.qwhy||''};
 const st=here?'in':x?x.st:'',busy=GQ.busy[c.id]?' disabled':'',lst=def.id==='inc'?'ההכנסות':'ההוצאות';
 if(!gqHint())gqHint(1);
 /* קליטה מיד רק לתשובה חדשה (10 דקות), ופעם אחת לכרטיס – כרטיס ישן לא מפעיל לולאת קריאות; הוא מתעדכן עם הבדיקה הרגילה */
 if(!here&&(!x||x.st==='new')&&!GQ.tried[c.id]){const mm=msgOf(mid);if(mm&&Date.now()-(mm.t||0)<10*60000){GQ.tried[c.id]=1;gqSoon(600)}}
 const und=(cf)=>`<div class="secrow"><button class="chip" style="min-height:44px" data-a="secQUndo" data-id="${id}"${cf?' data-cf="1"':''}${busy}>${cf&&GQ.cf[c.id]?'לחצו שוב לביטול':'בטל רישום'}</button></div>`;
 const box=(b,p,extra,ds)=>`<div class="card${ds?' secdone':''}" style="margin:6px 0 0;padding:8px" data-card="${id}" data-q="${esc(st||'new')}"><b>${b}</b> <small class="note">${esc(def.label)}</small>${sh}${p?`<p class="note" style="margin:4px 0">${p}</p>`:''}${extra||''}</div>`;
 if(st==='in'||(st==='ok'&&x&&x.mine))return box('נרשם לבד ✓','נכנס לרשימת '+lst+'. "בטל רישום" פותח את הרשומה עם כפתור המחיקה.',und(),1);
 if(st==='ok')return box('נרשם לבד ✓','נקלט ברשימה במכשיר אחר שלך.',und(),1);
 if(st==='cl'&&x&&x.stale&&!x.mine)return box('תקוע – לא אושר שנקלט','מכשיר אחר שלך התחיל לקלוט את הרישום לפני יותר מ-24 שעות ולא סיים. בדקו ברשימת '+lst+' שם. אם הוא לא שם – אפשר לבטל.',und(1));
 if(st==='cl'&&!(x&&x.mine))return box('בטיפול במכשיר אחר','עוד לא אושר שנקלט ברשימה. אם המכשיר האחר לא יסיים תוך 24 שעות – אפשר יהיה לבטל או להשלים.','',0);
 if(st==='can')return box('בוטל','הרישום בוטל ולא נכנס לרשימה.','',1);
 if(st==='ext')return box('בוצע ✓','נשמר בטופס.','',1);
 if(st==='man')return box('נרשם – חסר פרט',esc(QWHY[x.why]||QWHY.other)+'. פתחו את הטופס, השלימו ושמרו – או בטלו.',`<div class="secrow"><button class="chip" style="min-height:44px" data-a="secActGo" data-id="${id}" data-mid="${m}"${busy}>פתח טופס</button><button class="chip" style="min-height:44px" data-a="secQUndo" data-id="${id}"${busy}>בטל</button></div>`);
 if(st==='new'&&GQ.may===false)return box('נרשם לבד ✓','ייקלט ברשימת '+lst+' באפליקציה בטלפון Android שלך, כשהיא תיפתח.',und(),1);
 if(st==='cl')return box('נרשם לבד ✓','נכנס לרשימת '+lst+' באפליקציה…','',1);/* תיקון סבב 2, ליקוי 2: נתפס במכשיר הזה (גם אם עבר זמן) – בלי ביטול, השרת היה עונה "נכנס עכשיו" */
 if(st==='gone')return box('נרשם לבד','הרישום כבר לא בתור. לפרטים ראו את רשימת '+lst+' – ואם צריך למחוק, מוחקים משם.','',1);/* תיקון סבב 2 (הערה 2): בלי "בטל רישום" – השרת כבר לא מכיר את הרישום */
 if(!st&&!(GQ.tried[c.id]))return box('נרשם לבד','לפרטים ראו את רשימת '+lst+'.',und(),1);
 return box('נרשם לבד ✓','נכנס לרשימת '+lst+' באפליקציה…',und(),1)}
/* "בטל רישום": נקלט במכשיר הזה → פרטי הרשומה עם המחיקה הקיימת; לא נקלט → ביטול בשרת (אם בינתיים נקלט – אותו דבר) */
ACT.secQUndo=async el=>{const id=el.dataset.id;if(!id||GQ.busy[id])return;
 if(hasTx(id)){try{txDlg(id)}catch(e){toast(msg(e))}return}
 if(el.dataset.cf==='1'&&!GQ.cf[id]){GQ.cf[id]=1;re();return toast('מכשיר אחר התחיל לקלוט את הרישום. אם הוא כבר ברשימה שם – מחקו אותו שם. לביטול כאן לחצו שוב.')}
 GQ.busy[id]=1;re();
 try{const r=await fnCall('secPrefs',{op:'actCancel',id,dev:dev()});
  if(r&&r.cancelled){gqSet(id,{st:'can'});toast('הרישום בוטל – לא נכנס לרשימה')}
  else if(r&&r.absorbing){toast(r.mine?'הרישום נכנס לרשימה ממש עכשיו – לחצו שוב כדי לפתוח ולמחוק':'הרישום נקלט עכשיו במכשיר אחר שלך – מחקו אותו שם');gqSoon(300)}
  else if(r&&r.absorbed){gqSet(id,{st:r.st||'ok',mine:!!r.mine});if(hasTx(id))txDlg(id);else toast(r.st==='ext'?'הרישום נשמר בטופס – אפשר למחוק אותו מרשימת ההוצאות וההכנסות':'הרישום נקלט במכשיר אחר שלך – מחקו אותו שם (פתיחת הרשומה ← מחיקה)')}}
 catch(e){toast(msg(e))}finally{delete GQ.busy[id];re()}};
/* תיקון סבב 1, ליקוי 4: האפליקציה הזו מכירה את התור – secChat מקבל aq:1. בלי זה (APK ישן) השרת חוזר להתנהגות של שלב 7 */
{const fc=root.fnCall;if(typeof fc==='function')root.fnCall=function(n,d){if(n==='secChat'&&d&&typeof d==='object'&&!('aq'in d))arguments[1]=Object.assign({},d,{aq:1});return fc.apply(this,arguments)}}
root.__secActQf={gqRun,gqBuild,gqKick};
})(window);
