/* 21.12.2026 – אליאקספרס סבב 1 שלב F: רישום הקניות והזיכויים מאליאקספרס בהוצאות (S.tx) – במכשיר המנהל. קובץ עצמאי, נטען אחרי aex-req-ui.js.
   ההוצאות נשמרות במכשיר המנהל (S.tx + הגיבוי הקיים), ולכן השרת שומר תור (aexx – functions/lib/aex-fin.js) ומכשיר מנהל אחד קולט ממנו – בדפוס של
   sec-agent-act.js (שלב 7ב): aexLed q → claim (תפיסה אטומית – מכשיר אחד) → בניית הרשומה בדיוק כמו "שמור" בטופס ההוצאה הקיים (detHtml בטופס מנותק +
   CHG של השדות + readTx) → S.tx.push במזהה הקבוע 'aex_' + id + save() → fin. מזהה שכבר ב-S.tx (או בפנקס המקומי) לא נוסף שוב.
   שורה לכל מוצר: הספק = ספק אליאקספרס מהגדרות אליאקספרס (חובה – בלעדיו "לא נרשם – בחרו ספק"), הקטגוריה = הקטגוריה של כרטיס הספק (כמו כל הוצאת ספק),
   תאריך הקנייה, הסכום ששולם על השורה, מספר ההזמנה כמספר חשבונית (בלי מספר – "תעודת משלוח / חסר חשבונית"), ובהערה: שם המוצר, כמות, סוג המוצר והבקשה.
   קנייה ששולמה – עם תשלום "אשראי" באותו תאריך (שולם מיד בכרטיס). זיכוי – אותה רשומה בסכום שלילי (חשבונית זיכוי של ספק, kind 'credit' של readTx), בלי תשלום.
   מתי: בפתיחה, בחזרה מרקע, בכניסה למסכי אליאקספרס ובית, ואחרי "בוצעה קנייה" / "התקבל זיכוי" – לא יותר מפעם בדקה (אלא אם נקרא במפורש).
   במחשב / דפדפן – רק שורות שלא נקלטו בטלפון תוך 24 שעות (השרת מחליט). עובד – לא רץ בכלל. בקובץ הזה אין גישה ישירה ל-Firestore. */
(function(root){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const L={b:0,at:-1e9,again:0,off:0,L:[],man:[],busy:0};
const sy=()=>typeof SY!=='undefined'&&SY?SY:{};
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};const y=sy();if(y.sa&&y.bizId&&!('bizId'in d))d=Object.assign({bizId:y.bizId},d);return root.fnCall(n,d)};
const mono=()=>{try{return performance.now()}catch(e){return Date.now()}};
const ok=()=>{try{const b=sy().biz;return typeof S!=='undefined'&&!!S&&Array.isArray(S.tx)&&Array.isArray(S.subs)&&!!sy().uid&&typeof isA==='function'&&isA()&&!(typeof isW==='function'&&isW())&&!!(b&&b.features&&b.features.aex===true)}catch(e){return false}};
const dev=()=>{const k='lp-aexdev';let v='';try{v=localStorage.getItem(k)||''}catch(e){}if(!/^[A-Za-z0-9_-]{6,64}$/.test(v)){const b=new Uint8Array(10);try{crypto.getRandomValues(b)}catch(e){for(let i=0;i<10;i++)b[i]=Math.random()*256|0}v='d'+[...b].map(x=>x.toString(16).padStart(2,'0')).join('');try{localStorage.setItem(k,v)}catch(e){}}return v};
const kind=()=>{try{return typeof isNat==='function'&&isNat()?'and':'web'}catch(e){return 'web'}};
/* פנקס מקומי: מה נקלט במכשיר הזה (גם אם הרשומה נמחקה אחר כך – לא נקלטת שוב). לפי עסק ומשתמש */
const LK=()=>'aexLed:'+(sy().bizId||'')+'|'+(sy().uid||'');
const led=()=>{try{return JSON.parse(localStorage.getItem(LK())||'{}')||{}}catch(e){return {}}};
const ledSet=id=>{try{const m=led();m[id]=Date.now();const k=Object.keys(m).sort((a,b)=>m[b]-m[a]).slice(0,1000),o={};k.forEach(x=>o[x]=m[x]);localStorage.setItem(LK(),JSON.stringify(o))}catch(e){}};
const tid=id=>'aex_'+id;
/* סבב 2 שלב 4: אותה שורה = אותו מזהה קבוע, או רשומה עם t.aex של אותה שורה (o, i, k; בזיכוי – גם rk אם קיים בשתיהן) – למשל משחזור גיבוי של מכשיר אחר.
   זיכוי ישן בלי rk לא מזוהה לפי t.aex (כמה זיכויים באותה שורה) – רק לפי המזהה, ואז בדיקת הכפילות שב"רשום כאן" מזהירה */
