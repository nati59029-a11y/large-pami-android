/* גיטי – הורדה דרך הטלפון ו"פתח והורד" (10.12.2026, שלבים 3–4). נטען אחרי ש-window.__sec קיים (secretary.js).
   כשהאתר חוסם את השרת בכל המקורות, השרת (lib/sec-agent-grpfile-dev.js) מצרף לתשובה כרטיס אחד:
   1. k:'dl' { id, url, auto } – רק כשהבקשה נשלחה עם dl:1 (למטה: רק בטלפון, ורק כש-CapacitorHttp זמין – רכיב מובנה של Capacitor 6, רשום תמיד ב-Bridge,
      בלי "enabled" בהגדרות). מיד אחרי התשובה (לא בטעינה מחדש של השיחה) הטלפון מוריד את הכתובת ושולח את הבתים ל-secDevFile – השרת בודק הכול
      (בעלות, פעם אחת, תוקף, 7MB, סוג הקובץ, הרשאה לקבוצה) ושולח. בדיקות כאן לפני ההורדה: https בלבד, בלי פורט אחר ובלי פרטי כניסה,
      שם עם נקודה וסיומת של אותיות, לא כתובת IP, לא localhost ושמות פנימיים (הגנה על הרשת הביתית); עד 25 שניות; עד 7MB.
   2. k:'open' { url } – מכשיר ישן / דפדפן / יעד לא מדויק: כפתור "פתח והורד" (window.open(url,'_system') – הדפדפן של הטלפון), והסבר קצר.
      גם כרטיס dl שנכשל או שנטען מהיסטוריה מציג את הכפתור הזה.
   ממשק: window.__secDl.cardH(c, mid) – בתוך cardH של secretary.js ושל sec-agent-staff.js. עיצוב: רק מחלקות קיימות (כהה וזהב מהערכה). שום דבר לא נשמר במכשיר. */
