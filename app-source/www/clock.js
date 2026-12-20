/* שעון נוכחות (שלב 3, 19.12.2026; החלטות בעל המוצר 12, 20–25). קובץ עצמאי, נטען אחרי index.html. תוספת 'clock' כבויה / עסק legacy = לא מוסיף כלום.
   כל קריאה וכתיבה – רק דרך clkApi בשרת (functions/clock.js), שאוכף הרשאות, מיקום (עד 100 מטר – בשרת) וקודים. כאן רק מה מוצג.
   עובד: clkPin() בראש מסך הבית שלו – "כניסה" / "יציאה" / "יציאה להפסקה" / "חזרה מהפסקה" (רק אם השעון פעיל לו, בטלפון או בטלפון עם מיקום).
     V.clkMy – הדיווחים שלי בחודש, בקשת תיקון לדיווח (שעה + סיבה) ודיווח חסר, והבקשות שלי.
   מנהל: V.clk – היום (מי בעבודה), דוח חודשי (ייצוא אקסל / PDF דרך PayOut – הייצוא הקיים), לטיפול (בקשות תיקון), עובדים (שעון פעיל, אופן דיווח, קוד),
     הגדרות (תקן יומי ושעות נוספות, נקודת מיקום לכל סניף, מצב טאבלט). בקשות שממתינות – גם במסך "לטיפול" הכללי.
   מצב טאבלט: "הפוך מכשיר זה לשעון נוכחות של סניף X" – מסך מלא עם מקלדת ספרות (localStorage lpClkTab). עובד מקיש קוד → בוחר פעולה.
     יציאה ממצב טאבלט – רק בקוד האישי של המנהל המחובר (השרת בודק, עם מגבלת ניסיונות).
   שכר: clkPayBtn(s,m) במסך השכר החודשי – "ייבוא משעון הנוכחות" מוסיף שורות שעות (src:'clk', ck = מזהה הדיווח; לא מוחק ולא משנה שורות קיימות).
   רכיבי העיצוב הקיימים (.card .btn .chip .li .opt .tag .note .empty .f .sec .row .kg .k), משתני ערכת הנושא בלבד.
   משתמש ב: V, ACT, FRM, fnCall, esc, toast, dlg, closeDlg, ask, go, cur, rerender, isA, isW, bzF, bzB, SY, ico, fd, fld, mfmt, NOWM, dfmt, S, save, uid, PayOut, bzFP, brAll. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const on=()=>{try{return bzF('clock')&&typeof bzB==='function'&&bzB()&&!SY.mg&&(isA()||isW()||!!SY.sa)}catch(e){return false}};
const mgr=()=>{try{return isA()||!!(SY&&SY.sa)}catch(e){return false}};
const C={me:null,meAt:0,ld:{},tab:'now',m:'',rep:null,repM:'',reqs:null,reqAt:0,my:null,myM:'',myReqs:null,emps:null,cfg:null,now:null,err:'',busy:0};
const TK='lpClkTab';
const big='style="min-height:48px"',huge='style="min-height:60px;font-size:1.15rem;font-weight:700"';
const err=e=>toast(e&&e.message||'הפעולה נכשלה');
const TZ='Asia/Jerusalem';
const HMF=new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const DKF=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'});
const hm=t=>Number.isFinite(t)?HMF.format(new Date(t)):'';
const dk=t=>DKF.format(new Date(t));
const dur=m=>{m=Math.max(0,Math.round(m||0));return Math.floor(m/60)+':'+String(m%60).padStart(2,'0')};
const dm=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')?(typeof dfmt==='function'?dfmt(d):d):'';
const DN=['א׳','ב׳','ג׳','ד׳','ה׳','ו׳','ש׳'];
const dow=d=>new Date(d+'T12:00:00Z').getUTCDay();
const ACTN={in:'כניסה',out:'יציאה',bs:'יציאה להפסקה',be:'חזרה מהפסקה'};
const SRC={ph:'טלפון',gps:'טלפון עם מיקום',tab:'טאבלט',fix:'תיקון שאושר',mgr:'הוסף על ידי המנהל'};
const nowM=()=>typeof NOWM==='function'?NOWM():dk(Date.now()).slice(0,7);
const addM=(m,n)=>{let y=+m.slice(0,4),mo=+m.slice(5,7)-1+n;y+=Math.floor(mo/12);mo=((mo%12)+12)%12;return y+'-'+String(mo+1).padStart(2,'0')};
const mf=m=>typeof mfmt==='function'?mfmt(m):m;
const brN=id=>{try{const b=(typeof brAll==='function'?brAll():[]).find(x=>x.id===id);if(b)return b.name}catch(e){}const x=((C.me&&C.me.brs)||(C.cfg&&C.cfg.brs)||[]).find(b=>b.id===id);return x?x.name:id==='main'?'העסק':(id||'')};
const rr=v=>{try{if(cur().v===v&&!document.querySelector('#dlg[open]'))rerender()}catch(e){}};
async function once(k,fn){if(C.ld[k])return;C.ld[k]=1;try{await fn()}catch(e){C.err=e&&e.message||'הטעינה נכשלה'}finally{C.ld[k]=0}}

/* ---------- עובד: משבצת בבית ---------- */
const meLoad=()=>once('me',async()=>{C.me=await fnCall('clkApi',{op:'me'});C.meAt=Date.now();C.err='';try{if(isW()&&(cur().v==='wk'||cur().v==='home')&&!document.querySelector('#dlg[open]'))rerender()}catch(e){}});
window.clkPin=()=>{try{if(!on()||mgr()||!isW())return'';if(!C.me||Date.now()-C.meAt>120000){meLoad();if(!C.me)return''}
 const m=C.me;if(!m.on)return'';
 const my=`<button class="btn g" style="min-height:48px;width:100%;margin-top:8px" data-a="go" data-v="clkMy">${typeof ico==='function'?ico('clock'):''} הדיווחים שלי</button>`;
 if(!m.m.ph&&!m.m.gps)return`<div class="card" id="clk-pin"><b>שעון נוכחות</b><p class="note" style="margin:4px 0 0">הדיווח שלך – בטאבלט של הסניף, עם הקוד האישי.</p>${my}</div>`;
 const o=m.open,st=m.st,last=o&&o.brk&&o.brk.length?o.brk[o.brk.length-1]:null;
 const line=st==='in'?`בעבודה מ-<bdi dir="ltr">${hm(o.in)}</bdi>${o.br?' · '+esc(brN(o.br)):''}`:st==='brk'?`בהפסקה מ-<bdi dir="ltr">${hm(last&&last.s)}</bdi>`:'לא בעבודה';
 const B=(a,cls)=>`<button class="btn ${cls||''} grow" ${huge} data-a="clkPunch" data-v="${a}"${C.busy?' disabled':''}>${ACTN[a]}</button>`;
 const btns=st==='out'?B('in'):st==='in'?B('out','r')+B('bs','g'):B('be')+B('out','r');
 return`<div class="card" id="clk-pin" style="border-color:var(--acc)"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>שעון נוכחות</b><span class="tag ${st==='out'?'':'t3'}">${line}</span></div>
 ${m.m.gps&&!m.m.ph?'<p class="note" style="margin:6px 0 0">הדיווח בודק שאת/ה עד 100 מטר מהסניף – צריך לאשר גישה למיקום.</p>':''}
 <div class="row" style="margin-top:10px;gap:8px">${btns}</div>${my}</div>`}catch(e){return''}};
