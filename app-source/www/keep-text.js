/* 23.12.2026 (בקשת בעל העסק): מה שהוקלד לא נמחק כשהמסך מתרענן מעצמו – בכל המסכים, החלונות והגיליונות.
   הסיבה למחיקה: רענון ברקע (טעינה שהסתיימה) בונה מחדש את ה-HTML, והטקסט היה קיים רק בתוך השדה.
   כאן: שדה שהוקלד בו והוחלף – הטקסט, הסמן והפוקוס עוברים לשדה המקביל החדש. רק אם זה אותו מסך, אותה רשומה ואותו ערך התחלתי.
   לא מוחזר: אחרי שליחה / שמירה (הקוד קרא את השדה אחרי לחיצה), אחרי "ניקוי" / "ביטול", במסך או ברשומה אחרים, סיסמאות וקופה.
   אחרי לחיצה על כפתור כלשהו – מוחזר רק כשהכרטיס שסביב השדה זהה לגמרי ויש מזהה רשומה (בו, או אותם מזהים בכל המסך) (שטקסט לא יעבור למייל / לחודש אחר). */
(function(){
const ROOTS='#main,#dlg,#sheet,#uspane,#gate',SCOPE='form,.card,section',TTL=300000;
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
/* 24.12.2026: סיסמה – רק במסך הכניסה, ורק כשהוא מוחלף במקום (בזיכרון, לא נשמרת) */
const gpw=el=>el.type==='password'&&!!el.form&&el.form.id==='gform';
const txt=el=>!!el&&(el.tagName==='TEXTAREA'||el.tagName==='INPUT'&&(!SKIP.test(el.type)||gpw(el)))&&el.autocomplete!=='one-time-code';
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
/* 24.12.2026: כפתור כללי (בלי שום נתון של רשומה עליו או סביבו) שנמצא בכרטיס אחר – לא מוחק את מה שנכתב בכרטיס הזה, אם הכרטיס, כותרת המסך והתאריכים לא השתנו */
const ttl=()=>(document.getElementById('ttl')||{}).textContent||'';
const far=(b,f)=>{const c=b.closest&&b.closest(SCOPE),g=f.closest(SCOPE);return !!c&&!!g&&c!==g&&!c.contains(g)&&!g.contains(c)&&Object.keys(b.dataset).every(k=>k==='a')&&!b.closest('[data-id]')};
function press(el,clr){for(const [f,o] of D){if(!f.isConnected){D.delete(f);continue}o.arm=1;if(clr)o.used=1;
 {const g=!clr&&far(el,f);if(!o.clk){o.far=g;o.fs=g?sig(f.closest(SCOPE)):'';o.tt=ttl()}else if(!g)o.far=false}
 if(!o.clk){o.clk=1;const s=f.closest(SCOPE);const r=document.getElementById(o.r);o.ids=r?ids(r):'';o.html=s&&(s.querySelector('[data-id]')||o.ids)?sig(s):'';o.dt=r?dates(r):''}}}
const pick=el=>!!el&&!!el.form&&!el.dataset.c&&!el.dataset.keep&&!el.onchange&&(el.tagName==='SELECT'||el.tagName==='INPUT'&&/^(checkbox|radio)$/.test(el.type));
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest(BTN);if(!b||pick(b))return;const clr=CLR.test((b.textContent||'').slice(0,40));for(const [f,o] of [...P]){if(clr||!f.isConnected||!far(b,f))P.delete(f);else{o.fs=sig(f.closest(SCOPE));o.tt=ttl()}}if(D.size)press(b,clr)},true);
document.addEventListener('keydown',e=>{const o=D.get(e.target);if(o&&e.key==='Enter')o.arm=1},true);
document.addEventListener('change',e=>{const o=D.get(e.target);if(o)o.ch=Date.now()},true);
document.addEventListener('submit',e=>{P.clear();if(!D.size)return;press(e.target);for(const [f,o] of D)if(e.target.contains(f))o.used=1},true);
let foc=null;document.addEventListener('focusin',e=>{foc=e.target},true);
document.addEventListener('focusout',e=>{if(e.target.isConnected&&e.relatedTarget!==e.target)setTimeout(()=>{if(e.target.isConnected&&foc===e.target&&document.activeElement!==e.target)foc=null},0)},true);
function back(f,o){const r=document.getElementById(o.r);if(!r||ctx(r)!==o.c)return 0;
 const L=same(r,o.k);if(!L.length)return 0;const n=L[o.i];
 const sv=!!n&&n.defaultValue===o.t;/* המסך שמר בעצמו – הטקסט כבר שם, מחזירים רק את הסמן */
 if(L.length!==o.n||!n||!sv&&n.defaultValue!==o.d||val(n)!==n.defaultValue||D.has(n))return -1;
 if(o.n>1&&scope(n)!==o.sc)return -1;
 if(!f.dataset.keep&&o.clk&&!(o.far&&scope(n)===o.fs&&ttl()===o.tt&&dates(r)===o.dt)&&(!o.html||scope(n)!==o.html||dates(r)!==o.dt||!n.closest(SCOPE).querySelector('[data-id]')&&ids(r)!==o.ids))return -1;
 if(f.dataset.keep&&!K.has(who()+f.dataset.keep))return -1;/* נשלח בהצלחה */
 nat(n).set.call(n,o.t);if(f.style.height)n.style.height=f.style.height;
 const x=Object.assign({},o,{t:undefined,at:0},sv?{d:n.defaultValue}:{});D.set(n,x);watch(n);
 const a=document.activeElement;
 if(foc===f&&(!a||a===document.body||a===n||!a.isConnected||a.id==='dlg')){try{n.focus({preventScroll:true});if(f.selectionStart!=null)n.setSelectionRange(f.selectionStart,f.selectionEnd)}catch(e){}}
 return 1}
