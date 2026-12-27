/* דף אכיל מהמייל (28.11.2026, בקשת בעל העסק) – "תיבת דף אכיל": קבצים (תמונה / PDF) שהגיעו לתיבת המייל של העסק (המחוברת למזכירה)
   והמזכירה זיהתה שהם מתאימים לדף אכיל. השרת (functions/edb-mail.js) כותב edbm/{id} ואת הקבצים ב-Storage (edb_mail/{id}/{n}, בעסק b: b/{bizId}/edb_mail/...).
   כאן: מקור רביעי בצעד 1 "מהמייל" עם מונה, רשימה (השולח, הנושא, מלל המייל בולט, הערה כשאין מלל, תמונות ממוזערות), "פתח להדפסה" (תמונה – ישר לעריכה;
   PDF – בחירת עמוד ב-pdf.js הקיים), "טופל" (באישור) – מכל מכשיר: st new → done (החוקים: רק זה), ואז מחיקת הקבצים מהענן.
   בתחנת ההדפסה (המחשב שמסומן "תחנת הדפסה"): חלון בולט מעל כל מסך "דף אכיל מהמייל – צריך טיפול (N)" (12.12.2026: רק פריט שצריך טיפול) עם השולח, הסיבה והמלל, עד "סגירה" (סגירה ≠ טופל).
   מונה על האריח בבית. העובדת לא רואה את תיבת המייל – רק את הקבצים, השולח, הנושא והמלל. אין הדפסה אוטומטית.
   הרשאה: מנהל / מנהל־על, או עובד עם edb (כמו הדפסת דף אכיל). מפתח במכשיר: lp-edbm-seen|<עסק> – פריטים שהחלון בתחנה כבר נסגר עליהם.
   עסק מושהה (bzSus) – אין שום פנייה לשרת, כמו בשאר התוספות.
   30.11.2026 (טיוטה לפי הוראות המייל): כשהשרת חילץ הוראות (edbm.plan – צורה, מידה, כמות) – בכרטיס "פתח טיוטה מוכנה": כל התמונות יורדות ונפתחות
   במסך ההדפסה בפריסה משולבת (EdbPrint.fromPlan), ממורכזות על הדמות (files[i].box). העובדת לוחצת "הדפסה", או עורכת.
   30.11.2026, סבב 2: מצב הלקוחה בכרטיס – שאלה על מידה שלא נכנסת (ask) ותצוגה לאישור (pv): נשלחה / אישרה ונשלח להדפסה / ביקשה שינוי (עם הטקסט שלה) /
   הטיוטה שונתה אחרי השליחה. "פתח להדפסה" ו"פתח טיוטה מוכנה" מעבירים את מזהה הפריט למסך ההדפסה – שם "שלח ללקוחה לאישור" (secEdbmPv).    7.12.2026, שלב ב: pv.st 'draft' – השרת הכין טיוטה מההוראות ולא שלח (הלקוח לא מאושר לשליחה לבד). פריטים שנשלחו ללקוח מהאפליקציה (src 'app', בלי קבצים)
   מוצגים ברשימה בחלק נפרד (M.A) – מחוץ למונים ולחלון התחנה.
   7.12.2026, שלב ג' (תיקון אוטומטי לפי תשובת הלקוח): מצבים חדשים fix / fixd / img / hum / cap; "שלח" לטיוטה / לתיקון שממתינים (op dsend); "פתח" – הגרסה מהענן
   (edbm/{id}/rev/{n} + edb_mail/{id}/x*, EdbPrint.fromSpec); "גרסאות" + "חזרה לגרסה ושליחה" – מנהל (op back). הסימון של העסק "שליחה לבד ללקוחות" – בראש הרשימה.
   7.12.2026, שלב ד' ("גיטי המזכירה AI"): חלון "לטיפול" – כל הלקוחות עם סטטוס בעברית לכל פריט, ולמעלה "ממתין לנציג"; פעולות: מענה בשרשור (op rep),
   תיקון (העורך הקיים), הדפסה במקום הלקוחה (op print), "החזר לגיטי" (מנהל, op resume). "הגדרות גיטי" (מנהל): מתג, חתימה, נוסח איסוף, שעות לכל יום, מענה על מחיר (op cfg).
   8.12.2026, שלב ד' חלק ב': במענה – "לשמור לפעם הבאה" (מסומן כברירת מחדל). לפני השליחה הנציג רואה ועורך את השאלה ואת התשובה שיישמרו (op rep, kn:{q,a});
   השרת בודק (בלי שמות, טלפונים, קישורים, מחירים ומספרים) – נדחה: לא נשלח כלום והחלון נשאר לתיקון. "מה גיטי למדה" – מנהל-על בלבד (secAdminKn). */
(function(root){
'use strict';
if(typeof window==='undefined'||typeof ACT==='undefined')return;
const mgr=()=>(typeof isA==='function'&&isA())||!!(SY&&SY.sa);
const ok=()=>!!SY&&!!SY.refresh&&!SY.mg&&!(typeof bzSus==='function'&&bzSus())&&(mgr()||(typeof isW==='function'&&isW()&&!!(SY.perms&&SY.perms.edb===true)));
const pre=()=>(typeof bzB==='function'&&bzB()?'b/'+SY.bizId+'/':'');
const TYPES=['image/png','image/jpeg','image/webp','application/pdf'];
// נתיב קובץ תקין – רק בתיקייה של העסק הזה
// 9.12.2026: עד 20 קבצים לפריט (0–19; היה 0–3), ואישורי תשלום p0–p9 (pay – לא להדפסה)
const okPath=p=>/^(b\/[a-z0-9-]{3,30}\/)?edb_mail\/m[0-9a-f]{32}\/([0-9]|1[0-9])$/.test(String(p||''))&&String(p).indexOf(pre()+'edb_mail/')===0;
const frH=v=>String(v||'').replace(/^972(\d{8,9})@wa\.invalid$/,'ווצאפ 0$1');
const okPay=p=>/^(b\/[a-z0-9-]{3,30}\/)?edb_mail\/m[0-9a-f]{32}\/p[0-9]$/.test(String(p||''))&&String(p).indexOf(pre()+'edb_mail/')===0;
const str=(v,n)=>typeof v==='string'?v.slice(0,n):'';
function norm(x){if(!x||typeof x.id!=='string')return null;
 const files=(Array.isArray(x.files)?x.files:[]).filter(f=>f&&okPath(f.path)&&TYPES.includes(f.type)).slice(0,20).map(f=>Object.assign({path:f.path,type:f.type,name:str(f.name,80)||'קובץ',w:+f.w||0,h:+f.h||0,pg:Number.isInteger(f.pg)&&f.pg>0&&f.pg<=1000?f.pg:0},boxOf(f.box)?{box:boxOf(f.box)}:{}));
 const pay=(Array.isArray(x.pay)?x.pay:[]).filter(f=>f&&okPay(f.path)&&TYPES.includes(f.type)).slice(0,10).map(f=>({path:f.path,type:f.type,name:str(f.name,80)||'אישור תשלום'}));
 return{hx:(Array.isArray(x.hx)?x.hx:[]).filter(h=>h&&(h.w==='c'||h.w==='b')&&typeof h.t==='string'&&h.t).slice(-20).map(h=>({w:h.w,t:str(h.t,1500),at:+h.at||0})),id:x.id,src:x.src==='app'?'app':'',from:str(x.from,200),subj:str(x.subj,200),txt:str(x.txt,1000),note:str(x.note,200),at:+x.at||0,files,pay,st:x.st,ua:x.ua===true,plan:planOf(x.plan,files.length),ask:askOf(x.ask),pv:pvOf(x.pv),
 // שלב ד': גיטי – מענה מיידי, "לטיפול", נציג אנושי, הודעת "הודפס" / "עיכוב", מענה של נציג (רק השרת כותב)
 ack:x.ack&&typeof x.ack==='object'?str(x.ack.st,10):'',td:x.td&&typeof x.td==='object'&&typeof x.td.why==='string'?{why:str(x.td.why,20),txt:str(x.td.txt,300),ans:str(x.td.ans,300),at:+x.td.at||0,kn:x.td.kn&&typeof x.td.kn==='object'&&/^kn[0-9a-f]{16}$/.test(String(x.td.kn.id||''))?{id:x.td.kn.id,a:str(x.td.kn.a,300)}:null}:null,
 hu:x.hu===true,okm:x.okm&&typeof x.okm==='object'?str(x.okm.st,10):'',erm:x.erm&&typeof x.erm==='object'?str(x.erm.st,10):'',rp:x.rp&&typeof x.rp==='object'?{txt:str(x.rp.txt,300),at:+x.rp.at||0}:null,
 wt:x.wt&&typeof x.wt==='object'?str(x.wt.st,10):''}} // 11.12.2026: "ממתין לאיסוף" – התחנה שמרה את ההזמנה עד שהלקוחה תגיע (השרת כותב)
// 30.11 סבב 2: מצב השאלה ללקוחה ומצב התצוגה לאישור (השרת כותב) – רק ערכים מוכרים
const ASKS=['sending','sent','ans','err'],PVS=['sending','sent','stale','chg','printed','done','perr','err','draft','fix','fixd','img','hum','cap']; // 7.12 שלב ב: draft – השרת הכין טיוטה ולא שלח (לקוח בלי "לבד")
function askOf(a){return a&&typeof a==='object'&&ASKS.includes(a.st)?{st:a.st,text:str(a.text,1200),ans:str(a.ans,300),why:str(a.why,20),k:str(a.k,10),r:Number.isInteger(a.r)?a.r:0}:null}
const rvN=v=>Number.isInteger(v)&&v>=1&&v<=9999?v:0; // שלב ג': מספר גרסה (rev)
function pvOf(v){return v&&typeof v==='object'&&PVS.includes(v.st)?{st:v.st,n:Number.isInteger(v.n)?v.n:0,ans:str(v.ans,300),why:str(v.why,20),np:Array.isArray(v.alb)?v.alb.length:0,rv:rvN(v.rv),drv:rvN(v.drv),fn:Array.isArray(v.ft)?v.ft.length:0,chg:str(v.chg,1500),src:str(v.src,10)}:null}
// 30.11: מסגרת הדמות [ymin,xmin,ymax,xmax] 0–1000, וההוראות (plan) – רק מספרים בטווח; כל השאר נופל (הבדיקה המלאה – באשף, EdbCore.draft)
function boxOf(b){if(!Array.isArray(b)||b.length!==4)return null;const v=b.map(Number);return v.every(n=>Number.isInteger(n)&&n>=0&&n<=1000)&&v[0]<v[2]&&v[1]<v[3]?v:null}
function planOf(p,nf){if(!p||typeof p!=='object'||!['ok','check','ask'].includes(p.st)||!Array.isArray(p.items))return null;
 const num=(v,a,b)=>typeof v==='number'&&isFinite(v)&&v>=a&&v<=b?v:undefined;
 const items=p.items.slice(0,20).map(it=>{it=it&&typeof it==='object'?it:{};return{f:Number.isInteger(it.f)&&it.f>=0&&it.f<nf?it.f:undefined,sh:['c','s','r'].includes(it.sh)?it.sh:undefined,w:num(it.w,10,1000),h:num(it.h,10,1000),n:Number.isInteger(it.n)?num(it.n,1,200):undefined,q:str(it.q,80),many:it.many===true}});
 return items.length?{st:p.st,items}:null}
const dec=d=>Object.assign({id:idOf(d)},Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,fvj(v)])));
const fld=o=>{const f={};for(const k in o){const v=o[k];f[k]=typeof v==='number'?{integerValue:String(Math.round(v))}:{stringValue:String(v)}}return f};
const ago=t=>{const m=Math.round((Date.now()-t)/60000);return m<1?'עכשיו':m<60?'לפני '+m+' דק\'':m<1440?'לפני '+Math.round(m/60)+' שע\'':'לפני '+Math.round(m/1440)+' ימים'};
const lsJ=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k)||'null');return v==null?d:v}catch(e){return d}};
const lsW=(k,v)=>{try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const St=()=>root.EdbSt||null,isStn=()=>{const X=St();return!!(X&&X.cfg().on)};
const onEdb=()=>{try{return cur().v==='edb'}catch(e){return false}};

/* ---------- הנתונים: שאילתה אחת (st == 'new', עד 50), בלי אינדקס מורכב – המיון במכשיר ---------- */
const M={L:[],A:[],t:0,ld:0,bl:new Map(),th:new Map(),own:''}; // 7.12 שלב ב: A – פריטים שנשלחו ללקוח מהאפליקציה (src 'app', בלי קבצים) – מחוץ למונים ולחלון התחנה
const own=()=>String(SY&&SY.bizId||'')+'|'+String(SY&&SY.uid||'');
async function load(){if(!ok())return[];if(M.own!==own()){free();M.L=[];M.A=[];M.own=own()}
 const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'edbm'}],where:{fieldFilter:{field:{fieldPath:'st'},op:'EQUAL',value:{stringValue:'new'}}},limit:50}})});
 const all=(r||[]).filter(x=>x&&x.document).map(x=>norm(dec(x.document))).filter(x=>x&&x.st==='new').sort((a,b)=>b.at-a.at);
 M.L=all.filter(x=>x.files.length);M.A=all.filter(x=>!x.files.length&&x.src==='app');M.t=Date.now();bdg();return M.L}
