/* שעון נוכחות של העובד מהטלפון שלו (24.12.2026, בקשת בעל העסק). כבוי עד שהמנהל מפעיל ("שכר חודשי – כל העובדים" ← "החתמה מהטלפון של העובד").
   posClock op 'status' / 'in' / 'out' – העובד על עצמו בלבד. שעון אחד עם כספית: מי שנכנס בכספית רואה "יציאה" (השרת קורא מה שהרובוט העלה, בדרך כלל תוך חצי שעה),
   ואם זה עוד לא הגיע – "נכנסתי בכספית – להחתים יציאה" (xo). השעה נקבעת בשרת, לא בטלפון. משתמש ב: V, ACT, isW, bzF, bzB, fnCall, ico, go, cur, rerender, ask, toast, esc. */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined')return;
const X={st:null,at:0,ld:0,err:'',busy:0,res:null,b:''};
const big='style="min-height:64px;font-size:1.25rem"';
const ok=()=>{try{return isW()&&bzB()&&bzF('pos')}catch(e){return false}};
const who=()=>{try{return SY.bizId+'|'+SY.uid}catch(e){return''}};
const hm=t=>new Date(t).toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jerusalem'});
const mins=m=>Math.floor(m/60)+':'+String(m%60).padStart(2,'0');
async function load(f){if(X.b!==who()){X.st=null;X.at=0;X.res=null;X.b=who()}if(!ok()||X.ld||(!f&&Date.now()-X.at<5*60e3))return;X.ld=1;const had=!!(X.st&&X.st.self);X.err='';try{X.st=await fnCall('posClock',{op:'status'})}catch(e){X.err=e&&e.message||'השעון לא נטען'}X.at=Date.now();X.ld=0;
 try{if((cur().v==='myClk'||(cur().v==='home'&&!!(X.st&&X.st.self)!==had))&&!document.querySelector('#dlg[open]')&&!/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||''))rerender()}catch(e){}}
window.clkTile=()=>{if(!ok())return'';load();return X.b===who()&&X.st&&X.st.self?`<button class="tile" data-a="go" data-v="myClk">${ico('clock')}שעון נוכחות</button>`:''};
V.myClk=()=>{const T='שעון נוכחות';if(!ok())return{t:T,h:'<div class="empty">המסך זמין לעובד בלבד</div>'};load();const s=X.st;
 if(!s)return{t:T,h:X.err?`<div class="card"><p class="note">${esc(X.err)}</p><button class="btn g w" ${big} data-a="mckRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'};
 if(!s.self)return{t:T,h:'<div class="empty">ההחתמה מהטלפון לא פעילה. אפשר להחתים בכספית או בקופה.</div>'};
 const t=s.open?s.open.in:s.cx||null,d=X.busy?' disabled':'';
 let h=X.res?`<div class="card" role="status" style="text-align:center;border-color:var(--inc)"><p style="margin:0;font-size:1.25rem"><b>${X.res.in1?'כניסה נרשמה':'יציאה נרשמה'}</b> בשעה <bdi dir="ltr">${hm(X.res.t)}</bdi></p>${Number.isInteger(X.res.min)?`<p class="note" style="margin:6px 0 0">${mins(X.res.min)} שעות במשמרת</p>`:''}</div>`:'';
 h+=`<div class="card" style="text-align:center"><p style="font-size:1.15rem;margin:0 0 12px">${t?`נכנסת${s.open?'':' בכספית'} בשעה <b><bdi dir="ltr">${hm(t)}</bdi></b>`:'אין כניסה פתוחה'}</p>`;
 h+=t?`<button class="btn w" ${big} data-a="mckGo" data-v="out"${d}>החתמת יציאה</button>`:`<button class="btn w" ${big} data-a="mckGo" data-v="in"${d}>החתמת כניסה</button><button class="btn g w" style="min-height:48px;margin-top:10px" data-a="mckGo" data-v="xo"${d}>נכנסתי בכספית – להחתים יציאה</button>`;
 return{t:T,h:h+'<p class="note" style="margin:12px 0 0">מחתימים פעם אחת בכניסה ופעם אחת ביציאה, בכספית או כאן. צריך חיבור לאינטרנט.</p></div>'}};
ACT.mckRe=()=>load(true);
async function send(v){if(X.busy)return;X.busy=1;X.res=null;rerender();try{const r=await fnCall('posClock',v==='xo'?{op:'out',xo:true}:{op:v});X.res={in1:v==='in',t:v==='in'?r.in:r.out,min:r.min}}catch(e){toast(e&&e.message||'ההחתמה נכשלה')}X.busy=0;X.ld=0;await load(true);rerender()}
ACT.mckGo=el=>{if(!ok())return;const v=el.dataset.v;if(v==='in')return send(v);ask(v==='xo'?'להחתים יציאה עכשיו? הכניסה תילקח מכספית.':'להחתים יציאה עכשיו?',()=>send(v),'יציאה')};
})();