function run(){if(!D.size)return;const now=Date.now();
 for(const [f,o] of [...D]){if(f.isConnected)continue;
  if(o.t===undefined){o.t=val(f);o.at=now}
  if(o.used&&!f.dataset.keep||o.t===f.defaultValue||now-o.at>TTL||back(f,o)||o.r==='gate'){D.delete(f)}}}
/* 24.12.2026: בחירה בטופס (רשימה / תיבת סימון / כפתור בחירה) שאין לה מטפל – חוזרת אחרי רענון ברקע. שליחה או לחיצה על כפתור מבטלות, חוץ מכפתור כללי בכרטיס אחר (far) */
const P=new Map(),pv=e=>e.tagName==='SELECT'?e.value:e.checked,pd=e=>e.tagName==='SELECT'?def(e):e.defaultChecked;
const pk=e=>key(e)+(e.type==='radio'||e.type==='checkbox'?e.value:''),ps=(r,k)=>[...r.querySelectorAll('input,select')].filter(e=>pick(e)&&pk(e)===k);
document.addEventListener('change',e=>{const el=e.target;if(!pick(el))return;const r=el.closest(ROOTS);if(!r)return;
 if(el.type==='radio')for(const f of [...P.keys()])if(f.type==='radio'&&f.name===el.name&&f.form===el.form)P.delete(f);
 const k=pk(el),L=ps(r,k);P.set(el,{r:r.id,k,n:L.length,i:L.indexOf(el),d:pd(el),c:ctx(r),at:0})},true);
function runP(){const now=Date.now();for(const [f,o] of [...P]){if(f.isConnected)continue;if(!o.at)o.at=now;const r=document.getElementById(o.r);
  if(!r||ctx(r)!==o.c||now-o.at>TTL){P.delete(f);continue}
  const L=ps(r,o.k);if(!L.length)continue;P.delete(f);const n=L[o.i];if(L.length!==o.n||!n||pd(n)!==o.d||pv(n)!==pd(n)||o.fs&&(scope(n)!==o.fs||ttl()!==o.tt))continue;
  if(n.tagName==='SELECT'){if(![...n.options].some(x=>x.value===f.value))continue;n.value=f.value}else n.checked=f.checked;
  P.set(n,Object.assign({},o,{at:0}))}}
