/* POS:LOCK – מחשב קופה נעול ומוכר בקוד (16.12.2026, הכרעות בעל העסק). נטען אחרי pos-shift.js ו-pos-w2.js. מתג 'pos' כבוי – לא משנה כלום.
   קופה נעולה (המחשב של החנות, Chrome, בדרך כלל עם חשבון עובד ייעודי "קופה" שיש לו רק הרשאת קופה):
     • מדליקים במסך "קופה" (כל מי שמוכר בקופה, במחשב – לא באפליקציה בטלפון). אפשר רק כשלבעל העסק יש קוד קופה (posAuth op 'owner').
       נשמר במכשיר לכל עסק: localStorage 'lp-pos-lock' = { [bizId]: { on, at, by } }.
     • בזמן נעילה מותרים רק: הקופה (V.pos ומסך המכירה – תשלום, החזרה, השהיות, הדפסת קבלה), שעון הנוכחות (posClk), משמרת ומזומן
       (posShift – פתיחה, תנועות, X / Z), (15.12: בלי חלון המדפסת והציוד – רק אחרי פתיחת הנעילה). כל מסך אחר מוחזר לקופה (שומר על render),
       התפריטים, הסרגלים וכפתורי הכותרת מוסתרים, לחיצות מחוץ לתוכן נחסמות, התנתקות חסומה (בדפדפן היא מוחקת את כל האחסון – גם את התור
       של מכירות שלא נשלחו), "חזרה" של הדפדפן לא יוצאת מהאפליקציה, והחזרה האוטומטית לבית אחרי חצי שעה (idle-home.js) לא פועלת.
       תחנת הדפסת הקבלות (pos-rstation.js) ממשיכה לרוץ ברקע כרגיל.
     • יציאה: קוד הקופה של בעל העסק – נבדק בשרת (posAuth op 'owner', מונה ונעילה משלו). אחרי הפתיחה – הצעה להתנתק.
     • הנעילה היא שכבת נוחות במכשיר. ההגנה על הנתונים – ההרשאות של החשבון המחובר (חוקי השרת). לכן במחשב קופה – חשבון ייעודי עם הרשאת קופה בלבד.
   מוכר בקוד (בזמן נעילה): לפני תשלום / החזרה העובד מקליד את קוד השעון האישי שלו (4 ספרות) → posAuth op 'seller' → { card, name, tok }.
     המוכר נשמר במכשיר (localStorage 'lp-pos-seller') עד החלפה, נעילה / פתיחה, או 15 דקות בלי שימוש. בפס העליון של הקופה: "מוכר: <שם>" + "החלפה".
     כל מכירה / החזרה נשלחת עם ecTok (רק לשרת שמכיר – PosData.cap('ec')); השרת רושם ec / ecn מתוך האסימון החתום. הקבלה – "קופאי <שם המוכר>".
     בלי רשת (או שרת ישן) – אפשר "המשך בלי מוכר": המכירה נרשמת על החשבון המחובר, כמו היום. */