const sameAex=(a,x)=>!!(a&&x&&a.o===x.o&&a.i===x.i&&a.k===x.k&&(x.k!=='cr'||(!!a.rk&&a.rk===x.rk)));
const hasTx=(id,x)=>Array.isArray(S.tx)&&S.tx.some(t=>t&&(t.id===tid(id)||(!!x&&sameAex(t.aex,x))));
/* אגורות → מחרוזת שקלים בלי חישוב צף (‎-1234 → "-12.34") */
function agStr(ag){if(!Number.isSafeInteger(ag))return '';const a=Math.abs(ag),w=Math.floor(a/100),c=a%100;return (ag<0?'-':'')+w+(c?'.'+String(c).padStart(2,'0'):'')}
const sheetA=()=>{try{return typeof A!=='undefined'&&!!A}catch(e){return false}};/* טופס פתוח (כמו sec-agent-act.js) */
const dlgOpen=()=>{const d=document.getElementById('dlg');return !!(d&&d.open)};
/* בניית הרשומה כמו "שמור" בטופס ההוצאה הקיים. { t } | { err, why } | { wait } */
function build(x){
 if(!x||!Number.isSafeInteger(x.amt)||x.amt===0||!/^\d{4}-\d{2}-\d{2}$/.test(String(x.date||'')))return {err:1,why:'other'};
 if(typeof readTx!=='function'||typeof detHtml!=='function'||typeof fd!=='function'||typeof cat!=='function')return {err:1,why:'form'};
 if(sheetA()||dlgOpen())return {wait:1};/* טופס פתוח – A גלובלי בשימוש; מנסים שוב אחר כך */
 const sid=x.sup&&x.sup.id,sub=sid&&typeof subById==='function'?subById(sid):null;
 if(!sub||sub.off)return {err:1,why:'sup'};
 const c=cat(sub.cat);if(!c||c.kind!=='exp')return {err:1,why:'cat'};
 if(c.beh!=='sup')return {err:1,why:'cat'};/* ספק אליאקספרס – כרטיס בקטגוריית ספקים (כמו ברשימה בהגדרות). זיכוי (מינוס) מותר רק שם, כמו בטופס */
 const form=document.createElement('form');form.dataset.f='addsave';
 try{A={step:'det',type:'exp',cat:c.id,sub:sub.id};form.innerHTML=detHtml(c,null)}catch(e){return {err:1,why:'form'}}finally{A=null}
 const chg=el=>{try{const k=el.dataset&&el.dataset.c;if(k&&typeof CHG!=='undefined'&&typeof CHG[k]==='function')CHG[k](el)}catch(e){}};
 const put=(n,v)=>{if(v===undefined||v===null||v==='')return;const el=form.elements[n];if(!el||el.type==='hidden'||el.readOnly||el.length)return;el.value=String(v);chg(el)};
 const what=(x.k==='cr'?'זיכוי ':'')+'אליאקספרס'+(x.no?' #'+x.no:'')+' · '+String(x.n||'מוצר').slice(0,60)+(x.qty?' × '+x.qty:'')+(x.cat?' · '+x.cat:'')+' · בקשה '+x.o;
 put('amt',agStr(x.amt));put('date',x.date);put('desc',String(x.n||'מוצר מאליאקספרס').slice(0,80));put('note',what.slice(0,200));
 if(x.br&&x.br!=='_')put('br',x.br);
 const inv=form.elements.inv;if(x.no)put('inv',x.no);else if(inv)inv.required=false;
 if(!form.checkValidity())return {err:1,why:'req'};
 const f=fd(form);if(!x.no&&c.beh==='sup')f.dn='1';/* בלי מספר הזמנה – "תעודת משלוח / חסר חשבונית" (לא ממציאים מספר חשבונית) */
 const r=readTx(f,c,sub.id,null);
 if(!r||r.errs||!r.t||r.ccl||r.t.x)return {err:1,why:'form'};
 if(x.amt>0&&typeof pyX==='function'&&typeof METHODS!=='undefined'){/* שולם מיד בכרטיס האשראי של העסק */
  try{r.t.pays=[pyX({id:uid(),d:r.t.date,a:r.t.amt,m:METHODS[3]},{})]}catch(e){return {err:1,why:'form'}}}
 r.t.id=tid(x.id);r.t.aex={o:x.o,i:x.i,k:x.k};if(x.k==='cr'&&typeof x.rk==='string'&&x.rk)r.t.aex.rk=x.rk;/* שדה רשות: הקישור לבקשה באליאקספרס (rk – איזה זיכוי; סבב 2, תוספת) */
 return {t:r.t}}