(function(root){
'use strict';
if(typeof ACT==='undefined')return;
const X=root.__sec;if(!X)return;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(typeof SY!=='undefined'&&SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return root.fnCall(n,d)};
const re=()=>{try{if(cur().v==='sec'&&!(typeof typing==='function'&&typing()))rerender()}catch(e){}};
const MAX=7*1024*1024,TMO=25000;
const ACC='application/pdf,image/jpeg,image/png,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;q=0.9,*/*;q=0.1';
const nat=()=>{try{const C=root.Capacitor;return !!(C&&C.isNativePlatform&&C.isNativePlatform())}catch(e){return false}};
const http=()=>{try{const C=root.Capacitor,h=nat()&&C.Plugins&&C.Plugins.CapacitorHttp;return h&&typeof h.request==='function'?h:null}catch(e){return null}};
/* כתובת שמותר לפתוח / להוריד. מחזירה את הכתובת המנורמלת, או '' */
const INNER=/(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|arpa|test|invalid)$/;
function urlOk(u){let x;try{x=new URL(String(u||''))}catch(e){return ''}
 if(x.protocol!=='https:'||x.username||x.password||(x.port&&x.port!=='443'))return '';
 const h=x.hostname.toLowerCase().replace(/\.$/,'');
 if(!h||h.length>253||h[0]==='['||/^[\d.]+$/.test(h)||!h.includes('.')||INNER.test(h)||!/\.(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(h))return '';
 return x.href.length<=2000?x.href:''}
const hostOf=u=>{try{return new URL(u).hostname}catch(e){return ''}};
const b64Of=d=>typeof d==='string'?d.replace(/^data:[^,]*,/,'').replace(/\s+/g,''):'';
const sizeOf=b=>Math.floor(b.length*3/4)-(b.endsWith('==')?2:b.endsWith('=')?1:0);
const hdr=(r,k)=>{const h=r&&r.headers||{};for(const n of Object.keys(h))if(n.toLowerCase()===k)return String(h[n]);return ''};
const S=root.__secDlS={st:{}};/* id → { st:'run'|'ok'|'ask'|'fail' } – רק בזיכרון, לשיחה הנוכחית */
const FAIL='אפשר ללחוץ "פתח והורד": להוריד בדפדפן, ואז לשתף את הקובץ לאפליקציה ולבחור קבוצה.';

/* ---------- 1. הורדה דרך הטלפון ---------- */
async function run(c){
 if(!c||typeof c.id!=='string'||!/^[0-9a-f]{24}$/.test(c.id)||S.st[c.id])return;
 const u=urlOk(c.url),h=http();
 if(!u||!h){S.st[c.id]={st:'fail'};re();return}
 S.st[c.id]={st:'run'};
 const m={role:'a',text:'מורידה דרך הטלפון…',t:Date.now()};X.msgs=X.msgs||[];X.msgs.push(m);re();
 const end=(st,text)=>{S.st[c.id]={st};m.text=text;re()};
 let r=null,why='',cu=u;
 /* סבב בדיקה 1: הפניות – לא אוטומטית (disableRedirects); כל קפיצה נבדקת ב-urlOk לפני הפנייה אליה (לא IP / רשת ביתית / פורט / http), עד 3 הפניות,
    הכול בתוך 25 שניות. הכתובת הסופית (cu) נשלחת לשרת, שמחליט: אותו אתר / רשמי → נשלח; לא רשמי → שאלה; לא תקינה → לא נשלח */
 const t0=Date.now();
 try{for(let i=0;;i++){const left=TMO-(Date.now()-t0);if(left<=0)throw Object.assign(new Error('timeout'),{tmo:1});
   r=await Promise.race([h.request({url:cu,method:'GET',responseType:'blob',connectTimeout:left,readTimeout:left,disableRedirects:true,headers:{Accept:ACC}}),
    new Promise((_,j)=>setTimeout(()=>j(Object.assign(new Error('timeout'),{tmo:1})),left))]);
   if(r&&r.url){const ru=urlOk(r.url);if(!ru){why='הפניה לכתובת לא מותרת';break}cu=ru}/* אם הרכיב עקב בכל זאת אחרי הפניה – הכתובת שהתקבלה חייבת לעבור urlOk, והיא שנשלחת לשרת */
   if(!r||r.status<300||r.status>=400)break;
   const loc=hdr(r,'location');let nu='';try{nu=loc?urlOk(new URL(loc,cu).href):''}catch(e){nu=''}
   if(!nu){why='הפניה לכתובת לא מותרת';break}
   if(i>=3){why='יותר מדי הפניות';break}
   cu=nu}}
 catch(e){why=e&&e.tmo?'האתר לא ענה בזמן':'אין חיבור לאתר'}
 let b='';
 if(!why){
  if(!r||r.status!==200)why='האתר החזיר שגיאה'+(r&&r.status?' '+r.status:'');
  else if(+hdr(r,'content-length')>MAX)why='הקובץ גדול מ-7MB';
  else{b=b64Of(r.data);if(!b)why='הקישור אינו קובץ';else if(sizeOf(b)>MAX)why='הקובץ גדול מ-7MB'}}
 if(why)return end('fail','לא הצלחתי להוריד דרך הטלפון ('+why+'). '+FAIL);
 try{const x=await fnCall('secDevFile',{id:c.id,b64:b,cd:hdr(r,'content-disposition').slice(0,500),fu:cu});
  end(x&&x.sent?'ok':x&&x.asked?'ask':'fail',String(x&&x.text||'לא נשלח.')+(x&&!x.sent&&!x.asked?'\n'+FAIL:''))}
 catch(e){end('fail','לא הצלחתי לשלוח את הקובץ: '+(e&&e.message||'שגיאה')+'. '+FAIL)}}

/* ---------- 2. הכרטיס ---------- */
function cardH(c){const u=urlOk(c&&c.url);if(!u)return '';
 const st=c.k==='dl'&&c.id&&S.st[c.id]?S.st[c.id].st:'';
 const head=st==='run'?'מורידה דרך הטלפון…':st==='ok'?'נשלח דרך הטלפון ✓':st==='ask'?'ממתינה לתשובה שלך':'הורדה בדפדפן';
 const btn=st!=='run'&&st!=='ok'&&st!=='ask';
 return `<div class="card" style="margin:6px 0 0;padding:8px"><b>${esc(head)}</b><p class="note" style="margin:4px 0;overflow-wrap:anywhere"><bdi dir="ltr">${esc(hostOf(u))}</bdi></p>${btn?`<p class="note" style="margin:4px 0">הורידו, ואז שתפו לאפליקציה ובחרו קבוצה.</p><div class="secrow"><button class="chip" data-a="secDlOpen" data-u="${esc(u)}" style="min-height:44px">⬇️ פתח והורד</button></div>`:''}</div>`}
ACT.secDlOpen=el=>{const u=urlOk(el&&el.dataset&&el.dataset.u);if(!u)return toast('הכתובת לא תקינה');
 try{if(nat())root.open(u,'_system');else root.open(u,'_blank','noopener')}catch(e){toast('לא הצלחתי לפתוח את הדפדפן')}};

/* ---------- 3. secChat: dl:1 רק כשהטלפון יודע להוריד; כרטיס dl עם auto – מיד אחרי התשובה (לא בטעינה מחדש) ---------- */
{const fc=root.fnCall;if(typeof fc==='function')root.fnCall=function(n,d){
 if(n!=='secChat'||!d||typeof d!=='object')return fc.apply(this,arguments);
 if(http()&&!('dl'in d))arguments[1]=Object.assign({},d,{dl:1});
 const p=fc.apply(this,arguments);
 Promise.resolve(p).then(r=>{(r&&Array.isArray(r.cards)?r.cards:[]).filter(c=>c&&c.k==='dl'&&c.auto===true).slice(0,1).forEach(c=>setTimeout(()=>run(c),300))}).catch(()=>{});
 return p}}
root.__secDl={cardH,urlOk,run,sizeOf};
})(window);