(function(root){
'use strict';
const LK='lp-pos-lock',SK='lp-pos-seller',IDLE=15*60000;
/* 15.12.2026 (בעל העסק): הקוד של העובד הוא לשעון הנוכחות בלבד. הקופה פתוחה – כל עובד מוכר בלי קוד. "מוכר בקוד" כבוי (הקוד נשאר, לא בשימוש) */
const SELLER_ON=false;
const OK_V=['pos','posClk','posShift'];
/* ---------- פונקציות טהורות (גם לבדיקות: window._posLock) ---------- */
const allowed=v=>OK_V.includes(v);
function rd(ls){try{const o=JSON.parse(ls(LK)||'null');return o&&typeof o==='object'&&!Array.isArray(o)?o:{}}catch(e){return{}}}
const isOn=(ls,biz)=>{if(!biz)return false;const x=rd(ls)[biz];return!!(x&&typeof x==='object'&&x.on===true)};
const put=(ls,biz,v)=>{const o=rd(ls);if(v)o[biz]=v;else delete o[biz];return JSON.stringify(o)};
const sellerOk=(s,biz,uid,now)=>!!(s&&typeof s==='object'&&biz&&s.biz===biz&&s.uid===uid&&typeof s.tok==='string'&&s.tok&&Number.isInteger(s.exp)&&s.exp>now+60000&&Number.isInteger(s.last)&&now-s.last<IDLE);
root._posLock={allowed,isOn,put,sellerOk,OK_V,IDLE};
if(typeof document==='undefined'||typeof V==='undefined'||typeof ACT==='undefined')return;

/* ---------- סביבה ---------- */
const lsf=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch(e){return null}};
const inApp=()=>{try{return((typeof isA==='function'&&isA())||(typeof isW==='function'&&isW()))&&!!SY.bizId&&!SY.mg}catch(e){return false}};
const on=()=>inApp()&&isOn(lsf,SY.bizId);
const posOn=()=>{try{return bzF('pos')&&bzB()&&!SY.mg}catch(e){return false}};
const seller=()=>{try{if(SY&&SY.sa)return true;if(!isW()&&!isA())return false;return wp('pos')||wp('posMgr')}catch(e){return false}};
const nat=()=>{try{return typeof isNat==='function'&&isNat()}catch(e){return false}};
const fn=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return root.fnCall(n,d)};
function myDev(){try{const o=JSON.parse(lsf('lp-pos-dev')||'null');return o&&o.bizId===SY.bizId&&/^K[1-9][0-9]{0,3}$/.test(o.dev||'')?o.dev:''}catch(e){return''}}
const msgOf=e=>(e&&e.message)||'הפעולה נכשלה';
const why=e=>(e&&(e.reason||(e.details&&e.details.reason)))||'';
const askP=(msg,ok)=>new Promise(r=>ask(msg,()=>r(true),ok));
const posOpenNow=()=>!!document.getElementById('pos')&&document.body.classList.contains('pos-on');
const stackN=()=>{try{return root.PosUI?root.PosUI.UI.stack.length:0}catch(e){return 0}};
const say=t=>{try{if(posOpenNow()&&root.PosUI)root.PosUI.toast(t);else toast(t)}catch(e){}};
const LOCK_MSG='המחשב נעול למצב קופה. לפתיחה – "פתיחת הנעילה" עם קוד הבעלים';

/* ---------- המוכר הנוכחי ---------- */
let SEL=null,SKIP=0,lastW=0;
function selGet(){if(!inApp())return null;const n=Date.now();if(SEL===null){try{SEL=JSON.parse(lsf(SK)||'null')}catch(e){SEL=null}if(SEL===null)SEL=false}
 if(!SEL)return null;let ok=false;try{ok=sellerOk(SEL,SY.bizId,SY.uid,n)}catch(e){}
 if(!ok){const idle=Number.isInteger(SEL.last)&&n-SEL.last>=IDLE;selClear();if(idle&&on())say('המוכר נוקה אחרי 15 דקות בלי פעילות. הקלידו קוד מוכר כדי להמשיך');return null}
 return SEL}
function selSet(r){SKIP=0;SEL={biz:SY.bizId,uid:SY.uid,card:String(r.card||''),name:String(r.name||'').slice(0,60),tok:String(r.tok||''),exp:+r.exp||0,last:Date.now()};lsf(SK,JSON.stringify(SEL));paint()}
function selClear(){SEL=false;lsf(SK,null);paint()}
const skipOk=()=>SKIP&&Date.now()-SKIP<IDLE;
const selOk=()=>!SELLER_ON||!!selGet()||skipOk();
function touch(){if(!SEL&&SEL!==null)return;const s=selGet();if(!s)return;const n=Date.now();s.last=n;if(n-lastW>15000){lastW=n;lsf(SK,JSON.stringify(s))}}
['pointerdown','keydown'].forEach(t=>document.addEventListener(t,()=>{try{if(on())touch()}catch(e){}},{capture:true,passive:true}));
setInterval(()=>{try{selGet();if(on()&&!document.body.classList.contains('pos-lock'))document.body.classList.add('pos-lock')}catch(e){}},20000);