async function call(op,o){return fnCall('aexLed',Object.assign({op},o||{}))}
async function fin(id){try{await call('fin',{id,dev:dev(),tid:tid(id)});return true}catch(e){return false}}
async function man(id,why){try{await call('man',{id,dev:dev(),why})}catch(e){}}
/* סבב 2 שלב 4: בדיקת הכפילות הקיימת של האפליקציה (dupOf – אותו ספק וסכום ותאריך, או אותו מספר חשבונית) לפני "רשום כאן".
   רשומות אליאקספרס של שורה אחרת (t.aex שונה – למשל מוצר אחר באותה הזמנה, עם אותו מספר הזמנה) הן לא כפילות ולא נבדקות. מחזיר את ההוצאה שנמצאה או null */
const aexOther=(a,x)=>!!a&&!!x&&(a.o!==x.o||a.i!==x.i||a.k!==x.k||(!!a.rk&&!!x.rk&&a.rk!==x.rk));
function dupX(t){if(!t||typeof dupOf!=='function'||typeof dupT!=='function'||!Array.isArray(S.tx))return null;let o=null;
 try{o=dupOf(dupT(t),S.tx.filter(y=>!(y&&aexOther(y.aex,t.aex))))}catch(e){o=null}
 return o&&(o.same||o.inv)||null}
/* שורה אחת: 'in' נקלט עכשיו | 'man' לא נרשם | '' לא עכשיו. L.relBad=1 – שורה שהמכשיר הזה התחיל לרשום (relMine) לא נסגרה (fin / nohave נכשלו) */
const relMine=x=>!!x&&x.st==='man'&&x.why==='rel'&&x.relMine===true;
async function one(x){const id=x.id;
 /* סבב 2 שלב 4: המכשיר הזה התחיל לרשום ולא סיים (relMine), ואין אצלו רישום – מאשר לשרת "אין אצלי" (nohave); השורה חוזרת לתור ונרשמת בסבב הבא */
 if(relMine(x)&&!hasTx(id,x)&&!led()[id]){const r=await call('nohave',{id,dev:dev()}).catch(()=>null);if(r&&r.st==='new')L.again=1;else L.relBad=1;return ''}
 if(hasTx(id,x)||led()[id]){if((x.st==='cl'&&x.mine)||(x.st==='man'&&x.why==='rel')){const f=await fin(id);if(!f&&relMine(x))L.relBad=1}/* rel: המכשיר הזה הוא שרשם ולא הספיק לסמן – השרת מקבל רק מהמכשיר ששוחרר */else if(x.st==='new'){const c=await call('claim',{id,dev:dev(),k:kind()}).catch(()=>null);if(c&&c.claimed)await fin(id)}return ''}
 if(x.st==='man')return '';
 if(x.st==='cl'&&!x.mine&&!x.stale)return '';
 const b=build(x);if(b.wait)return '';if(b.err){await man(id,b.why);return 'man'}
 let c=null;try{c=await call('claim',{id,dev:dev(),k:kind()})}catch(e){return ''}
 if(!c||c.claimed!==true)return '';
 if(hasTx(id,c.item||x)||led()[id]){await fin(id);return ''}
 const b2=build(c.item||x);if(b2.wait)return '';if(b2.err){await man(id,b2.why);return 'man'}
 S.tx.push(b2.t);ledSet(id);save();
 await fin(id);/* כישלון – בפעם הבאה הרשומה כבר כאן, ורק הסימון נשלח שוב */
 return 'in'}