const n=()=>ok()?M.L.length:0;
/* ---------- 17.12.2026 (בעל העסק): "מיילים על דף אכיל שלא נקלטו" – edbw/{id} { why, at, from, subj } (רק השרת כותב; עד 7 ימים).
   מוצג בראש החלון, עם הסיבה; "הסתר" – רק במכשיר הזה (lp-edbw-hide|<עסק>). שרת / חוקים ישנים (אין הרשאה) – פשוט בלי התיבה ---------- */
const WY={nostation:'בעסק לא מוגדרת תחנת הדפסה לדף אכיל (המחשב בחנות אף פעם לא סומן "תחנת הדפסה", או שהתחנה נמחקה). פתחו את המחשב בחנות, כשהוא מחובר לאינטרנט, וסמנו אותו "תחנת הדפסה"',
 sus:'המזכירה סימנה את המייל כחשוד (נראה כמו ניסיון לתת לה הוראות), ולכן הוא לא נקלט',
 promo:'Gmail סיווג את המייל כפרסומת / דיוור, ולכן הוא לא נקלט',spam:'המייל הגיע לתיבת הספאם, ולכן הוא לא נקלט',
 nofile:'אין במייל קובץ שאפשר להדפיס (רק JPG / PNG / WEBP / PDF; תמונה קטנה מאוד – כמו לוגו – לא נחשבת)',
 cap:'הגענו למכסה היומית של דפים אכילים מהמייל',gone:'המייל נמחק מ-Gmail לפני שנקלט',
 queue:'תקלה בשרת בהכנסה לתור – המערכת תנסה שוב לבד בעוד כמה דקות',err:'תקלה בשרת בזמן הקליטה'};
const WK=()=>'lp-edbw-hide|'+String(SY&&SY.bizId||''),wHid=()=>{const L=lsJ(WK(),[]);return Array.isArray(L)?L:[]};
const WM={L:[]};
async function wLoad(){WM.L=[];if(!ok())return;try{
 const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'edbw'}],orderBy:[{field:{fieldPath:'at'},direction:'DESCENDING'}],limit:20}})});
 const h=new Set(wHid()),t0=Date.now()-7*864e5;
 WM.L=(r||[]).filter(x=>x&&x.document).map(x=>dec(x.document)).filter(x=>x&&typeof x.id==='string'&&!h.has(x.id)&&Object.prototype.hasOwnProperty.call(WY,x.why)&&+x.at>t0)
  .map(x=>({id:x.id,why:x.why,at:+x.at,from:str(x.from,200),subj:str(x.subj,200)}))}catch(e){WM.L=[]}}
function wBox(){if(!WM.L.length)return'';
 return `<div style="border:2px solid #e0483e;border-radius:12px;padding:8px 10px;margin:0 0 10px;background:rgba(224,72,62,.08)"><b style="color:#e0483e">⚠ מיילים על דף אכיל שלא נקלטו (${WM.L.length})</b><p class="note" style="margin:2px 0 6px">כתוב בהם "דף אכיל", אבל הם לא הגיעו לכאן. אפשר לטפל בהם ישירות מהמייל.</p>`
 +WM.L.map(x=>`<div style="border-top:1px solid var(--line);padding:6px 0;display:flex;gap:8px;align-items:flex-start"><div style="flex:1;min-width:0"><div style="overflow-wrap:anywhere"><b>${esc(frH(x.from)||'שולח לא ידוע')}</b> · <small>${esc(ago(x.at))}</small></div>${x.subj?`<div style="overflow-wrap:anywhere">${esc(x.subj)}</div>`:''}<small style="display:block;color:#e0483e">${esc(WY[x.why])}</small></div><button class="btn g s" data-a="edbwHide" data-v="${esc(x.id)}" style="min-height:44px">הסתר</button></div>`).join('')+'</div>'}
ACT.edbwHide=el=>{const id=el&&el.dataset.v;if(!id)return;lsW(WK(),[...new Set(wHid().concat([id]))].slice(-200));WM.L=WM.L.filter(x=>x.id!==id);paint()};
// המונים: על האריח בבית, בכפתור "מהמייל" בצעד 1, בכותרת החלון. בלי ציור מחדש של המסך
function bdg(){const k=n();document.querySelectorAll('[data-edbmn]').forEach(e=>{e.textContent=k?(k===1?'דף אכיל אחד מהמייל':k+' דפים אכילים מהמייל'):'';e.hidden=!k});
 document.querySelectorAll('[data-edbmb]').forEach(e=>{e.textContent=String(k);e.hidden=!k})}
const tileBdg=()=>{const k=n();return `<small data-edbmn style="display:block;margin:4px auto 0;width:fit-content;padding:2px 8px;border-radius:10px;background:#e0483e;color:#fff;font-weight:800;font-size:.8rem"${k?'':' hidden'}>${k?(k===1?'דף אכיל אחד מהמייל':k+' דפים אכילים מהמייל'):''}</small>`};
const srcBtn=()=>{const k=n();return `<button class="edO edAlb" data-a="edbmList" style="position:relative"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg><span>מהמייל<small>קבצים לדף אכיל שהגיעו לתיבת המייל של העסק</small></span><b data-edbmb style="margin-inline-start:auto;min-width:26px;height:26px;padding:0 7px;border-radius:13px;background:#e0483e;color:#fff;font-size:.95rem;line-height:26px;text-align:center"${k?'':' hidden'}>${k}</b></button>`};

/* ---------- הורדת קובץ (Storage, עם ההרשאה של המשתמש) – כמו albGet: fetch, ובטלפון ניסיון שני דרך CapacitorHttp ---------- */
const fErr=s=>new Error(s===403||s===404?'הקובץ כבר לא קיים (אולי סומן "טופל" במכשיר אחר)':'ההורדה נכשלה ('+s+')');
async function fget(f){if(M.bl.has(f.path))return M.bl.get(f.path);
 const u=STB()+'/'+encodeURIComponent(f.path)+'?alt=media',t=await tok();let r,b;
 try{r=await fetch(u,{headers:{Authorization:'Firebase '+t},cache:'no-store'})}catch(e){r=null}
 if(r){if(!r.ok)throw fErr(r.status);b=await r.blob()}
 else{const C=root.Capacitor,N=C&&C.isNativePlatform&&C.isNativePlatform()&&C.Plugins&&C.Plugins.CapacitorHttp;if(!N)throw new Error('אין חיבור לאינטרנט');
  let x;try{x=await N.request({url:u,method:'GET',headers:{Authorization:'Firebase '+t},responseType:'blob'})}catch(e){throw new Error('אין חיבור לאינטרנט')}
  if(!x||x.status!==200)throw fErr(x&&x.status||0);
  const bin=atob(String(x.data||'').replace(/^data:[^,]*,/,'')),a=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)a[i]=bin.charCodeAt(i);b=new Blob([a],{type:f.type})}
 if(b.type!==f.type)b=new Blob([b],{type:f.type});M.bl.set(f.path,b);return b}
function free(){M.th.forEach(u=>{try{URL.revokeObjectURL(u)}catch(e){}});M.th.clear();M.bl.clear()}
// תמונה ממוזערת: רק לתמונות (PDF – סמל), עד 3 הורדות במקביל
let TQ=0;const TW=[];
function thumb(im){const p=im.dataset.p,it=M.L.find(x=>x.files.some(f=>f.path===p)),f=it&&it.files.find(f=>f.path===p);if(!f||im.dataset.ld)return;im.dataset.ld='1';
 if(M.th.has(p)){im.src=M.th.get(p);return}
 const run=async()=>{TQ++;try{const u=URL.createObjectURL(await fget(f));M.th.set(p,u);if(im.isConnected)im.src=u}catch(e){if(im.isConnected)im.alt='לא נטען'}TQ--;const nx=TW.shift();if(nx)nx()};if(TQ<3)run();else TW.push(run)}

/* ---------- הרשימה ---------- */
// 9.12.2026: שם קובץ בבידוד כיוון – שם בעברית: <bdi> לשם והסיומת בכיוון LTR; שם בלי עברית (1001407732.jpg) – כולו LTR
function fnH(n){const s=String(n||''),m=/^(.*?)(\.[A-Za-z0-9]{1,5})$/.exec(s);
 if(!/[\u0590-\u05FF]/.test(s))return `<bdi dir="ltr">${esc(s)}</bdi>`;
 return m&&m[1]?`<bdi dir="rtl"><bdi>${esc(m[1])}</bdi><bdi dir="ltr">${esc(m[2])}</bdi></bdi>`:`<bdi dir="rtl">${esc(s)}</bdi>`}