function getPos(){return new Promise((res,rej)=>{const g=navigator.geolocation;if(!g)return rej(new Error('המכשיר לא תומך במיקום. פנה/י למנהל'));
 g.getCurrentPosition(p=>res(p.coords),e=>rej(new Error(e&&e.code===1?'לא ניתנה הרשאה למיקום. אשר/י גישה למיקום לאפליקציה בהגדרות הטלפון ונסה/י שוב':'לא הצלחנו לקבל מיקום. בדוק/י שהמיקום (GPS) דלוק ונסה/י שוב')),{enableHighAccuracy:true,timeout:20000,maximumAge:0})})}
ACT.clkPunch=async el=>{const a=el.dataset.v;if(!ACTN[a]||C.busy||!C.me)return;C.busy=1;el.disabled=true;
 try{const d={op:'punch',act:a};if(C.me.m.gps&&!C.me.m.ph){toast('בודק מיקום…');const p=await getPos();d.lat=p.latitude;d.lng=p.longitude;if(Number.isFinite(p.accuracy))d.acc=Math.round(p.accuracy)}
  const mb=Array.isArray(SY&&SY.br)&&SY.br.length===1?SY.br[0]:'';if(mb&&!d.lat)d.br=mb;
  const r=await fnCall('clkApi',d);toast('✓ '+ACTN[a]+' נרשמה ב-'+hm(r.at));C.meAt=0;C.my=null;await meLoad()}
 catch(e){dlg(`<h3>הדיווח לא נרשם</h3><p>${esc(e&&e.message||'הפעולה נכשלה')}</p><div class="row"><button class="btn grow" ${big} data-a="closeDlg">הבנתי</button></div>`)}
 finally{C.busy=0;try{rerender()}catch(e){}}};

