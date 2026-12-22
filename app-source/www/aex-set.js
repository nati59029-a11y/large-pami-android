/* 21.12.2026 – אליאקספרס, סבב 1 שלב C: הגדרות העסק והרשאה ותקרות לכל עובד (מנהל). קובץ עצמאי, נטען אחרי aex-browser.js.
   מסכים: V.aexSet (הגדרות העסק + רשימת עובדים), V.aexU (עובד אחד: רמה ותקרות; כניסה מכרטיס העובד ב"עובדים" או מהרשימה).
   מקור הנתונים – השרת (functions/aex.js): aexUsers (קריאה, כולל הגדרות העסק), aexCfgSet, aexUserSet. הסכומים בשרת באגורות; כאן – שקלים.
   הכול מוסתר כשהתוספת aex כבויה בעסק (SY.biz.features.aex === true בלבד – גם במבנה הישן, כי bzF שם מחזיר true לכל תוספת).
   סבב 2 שלב 3: קטע "סוגי מוצרים" (aexCfgSet({ty})) – שם, מילות זיהוי, וכרטיס ספק (רק כרטיסים בקטגוריות מסוג "ספקים"). ההוצאה של שורה מהסוג נרשמת בכרטיס הזה.
   רכיבי העיצוב הקיימים בלבד (.card .li .btn .chip .f .note .sec .tag). */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined'||typeof FRM==='undefined')return;
const GEN='הפעולה נכשלה, נסה שוב';
const OLDMSG='התכונה תפעל אחרי עדכון השרת';
const on=()=>{try{return(typeof isA==='function'&&isA()||!!(SY&&SY.sa))&&!!(SY&&SY.biz&&SY.biz.features&&SY.biz.features.aex===true)}catch(e){return false}};
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const isOld=e=>!!e&&!e.offline&&(e.reason==='internal'||(!e.reason&&(e.message===GEN||e.message==='אין לך הרשאה לפעולה הזו')));
const msg=e=>!e?GEN:e.offline?(e.message||'אין חיבור לאינטרנט'):isOld(e)?OLDMSG:(e.message||GEN);
const LV=[['look','חיפוש והשוואה בלבד'],['req','בקשת קנייה (תמיד באישור מנהל)'],['buy','קנייה עד תקרה'],['free','בלי הגבלה']];
const LVN=Object.fromEntries(LV);
/* אגורות ↔ שקלים. מקבל עד 2 ספרות אחרי הנקודה; ריק = null */
const sh=a=>a==null?'':String(Math.round(a)/100);
const money=a=>a==null?'—':(a/100).toLocaleString('he-IL',{maximumFractionDigits:2})+' ₪';
function toAg(v,label,req){v=String(v==null?'':v).trim().replace(',','.');if(v===''){if(req)throw new Error(label+': חובה למלא סכום');return null}
 if(!/^\d{1,6}(\.\d{1,2})?$/.test(v))throw new Error(label+': סכום בשקלים, עד 2 ספרות אחרי הנקודה');const a=Math.round(parseFloat(v)*100);if(!(a>=0&&a<=10000000))throw new Error(label+': סכום בין 0 ל-100,000 ₪');return a}
const X={d:null,err:'',ld:0,busy:0,tyN:1};
async function load(force){if(X.ld||(!force&&(X.d||X.err)))return;X.ld=1;X.err='';
 try{X.d=await fnCall('aexUsers',{})}catch(e){X.d=null;X.err=msg(e)}X.ld=0;if(['aexSet','aexU'].includes(cur().v))rerender()}