// מספר הדפים: תמונה – דף; PDF – כל עמוד דף נפרד (pg מהשרת; לא ידוע – 1)
const pgN=fs=>fs.reduce((a,f)=>a+(f.type==='application/pdf'&&f.pg>0?f.pg:1),0);
const pdfIco='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:40px;height:40px"><path d="M7 3h7l4 4v14H7zM14 3v4h4"/><path d="M9.5 13h5M9.5 17h5"/></svg>';
function card(x){const fs=x.files.map((f,i)=>`<button data-a="edbmOpen" data-v="${esc(x.id)}|${i}" style="border:2px solid var(--line);border-radius:10px;background:var(--card);color:inherit;padding:4px;min-height:44px;font:inherit;min-width:0;display:flex;flex-direction:column;align-items:center;gap:4px">${f.type==='application/pdf'?`<span style="width:100%;aspect-ratio:1;display:flex;align-items:center;justify-content:center;background:#fff;color:#c33;border-radius:6px">${pdfIco}</span>`:`<img data-p="${esc(f.path)}" alt="" style="width:100%;aspect-ratio:1;object-fit:contain;background:#fff;border-radius:6px;display:block">`}<small style="display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${fnH(f.name)}</small>${f.type==='application/pdf'&&f.pg>1?`<small class="note">${f.pg} עמודים</small>`:''}<b style="font-size:.8rem;color:var(--acc)">פתח להדפסה</b></button>`).join('');
 const np=pgN(x.files),pays=x.pay.map((f,i)=>`<button class="btn g s" data-a="edbmPay" data-v="${esc(x.id)}|${i}" style="min-height:44px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${fnH(f.name)}</button>`).join('');
 return `<div class="card" style="margin-bottom:10px;border-color:var(--acc)"><div class="note" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span>${x.src==='app'?'נשלח מהאפליקציה אל:':'מאת:'}</span><b dir="ltr" style="overflow-wrap:anywhere">${esc(frH(x.from)||'(לא ידוע)')}</b><span>· ${esc(ago(x.at))}</span></div>
${x.ua?'<div style="color:#e6a21a;font-size:.85rem;font-weight:700;margin-top:2px">⚠ Gmail לא אישר שהמייל באמת נשלח מהכתובת הזו – בדקו שהקובץ מוכר</div>':''}
${x.subj?`<div style="margin-top:4px"><span class="note">נושא:</span> <b style="overflow-wrap:anywhere">${esc(x.subj)}</b></div>`:''}
${x.txt?`<div dir="auto" style="margin-top:8px;padding:10px 12px;border-radius:10px;background:color-mix(in srgb,var(--acc) 14%,transparent);border-inline-start:5px solid var(--acc);font-size:1.15rem;font-weight:700;white-space:pre-wrap;overflow-wrap:anywhere">${esc(x.txt)}</div>`:''}
${x.note?`<div class="edWarn" style="margin-top:8px">${esc(x.note)}</div>`:''}
${x.plan?planBox(x):''}${stBox(x)}
${fs?`<div style="display:grid;grid-template-columns:repeat(${Math.min(3,Math.max(2,x.files.length))},minmax(0,1fr));gap:8px;margin-top:10px">${fs}</div>`:''}
${x.files.length>1?`<button class="btn w" data-a="edbmAll" data-v="${esc(x.id)}" style="margin-top:8px;min-height:52px;font-size:1.05rem">הדפס הכל (${np})</button>`:''}
${pays?`<div style="margin-top:8px;padding:8px 10px;border-radius:10px;border:2px solid #3fb950"><b style="color:#3fb950">אישור תשלום</b> <span class="note">– נשמר מהמייל, לא להדפסה</span><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${pays}</div></div>`:''}
<button class="btn g w" data-a="edbmDone" data-v="${esc(x.id)}" style="margin-top:10px;min-height:48px">✓ טופל</button></div>`}
// 30.11: ההוראות שהמזכירה מצאה במייל + "פתח טיוטה מוכנה"
const cmS=mm=>(Math.round(mm)/10).toFixed(1).replace(/\.0$/,'');
const itTxt=it=>{const sz=it.w==null?'מידה לא ברורה':it.sh==='r'?(it.h==null?'מידה לא ברורה':cmS(it.w)+'×'+cmS(it.h)+' ס"מ'):cmS(it.w)+' ס"מ';return (it.n!=null?it.n+' × ':'? × ')+(it.sh==='c'?'עיגול':it.sh==='s'?'ריבוע':it.sh==='r'?'מלבן':'צורה לא ברורה')+' '+sz};
function planBox(x){const p=x.plan;
 return `<div style="margin-top:8px;padding:10px 12px;border-radius:10px;border:2px solid var(--acc)"><b>ההוראות שנמצאו במייל:</b><ul style="margin:4px 0 0;padding-inline-start:20px">${p.items.map(it=>`<li>${esc(itTxt(it))}</li>`).join('')}</ul>
${p.items.some(it=>it.many)?'<div style="color:#e0483e;font-weight:700;margin-top:4px">⚠ ההזמנה גדולה מדי – לבדוק (יותר מ-20 דפים)</div>':''}${p.st==='check'?'<div style="color:#e6a21a;font-weight:700;margin-top:4px">⚠ חסרים פרטים – לבדוק לפני ההדפסה</div>':p.st==='ask'?'<div style="color:#e6a21a;font-weight:700;margin-top:4px">⚠ יש מידה שלא נכנסת בדף A4 – לברר עם הלקוחה</div>':''}
<button class="btn w" data-a="edbmDraft" data-v="${esc(x.id)}" style="margin-top:8px;min-height:52px;font-size:1.1rem">פתח טיוטה מוכנה</button></div>`}
// 30.11 סבב 2: מה קרה מול הלקוחה (שאלה / תצוגה לאישור)
const PVW={from:'התשובה לא מהכתובת המקורית (או שהמייל לא מאומת)',chg:'יש בתשובה הערה או שאלה',stale:'היא אישרה גרסה קודמת – הטיוטה שונתה אחרי השליחה',stop:'"עצור הכל" פעיל',nostation:'אין תחנת הדפסה פעילה',state:'הטיוטה כבר לא חיכתה לאישור'};
const PVE={box:'תיבת המייל לא מחוברת',to:'אין כתובת של הלקוחה',stop:'"עצור הכל" פעיל',out:'מכסת המיילים היוצאים להיום',gmail:'תקלה ב-Gmail',render:'הכנת התצוגה נכשלה'};
function stBox(x){const a=x.ask,v=x.pv,L=[],ans=t=>t?`<div dir="auto" style="margin-top:4px;padding:6px 10px;border-radius:8px;background:color-mix(in srgb,var(--acc) 10%,transparent);white-space:pre-wrap;overflow-wrap:anywhere">"${esc(t)}"</div>`:'',ln=(c,t,b)=>L.push(`<div style="margin-top:6px;font-weight:700;color:${c}">${t}</div>${b||''}`);
 if(a){if(a.st==='sent'||a.st==='sending')ln('var(--acc)','✉ נשלחה ללקוחה שאלה על המידה שלא נכנסת – ממתין לתשובה');else if(a.st==='ans')ln(a.why?'#e6a21a':'#3fb950',a.why==='from'?'⚠ הגיעה תשובה לשאלה על המידה – לא מהכתובת המקורית, לבדוק':a.why?'⚠ הלקוחה ענתה על המידה – התשובה לא ברורה, לבדוק':'✓ הלקוחה ענתה על המידה – ההוראות עודכנו',ans(a.ans));else if(a.st==='err')ln('#e6a21a','⚠ השאלה על המידה לא נשלחה ללקוחה ('+esc(PVE[a.why]||a.why||'תקלה')+') – לברר איתה')}
 if(v){const W=v.why?PVW[v.why]||'':'';
  if(v.st==='draft')ln('var(--acc)','📝 המערכת הכינה טיוטה מההוראות – לא נשלחה ללקוח (שליחה לבד כבויה). בדקו ולחצו "שלח"',dBtns(x,v));
  else if(v.st==='fixd')ln('var(--acc)','📝 הלקוחה ביקשה שינוי והמערכת הכינה תיקון – לא נשלח עדיין. בדקו ולחצו "שלח"',ans(v.ans)+(v.chg?`<div class="note" style="white-space:pre-wrap;margin-top:4px">${esc(v.chg)}</div>`:'')+dBtns(x,v));
  else if(v.st==='fix')ln('var(--acc)','⏳ המערכת מתקנת עכשיו את הטיוטה לפי בקשת הלקוחה',ans(v.ans));
  else if(v.st==='img')ln('var(--acc)','✉ ביקשנו מהלקוחה לצרף תמונה – ממתין לתשובה',ans(v.ans));
  else if(v.st==='hum'||v.st==='cap')ln('#e0483e','⚠ הבקשה של הלקוחה הועברה אליכם'+(v.st==='cap'?' (הגעתם לתקרת העלות של התיקונים)':v.why==='human'?' (ביקשה נציג)':'')+' – הלקוחה קיבלה הודעה שנחזור אליה',ans(v.ans)+oBtn(x,v.rv));
  else if(v.st==='sent'||v.st==='sending')ln('var(--acc)','✉ נשלחה ללקוחה טיוטה לאישור'+(v.np>1?' ('+v.np+' דפים)':'')+(v.fn?' – תוקן אוטומטית (סבב '+v.fn+')':'')+' – כשהיא תאשר במייל, הדף יודפס לבד',(v.fn?ans(v.ans):'')+oBtn(x,v.rv));
  else if(v.st==='printed'&&x.wt)ln('var(--acc)','⏳ ממתין לאיסוף – ההזמנה תודפס בחנות כשהלקוחה תגיע'+(x.wt==='sent'?' · נשלחה ללקוחה הודעה':''),ans(v.ans)); // 11.12.2026
  else if(v.st==='printed'||v.st==='done')ln('#3fb950',(v.src==='direct'?'✓ גיטי שלחה להדפסה ישירה (A4 מלא)':v.src==='rep'?'✓ נשלח להדפסה על ידי הצוות':'✓ הלקוחה אישרה – נשלח להדפסה בתחנה')+(x.okm==='sent'?' · נשלחה ללקוחה הודעת "הודפס בהצלחה"':''),ans(v.ans));
  else if(v.st==='chg')ln('#e0483e','⚠ הלקוחה ענתה ולא אישרה – לא הודפס'+(W?' ('+esc(W)+')':''),ans(v.ans));
  else if(v.st==='stale')ln('#e6a21a','⚠ הטיוטה שונתה אחרי השליחה – השינוי לא נשלח ללקוחה. פתחו ושלחו שוב'+(v.ans?' (הלקוחה ענתה: '+esc(W||'')+')':''),ans(v.ans));
  else if(v.st==='perr'&&v.why==='pickup')ln('#e0483e','⚠ ההזמנה חיכתה לאיסוף ולא נאספה תוך 3 ימים – לא הודפסה',ans(v.ans)); // 11.12.2026
  else if(v.st==='perr')ln('#e0483e','⚠ הלקוחה אישרה, אבל ההדפסה בתחנה נכשלה – להדפיס מהאלבום',ans(v.ans));
  else if(v.st==='err')ln('#e6a21a','⚠ הטיוטה לא נשלחה ללקוחה ('+esc(PVE[v.why]||v.why||'תקלה')+')')}
 if(x.hu)ln('#e0483e','⚠ הלקוחה ביקשה נציג אנושי – גיטי לא עונה לה ולא מדפיסה לבד');
 if(x.td&&!x.hu)ln('#e0483e','⚠ לטיפול: '+esc(TDW[x.td.why]||'לבדוק'),ans(x.td.txt));
 if(v&&v.rv&&mgr())L.push(`<button class="btn g s" data-a="edbmVers" data-v="${esc(x.id)}" style="margin-top:6px;min-height:44px">גרסאות</button>`);
 {const c=convBox(x);if(c)L.push(c)}
 return L.length?`<div style="margin-top:8px">${L.join('')}</div>`:''}
