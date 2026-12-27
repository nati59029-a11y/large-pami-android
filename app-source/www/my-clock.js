/* 27.12.2026: "שעון נוכחות" בבית של כל עובד וכל מנהל – 4 ספרות של העובד ואז "כניסה" או "יציאה" (posClock op 'code', act). המנהל יכול לכבות (kp). אם גם ההחתמה האישית פעילה – היא מתחת.
   שעון נוכחות של העובד מהטלפון שלו (24.12.2026, בקשת בעל העסק). כבוי עד שהמנהל מפעיל ("שכר חודשי – כל העובדים" ← "החתמה מהטלפון של העובד").
   posClock op 'status' / 'in' / 'out' – העובד על עצמו בלבד. שעון אחד עם כספית: מי שנכנס בכספית רואה "יציאה" (השרת קורא מה שהרובוט העלה, בדרך כלל תוך חצי שעה),
   ואם זה עוד לא הגיע – "נכנסתי בכספית – להחתים יציאה" (xo). השעה נקבעת בשרת, לא בטלפון. משתמש ב: V, ACT, isW, bzF, bzB, fnCall, ico, go, cur, rerender, ask, toast, esc. */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined')return;
const fnCall=(n,d)=>{if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const K={code:'',busy:0,res:null,err:''};let kT=0;
const X={st:null,at:0,ld:0,err:'',busy:0,res:null,b:''};
const big='style="min-height:64px;font-size:1.25rem"';
const ok=()=>{try{return (isW()||isA()||!!SY.sa)&&bzB()&&bzF('pos')&&!SY.mg}catch(e){return false}};
const any=s=>!!(s&&(s.self&&isW()||s.kp));
const who=()=>{try{return SY.bizId+'|'+SY.uid}catch(e){return''}};
const hm=t=>new Date(t).toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jerusalem'});
const mins=m=>Math.floor(m/60)+':'+String(m%60).padStart(2,'0');
async function load(f){if(X.b!==who()){X.st=null;X.at=0;X.res=null;K.code='';K.res=null;K.err='';X.b=who()}if(!ok()||X.ld||(!f&&Date.now()-X.at<5*60e3))return;X.ld=1;const had=any(X.st);X.err='';try{X.st=await fnCall('posClock',{op:'status'})}catch(e){X.err=e&&e.message||'השעון לא נטען'}X.at=Date.now();X.ld=0;
 try{if((cur().v==='myClk'||(cur().v==='home'&&any(X.st)!==had))&&!document.querySelector('#dlg[open]')&&!/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||''))rerender()}catch(e){}}
