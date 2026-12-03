/* גיטי כסוכנת כללית – שלב 7 (פעולות בכרטיס, 3.12.2026). נטען מ-secretary.js (שורת טעינה בסוף הקובץ), אחרי ש-window.__sec קיים.
   1. ACTIONS – אותה רשימה סגורה בדיוק כמו בשרת (firebase/functions/lib/sec-agent-act.js; בדיקת תאומים tests/sec-agent-act.unit.test.js).
   2. כרטיס k:'act' בשיחה: "פתח טופס" פותח את הטופס הקיים של האפליקציה, ממולא (סכומים מאגורות – במחרוזת, בלי חישוב צף), ובעל העסק שומר
      בכפתור השמירה הקיים – אותו מסלול כמו ידנית. בקובץ הזה אין גישה ישירה ל-Firestore ואין מסלול כתיבה חדש (בדיקה סטטית).
      "שמירה הצליחה" מזוהה בעטיפה של פונקציות השמירה הקיימות (FRM.addsave / FRM.subnew – רשומה חדשה; saveCust / createOrder / ordDraft – הפונקציה
      הקיימת החזירה תשובה; עדכון מחיר – הקריאה החוזרת הקיימת של __oxEditP). רק אז נשלח secPrefs op:'actDone', והכרטיס מסומן "בוצע" ונעול.
      "בטל" או סגירת הטופס בלי שמירה – לא נשלח ולא נשמר כלום. טופס אחד לכל כרטיס; כרטיס שבוצע (גם במכשיר הזה בלבד – gactDone) לא נפתח שוב.
   3. "לבד" (החלטה 17, רק הוצאה/הכנסה): כרטיס auto:true מהשרת → op:'actAuto' (השרת בודק שוב ותופס בטרנזקציה) → הטופס הקיים נפתח, מתמלא ונשלח
      בכפתור "שמור" שלו (כל הבדיקות והשאלות הקיימות רצות). אם משהו חסר – הטופס נשאר פתוח להשלמה. "בטל רישום" פותח את פרטי הרשומה עם המחיקה הקיימת. */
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
const permOk=def=>{const need=def.need;try{return !need||typeof wp!=='function'||wp(need)}catch(e){return true}};
const featOk=def=>{try{return !def.feat||typeof bzF!=='function'||bzF(def.feat)}catch(e){return true}};

/* ---------- 2. הכרטיס ---------- */
function cardH(c,mid){const def=ACTIONS[c.a];if(!def||!c.f||typeof c.f!=='object')return '';
 const id=esc(c.id||''),m=esc(mid||''),loc=doneL()[c.id];
 const rows=showOf(def,c.f).map(([l,v])=>`<div><small class="note">${esc(l)}:</small> ${esc(v)}</div>`).join('');
 const sh=def.id==='open'?'':rows;
 if(c.ast==='ok'||loc){const tid=c.atid||(loc&&loc.tid)||'';const und=(c.aok||c.ast==='cl')&&tid&&(def.id==='exp'||def.id==='inc');
  return `<div class="card secdone" style="margin:6px 0 0;padding:8px" data-card="${id}" data-st="ok"><b>${c.aok?'נרשם לבד ✓':'בוצע ✓'}</b> <small class="note">${esc(def.label)}</small>${sh}${und?`<div class="secrow"><button class="chip" style="min-height:44px" data-a="secActUndo" data-tid="${esc(tid)}">בטל רישום</button></div>`:''}${Q.sync[c.id]||(loc&&c.ast!=='ok')?`<p class="note" style="margin:4px 0">נשמר באפליקציה, אבל הסימון בשיחה עוד לא עודכן.</p><div class="secrow"><button class="chip" style="min-height:44px" data-a="secActSync" data-id="${id}" data-mid="${m}">נסה שוב לעדכן</button></div>`:''}</div>`}
 if(Q.no[c.id])return `<div class="card secdone" style="margin:6px 0 0;padding:8px" data-card="${id}" data-st="no"><b>בוטל</b> <small class="note">${esc(def.label)} – לא נשמר כלום.</small></div>`;
 if(c.auto===true&&!c.ast){autoKick(c,mid);return `<div class="card" style="margin:6px 0 0;padding:8px" data-card="${id}"><b>${esc(def.label)} – ${Q.arun===c.id?'נרשם לבד לפי ההרשאה שלך…':'ממתין לרישום לבד (אחד אחרי השני)…'}</b>${sh}<p class="note" style="margin:4px 0">הטופס הקיים ייפתח וישמר. אם חסר פרט – הרישום לבד מתבטל והכרטיס עובר לאישור שלך.</p></div>`}
 const lbl=def.id==='open'?'פתח את המסך':def.id==='ordS'?'הכן טיוטת הזמנה':'פתח טופס';
 const why=!featOk(def)?'התוספת לא פעילה בעסק.':!permOk(def)?'אין לך הרשאה לפעולה הזו באפליקציה.':'';
 return `<div class="card" style="margin:6px 0 0;padding:8px" data-card="${id}"><b>${esc(def.label)}${def.id==='open'?': '+esc((SCREENS[c.f.scr]||{}).label||''):''}?</b>${sh}
 <p class="note" style="margin:4px 0">${why?esc(why):def.id==='open'?'המסך ייפתח.':def.id==='ordS'?'תיווצר טיוטה במרכז האישורים – באישור שלך נפתחת משימה. שום דבר לא נשלח לספק.':'הטופס הקיים ייפתח ממולא. אפשר לשנות כל שדה; נשמר רק כשלוחצים "שמור".'}${c.ast==='cl'?(Q.self[c.id]?' (הרישום לבד נעצר – לא נשמר כלום. אפשר להשלים בטופס.)':' <b>בטיפול במכשיר אחר / ייתכן שכבר נרשם.</b> בדקו ברשימת ההוצאות וההכנסות לפני שפותחים טופס.'):''}</p>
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
 if(!featOk(def))return toast('התוספת לא פעילה בעסק');if(!permOk(def))return toast('אין לך הרשאה לפעולה הזו באפליקציה');
 Q.open={id:c.id,mid,a:c.a,f:c.f,auto:!!auto,filled:0,A:null,until:Date.now()+30*60000};Q.watch=null;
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
})(window);