/* שם המוכר במסך המכירה: הקבלה ("קופאי …") נבנית מ-S.sess.cashier.no – בזמן שיש מוכר זה השם שלו; אחר כך חוזר לשם החשבון */
function sessPaint(){try{const S=root.POS_DEBUG&&root.POS_DEBUG.S,c=S&&S.sess&&S.sess.cashier;if(!c)return;if(c.no0===undefined)c.no0=c.no;const s=SEL||null;c.no=s?s.name:c.no0}catch(e){}}
function chip(){if(!SELLER_ON)return;const w=document.querySelector('#pos #posTop .pos-who');if(!w)return;let x=w.querySelector('.plk-sel');
 if(!on()){if(x)x.remove();return}
 const s=SEL||null,b=w.querySelector('b'),t=s?'מוכר: '+s.name:'אין מוכר';if(b&&b.textContent!==t)b.textContent=t;
 if(!x){x=document.createElement('button');x.type='button';x.className='pos-b g plk-sel';x.dataset.plk='sel';x.style.cssText='min-height:40px;padding:4px 10px;font-size:.9rem';if(b&&b.nextSibling)w.insertBefore(x,b.nextSibling);else w.append(x)}
 const bt=s?'החלפת מוכר':'הקלדת קוד מוכר';if(x.textContent!==bt){x.textContent=bt;x.setAttribute('aria-label',s?'החלפת מוכר – עכשיו '+s.name:'הקלדת קוד מוכר')}}
function paint(){sessPaint();chip();try{const el=document.getElementById('plkBar');if(el)el.outerHTML=barH()}catch(e){}}
let MO=null;
function hookTop(){const t=document.querySelector('#pos #posTop');if(!t||typeof MutationObserver==='undefined')return;if(MO)MO.disconnect();MO=new MutationObserver(()=>chip());MO.observe(t,{childList:true});chip()}

/* ---------- חלון קוד המוכר ---------- */
let ASK=null;const KEYS=['1','2','3','4','5','6','7','8','9','c','0','bs'];
function selAsk(){if(ASK)return ASK;ASK=new Promise(res=>{const U=root.PosUI,inPos=posOpenNow()&&!!U;const host=inPos?(U.UI.root||document.body):document.body;
 const w=document.createElement('div');w.className='pos-modal';w.setAttribute('role','dialog');w.setAttribute('aria-modal','true');w.setAttribute('aria-label','קוד מוכר');if(!inPos)w.style.cssText='position:fixed;z-index:300';
 host.append(w);if(inPos)U.UI.stack.push(w);
 const st={code:'',busy:0,err:'',skip:false};
 const done=v=>{if(!w.isConnected)return;w.remove();if(inPos)U.UI.stack=U.UI.stack.filter(x=>x!==w);root.removeEventListener('keydown',kd,true);ASK=null;res(v)};
 w._close=()=>done(false);w._scan=()=>{};
 const off=()=>root.navigator.onLine===false;
 function draw(){const dots=[0,1,2,3].map(i=>i<st.code.length?'●':'○').join(''),s=SEL||null;
  w.innerHTML=`<div class="pos-card"><div class="pos-sh"><h2>מי מוכר?</h2></div><p class="pos-ask">הקלידו את הקוד האישי (4 ספרות) – אותו קוד של שעון הנוכחות.${s?' עכשיו: '+esc(s.name)+'.':''}</p>
  <div dir="ltr" aria-label="ספרות שהוקלדו: ${st.code.length} מתוך 4" style="font-size:2.2rem;letter-spacing:.5em;text-align:center;margin:4px 0 10px">${st.busy?'…':dots}</div>
  <div dir="ltr" role="group" aria-label="מקלדת" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:360px;margin:0 auto">${KEYS.map(k=>`<button type="button" class="pos-b${k==='c'||k==='bs'?' g':''}" style="min-height:60px;font-size:1.5rem;font-weight:700" data-k="${k}"${st.busy?' disabled':''} aria-label="${k==='c'?'ניקוי':k==='bs'?'מחיקת ספרה':k}">${k==='c'?'נקה':k==='bs'?'⌫':k}</button>`).join('')}</div>
  ${st.err?`<p class="pos-err" role="alert">${esc(st.err)}</p>`:''}
  ${off()||st.skip?'<p class="pos-note">אי אפשר לבדוק קוד עכשיו. אפשר למכור בלי מוכר – המכירה תירשם על החשבון המחובר, כמו היום.</p>':''}
  <div class="pos-row2" style="margin-top:10px"><button type="button" class="pos-b g" data-x="no">ביטול</button>${s?'<button type="button" class="pos-b g" data-x="clr">ניקוי המוכר</button>':''}${off()||st.skip?'<button type="button" class="pos-b g" data-x="none">המשך בלי מוכר</button>':''}</div></div>`}
 async function send(){if(st.busy||st.code.length!==4)return;const code=st.code;st.busy=1;st.err='';draw();
  try{const r=await fn('posAuth',{op:'seller',code,dev:myDev()||undefined});selSet(r);done(true);say('מוכר: '+r.name)}
  catch(e){const y=why(e);st.err=msgOf(e);st.skip=!!(e&&e.offline)||!y||['bad-op','internal','no-card-key','unavailable'].includes(y);st.busy=0;st.code='';if(w.isConnected)draw()}}
 function key(k){if(st.busy)return;st.err='';if(k==='c')st.code='';else if(k==='bs')st.code=st.code.slice(0,-1);else if(/^[0-9]$/.test(k)&&st.code.length<4)st.code+=k;draw();if(st.code.length===4)send()}
 function kd(e){if(!w.isConnected||stackTop()!==w&&inPos)return;const k=/^[0-9]$/.test(e.key)?e.key:e.key==='Backspace'?'bs':null;
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done(false);return}if(!k)return;e.preventDefault();e.stopPropagation();key(k)}
 const stackTop=()=>{try{const S=U.UI.stack;return S[S.length-1]}catch(e){return null}};
 w.addEventListener('click',ev=>{const b=ev.target.closest('[data-k],[data-x]');if(!b||!w.contains(b)||b.disabled)return;ev.stopPropagation();
  if(b.dataset.k)return key(b.dataset.k);const x=b.dataset.x;if(x==='no')return done(false);if(x==='clr'){selClear();return done(false)}if(x==='none'){SKIP=Date.now();paint();return done(true)}});
 root.addEventListener('keydown',kd,true);draw()});return ASK}