const guard=async(el,fn)=>{if(X.busy)return;X.busy=1;if(el)el.disabled=true;try{return await fn()}finally{X.busy=0;if(el)el.disabled=false}};
const note=t=>`<p class="note">${t}</p>`;
const head=()=>X.err?`<div class="card"><p>${esc(X.err)}</p><button class="btn g" data-a="aexRel">נסה שוב</button></div>`:!X.d?'<div class="empty">טוען…</div>':'';
const rowSum=r=>r.lv?`${LVN[r.lv]||''}${r.lv==='buy'?` · מוצר ${money(r.item)} · קנייה ${money(r.buy)} · חודש ${money(r.mon)}`:''}`:'אין הרשאה';
const rowUsed=r=>r.lv&&r.lv!=='look'&&r.lv!=='req'?` · בשימוש החודש ${money(r.used)}${r.lv==='buy'?' מתוך '+money(r.mon):''}`:'';
/* בלוק העובד – משותף למסך העובד ולכרטיס העובד: טופס רמה ותקרות (ריק = ברירת המחדל של העסק) */
function empBlock(r,canSet){const c=X.d.cfg,s=r.set||{};
 if(!canSet)return`<div class="card"><div class="li" style="cursor:default"><div class="m"><b>${esc(r.name||'עובד')}</b><small>${esc(rowSum(r))}${esc(rowUsed(r))}</small></div></div>${note('רק מי שמורשה בעסק משנה הרשאות אליאקספרס.')}</div>`;
 return`<form class="card" data-f="aexUF"><input type="hidden" name="uid" value="${esc(r.uid)}">
 <label class="f"><span>רמת הרשאה</span><select name="lv"><option value=""${r.lv?'':' selected'}>אין הרשאה (לא רואה אליאקספרס)</option>${LV.map(([k,l])=>`<option value="${k}"${r.lv===k?' selected':''}>${l}</option>`).join('')}</select></label>
 <div data-aexlim>
 <label class="f"><span>תקרה למחיר מוצר בודד (₪)</span><input name="item" inputmode="decimal" dir="ltr" autocomplete="off" value="${esc(sh(s.item))}" placeholder="ברירת מחדל: ${esc(sh(c.defItem))}"></label>
 <label class="f"><span>תקרה לקנייה אחת (₪)</span><input name="buy" inputmode="decimal" dir="ltr" autocomplete="off" value="${esc(sh(s.buy))}" placeholder="ברירת מחדל: ${esc(sh(c.defBuy))}"></label>
 <label class="f"><span>תקרה חודשית לעובד (₪)</span><input name="mon" inputmode="decimal" dir="ltr" autocomplete="off" value="${esc(sh(s.mon))}" placeholder="ברירת מחדל: ${esc(sh(c.defMon))}"></label>
 ${note('שדה ריק = ברירת המחדל של העסק. התקרות חלות על רמת "קנייה עד תקרה". בקנייה בודדת בלי אישור גם סף העסק ('+esc(money(c.noAprMax))+') נבדק.')}</div>
 ${r.lv?`<p class="note">החודש (${esc(X.d.month||'')}): ${esc(money(r.used))} נוצלו${r.lv==='buy'?' מתוך '+esc(money(r.mon)):''}.</p>`:''}
 <div class="row" style="gap:8px"><button class="btn grow">שמירה</button>${r.lv?`<button type="button" class="btn g grow" data-a="aexUOff" data-uid="${esc(r.uid)}">הסרת הרשאה</button>`:''}</div></form>`}