async function run(){if(!ok()||L.off)return;if(L.b){L.again=1;return}L.b=1;L.at=mono();let n=0,m=0;
 try{const r=await call('q',{dev:dev(),k:kind()});const items=r&&Array.isArray(r.L)?r.L:[];L.L=items;
  /* במחשב כש-may=false – רק שורות שהמכשיר הזה התחיל לרשום (relMine: fin מאוחר / nohave) */
  const all=r&&r.may!==false||kind()==='and';L.relBad=0;
  for(const x of items){if(!x||typeof x.id!=='string')continue;if(!all&&!relMine(x))continue;if(x.st==='new'&&kind()==='web'&&Date.now()-(x.at||0)<864e5)continue;const k=await one(x);if(k==='in')n++;else if(k==='man')m++}
  L.man=items.filter(x=>x.st==='man');
  /* סבב 2 שלב 4: "המכשיר בדק" נשלח רק אחרי שכל השורות שלו (relMine) נסגרו בהצלחה – בזמן של ה-q (שרת ישן בלי now – לא נשלח) */
  if(!L.relBad&&r&&Number.isSafeInteger(r.now))call('seen',{dev:dev(),k:kind(),at:r.now}).catch(()=>{});}
 catch(e){if(e&&!e.offline&&(e.reason==='manager-only'||e.reason==='feature-off'||e.reason==='internal'||e.reason==='bad-op'||!e.reason))L.off=1}/* שרת ישן / אין הרשאה – עד הפתיחה הבאה */
 finally{L.b=0}
 if(n)toast(n===1?'קנייה מאליאקספרס נרשמה בהוצאות ✓':'נרשמו '+n+' שורות מאליאקספרס בהוצאות ✓');
 if(m)toast('שורה מאליאקספרס לא נרשמה בהוצאות – פרטים במסך אליאקספרס');
 if(n||m){try{if(!(typeof typing==='function'&&typing()))rerender()}catch(e){}}
 if(L.again){L.again=0;setTimeout(run,800)}}