/* ---------- שמירה על המסכים בזמן נעילה ---------- */
try{const st=document.createElement('style');st.textContent='body.pos-lock .bar,body.pos-lock .wbar,body.pos-lock #dside,body.pos-lock header.top .ib:not(#bk),body.pos-lock #safab{display:none!important}body.pos-lock.dsb{padding-right:0}body.pos-lock.dsb .top{padding-inline:14px}body.pos-lock.dsb .sheet{right:0}';document.head.appendChild(st)}catch(e){}
function fixNav(){if(!on())return;let bad=!NAV.length||NAV[0].v!=='pos';for(const n of NAV)if(!n||!allowed(n.v))bad=true;
 if(bad){const keep=NAV.filter(n=>n&&allowed(n.v)&&n.v!=='pos');NAV=[{v:'pos'}].concat(keep.slice(-1))}
 try{if(A)sheetClose()}catch(e){}}
function barH(){const s=SEL||null,v=(typeof cur==='function'&&cur().v)||'pos',b=(k,t)=>`<button class="btn s${v===k?'':' g'}" data-a="plkGo" data-v="${k}"${v===k?' aria-current="page"':''}>${t}</button>`;
 return `<div class="card" id="plkBar" role="region" aria-label="מחשב קופה נעול" style="border-color:var(--acc)"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px"><b>מחשב קופה נעול</b>${SELLER_ON?`<small class="note">${s?'מוכר: '+esc(s.name):'אין מוכר'}</small>`:''}</div>
 <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">${b('pos','קופה')}${b('posClk','שעון נוכחות')}${b('posShift','משמרת ומזומן')}${SELLER_ON?`<button class="btn s g" data-a="plkSel">${s?'מוכר: '+esc(s.name)+' · החלפה':'קוד מוכר'}</button>`:''}<button class="btn s g" data-a="plkUn">פתיחת הנעילה</button></div></div>`}
