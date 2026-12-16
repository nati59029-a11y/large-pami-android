/* POS:M1 – קופה, חלון התשלום (ש1, אפיון ב 1.2–1.3, ב 3 מסך 3).
   PayCalc – חוקי התשלום כפונקציות טהורות (נבדקות ב-firebase/tests/pos-sale-calc.unit.test.js):
     כלל הסגירה (ת7): paid + debt = gross, paid = Σamt − chg. עודף רק במזומן ועד סכום המזומן.
     כל אמצעי שאינו מזומן – עד היתרה. אסמכתא חובה להעברה/ביט/פייבוקס (refReq) ולכרטיס חיצוני. צ'ק דחוי – תאריך חובה.
     אשראי בהקלדה ידנית: 4 ספרות + מספר אישור; תשלומים 2..instMax ורק מעל instMinAmt. הקפה – ללקוח מזוהה, בתוך המסגרת.
   PosPay.open(ctx) – החלון. מחזיר Promise: {pays, chg, debt, rnd?} כשהמכירה נסגרה, או null בביטול. rnd – הפרש עיגול מזומן (8.12.2026, paid = gross + rnd).
   אף אמצעי לא נבחר אוטומטית (ת9); הבולט – payPrimary. "מדויק" במזומן סוגר את המכירה מיד (U1: תשלום ← מזומן ← מדויק).
   גל 3 (19.11.2026): "אשראי במסוף" (רק כש-poscfg/card דלוק, ורק עם רשת וקופה רשומה) – posCardStart ← "העבירו כרטיס במסוף…" (posCardStatus כל 1.5 שניות,
   עד 90 שניות, כפתור ביטול = posCardCancel). מאושר → תשלום {m:'card', src:'term', cardTx, appr, last4, inst}; השרת קושר את החיוב למכירה (posSale).
   נדחה / שגיאה / בלי רשת → הודעה, ו"אשראי ידני (מסוף חיצוני)" נשאר כגיבוי. ביטול תשלום במסוף מחובר = ביטול החיוב אצל הספק. */