function kick(force){if(L.off||!ok())return;if(!force&&mono()-L.at<60000)return;run()}
/* "לא נרשם" – כרטיס למנהל במסך אליאקספרס, עם "נסה שוב" אחרי תיקון (למשל בחירת ספק בהגדרות) */
const WHYH={rel:'מכשיר אחר התחיל לרשום ולא סיים – ייתכן שכבר נרשם שם',sup:'לא נבחר ספק אליאקספרס בהגדרות, או שכרטיס הספק (הראשי או של סוג המוצר) הוסר',cat:'קטגוריית הספק לא מתאימה להוצאה',req:'חסר פרט חובה בטופס ההוצאה',form:'טופס ההוצאה לא אישר את הפרטים',other:'חסר פרט'};
/* תיקון סבב 1 (ליקוי 1): שורה ששוחררה מתפיסה של מכשיר אחר (why 'rel') לא נרשמת לבד – אזהרה + "רשום" / "כבר רשום" לכל שורה */
const ag=a=>(a/100).toLocaleString('he-IL',{maximumFractionDigits:2})+' ₪';
const whenS=t=>{try{return t?new Date(t).toLocaleString('he-IL',{dateStyle:'short',timeStyle:'short'}):''}catch(e){return ''}};
function manH(){const M=L.man||[];if(!M.length)return '';const RL=M.filter(x=>x.why==='rel'),OT=M.filter(x=>x.why!=='rel');let h='';
 if(RL.length)h+=`<div class="card"><b>לבדיקה לפני רישום בהוצאות (${RL.length})</b>${RL.slice(0,20).map(x=>`<div style="margin:8px 0 0"><p style="margin:2px 0">${esc(String(x.n||'מוצר'))} · ${esc(ag(x.amt))}${x.k==='cr'?' (זיכוי)':''}</p>
  ${x.relMine===true?`<p class="note" style="margin:2px 0">המכשיר הזה התחיל לרשום את השורה ולא סיים${x.relAt?' ('+esc(whenS(x.relAt))+')':''}. הבדיקה תושלם לבד כשיהיה חיבור – בדרך כלל אין צורך לעשות דבר.</p>`:`<p class="note" style="margin:2px 0">ייתכן שכבר נרשם במכשיר אחר (${x.relKind==='web'?'מחשב / דפדפן':'טלפון של מנהל'}${x.relAt?', '+esc(whenS(x.relAt)):''}) – בדקו ברשימת ההוצאות שם לפני רישום.</p>${x.relSeen===true?'<p class="note bad" style="margin:2px 0">⚠ המכשיר האחר התחבר מאז אבל לא אישר אם רשם – בדקו בו לפני רישום.</p>':x.relSeen===false?'<p class="note bad" style="margin:2px 0">⚠ המכשיר האחר לא התחבר מאז – ייתכן שרשום שם. בדקו בו קודם.</p>':''}`}
  <div class="row" style="gap:8px"><button class="btn grow" style="min-height:44px" data-a="aexLedTake" data-id="${esc(x.id)}">רשום כאן</button><button class="btn g grow" style="min-height:44px" data-a="aexLedMark" data-id="${esc(x.id)}">כבר רשום</button></div></div>`).join('')}</div>`;
 if(OT.length)h+=`<div class="card"><b>${OT.length===1?'שורה אחת מאליאקספרס לא נרשמה בהוצאות':OT.length+' שורות מאליאקספרס לא נרשמו בהוצאות'}</b>${OT.slice(0,10).map(x=>`<p class="note" style="margin:2px 0">${esc(String(x.n||'מוצר'))} · ${esc(ag(x.amt))} · ${esc(WHYH[x.why]||WHYH.other)}</p>`).join('')}
 <div class="row" style="gap:8px;margin-top:6px"><button class="btn g grow" data-a="go" data-v="aexSet">להגדרות אליאקספרס</button><button class="btn grow" data-a="aexLedRe">נסה שוב</button></div></div>`;
 return h}
const busyDo=async(el,fn)=>{if(L.busy)return;L.busy=1;if(el)el.disabled=true;try{await fn()}catch(e){toast(e&&e.message||'הפעולה נכשלה, נסה שוב')}finally{L.busy=0;if(el)el.disabled=false;try{rerender()}catch(e){}}};
/* סבב 2 שלב 4: לפני "רשום כאן" – האם יש כאן הוצאה דומה (dupX). { t } – נמצאה | { wait } – טופס פתוח | {} – לא נמצאה / אין פרטים */
function preDup(id){const x=(L.man||[]).find(y=>y&&y.id===id);if(!x||hasTx(id,x)||led()[id])return {};const b=build(x);if(b.wait)return {wait:1};if(!b.t)return {};const t=dupX(b.t);return t?{t,x}:{}}
const dupH=(t,x)=>{const d=v=>{try{return typeof dfmt==='function'?dfmt(v):v}catch(e){return v}},a=v=>{try{return typeof ils==='function'?ils(v):String(v)}catch(e){return String(v)}};
 const s=t.sub&&typeof subById==='function'?subById(t.sub):null;
 return `<h3>נמצאה הוצאה דומה</h3><p>לפני שרושמים את "${esc(String(x.n||'מוצר'))}" (${esc(ag(x.amt))}) – כבר יש במכשיר הזה הוצאה דומה:</p>
 <div class="card"><p style="margin:2px 0">${esc(s&&s.name||'')} · ${esc(a(t.amt))} · ${esc(d(t.date||''))}${t.inv?' · חשבונית '+esc(t.inv):''}</p>${t.desc||t.note?`<p class="note" style="margin:2px 0">${esc(String(t.desc||t.note).slice(0,120))}</p>`:''}</div>
 <p class="note">אם זו אותה קנייה – סמנו "כבר רשום" והיא לא תירשם שוב.</p>
 <button class="btn w" style="min-height:44px;margin-bottom:8px" data-a="aexLedDupMark" data-id="${esc(x.id)}">כבר רשום</button><button class="btn g w" style="min-height:44px;margin-bottom:8px" data-a="yes">רשום בכל זאת</button><button class="btn g w" style="min-height:44px" data-a="closeDlg">חזרה</button>`};
