/* אפליקציית ספיישל פרינט (1.12.2026): פעילה רק כש-window.LP_APP==='sp' (נכתב בבנייה: make-biz-app.sh sp / web-sp-brand.sh). באפליקציה הרגילה – לא עושה כלום.
   אחרי כניסה רגילה (אותה התחברות, אותו שרת): מסך מלא עם sp-app.html (העיצוב של print-cards_17.html) במקום האפליקציה הכללית.
   מי: מי ש-SP.on() מאשר (מנהל / מנהל־על / עובד עם הרשאת sp, בעסק עם התוספת sp). אחר – "אין הרשאה" והתנתקות.
   מנהל־על: אם העסק הנוכחי בלי sp (או מסך ניהול העסקים) – בוחר עסק עם sp (עסק אחד – מעבר אוטומטי).
   sp-app.html קורא ל-window.SPAPP (קריאה מ-Firestore דרך fsx, פעולות דרך SP.api של sp.js, גיבוי דרך SPBK). אין כאן לוגיקה של כסף. */
(function(){'use strict';
if(window.LP_APP!=='sp')return;
if(typeof fsx!=='function'||typeof fnCall!=='function'||typeof SY==='undefined')return;
const $id=s=>document.getElementById(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nat=()=>{try{return typeof isNat==='function'&&!!isNat()}catch(e){return false}};
const openExt=u=>{if(!/^(https:|mailto:|tel:)/.test(String(u)))return;try{if(nat())window.open(u,'_system');else window.open(u,'_blank','noopener')}catch(e){}};
const sa=()=>!!(SY&&SY.sa);
window.SPAPP={
 fsx:(p,o,r)=>fsx(p,o,r),fvj:v=>fvj(v),idOf:d=>idOf(d),fnCall:(n,d)=>window.SP&&SP.fn?SP.fn(n,d):fnCall(n,d),
 api:()=>window.SP&&window.SP.api,SpCalc:()=>window.SpCalc,SPBK:()=>window.SPBK||null,
 native:nat,openExt,saveFile:(n,d,t)=>saveFile(n,d,t),
 me:()=>({email:String(SY&&SY.email||''),biz:String((SY&&SY.biz&&SY.biz.name)||''),sa:sa(),mgr:!!(window.SP&&SP.mgr&&SP.mgr())}),
 /* 2.12.2026: לוגו העסק (מיתוג b/{bizId}/brand/logo, נטען ע"י bzLogo של האפליקציה) – כתובת blob או '' */
 logo:()=>{try{return document.documentElement.hasAttribute('data-bzl')&&typeof BZLG==='string'?BZLG:''}catch(e){return''}},
 /* העלאת לוגו (מנהל): מוקטן ל-512px לכל היותר, נשלח ל-spLogo, ומיתוג העסק בזיכרון מתעדכן (bzLogo טוען מחדש). file=null – הסרת הלוגו */
 logoSet:async file=>{let d={op:'clear'};if(file){const b=await logoSmall(file);const u=new Uint8Array(await b.arrayBuffer());let x='';for(let i=0;i<u.length;i+=8192)x+=String.fromCharCode.apply(null,u.subarray(i,i+8192));d={op:'set',type:b.type,img:btoa(x)}}
  const r=await (window.SP&&SP.fn?SP.fn('spLogo',d):fnCall('spLogo',d)),B=r&&r.brand&&typeof r.brand==='object'?r.brand:null;if(B&&SY.biz){SY.biz=Object.assign({},SY.biz,{brand:B});try{syS()}catch(e){}try{bzLogo()}catch(e){}}return r},
 /* שיתוף קובץ (דו"ח PDF) עם טקסט: בטלפון – חלון השיתוף של המכשיר (Gmail / וואטסאפ מצרפים את הקובץ); בדפדפן – Web Share אם יש. false = לא זמין */
 share:async(name,blob,title,text)=>{const C=window.Capacitor;
  if(nat()&&C&&C.Plugins&&C.Plugins.Filesystem&&C.Plugins.Share){const u=new Uint8Array(await blob.arrayBuffer());let x='';for(let i=0;i<u.length;i+=8192)x+=String.fromCharCode.apply(null,u.subarray(i,i+8192));
   const f=await C.Plugins.Filesystem.writeFile({path:String(name).replace(/[\\/:*?"<>|]+/g,'-'),data:btoa(x),directory:'CACHE'});
   try{await C.Plugins.Share.share({title:title||name,text:text||'',files:[f.uri],dialogTitle:'שליחת הדו״ח'})}catch(e){if(/cancel/i.test(String(e&&e.message)))return true;throw e}return true}
  try{const fl=new File([blob],name,{type:blob.type||'application/pdf'});if(navigator.canShare&&navigator.canShare({files:[fl]})){try{await navigator.share({files:[fl],title:title||name,text:text||''})}catch(e){if(e&&e.name==='AbortError')return true;return false}return true}}catch(e){}
  return false},
 logout:()=>{try{ACT.syOut()}catch(e){}},
 pick:()=>{PK.force=1;PK.L=null;show('pick')}
};
function logoSmall(f){return new Promise((ok,no)=>{if(!f||!/^image\/(png|jpeg|webp)$/.test(f.type))return no(new Error('הלוגו חייב להיות תמונה מסוג PNG, JPEG או WEBP'));
 const u=URL.createObjectURL(f),im=new Image();im.onload=()=>{try{const z=512,r=Math.min(1,z/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(im.width*r));c.height=Math.max(1,Math.round(im.height*r));c.getContext('2d').drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);
  c.toBlob(b=>{if(b&&b.size<=900000)return ok(b);c.toBlob(j=>j&&j.size<=1048576?ok(j):no(new Error('הלוגו גדול מדי')),'image/jpeg',0.9)},'image/png')}catch(e){URL.revokeObjectURL(u);no(e)}};im.onerror=()=>{URL.revokeObjectURL(u);no(new Error('התמונה לא נפתחה'))};im.src=u})}
const st=document.createElement('style');
st.textContent='#spapp{position:fixed;left:0;right:0;top:0;bottom:0;z-index:2147483000;background:#f2f4f8;display:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);box-sizing:border-box}'
+'@media (prefers-color-scheme:dark){#spapp{background:#0f1115}}#spapp.on{display:block}#spapp iframe{border:0;width:100%;height:100%;display:block;background:transparent}'
+'#spmsg{font-family:"Noto Sans Hebrew","Segoe UI",Arial,sans-serif;direction:rtl;max-width:480px;margin:40px auto;padding:20px;color:#1b1d22;text-align:center}'
+'@media (prefers-color-scheme:dark){#spmsg{color:#f1f2f4}}#spmsg h2{font-size:18px;margin:0 0 10px}#spmsg p{color:#6b7280;font-size:14px}'
+'#spmsg button{font:inherit;display:block;width:100%;margin:8px 0;padding:11px 16px;border-radius:10px;border:1px solid #e5e7ec;background:#fff;color:#1b1d22;cursor:pointer}#spmsg button.p{background:#00a0e0;color:#fff;border:0;font-weight:600}'
+'#spmsg .lg{width:42px;height:42px;border-radius:12px;margin:0 auto 12px;background:conic-gradient(#00a0e0 0 25%,#e6007e 0 50%,#ffd200 0 75%,#1b1d22 0);display:grid;place-items:center}#spmsg .lg i{width:20px;height:20px;border-radius:50%;background:#fff}';
document.head.appendChild(st);
const box=document.createElement('div');box.id='spapp';box.innerHTML='<div id="spmsg" hidden></div>';document.body.appendChild(box);
let fr=null,mode='';
const PK={L:null,busy:0,err:'',force:0};
function frame(){if(fr)return;fr=document.createElement('iframe');fr.src='sp-app.html';fr.title='ספיישל פרינט';box.appendChild(fr)}
function msg(h){const m=$id('spmsg');m.innerHTML='<div class="lg"><i></i></div>'+h;m.hidden=false;if(fr)fr.style.display='none'}
const outBtn='<button type="button" data-spa="out">התנתקות</button>';
function show(m){box.classList.add('on');try{document.title='ספיישל פרינט – ניהול כרטיסיות הדפסה'}catch(e){}
 if(m==='app'){$id('spmsg').hidden=true;frame();fr.style.display='';mode=m;return}
 if(m==='pick'){mode=m;pick();return}
 mode=m;msg('<h2>אין הרשאה לספיישל פרינט</h2><p>החשבון הזה לא מחובר לעסק עם ספיישל פרינט, או שאין לו הרשאה. פנה למנהל העסק.</p>'+outBtn)}
function hide(){box.classList.remove('on');mode=''}
/* מנהל־על: רשימת העסקים עם התוספת sp (קריאה בלבד, כמו מסך ניהול העסקים) */
async function pick(){if(PK.busy)return;
 if(!PK.L){PK.busy=1;msg('<p>טוען את רשימת העסקים…</p>');
  try{const L=[];let pt='';for(let i=0;i<10;i++){const j=await fsx('/b?pageSize=100'+(pt?'&pageToken='+encodeURIComponent(pt):''),0,1);
    for(const d of j.documents||[]){const f=fvj({mapValue:d})||{};const ft=f.features&&typeof f.features==='object'?f.features:{};
     if(ft.sp===true&&f.status!=='suspended'&&f.dataRoot!=='legacy')L.push({id:idOf(d),name:String(f.name||idOf(d))})}pt=j.nextPageToken||'';if(!pt)break}
   PK.L=L;PK.err=''}catch(e){PK.err='טעינת העסקים נכשלה'}finally{PK.busy=0}}
 if(mode!=='pick')return;
 const L=PK.L||[];
 if(L.length===1&&!PK.force&&L[0].id!==SY.bizId){go(L[0].id);return}
 msg('<h2>בחירת עסק – ספיישל פרינט</h2>'+(PK.err?'<p>'+esc(PK.err)+'</p><button type="button" data-spa="retry">נסה שוב</button>':L.length?'<p>בחר את העסק:</p>'+L.map(b=>'<button type="button" class="p" data-spa="biz" data-id="'+esc(b.id)+'">'+esc(b.name)+'</button>').join(''):'<p>אין עסק עם ספיישל פרינט.</p>')
  +(PK.force&&window.SP&&SP.on()?'<button type="button" data-spa="back">חזרה</button>':'')+outBtn)}
async function go(id){msg('<p>עובר לעסק…</p>');try{await bzSwitch(id)}catch(e){PK.force=1;msg('<h2>המעבר נכשל</h2><p>'+esc(e&&e.message||'')+'</p>'+outBtn)}}
box.addEventListener('click',e=>{const b=e.target.closest('[data-spa]');if(!b)return;const a=b.dataset.spa;
 if(a==='out')window.SPAPP.logout();else if(a==='biz')go(b.dataset.id);else if(a==='retry'){PK.L=null;pick()}else if(a==='back'){PK.force=0;show('app')}});
/* מצב: לא מחובר / מסך כניסה – מסתירים. מחובר עם הרשאה – האפליקציה. אחרת – בחירת עסק (מנהל־על) או "אין הרשאה" */
function tick(){try{
 const logged=!!(SY&&SY.refresh&&SY.role)&&!document.body.classList.contains('gate')&&!$id('gate');
 if(!logged){if(mode)hide();return}
 if(mode==='pick'&&PK.force)return;
 if(!SY.mg&&window.SP&&SP.on()){if(mode!=='app')show('app');return}
 if(!SY.mg&&!SY.biz)return;/* העסק עוד נטען */
 if(SY.mg||sa()){if(mode!=='pick')show('pick');return}
 if(mode!=='no')show('no');
}catch(e){}}
setInterval(tick,400);tick();
/* כפתור "חזרה" בטלפון: קודם חלון פתוח של האפליקציה הכללית (למשל אישור התנתקות), אחר כך הלשונית הראשית של ספיישל פרינט, ורק אז יציאה */
if(typeof goBack==='function'){const gb=goBack;window.goBack=function(){if(!mode)return gb.apply(this,arguments);
 const d=document.querySelector('#dlg[open]');if(d){d.close();return true}
 if(mode==='app'){try{const w=fr&&fr.contentWindow;if(w&&w.spBack&&w.spBack())return true}catch(e){}}
 if(mode==='pick'&&PK.force&&window.SP&&SP.on()){PK.force=0;show('app');return true}
 return false}}
})();