function barIns(){const m=document.getElementById('main');if(!m||document.getElementById('plkBar'))return;m.insertAdjacentHTML('afterbegin',barH())}
function trap(){try{if(on()&&!(history.state&&history.state.plk))history.pushState({plk:1},'',location.href)}catch(e){}}
if(typeof render==='function'){const r0=render;render=function(){const L=on();if(L)fixNav();document.body.classList.toggle('pos-lock',L);const r=r0.apply(this,arguments);if(L){barIns();trap()}return r}}
if(typeof root.goBack==='function'){const g0=root.goBack;root.goBack=function(){if(!on())return g0.apply(this,arguments);const d=document.getElementById('dlg'),vw=document.getElementById('viewer');
 if(posOpenNow()||NAV.length>1||(d&&d.open)||(vw&&!vw.hidden))return g0.apply(this,arguments);return true}}
root.addEventListener('popstate',()=>{if(!on())return;try{history.pushState({plk:1},'',location.href)}catch(e){}try{goBack()}catch(e){}});
/* לחיצות: מחוץ לתוכן (כותרת, תפריטים, כפתור צף) – נחסמות; מעבר למסך שלא מותר – נחסם; התנתקות – נחסמת */
const NAV_A=['go','addGo','dsGo','kGo','tab','wtab'];
document.addEventListener('click',e=>{if(!on())return;const t=e.target;if(!t||!t.closest)return;
 const c=t.closest('#pos [data-plk="sel"]');if(c){e.preventDefault();e.stopPropagation();selAsk();return}
 /* בלי מוכר: תשלום והחזרה מחכים לקוד המוכר (אחר כך הלחיצה ממשיכה) */
 const p=t.closest('#pos [data-pa]'),pend=(()=>{try{return!!root.POS_DEBUG.S.pend}catch(x){return false}})();/* "שמירה חוזרת" של מכירה שכבר שולמה – לא עוצרים */
 if(p&&!pend&&!selOk()&&!p.disabled&&(p.dataset.pa==='pay'||(p.dataset.pa==='nav'&&p.dataset.v==='ret'))){e.preventDefault();e.stopPropagation();selAsk().then(ok=>{if(ok&&p.isConnected&&!p.disabled)p.click()});return}
 const el=t.closest('[data-a]');if(!el)return;const a=el.dataset.a;if(a==='back'||a.startsWith('plk'))return;
 const inOk=!!el.closest('#main,#dlg,#pos,.pos-modal');
 if(a==='syOut'||!inOk||a==='wtab'||(NAV_A.includes(a)&&!allowed(el.dataset.v||''))){e.preventDefault();e.stopPropagation();if(e.stopImmediatePropagation)e.stopImmediatePropagation();toast(LOCK_MSG)}},true);
/* F12 (תשלום מהמקלדת) בלי מוכר – קודם קוד המוכר */
root.addEventListener('keydown',e=>{try{if(e.key!=='F12'||!on()||selOk()||!posOpenNow()||stackN())return;e.preventDefault();e.stopPropagation();selAsk().then(ok=>{if(ok)say('המוכר נקבע – לחצו שוב על תשלום')})}catch(x){}},true);
{const so=ACT.syOut;if(typeof so==='function')ACT.syOut=function(){if(on()){toast(LOCK_MSG);return}return so.apply(this,arguments)}}

/* ---------- פעולות ---------- */
ACT.plkGo=el=>{const v=el.dataset.v;if(!allowed(v))return;NAV=[{v:'pos'}];if(v!=='pos')NAV.push({v});render(0)};
/* 15.12.2026: הגדרת המדפסת לחשבון הקופה הייעודי (אין לו "ניהול קופה") – רק כשהמחשב לא נעול */
ACT.plkHw2=()=>{if(on())return toast(LOCK_MSG);try{if(root.LpPosHw&&typeof root.LpPosHw.openPanel==='function')return root.LpPosHw.openPanel()}catch(e){}toast('אין חיבור לחומרה בגרסה הזו')};
/* 15.12.2026 (בעל העסק): בלי "מדפסת וציוד" במחשב הנעול – הגדרת המדפסת רק אחרי פתיחת הנעילה. תחנת ההדפסה ממשיכה לפעול. */
ACT.plkSel=()=>{selAsk()};
ACT.plkUn=()=>{dlg(`<h3 style="margin-top:0">פתיחת הנעילה</h3><p class="note">רק בעל העסק: הקלידו את קוד הקופה שלכם (הקוד ממסך "עובדים וקוד"). אחרי 5 קודים שגויים הפתיחה ננעלת ומנהלי העסק מקבלים התראה.</p>
 <form data-f="plkUnF"><label class="f"><span>קוד הבעלים</span><input name="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="off" dir="ltr" required autofocus></label><button class="btn w">פתיחה</button></form><button class="btn g w" style="margin-top:8px" data-a="closeDlg">ביטול</button>`)};