/* ספקים מכרטיסי הספקים הקיימים (קטגוריות הוצאה מסוג ספק) */
const sups=()=>{try{return S.cats.filter(c=>c.kind==='exp'&&c.beh==='sup'&&!c.off).flatMap(c=>subsOf(c.id).map(u=>({id:u.id,name:u.name})))}catch(e){return[]}};
V.aexSet=()=>{const T='אליאקספרס';if(!on())return{t:T,h:'<div class="empty">התוספת "אליאקספרס" לא פעילה בעסק הזה</div>'};load();const h0=head();if(h0)return{t:T,s:'הגדרות והרשאות',h:h0};
 const d=X.d,c=d.cfg,can=d.canSet!==false,sl=sups(),cs=c.sup&&c.sup.id?c.sup.id:'';
 const f=(l,n,v,ph)=>`<label class="f"><span>${l}</span><input name="${n}" inputmode="decimal" dir="ltr" autocomplete="off" value="${esc(v)}" ${can?'':'disabled'}${ph?` placeholder="${ph}"`:''}></label>`;
 return{t:T,s:'הגדרות והרשאות',h:`<div class="sec"><h3>הגדרות העסק</h3></div><form class="card" data-f="aexCF">
 ${f('קנייה בודדת בלי אישור – עד (₪)','noAprMax',sh(c.noAprMax))}${note('עד הסכום הזה אפשר לשלם מיד בלי אישור מנהל (למי שרמתו "קנייה עד תקרה"). 0 = בלי סף נוסף, רק התקרות של העובד.')}
 <h3 style="margin:12px 0 4px">ברירות מחדל לעובד חדש</h3>
 ${f('מחיר מוצר בודד (₪)','defItem',sh(c.defItem))}${f('קנייה אחת (₪)','defBuy',sh(c.defBuy))}${f('חודשי לעובד (₪)','defMon',sh(c.defMon))}
 <label class="f"><span>זמן הגעה משוער (ימים)</span><input name="lead" inputmode="numeric" dir="ltr" autocomplete="off" value="${esc(c.lead)}" ${can?'':'disabled'}></label>
 <label class="f"><span>תזכורת לפתוח מחלוקת – ימים אחרי זמן ההגעה</span><input name="dsp" inputmode="numeric" dir="ltr" autocomplete="off" value="${esc(c.dsp||10)}" ${can?'':'disabled'}></label>${note('חבילה שלא הגיעה עד זמן ההגעה ועוד מספר הימים הזה – המבקש והמנהלים מקבלים תזכורת לפתוח מחלוקת (החזר) באליאקספרס.')}
 <label class="f"><span>ספק אליאקספרס (לרישום ההוצאות)</span><select name="sup" ${can?'':'disabled'}><option value="">בלי ספק</option>${sl.map(u=>`<option value="${esc(u.id)}"${u.id===cs?' selected':''}>${esc(u.name)}</option>`).join('')}${cs&&!sl.some(u=>u.id===cs)?`<option value="${esc(cs)}" selected>${esc(c.sup.name||cs)}</option>`:''}</select></label>
 ${sl.length?'':note('אין עדיין כרטיס ספק. אפשר ליצור כרטיס ספק "אליאקספרס" במסך הקטגוריות ולבחור אותו כאן.')}
 ${can?'<button class="btn w">שמירת ההגדרות</button>':note('רק מי שמורשה בעסק משנה את ההגדרות.')}</form>
 <div class="sec"><h3>עובדים</h3></div>${d.rows&&d.rows.length?d.rows.map(r=>`<div class="li" style="cursor:default"><div class="m"><b>${esc(r.name||'עובד')}</b><small>${esc(rowSum(r))}${esc(rowUsed(r))}</small></div><span class="tag ${r.lv?'t3':'t4'}">${r.lv?'מורשה':'ללא'}</span><button class="btn s g" data-a="go" data-v="aexU" data-arg="${esc(r.uid)}">${can?'עריכה':'פירוט'}</button></div>`).join(''):'<div class="empty">אין עובדים פעילים</div>'}
 ${note('מנהל תמיד בלי הגבלה. עובד בלי הרשאה לא רואה את אליאקספרס כלל.')}${Array.isArray(c.ty)?tyH(c,can,sl):''}`}};