window.clkTile=()=>{if(!ok())return'';load();return X.b===who()&&any(X.st)?`<button class="tile" data-a="go" data-v="myClk">${ico('clock')}שעון נוכחות</button>`:''};
V.myClk=()=>{const T='שעון נוכחות';if(!ok())return{t:T,h:'<div class="empty">השעון לא זמין בעסק הזה</div>'};load();const s=X.st;
 if(!s)return{t:T,h:X.err?`<div class="card"><p class="note">${esc(X.err)}</p><button class="btn g w" ${big} data-a="mckRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'};
 if(!any(s))return{t:T,h:'<div class="empty">ההחתמה באפליקציה לא פעילה. אפשר להחתים בכספית או בקופה.</div>'};
 const kp=s.kp?kpH():'';if(!s.self||!isW())return{t:T,h:kp};
 const t=s.open?s.open.in:s.cx||null,d=X.busy?' disabled':'';
 let h=X.res?`<div class="card" role="status" style="text-align:center;border-color:var(--inc)"><p style="margin:0;font-size:1.25rem"><b>${X.res.in1?'כניסה נרשמה':'יציאה נרשמה'}</b> בשעה <bdi dir="ltr">${hm(X.res.t)}</bdi></p>${Number.isInteger(X.res.min)?`<p class="note" style="margin:6px 0 0">${mins(X.res.min)} שעות במשמרת</p>`:''}</div>`:'';
 h+=`${kp?'<div class="sec"><h3>החתמה שלי, בלי קוד</h3></div>':''}<div class="card" style="text-align:center"><p style="font-size:1.15rem;margin:0 0 12px">${t?`נכנסת${s.open?'':' בכספית'} בשעה <b><bdi dir="ltr">${hm(t)}</bdi></b>`:'אין כניסה פתוחה'}</p>`;
 h+=t?`<button class="btn w" ${big} data-a="mckGo" data-v="out"${d}>החתמת יציאה</button>`:`<button class="btn w" ${big} data-a="mckGo" data-v="in"${d}>החתמת כניסה</button><button class="btn g w" style="min-height:48px;margin-top:10px" data-a="mckGo" data-v="xo"${d}>נכנסתי בכספית – להחתים יציאה</button>`;
 return{t:T,h:kp+h+'<p class="note" style="margin:12px 0 0">מחתימים פעם אחת בכניסה ופעם אחת ביציאה, בכספית או כאן. צריך חיבור לאינטרנט.</p></div>'}};
const kClear=ms=>{clearTimeout(kT);kT=setTimeout(()=>{K.res=null;K.err='';if(cur().v==='myClk'&&!document.querySelector('#dlg[open]'))rerender()},ms)};
function kpH(){const r=K.res,off=K.busy||K.code.length!==4?' disabled':'',kb='style="min-height:62px;font-size:1.6rem;font-weight:700"';
 const msg=r?`<div class="card" role="status" id="mckMsg" style="border-color:var(--inc);text-align:center"><p style="margin:0;font-size:1.35rem"><b>${esc(r.name)}</b> – ${r.act==='in'?'כניסה':'יציאה'} בשעה <bdi dir="ltr">${hm(r.act==='in'?r.in:r.out)}</bdi></p>${r.act==='out'?`<p class="note" style="margin:6px 0 0">${Number.isInteger(r.min)?mins(r.min)+' שעות במשמרת':'הכניסה תילקח מכספית'}</p>`:''}</div>`:K.err?`<div class="card" role="alert" id="mckMsg" style="border-color:var(--warn);text-align:center"><p style="margin:0;font-size:1.15rem">${esc(K.err)}</p></div>`:'';
 return`${msg}<div class="card" style="text-align:center"><p style="margin:0;font-size:1.1rem">הקלידו את 4 הספרות שלכם</p>
  <div dir="ltr" role="img" aria-label="הוקלדו ${K.code.length} מתוך 4 ספרות" style="font-size:2.4rem;letter-spacing:.45em;padding-left:.45em;margin:2px 0 8px">${K.busy?'…':[0,1,2,3].map(i=>i<K.code.length?'●':'○').join('')}</div>
  <div dir="ltr" role="group" aria-label="מקלדת" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:420px;margin:0 auto">${['1','2','3','4','5','6','7','8','9','c','0','bs'].map(k=>`<button type="button" class="btn g" ${kb} data-a="mckK" data-v="${k}"${K.busy?' disabled':''} aria-label="${k==='c'?'ניקוי':k==='bs'?'מחיקת ספרה':k}">${k==='c'?'נקה':k==='bs'?'⌫':k}</button>`).join('')}</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;max-width:420px;margin:12px auto 0"><button type="button" class="btn" ${big} data-a="mckC" data-v="in"${off}>כניסה</button><button type="button" class="btn" ${big} data-a="mckC" data-v="out"${off}>יציאה</button></div>
  <p class="note" style="margin:12px 0 0">אפשר להיכנס כאן ולצאת בכספית, או להפך. צריך חיבור לאינטרנט.</p>${(isA()||SY.sa)&&V.posStaff?'<button type="button" class="btn g w" style="min-height:48px;margin-top:10px" data-a="go" data-v="posStaff">קביעת קודים לעובדים</button>':''}</div>`}
function kKey(k){if(K.busy)return;if(K.res||K.err){K.res=null;K.err='';clearTimeout(kT)}if(k==='c')K.code='';else if(k==='bs')K.code=K.code.slice(0,-1);else if(/^[0-9]$/.test(k)&&K.code.length<4)K.code+=k;rerender()}
ACT.mckK=el=>kKey(el.dataset.v);
ACT.mckC=async el=>{if(!ok()||K.busy||K.code.length!==4)return;const code=K.code,act=el.dataset.v;K.busy=1;K.res=null;K.err='';rerender();
 try{K.res=await fnCall('posClock',{op:'code',code,act});kClear(8000)}catch(e){K.err=e&&e.message||'ההחתמה נכשלה';kClear(8000)}K.busy=0;K.code='';X.at=0;if(cur().v==='myClk'){rerender();window.scrollTo(0,0)}};
/* מקלדת המחשב: ספרות, Backspace, Esc. כניסה / יציאה – בכפתור */
document.addEventListener('keydown',e=>{try{if(cur().v!=='myClk'||!X.st||!X.st.kp||document.querySelector('#dlg[open]')||/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||'')||e.ctrlKey||e.metaKey||e.altKey)return;const k=/^[0-9]$/.test(e.key)?e.key:e.key==='Backspace'?'bs':e.key==='Escape'?'c':null;if(!k)return;e.preventDefault();kKey(k)}catch(x){}});
/* הבית של המנהל */
{const h=V.home;if(h)V.home=function(){const r=h.apply(this,arguments);try{const t=isW()?'':clkTile();if(t&&r&&typeof r.h==='string'){const d=`<div class="big2" id="mckHome" style="grid-template-columns:1fr;margin-top:12px">${t.replace('class="tile"','class="tile" style="aspect-ratio:auto;height:auto;min-height:68px;flex-direction:row;gap:10px;font-size:1.1rem"')}</div>`;r.h=/<div class="chips hacts"/.test(r.h)?r.h.replace(/(<div class="chips hacts")/,()=>d+'<div class="chips hacts"'):r.h+d}}catch(e){}return r}}
ACT.mckRe=()=>load(true);
async function send(v){if(X.busy)return;X.busy=1;X.res=null;rerender();try{const r=await fnCall('posClock',v==='xo'?{op:'out',xo:true}:{op:v});X.res={in1:v==='in',t:v==='in'?r.in:r.out,min:r.min}}catch(e){toast(e&&e.message||'ההחתמה נכשלה')}X.busy=0;X.ld=0;await load(true);rerender()}
ACT.mckGo=el=>{if(!ok())return;const v=el.dataset.v;if(v==='in')return send(v);ask(v==='xo'?'להחתים יציאה עכשיו? הכניסה תילקח מכספית.':'להחתים יציאה עכשיו?',()=>send(v),'יציאה')};
})();