FRM.plkUnF=async f=>{const pin=String(f.elements.pin.value||'').trim();if(!/^[0-9]{4,8}$/.test(pin))return toast('כתבו את קוד הבעלים (ספרות)');
 const b=f.querySelector('button');if(b)b.disabled=true;
 try{await fn('posAuth',{op:'owner',pin,dev:myDev()||undefined});lsf(LK,put(lsf,SY.bizId,null));SKIP=0;selClear();document.body.classList.remove('pos-lock');
  dlg(`<h3 style="margin-top:0">הנעילה בוטלה</h3><p class="note">המחשב חזר למצב רגיל. אם החשבון המחובר הוא חשבון הקופה – מומלץ להתנתק לפני שעובדים כאן עם חשבון אחר. בהתנתקות בדפדפן כל הנתונים שבמחשב נמחקים, כולל מכירות שעוד לא נשלחו – ודאו קודם שהכול נשלח.</p><button class="btn w" data-a="syOut">התנתקות</button><button class="btn g w" style="margin-top:8px" data-a="closeDlg">להישאר מחובר</button>`);
  rerender()}
 catch(e){toast(msgOf(e));f.elements.pin.value=''}finally{if(b&&b.isConnected)b.disabled=false}};
ACT.plkOn=async el=>{if(!seller()||!posOn())return toast('אין לך הרשאת קופה');if(root.navigator.onLine===false)return toast('נעילה דורשת חיבור לרשת');
 el.disabled=true;try{const r=await fn('posAuth',{op:'owner'});if(!r||!r.has){toast('לבעל העסק עוד אין קוד קופה. בעל העסק קובע קוד במסך "עובדים וקוד", ואז אפשר לנעול');return}}
 catch(e){toast(why(e)==='bad-op'?'השרת עוד לא עודכן לקופה נעולה':msgOf(e));return}finally{el.disabled=false}
 if(!(await askP('לנעול את המחשב הזה למצב קופה? יוצגו רק הקופה, שעון הנוכחות, המשמרת והמדפסת. פתיחת הנעילה – רק בקוד הקופה של בעל העסק.','נעילה')))return;
 lsf(LK,put(lsf,SY.bizId,{on:true,at:Date.now(),by:SY.uid||''}));SKIP=0;selClear();NAV=[{v:'pos'}];render(0)};

/* כרטיס "נעילת המחשב" במסך הקופה (רק במחשב / דפדפן, כשלא נעול) */
{const o=V.pos;if(typeof o==='function')V.pos=function(){const r=o.apply(this,arguments);try{if(!on()&&!nat()&&posOn()&&seller()&&r&&typeof r.h==='string'&&!r.h.includes('התכונה לא פעילה')&&!r.h.includes('טוען'))
 r.h+='<div class="card"><h3 style="margin-top:0">מחשב קופה נעול</h3><p class="note" style="margin-top:0">למחשב של החנות: רק הקופה, שעון הנוכחות והמשמרת. כל עובד מוכר בלי קוד; הקוד האישי – לשעון הנוכחות בלבד. פתיחת הנעילה – רק בקוד הקופה של בעל העסק. מומלץ: חשבון עובד ייעודי עם הרשאת קופה בלבד. את המדפסת מגדירים לפני הנעילה.</p>'+(typeof dsKupa==='function'&&dsKupa()&&typeof dsPick==='function'?'<h3>צבעי התצוגה במחשב הזה</h3><p class="note" style="margin:2px 0 0">רק במחשב הזה. שאר המכשירים לא מושפעים.</p>'+dsPick(dsMine(),'dsMine','ברירת המחדל של העסק')+'<div style="height:12px"></div>':'')+'<button class="btn g w" data-a="plkHw2">מדפסת וציוד (מדפסת קבלות, תחנת הדפסה לטאבלט)</button><button class="btn g w" data-a="plkOn" style="margin-top:8px">נעילת המחשב למצב קופה</button></div>'}catch(e){}return r}}