/* "רשום כאן": בדיקת כפילות (אלא אם force – המנהל אישר "רשום בכל זאת") ← תפיסה ידנית (take) ← רישום במזהה הקבוע (אם עוד לא כאן) ← fin */
async function take(id,force){if(!force){const p=preDup(id);if(p.wait){toast('סגרו את הטופס הפתוח ונסו שוב');return false}if(p.t)return {dup:p.t}}
 const c=await call('take',{id,dev:dev(),k:kind()});if(!c||c.claimed!==true){toast(c&&c.st==='ok'?'כבר נרשם':'לא ניתן לרשום עכשיו – נסו שוב');return false}
 if(!hasTx(id,c.item)&&!led()[id]){const b=build(c.item);if(b.wait){toast('סגרו את הטופס הפתוח ונסו שוב');return false}if(b.err){await man(id,b.why);toast(WHYH[b.why]||WHYH.other);return false}S.tx.push(b.t);ledSet(id);save()}
 await fin(id);L.man=(L.man||[]).filter(x=>x.id!==id);toast('נרשם בהוצאות ✓');return true}
const markDo=id=>busyDo(null,async()=>{await call('mark',{id,dev:dev()});L.man=(L.man||[]).filter(x=>x.id!==id);toast('סומן: כבר רשום')});
ACT.aexLedTake=el=>{const id=el.dataset.id;let p={};try{p=preDup(id)}catch(e){p={}}
 if(p.wait){toast('סגרו את הטופס הפתוח ונסו שוב');return}
 if(p.t){PENDING=()=>busyDo(null,()=>take(id,1));dlg(dupH(p.t,p.x));return}/* נמצאה הוצאה דומה – "כבר רשום" או "רשום בכל זאת" */
 ask('לרשום את השורה בהוצאות במכשיר הזה? בדקו קודם שהיא לא נרשמה כבר במכשיר האחר.',()=>busyDo(null,()=>take(id,1)),'כן, רשום')};
ACT.aexLedDupMark=el=>{const id=el.dataset.id;PENDING=null;closeDlg();markDo(id)};
ACT.aexLedMark=el=>{const id=el.dataset.id;ask('לסמן שהשורה כבר רשומה (במכשיר אחר או ידנית)? היא לא תירשם כאן.',()=>markDo(id),'כן, כבר רשום')};
ACT.aexLedRe=el=>{if(L.busy)return;/* רק "לא נרשם" רגיל – שורות לבדיקה (rel) לא חוזרות לתור אוטומטית (השרת מדלג עליהן) */L.busy=1;if(el)el.disabled=true;call('retry',{}).then(()=>{L.man=[];L.at=-1e9;return run()}).catch(e=>toast(e&&e.message||'הפעולה נכשלה, נסה שוב')).finally(()=>{L.busy=0;if(el)el.disabled=false;try{rerender()}catch(e){}})};
{const f=V.aex;if(typeof f==='function')V.aex=function(){const r=f.apply(this,arguments);try{if(ok()){kick(0);const h=manH();if(h&&r&&typeof r.h==='string')r.h=h+r.h}}catch(e){}return r}}
/* בפתיחה: מחכים שהנתונים והמשתמש ייטענו (עד 30 שניות) */
{let i=0;const t=setInterval(()=>{i++;if(ok()){clearInterval(t);kick(1)}else if(i>60)clearInterval(t)},500)}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')kick(0)});
root.addEventListener('online',()=>kick(0));
{const r0=root.render;if(typeof r0==='function')root.render=function(){const r=r0.apply(this,arguments);try{let v='';try{v=cur().v}catch(e){}if(/^(home|aex|aexC)$/.test(v))kick(0)}catch(e){}return r}}
root.AexLed={kick,run,build,agStr,take,state:L,reset:()=>{L.L=[];L.man=[];L.off=0;L.at=-1e9}};
})(window);