/* ---------- עובד: הדיווחים שלי ---------- */
const myLoad=()=>once('my',async()=>{const m=C.myM;const [r,q]=await Promise.all([fnCall('clkApi',{op:'rep',m}),fnCall('clkApi',{op:'reqs'})]);if(m!==C.myM)return;C.my=r;C.myReqs=q.reqs||[];C.err='';rr('clkMy')});
const recRow=(r,a,b)=>`<div class="li" style="cursor:default;flex-wrap:wrap"><div class="m"><b><bdi dir="ltr">${hm(r.in)}–${r.out?hm(r.out):'…'}</bdi> · ${dur(r.net)}</b><small>${[r.brk?'הפסקה '+r.brk+' דק׳':'',r.br?brN(r.br):'',SRC[r.src]||'',r.fx?'תוקן':''].filter(Boolean).map(esc).join(' · ')}</small></div>${a?`<button class="btn s g" ${big} data-a="${a}" data-id="${esc(r.id)}"${b||''}>${a==='clkReqNew'?'בקשת תיקון':'תיקון'}</button>`:''}</div>`;
const RQS={wait:['ממתין למנהל','t1'],ok:['אושר','t3'],no:['נדחה','']};
V.clkMy=()=>{const T='הדיווחים שלי';if(!on())return{t:T,h:'<div class="empty">שעון הנוכחות לא פעיל</div>'};
 if(!C.myM)C.myM=nowM();if(!C.my&&!C.ld.my)myLoad();
 let h=`<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px"><button class="btn g" ${big} data-a="clkMyM" data-d="-1">‹ הקודם</button><b>${esc(mf(C.myM))}</b><button class="btn g" ${big} data-a="clkMyM" data-d="1"${C.myM>=nowM()?' disabled':''}>הבא ›</button></div>`;
 if(!C.my)return{t:T,h:h+(C.err?`<div class="card"><p class="note">${esc(C.err)}</p><button class="btn g" ${big} data-a="clkMyRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>')};
 const e=(C.my.emps||[])[0];
 h+=`<button class="btn g w" ${big} data-a="clkReqNew">+ דיווח חסר (בקשה למנהל)</button>`;
 if(e)h+=`<div class="kg" style="margin:10px 0">${[['ימים',e.tot.days],['סה"כ שעות',dur(e.tot.net)]].map(([k,v])=>`<div class="k"><small>${k}</small><b>${v}</b></div>`).join('')}</div>`+e.days.slice().reverse().map(d=>`<div class="sec"><h3>${DN[dow(d.d)]} ${esc(dm(d.d))} · ${dur(d.net)}</h3></div>`+d.recs.map(r=>recRow(r,'clkReqNew')).join('')).join('');
 else h+='<div class="empty">אין דיווחים בחודש הזה</div>';
 const Q=C.myReqs||[];if(Q.length)h+='<div class="sec"><h3>הבקשות שלי</h3></div>'+Q.slice(0,30).map(q=>`<div class="li" style="cursor:default"><div class="m"><b>${esc(dm(q.day))} · <bdi dir="ltr">${hm(q.in)}–${q.out?hm(q.out):'…'}</bdi></b><small>${esc(q.note||'')}${q.ansNote?' · '+esc(q.ansNote):''}</small></div><span class="tag ${(RQS[q.st]||RQS.wait)[1]}">${(RQS[q.st]||RQS.wait)[0]}</span></div>`).join('');
 return{t:T,s:'שעון נוכחות',h}};
ACT.clkMyM=el=>{const n=addM(C.myM||nowM(),+el.dataset.d);if(n>nowM())return;C.myM=n;C.my=null;rerender()};
ACT.clkMyRe=()=>{C.err='';C.my=null;rerender()};
const findRec=id=>{for(const e of [].concat((C.my&&C.my.emps)||[],(C.rep&&C.rep.emps)||[]))for(const d of e.days)for(const r of d.recs)if(r.id===id)return Object.assign({d:d.d,uid:e.uid,name:e.name},r);return null};
const timeForm=(f,r,title,extra,note)=>dlg(`<h3>${title}</h3><form data-f="${f}"${r?` data-id="${esc(r.id)}"`:''}>${extra||''}${fld('תאריך','day',r?r.d:dk(Date.now()),'date','required')}<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${fld('כניסה','in',r?hm(r.in):'','time','required')}${fld('יציאה','out',r&&r.out?hm(r.out):'','time','')}</div><p class="note" style="margin-top:0">יציאה מוקדמת מהכניסה = למחרת. יציאה ריקה = עדיין בעבודה.</p>${fld(note,'note','','text','required maxlength="200"')}<div class="row" style="margin-top:8px"><button class="btn grow" ${big}>שליחה</button><button type="button" class="btn g grow" ${big} data-a="closeDlg">ביטול</button></div></form>`);
ACT.clkReqNew=el=>{const r=el.dataset.id?findRec(el.dataset.id):null;timeForm('clkReqF',r,r?'בקשת תיקון לדיווח':'דיווח חסר','',r?'מה לא נכון? (סיבה)':'סיבה (למשל: שכחתי לדווח)')};
FRM.clkReqF=async f=>{const x=fd(f),b=f.querySelector('button');b.disabled=true;
 try{const d={op:'req',day:x.day,in:x.in,out:x.out||'',note:x.note};if(f.dataset.id)d.rid=f.dataset.id;await fnCall('clkApi',d);closeDlg();toast('הבקשה נשלחה למנהל');C.my=null;rerender()}catch(e){err(e)}finally{b.disabled=false}};

/* ---------- מנהל ---------- */
window.clkTile=()=>on()&&mgr()?`<button class="tile" data-a="addGo" data-v="clk" style="font-size:1rem">${typeof ico==='function'?ico('clock'):''}שעון נוכחות${C.reqs&&C.reqs.length?` <span class="tag t1">${C.reqs.length}</span>`:''}</button>`:'';
const reqLoad=()=>once('reqs',async()=>{const r=await fnCall('clkApi',{op:'reqs'});C.reqs=r.reqs||[];C.reqAt=Date.now();rr('clk');rr('todo')});
const reqN=()=>{if(!on()||!mgr())return 0;if(!C.reqs||Date.now()-C.reqAt>60000)reqLoad();return C.reqs?C.reqs.length:0};
const TABS=[['now','היום'],['rep','דוח חודשי'],['req','לטיפול'],['emp','עובדים'],['cfg','הגדרות']];
const nowLoad=()=>once('now',async()=>{const t=Date.now();
 const r=await fnCall('clkApi',{op:'list',from:Math.floor(t-30*3600000),to:t+60000});C.now=(r.recs||[]).filter(x=>x.day===dk(t)||x.out===null);C.err='';rr('clk')});
const repLoad=()=>once('rep',async()=>{const m=C.m;const r=await fnCall('clkApi',{op:'rep',m});if(m!==C.m)return;C.rep=r;C.repM=m;C.err='';rr('clk')});
const empLoad=()=>once('emp',async()=>{const r=await fnCall('clkApi',{op:'emps'});C.emps=r.emps||[];C.err='';rr('clk')});
const cfgLoad=()=>once('cfg',async()=>{C.cfg=await fnCall('clkApi',{op:'cfg'});C.err='';rr('clk')});
const errBox=()=>`<div class="card"><p class="note">${esc(C.err)}</p><button class="btn g" ${big} data-a="clkRe">נסה שוב</button></div>`;
const wait=()=>C.err?errBox():'<div class="empty">טוען…</div>';
function tabNow(){if(!C.now){if(!C.ld.now)nowLoad();return wait()}
 const open=C.now.filter(x=>x.out===null),done=C.now.filter(x=>x.out!==null);
 const row=x=>{const b=x.brk&&x.brk.length&&x.brk[x.brk.length-1].e===null;return`<div class="li" style="cursor:default"><div class="m"><b>${esc(x.name||'עובד')}</b><small><bdi dir="ltr">${hm(x.in)}–${x.out?hm(x.out):'…'}</bdi>${x.br?' · '+esc(brN(x.br)):''} · ${esc(SRC[x.src]||'')}${x.loc&&Number.isFinite(x.loc.m)?' · '+x.loc.m+' מ׳ מהסניף':''}</small></div>${x.out?'':`<span class="tag ${b?'t1':'t3'}">${b?'בהפסקה':'בעבודה'}</span>`}</div>`};
 return`<div class="sec"><h3>בעבודה עכשיו (${open.length})</h3><button class="btn s g" data-a="clkRe">רענן</button></div>${open.map(row).join('')||'<p class="note">אף אחד לא מדווח כרגע.</p>'}<div class="sec"><h3>סיימו היום (${done.length})</h3></div>${done.map(row).join('')||'<p class="note">—</p>'}`}
function tabRep(){if(!C.m)C.m=nowM();
 let h=`<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px"><button class="btn g" ${big} data-a="clkRepM" data-d="-1">‹ הקודם</button><b>${esc(mf(C.m))}</b><button class="btn g" ${big} data-a="clkRepM" data-d="1"${C.m>=nowM()?' disabled':''}>הבא ›</button></div>`;
 if(!C.rep||C.repM!==C.m){if(!C.ld.rep)repLoad();return h+wait()}
 const E=C.rep.emps||[],c=C.rep.cfg||{};
 h+=`<div class="row" style="gap:8px;margin-bottom:8px"><button class="btn g grow" ${big} data-a="clkExp" data-v="xlsx">ייצוא לאקסל</button><button class="btn g grow" ${big} data-a="clkExp" data-v="pdf">ייצוא ל-PDF</button></div><button class="btn g w" ${big} data-a="clkAdd">+ הוספת דיווח חסר לעובד</button>
 <p class="note">תקן יומי ${c.std} שעות · ${c.ot1} השעות הבאות ${Math.round(c.r1*100)}% · מעבר ${Math.round(c.r2*100)}%. מעל ${c.wkh} שעות בשבוע – ${Math.round(c.r1*100)}%.${c.rest?` מנוחה (${esc(DN[c.rd]||'')}) וחגים – ${Math.round(c.rr*100)}%.`:''} הפסקות לא נספרות. (לא מאומת – לבדוק מול רו"ח)</p>`;
 if(!E.length)return h+'<div class="empty">אין דיווחים בחודש הזה</div>';
 return h+E.map(e=>`<details class="card" style="padding:10px 14px"><summary style="cursor:pointer;list-style:none;min-height:44px"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b>${esc(e.name)}</b><span>${dur(e.tot.net)} שעות</span></div><small class="note">${e.tot.days} ימים · רגילות ${dur(e.tot.reg)} · 125% ${dur(e.tot.o1)} · 150% ${dur(e.tot.o2)}${e.tot.ow?' · שבועיות '+dur(e.tot.ow):''}${e.tot.rs?' · מנוחה/חג '+dur(e.tot.rs):''}${e.tot.open?' · <span style="color:var(--bad)">דיווח פתוח</span>':''}${e.tot.long?' · <span style="color:var(--bad)">דיווח ארוך מ-16 שעות</span>':''}</small></summary>
 ${e.days.map(d=>`<div class="sec"><h3>${DN[dow(d.d)]} ${esc(dm(d.d))} · ${dur(d.net)}${d.o1||d.o2||d.ow||d.rs?` <small>(${[d.o1?'125%: '+dur(d.o1):'',d.o2?'150%: '+dur(d.o2):'',d.ow?'שבועיות: '+dur(d.ow):'',d.rs?'מנוחה/חג: '+dur(d.rs):''].filter(Boolean).join(' · ')})</small>`:''}</h3></div>`+d.recs.map(r=>recRow(r,'clkEdit')).join('')).join('')}
 <div class="row" style="gap:8px;margin-top:8px"><button class="btn s g grow" ${big} data-a="clkExp" data-v="xlsx" data-u="${esc(e.uid)}">אקסל לעובד</button><button class="btn s g grow" ${big} data-a="clkExp" data-v="pdf" data-u="${esc(e.uid)}">PDF לעובד</button></div></details>`).join('')}
function tabReq(){if(!C.reqs){reqLoad();return wait()}
 if(!C.reqs.length)return'<div class="empty">אין בקשות תיקון שממתינות ✓</div>';
 return C.reqs.map(q=>`<div class="card"><b>${esc(q.name||'עובד')}</b> · ${q.rid?'תיקון לדיווח':'דיווח חסר'}<div style="margin:6px 0">${esc(dm(q.day))} · <bdi dir="ltr">${hm(q.in)}–${q.out?hm(q.out):'…'}</bdi></div><p class="note" style="margin:0 0 8px">${esc(q.note||'')}</p><div class="row" style="gap:8px"><button class="btn grow" ${big} data-a="clkAns" data-id="${esc(q.id)}" data-v="1">✓ אישור</button><button class="btn r grow" ${big} data-a="clkAns" data-id="${esc(q.id)}" data-v="0">✗ דחייה</button></div></div>`).join('')}
const modeTxt=e=>[e.m.ph?'טלפון':'',e.m.gps?'טלפון עם מיקום':'',e.m.tab?'טאבלט':''].filter(Boolean).join(' · ')||'לא נבחר אופן דיווח';
function tabEmp(){if(!C.emps){if(!C.ld.emp)empLoad();return wait()}
 return'<p class="note">בעל העסק קובע לכל עובד: האם השעון פעיל, ואיך מותר לו לדווח. קוד אישי (4–6 ספרות) – לדיווח בטאבלט של הסניף.</p>'+C.emps.map(e=>`<button class="li" data-a="clkEmpEd" data-uid="${esc(e.uid)}" style="width:100%;font:inherit;color:inherit;text-align:inherit;cursor:pointer"><div class="m"><b>${esc(e.name)}${e.mgr?' <small>(מנהל)</small>':''}</b><small>${e.on?esc(modeTxt(e)):'השעון כבוי'}${e.hasCode?' · יש קוד':''}</small></div><span class="tag ${e.on?'t3':''}">${e.on?'פעיל':'כבוי'}</span></button>`).join('')}
function tabCfg(){if(!C.cfg){if(!C.ld.cfg)cfgLoad();return wait()}
 const c=C.cfg.cfg,brs=C.cfg.brs||[];
 let h=`<form class="card" data-f="clkCfgF"><b>שעות נוספות</b><p class="note">(לא מאומת – לבדוק מול רו"ח) ברירת המחדל: יום עבודה 8.6 שעות בשבוע של 5 ימים, 8 בשבוע של 6 ימים; שעתיים ראשונות מעל התקן 125%, ומעבר 150%; שעות רגילות מעל 42 בשבוע (מיום ראשון) – 125%; עבודה ביום המנוחה ובחגים שסימנתם – 150%. שעות המנוחה הן הערכה קבועה שאתם קובעים (כניסת/צאת שבת משתנות).</p>
 <label class="f"><span>ימי עבודה בשבוע</span><select name="wk"><option value="5"${c.wk===5?' selected':''}>5 ימים</option><option value="6"${c.wk===6?' selected':''}>6 ימים</option></select></label>
 <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${fld('תקן יומי (שעות)','std',String(c.std),'number','step="0.1" min="1" max="12" inputmode="decimal"')}${fld('שעות ב-125%','ot1',String(c.ot1),'number','step="0.5" min="0" max="12" inputmode="decimal"')}${fld('אחוז ראשון','r1',String(Math.round(c.r1*100)),'number','min="100" max="300" inputmode="numeric"')}${fld('אחוז שני','r2',String(Math.round(c.r2*100)),'number','min="100" max="400" inputmode="numeric"')}${fld('תקן שבועי (שעות)','wkh',String(c.wkh),'number','step="0.5" min="1" max="80" inputmode="decimal"')}${fld('אחוז מנוחה וחג','rr',String(Math.round(c.rr*100)),'number','min="100" max="400" inputmode="numeric"')}</div>
 <label class="cb" style="min-height:44px;display:flex;align-items:center;gap:8px"><input type="checkbox" name="rest" value="1"${c.rest?' checked':''}> חישוב יום מנוחה</label>
 <label class="f"><span>יום המנוחה</span><select name="rd">${DN.map((x,i)=>`<option value="${i}"${c.rd===i?' selected':''}>יום ${x}</option>`).join('')}</select></label>
 <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${fld('מתחיל ערב קודם בשעה','rS',c.rS,'time','')}${fld('נגמר ביום המנוחה בשעה','rE',c.rE,'time','')}</div>
 <div class="row"><button class="btn grow" ${big}>שמירה</button><button type="button" class="btn g grow" ${big} data-a="clkStd0">ברירת מחדל</button></div></form>
 <div class="card"><b>חגים (כל היום ב-${Math.round(c.rr*100)}%)</b><p class="note">החגים לא מחושבים לבד – סמנו כאן את התאריכים (עד 60).</p>${(c.hol||[]).map(d=>`<span class="chip on" style="display:inline-flex;align-items:center;gap:6px;margin:2px">${esc(dm(d))}<button type="button" class="btn s g" style="min-height:36px" data-a="clkHolDel" data-v="${esc(d)}" aria-label="הסרה">✕</button></span>`).join('')||'<p class="note">לא סומנו חגים.</p>'}
 <div class="row" style="gap:8px;margin-top:8px"><input type="date" id="clk-hol" class="grow" style="min-height:48px"><button type="button" class="btn g" ${big} data-a="clkHolAdd">הוספה</button></div></div>`;
 h+=`<div class="sec"><h3>מיקום הסניפים</h3></div><p class="note">לעובד שמדווח "טלפון עם מיקום": הדיווח מתקבל רק עד 100 מטר מהנקודה. עמדו בסניף ולחצו "השתמש במיקום הנוכחי". הבדיקה לא חסינה לזיוף מיקום בטלפון.</p>`+brs.map(b=>{const p=c.pts&&c.pts[b.id];return`<div class="li" style="cursor:default;flex-wrap:wrap"><div class="m"><b>${esc(b.name)}</b><small>${p?'נקבע ✓':'לא נקבע'}</small></div><button class="btn s g" ${big} data-a="clkPt" data-br="${esc(b.id)}">השתמש במיקום הנוכחי</button>${p?`<button class="btn s r" ${big} data-a="clkPtDel" data-br="${esc(b.id)}">מחיקה</button>`:''}</div>`}).join('');
 h+=`<div class="sec"><h3>מכשיר שעון נוכחות (טאבלט)</h3></div><div class="card"><p class="note" style="margin-top:0">המכשיר הזה יציג מסך מלא עם מקלדת ספרות. עובד מקיש את הקוד האישי ובוחר כניסה, יציאה או הפסקה. הדיווח נשמר עם הסניף שנבחר. כדי לצאת ממצב השעון צריך את הקוד האישי שלך (קובעים אותו בלשונית "עובדים").</p>
 <label class="f"><span>סניף</span><select id="clk-tab-br">${brs.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label><button class="btn w" ${big} data-a="clkTabOn">הפוך מכשיר זה לשעון נוכחות</button></div>`;
 return h}
V.clk=()=>{const T='שעון נוכחות';if(!on()||!mgr())return{t:T,h:'<div class="empty">המסך הזה זמין למנהל העסק בלבד</div>'};
 const n=reqN();
 const tabs=`<div class="chips" style="margin-bottom:10px">${TABS.map(([k,l])=>`<button class="chip ${C.tab===k?'on':''}" ${big} data-a="clkTab" data-v="${k}">${l}${k==='req'&&n?' <span class="tag t1">'+n+'</span>':''}</button>`).join('')}</div>`;
 const b=C.tab==='rep'?tabRep():C.tab==='req'?tabReq():C.tab==='emp'?tabEmp():C.tab==='cfg'?tabCfg():tabNow();
 return{t:T,s:'דיווחי כניסה ויציאה',h:tabs+b}};
ACT.clkTab=el=>{C.tab=el.dataset.v;C.err='';if(C.tab==='now')C.now=null;if(C.tab==='req')C.reqs=null;rerender()};
ACT.clkRe=()=>{C.err='';if(C.tab==='now')C.now=null;else if(C.tab==='rep')C.rep=null;else if(C.tab==='req')C.reqs=null;else if(C.tab==='emp')C.emps=null;else if(C.tab==='cfg')C.cfg=null;rerender()};
ACT.clkRepM=el=>{const n=addM(C.m||nowM(),+el.dataset.d);if(n>nowM())return;C.m=n;C.rep=null;rerender()};
ACT.clkAns=async el=>{const ok=el.dataset.v==='1',id=el.dataset.id;el.disabled=true;
 try{await fnCall('clkApi',{op:'ans',id,ok});toast(ok?'התיקון אושר':'הבקשה נדחתה');C.reqs=(C.reqs||[]).filter(q=>q.id!==id);C.rep=null;C.now=null}catch(e){err(e)}finally{el.disabled=false;rerender()}};
ACT.clkEdit=el=>{const r=findRec(el.dataset.id);if(!r)return;timeForm('clkEditF',r,'תיקון דיווח – '+esc(r.name),'','סיבה לתיקון (נשמרת ביומן)')};
ACT.clkAdd=async()=>{if(!C.emps)try{C.emps=(await fnCall('clkApi',{op:'emps'})).emps||[]}catch(e){return err(e)}
 timeForm('clkEditF',null,'הוספת דיווח חסר',`<label class="f"><span>עובד</span><select name="uid" required>${C.emps.map(e=>`<option value="${esc(e.uid)}">${esc(e.name)}</option>`).join('')}</select></label>`,'סיבה (נשמרת ביומן)')};
FRM.clkEditF=async f=>{const x=fd(f),b=f.querySelector('button');b.disabled=true;
 try{const d={op:'edit',day:x.day,in:x.in,out:x.out||'',note:x.note};if(f.dataset.id)d.id=f.dataset.id;else d.uid=x.uid;await fnCall('clkApi',d);closeDlg();toast('נשמר. הערכים הקודמים נשמרים ביומן');C.rep=null;C.now=null;rerender()}catch(e){err(e)}finally{b.disabled=false}};
ACT.clkEmpEd=async el=>{const u=el.dataset.uid;if(!C.emps)try{C.emps=(await fnCall('clkApi',{op:'emps'})).emps||[]}catch(e){return err(e)}
 const e=C.emps.find(x=>x.uid===u);if(!e)return toast('העובד לא נמצא ברשימת העובדים הפעילים');
 const cb=(n,l,v)=>`<label class="cb" style="min-height:44px;display:flex;align-items:center;gap:8px"><input type="checkbox" name="${n}" value="1"${v?' checked':''}> ${l}</label>`;
 dlg(`<h3>שעון נוכחות: ${esc(e.name)}</h3><form data-f="clkEmpF" data-uid="${esc(u)}">${cb('on','השעון פעיל לעובד',e.on)}<div class="sec"><h3>איך מותר לדווח (אפשר כמה)</h3></div>${cb('ph','טלפון',e.m.ph)}${cb('gps','טלפון עם מיקום (עד 100 מטר מהסניף)',e.m.gps)}${cb('tab','טאבלט בסניף (עם קוד אישי)',e.m.tab)}
 <p class="note">"טלפון" ו"טלפון עם מיקום" יחד = בלי בדיקת מיקום. רק "טלפון עם מיקום" = חובה להיות בסניף.</p>
 ${fld(e.hasCode?'קוד אישי חדש (ריק = בלי שינוי)':'קוד אישי (4–6 ספרות)','code','','password','inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off"')}${e.hasCode?cb('del','מחיקת הקוד הקיים',false):''}
 <div class="row" style="margin-top:8px"><button class="btn grow" ${big}>שמירה</button><button type="button" class="btn g grow" ${big} data-a="closeDlg">ביטול</button></div></form>`)};
FRM.clkEmpF=async f=>{const x=fd(f),u=f.dataset.uid,b=f.querySelector('button');
 const d={op:'setEmp',uid:u,on:!!x.on,m:{ph:!!x.ph,gps:!!x.gps,tab:!!x.tab}};
 if(x.code){if(!/^\d{4,6}$/.test(x.code))return toast('הקוד – 4 עד 6 ספרות');d.code=x.code}else if(x.del)d.code=null;
 if(d.on&&!d.m.ph&&!d.m.gps&&!d.m.tab)return toast('בחרו לפחות אופן דיווח אחד');
 b.disabled=true;try{const r=await fnCall('clkApi',d),e=(C.emps||[]).find(y=>y.uid===u);if(e)Object.assign(e,{on:r.on,m:r.m,hasCode:r.hasCode});closeDlg();toast('נשמר');if(u===SY.uid)C.me=null;rerender()}catch(e){err(e)}finally{b.disabled=false}};
FRM.clkCfgF=async f=>{const x=fd(f),b=f.querySelector('button'),n=v=>Number(String(v).replace(',','.'));
 const d={op:'setCfg',wk:+x.wk,std:n(x.std),ot1:n(x.ot1),r1:n(x.r1)/100,r2:n(x.r2)/100,wkh:n(x.wkh),rr:n(x.rr)/100,rest:!!x.rest,rd:+x.rd,rS:x.rS,rE:x.rE};
 if(![d.std,d.ot1,d.r1,d.r2,d.wkh,d.rr].every(Number.isFinite))return toast('מספר לא תקין');
 b.disabled=true;try{C.cfg=await fnCall('clkApi',d);C.rep=null;toast('נשמר');rerender()}catch(e){err(e)}finally{b.disabled=false}};
ACT.clkStd0=async()=>{try{C.cfg=await fnCall('clkApi',{op:'setCfg',std:null,ot1:null,r1:null,r2:null,wkh:null,rr:null,rest:true,rd:6,rS:'17:00',rE:'19:00'});C.rep=null;toast('הוחזרו ברירות המחדל');rerender()}catch(e){err(e)}};
const holSet=async L=>{try{C.cfg=await fnCall('clkApi',{op:'setCfg',hol:L});C.rep=null;rerender()}catch(e){err(e)}};
ACT.clkHolAdd=()=>{const i=document.getElementById('clk-hol'),v=i?i.value:'',L=(C.cfg&&C.cfg.cfg.hol)||[];if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return toast('בחרו תאריך');if(L.includes(v))return toast('התאריך כבר ברשימה');if(L.length>=60)return toast('אפשר עד 60 תאריכים');holSet(L.concat([v]))};
ACT.clkHolDel=el=>{const v=el.dataset.v,L=((C.cfg&&C.cfg.cfg.hol)||[]).filter(d=>d!==v);holSet(L)};
ACT.clkPt=async el=>{const br=el.dataset.br;el.disabled=true;try{toast('בודק מיקום…');const p=await getPos();if(Number.isFinite(p.accuracy)&&p.accuracy>100)toast('דיוק המיקום נמוך ('+Math.round(p.accuracy)+' מ׳). מומלץ לנסות שוב ליד חלון');
 C.cfg=await fnCall('clkApi',{op:'setPt',br,lat:p.latitude,lng:p.longitude});toast('מיקום הסניף נשמר');rerender()}catch(e){err(e)}finally{el.disabled=false}};
ACT.clkPtDel=el=>{const br=el.dataset.br;ask('למחוק את מיקום הסניף? עובדים עם "טלפון עם מיקום" לא יוכלו לדווח עד שייקבע מחדש.',async()=>{try{C.cfg=await fnCall('clkApi',{op:'setPt',br,del:true});rerender()}catch(e){err(e)}})};

/* ---------- ייצוא (הייצוא הקיים של השכר: PayOut._xlsx / PayOut._pdf – אותה שמירה/שיתוף) ---------- */
ACT.clkExp=async el=>{const fmt=el.dataset.v,u=el.dataset.u||'',P=window.PayOut;if(!C.rep||!P||typeof P._xlsx!=='function'||typeof P._pdf!=='function')return toast('הייצוא לא זמין');
 const E=(C.rep.emps||[]).filter(e=>!u||e.uid===u),m=C.rep.m,c=C.rep.cfg||{};if(!E.length)return toast('אין דיווחים לייצוא');
 const head=['עובד','תאריך','יום','כניסה','יציאה','הפסקות (דק׳)','נטו','רגילות','125%','150%','שבועיות','מנוחה/חג','סניף','אופן','הערה'];
 const mk=r=>[r.open?'דיווח פתוח – בלי יציאה':'',r.long?'מעל 16 שעות – נספרו 16':''].filter(Boolean).join('; ');
 const rows=[];E.forEach(e=>e.days.forEach(d=>d.recs.forEach((r,i)=>{const L=i===d.recs.length-1;rows.push([e.name,dm(d.d),DN[dow(d.d)],hm(r.in),r.out?hm(r.out):'פתוח',r.brk,dur(r.net),L?dur(d.reg):'',L?dur(d.o1):'',L?dur(d.o2):'',L?dur(d.ow):'',dur(r.rs),r.br?brN(r.br):'',SRC[r.src]||'',mk(r)])})));
 const sums=E.map(e=>[e.name,e.tot.days,dur(e.tot.net),dur(e.tot.reg),dur(e.tot.o1),dur(e.tot.o2),dur(e.tot.ow),dur(e.tot.rs),(e.tot.open?e.tot.open+' פתוחים ':'')+(e.tot.long?e.tot.long+' מעל 16 שעות':'')]);
 const pfx=(typeof bzFP==='function'?bzFP():'')+'Attendance_'+m+(u?'_'+String(u).slice(0,8):'');
 const note='תקן יומי '+c.std+' שעות; '+c.ot1+' שעות ב-'+Math.round(c.r1*100)+'%, מעבר '+Math.round(c.r2*100)+'%; מעל '+c.wkh+' שעות בשבוע – '+Math.round(c.r1*100)+'%'+(c.rest?'; מנוחה וחגים – '+Math.round(c.rr*100)+'%':'')+'. הפסקות לא נספרות. (לא מאומת – לבדוק מול רו"ח)';
 try{if(fmt==='xlsx')await P._xlsx(pfx,{'פירוט':[head].concat(rows),'סיכום':[['עובד','ימים','סה"כ','רגילות','125%','150%','שבועיות','מנוחה/חג','לבדיקה']].concat(sums).concat([[],[note]])});
  else await P._pdf(pfx,{title:'דוח שעות – '+mf(m),meta:[['עובדים',E.length],['הערה',note]],cols:[{h:'עובד',w:3},{h:'תאריך',w:2},{h:'כניסה',w:1.4},{h:'יציאה',w:1.4},{h:'הפסקה',w:1.2},{h:'נטו',w:1.2},{h:'125%',w:1.2},{h:'150%',w:1.2}],
   rows:rows.map(r=>[r[0],r[1]+' '+r[2],r[3],r[4]+(r[14]&&r[4]!=='פתוח'?' ⚠':''),r[5],r[6],r[8],r[9]]),blocks:[{title:'סיכום',lines:E.map(e=>[e.name+' · '+e.tot.days+' ימים',dur(e.tot.net)+' שעות (125%: '+dur(e.tot.o1)+', 150%: '+dur(e.tot.o2)+(e.tot.ow?', שבועיות: '+dur(e.tot.ow):'')+(e.tot.rs?', מנוחה/חג: '+dur(e.tot.rs):'')+')'+(e.tot.open||e.tot.long?' · לבדיקה: '+(e.tot.open?e.tot.open+' פתוחים ':'')+(e.tot.long?e.tot.long+' מעל 16 שעות (⚠)':''):''),true])}]})}catch(e){err(e)}};

/* ---------- "לטיפול" הכללי: בקשות תיקון שממתינות ---------- */
try{if(typeof todoC==='function'){const o=todoC;todoC=function(){const r=o();try{const n=reqN();r.clk=n;r.n+=n}catch(e){}return r}}}catch(e){}
{const o=V.todo;if(o)V.todo=function(){const r=o.apply(this,arguments);try{if(on()&&mgr()){const n=reqN();if(n&&r&&typeof r.h==='string')r.h=`<div class="sec"><h3>שעון נוכחות</h3></div><button class="opt" data-a="clkGoReq"><span>בקשות תיקון לדיווחים<small>עובדים ביקשו לתקן שעת כניסה או יציאה</small></span><span class="tag t1">${n}</span>${typeof ico==='function'?ico('chev'):''}</button>`+r.h}}catch(e){}return r}}
ACT.clkGoReq=()=>{C.tab='req';C.reqs=null;go('clk')};

/* ---------- מסך הרשאות העובד: קיצור להגדרות השעון ---------- */
{const o=ACT.admPerm;if(typeof o==='function')ACT.admPerm=function(el){const r=o.apply(this,arguments);try{if(on()&&mgr()){const f=document.querySelector('#dlg form[data-f=admPermSave]');if(f)f.insertAdjacentHTML('beforeend',`<button type="button" class="btn g w" style="min-height:48px;margin-top:8px" data-a="clkEmpEd" data-uid="${esc(el.dataset.uid)}">שעון נוכחות לעובד</button>`)}}catch(e){}return r}}

/* ---------- שכר: ייבוא שעות מהשעון (מוסיף שורות בלבד) ---------- */
window.clkPayBtn=(s,m)=>{try{if(!on()||!mgr()||!s||!s.pay||typeof s.pay.uid!=='string'||!s.pay.uid)return'';return`<button class="btn g w" style="min-height:48px;margin-bottom:8px" data-a="clkPayImp" data-sub="${esc(s.id)}" data-m="${esc(m)}">ייבוא שעות משעון הנוכחות</button>`}catch(e){return''}};
ACT.clkPayImp=async el=>{const sid=el.dataset.sub,m=el.dataset.m;let s=null;try{s=subById(sid)}catch(e){}if(!s||!s.pay||!s.pay.uid||typeof S==='undefined')return;el.disabled=true;
 try{const r=await fnCall('clkApi',{op:'rep',m,uid:s.pay.uid}),e=(r.emps||[])[0];if(!Array.isArray(S.wh))S.wh=[];
  const have=new Set(S.wh.filter(w=>w&&w.sub===sid&&w.ck).map(w=>w.ck));let n=0,open=0;
  const man=new Set(S.wh.filter(w=>w&&w.sub===sid&&w.src!=='clk'&&typeof w.d==='string').map(w=>w.d)),dup=new Set();
  for(const d of (e?e.days:[]))for(const x of d.recs){if(x.out===null){open++;continue}if(have.has(x.id))continue;if(man.has(d.d))dup.add(d.d);S.wh.push({id:uid(),sub:sid,d:d.d,in:hm(x.in),out:hm(x.out),brk:x.brk||0,src:'clk',ck:x.id,n:'שעון נוכחות'});n++}
  if(n)save();toast(n?'נוספו '+n+' שורות שעות מהשעון'+(open?' (דיווח פתוח לא יובא)':''):'אין שורות חדשות לייבוא'+(open?' (יש דיווח פתוח)':''));
  if(dup.size)setTimeout(()=>toast('שימו לב: ב-'+dup.size+' ימים יש גם שורת שעות ידנית ('+[...dup].sort().slice(0,5).map(dm).join(', ')+(dup.size>5?'…':'')+') – בדקו שאין כפילות'),2600);rerender()}catch(e){err(e)}finally{el.disabled=false}};

/* ---------- מצב טאבלט ---------- */
const DV='lpClkDev',devId=()=>{try{let v=localStorage.getItem(DV);if(!/^[A-Za-z0-9_-]{8,40}$/.test(v||'')){const a=new Uint8Array(12);crypto.getRandomValues(a);v=[...a].map(x=>x.toString(16).padStart(2,'0')).join('');localStorage.setItem(DV,v)}return v}catch(e){return undefined}};
const tabGet=()=>{try{const t=JSON.parse(localStorage.getItem(TK)||'null');return t&&typeof t.br==='string'&&t.b===SY.bizId?t:null}catch(e){return null}};
const K={code:'',who:null,mode:'code',msg:'',busy:0,lockT:0};
ACT.clkTabOn=async()=>{const sel=document.getElementById('clk-tab-br'),br=sel?sel.value:'';if(!br)return;
 try{if(!C.emps)C.emps=(await fnCall('clkApi',{op:'emps'})).emps||[]}catch(e){return err(e)}
 const me=C.emps.find(x=>x.uid===SY.uid);if(!me||!me.hasCode){toast('קודם קבעו לעצמכם קוד אישי בלשונית "עובדים" – הוא נדרש כדי לצאת ממצב השעון');C.tab='emp';return rerender()}
 const n=brN(br);ask(`להפוך את המכשיר הזה לשעון נוכחות של "${n}"? כדי לצאת צריך את הקוד האישי שלך.`,()=>{try{localStorage.setItem(TK,JSON.stringify({b:SY.bizId,br,n,at:Date.now()}))}catch(e){}tabShow()})};
function tabEl(){let d=document.getElementById('clk-tab');if(!d){d=document.createElement('div');d.id='clk-tab';d.setAttribute('dir','rtl');d.setAttribute('role','dialog');d.setAttribute('aria-label','שעון נוכחות');
 d.style.cssText='position:fixed;inset:0;z-index:2147483000;background:var(--bg,#111);color:var(--fg,#eee);overflow:auto;padding:16px;display:flex;flex-direction:column;align-items:center;gap:12px';document.body.appendChild(d)}return d}
function tabDraw(){const t=tabGet();if(!t)return tabHide();const d=tabEl();
 const pad=['1','2','3','4','5','6','7','8','9','⌫','0','✓'].map(k=>`<button class="btn ${k==='✓'?'':'g'}" style="min-height:72px;font-size:1.6rem;font-weight:700" data-a="clkKey" data-k="${k}"${K.busy?' disabled':''}>${k}</button>`).join('');
 let body;
 if(K.who&&K.mode==='code'){const W=K.who;body=`<div style="font-size:1.4rem;font-weight:700">שלום ${esc(W.name)}</div><div class="note">${W.st==='in'?'את/ה בעבודה':W.st==='brk'?'את/ה בהפסקה':'את/ה לא בעבודה'}</div>
  <div style="display:grid;gap:10px;width:100%;max-width:420px">${W.acts.map(a=>`<button class="btn ${a==='out'?'r':''}" style="min-height:72px;font-size:1.4rem;font-weight:700" data-a="clkTabAct" data-v="${a}"${K.busy?' disabled':''}>${ACTN[a]}</button>`).join('')}<button class="btn g" style="min-height:56px" data-a="clkKeyClr">ביטול</button></div>`}
 else body=`<div style="font-size:1.1rem">${K.mode==='exit'?'יציאה ממצב שעון – הקוד האישי של המנהל':'הקישו את הקוד האישי'}</div><div aria-live="polite" style="font-size:2.2rem;letter-spacing:.4em;min-height:3rem" dir="ltr">${'●'.repeat(K.code.length)||'&nbsp;'}</div>
  <div dir="ltr" style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;width:100%;max-width:420px">${pad}</div>`;
 d.innerHTML=`<div style="width:100%;max-width:420px;display:flex;justify-content:space-between;align-items:center"><b>${esc((typeof bzNm==='function'&&bzNm())||'')}</b><span class="tag">${esc(t.n||brN(t.br))}</span></div>
 <div style="font-size:3rem;font-weight:700" dir="ltr" id="clk-tab-time">${hm(Date.now())}</div>${K.msg?`<div class="card" style="width:100%;max-width:420px;text-align:center;font-size:1.15rem">${esc(K.msg)}</div>`:''}${body}
 <button type="button" style="margin-top:auto;min-height:44px;background:none;border:0;color:var(--mut,#999);text-decoration:underline;font:inherit" data-a="clkTabExit">${K.mode==='exit'?'חזרה לשעון':'יציאה ממצב שעון (מנהל)'}</button>`}
let tick=null,clr=null;
function tabShow(){if(!tabGet())return;K.code='';K.who=null;K.mode='code';K.msg='';tabDraw();if(!tick)tick=setInterval(()=>{const e=document.getElementById('clk-tab-time');if(e)e.textContent=hm(Date.now());else{clearInterval(tick);tick=null}},15000)}
function tabHide(){const d=document.getElementById('clk-tab');if(d)d.remove();if(tick){clearInterval(tick);tick=null}}
const later=(ms)=>{if(clr)clearTimeout(clr);clr=setTimeout(()=>{K.msg='';K.who=null;K.code='';if(document.getElementById('clk-tab'))tabDraw()},ms)};
ACT.clkKeyClr=()=>{K.code='';K.who=null;K.msg='';tabDraw()};
ACT.clkTabExit=()=>{K.mode=K.mode==='exit'?'code':'exit';K.code='';K.who=null;K.msg='';tabDraw()};
ACT.clkKey=async el=>{const k=el.dataset.k,t=tabGet();if(!t||K.busy)return;
 if(k==='⌫'){K.code=K.code.slice(0,-1);return tabDraw()}
 if(k!=='✓'){if(K.code.length<6)K.code+=k;K.msg='';return tabDraw()}
 if(!/^\d{4,6}$/.test(K.code)){K.msg='הקוד – 4 עד 6 ספרות';return tabDraw()}
 const code=K.code;K.busy=1;tabDraw();
 try{if(K.mode==='exit'){await fnCall('clkApi',{op:'tabExit',code,dev:devId()});try{localStorage.removeItem(TK)}catch(e){}K.busy=0;tabHide();toast('המכשיר יצא ממצב שעון הנוכחות');return}
  const r=await fnCall('clkApi',{op:'tabWho',code,br:t.br,dev:devId()});K.who={name:r.name,st:r.st,acts:r.acts||[],code};K.code='';later(30000)}
 catch(e){K.code='';K.msg=e&&e.message||'הפעולה נכשלה';later(8000)}finally{K.busy=0;if(document.getElementById('clk-tab'))tabDraw()}};
ACT.clkTabAct=async el=>{const a=el.dataset.v,t=tabGet();if(!t||!K.who||K.busy||!ACTN[a])return;K.busy=1;tabDraw();
 try{const r=await fnCall('clkApi',{op:'tab',code:K.who.code,act:a,br:t.br,dev:devId()});K.msg='✓ '+(r.name||K.who.name)+' – '+ACTN[a]+' ב-'+hm(r.at);K.who=null;later(4000)}
 catch(e){K.msg=e&&e.message||'הפעולה נכשלה';K.who=null;later(8000)}finally{K.busy=0;if(document.getElementById('clk-tab'))tabDraw()}};
/* אחרי טעינה / התחברות: מכשיר שסומן כשעון של העסק הזה, אצל מנהל מחובר – מסך השעון חוזר (גם אחרי סגירת האפליקציה) */
/* מפסיקים לנסות רק כשאין סימון טאבלט במכשיר, כשהמסך הוצג, או כשהתוספות כבר נטענו (on() אמת) – ולא מיד בהתחברות, לפני שהתוספות נטענו */
let tries=0;const boot=setInterval(()=>{tries++;try{let raw=null;try{raw=localStorage.getItem(TK)}catch(e){}if(!raw)return clearInterval(boot);
 if(SY&&SY.uid&&SY.bizId&&on()){if(tabGet()&&mgr()&&!document.getElementById('clk-tab'))tabShow();clearInterval(boot)}}catch(e){}if(tries>60)clearInterval(boot)},1000);
window.clkTabShow=tabShow;
})();