(function(root){
'use strict';
const PayCalc=(function(){
 const isAg=a=>Number.isInteger(a);
 const sum=pays=>(pays||[]).reduce((s,p)=>s+p.amt,0);
 const cashSum=pays=>(pays||[]).filter(p=>p.m==='cash').reduce((s,p)=>s+p.amt,0);
 const remaining=(gross,pays,debt)=>Math.max(0,gross-sum(pays)-(debt||0));
 const change=(gross,pays,debt)=>Math.max(0,sum(pays)+(debt||0)-gross);
 const isClosed=(gross,pays,debt)=>gross>0&&sum(pays)+(debt||0)>=gross&&change(gross,pays,debt)<=cashSum(pays);
 const R=(reason,err)=>({ok:false,reason,err});
 /* o: {payOn, refReq, txTypes, instMax, instMinAmt, checkPostdated, bal (יתרת כרטיס מתנה/זיכוי)} */
 function add(gross,pays,debt,p,o){o=o||{};pays=(pays||[]).slice();const on=o.payOn||['cash'];
  if(!p||!on.includes(p.m))return R('bad-m','אמצעי התשלום לא פעיל');
  if(!isAg(p.amt)||p.amt<=0)return R('bad-amt','סכום לא תקין');
  const rem=remaining(gross,pays,debt);if(rem<=0)return R('paid','המכירה כבר שולמה');
  if(p.m!=='cash'&&p.amt>rem)return R('over','הסכום גבוה מהיתרה');
  if(((o.refReq||[]).includes(p.m)||p.m==='extGift')&&!String(p.ref||'').trim())return R('no-ref','חובה להקליד אסמכתא');
  if(p.m==='check'){if(!String(p.chk&&p.chk.no||'').trim())return R('no-chk','חסר מספר צ\'ק');if(p.post){if(o.checkPostdated===false)return R('no-post','צ\'ק דחוי לא מתקבל');if(!/^\d{4}-\d{2}-\d{2}$/.test(p.due||''))return R('no-due','צ\'ק דחוי – חובה תאריך פירעון')}}
  if(p.m==='card'){if(!/^\d{4}$/.test(p.last4||''))return R('bad-last4','4 ספרות אחרונות – בדיוק 4 ספרות');if(!(p.cardTx?/^[0-9A-Za-z-]{1,20}$/:/^[0-9A-Za-z]{1,12}$/).test(p.appr||''))return R('no-appr','חסר מספר אישור');
   const tx=p.tx||'reg';if(!(o.txTypes||['reg']).includes(tx))return R('bad-tx','סוג עסקה לא מותר');
   if(tx==='inst'){const n=p.inst|0,max=o.instMax||3;if(n<2||n>max)return R('bad-inst','מספר תשלומים: 2 עד '+max);if(p.amt<(o.instMinAmt||0))return R('inst-min','תשלומים רק מעל סכום מינימלי')}}
  if((p.m==='gift'||p.m==='voucher')){if(!String(p.code||'').trim())return R('no-code','חסר קוד כרטיס');if(o.bal==null||p.amt>o.bal)return R('over-bal','הסכום גבוה מהיתרה בכרטיס')}
  const keep={m:p.m,amt:p.amt};['ref','chk','due','post','last4','appr','tx','inst','src','code','cardTx','brand'].forEach(k=>{if(p[k]!=null&&p[k]!=='')keep[k]=p[k]});if(p.m==='card'){keep.tx=keep.tx||'reg';keep.src=keep.src||'manual'}
  pays.push(keep);return{ok:true,pays}}
 /* הקפה: היתרה עוברת ללקוח מזוהה, רק בתוך המסגרת הפנויה */
 function toDebt(gross,pays,debt,cust,o){o=o||{};if(o.partialPay!=='debt')return R('no-debt','הקפה לא פעילה');if(!cust)return R('no-cust','הקפה רק ללקוח מזוהה');
  const rem=remaining(gross,pays,debt);if(rem<=0)return R('paid','המכירה כבר שולמה');const free=(cust.limit||0)-(cust.bal||0);
  if(rem>free)return R('limit','חריגה ממסגרת ההקפה (פנוי '+free+')');return{ok:true,debt:(debt||0)+rem}}
 /* סגירה: מחזיר את מה שנשמר במכירה */
 function close(gross,pays,debt){if(!isClosed(gross,pays,debt))return R('open','נותרה יתרה לתשלום');const chg=change(gross,pays,debt);return{ok:true,chg,paid:sum(pays)-chg,debt:debt||0}}
 /* חיוב כפול באשראי ידני (א7): בקופה הזו בחלון הזמן – אותו מספר אישור, או אותו סכום עם אותן 4 ספרות אחרונות (רק כששתיהן ידועות).
    אותו סכום לבד (כרטיס אחר) – לא אזהרה */
 function dupCard(hist,p,winMin,now){const from=(now||Date.now())-(winMin||10)*60000,has=v=>v!=null&&String(v)!=='';
  return(hist||[]).some(h=>h.at>=from&&((has(h.appr)&&has(p.appr)&&String(h.appr)===String(p.appr))||(h.amt===p.amt&&has(h.last4)&&has(p.last4)&&String(h.last4)===String(p.last4))))}
 /* תקרת מזומן: המזומן נטו (אחרי עודף) במכירה */
 const cashNet=(gross,pays,debt)=>cashSum(pays)-change(gross,pays,debt);
 /* 8.12.2026 עיגול מזומן – אותו כלל כמו השרת (PosCalc.cashPart, posSale rndOk): כל חלק המזומן (gross − אמצעים שאינם מזומן) מעוגל לכפולה של step,
    חצי כלפי מעלה (1.39 → 1.40), גם כשהמזומן משולם בכמה פעמים. due = חלק המזומן המעוגל − המזומן שכבר נרשם (מה שנשאר לשלם במזומן), rnd = due − היתרה.
    step 0 / הקפה / אין יתרה / עיגול ל-0 / המזומן שכבר נרשם מכסה את הסכום המעוגל – בלי עיגול (due = היתרה) */
 function cashDue(gross,pays,debt,step){const rem=remaining(gross,pays,debt),none={due:rem,rnd:0};if(!(Number.isInteger(step)&&step>0)||rem<=0||debt)return none;
  const PC=root.PosCalc||(typeof require==='function'?require('./pos-calc.js'):null);if(!PC||typeof PC.cashPart!=='function')return none;
  const c=PC.cashPart(gross,sum((pays||[]).filter(p=>p.m!=='cash')),step),due=c.amt-cashSum(pays);return c.diff&&due>0?{due,rnd:c.diff}:none}
 return{sum,cashSum,remaining,change,isClosed,add,toDebt,close,dupCard,cashNet,cashDue};
})();
root.PayCalc=PayCalc;
if(typeof module!=='undefined'&&module.exports){module.exports={PayCalc};}
if(typeof document==='undefined')return;

const U=()=>root.PosUI;
const cardHist=[];
/* גל 3: אשראי במסוף מחובר. המצב (poscfg/card: on, mode) נקרא מהשרת ונשמר לדקה. 13.12.2026: גם 'pinpad' – המסוף שמחובר למחשב החנות (רובוט כספית מבצע; אותו מסלול מכל מכשיר) */
const TERM={mode:'off',at:0};
const lsg=k=>{try{return root.localStorage.getItem(k)}catch(e){return null}};
const gSY=()=>{try{return typeof SY!=='undefined'?SY:null}catch(e){return null}};
function myDev(){try{const s=gSY(),o=JSON.parse(lsg('lp-pos-dev')||'null');return o&&s&&o.bizId===s.bizId&&/^K[1-9][0-9]{0,3}$/.test(o.dev||'')?o.dev:''}catch(e){return''}}
const fnc=(n,d)=>{d=Object.assign({},d);const s=gSY();if(s&&s.sa&&s.bizId)d.bizId=s.bizId;return root.fnCall(n,d)};
async function termLoad(){if(Date.now()-TERM.at<60000)return TERM.mode;
 try{const j=await fsx('/poscfg/card');const fv=typeof fvj==='function'?fvj:root.fvj;const o=j&&j.fields?fv({mapValue:j}):null;TERM.mode=o&&o.on===true&&['mock','cardcom','pinpad'].includes(o.mode)?o.mode:'off';TERM.at=Date.now()}
 catch(e){TERM.mode='off';TERM.at=Date.now()-50000}return TERM.mode}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const refId=()=>{const a=new Uint8Array(8);try{root.crypto.getRandomValues(a)}catch(e){for(let i=0;i<8;i++)a[i]=Math.floor(Math.random()*256)}return'c'+Date.now().toString(36)+Array.from(a,b=>b.toString(16).padStart(2,'0')).join('')};
/* שגיאה "ודאית" מהשרת (נדחה בבדיקה) – לעומת אין רשת / שגיאה פנימית, שבהן לא ידוע אם החיוב נוצר */
const sure=e=>!!(e&&e.reason&&!e.offline&&e.reason!=='internal');
const TERM_TMO=90000,TERM_POLL=1500;
/* 15.12.2026: הסיבה מהשרת / מעמדת המסוף (למשל "עמדת המסוף לא קיבלה את החיוב", "המסוף לא זמין") – מוצגת בסוגריים */
const why=x=>x&&typeof x.msg==='string'&&x.msg.trim()?' ('+x.msg.trim().slice(0,120)+')':'';
const MANUAL_HINT=' אפשר לנסות שוב, או "אשראי ידני (מסוף חיצוני)" / אמצעי אחר.';
/* ctx: {gross, cust, role, me, quick?:'cash'|'card', start?:'cash'|'card'|'check'|'debt', vm?} – quick (8.12.2026): תשלום ישיר מהמסך הראשי – מזומן מדויק נסגר מיד; אשראי – הטופס פתוח.
   16.12.2026 (מסך חדש): מסך מלא עם לשוניות לאמצעי התשלום, מקלדת, "שלם הכל", שטרות ומטבעות, ולמטה לתשלום / שולם / יתרה.
   start – הכפתור שנלחץ במסך המכירה: הלשונית שלו פתוחה (בלי לסגור אוטומטית). כל החוקים (PayCalc, עיגול, תקרה, מסוף, הקפה) – כמו קודם. */
function open(ctx){const{E,fmt,cfg,M_NAME,parseAmt}=U();return new Promise(res=>{
 const S={pays:[],debt:0,m:'',busy:0,err:''};const gross=ctx.gross;
 /* 8.12.2026 עיגול מזומן: רק כשהשרת מכיר את השדה (cap 'round') וההגדרה cashRound > 0 (ברירת מחדל 0 – כבוי), ורק במחירים כולל מע"מ. בלי – בדיוק כמו קודם */
 const step=(()=>{const v=cfg('cashRound');return U().cap('round')&&ctx.vm!=='ex'&&Number.isInteger(v)&&v>0?v:0})();
 const cDue=()=>PayCalc.cashDue(gross,S.pays,S.debt,step);const opt=()=>({payOn:cfg('payOn'),refReq:cfg('refReq'),txTypes:U().txTypes(),instMax:cfg('instMax'),instMinAmt:cfg('instMinAmt'),checkPostdated:cfg('checkPostdated')});
 const R=U().UI.root||document.body,w=document.createElement('div');w.className='pos-modal';w.setAttribute('role','dialog');w.setAttribute('aria-modal','true');w.setAttribute('aria-label','תשלום');R.append(w);U().UI.stack.push(w);
 const done=v=>{if(!w.isConnected)return;w.remove();U().UI.stack=U().UI.stack.filter(x=>x!==w);res(v)};w._close=async()=>{if(S.term)return;if(S.pays.length&&!(await voidAll()))return;done(null)};
 termLoad().then(()=>{if(!w.isConnected||S.term)return;if((ctx.quick==='card'||ctx.start==='card')&&S.m==='card'&&!S.pays.length&&TERM.mode!=='off'&&!val('payL4')&&!val('payAppr')&&!val('payAmt'))S.m='term';draw()});
 async function voidAll(){const a=await U().approve({role:ctx.role,need:cfg('payVoidRole'),text:'ביטול תשלומים שנרשמו'});if(a.ok){for(const p of S.pays.filter(x=>x.cardTx))if(!(await termVoid(p)))return false;S.pays.forEach(p=>root.PosData.log('payVoid',{m:p.m,amt:p.amt,by:a.by}));return true}return false}
 /* ביטול תשלום של אשראי במסוף = ביטול החיוב אצל הספק. נכשל → שואלים; אם מסירים בכל זאת, החיוב נשאר "בלי מכירה" ומופיע אצל המנהל */
 async function termVoid(p){try{const r=await fnc('posCardCancel',{id:p.cardTx});if(r&&(r.st==='void'||r.st==='cancel'))return true}catch(e){
   return U().confirmBox('ביטול החיוב במסוף נכשל'+(e&&e.message?' ('+e.message+')':'')+'. להסיר את התשלום בכל זאת? החיוב יופיע אצל המנהל כ"חיוב בלי מכירה".','הסר בכל זאת')}
  return U().confirmBox('החיוב במסוף לא בוטל. להסיר את התשלום בכל זאת? החיוב יופיע אצל המנהל כ"חיוב בלי מכירה".','הסר בכל זאת')}
 /* חיוב במסוף מחובר: posCardStart ← המתנה (posCardStatus) ← תשלום. ref חדש לכל ניסיון; אותו ref בשליחה חוזרת = אותה עסקה (השרת) */
 async function termRun(amt,n){
  if(root.navigator&&root.navigator.onLine===false){S.err='אין רשת – אשראי במסוף לא זמין.'+MANUAL_HINT;draw();return}
  const dev=myDev(),inst=lsg('lp-pos-inst')||'';if(!dev){S.err='הקופה לא רשומה (מצב תרגול) – אשראי במסוף לא זמין.';draw();return}
  const ref=refId(),id=dev+'_'+ref,data={dev,inst,amt,ref};if(n>1)data.n=n;
  S.term={id,amt,stop:false};S.err='';draw();
  let r=null,er=null;
  try{r=await fnc('posCardStart',data)}catch(e){er=e}
  if(!r&&!sure(er)){try{r=await fnc('posCardStart',data);er=null}catch(e){er=e}}
  if(!r){if(!sure(er))try{await fnc('posCardCancel',{id})}catch(e){} /* אולי נוצרה – מבטלים (אם אושרה ולא בוטלה – תופיע אצל המנהל) */
   return termEnd((er&&er.message||'אין חיבור לשרת')+' – החיוב לא בוצע.'+MANUAL_HINT)}
  const t0=Date.now();
  while(r.st==='wait'||r.st==='unk'){ /* סבב 2: 'unk' (לא ודאי) – ממשיכים לשאול עד ה-timeout */
   if(S.term.stop||Date.now()-t0>TERM_TMO){const tmo=!S.term.stop;let c=null;try{c=await fnc('posCardCancel',{id})}catch(e){}
    if(c&&c.st==='ok'){r=c;break}
    if(c&&(c.st==='cancel'||c.st==='void'))return termEnd((tmo?'אין תשובה מהמסוף. ':'')+'החיוב בוטל'+why(c)+'.'+MANUAL_HINT);
    return termEnd((tmo?'אין תשובה מהמסוף. ':'')+'הביטול לא אושר – בדקו במסוף. אם החיוב עבר, הוא יופיע אצל המנהל.'+MANUAL_HINT)}
   await sleep(TERM_POLL);
   if(S.term.stop)continue;
   try{r=await fnc('posCardStatus',{id})}catch(e){/* תקלה רגעית – ממשיכים לשאול עד ה-timeout */}
  }
  if(r.st==='no')return termEnd('הכרטיס נדחה'+(r.msg?' ('+r.msg+')':'')+'.'+MANUAL_HINT);
  if(r.st==='voiding')return termEnd('החיוב בתהליך ביטול.'+MANUAL_HINT);
  if(r.st!=='ok')return termEnd((r.st==='cancel'||r.st==='void'?'החיוב בוטל'+why(r)+'.':(r.msg||'שגיאה בחיוב במסוף')+'.')+MANUAL_HINT);
  const p={m:'card',amt:r.amt,last4:r.last4,appr:r.appr,ref:r.appr,src:'term',cardTx:r.id,tx:r.tx||'reg'};if(r.n>1)p.inst=r.n;if(r.brand)p.brand=r.brand;
  const a=PayCalc.add(gross,S.pays,S.debt,p,opt());
  if(!a.ok){S.term=null;await termVoid(p);S.err=a.err;draw();return} /* לא אמור לקרות (הסכום נבדק לפני החיוב) */
  S.term=null;cardHist.push({at:Date.now(),appr:p.appr,amt:p.amt,last4:p.last4});root.PosData.log('cardTerm',{amt:p.amt,id:r.id});
  S.pays=a.pays;S.err='';S.m='';U().say('אשראי במסוף אושר '+fmt(p.amt)+'. נותר '+fmt(PayCalc.remaining(gross,S.pays,S.debt)));
  if(PayCalc.isClosed(gross,S.pays,S.debt)){const c=PayCalc.close(gross,S.pays,S.debt);done({pays:S.pays,chg:c.chg,debt:c.debt});return}draw()}
 function termEnd(msg){S.term=null;S.err=msg;draw();U().toast(msg,'bad')}
 /* 8.12.2026: כפתורי מזומן חכמים – מדויק, ואז הסכומים העגולים הבאים (למשל 84 → 90, 100, 200), ו-quickCash מההגדרות */
 const quick=rem=>{const L=[rem];[1000,5000,10000,20000].map(st=>Math.ceil(rem/st)*st).concat(cfg('quickCash')||[]).filter(v=>Number.isInteger(v)&&v>rem).sort((a,b)=>a-b).forEach(v=>{if(!L.includes(v))L.push(v)});return L.slice(0,4)};
 /* שטרות ומטבעות שמצטברים לסכום המזומן */
 const NOTES=[20000,10000,5000,2000,1000,500,200,100,50,10];
 const noteL=v=>v>=100?'₪'+v/100:v+' אג׳';
 const TXN={reg:'רגילה',inst:'תשלומים',credit:'קרדיט',imm:'חיוב מיידי',defer:'חיוב נדחה'};
 /* מקלדת מספרים על המסך (בלי מקלדת המערכת בטאבלט; במחשב אפשר עדיין להקליד) + "שלם הכל" = כל היתרה באמצעי שנבחר */
 const kpH=()=>`<div class="pos-kp" role="group" aria-label="מקלדת מספרים">${['7','8','9','4','5','6','1','2','3','.','0','bs'].map(k=>`<button type="button" class="pos-b g" data-pa="kp" data-v="${k}" aria-label="${k==='bs'?'מחיקת ספרה':k==='.'?'נקודה עשרונית':k}">${k==='bs'?'⌫':k}</button>`).join('')}</div><button type="button" class="pos-b w" data-pa="all">שלם הכל</button>`;
 /* 16.12.2026: סמלים ללשוניות (קו בלבד, בצבע הטקסט) */
 const IC={cash:'<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>',card:'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  check:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 14l2-2 2 2 3-3M15 14h4"/>',transfer:'<path d="M3 10l9-6 9 6M5 10v8M19 10v8M9 10v8M15 10v8M3 20h18"/>',
  bit:'<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',voucher:'<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M8 8h8M8 12h8"/>',
  gift:'<rect x="3" y="9" width="18" height="12" rx="1"/><path d="M3 13h18M12 9v12M12 9c-2-4-6-4-6-1s6 1 6 1zm0 0c2-4 6-4 6-1s-6 1-6 1z"/>',debt:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 15-5 16 0"/>'};
 IC.term=IC.card;IC.paybox=IC.bit;IC.extGift=IC.gift;
 const icon=m=>`<svg viewBox="0 0 24 24" aria-hidden="true">${IC[m]||IC.cash}</svg>`;
 const termOn=()=>TERM.mode!=='off'&&(cfg('payOn')||[]).includes('card');
 function form(){const m=S.m;if(!m)return`<div class="pos-payf none"><p class="pos-note">בחרו אמצעי תשלום למעלה</p>${paysH()}</div>`;
  const rem=PayCalc.remaining(gross,S.pays,S.debt);
  if(m==='debt'){const c=ctx.cust;return`<div class="pos-payf one"><div class="pos-payo">${c?`<div class="pos-kv big"><span>הקפה – ${E(c.name)}<small>מסגרת פנויה ${fmt((c.limit||0)-(c.bal||0))}</small></span><b>${fmt(rem)}</b></div><button class="pos-b big w" data-pa="debt" ${rem>0?'':'disabled'}>העברת ${fmt(rem)} להקפה</button>`:'<p class="pos-err">הקפה רק לחבר מועדון עם מסגרת – חזרו למכירה ובחרו "חבר מועדון"</p>'}${paysH()}</div></div>`}
  const mn=m==='term'?'אשראי במסוף':M_NAME[m];const cd=m==='cash'?cDue():null,crem=cd?cd.due:rem;
  const amt=`<label class="pos-f"><span>סכום ב${E(mn)} (₪)</span><input id="payAmt" data-autof inputmode="decimal" autocomplete="off" dir="ltr" placeholder="${(crem/100).toFixed(2)}" aria-label="סכום ב${E(mn)}"></label>`;
  const inst=`<label class="pos-f" id="payInstW" hidden><span>מספר תשלומים (2–${cfg('instMax')}, מעל ${fmt(cfg('instMinAmt'))})</span><input id="payInst" inputmode="numeric" maxlength="2" dir="ltr" aria-label="מספר תשלומים"></label>`;
  /* במסוף מחובר: שני מסלולים באותה לשונית – העברת כרטיס במסוף, או הקלדה ידנית (מסוף חיצוני) */
  const cardSw=termOn()&&(m==='term'||m==='card')?`<div class="pos-seg pos-cardsw" role="radiogroup" aria-label="איך גובים באשראי"><button role="radio" aria-checked="${m==='term'}" data-pa="m" data-v="term">העברת כרטיס במסוף</button><button role="radio" aria-checked="${m==='card'}" data-pa="m" data-v="card" class="man">הקלדה ידנית</button></div>`:'';
  let o='';
  if(m==='cash')o=(cd.rnd?`<div class="pos-kv"><span>לתשלום במזומן <small>עיגול ${cd.rnd>0?'+':'−'}${fmt(Math.abs(cd.rnd))}</small></span><b id="payCashDue">${fmt(cd.due)}</b></div>`:'')+
   `<div class="pos-notes" role="group" aria-label="שטרות ומטבעות – מוסיפים לסכום"><div class="pos-bills">${NOTES.filter(v=>v>=2000).map(v=>`<button type="button" class="pos-bill n${v/100}" data-pa="bn" data-v="${v}" aria-label="הוספת ${fmt(v)}"><i class="bn-c" aria-hidden="true">${v/100}</i><b class="bn-n">${v/100}</b><small class="bn-t">שקלים חדשים</small></button>`).join('')}</div>
    <div class="pos-coins">${NOTES.filter(v=>v<2000).map(v=>`<button type="button" class="pos-coin c${v}${v<100?' ag':v===1000?' bi':''}" data-pa="bn" data-v="${v}" aria-label="הוספת ${fmt(v)}"><span>${v>=100?v/100:v===50?'½':v}</span><small>${v>=100?(v===100?'שקל':'שקלים'):v===50?'שקל':'אגורות'}</small></button>`).join('')}</div></div>
   <div class="pos-quick">${quick(crem).map(v=>`<button class="pos-b g" data-pa="q" data-v="${v}" aria-label="${v===crem?'מדויק ':''}${fmt(v)}">${v===crem?'מדויק '+fmt(v):fmt(v)}</button>`).join('')}<button type="button" class="pos-b g bad" data-pa="bn0">אפס מזומן</button></div>`;
  else if(m==='card')o=cardSw+`<label class="pos-f"><span>סוג עסקה</span><select id="payTx" aria-label="סוג עסקת אשראי">${U().txTypes().filter(t=>TXN[t]).map(t=>`<option value="${t}">${TXN[t]}</option>`).join('')}</select></label>${inst}
   <div class="pos-grid2"><label class="pos-f"><span>4 ספרות אחרונות</span><input id="payL4" inputmode="numeric" maxlength="4" autocomplete="off" dir="ltr" aria-label="4 ספרות אחרונות"></label><label class="pos-f"><span>מספר אישור</span><input id="payAppr" inputmode="numeric" maxlength="12" autocomplete="off" dir="ltr" aria-label="מספר אישור"></label></div>
   <p class="pos-note">${cfg('termMode')==='manual'||termOn()?'הקלדה ידנית: מבצעים את החיוב במסוף, ומקלידים כאן 4 ספרות ומספר אישור. לעולם לא מקלידים מספר כרטיס.':''}</p><button class="pos-b g" data-pa="cardFail">הכרטיס נדחה</button>`;
  else if(m==='term')o=cardSw+`<div class="pos-seg" role="radiogroup" aria-label="סוג עסקה">${(cfg('txTypes')||['reg']).filter(t=>t==='reg'||t==='inst').map((t,i)=>`<button role="radio" aria-checked="${i===0}" data-pa="tx" data-v="${t}">${TXN[t]}</button>`).join('')}</div>${inst}
   <p class="pos-note">${TERM.mode==='mock'?'מסוף מדומה (בדיקה) – אין חיוב אמיתי. ':''}הלקוח מעביר את הכרטיס במסוף; לא מקלידים כאן שום פרט כרטיס.</p>`;
  else if(m==='check')o=`<div class="pos-grid2"><label class="pos-f"><span>מספר צ'ק</span><input id="payChk" inputmode="numeric" dir="ltr" aria-label="מספר צ'ק"></label><label class="pos-f"><span>בנק</span><input id="payBank" inputmode="numeric" dir="ltr" aria-label="בנק"></label></div>${cfg('checkPostdated')?`<label class="pos-chk"><input type="checkbox" id="payPost"> צ'ק דחוי</label><label class="pos-f"><span>תאריך פירעון</span><input id="payDue" type="date" dir="ltr" aria-label="תאריך פירעון"></label>`:''}`;
  else if(m==='gift'||m==='voucher')o=`<label class="pos-f"><span>קוד ${E(M_NAME[m])} (סריקה או הקלדה)</span><input id="payCode" autocomplete="off" dir="ltr" aria-label="קוד ${E(M_NAME[m])}"></label>`;
  else o=`<label class="pos-f"><span>אסמכתא${(cfg('refReq')||[]).includes(m)||m==='extGift'?' (חובה)':''}</span><input id="payRef" autocomplete="off" dir="ltr" aria-label="אסמכתא"></label>`;
  return`<div class="pos-payf"><div class="pos-payk">${amt}${kpH()}<button class="pos-b big w${m==='term'?' ok':''}" data-pa="add" data-def>${m==='term'?'העבר כרטיס במסוף':m==='cash'?'אישור מזומן':'הוספת תשלום ב'+E(M_NAME[m])}</button></div><div class="pos-payo">${o}${paysH()}</div></div>`}
 /* תשלומים שכבר נרשמו (עם ביטול) */
 function paysH(){const cust=ctx.cust;return S.pays.length||S.debt?`<div class="pos-pays" aria-label="תשלומים שנרשמו"><h3>תשלומים שנרשמו</h3>${S.pays.map((p,i)=>`<div class="pos-kv"><span>${E(M_NAME[p.m])}${p.ref?` <small>אסמכתא ${E(p.ref)}</small>`:''}${p.last4?` <small>•••• ${E(p.last4)}</small>`:''}${p.cardTx?' <small>במסוף</small>':''}${p.due?` <small>פירעון ${E(p.due)}</small>`:''}</span><b>${fmt(p.amt)}</b><button class="pos-ib x" data-pa="void" data-i="${i}" aria-label="ביטול תשלום ${E(M_NAME[p.m])} ${fmt(p.amt)}">✕</button></div>`).join('')}${S.debt?`<div class="pos-kv"><span>הקפה – ${E(cust.name)}</span><b>${fmt(S.debt)}</b><button class="pos-ib x" data-pa="undebt" aria-label="ביטול הקפה">✕</button></div>`:''}</div>`:''}
 function draw(){if(S.term){w.innerHTML=`<div class="pos-card pos-pay" aria-busy="true"><div class="pos-sh"><h2>אשראי במסוף</h2></div>
   <div class="pos-kv big"><span>סכום</span><b>${fmt(S.term.amt)}</b></div>
   <p class="pos-note" role="status" aria-live="polite">${S.term.stop?'מבטל…':'העבירו כרטיס במסוף…'}</p>
   <button class="pos-b w g" data-pa="termX"${S.term.stop?' disabled':''}>ביטול החיוב</button></div>`;w.classList.remove('pos-payx');return}
  w.classList.add('pos-payx');
  const rem=PayCalc.remaining(gross,S.pays,S.debt),pri=cfg('payPrimary'),cust=ctx.cust,tOn=termOn();
  /* לשונית אחת לאשראי: במסוף מחובר היא פותחת את המסוף, ובתוכה אפשר לעבור להקלדה ידנית */
  let ms=(cfg('payOn')||[]).filter(m=>m!=='link');if(tOn)ms=ms.map(m=>m==='card'?'term':m);
  const MN=m=>m==='term'||m==='card'?'אשראי':M_NAME[m];
  const canDebt=cfg('partialPay')==='debt'&&cust&&(cust.limit||0)>0&&(rem>0||S.m==='debt');
  const isOn=m=>S.m===m||(m==='term'&&S.m==='card');
  const paid=PayCalc.sum(S.pays),chg=PayCalc.change(gross,S.pays,S.debt);
  w.innerHTML=`<div class="pos-card pos-pay"><div class="pos-sh"><h2>תשלום</h2><span class="pos-payg">לתשלום <b id="payTotal">${fmt(gross)}</b></span><button class="pos-ib" data-pa="x" aria-label="סגירת חלון התשלום">✕</button></div>
  <div class="pos-ms" role="group" aria-label="אמצעי תשלום">${ms.map(m=>`<button class="pos-m pm-${m}${m===pri||(m==='term'&&pri==='card')?' pri':''}${isOn(m)?' on':''}" data-pa="m" data-v="${m}" aria-pressed="${isOn(m)}" aria-label="${E(m==='term'?'אשראי במסוף':MN(m))}">${icon(m)}<span>${E(MN(m))}</span></button>`).join('')}${canDebt?`<button class="pos-m pm-debt${S.m==='debt'?' on':''}" data-pa="m" data-v="debt" aria-pressed="${S.m==='debt'}" aria-label="הקפה – העברת היתרה לחשבון הלקוח">${icon('debt')}<span>הקפה</span></button>`:''}</div>
  ${form()}
  ${S.err?`<p class="pos-err" role="alert">${E(S.err)}</p>`:''}
  <div class="pos-payft"><div class="pos-bal"><span>לתשלום<b>${fmt(gross)}</b></span><span>שולם<b>${fmt(paid)}</b></span>${S.debt?`<span>בהקפה<b>${fmt(S.debt)}</b></span>`:''}<span class="rem">יתרה לתשלום<b id="payRem" aria-live="polite">${fmt(rem)}</b></span>${chg?`<span class="chg">עודף<b>${fmt(chg)}</b></span>`:''}</div>
   <button class="pos-b g" data-pa="x" aria-label="חזרה למכירה">→ חזרה למכירה</button></div></div>`;
  /* מסך מגע: השדות המספריים בלי מקלדת המערכת (המקלדת שעל המסך); במחשב – הקלדה רגילה */
  if(coarse())w.querySelectorAll('.pos-payf input[inputmode=decimal],.pos-payf input[inputmode=numeric]').forEach(el=>el.setAttribute('inputmode','none'));
  S.kt='payAmt';const f=w.querySelector('[data-autof]');if(f)try{f.focus({preventScroll:true})}catch(e){}}
 const coarse=()=>{try{return!!(root.matchMedia&&root.matchMedia('(pointer:coarse)').matches)}catch(e){return false}};
 /* המקלדת כותבת לשדה האחרון שנבחר בטופס (ברירת מחדל – הסכום) */
 w.addEventListener('focusin',ev=>{const t=ev.target;if(t&&t.tagName==='INPUT'&&t.id&&t.closest('.pos-payf')&&!/^(checkbox|date)$/.test(t.type))S.kt=t.id});
 function kp(k){const el=w.querySelector('#'+(S.kt||'payAmt'))||w.querySelector('#payAmt');if(!el)return;let v=String(el.value||'');const dec=el.id==='payAmt';
  if(k==='bs')v=v.slice(0,-1);else if(k==='.'){if(!dec||v.includes('.'))return;v=(v||'0')+'.'}else{if(dec&&/\.\d{2}$/.test(v))return;const mx=+el.getAttribute('maxlength')||0;if(mx&&v.length>=mx)return;v+=k}
  el.value=v;S.err=''}
 function note(v){const el=w.querySelector('#payAmt');if(!el)return;const cur=String(el.value||'').trim()?parseAmt(el.value):0;if(!Number.isInteger(cur)){U().toast('הסכום בשדה לא תקין – לחצו "אפס מזומן"','bad');return}const n=cur+v;el.value=n%100?(n/100).toFixed(2):String(n/100)}
 const val=id=>{const el=w.querySelector('#'+id);return el?String(el.value||'').trim():''};
 async function addP(amt){const m=S.m;if(!m||S.term)return;const rem=PayCalc.remaining(gross,S.pays,S.debt),cd=m==='cash'?cDue():{due:rem,rnd:0};if(amt==null){const s=val('payAmt');amt=s?parseAmt(s):cd.due}
  if(m==='term'){if(!Number.isInteger(amt)||amt<=0){S.err='סכום לא תקין';draw();return}if(amt>rem){S.err='הסכום גבוה מהיתרה';draw();return}
   const t=w.querySelector('[data-pa=tx][aria-checked=true]'),n=t&&t.dataset.v==='inst'?(+val('payInst')|0):1;
   if(n!==1){const max=cfg('instMax')||3;if(n<2||n>max){S.err='מספר תשלומים: 2 עד '+max;draw();return}if(amt<(cfg('instMinAmt')||0)){S.err='תשלומים רק מעל סכום מינימלי';draw();return}}
   return termRun(amt,n)}
  const p={m,amt};if(m==='card'){p.last4=val('payL4');p.appr=val('payAppr');const t=w.querySelector('#payTx');p.tx=t&&t.value?t.value:'reg';if(p.tx==='inst')p.inst=+val('payInst')}
  if(m==='check'){p.chk={no:val('payChk'),bank:val('payBank')};const po=w.querySelector('#payPost');p.post=!!(po&&po.checked);if(val('payDue'))p.due=val('payDue')}
  if(['transfer','bit','paybox','extGift'].includes(m))p.ref=val('payRef');
  let bal;if(m==='gift'||m==='voucher'){p.code=val('payCode');if(p.code){const b=await root.PosData.giftBalance(m,p.code);if(!b.ok){S.err='הכרטיס לא נמצא';draw();return}bal=b.bal}}
  /* עיגול מזומן: המזומן סוגר את המכירה (לפחות הסכום המעוגל) – הסכום לסגירה הוא היתרה המעוגלת, וההפרש נרשם במכירה (rnd) */
  const rnd=m==='cash'&&cd.rnd&&Number.isInteger(amt)&&amt>=cd.due?cd.rnd:0,g=gross+rnd;
  const r=PayCalc.add(g,S.pays,S.debt,p,Object.assign(opt(),{bal}));if(!r.ok){S.err=r.err;draw();U().toast(r.err,'bad');return}
  if(m==='card'&&PayCalc.dupCard(cardHist,p,cfg('dupWinMin'))){root.PosData.log('dupWarn',{appr:p.appr,amt:p.amt});if(!(await U().confirmBox('אותו מספר אישור, או אותו סכום עם אותן 4 ספרות אחרונות, נרשמו בקופה הזו בדקות האחרונות. לרשום בכל זאת?','רשום בכל זאת')))return}
  /* תקרת מזומן (ת3) */
  if(m==='cash'){const net=PayCalc.cashNet(g,r.pays,S.debt),max=cfg('cashMax'),mode=cfg('cashMaxMode');
   if(max&&net>max){if(mode==='block'){S.err='תשלום במזומן מעל התקרה המותרת';draw();return}
    if(mode==='warn'&&!(await U().confirmBox('תשלום במזומן מעל '+fmt(max)+'. לאשר?','אישור')))return;
    if(mode==='lead'&&!(await U().approve({role:ctx.role,need:'lead',text:'מזומן מעל התקרה'})).ok)return;
    if(mode==='note')U().toast('שימו לב: מזומן מעל '+fmt(max));root.PosData.log('cashMax',{amt:net,mode})}}
  if(m==='card')cardHist.push({at:Date.now(),appr:p.appr,amt:p.amt,last4:p.last4});
  S.pays=r.pays;S.err='';S.m='';U().say('נרשם '+M_NAME[m]+' '+fmt(p.amt)+'. נותר '+fmt(PayCalc.remaining(g,S.pays,S.debt)));
  if(PayCalc.isClosed(g,S.pays,S.debt)){const c=PayCalc.close(g,S.pays,S.debt);done(Object.assign({pays:S.pays,chg:c.chg,debt:c.debt},rnd?{rnd}:{}));return}draw()}
 w.addEventListener('click',async ev=>{const b=ev.target.closest('[data-pa]');if(!b||!w.contains(b)||b.disabled)return;const a=b.dataset.pa;
  if(a==='termX'){if(S.term&&!S.term.stop){S.term.stop=true;draw()}return}
  if(S.term)return;
  if(a==='x')return w._close();
  if(a==='m'){S.m=b.dataset.v;S.err='';draw();return}
  if(a==='q')return addP(+b.dataset.v);
  if(a==='bn')return note(+b.dataset.v);
  if(a==='bn0'){const el=w.querySelector('#payAmt');if(el)el.value='';return}
  if(a==='kp')return kp(b.dataset.v);
  if(a==='all')return addP(S.m==='cash'?cDue().due:PayCalc.remaining(gross,S.pays,S.debt));
  if(a==='add')return addP();
  if(a==='tx'){w.querySelectorAll('[data-pa=tx]').forEach(x=>x.setAttribute('aria-checked',String(x===b)));const iw=w.querySelector('#payInstW');if(iw)iw.hidden=b.dataset.v!=='inst';return}
  if(a==='cardFail'){root.PosData.log('cardFail',{amt:PayCalc.remaining(gross,S.pays,S.debt)});S.m='';S.err='הכרטיס נדחה. בחרו אמצעי תשלום אחר.';draw();return}
  if(a==='void'){const i=+b.dataset.i,p=S.pays[i];const ap=await U().approve({role:ctx.role,need:cfg('payVoidRole'),text:'ביטול תשלום'});if(!ap.ok)return;if(p.cardTx&&!(await termVoid(p)))return;root.PosData.log('payVoid',{m:p.m,amt:p.amt,by:ap.by});S.pays.splice(i,1);draw();return}
  if(a==='debt'){const r=PayCalc.toDebt(gross,S.pays,S.debt,ctx.cust,{partialPay:cfg('partialPay')});if(!r.ok){S.err=r.err;draw();return}S.debt=r.debt;
   if(PayCalc.isClosed(gross,S.pays,S.debt)){const c=PayCalc.close(gross,S.pays,S.debt);done({pays:S.pays,chg:c.chg,debt:c.debt});return}draw();return}
  if(a==='undebt'){S.debt=0;draw();return}});
 w.addEventListener('change',ev=>{if(ev.target.id==='payTx'){const iw=w.querySelector('#payInstW');if(iw)iw.hidden=ev.target.value!=='inst'}});
 w.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&ev.target.tagName==='INPUT'&&S.m){ev.preventDefault();addP()}});
 if(ctx.quick==='card'&&(cfg('payOn')||[]).includes('card'))S.m='card';
 /* 16.12.2026: הכפתור שנלחץ במסך המכירה – הלשונית שלו פתוחה (אשראי: במסוף מחובר – המסוף, לפי termLoad למעלה) */
 {const st=ctx.start,on=cfg('payOn')||[];if(st&&!ctx.quick){if(st==='debt')S.m='debt';else if(on.includes(st))S.m=st}}
 draw();
 if(ctx.quick==='cash'&&(cfg('payOn')||[]).includes('cash')){S.m='cash';addP(cDue().due)}})}
