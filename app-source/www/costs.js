/* עסקים ועלויות (שלב 5ב, 20.12.2026; החלטות 39–40) – מנהל־על בלבד. המסך רק קורא: costsApi get (המונים מחושבים בשרת פעם ביום, והעלות = מונה × מחיר יחידה נוכחי).
   כל מספר עלות הוא הערכה. מחירי יחידה (אחסון לכל GB, סריקת AI, הודעה) – שדות בהגדרות כאן, בלי ברירת מחדל. תשלום חודשי והערה לכל עסק – ידניים.
   המחירון של התוספות (מחיר בסיס + תוספת, לפני מע"מ) נערך במסך "שאלונים ותורים" הקיים (onbAdmin price) – כאן רק מוצג לפי התוספות הדולקות בעסק.
   כפתור במסך העסקים (V.sa). משתמש ב: V, ACT, FRM, ADM, fnCall, esc, toast, rerender, cur, fd, fld. */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined')return;
const SUP=()=>{try{return typeof ADM!=='undefined'&&!!ADM.sa}catch(e){return false}};
const X={d:null,busy:0,err:''};
const nis=n=>n==null?'—':Number(n).toLocaleString('he-IL',{maximumFractionDigits:2})+' ₪';
const dt=t=>{try{return new Date(t).toLocaleString('he-IL')}catch(e){return''}};
async function load(){if(X.busy)return;X.busy=1;try{X.d=await fnCall('costsApi',{op:'get'});X.err=''}catch(e){X.err=e.message||'שגיאה'}finally{X.busy=0}try{if(cur().v==='costs')rerender()}catch(e){}}
const kv=(l,v,sm)=>`<div class="li" style="cursor:default"><div class="m"><b>${l}</b>${sm?`<small>${sm}</small>`:''}</div><span dir="ltr" style="white-space:nowrap">${v}</span></div>`;
function row(r){const c=r.cost;
 return `<div class="card"><b>${esc(r.name||r.id)}</b> ${r.status==='active'?'':'<span class="tag t1">מושהה</span>'}<p class="note" style="margin:2px 0">${r.at?'נתונים מ-'+esc(dt(r.at))+' (מתעדכן פעם ביום)':'עוד לא חושב (החישוב היומי ירוץ הלילה)'}</p>
 ${c?kv('אחסון ושרת <span class="tag t2">הערכה</span>',c.storage==null?'לא הוגדר מחיר':nis(c.storage),c.gb+' GB')+kv('סריקות AI החודש <span class="tag t2">הערכה</span>',c.scan==null?(c.scans==null?'אין מונה חודשי':'לא הוגדר מחיר'):nis(c.scan),c.scans==null?'':c.scans+' סריקות')+kv('הודעות המזכירה החודש <span class="tag t2">הערכה</span>',c.msg==null?'לא הוגדר מחיר':nis(c.msg),c.msgs+' הודעות')+kv('סה״כ עלות <span class="tag t2">הערכה</span>',nis(c.total),c.partial?'חלקי – חסרים מחירי יחידה או מונים':''):''}
 ${kv('לפי המחירון (לפני מע"מ)',r.plan==null?'לא הוגדר':nis(r.plan),'בסיס + התוספות הדולקות. הערכה בלבד')}
 <form data-f="costsBiz" data-id="${esc(r.id)}" style="margin-top:8px"><label class="f"><span>תשלום חודשי בפועל (ידני, ₪)</span><input name="pay" type="number" inputmode="decimal" min="0" step="any" value="${r.pay==null?'':r.pay}"></label>
  <label class="f"><span>הערה</span><input name="note" maxlength="200" value="${esc(r.note||'')}"></label><button class="btn g w" style="min-height:44px">שמירה</button></form>
 ${kv('רווח <span class="tag t2">הערכה</span>',r.profit==null?'—':nis(r.profit),r.pay==null?'מזינים תשלום חודשי':'תשלום פחות העלות המשוערת')}</div>`}
V.costs=()=>{const T='עסקים ועלויות';if(!SUP())return{t:T,h:'<div class="empty">אין הרשאה</div>'};
 if(!X.d){if(!X.err)load();return{t:T,h:X.err?`<div class="card"><p>${esc(X.err)}</p><button class="btn g" data-a="costsRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 const P=X.d.prices||{},num=v=>v==null?'':v;
 return{t:T,s:'מנהל־על · כל העלויות הן הערכה',h:`<div class="sec"><h3>מחירי יחידה</h3></div><form class="card" data-f="costsPrices"><p class="note" style="margin-top:0">ריק = לא הוגדר, ולא מחושבת עלות לסעיף. המחירים לא נבדקו מול ספק (לא מאומת).</p>
  ${fld('אחסון – ₪ לכל GB בחודש','gb',num(P.gb),'number','min="0" step="any" inputmode="decimal"')}${fld('סריקת AI אחת – ₪','scan',num(P.scan),'number','min="0" step="any" inputmode="decimal"')}${fld('הודעה אחת של המזכירה – ₪','msg',num(P.msg),'number','min="0" step="any" inputmode="decimal"')}<button class="btn w" style="min-height:48px">שמירת מחירים</button></form>
  <div class="sec"><h3>עסקים (${(X.d.rows||[]).length})</h3></div>${(X.d.rows||[]).map(row).join('')||'<div class="empty">אין עסקים</div>'}<button class="btn g w" data-a="costsRe" style="margin-top:12px">רענון</button>`}};
ACT.costsRe=()=>{X.d=null;X.err='';rerender()};
const num=v=>{v=String(v==null?'':v).trim();if(v==='')return null;const n=Number(v);return isFinite(n)&&n>=0&&n<=100000?n:NaN};
FRM.costsPrices=async f=>{if(!SUP())return;const x=fd(f),d={op:'setPrices'};for(const k of['gb','scan','msg']){const v=num(x[k]);if(Number.isNaN(v))return toast('מחיר לא תקין');d[k]=v}
 const b=f.querySelector('button');b.disabled=true;try{await fnCall('costsApi',d);toast('המחירים נשמרו');X.d=null;rerender()}catch(e){toast(e.message||'שגיאה')}finally{b.disabled=false}};
FRM.costsBiz=async f=>{if(!SUP())return;const x=fd(f),pay=num(x.pay);if(Number.isNaN(pay))return toast('סכום לא תקין');
 const b=f.querySelector('button');b.disabled=true;try{await fnCall('costsApi',{op:'setBiz',bizId:f.dataset.id,pay,note:String(x.note||'')});toast('נשמר');X.d=null;rerender()}catch(e){toast(e.message||'שגיאה')}finally{b.disabled=false}};
{const s0=V.sa;if(s0)V.sa=function(){const r=s0.apply(this,arguments);try{if(r&&r.h&&SUP()&&r.h.includes('data-a="admNew"')&&!r.h.includes('data-v="costs"'))
 r.h=r.h.replace('<button class="btn w" data-a="admNew">',()=>'<button class="btn g w" data-a="go" data-v="costs" style="margin-bottom:8px">עסקים ועלויות</button><button class="btn w" data-a="admNew">')}catch(e){}return r}}
// 20.12.2026: הקובץ האחרון שעוטף את V.sa (עזרה, הדגמה, עלויות) – אם מסך הניהול כבר צויר לפני הטעינה, מציירים אותו שוב פעם אחת
try{if(typeof cur==='function'&&cur().v==='sa'&&typeof rerender==='function')rerender()}catch(e){}
})();