/* סוגי מוצרים: שורה לכל סוג + שורות ריקות להוספה. שם ריק = הסוג יוסר */
function tyH(c,can,sl){const L=c.ty.concat(Array.from({length:can?Math.max(1,X.tyN):0},()=>({n:'',kw:[]}))).slice(0,30),dis=can?'':' disabled';
 const row=(t,i)=>{const sid=t.sup&&t.sup.id||'';return`<div class="card"><label class="f"><span>שם הסוג</span><input name="tn${i}" maxlength="40" autocomplete="off" value="${esc(t.n)}" placeholder="למשל: אריזות"${dis}></label>
 <label class="f"><span>מילות זיהוי (מופרדות בפסיק)</span><input name="tk${i}" autocomplete="off" value="${esc((t.kw||[]).join(', '))}" placeholder="למשל: שקית, קופסה, bag"${dis}></label>
 <label class="f"><span>כרטיס ספק להוצאה</span><select name="ts${i}"${dis}><option value="">הספק הראשי של אליאקספרס</option>${sl.map(u=>`<option value="${esc(u.id)}"${u.id===sid?' selected':''}>${esc(u.name)}</option>`).join('')}${sid&&!sl.some(u=>u.id===sid)?`<option value="${esc(sid)}" selected>${esc(t.sup.name||sid)}</option>`:''}</select></label></div>`};
 return`<div class="sec"><h3>סוגי מוצרים</h3></div>${note('לכל סוג בוחרים פעם אחת כרטיס ספק בקטגוריה המתאימה (למשל "אליאקספרס – אריזות" בקטגוריה "אריזות"). כך כל מוצר נרשם בהוצאות בקטגוריה של הסוג שלו. סוג בלי כרטיס – נרשם בספק הראשי. בבקשה הסוג מוצע אוטומטית (מילות זיהוי, ואז בינה מלאכותית – רק שם המוצר נשלח), ואפשר לשנות.')}
 <form data-f="aexTyF" data-n="${L.length}">${L.map(row).join('')}
 ${can?`<button type="button" class="btn g w" style="margin:6px 0" data-a="aexTyAdd">＋ סוג נוסף</button><button class="btn w">שמירת סוגי המוצרים</button>`:note('רק מי שמורשה בעסק משנה את ההגדרות.')}</form>
 ${note('שינוי שם של סוג: בקשות שכבר נשלחו עם השם הקודם יירשמו בספק הראשי. שם ריק – הסוג יוסר.')}`}
const tyRead=f=>{const x=fd(f),n=+f.dataset.n||0,out=[];for(let i=0;i<n;i++){const nm=String(x['tn'+i]||'').trim();if(!nm)continue;
 const kw=String(x['tk'+i]||'').split(/[,،\n]/).map(s=>s.trim()).filter(Boolean),sid=x['ts'+i]||'',o={n:nm,kw};
 if(sid){const u=sups().find(z=>z.id===sid),k=((X.d&&X.d.cfg&&X.d.cfg.ty)||[]).map(t=>t.sup).find(z=>z&&z.id===sid);o.sup={id:sid,name:u?u.name:(k?k.name:sid)}}out.push(o)}return out};
/* הוספת שורה: מה שכבר הוקלד נשמר בתצוגה (עדיין לא בשרת – רק "שמירת סוגי המוצרים") */
ACT.aexTyAdd=()=>{const f=document.querySelector('form[data-f="aexTyF"]');if(f&&X.d){const ty=tyRead(f);X.tyN=Math.max(0,(+f.dataset.n||0)-ty.length)+1;X.d.cfg=Object.assign({},X.d.cfg,{ty})}else X.tyN++;rerender()};
FRM.aexTyF=f=>{if(!on())return;const b=f.querySelector('button:not([type=button])');if(!b)return;const ty=tyRead(f);
 guard(b,async()=>{try{const r=await fnCall('aexCfgSet',{ty});if(X.d)X.d.cfg=Object.assign({},X.d.cfg,{ty:r.ty||ty});X.tyN=1;toast('סוגי המוצרים נשמרו');await load(true)}catch(e){toast(msg(e))}})};
V.aexU=a=>{const T='אליאקספרס לעובד';if(!on())return{t:T,h:'<div class="empty">התוספת "אליאקספרס" לא פעילה בעסק הזה</div>'};load();const h0=head();if(h0)return{t:T,h:h0};
 const r=(X.d.rows||[]).find(x=>x.uid===a);if(!r)return{t:T,h:'<div class="empty">העובד לא נמצא או לא פעיל בעסק</div>'};
 return{t:r.name||T,s:'אליאקספרס – רמה ותקרות',h:empBlock(r,X.d.canSet!==false)}};