/* 14.12.2026: זיכוי במסוף להחזרה שאושרה בשרת (רק 'pinpad' – המסוף במחשב החנות). o={ret, amt}. השרת בודק שהסכום = ההחזר באשראי, ושזיכוי
   אחד בלבד. הלקוח מעביר שוב את הכרטיס במסוף. → 'ok' | 'fail' | 'skip' (לא pinpad / הקופאי ויתר – זיכוי ידני במסוף, כמו קודם) */
async function termRefund(o){const{E,fmt}=U();
 if(!o||!o.ret||!(o.amt>0)||(await termLoad())!=='pinpad')return'skip';
 const dev=myDev(),inst=lsg('lp-pos-inst')||'';if(!dev)return'skip';
 if(!(await U().confirmBox('להעביר זיכוי של '+fmt(o.amt)+' למסוף? הלקוח יעביר את הכרטיס במסוף.','זיכוי במסוף')))return'skip';
 const R=U().UI.root||document.body,w=document.createElement('div');w.className='pos-modal';w.setAttribute('role','dialog');w.setAttribute('aria-modal','true');w.setAttribute('aria-label','זיכוי במסוף');
 w.innerHTML=`<div class="pos-card"><div class="pos-sh"><h2>זיכוי במסוף: ${E(fmt(o.amt))}</h2></div><p class="pos-ask" id="trMsg">שולח למסוף…</p><button class="pos-b g" id="trStop">ביטול</button></div>`;
 R.append(w);U().UI.stack.push(w);let stop=false;w._close=()=>{stop=true};w.querySelector('#trStop').addEventListener('click',()=>{stop=true});
 const msg=t=>{const m=w.querySelector('#trMsg');if(m)m.textContent=t};
 const end=(t,k)=>{w.remove();U().UI.stack=U().UI.stack.filter(x=>x!==w);U().toast(t,k==='ok'?'ok':'bad');return k};
 const ref=refId(),id=dev+'_'+ref,data={dev,inst,amt:o.amt,ref,ret:o.ret};
 let r=null,er=null;
 try{r=await fnc('posCardStart',data)}catch(e){er=e}
 if(!r&&!sure(er)){try{r=await fnc('posCardStart',data);er=null}catch(e){er=e}}
 if(!r){if(!sure(er))try{await fnc('posCardCancel',{id})}catch(e){}return end((er&&er.message||'אין חיבור לשרת')+' – הזיכוי לא בוצע. אפשר לזכות ידנית במסוף.','fail')}
 msg('הלקוח מעביר את הכרטיס במסוף…');const t0=Date.now();
 while(r.st==='wait'||r.st==='unk'){
  if(stop||Date.now()-t0>TERM_TMO){let c=null;try{c=await fnc('posCardCancel',{id})}catch(e){}
   if(c&&c.st==='ok'){r=c;break}
   if(c&&c.st==='cancel')return end('הזיכוי בוטל'+why(c)+' – לא זוכה.','fail');
   return end('הזיכוי כבר נשלח למסוף – בדקו במסוף אם עבר. אל תזכו שוב לפני שבודקים.','fail')}
  await sleep(TERM_POLL);
  if(stop)continue;
  try{r=await fnc('posCardStatus',{id})}catch(e){}
 }
 if(r.st==='ok'){root.PosData.log('cardRef',{amt:r.amt,id:r.id,ret:o.ret});return end('הזיכוי במסוף אושר: '+fmt(r.amt)+(r.last4?' (כרטיס '+r.last4+')':''),'ok')}
 return end((r.st==='no'?'המסוף לא אישר את הזיכוי':r.st==='cancel'?'הזיכוי בוטל':(r.msg||'שגיאה בזיכוי'))+(r.msg&&r.st!=='unk'?' ('+r.msg+')':'')+'. אפשר לזכות ידנית במסוף.','fail')}
root.PosPay={open,PayCalc,termRefund};
})(typeof window!=='undefined'?window:globalThis);