// 11.12.2026 (בעל העסק): כל ההתכתבות עם הלקוחה (המייל המקורי + hx מהשרת), כדי שהעובד יבין מה בדיוק היא ביקשה
function convBox(x){const H=(Array.isArray(x.hx)?x.hx:[]).filter(h=>h&&(h.w==='c'||h.w==='b')&&typeof h.t==='string'&&h.t),F=[];
 if(x.txt&&!H.some(h=>h.w==='c'&&h.t.indexOf(String(x.txt).slice(0,40))>=0))F.push({w:'c',t:String(x.txt),at:x.at});
 const A=F.concat(H);if(!A.length)return '';
 const tm=v=>{try{return v?new Date(v).toLocaleString('he-IL',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'}):''}catch(e){return ''}};
 return `<details style="margin-top:8px"${x.td?' open':''}><summary style="cursor:pointer;font-weight:700;min-height:40px;display:flex;align-items:center">💬 ההתכתבות עם הלקוחה (${A.length})</summary>${A.map(h=>`<div dir="auto" style="margin-top:6px;padding:6px 10px;border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere;background:${h.w==='c'?'color-mix(in srgb,var(--acc) 10%,transparent)':'color-mix(in srgb,#3fb950 10%,transparent)'}"><div class="note" style="font-weight:700">${h.w==='c'?'הלקוחה':'אנחנו (גיטי / הצוות)'}${h.at?' · '+esc(tm(h.at)):''}</div>${esc(h.t)}</div>`).join('')}</details>`}
// שלב ג': "שלח" (טיוטה / תיקון שממתינים), "פתח" (הגרסה מהענן לעריכה)
const oBtn=(x,n)=>n?`<button class="btn g s" data-a="edbmRev" data-v="${esc(x.id)}|${n}" style="margin-top:6px;min-height:44px">פתח לעריכה</button>`:'';
const dBtns=(x,v)=>`<div style="display:flex;gap:8px;margin-top:6px"><button class="btn" data-a="edbmDs" data-v="${esc(x.id)}" style="min-height:48px;flex:1">שלח ללקוח</button>${v.drv?`<button class="btn g" data-a="edbmRev" data-v="${esc(x.id)}|${v.drv}" style="min-height:48px;flex:1">פתח לעריכה</button>`:''}</div>`;
async function list(){cfgKeep=null;const H3='<h3>דפים אכילים מהמייל</h3>';dlg(H3+'<p class="note">טוען…</p>');
 const wp=wLoad(); // במקביל לטעינת הרשימה
 try{await load()}catch(e){if(!M.L.length){dlg(H3+`<p class="note">${e&&e.offline?'אין חיבור לאינטרנט – הקבצים נמצאים בענן.':'הרשימה לא נטענה.'}</p><button class="btn g w" data-a="closeDlg">סגירה</button>`);return}}
 await wp;paint()}
function paint(){const d=document.getElementById('dlg'),open=d&&d.open&&document.getElementById('edbmW');
 const h=`<h3>דפים אכילים מהמייל${M.L.length?' ('+M.L.length+')':''}</h3><div id="edbmW"><p class="note" style="margin:0 0 8px">קבצים שהגיעו במייל והמזכירה זיהתה כדף אכיל. אחרי ההדפסה – "טופל".</p>
${bizBar()}${gitiBar()}<div style="max-height:62vh;overflow:auto">${wBox()}${M.L.length?M.L.map(card).join(''):'<p class="note">אין כרגע קבצים חדשים מהמייל.</p>'}${M.A.length?'<h4 style="margin:12px 0 6px">נשלחו ללקוחות לאישור מהאפליקציה ('+M.A.length+')</h4>'+M.A.map(card).join(''):''}</div></div><button class="btn g w" data-a="closeDlg" style="margin-top:8px">סגירה</button>`;
 if(!open&&arguments[0]==='soft')return;dlg(h);document.querySelectorAll('#edbmW img[data-p]').forEach(thumb)}
ACT.edbmList=()=>{list()};
/* ---------- שלב ד': חלון "לטיפול" והגדרות גיטי ---------- */
const TDW={req:'בקשה מיוחדת במייל שגיטי לא הצליחה לבצע לבד',human:'הלקוחה ביקשה נציג אנושי',q:'הלקוחה שאלה שאלה',price:'שאלה על מחיר',pdf:'קובץ PDF / תמונה שאי אפשר להדפיס ישר',lim:'יותר מדי תמונות להדפסה ישירה',thr:'הגענו לתקרת ההודעות האוטומטיות בשיחה',addr:'הגענו לתקרת ההודעות היומית ללקוחה',ask:'הלקוחה לא השלימה את הפרטים',no:'הלקוחה לא אישרה הדפסה ישירה',perr:'ההדפסה בתחנה נכשלה',nostation:'אין תחנת הדפסה פעילה',stop:'"עצור הכל" פעיל',render:'הכנת הדף נכשלה',from:'תשובה לא מהכתובת המקורית',many:'במייל יותר מ-20 קבצים – נקלטו 20 הראשונים, את השאר לבדוק במייל',thrf:'הגיעו קבצים בשרשור והמזכירה לא בדקה אותם',tk:'הבקשות לא התבררו עד הסוף (אחרי שאלות הבהרה)',part:'חלק מהבקשות גיטי לא יכלה לבצע – השאר בוצע',aiimg:'עריכת התמונה ב-AI לא בוצעה (הסיבה בפירוט)',pickup:'ההזמנה לא נאספה תוך 3 ימים',go:'נשלח "הבנתי, מבצעת" והתצוגה לא נשלחה – לבדוק ולשלוח',tkx:'הלקוחה ענתה על שאלות ההבהרה וגיטי לא הצליחה להמשיך – לבדוק'};
// הסטטוס של פריט בעברית: t – טקסט, c – צבע, w – ממתין לנציג
function gst(x){const a=x.ask,v=x.pv,W=(t,why)=>({t,c:'#e0483e',w:true,why:why||''});
 if(x.hu)return W('אצל נציג',TDW.human);if(x.td)return W('אצל נציג',TDW[x.td.why]||'לבדוק');
 if(v){if(v.st==='hum'||v.st==='cap')return W('אצל נציג','הבקשה הועברה לנציג');if(v.st==='chg')return W('אצל נציג','ענתה ולא אישרה');
  if(v.st==='fixd'||v.st==='draft')return W('ממתין לאישור','טיוטה ממתינה ל"שלח"');if(v.st==='perr')return W('תקלה',v.why==='pickup'?TDW.pickup:'ההדפסה בתחנה נכשלה');if(v.st==='err')return W('תקלה','הטיוטה לא נשלחה')}
 if(a&&a.st==='err')return W('תקלה','השאלה לא נשלחה');
 if(a&&(a.st==='sent'||a.st==='sending'))return{t:'נשאלה',c:'var(--acc)',why:a.k==='print'?'"להדפיס?"':'פרטים חסרים'};
 if(v){if(v.st==='sent'||v.st==='sending'||v.st==='stale')return{t:'ממתין לאישור',c:'var(--acc)'};if(v.st==='img')return{t:'נשאלה',c:'var(--acc)',why:'ביקשנו תמונה'};if(v.st==='fix')return{t:'בתיקון',c:'var(--acc)'};
  if(v.st==='printed'&&x.wt)return{t:'ממתין לאיסוף',c:'var(--acc)',why:'יודפס כשהלקוחה תגיע'}; // 11.12.2026
  if(v.st==='printed')return{t:'נשלח להדפסה',c:'#3fb950'};if(v.st==='done')return{t:'הודפס',c:'#3fb950',why:x.okm==='sent'?'נשלחה הודעה ללקוחה':''}}
 return{t:'חדש',c:'var(--acc)'}}
const all=()=>M.L.concat(M.A);
// 11.12.2026 (בעל העסק): הכפתור "לטיפול" מסומן (עם מספר) גם כשיש פריט "חדש" שאף אחד עוד לא טיפל בו – לא רק כשממתין לנציג
const nTodo=()=>ok()?all().filter(x=>{const g=gst(x);return g.w||g.t==='חדש'}).length:0;
// 11.12.2026 (בעל העסק): שורה ברורה "גיטי: פעילה / כבויה" (מ-edbc/_cfg; קריאה – מנהל / עובד עם edb), כדי שלא יתבלבלו עם "שליחה לבד"
const GS={on:null,t:0};
function gLoad(fresh){if(!fresh&&GS.on!=null&&Date.now()-GS.t<60000)return;GS.t=Date.now();fsx('/edbc/_cfg').then(d=>{const v=!!(d&&d.fields&&d.fields.on&&d.fields.on.booleanValue===true);if(v!==GS.on){GS.on=v;paint('soft')}}).catch(e=>{if(e&&e.code===404&&GS.on!==false){GS.on=false;paint('soft')}})}
function gitiLine(){gLoad();if(GS.on==null)return '';return `<div class="note" id="gitiSt" style="margin:0 0 6px">גיטי: <b style="color:${GS.on?'#3fb950':'#e0483e'}">${GS.on?'פעילה – מטפלת לבד במיילים החדשים':'כבויה – מיילים חדשים ממתינים לכם'}</b>${mgr()?' <span>(משנים ב"הגדרות גיטי")</span>':''}</div>`}
function gitiBar(){const k=nTodo();return `${gitiLine()}<div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 8px"><button class="btn${k?'':' g'} s" data-a="edbmTodo" style="min-height:44px;flex:1">לטיפול${k?' ('+k+')':''}</button>${mgr()?'<button class="btn g s" data-a="edbmCfg" style="min-height:44px">הגדרות גיטי</button>':''}</div>`}
function todoRow(x){const g=gst(x),last=x.td&&(x.td.ans||x.td.txt)||x.pv&&x.pv.ans||x.ask&&x.ask.ans||'',canP=!(x.pv&&['printed','done','sending','fix','stale'].includes(x.pv.st))&&(x.pv&&x.pv.np||x.files.length>0);
 return `<div class="card" style="margin-bottom:8px;padding:10px"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="padding:2px 10px;border-radius:12px;border:2px solid ${g.c};color:${g.c}">${esc(g.t)}</b><span class="note">${esc(ago(x.at))}</span>${x.subj?`<span style="overflow-wrap:anywhere">${esc(x.subj)}</span>`:''}</div>
${g.why?`<div style="margin-top:4px;font-weight:700;color:${g.c}">${esc(g.why)}</div>`:''}${last?`<div dir="auto" class="note" style="margin-top:4px;white-space:pre-wrap;overflow-wrap:anywhere">"${esc(last)}"</div>`:''}${x.rp&&x.rp.txt?`<div class="note" style="margin-top:4px">ענינו: "${esc(x.rp.txt.slice(0,120))}"</div>`:''}${convBox(x)}
${x.td&&x.td.kn?`<div style="margin-top:6px;padding:8px;border:1px solid var(--acc);border-radius:10px"><div class="note" style="font-weight:700">תשובה שמורה (מבקשת אישור):</div><div dir="auto" style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(x.td.kn.a)}</div><button class="btn s" data-a="edbmKnSend" data-v="${esc(x.id)}" style="min-height:44px;width:100%;margin-top:6px">לשלוח את התשובה הזו</button></div>`:''}
<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button class="btn s" data-a="edbmRep" data-v="${esc(x.id)}" style="min-height:44px;flex:1">מענה</button><button class="btn g s" data-a="edbmFix" data-v="${esc(x.id)}" style="min-height:44px;flex:1">תיקון</button>${canP?`<button class="btn g s" data-a="edbmPr" data-v="${esc(x.id)}" style="min-height:44px;flex:1">הדפסה</button>`:''}${mgr()&&(x.hu||x.td)?`<button class="btn g s" data-a="edbmRes" data-v="${esc(x.id)}" style="min-height:44px;flex:1">החזר לגיטי</button>`:''}</div></div>`}
function todo(){if(!ok())return;const L=all(),wait=L.filter(x=>gst(x).w),by=new Map();
 for(const x of L){const k=x.from||'(לא ידוע)';if(!by.has(k))by.set(k,[]);by.get(k).push(x)}
 const grp=[...by.entries()].map(([f,xs])=>`<h4 dir="ltr" style="margin:12px 0 6px;text-align:right;overflow-wrap:anywhere">${esc(f)} <span class="note">(${xs.length})</span></h4>${xs.map(todoRow).join('')}`).join('');
 dlg(`<h3>לטיפול</h3><div id="edbmT"><div style="max-height:66vh;overflow:auto"><h4 style="margin:0 0 6px;color:#e0483e">ממתין לנציג (${wait.length})</h4>${wait.length?wait.map(x=>`<div class="note" style="margin:0 0 4px"><b dir="ltr">${esc(frH(x.from)||'')}</b> – ${esc(gst(x).why||gst(x).t)}</div>`).join(''):'<p class="note">אין כרגע פריטים שממתינים לנציג.</p>'}
<h4 style="margin:14px 0 4px">כל הלקוחות</h4>${grp||'<p class="note">אין פריטים פתוחים.</p>'}</div></div><div style="display:flex;gap:8px;margin-top:8px"><button class="btn g w" data-a="edbmList">חזרה</button><button class="btn g w" data-a="closeDlg">סגירה</button></div>`)}
ACT.edbmTodo=async()=>{if(!ok())return;try{await load()}catch(e){}todo()};
ACT.edbmRep=el=>{const x=item(el&&el.dataset.v);if(!x)return;
 dlg(`<h3>מענה ללקוחה</h3><p class="note">התשובה תישלח בשרשור של המייל, רק לכתובת: <b dir="ltr">${esc(frH(x.from))}</b></p>${x.ua?'<div class="edWarn" style="margin:0 0 8px">⚠ Gmail לא אישר שהמייל באמת נשלח מהכתובת הזו – אל תשלחו פרטים אישיים או קישורים לפני שבדקתם מול הלקוחה</div>':''}<textarea id="edbmRepT" dir="auto" maxlength="2000" rows="6" style="width:100%;box-sizing:border-box;font:inherit"></textarea>
<label style="display:flex;gap:8px;align-items:center;min-height:44px;margin-top:6px"><input type="checkbox" id="edbmRepK"${REP.id===x.id&&!REP.k?'':' checked'}> לשמור לפעם הבאה (גיטי תענה לבד על אותה שאלה)</label><div style="display:flex;gap:8px;margin-top:8px"><button class="btn w" data-a="edbmRep2" data-v="${esc(x.id)}">שליחה</button><button class="btn g w" data-a="edbmTodo">ביטול</button></div>`);
 const ta=document.getElementById('edbmRepT');if(ta&&REP.id===x.id)ta.value=REP.t};
// שלב ד' חלק ב': "לשמור לפעם הבאה" – הנוסח שנשלח נשמר כאן בין החלונות (חזרה לעריכה בלי לאבד אותו)
let REP={id:'',t:'',k:true};
const one=s=>String(s||'').replace(/\s+/g,' ').trim();
// תיקון בדיקת אבטחה: בלי שם הלקוחה בתשובה השמורה – שורת פנייה ראשונה ("היי דנה," / "שלום רב לדנה," / "Hi Dana," / "תודה דנה," / "דנה היקרה,")
// לא נכנסת למילוי מראש (אותם דפוסים כמו בשרת, lib/edb-kn.js). נשאר ריק – הטקסט המקורי נשאר, עם אזהרה. השרת בודק שוב (גם עם AI)
const GRT='(?:היי|הי|הלו|שלום|בוקר טוב|ערב טוב|צהריים טובים|לילה טוב|לכבוד|תודה|hi|hello|hey|dear|thanks|thank you)';
const GRT_L=[new RegExp('^\\s*'+GRT+'(?:\\s+[^\\s,!.?:;]+){0,3}\\s*[,!.:]?\\s*$','i'),/^\s*[^\s,.!?:;]+\s+ה?יקר(?:ה|ים|ות)?\s*[,!.:]?\s*$/];
const GRT_P=[new RegExp('^\\s*'+GRT+'(?:\\s+[^\\s,!.?:;]+){1,3}\\s*[,!:]\\s*','i'),/^\s*[^\s,.!?:;]+\s+ה?יקר(?:ה|ים|ות)?\s*[,!:]\s*/];
function noGreet(t){const src=String(t||'').replace(/\r/g,''),L=src.split('\n');while(L.length&&!L[0].trim())L.shift();
 if(L.length&&GRT_L.some(r=>r.test(L[0])))L.shift();else if(L.length)for(const r of GRT_P)L[0]=L[0].replace(r,'');
 const out=L.join('\n');return out.trim()?{t:out,warn:false}:{t:src,warn:true}}
ACT.edbmRep2=async el=>{const id=el&&el.dataset.v,x=item(id),t=(document.getElementById('edbmRepT')||{}).value||'',k=!!(document.getElementById('edbmRepK')||{}).checked;if(!t.trim()){toast('כתבו תשובה');return}
 REP={id,t,k};if(!k)return repSend(el,id,t,null);if(!x)return;
 const q=one(x.td&&(x.td.txt||x.td.ans)||x.pv&&x.pv.ans||x.ask&&x.ask.ans||'').slice(0,120),ng=noGreet(t),a=one(ng.t).slice(0,280);
 dlg(`<h3>מה לשמור לפעם הבאה</h3><p class="note">כשלקוחה תשאל את אותה שאלה, גיטי תשלח את התשובה <b>בדיוק</b> כפי שכתובה כאן. אם יש ספק – זה יגיע אליכם ל"לטיפול".</p><div class="edWarn" style="margin:0 0 8px">בלי טלפונים, קישורים, מחירים ומספרים (מספר הזמנה וכו'). עדיף תשובה כללית שמתאימה לכל לקוחה – אם יש שם, כתובת או פרטי הזמנה מסוימת, גיטי תבקש מכם אישור בכל פעם לפני שהיא שולחת.</div><p class="note" style="margin:0 0 8px">גיטי תבדוק שאין פרטים אישיים לפני שמירה.</p>${ng.warn?'<div class="edWarn" style="margin:0 0 8px">⚠ נראה שהתשובה היא רק פנייה – בדקו שאין בה שם לפני השמירה</div>':''}
<label for="edbmKq" style="display:block;font-weight:700">השאלה</label><input id="edbmKq" dir="auto" maxlength="120" style="width:100%;box-sizing:border-box;font:inherit;min-height:44px" value="${esc(q)}">
<label for="edbmKa" style="display:block;font-weight:700;margin-top:8px">התשובה</label><textarea id="edbmKa" dir="auto" maxlength="280" rows="4" style="width:100%;box-sizing:border-box;font:inherit">${esc(a)}</textarea>
<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button class="btn s" data-a="edbmRep3" data-v="${esc(id)}" data-k="1" style="min-height:44px;flex:1">שליחה ושמירה</button><button class="btn g s" data-a="edbmRep3" data-v="${esc(id)}" data-k="0" style="min-height:44px;flex:1">שליחה בלי לשמור</button><button class="btn g s" data-a="edbmRep" data-v="${esc(id)}" style="min-height:44px;flex:1">חזרה</button></div>`)};
ACT.edbmRep3=el=>{const id=el&&el.dataset.v;if(!id||REP.id!==id||!REP.t.trim())return;
 if(el&&el.dataset.k!=='1')return repSend(el,id,REP.t,null);
 const q=one((document.getElementById('edbmKq')||{}).value),a=one((document.getElementById('edbmKa')||{}).value);
 if(!q||!a){toast('כתבו שאלה ותשובה לשמירה, או לחצו "שליחה בלי לשמור"');return}
 return repSend(el,id,REP.t,{q:q.slice(0,120),a:a.slice(0,280)})};
const KN_OK={saved:'התשובה נשלחה ונשמרה לפעם הבאה',dup:'התשובה נשלחה (התשובה הזו כבר שמורה)',off:'התשובה נשלחה. לא נשמרה: גיטי כבויה בעסק',tomb:'התשובה נשלחה. לא נשמרה: הנוסח הזה נמחק בעבר מהידע'};
async function repSend(el,id,t,kn){if(el)el.disabled=true;let r=null;
 try{r=await fnCall('secEdbmPv',Object.assign({op:'rep',mid:id,text:t.slice(0,2000)},kn?{kn}:{}))}catch(e){if(el)el.disabled=false;toast('לא נשלח: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e));return}
 REP={id:'',t:'',k:true};toast(kn?(r&&r.knMsg?'התשובה נשלחה. '+r.knMsg:KN_OK[r&&r.kn]||'התשובה נשלחה. השמירה לפעם הבאה נכשלה'):'התשובה נשלחה');await ACT.edbmTodo()}
// 8.12.2026 (החלטת בעל העסק): תשובה שמורה שמבקשת אישור (td.kn) – "לשלוח את התשובה הזו" (op knsend); אחר כך "בכל פעם – לענות לבד?" (op knok)
ACT.edbmKnSend=async el=>{const x=item(el&&el.dataset.v);if(!x||!x.td||!x.td.kn)return;const kid=x.td.kn.id;if(el)el.disabled=true;let r=null;
 try{r=await fnCall('secEdbmPv',{op:'knsend',mid:x.id,id:kid});toast('התשובה נשלחה')}catch(e){if(el)el.disabled=false;toast('לא נשלח: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e));return}
 if(r&&r.ask)return dlg(`<h3>לענות לבד מעכשיו?</h3><p>בכל פעם שתגיע שאלה כזו – לענות לבד את התשובה הזו?</p><div dir="auto" class="note" style="white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 8px">"${esc(x.td.kn.a)}"</div><div style="display:flex;gap:8px"><button class="btn w" data-a="edbmKnOk" data-v="${esc(kid)}">כן, לענות לבד</button><button class="btn g w" data-a="edbmTodo">לא, לבקש אישור</button></div>`);
 await ACT.edbmTodo()};
ACT.edbmKnOk=async el=>{const id=el&&el.dataset.v;if(!id)return;if(el)el.disabled=true;
 try{await fnCall('secEdbmPv',{op:'knok',id,on:true});toast('מעכשיו גיטי תענה לבד על השאלה הזו')}catch(e){toast('לא נשמר: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}await ACT.edbmTodo()};
ACT.edbmFix=el=>{const x=item(el&&el.dataset.v);if(!x)return;const v=x.pv,n=v&&(v.drv||v.rv);
 if(n)return ACT.edbmRev({dataset:{v:x.id+'|'+n}});if(x.plan)return ACT.edbmDraft({dataset:{v:x.id}});if(x.files.length)return ACT.edbmOpen({dataset:{v:x.id+'|0'}});toast('אין מה לפתוח')};
ACT.edbmPr=el=>{const x=item(el&&el.dataset.v);if(!x)return;const np=x.pv&&x.pv.np;
 if(!np&&x.files.some(f=>f.type==='application/pdf'))return dlg(`<h3>הדפסת PDF</h3><p>הקובץ ייפתח במסך ההדפסה – כל עמוד כדף נפרד. בודקים ומדפיסים כרגיל, ואחר כך לוחצים "✓ טופל" עם "לשלוח ללקוחה הודעת הודפס" מסומן.</p><div style="display:flex;gap:8px"><button class="btn w" data-a="edbmAll" data-v="${esc(x.id)}">פתח להדפסה (${pgN(x.files)})</button><button class="btn g w" data-a="edbmTodo">ביטול</button></div>`);
 dlg(`<h3>להדפיס במקום הלקוחה?</h3><p>${np?(np>1?np+' דפי הטיוטה יישלחו':'דף הטיוטה יישלח'):'כל תמונה תודפס על דף A4 מלא ('+x.files.length+(x.files.length>1?' דפים':' דף')+')'} לתחנת ההדפסה. הפעולה נרשמת ביומן על שמך.</p><div style="display:flex;gap:8px"><button class="btn w" data-a="edbmPr2" data-v="${esc(x.id)}">הדפסה</button><button class="btn g w" data-a="edbmTodo">ביטול</button></div>`)};
ACT.edbmPr2=async el=>{const id=el&&el.dataset.v;if(el)el.disabled=true;toast('שולח להדפסה…');
 try{await fnCall('secEdbmPv',{op:'print',mid:id});toast('נשלח לתחנת ההדפסה')}catch(e){toast('לא הודפס: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}await ACT.edbmTodo()};
ACT.edbmRes=async el=>{const id=el&&el.dataset.v;if(!mgr()||!item(id))return;if(el)el.disabled=true;
 try{await fnCall('secEdbmPv',{op:'resume',mid:id});toast('הפריט חזר לגיטי')}catch(e){toast('לא נשמר: '+(e&&e.message||e))}await ACT.edbmTodo()};
// הגדרות גיטי (מנהל): נקרא ונשמר דרך השרת (op cfg) – ברירות המחדל של לארג' פעמי מגיעות מהשרת
const DAYS=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
// 11.12.2026 (תקלה אצל בעל העסק): מעבר מ"הגדרות גיטי" ל"נוסחי הודעות" וחזרה טען את ההגדרות מחדש מהשרת – שינוי שלא נשמר (למשל סימון "גיטי מנהלת…")
//   נעלם, ו"שמירה" שמרה את המצב הישן. עכשיו מה שבטופס נשמר בצד בזמן המעבר, וחוזר לטופס עם הודעה שעוד לא נשמר
let cfgKeep=null;
function cfgGrab(){const g=id=>document.getElementById(id);if(!g('gcOn'))return null;const V=id=>(g(id)||{}).value||'',hrs={};
 for(let d=0;d<7;d++){const o=V('gcO'+d),c=V('gcC'+d);hrs[d]=o||c?o+'-'+c:''}
 const pr=V('gcPrice').trim(),pd=V('gcPday').trim();return Object.assign({on:g('gcOn').checked,sig:V('gcSig'),nosig:!!(g('gcNoSig')||{}).checked,pick:V('gcPick'),hrs,pq:!!(g('gcPq')||{}).checked,price:pr===''?null:Number(pr),pday:pd===''?null:Number(pd)},g('gcInfo')?{info:V('gcInfo')}:{},g('gcAiDay')?{aiDay:V('gcAiDay').trim()===''?30:Number(V('gcAiDay'))}:{})}
ACT.edbmCfg=async()=>{if(!mgr())return;dlg('<h3>הגדרות גיטי</h3><p class="note">טוען…</p>');let c;
 try{c=(await fnCall('secEdbmPv',{op:'cfg'})).cfg}catch(e){dlg(`<h3>הגדרות גיטי</h3><p class="note">ההגדרות לא נטענו: ${esc(e&&e.message||'')}</p><button class="btn g w" data-a="edbmList">חזרה</button>`);return}
 const kept=!!cfgKeep;if(cfgKeep){c=Object.assign({},c,cfgKeep);cfgKeep=null}
 const h=d=>String(c.hrs&&c.hrs[d]||'').split('-'),ti=(id,v)=>`<input type="time" id="${id}" value="${esc(v||'')}" style="flex:1;width:0;min-width:0;min-height:40px;font:inherit">`;
 dlg(`<h3>הגדרות גיטי – המזכירה (AI)</h3><div style="max-height:64vh;overflow:auto">${kept?'<div class="edWarn" id="gcKept" style="margin:0 0 8px">יש שינויים שעוד לא נשמרו – לחצו "שמירה"</div>':''}
<label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" id="gcOn"${c.on?' checked':''}> <b>גיטי מנהלת את הדף האכיל מהמייל</b></label>
<p class="note" style="margin:0 0 8px">כבוי – הכול כמו היום. דלוק – מענה מיידי, הדפסה ישירה כשכתוב רק "להדפיס", שאלות על פרטים חסרים, והודעת "הודפס בהצלחה".</p>
<label class="note">חתימה (ריק – "המזכירה (AI)")</label><input id="gcSig" maxlength="60" value="${esc(c.sig||'')}" style="width:100%;box-sizing:border-box;min-height:40px;font:inherit">
<label class="note" style="display:flex;gap:8px;align-items:center;min-height:40px"><input type="checkbox" id="gcNoSig" ${c.nosig?'checked':''} style="width:22px;height:22px"> בלי חתימה (בלי השורה עם השם; השורה שהמייל נשלח על ידי AI נשארת)</label>
<label class="note">נוסח איסוף בהודעת "הודפס" (ריק – בלי שורת איסוף)</label><input id="gcPick" maxlength="150" value="${esc(c.pick||'')}" style="width:100%;box-sizing:border-box;min-height:40px;font:inherit">
<div class="note" style="margin-top:8px">שעות פתיחה (ריק – סגור, בלי שורת איסוף באותו יום)</div>
${DAYS.map((n,d)=>`<div style="margin:6px 0 0"><b style="font-size:.9rem">${n}</b><div style="display:flex;gap:6px;align-items:center">${ti('gcO'+d,h(d)[0])}<span>עד</span>${ti('gcC'+d,h(d)[1])}</div></div>`).join('')}
<label style="display:flex;gap:8px;align-items:center;min-height:44px;margin-top:6px"><input type="checkbox" id="gcPq"${c.pq?' checked':''}> גיטי עונה על שאלות מחיר</label>
<label class="note">מחיר דף אכיל A4 (₪)</label><input id="gcPrice" type="number" inputmode="decimal" min="0" step="0.1" value="${c.price!=null?esc(String(c.price)):''}" style="width:100%;box-sizing:border-box;min-height:40px;font:inherit">
<label class="note">הדפסה ישירה – עד כמה דפים ביום לכל העסק (מעבר לזה – "לטיפול"; ריק = ללא הגבלה)</label><input id="gcPday" type="number" inputmode="numeric" min="0" max="500" step="1" placeholder="ללא הגבלה" value="${Number.isInteger(c.pday)?c.pday:''}" style="width:100%;box-sizing:border-box;min-height:40px;font:inherit">
${typeof c.aiDay==='number'?`<label class="note" for="gcAiDay" style="display:block;margin-top:8px">עריכת תמונות ב-AI – עד כמה עריכות ביום לכל העסק (החלפת מילים בתמונה, שיפור איכות, ניקוי סריקה, מחיקת פרט; מעבר לזה – "לטיפול"; 0 = כבוי)</label><input id="gcAiDay" type="number" inputmode="numeric" min="0" max="500" step="1" value="${c.aiDay}" style="width:100%;box-sizing:border-box;min-height:40px;font:inherit">`:''}
${typeof c.info==='string'?`<label class="note" for="gcInfo" style="display:block;margin-top:8px">מידע על העסק (גיטי עונה ממנו על שאלות: שעות, כתובת, משלוח…)</label><textarea id="gcInfo" dir="rtl" maxlength="3000" rows="8" style="width:100%;box-sizing:border-box;font:inherit">${esc(c.info)}</textarea><p class="note" style="margin:2px 0 0">גיטי עונה רק ממה שכתוב כאן (ושעות הפתיחה שלמעלה). על שאלה שאין לה תשובה כאן – נציג חוזר ללקוח.</p>`:''}
<button class="btn g w" data-a="edbmTpl" style="margin-top:12px;min-height:48px">נוסחי הודעות ללקוח</button><p class="note" style="margin:4px 0 0">שינויים במסך הזה – לשמור לפני המעבר לנוסחים.</p>
${sa()?`<details id="gkL" style="margin-top:12px;border:1px solid var(--line);border-radius:10px;padding:0 10px"><summary style="min-height:44px;line-height:44px;font-weight:800;color:var(--acc)">מה גיטי למדה (ידע ללקוחות) – מנהל-על</summary><div id="gkLB"><p class="note">טוען…</p></div></details>`:''}</div>
<div style="display:flex;gap:8px;margin-top:8px"><button class="btn w" data-a="edbmCfg2">שמירה</button><button class="btn g w" data-a="edbmList">ביטול</button></div>`);
 const dt=document.getElementById('gkL');if(dt)dt.addEventListener('toggle',()=>{if(dt.open)knLoad()})};
// 8.12.2026, שלב ד' חלק ב' (החלטת בעל העסק): "מה גיטי למדה" – קטע מתקפל בהגדרות גיטי, **מנהל-על בלבד**. רק פריטי הלקוחות (aud:'cust') של העסק הנוכחי,
// דרך secAdminKn (list aud:'cust' / edit / off / on / del, pool 'kn'). השרת בודק שוב שזה מנהל-על. מתרנדר רק בתוך #gkLB – שדות ההגדרות לא נמחקים
const sa=()=>!!(SY&&SY.sa);
const KN={L:null,ed:'',del:''};
const knQa=t=>{const m=/^ש: (.+?) ת: (.+)$/.exec(String(t||''));return m?{q:m[1],a:m[2]}:{q:'',a:String(t||'')}};
const knCall=d=>fnCall('secAdminKn',Object.assign({bizId:SY.bizId,pool:'kn'},d));
async function knLoad(){if(!sa())return;const B=document.getElementById('gkLB');if(B)B.innerHTML='<p class="note">טוען…</p>';
 try{const r=await knCall({op:'list',aud:'cust'});KN.L={items:(r&&r.kn&&Array.isArray(r.kn.items)?r.kn.items:[]).filter(i=>i&&i.aud==='cust'),n:r&&r.kn&&+r.kn.cust||0,max:r&&r.kn&&+r.kn.custMax||100,flag:!!(r&&r.flag&&r.flag.on)}}
 catch(e){KN.L=null;if(B)B.innerHTML=`<p class="note">לא נטען: ${esc(e&&e.message||'')}</p>`;return}
 KN.ed='';KN.del='';knPaint()}
function knRow(i){const x=knQa(i.text),off=i.st!=='on',dt=i.t?new Date(i.t).toLocaleDateString('he-IL'):'';
 if(KN.ed===i.id)return `<div class="card" style="margin:8px 0;padding:10px"><label for="gkQ" style="display:block;font-weight:700">השאלה</label><input id="gkQ" dir="auto" maxlength="120" value="${esc(x.q)}" style="width:100%;box-sizing:border-box;min-height:44px;font:inherit">
<label for="gkA" style="display:block;font-weight:700;margin-top:6px">התשובה</label><textarea id="gkA" dir="auto" maxlength="280" rows="3" style="width:100%;box-sizing:border-box;font:inherit">${esc(x.a)}</textarea>
<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><button class="btn s" data-a="edbmKnS" data-v="${esc(i.id)}" style="min-height:44px;flex:1">שמירה</button><button class="btn g s" data-a="edbmKnE" data-v="" style="min-height:44px;flex:1">ביטול</button></div></div>`;
 return `<div class="card" style="margin:8px 0;padding:10px${off?';opacity:.6':''}"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="padding:2px 10px;border-radius:12px;border:2px solid ${off?'var(--line)':'#3fb950'};color:${off?'inherit':'#3fb950'}">${off?'כבוי':'פעיל'}</b><b style="padding:2px 10px;border-radius:12px;border:2px solid var(--acc);color:var(--acc)">${i.ok===false?'מבקש אישור':'עונה לבד'}</b><span class="note">${esc(dt)}${i.by==='sa'?' · נערך':''}</span></div>
<div dir="auto" style="margin-top:6px;font-weight:700;overflow-wrap:anywhere">ש: ${esc(x.q)}</div><div dir="auto" style="margin-top:2px;overflow-wrap:anywhere;white-space:pre-wrap">ת: ${esc(x.a)}</div>
<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button class="btn g s" data-a="edbmKnE" data-v="${esc(i.id)}" style="min-height:44px;flex:1">עריכה</button><button class="btn g s" data-a="edbmKnT" data-v="${esc(i.id)}" data-k="${off?'on':'off'}" style="min-height:44px;flex:1">${off?'הדלקה':'כיבוי'}</button><button class="btn g s" data-a="edbmKnA" data-v="${esc(i.id)}" data-k="${i.ok===false?'1':'0'}" style="min-height:44px;flex:1">${i.ok===false?'לענות לבד':'לבקש אישור'}</button><button class="btn${KN.del===i.id?'':' g'} s" data-a="edbmKnD" data-v="${esc(i.id)}" style="min-height:44px;flex:1">${KN.del===i.id?'בטוח? למחוק':'מחיקה'}</button></div></div>`}
function knPaint(){const B=document.getElementById('gkLB');if(!B||!KN.L)return;const L=KN.L;
 B.innerHTML=`<p class="note" style="margin:6px 0">תשובות ששמרו הנציגים בחלון "לטיפול" (${L.n} מתוך ${L.max}). גיטי שולחת אותן ללקוחות מילה במילה, רק כשהיא בטוחה. מחיקה – הנוסח לא יישמר שוב.</p>
${L.flag?'':'<div class="edWarn" style="margin:0 0 6px">המענה ללקוחות מתוך הידע כבוי בעסק הזה (הדגל "זיכרון משותף" של מנהל-העל) – הפריטים נשמרים אבל גיטי לא עונה מהם.</div>'}
${L.items.length?L.items.map(knRow).join(''):'<p class="note">עוד לא נשמר ידע ללקוחות.</p>'}<button class="btn g s" data-a="edbmKnR" style="min-height:44px;width:100%;margin:4px 0 10px">רענון</button>`}
const knErr=e=>toast('לא בוצע: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e));
ACT.edbmKnR=()=>{if(sa())knLoad()};
ACT.edbmKnE=el=>{if(!sa()||!KN.L)return;KN.ed=el&&el.dataset.v||'';KN.del='';knPaint()};
ACT.edbmKnS=async el=>{const id=el&&el.dataset.v;if(!sa()||!id)return;const V=k=>String((document.getElementById(k)||{}).value||'').replace(/\s+/g,' ').trim(),q=V('gkQ'),a=V('gkA');
 if(!q||!a){toast('כתבו שאלה ותשובה');return}if(el)el.disabled=true;
 try{const r=await knCall({op:'edit',id,text:'ש: '+q+' ת: '+a});const it=KN.L.items.find(i=>i.id===id);if(it){it.text=r&&r.text||('ש: '+q+' ת: '+a);it.by='sa'}KN.ed='';toast('נשמר');knPaint()}catch(e){if(el)el.disabled=false;knErr(e)}};
ACT.edbmKnA=async el=>{const id=el&&el.dataset.v,on=el&&el.dataset.k==='1';if(!sa()||!id)return;if(el)el.disabled=true;
 try{await knCall({op:'auto',id,on});const it=KN.L.items.find(i=>i.id===id);if(it)it.ok=on;toast(on?'גיטי תענה לבד':'גיטי תבקש אישור');knPaint()}catch(e){if(el)el.disabled=false;knErr(e)}};
ACT.edbmKnT=async el=>{const id=el&&el.dataset.v,k=el&&el.dataset.k;if(!sa()||!id||!['on','off'].includes(k))return;if(el)el.disabled=true;
 try{await knCall({op:k,id});const it=KN.L.items.find(i=>i.id===id);if(it)it.st=k;toast(k==='on'?'הופעל':'כובה');knPaint()}catch(e){if(el)el.disabled=false;knErr(e)}};
ACT.edbmKnD=async el=>{const id=el&&el.dataset.v;if(!sa()||!id)return;if(KN.del!==id){KN.del=id;KN.ed='';knPaint();return}if(el)el.disabled=true;
 try{await knCall({op:'del',id});KN.L.items=KN.L.items.filter(i=>i.id!==id);KN.L.n=Math.max(0,KN.L.n-1);KN.del='';toast('נמחק');knPaint()}catch(e){if(el)el.disabled=false;knErr(e)}};
ACT.edbmCfg2=async el=>{if(!mgr())return;const V=id=>(document.getElementById(id)||{}).value||'',C=id=>!!(document.getElementById(id)||{}).checked,hrs={};
 for(let d=0;d<7;d++){const o=V('gcO'+d),c=V('gcC'+d);if(!o&&!c){hrs[d]='';continue}if(!o||!c||o>=c){toast('שעות לא תקינות ביום '+DAYS[d]);return}hrs[d]=o+'-'+c}
 const pr=V('gcPrice').trim(),pds=V('gcPday').trim(),pd=pds?Number(pds):null;if(pd!==null&&(!Number.isInteger(pd)||pd<0||pd>500)){toast('מספר הדפים ביום – 0 עד 500');return}
 const aiE=document.getElementById('gcAiDay'),ais=aiE?String(aiE.value||'').trim():'',ad=ais?Number(ais):null;if(ad!==null&&(!Number.isInteger(ad)||ad<0||ad>500)){toast('מספר עריכות התמונה ביום – 0 עד 500');return}if(el)el.disabled=true;
 try{await fnCall('secEdbmPv',{op:'cfg',cfg:Object.assign({on:C('gcOn'),sig:V('gcSig'),nosig:C('gcNoSig'),pick:V('gcPick'),hrs,pq:C('gcPq'),price:pr?Number(pr):null,pday:pd},document.getElementById('gcInfo')?{info:V('gcInfo')}:{},aiE?{aiDay:ad}:{})});toast('ההגדרות נשמרו');GS.on=null;GS.t=0;list()}
 catch(e){if(el)el.disabled=false;toast('לא נשמר: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}};
// 9.12.2026 (החלטת בעל העסק): "נוסחי הודעות" – כל ההודעות שגיטי שולחת ללקוח, כולל שורת ה-AI. עריכה, תצוגה מקדימה של מה שייצא בפועל
//   (עם החתימה ושורת ה-AI; המשתנים – בדוגמאות מהשרת), ו"חזרה לנוסח המקורי". נשמר דרך השרת (op cfg, tpl) – שם הבדיקה הקפדנית (מפתחות, אורך, משתנים)
const TP={L:null,c:null,ex:{}};
const tpFill=(t,V,al)=>String(t).split('\n').filter(l=>{const m=/^\s*\{([a-z_]{1,20})\}\s*$/.exec(l);return!(m&&al.includes(m[1])&&!String(V[m[1]]==null?'':V[m[1]]))}).join('\n').replace(/\{([a-z_]{1,20})\}/g,(a,k)=>al.includes(k)?String(V[k]==null?'':V[k]):a);
const tpVal=k=>{const e=document.getElementById('tp_'+k);return e?e.value:''};
const tpCur=d=>{const v=tpVal(d.k).trim();return v||d.d};
const FRAG=['priceLine','priceLineN','ai'];
function tpPrev(d){const ai=TP.L.find(x=>x.k==='ai'),aiT=tpFill(ai?tpCur(ai):'',{},[]),c=TP.c||{},sig=(c.on?(c.sig||'המזכירה (AI)')+'\n':'')+aiT;
 const pl=TP.L.find(x=>x.k==='priceLine'),V=Object.assign({},TP.ex,pl?{price_line:tpFill(tpCur(pl),TP.ex,pl.v)}:{}),t=tpFill(tpCur(d),V,d.v);
 return FRAG.includes(d.k)?t:t+'\n\n'+sig}
function tpPaint(){const B=document.getElementById('tpW');if(!B||!TP.L)return;
 B.innerHTML=TP.L.map(d=>`<details class="card" style="margin:0 0 8px;padding:0 10px"><summary style="min-height:44px;line-height:44px;font-weight:800">${esc(d.n)}${d.cur?' <span class="note">(נערך)</span>':''}</summary>
<textarea id="tp_${esc(d.k)}" data-k="${esc(d.k)}" dir="auto" rows="5" maxlength="${+d.max||1200}" style="width:100%;box-sizing:border-box;font:inherit">${esc(d.cur||d.d)}</textarea>
${d.v.length?`<div class="note" style="margin-top:4px">אפשר להשתמש ב: <bdi dir="ltr">${d.v.map(v=>'{'+esc(v)+'}').join(' ')}</bdi>${d.req.length?' · חובה: <bdi dir="ltr">'+d.req.map(v=>'{'+esc(v)+'}').join(' ')+'</bdi>':''}</div>`:''}
<div class="note" style="margin-top:6px;font-weight:700">כך זה ייצא${FRAG.includes(d.k)?' (חלק מהודעה)':''}:</div><div id="tpp_${esc(d.k)}" dir="auto" style="padding:8px 10px;border-radius:8px;background:color-mix(in srgb,var(--acc) 10%,transparent);white-space:pre-wrap;overflow-wrap:anywhere;font-size:.95rem">${esc(tpPrev(d))}</div>
<button class="btn g s" data-a="edbmTpR" data-v="${esc(d.k)}" style="min-height:44px;width:100%;margin:8px 0 10px">חזרה לנוסח המקורי</button></details>`).join('')}
const tpRe=()=>{for(const d of TP.L||[]){const e=document.getElementById('tpp_'+d.k);if(e)e.textContent=tpPrev(d)}};
ACT.edbmTpl=async()=>{if(!mgr())return;{const k=cfgGrab();if(k)cfgKeep=k}dlg('<h3>נוסחי הודעות</h3><p class="note">טוען…</p>');let r;
 try{r=await fnCall('secEdbmPv',{op:'cfg'})}catch(e){dlg(`<h3>נוסחי הודעות</h3><p class="note">לא נטען: ${esc(e&&e.message||'')}</p><button class="btn g w" data-a="edbmCfg">חזרה</button>`);return}
 if(!r||!Array.isArray(r.tpl)){dlg('<h3>נוסחי הודעות</h3><p class="note">השרת עוד לא תומך בעריכת נוסחים.</p><button class="btn g w" data-a="edbmCfg">חזרה</button>');return}
 TP.L=r.tpl.filter(d=>d&&typeof d.k==='string'&&typeof d.d==='string').map(d=>({k:d.k,n:str(d.n,80)||d.k,v:Array.isArray(d.v)?d.v.filter(v=>typeof v==='string'):[],req:Array.isArray(d.req)?d.req.filter(v=>typeof v==='string'):[],d:d.d,cur:typeof d.cur==='string'?d.cur:'',max:+d.max||1200}));
 TP.c=r.cfg||{};TP.ex=r.ex&&typeof r.ex==='object'?r.ex:{};
 dlg(`<h3>נוסחי הודעות ללקוח</h3><p class="note" style="margin:0 0 8px">כל הודעה שגיטי שולחת ללקוח. החתימה ושורת ה-AI מתווספות בסוף כל הודעה. נוסח ריק – חוזר לנוסח המקורי. מילים בסוגריים מסולסלים (למשל {price}) מוחלפות בערך האמיתי.</p>
<div id="tpW" style="max-height:60vh;overflow:auto"></div><div style="display:flex;gap:8px;margin-top:8px"><button class="btn w" data-a="edbmTpS">שמירה</button><button class="btn g w" data-a="edbmCfg">חזרה</button></div>`);
 tpPaint();const W=document.getElementById('tpW');if(W)W.addEventListener('input',e=>{if(e.target&&e.target.dataset&&e.target.dataset.k)tpRe()})};
ACT.edbmTpR=el=>{const k=el&&el.dataset.v,d=TP.L&&TP.L.find(x=>x.k===k),e=document.getElementById('tp_'+k);if(!d||!e)return;e.value=d.d;tpRe();toast('הנוסח המקורי הוחזר – לחצו "שמירה"')};
ACT.edbmTpS=async el=>{if(!mgr()||!TP.L)return;const tpl={};for(const d of TP.L){const v=tpVal(d.k).trim();if(v&&v!==d.d)tpl[d.k]=v}
 if(el)el.disabled=true;
 try{await fnCall('secEdbmPv',{op:'cfg',tpl});toast('הנוסחים נשמרו');ACT.edbmTpl()}
 catch(e){if(el)el.disabled=false;toast('לא נשמר: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}};
/* ---------- שלב ג' ---------- */
// הסימון של העסק "שליחה לבד ללקוחות" (edbc/_auto – נקרא דרך EdbPrint.bizOf). כיבוי – מנהל; הדלקה – מנהל, או בשאלה אחרי שליחה
const BZ={on:null};
function bizBar(){const E=root.EdbPrint;if(E&&E.bizOf&&BZ.on==null){BZ.on=false;E.bizOf(true).then(b=>{BZ.on=!!b.on;paint('soft')}).catch(()=>{})}
 return `<div class="note" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 8px"><span>שליחה לבד לכל הלקוחות: <b style="color:${BZ.on?'#3fb950':'var(--acc)'}">${BZ.on?'פעילה':'כבויה – טיוטות ותיקונים ממתינים ל"שלח"'}</b></span>${mgr()?`<button class="btn g s" data-a="edbmBiz" data-v="${BZ.on?0:1}" style="min-height:40px">${BZ.on?'כבה':'הפעל'}</button>`:''}</div>`}
ACT.edbmBiz=el=>{if(!mgr())return;const on=el&&el.dataset.v==='1';
 dlg(`<h3>${on?'להפעיל':'לכבות'} שליחה לבד?</h3><p>${on?'מעכשיו טיוטות ותיקונים יישלחו לבד לכל הלקוחות (כתובות של אנשים), בלי בדיקה שלכם.':'מעכשיו טיוטות ותיקונים יחכו לבדיקה ול"שלח" שלכם.'}</p><div style="display:flex;gap:8px"><button class="btn w" data-a="edbmBiz2" data-v="${on?1:0}">${on?'כן, להפעיל':'כן, לכבות'}</button><button class="btn g w" data-a="edbmList">חזרה</button></div>`)};
ACT.edbmBiz2=async el=>{const on=el&&el.dataset.v==='1';if(el)el.disabled=true;
 try{await fnCall('secEdbmPv',{op:'auto',biz:true,on});BZ.on=on;const E=root.EdbPrint;if(E&&E.bizOf)await E.bizOf(true).catch(()=>{});toast(on?'שליחה לבד הופעלה':'שליחה לבד כובתה')}
 catch(e){toast('לא נשמר: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}list()};
ACT.edbmDs=el=>{const x=item(el&&el.dataset.v);if(!x||!x.pv)return;
 dlg(`<h3>לשלוח ללקוח?</h3><p>${x.pv.np>1?x.pv.np+' דפים יישלחו':'הדף יישלח'} כתמונה לכתובת:</p><p dir="ltr" style="font-weight:800;text-align:center;overflow-wrap:anywhere;margin:6px 0">${esc(frH(x.from))}</p><p class="note">בתשובה למייל של הלקוח, כמו שהמערכת הכינה. אחרי "מאשר/ת" – ההדפסה תצא לבד בתחנה.</p><div style="display:flex;gap:8px"><button class="btn w" data-a="edbmDs2" data-v="${esc(x.id)}">שליחה</button><button class="btn g w" data-a="edbmList">ביטול</button></div>`)};
ACT.edbmDs2=async el=>{const id=el&&el.dataset.v;if(el)el.disabled=true;toast('שולח…');
 try{const r=await fnCall('secEdbmPv',{op:'dsend',mid:id});toast('נשלח ללקוח');if(r&&r.bask){const x=item(id);const E=root.EdbPrint;if(x&&E&&E.askBiz)E.askBiz(x.from)}}
 catch(e){toast('השליחה נכשלה: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}
 if(!PV_ASKING())list()};
const PV_ASKING=()=>!!document.querySelector('[data-a="edbBizAns"]');
// הגרסה מהענן → מסך ההדפסה (העובד ממשיך מאיפה שהמערכת עצרה)
const xPath=(id,p)=>pre()+'edb_mail/'+id+'/'+(p[0]==='f'?p.slice(1):p);
async function revGet(id,n){const d=await fsx('/edbm/'+id+'/rev/'+n);const v=d&&d.fields?fvj({mapValue:d}):null;return v&&v.spec&&typeof v.spec==='object'?v:null}
ACT.edbmRev=async el=>{const [id,n]=String(el&&el.dataset.v||'').split('|'),x=item(id),E=root.EdbPrint;if(!x||!/^m[0-9a-f]{32}$/.test(id)||!/^\d{1,4}$/.test(n))return;if(!E||!E.fromSpec){toast('מסך ההדפסה לא זמין');return}
 if(el)el.disabled=true;toast('טוען את הגרסה…');
 try{const v=await revGet(id,n);if(!v)throw new Error('הגרסה לא נמצאה');const files=[];
  for(const m of Array.isArray(v.spec.imgs)?v.spec.imgs:[]){const p=m&&String(m.p||'');if(!/^(f[0-9]|f1[0-9]|x[0-9]{1,2})$/.test(p)){files.push(null);continue}
   const f0=p[0]==='f'?x.files.find(f=>f.path===xPath(id,p)):null;files.push(await fget({path:xPath(id,p),type:f0?f0.type:'image/jpeg'}).catch(()=>null))}
  closeDlg();if(!onEdb())go('edb');await E.fromSpec({name:(x.subj||'טיוטה מהמייל').slice(0,60),mid:id,spec:v.spec,files})}
 catch(e){if(el)el.disabled=false;toast(e&&e.message||'הגרסה לא נטענה')}};
// מנהל: רשימת הגרסאות, "חזרה לגרסה ושליחה" (גרסה חדשה – היומן לא נמחק)
const SRC={draft:'טיוטה של המערכת',send:'נשלח מהאפליקציה',fix:'תיקון אוטומטי',back:'חזרה לגרסה'};
ACT.edbmVers=async el=>{const id=el&&el.dataset.v,x=item(id);if(!x||!mgr())return;dlg('<h3>גרסאות</h3><p class="note">טוען…</p>');
 try{const r=await fsx('/edbm/'+id+'/rev?pageSize=40&mask.fieldPaths=by&mask.fieldPaths=at&mask.fieldPaths=src');const L=((r&&r.documents)||[]).map(d=>Object.assign({n:+idOf(d)},fvj({mapValue:d}))).filter(v=>v.n>0).sort((a,b)=>b.n-a.n);
  dlg(`<h3>גרסאות</h3><div style="max-height:60vh;overflow:auto">${L.map(v=>`<div class="card" style="margin-bottom:6px"><b>גרסה ${v.n}${v.n===x.pv.rv?' (נשלחה אחרונה)':''}</b> <span class="note">· ${esc(SRC[v.src]||'')} · ${esc(ago(+v.at||0))}</span><div style="display:flex;gap:8px;margin-top:6px"><button class="btn g s" data-a="edbmRev" data-v="${esc(id)}|${v.n}" style="min-height:44px">פתח</button>${v.n!==x.pv.rv?`<button class="btn s" data-a="edbmBack" data-v="${esc(id)}|${v.n}" style="min-height:44px">חזרה לגרסה ושליחה</button>`:''}</div></div>`).join('')||'<p class="note">אין גרסאות</p>'}</div><button class="btn g w" data-a="edbmList" style="margin-top:8px">חזרה</button>`)}
 catch(e){dlg('<h3>גרסאות</h3><p class="note">הרשימה לא נטענה.</p><button class="btn g w" data-a="edbmList">חזרה</button>')}};
ACT.edbmBack=el=>{const [id,n]=String(el&&el.dataset.v||'').split('|');if(!mgr()||!item(id))return;
 dlg(`<h3>לחזור לגרסה ${esc(n)} ולשלוח?</h3><p>הגרסה תצויר מחדש ותישלח ללקוח כגרסה חדשה. אחרי "מאשר/ת" – היא זו שתודפס.</p><div style="display:flex;gap:8px"><button class="btn w" data-a="edbmBack2" data-v="${esc(id)}|${esc(n)}">שליחה</button><button class="btn g w" data-a="edbmList">ביטול</button></div>`)};
ACT.edbmBack2=async el=>{const [id,n]=String(el&&el.dataset.v||'').split('|');if(el)el.disabled=true;toast('מכין ושולח…');
 try{await fnCall('secEdbmPv',{op:'back',mid:id,rv:+n});toast('נשלח ללקוח')}catch(e){toast('לא נשלח: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}list()};
// "פתח להדפסה": הקובץ יורד ונפתח במסך ההדפסה כפרויקט חדש (תמונה – צעד 2; PDF – בחירת עמוד)
ACT.edbmOpen=async el=>{const [id,i]=String(el&&el.dataset.v||'').split('|'),x=M.L.find(y=>y.id===id),f=x&&x.files[+i];if(!f)return;const E=root.EdbPrint;if(!E||!E.fromBlob){toast('מסך ההדפסה לא זמין');return}
 if(el)el.disabled=true;toast('טוען את הקובץ…');let b;
 try{b=await fget(f)}catch(e){if(el)el.disabled=false;toast(e&&e.message||'ההורדה נכשלה');return}
 closeDlg();if(!onEdb())go('edb');const nm=(f.name||'קובץ מהמייל').replace(/\.[A-Za-z0-9]{1,5}$/,'');await E.fromBlob(b,nm,f.type,x.id)};
// 30.11: "פתח טיוטה מוכנה" – כל הקבצים יורדים, והטיוטה נבנית במסך ההדפסה (EdbPrint.fromPlan)
// 9.12.2026: יש PDF בפריט – הטיוטה המוכנה בנויה רק מהתמונות, ולכן קודם בחירה: טיוטה מהתמונות, או "הדפס הכל" (כל עמוד PDF – דף נפרד, EdbPrint.fromBlobs).
//   בלי תמונות בכלל – ישר "הדפס הכל". ה-PDF עובר ל-fromPlan כפריט (בלי הורדה) כדי לשמור על מספור הקבצים של ההוראות; fromPlan מדלג עליו
ACT.edbmDraft=async el=>{const x=M.L.find(y=>y.id===(el&&el.dataset.v)),E=root.EdbPrint;if(!x||!x.plan)return;if(!E||!E.fromPlan){toast('מסך ההדפסה לא זמין');return}
 const hasPdf=x.files.some(f=>f.type==='application/pdf');
 if(hasPdf&&E.fromBlobs&&!(el&&el.dataset.k==='img')){if(!x.files.some(f=>f.type!=='application/pdf'))return ACT.edbmAll({dataset:{v:x.id}});
  return dlg(`<h3>יש קובצי PDF בפריט</h3><p>הטיוטה המוכנה בנויה רק מהתמונות. כדי להדפיס גם את ה-PDF – "הדפס הכל": כל עמוד יוצא כדף נפרד.</p><div style="display:flex;flex-direction:column;gap:8px"><button class="btn w" data-a="edbmDraft" data-v="${esc(x.id)}" data-k="img" style="min-height:48px">פתח טיוטה מהתמונות</button><button class="btn w" data-a="edbmAll" data-v="${esc(x.id)}" style="min-height:48px">הדפס הכל (${pgN(x.files)})</button><button class="btn g w" data-a="edbmList">ביטול</button></div>`)}
 if(el)el.disabled=true;toast('מכין את הטיוטה…');const files=[];
 try{for(const f of x.files)files.push(f.type==='application/pdf'?{type:f.type,name:f.name.replace(/\.[A-Za-z0-9]{1,5}$/,'')}:{blob:await fget(f),type:f.type,name:f.name.replace(/\.[A-Za-z0-9]{1,5}$/,''),box:f.box})}
 catch(e){if(el)el.disabled=false;toast(e&&e.message||'ההורדה נכשלה');return}
 closeDlg();if(!onEdb())go('edb');await E.fromPlan({name:(x.subj||'טיוטה מהמייל').slice(0,60),mid:x.id,files,items:x.plan.items})};
// 9.12.2026: "הדפס הכל (N)" – כל הקבצים של הפריט (תמונות ו-PDF) למסך ההדפסה; כל עמוד PDF – דף נפרד (EdbPrint.fromBlobs, מסך ההדפסה)
ACT.edbmAll=async el=>{const x=M.L.find(y=>y.id===(el&&el.dataset.v)),E=root.EdbPrint;if(!x||!x.files.length)return;if(!E||typeof E.fromBlobs!=='function'){toast('"הדפס הכל" עוד לא זמין בגרסה הזו – פתחו כל קובץ בנפרד');return}
 if(el)el.disabled=true;toast('טוען את הקבצים…');const L=[];
 try{for(const f of x.files)L.push({blob:await fget(f),name:(f.name||'קובץ מהמייל').replace(/\.[A-Za-z0-9]{1,5}$/,'')})}
 catch(e){if(el)el.disabled=false;toast(e&&e.message||'ההורדה נכשלה');return}
 closeDlg();if(!onEdb())go('edb');await E.fromBlobs(L,{title:(x.subj||'דף אכיל מהמייל').slice(0,60)})};
// 9.12.2026: אישור תשלום – רק הצגה (תמונה), לא להדפסה. PDF – פתיחה בחלון נפרד של המכשיר
ACT.edbmPay=async el=>{const [id,i]=String(el&&el.dataset.v||'').split('|'),x=item(id),f=x&&x.pay[+i];if(!f)return;if(el)el.disabled=true;let b;
 try{b=await fget(f)}catch(e){if(el)el.disabled=false;toast(e&&e.message||'ההורדה נכשלה');return}if(el)el.disabled=false;
 const u=URL.createObjectURL(b);M.th.set('pay|'+f.path,u);
 if(f.type==='application/pdf'){try{window.open(u,'_blank')}catch(e){toast('לא נפתח – הקובץ נמצא גם במייל')}return}
 dlg(`<h3>אישור תשלום</h3><p class="note">${fnH(f.name)} · מ-<b dir="ltr">${esc(frH(x.from)||'')}</b></p><img src="${u}" alt="אישור תשלום" style="width:100%;max-height:62vh;object-fit:contain;background:#fff;border-radius:8px"><button class="btn g w" data-a="edbmList" style="margin-top:8px">חזרה</button>`)};
// "טופל" – באישור. מכל מכשיר (טלפון, מחשב, מנהל)
ACT.edbmDone=el=>{const x=item(el&&el.dataset.v);if(!x)return;
 dlg(`<h3>לסמן "טופל"?</h3><p>הקובץ מ-<b dir="ltr">${esc(frH(x.from)||'')}</b>${x.subj?' ("'+esc(x.subj)+'")':''} יסומן כטופל: ${x.files.length>1?'הקבצים יימחקו':'הקובץ יימחק'} מהענן ו${x.files.length>1?'ייעלמו':'ייעלם'} מכל הטלפונים והמחשבים בעסק. אי אפשר לבטל.</p>${x.okm==='sent'||x.pv&&['printed','done'].includes(x.pv.st)?'':'<label style="display:flex;gap:8px;align-items:center;min-height:44px;margin:0 0 8px"><input type="checkbox" id="edbmOkm" checked style="width:22px;height:22px"> לשלוח ללקוחה הודעת "הודפס בהצלחה"</label>'}<div style="display:flex;gap:8px"><button class="btn w" data-a="edbmDone2" data-v="${esc(x.id)}">✓ טופל</button><button class="btn g w" data-a="edbmList">ביטול</button></div>`)};
ACT.edbmDone2=async el=>{const id=el&&el.dataset.v,x=item(id);if(!x||!/^[A-Za-z0-9_-]{8,40}$/.test(id))return;if(el)el.disabled=true;
 const ck=document.getElementById('edbmOkm');
 if(ck&&ck.checked){try{await fnCall('secEdbmPv',{op:'okm',mid:id});toast('נשלחה ללקוחה הודעת "הודפס"')}catch(e){if(el)el.disabled=false;toast('ההודעה ללקוחה לא נשלחה ולכן לא סומן "טופל": '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e)+'. אפשר לבטל את הסימון ולנסות שוב');return}}
 try{await fsx('/edbm/'+id+'?updateMask.fieldPaths=st&updateMask.fieldPaths=doneBy&updateMask.fieldPaths=doneAt&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fld({st:'done',doneBy:SY.uid,doneAt:Date.now()})})})}
 catch(e){if(el)el.disabled=false;
  if(e&&(e.code===403||e.code===404)){try{await load()}catch(e2){}if(!item(id)){toast('כבר סומן "טופל" במכשיר אחר');paint();return}}
  toast(e&&e.offline?'אין חיבור לאינטרנט – לא סומן':e&&e.code===403?'אין הרשאה לסמן':'הסימון נכשל');return}
 // הקבצים נמחקים מיד (החוקים מתירים אחרי "טופל"); מה שלא נמחק כאן – השרת מוחק (כל 15 דקות)
 try{const t=await tok();await Promise.all(x.files.concat(x.pay||[]).map(f=>fetch(STB()+'/'+encodeURIComponent(f.path),{method:'DELETE',headers:{Authorization:'Firebase '+t}}).catch(()=>null)))}catch(e){}
 x.files.forEach(f=>{const u=M.th.get(f.path);if(u){try{URL.revokeObjectURL(u)}catch(e){}M.th.delete(f.path)}M.bl.delete(f.path)});
 M.L=M.L.filter(y=>y.id!==id);M.A=M.A.filter(y=>y.id!==id);bdg();ov();toast('סומן "טופל" – הקבצים נמחקו מהענן');paint()};

/* ---------- תחנת ההדפסה: חלון בולט מעל כל מסך, עד "סגירה" (סגירה ≠ טופל) ---------- */
const seenK=()=>'lp-edbm-seen|'+String(SY&&SY.bizId||'');
const seen=()=>{const L=lsJ(seenK(),[]);return Array.isArray(L)?L:[]};
// 12.12.2026 (בעל העסק): החלון קופץ רק כשצריך טיפול של אדם (gst.w); מה שגיטי מטפלת בו לבד – בלי חלון. גיטי כבויה – כל פריט חדש
const ovL=()=>M.L.filter(x=>{const g=gst(x);return g.w||(GS.on===false&&g.t==='חדש')});
function ov(){const X=St();if(!X||!X.box)return;
 if(!isStn()||!ok()){X.box('edbmOv','');return}
 gLoad();const S0=seen(),nw=ovL().filter(x=>!S0.includes(x.id));if(!nw.length){X.box('edbmOv','');return}
 const j=nw[0],t=j.txt||j.note||'',g=gst(j);
 X.box('edbmOv',`<div style="border-inline-start:6px solid var(--acc,#e7b84d);padding-inline-start:12px"><div style="font-size:.85rem;opacity:.8">דף אכיל מהמייל</div>
<div style="font-size:1.35rem;font-weight:800;color:var(--acc,#e7b84d);margin:2px 0 4px">דף אכיל מהמייל – צריך טיפול (${nw.length})</div>${g.why?`<div style="font-size:1.05rem;font-weight:700;color:#e0483e">${esc(g.why)}</div>`:''}
<div style="font-size:1rem">מאת: <b dir="ltr">${esc(frH(j.from)||'(לא ידוע)')}</b></div>${j.subj?`<div style="font-size:1rem">נושא: ${esc(j.subj)}</div>`:''}
${t?`<div dir="auto" style="font-size:1.1rem;font-weight:700;margin-top:4px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:30vh;overflow:auto">${esc(t.slice(0,300))}</div>`:''}
<div style="display:flex;gap:8px;margin-top:10px"><button class="btn grow" data-a="edbmOvGo" style="min-height:52px;font-size:1.1rem">פתח</button><button class="btn g grow" data-a="edbmOvX">סגירה</button></div></div>`,
 'bottom:calc(env(safe-area-inset-bottom,0px) + 12px);top:auto;width:min(600px,94vw);border:4px solid var(--acc,#e7b84d);')}
const dismiss=()=>{lsW(seenK(),[...new Set(seen().concat(ovL().map(x=>x.id)))].slice(-200));ov()};
ACT.edbmOvX=()=>dismiss();
ACT.edbmOvGo=()=>{dismiss();if(!onEdb())go('edb');setTimeout(list,0)};

/* ---------- רענון ברקע: תחנה – כל 20 שניות; במסך ההדפסה – 30; אחרת – 90. מכשיר מוסתר – 60 ---------- */
let TT=0;
async function tick(){clearTimeout(TT);let w=90000;
 try{if(!ok()){if(M.L.length){M.L=[];free();bdg()}const X=St();if(X&&X.box)X.box('edbmOv','');w=60000;return}
  if(document.hidden){w=60000;return}
  w=isStn()?20000:onEdb()?30000:90000;
  if(navigator.onLine!==false){const was=M.L.map(x=>x.id).join();await load();if(was!==M.L.map(x=>x.id).join())paint('soft')}
  ov();if(!onEdb()&&!isStn()&&M.th.size)free()}
 catch(e){w=Math.max(w,60000)}finally{TT=setTimeout(tick,w)}}
setTimeout(tick,9000);
try{document.addEventListener('visibilitychange',()=>{if(!document.hidden){clearTimeout(TT);TT=setTimeout(tick,1500)}})}catch(e){}

// 30.11 סבב 2: הפריט (אם עוד פתוח) – למסך ההדפסה ("שלח ללקוחה לאישור")
const item=id=>M.L.find(x=>x.id===id)||M.A.find(x=>x.id===id)||null;
root.EdbMail={ok,n,load,list,tileBdg,srcBtn,bdg,ov,M,norm,okPath,item,paint,gst,nTodo,todo};
})(typeof window!=='undefined'?window:globalThis);