/* מחשב שעוד לא רשום כקופה, עם חשבון עובד (החשבון הייעודי "קופה" לא רואה את "ניהול קופה"): רישום על קופה פנויה (posDev claim – כל מי שבקופה).
   אחר כך מנהל מאשר את המכשיר מרחוק ("ציוד ומכשירים"). קופה פנויה = פעילה ועוד לא רשומה על שום מכשיר; מנהל מוסיף אותה ב"ניהול קופה" (גם מהטלפון) */
const FREE={L:null,busy:0};
async function freeLoad(){if(FREE.busy)return;FREE.busy=1;try{const j=await fsx('/posdev?pageSize=200');FREE.L=((j&&j.documents)||[]).map(d=>Object.assign({id:idOf(d)},fvj({mapValue:d}))).filter(x=>x.st!=='retired'&&x.on===true&&!x.inst)}catch(e){FREE.L=[]}finally{FREE.busy=0;try{if(cur().v==='pos'&&!document.querySelector('#dlg[open]'))rerender()}catch(e){}}}
{const o=V.pos;if(typeof o==='function')V.pos=function(){const r=o.apply(this,arguments);try{if(!nat()&&posOn()&&seller()&&!(typeof isA==='function'&&isA())&&!myDev()&&r&&typeof r.h==='string'&&r.h.includes('המכשיר הזה עוד לא רשום כקופה')){
 if(FREE.L===null){freeLoad();r.h+='<div class="card"><div class="empty">טוען קופות פנויות…</div></div>'}
 else r.h+=`<div class="card"><h3 style="margin-top:0">רישום המחשב הזה כקופה</h3>${FREE.L.length?`<div style="display:flex;flex-wrap:wrap;gap:8px">${FREE.L.map(x=>`<button class="btn s g" data-a="posClaim" data-dev="${esc(x.id)}">${esc(x.name||x.id)} (${esc(x.id)})</button>`).join('')}</div>`:'<p class="note" style="margin:0">אין קופה פנויה. מנהל העסק מוסיף קופה במסך "ניהול קופה" (אפשר מהטלפון), ואז רושמים אותה כאן.</p>'}<p class="note">אחרי הרישום מנהל העסק מאשר את המכשיר במסך "ציוד ומכשירים".</p></div>`}}catch(e){}return r}}
root.addEventListener('lp-biz-change',()=>{FREE.L=null});

/* ---------- מסך המכירה: שם המוכר בפס העליון, ובקשת קוד מוכר בפתיחה ---------- */
function wrapOpen(){const o0=root.posOpen;if(typeof o0!=='function'||o0._plk)return;
 const f=async function(){const r=await o0.apply(this,arguments);try{selGet();sessPaint();hookTop();if(on()&&!selOk())setTimeout(()=>{if(posOpenNow()&&!selOk()&&!stackN())selAsk()},400)}catch(e){}return r};
 f._plk=1;root.posOpen=f;ACT.posOpen=()=>root.posOpen()}
wrapOpen();

/* ---------- המכירה וההחזרה: אסימון המוכר (pos-data.js שולח אותו רק לשרת שמכיר – cap 'ec') ---------- */
{const PD=root.PosData;if(PD&&!PD._plk){PD._plk=1;
 const s0=PD.saveSale;if(typeof s0==='function')PD.saveSale=function(sale){try{const s=selGet();if(s&&sale&&typeof sale==='object')sale=Object.assign({},sale,{ecTok:s.tok,ec:s.card,ecn:s.name,cashierNo:s.name})}catch(e){}return s0.call(this,sale)};
 const r0=PD.returnSrv;if(typeof r0==='function')PD.returnSrv=function(o){try{const s=selGet();if(s&&o&&typeof o==='object')o=Object.assign({},o,{ecTok:s.tok})}catch(e){}return r0.call(this,o)}}}

root.PosLock={on,seller:()=>selGet(),ask:selAsk,allowed};
root.addEventListener('lp-biz-change',()=>{SEL=null;SKIP=0});
})(typeof window!=='undefined'?window:globalThis);
/* /POS:LOCK */