/* 24.12.2026: בזמן כתיבה – השדה עצמו נשאר ורק מה שמסביבו מוחלף, כדי שהמקלדת, הסמן וההשלמה האוטומטית לא ייקטעו (נקרא מ-mainPut ב-index.html).
   false – אין שדה כזה, הייתה לחיצה, הערך מהשרת השתנה או שמבנה המסך שונה: מציירים כרגיל, ומה שהוקלד חוזר ב-run */
/* 28.12.2026: גם שדה שהמסך שומר בעצמו בכל אות (הציור החדש כבר מכיל בדיוק את מה שהוקלד), וגם שדה שרק נכנסו אליו ועוד לא כתבו בו – נשארים במקומם */
let last=null;document.addEventListener('focusin',e=>{const t=e.target,r=txt(t)&&t.closest('#main');if(r&&!(last&&last.el===t))last={el:t,c:ctx(r),f:1}},true);document.addEventListener('input',e=>{const t=e.target,r=txt(t)&&t.closest('#main');last=r?{el:t,c:ctx(r)}:null},true);
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest(BTN);if(b&&!pick(b))last=null},true);document.addEventListener('submit',()=>{last=null},true);
window.__keepPut=h=>{const m=document.getElementById('main'),t=document.activeElement;if(!m||!last||last.el!==t||!m.contains(t)||ctx(m)!==last.c)return false;
 const o=D.get(t),w0=own(t),f0=!w0&&!o&&!!last.f&&val(t)===t.defaultValue;if(!w0&&!f0&&(!o||o.clk||o.used))return false;
 const tp=document.createElement('template');tp.innerHTML=h;const k=key(t),A0=same(m,k),L=same(tp.content,k),n=L[A0.indexOf(t)],sv=!!o&&!!n&&n.defaultValue===val(t);
 if(!n||L.length!==A0.length||!w0&&!f0&&!sv&&n.defaultValue!==o.d||!w0&&!f0&&!sv&&o.n>1&&scope(n)!==o.sc)return false;
 const path=(e,top)=>{const a=[];for(;e&&e!==top;e=e.parentNode)a.push(e);return a},A=path(t,m),B=path(n,tp.content),nv=val(n);
 if(A.length!==B.length||A.some((e,i)=>e.tagName!==B[i].tagName))return false;
 A.forEach((x,i)=>{const w=B[i];
  if(x===t){t.readOnly=n.readOnly;t.disabled=n.disabled}
  else{[...x.attributes].forEach(a=>{if(!w.hasAttribute(a.name))x.removeAttribute(a.name)});[...w.attributes].forEach(a=>{if(x.getAttribute(a.name)!==a.value)x.setAttribute(a.name,a.value)})}
  while(x.previousSibling)x.previousSibling.remove();while(x.nextSibling)x.nextSibling.remove();
  while(w.parentNode.firstChild!==w)x.before(w.parentNode.firstChild);while(w.nextSibling)x.parentNode.appendChild(w.nextSibling)});
 if((w0||f0)&&nv!==val(t))nat(t).set.call(t,nv);
 if(sv||f0){const a=t.selectionStart,b=t.selectionEnd;if(t.defaultValue!==n.defaultValue){t.defaultValue=n.defaultValue;if(a!=null&&t.selectionStart!==a)try{t.setSelectionRange(a,b)}catch(e){}}if(o)o.d=n.defaultValue}
 return true};
function start(){const M=new MutationObserver(()=>{runP();run();fill()});M.observe(document.body,{childList:true});/* מסך הכניסה נוסף לדף מחדש */document.querySelectorAll(ROOTS).forEach(r=>M.observe(r,{childList:true,subtree:true}))}
if(document.body&&document.getElementById('main'))start();else document.addEventListener('DOMContentLoaded',start);
})();
