/* 23.12.2026 (בקשת בעל העסק): מה שהוקלד לא נמחק כשהמסך מתרענן מעצמו – בכל המסכים, החלונות והגיליונות.
   הסיבה למחיקה: רענון ברקע (טעינה שהסתיימה) בונה מחדש את ה-HTML, והטקסט היה קיים רק בתוך השדה.
   כאן: שדה שהוקלד בו והוחלף – הטקסט, הסמן והפוקוס עוברים לשדה המקביל החדש. רק אם זה אותו מסך, אותה רשומה ואותו ערך התחלתי.
   לא מוחזר: אחרי שליחה / שמירה (הקוד קרא את השדה אחרי לחיצה), אחרי "ניקוי" / "ביטול", במסך או ברשומה אחרים, סיסמאות וקופה.
   אחרי לחיצה על כפתור כלשהו – מוחזר רק כשהכרטיס שסביב השדה זהה לגמרי ויש מזהה רשומה (בו, או אותם מזהים בכל המסך) (שטקסט לא יעבור למייל / לחודש אחר). */
(function(){
const ROOTS='#main,#dlg,#sheet,#uspane',SCOPE='form,.card,section',TTL=300000;
const SKIP=/^(password|file|hidden|checkbox|radio|button|submit|reset|image|range|color)$/;
const CLR=/נקה|ניקוי|לנקות|ביטול|לבטל|איפוס|מחק|לא לטפל|לא לענות/,BTN='[data-a],button,a,[onclick],select,summary';
const DATES=/ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר|\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?|\d{4}-\d\d/g;
/* שדה עם מטפל הקלדה (data-i): המסך שומר כל אות בעצמו, ולכן ערך אחר בציור מחדש הוא החלטה שלו (למשל: נטענה הגרסה של עובד אחר, pricing.js) – לא נוגעים.
   יוצאי הדופן: מטפלים שרק מסננים / מחשבים ולא שומרים את מה שהוקלד (או שומרים באיחור). */
const LOOSE=/^(spPv|spPcq|oxCostX|oxCostInc|piSupQ|poMinS|saQ|admQ|ovQ|catQ|tkwQ|hsCq)$/,hnd=k=>{try{return typeof INP[k]==='function'}catch(e){return true}},own=el=>!!el.dataset.i&&!el.dataset.keep&&hnd(el.dataset.i)&&!LOOSE.test(el.dataset.i);/* data-i שהוא רק מספר שורה (בלי מטפל) – שדה רגיל, מוגן */
/* 23.12.2026 (סבב 2): data-keep="<מזהה רשומה>…" – שדה שהמסך נתן לו מזהה חד־משמעי. מה שהוקלד / נבחר בו נשמר עד שהקוד אומר שהפעולה הצליחה (window.__keepT.del),
   ולכן חוזר גם אחרי לחיצה על כפתור אחר, אחרי פעולה שנכשלה, ואחרי מעבר למסך אחר וחזרה. מוחזר רק כשהערך ההתחלתי לא השתנה */
const K=new Map();
const def=el=>el.tagName==='SELECT'?([...el.options].find(o=>o.defaultSelected)||el.options[0]||{}).value||'':el.defaultValue;
const get=el=>el.tagName==='SELECT'?el.value:val(el),put=(el,v)=>{if(el.tagName==='SELECT'){if([...el.options].some(o=>o.value===v))el.value=v}else nat(el).set.call(el,v)};
const who=()=>{try{return SY.uid+'|'+SY.bizId+'|'}catch(e){return ''}};
function hold(el){const k=who()+el.dataset.keep,v=get(el),d=def(el);K.delete(k);if(v!==d)K.set(k,{v,d});if(K.size>200)K.delete(K.keys().next().value)}
function fill(){if(!K.size)return;document.querySelectorAll('[data-keep]').forEach(el=>{const o=K.get(who()+el.dataset.keep);if(o&&get(el)===def(el)&&def(el)===o.d&&get(el)!==o.v)put(el,o.v)})}
window.__keepT={del(p){const x=who()+p;for(const k of [...K.keys()])if(k.startsWith(x))K.delete(k)}};
document.addEventListener('change',e=>{if(e.target.dataset&&e.target.dataset.keep)hold(e.target)},true);
const D=new Map();let inp=0;
const txt=el=>!!el&&(el.tagName==='TEXTAREA'||el.tagName==='INPUT'&&!SKIP.test(el.type))&&el.autocomplete!=='one-time-code';
const nat=el=>Object.getOwnPropertyDescriptor(el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value');
const val=el=>nat(el).get.call(el);
const ctx=r=>{let c=null,w='',b='';try{c=cur()}catch(e){}try{w=WS}catch(e){}try{b=SY.uid+'|'+SY.bizId}catch(e){}
 const h=r.id==='main'?null:r.querySelector('h1,h2,h3');return JSON.stringify([r.id,c&&c.v,c&&c.a,w,b,h?h.textContent:''])};
const key=el=>{const p=el.parentElement&&el.parentElement.closest('[data-id]'),f=el.closest('form');
 return JSON.stringify([el.tagName,el.type,el.id,el.name,Object.entries(el.dataset).sort(),el.placeholder,p?p.dataset.id:'',f?[f.id,Object.entries(f.dataset).sort()]:''])};
const same=(r,k)=>[...r.querySelectorAll('input,textarea')].filter(e=>txt(e)&&key(e)===k);
/* איך הכרטיס נראה: הטקסט ומזהי הנתונים (לא HTML גולמי – מודולים מוסיפים מאפיינים אחרי הבנייה) */
const sig=s=>s.textContent+JSON.stringify([...s.querySelectorAll('*')].filter(e=>e.id||Object.keys(e.dataset).length).map(e=>[e.tagName,e.id,Object.entries(e.dataset).sort()]));
const scope=el=>{const s=el.closest(SCOPE);return s?sig(s):''};
const dates=r=>(r.textContent.match(DATES)||[]).join()+[...r.querySelectorAll('input[type=date],input[type=month],select')].map(e=>e.value).join();
/* כל מזהי הרשומות במסך: כרטיס בלי מזהה משלו מזוהה לפי הרשומות שמוצגות סביבו */
const ids=r=>[...new Set([...r.querySelectorAll('[data-id]')].map(e=>e.dataset.id))].join();
/* קריאת השדה בידי הקוד אחרי לחיצה / Enter / change = הטקסט נשלח או נשמר, ולכן לא מחזירים אותו */
function watch(el){if(Object.prototype.hasOwnProperty.call(el,'value'))return;const n=nat(el);
 Object.defineProperty(el,'value',{configurable:true,get(){const o=D.get(el);if(o&&!inp&&(o.arm||Date.now()-o.ch<400))o.used=1;return n.get.call(el)},set(v){n.set.call(el,v)}})}
function note(el){const r=el.closest(ROOTS);if(!r||own(el)||document.body.classList.contains('pos-on'))return;
 const k=key(el),L=same(r,k);D.set(el,{r:r.id,k,n:L.length,i:L.indexOf(el),d:el.defaultValue,c:ctx(r),sc:L.length>1?scope(el):'',v:val(el)});watch(el)}
document.addEventListener('input',e=>{inp=1;setTimeout(()=>{inp=0},0);if(e.target.dataset&&e.target.dataset.keep)hold(e.target);if(txt(e.target))note(e.target)},true);
document.addEventListener('input',()=>{inp=0});
/* לחיצה: שומרים איך נראה הכרטיס ברגע הלחיצה, לפני שהקוד מגיב */
function press(el,clr){for(const [f,o] of D){if(!f.isConnected){D.delete(f);continue}o.arm=1;if(clr)o.used=1;
 if(!o.clk){o.clk=1;const s=f.closest(SCOPE);const r=document.getElementById(o.r);o.ids=r?ids(r):'';o.html=s&&(s.querySelector('[data-id]')||o.ids)?sig(s):'';o.dt=r?dates(r):''}}}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest(BTN);if(b&&D.size)press(b,CLR.test((b.textContent||'').slice(0,40)))},true);
document.addEventListener('keydown',e=>{const o=D.get(e.target);if(o&&e.key==='Enter')o.arm=1},true);
document.addEventListener('change',e=>{const o=D.get(e.target);if(o)o.ch=Date.now()},true);
document.addEventListener('submit',e=>{if(!D.size)return;press(e.target);for(const [f,o] of D)if(e.target.contains(f))o.used=1},true);
let foc=null;document.addEventListener('focusin',e=>{foc=e.target},true);
document.addEventListener('focusout',e=>{if(e.target.isConnected&&e.relatedTarget!==e.target)setTimeout(()=>{if(e.target.isConnected&&foc===e.target&&document.activeElement!==e.target)foc=null},0)},true);
function back(f,o){const r=document.getElementById(o.r);if(!r||ctx(r)!==o.c)return 0;
 const L=same(r,o.k);if(!L.length)return 0;const n=L[o.i];
 if(L.length!==o.n||!n||n.defaultValue!==o.d||val(n)!==n.defaultValue||D.has(n))return -1;
 if(o.n>1&&scope(n)!==o.sc)return -1;
 if(!f.dataset.keep&&o.clk&&(!o.html||scope(n)!==o.html||dates(r)!==o.dt||!n.closest(SCOPE).querySelector('[data-id]')&&ids(r)!==o.ids))return -1;
 if(f.dataset.keep&&!K.has(who()+f.dataset.keep))return -1;/* נשלח בהצלחה */
 nat(n).set.call(n,o.t);if(f.style.height)n.style.height=f.style.height;
 const x=Object.assign({},o,{t:undefined,at:0});D.set(n,x);watch(n);
 const a=document.activeElement;
 if(foc===f&&(!a||a===document.body||a===n||!a.isConnected||a.id==='dlg')){try{n.focus({preventScroll:true});if(f.selectionStart!=null)n.setSelectionRange(f.selectionStart,f.selectionEnd)}catch(e){}}
 return 1}
function run(){if(!D.size)return;const now=Date.now();
 for(const [f,o] of [...D]){if(f.isConnected)continue;
  if(o.t===undefined){o.t=val(f);o.at=now}
  if(o.used&&!f.dataset.keep||o.t===f.defaultValue||now-o.at>TTL||back(f,o)){D.delete(f)}}}
function start(){const M=new MutationObserver(()=>{run();fill()});document.querySelectorAll(ROOTS).forEach(r=>M.observe(r,{childList:true,subtree:true}))}
if(document.body&&document.getElementById('main'))start();else document.addEventListener('DOMContentLoaded',start);
})();