ACT.aexRel=()=>{X.d=null;X.err='';load(true);rerender()};
FRM.aexCF=f=>{if(!on())return;const x=fd(f),b=f.querySelector('button');if(!b)return;let o;
 try{o={noAprMax:toAg(x.noAprMax,'קנייה בלי אישור',1),defItem:toAg(x.defItem,'מחיר מוצר בודד',1),defBuy:toAg(x.defBuy,'קנייה אחת',1),defMon:toAg(x.defMon,'חודשי לעובד',1)};
  const l=String(x.lead||'').trim();if(!/^\d{1,3}$/.test(l)||+l<1||+l>120)throw new Error('זמן הגעה: מספר ימים בין 1 ל-120');o.lead=+l;const ds=String(x.dsp==null?'':x.dsp).trim();if(ds!==''){if(!/^\d{1,2}$/.test(ds)||+ds<1||+ds>90)throw new Error('תזכורת מחלוקת: מספר ימים בין 1 ל-90');o.dsp=+ds}
  if(x.sup){const u=sups().find(z=>z.id===x.sup),k=X.d&&X.d.cfg&&X.d.cfg.sup;o.sup={id:x.sup,name:u?u.name:(k&&k.id===x.sup?k.name:'')}}else o.sup=null}catch(e){return toast(e.message)}
 guard(b,async()=>{try{const r=await fnCall('aexCfgSet',o);if(X.d)X.d.cfg=Object.assign({},X.d.cfg,{noAprMax:r.noAprMax,defItem:r.defItem,defBuy:r.defBuy,defMon:r.defMon,lead:r.lead,dsp:r.dsp,sup:r.sup});toast('ההגדרות נשמרו');await load(true)}catch(e){toast(msg(e))}})};
FRM.aexUF=f=>{if(!on())return;const x=fd(f),b=f.querySelector('button');let o;
 try{o={uid:x.uid,lv:x.lv||null};if(o.lv){for(const[k,l]of[['item','מוצר בודד'],['buy','קנייה'],['mon','חודשי']]){const v=toAg(x[k],l,0);o[k]=v}}}catch(e){return toast(e.message)}
 guard(b,async()=>{try{await fnCall('aexUserSet',o);toast(o.lv?'ההרשאה נשמרה':'ההרשאה הוסרה');await load(true);if(cur().v==='aexU')goBack()}catch(e){toast(msg(e))}})};
ACT.aexUOff=el=>{const u=el.dataset.uid;ask('להסיר את הרשאת אליאקספרס מהעובד? הוא לא יראה את אליאקספרס יותר. אפשר להחזיר בכל רגע.',()=>guard(null,async()=>{try{await fnCall('aexUserSet',{uid:u,lv:null});toast('ההרשאה הוסרה');await load(true);if(cur().v==='aexU')goBack()}catch(e){toast(msg(e))}}),'כן, הסר')};
/* כניסות: הגדרות המנהל (כרטיס "אליאקספרס") וכרטיס העובד (כפתור בשורת העובד במסך "עובדים") – רק כשהתוספת פעילה */
{const f=V.settings;if(f)V.settings=function(){const r=f.apply(this,arguments);try{if(r&&typeof r.h==='string'&&on()&&!(typeof isW==='function'&&isW()))r.h+=`<div class="sec"><h3>אליאקספרס</h3></div><button class="opt" data-a="go" data-v="aexSet"><span>הגדרות והרשאות אליאקספרס<small>קנייה בלי אישור, תקרות, ורמת הרשאה לכל עובד</small></span>${typeof ico==='function'?ico('chev'):''}</button>`}catch(e){}return r}}
{const f=V.staff;if(f)V.staff=function(){const r=f.apply(this,arguments);try{if(r&&typeof r.h==='string'&&on())r.h=r.h.replace(/<button class="btn s g" data-a="admStf" data-uid="([A-Za-z0-9_-]{1,128})">/g,(m,u)=>`<button class="btn s g" data-a="go" data-v="aexU" data-arg="${u}">אליאקספרס</button>`+m)}catch(e){}return r}}
/* אחרי החלפת עסק/יציאה – לא להציג נתונים של עסק אחר */
window.AexSet={reset:()=>{X.d=null;X.err=''},toAg,sh,money,on};
})();
