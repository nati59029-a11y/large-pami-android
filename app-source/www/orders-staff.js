/* ORD:1 – מערכת הזמנות, שלב 1: עובד מכניס הזמנות, מלאי לכל סניף, כרטיס הזמנה ותשלום ידני. קובץ עצמאי, נטען אחרי index.html.
   מסכים: V.ox (רשימה), V.oxNew (הזמנה חדשה), V.oxOrd (כרטיס הזמנה), V.oxStock (מלאי), V.oxCfg (מקור מלאי לכל סניף, מנהל),
   ובכרטיס העסק של מנהל־על – "תשלום בהזמנות" (קישור סליקה / תשלום בטלפון).
   כל כתיבה – רק דרך פונקציות השרת (functions/orders.js). קריאה – Firestore לפי החוקים (ord, prod, stockLog, ordcfg).
   ההרשאות נאכפות בשרת ובחוקים; כאן רק מה מוצג למי. קישור הסליקה לא מוצג לעולם – getPayLink מחזיר אותו ונפתח מיד.
   רכיבי D1 בלבד (.li .card .btn .chip .f .tag .sec .empty .note), בלי צבע קבוע. משתמש ב: V, ACT, FRM, INP, fsx, fnCall, fvj, idOf,
   esc, ils, dlg, closeDlg, ask, toast, go, cur, rerender, isA, isW, wp, bzF, brAll, brList, brMineIds, brNm, SY, ADM. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const NB='_';
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)}; // 2026-11-09 (Dפון): מנהל־על שנכנס לעסק – הפונקציות רצות בעסק שנבחר ולא בעסק הבית שלו
const ST={new:'חדשה',work:'בטיפול',wait_pay:'ממתין לתשלום',paid:'שולם',out:'יצא למשלוח',done:'הושלם',cancel:'בוטלה'};
/* 30.11.2026 (תהליך הזמנה ללקוח עסקי, functions/ord-fin.js): out + pkf = "ממתין למשלוח" (החשבונית הופקה ב"טופל"). "הגיע" – מנהל, או עובד עם המתג dlv (שליח) */
const stL=o=>o&&o.status==='out'&&o.pkf?'ממתין למשלוח':ST[o&&o.status]||(o&&o.status);
/* לקוח עסקי בשוטף, הזמנה עם vm ex, ומסמכים ללקוח פעילים (ar-docs.js – __arOn) – "טופל" מפיק חשבונית (תצוגה מקדימה קודם) במקום "נשלח" */
/* 17.12.2026 (החלטת בעל העסק): עריכת פריטים בכל שלב עד חשבונית, כל עוד לא שולם (שולם – הזמנה חדשה). אחרי שנשלחה/יצאה/הושלמה – מנהל בלבד.
   הזמנה מהאתר וסופקה בחלקה – כמו קודם. השרת (updateOrder) אוכף את אותם כללים */
const canEd=o=>{if(!o||o.status==='cancel'||o.status==='paid'||o.paid||o.inv||(o.dv&&Array.isArray(o.dv.dl)))return false;const op=['new','work','wait_pay'].includes(o.status)&&!o.shp;
 if(isSiteO(o))return op&&!(o.pk&&o.pk.st==='ok');return op||mgr()};
const bizFin=o=>!!(o&&o.vm==='ex'&&!o.shp&&o.custId&&window.__arOn&&window.__arOn()); /* 1.12.2026: כל לקוח עסקי (vm ex) – גם מיידי; התשלום נרשם מכרטיס הלקוח */
const NEXT={new:['work','wait_pay'],work:['wait_pay','new'],wait_pay:['work'],paid:['out','done'],out:['done'],done:[],cancel:[]};
const PM=[['link','אשראי בקישור'],['phone','אשראי בטלפון'],['cash','מזומן'],['transfer','העברה'],['other','אחר']];
const WHY={in:'הכנסת מלאי',set:'תיקון כמות',zero:'נגמר במלאי',order:'הזמנה',xout:'הועבר לסניף אחר',xin:'העברה נכנסת',cancel:'ביטול הזמנה',edit:'עריכת הזמנה',prod:'עריכת מוצר',cx:'מכירה בכספית',rsv:'נשמר להזמנה',rsvout:'השמירה שוחררה – הסחורה יצאה',rsvcancel:'השמירה שוחררה – ההזמנה בוטלה',rsvexp:'השמירה שוחררה – פג תוקף (7 ימים)'};
const O={L:null,P:null,C:[],cf:'',cfg:null,err:'',busy:0,at:0,st:'open',log:{},sl:null,draft:null};
const on=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders')&&wp('ord');
const mgr=()=>isA()||!!(SY&&SY.sa);const siteOn=()=>typeof window.lpSiteOn==='function'&&!!window.lpSiteOn(); /* 13.12.2026: "מחיר באתר" רק בגרסת הבדיקה או באמולטור */window.oxImpOk=()=>on()&&mgr();
const brs=()=>brAll().filter(b=>b.on);
const hasBr=()=>brs().length>0;
const mine=()=>brMineIds();
const myBr=()=>hasBr()?brList():[];
const bn=id=>id===NB||!id?'':brNm(id);
const rid=()=>{const a=new Uint8Array(12);crypto.getRandomValues(a);return 'r'+[...a].map(x=>x.toString(36).padStart(2,'0')).join('').slice(0,22)};
const dec=d=>Object.assign({id:idOf(d)},Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,fvj(v)])));
const tm=t=>{if(!t)return '';const d=new Date(t);return d.toLocaleDateString('he-IL',{day:'numeric',month:'numeric'})+' '+d.toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'})};
const q=(p,br)=>{const v=p&&p.q&&typeof p.q==='object'?p.q[br]:0;return typeof v==='number'?v:0};
const qAll=p=>Object.values(p&&p.q||{}).reduce((s,v)=>s+(typeof v==='number'?v:0),0);
/* 2.12.2026 (מלאי שמור): r = שמור להזמנות שעוד לא יצאו, זמין = q פחות r. מוצר בלי r – r=0 (כמו בשרת, avOf ב-orders.js) */
const rq=(p,br)=>{const v=p&&p.r&&typeof p.r==='object'?p.r[br]:0;return typeof v==='number'?v:0};
const av=(p,br)=>n3(q(p,br)-rq(p,br));
const avAll=p=>n3(qAll(p)-Object.values(p&&p.r||{}).reduce((s,v)=>s+(typeof v==='number'?v:0),0));
const stk3=(p,br)=>`פיזי ${n3(q(p,br))} · שמור ${n3(rq(p,br))} · זמין <b${av(p,br)<0?' class="neg"':''}>${av(p,br)}</b>`;
const n3=x=>Math.round(x*1000)/1000;
const err=e=>toast(e&&e.message||'הפעולה נכשלה');

/* ---------- קריאה ---------- */
async function runQ(coll,where,lim,ord){const sq={from:[{collectionId:coll}],limit:lim||500};if(where)sq.where=where;if(ord)sq.orderBy=[{field:{fieldPath:ord},direction:'DESCENDING'}];
 const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:sq})});return(r||[]).filter(x=>x.document).map(x=>dec(x.document))}
const brWhere=()=>{const m=mine();return m&&hasBr()?{fieldFilter:{field:{fieldPath:'br'},op:'IN',value:{arrayValue:{values:m.slice(0,30).map(s=>({stringValue:s}))}}}}:null};
/* B2b (24.11.2026): ההזמנות נפתחות מיד מהעותק השמור במכשיר (DC.sfill, dev-cache.js – תצוגה בלבד; פעם אחת בהפעלה), ואז load מעדכן מהשרת.
   O.sc = מוצג עותק שמור (הזמנות, מוצרים, קטגוריות, ordcfg); O.csc = עלויות (getCosts) מהעותק השמור. כל עוד מוצג עותק שמור:
   הגדרות, העברות וייבוא לא נפתחים (scV), ותשלום/חשבונית/ביטול מחכים (scGate – "מעדכן מהשרת…"). הזמנה חדשה, עריכת פריטים, סטטוס וליקוט עובדים (22.12.2026 – ox-offline.js; השרת מאמת).
   השמירה (DC.sput) רק אחרי תשובה מהשרת (לא מהמטמון של fsx – DC.stale). בלי חיבור – העותק נשאר עם שורת "אין חיבור"; 403/שגיאת שרת – העותק יורד מהמסך.
   getWsPrices (מחירים שנכנסים להזמנה) לא נשמר – תמיד מהשרת. */
/* 22.12.2026: גם המוצרים שאחרי העמוד הראשון נשמרים במכשיר (oxP0, oxP1… בחלקים; חלק ריק = סוף) – כדי שהוספת מוצר והזמנה חדשה יעבדו בלי אינטרנט */
const PCH=1500;
function fillP(i){DC.sfill('oxP'+i,v=>{if(!O.sc||!Array.isArray(v)||!v.length)return;const h=new Set(O.P.map(p=>p.id));O.P=O.P.concat(v.filter(p=>p&&!h.has(p.id)));O.sm=null;if(i<40)fillP(i+1)},1)}
function putP(L){let i=0;for(;i*PCH<L.length;i++)DC.sput('oxP'+i,L.slice(i*PCH,(i+1)*PCH));DC.sput('oxP'+i,[])}
const scRe=()=>{if(/^ox/.test(cur().v)&&!typing()&&!document.querySelector('#dlg[open]'))rerender()};
function fill(){DC.sfill('ox',(v,t)=>{if(O.L||!v||!Array.isArray(v.L)||!Array.isArray(v.P))return;O.L=v.L;O.P=v.P;O.C=Array.isArray(v.C)?v.C:[];O.cfg=v.cfg&&typeof v.cfg==='object'?v.cfg:{};O.sc=1;O.sct=t;OXQ.show();fillP(0);scRe()});
 DC.sfill('oxc',v=>{if(O.cost||!v||typeof v!=='object'||Array.isArray(v))return;O.cost=v;O.csc=1;scRe()})}
const scV=t=>({t,h:`<div class="empty">${O.off||DC.stale||OXQ.off()?'אין חיבור – המסך הזה ייפתח כשהחיבור יחזור':'מעדכן מהשרת…'}</div>`});window.__oxScV=scV;
/* 22.12.2026 (תיקון "מעדכן מהשרת" שלא נגמר): בקשה שנתקעה יותר מ-45 שניות לא חוסמת טעינה חדשה (O.lt); בלי חיבור לא טוענים מחדש מה שכבר בזיכרון; עותק שמור מתרענן לבד (kick ב-ox-offline.js) */
let load=async function(force){if((O.busy&&Date.now()-(O.lt||0)<45000)||(!force&&O.L&&Date.now()-O.at<20000))return;if(O.L&&O.P&&OXQ.off()){OXQ.show();O.off=1;DC.soff({offline:true},O.sct||O.at);if(force&&/^ox/.test(cur().v)&&!typing())rerender();return}const my=O.lt=Date.now()+Math.random();O.busy=1;O.err='';
 try{await DC.swait('ox');const[L,P,c,C]=await Promise.all([runQ('ord',brWhere(),500),prodPage(null),fsx('/ordcfg/main').catch(e=>{if(e.code===404)return null;throw e}),runQ('cat',null,500).catch(()=>[])]);if(O.lt!==my)return;if(DC.stale&&O.sc&&O.L&&O.P){O.off=1;O.at=Date.now();OXQ.show();return}O.C=C.sort((a,b)=>(a.ord||0)-(b.ord||0)||String(a.name).localeCompare(String(b.name),'he'));
  O.L0=L.sort((a,b)=>(b.no||0)-(a.no||0));O.L=OXQ.ovl(O.L0);O.P=P.sort((a,b)=>String(a.name).localeCompare(String(b.name),'he'));O.cfg=c?dec(c):{};O.at=Date.now();if(!DC.stale){O.sc=0;O.off=0;O.sct=O.at;DC.sput('ox',{L:O.L0,P:O.P,C:O.C,cfg:O.cfg})}OXQ.prods();costLoad();if(P.last)prodRest(P.last);else if(!DC.stale)DC.sput('oxP0',[])}
 catch(e){if(O.lt!==my)return;if(e&&e.code===403)DC.sdel('ox');if(O.L&&O.P&&e&&e.offline){O.off=1;O.at=Date.now();OXQ.show();DC.soff(e,O.sct)}else{if(O.sc){O.L=null;O.P=null;O.C=[];O.cfg=null;O.sc=0;O.off=0}O.err=e.message||'הטעינה נכשלה'}}finally{if(O.lt===my){O.busy=0;if(/^ox/.test(cur().v)&&!typing())rerender()}}}
/* 17.11.2026 (סנכרון כספית A1): מוצרים בעמודים של 2,000 לפי מזהה (היה: עד 2,000 בלבד). העמוד הראשון – כמו קודם; השאר נטענים ברקע
   ומצטרפים לרשימה (O.pMore בזמן הטעינה). כך ~9,000 מוצרים נטענים בלי לעכב את המסך. */
const PPG=2000;
async function prodPage(after){const sq={from:[{collectionId:'prod'}],orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:PPG};if(after)sq.startAt={values:[{referenceValue:after}],before:false};
 const r=(await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:sq})})||[]).filter(x=>x.document);const L=r.map(x=>dec(x.document));L.last=r.length>=PPG?r[r.length-1].document.name:null;return L}
async function prodRest(after){const t=O.at;O.pMore=1;try{let a=after;for(let g=0;g<30&&a;g++){const L=await prodPage(a);if(O.at!==t)return;a=L.last;O.P=O.P.concat(L)}O.P.sort((x,y)=>String(x.name).localeCompare(String(y.name),'he'));O.pErr=0;if(!DC.stale)putP(O.P)}catch(e){O.pErr=1}finally{if(O.at===t){O.pMore=0;O.sm=null;OXQ.prods();if(/^ox/.test(cur().v)&&!typing()&&!document.querySelector('#dlg[open]'))rerender()}}}
window.__oxReload=()=>{O.at=0;O.P=null};
/* עלות (החלטה 00:12): מנהל ועובד עם ord רואים עלות בכל מקום; נטען ברקע מ-getCosts (בעמודים) */
async function costLoad(){try{const W={};let a;for(let g=0;g<200;g++){const r=await fnCall('getCosts',a?{after:a}:{});Object.assign(W,r&&r.cost||{});if(!r||!r.next)break;a=r.next}O.cost=W;O.cerr=0;if(!DC.stale){O.csc=0;DC.sput('oxc',W)}if(/^ox/.test(cur().v)&&!typing()&&!document.querySelector('#dlg[open]'))rerender()}catch(e){O.cerr=1;if(e&&e.code===403)DC.sdel('oxc');if(O.csc&&!(e&&e.offline)){O.cost=null;O.csc=0}}}
const costOf=id=>O.cost&&typeof O.cost[id]==='number'?O.cost[id]:null;
const costH=id=>{const c=costOf(id);return c==null?'':' · עלות '+ils(c)};
/* עלות לפני מע"מ: מחושב להצגה בלבד מול "מחיר עלות" (כולל מע"מ); נשמר רק cost. אחוז המע"מ בהגדרות העסק (ברירת מחדל 18) */
const vatP=()=>{const v=O.cfg&&O.cfg.vat;return typeof v==='number'&&v>=0&&v<=100?v:18};
const r2=x=>Math.round((x+Number.EPSILON)*100)/100;
const exVat=c=>r2(c/(1+vatP()/100)),incVat=c=>r2(c*(1+vatP()/100));
/* רווחיות (12.11.2026): לכל מנהל בטלפון שלו (localStorage). base: 'ex' = מחיר לפני מע"מ מול עלות לפני מע"מ; 'inc' = מחיר כולל מע"מ מול עלות לפני מע"מ.
   kind: 'margin' = רווח מתוך מחיר המכירה; 'markup' = רווח מתוך העלות; 'both' = שניהם. העלות השמורה כוללת מע"מ ולכן מחולקת (exVat) */
const PRK='lp-ox-profit';
const prCfg=()=>{let o={};try{o=JSON.parse(localStorage.getItem(PRK)||'{}')||{}}catch(e){}return{base:o.base==='inc'?'inc':'ex',kind:['margin','markup','both'].includes(o.kind)?o.kind:'margin'}};
const prOf=(price,costInc)=>{if(costInc==null||!(price>0))return null;const C=prCfg(),c=costInc/(1+vatP()/100),s=C.base==='inc'?price:price/(1+vatP()/100),g=s-c;return{mg:s>0?g/s*100:null,mk:c>0?g/c*100:null,kind:C.kind}};
const pct=x=>x==null?'—':(Math.round(x*10)/10)+'%';
const prH=(id,price)=>{if(!mgr())return'';const r=prOf(price,costOf(id));if(!r)return'';const t=r.kind==='margin'?'רווח '+pct(r.mg):r.kind==='markup'?'תוספת '+pct(r.mk):'רווח '+pct(r.mg)+' / תוספת '+pct(r.mk);return` · <b${(r.mg!=null?r.mg:r.mk)<0?' class="neg"':''}>${t}</b>`};
ACT.oxProfit=()=>{const C=prCfg();dlg(`<h3>חישוב רווחיות</h3><form data-f="oxProfitF"><label class="f"><span>מחיר המכירה בחישוב</span><select name="base"><option value="ex"${C.base==='ex'?' selected':''}>לפני מע"מ (מחיר בלי מע"מ מול עלות בלי מע"מ)</option><option value="inc"${C.base==='inc'?' selected':''}>כולל מע"מ (מחיר כולל מע"מ מול עלות בלי מע"מ)</option></select></label><label class="f"><span>אחוז הרווח</span><select name="kind"><option value="margin"${C.kind==='margin'?' selected':''}>מתוך מחיר המכירה</option><option value="markup"${C.kind==='markup'?' selected':''}>מתוך העלות (תוספת)</option><option value="both"${C.kind==='both'?' selected':''}>שניהם</option></select></label><p class="note">ההגדרה נשמרת בטלפון הזה בלבד.</p><button class="btn w">שמור</button></form>`)};
FRM.oxProfitF=f=>{const x=fd(f);try{localStorage.setItem(PRK,JSON.stringify({base:x.base,kind:x.kind}))}catch(e){}closeDlg();toast('נשמר');rerender()};
const costXH=id=>{const c=costOf(id);return c==null?'':' · לפני מע"מ '+ils(exVat(c))};
/* סיכום מלאי (12.11.2026): מוצרים, יחידות, שווי לפי עלות לפני מע"מ (מנהל בלבד). חישוב באגורות שלמות; העלות השמורה כוללת מע"מ ולכן מחולקת באחוז המע"מ של העסק (כמו costXH). מוצר בלי עלות לא נספר בשווי; כמות שלילית נספרת כמו שהיא. נשמר בזיכרון עד שהנתונים משתנים – לא מחושב מחדש בכל ציור */
const stockSum=(P,cost,vat,br)=>{let n=0,u=0,ua=0,v=0,va=0,nc=0;for(const p of P||[]){n++;const qa=qAll(p),qb=q(p,br);ua+=qa;u+=qb;const c=cost&&typeof cost[p.id]==='number'?cost[p.id]:null;if(c==null){nc++;continue}const unit=Math.round(c*100/(1+vat/100));v+=Math.round(qb*unit);va+=Math.round(qa*unit)}return{n,u:n3(u),ua:n3(ua),v,va,nc}};
window.oxStockSum=stockSum;
// 11.11: הסיכום לפי הסינונים שבמסך (חיפוש, קטגוריה). 22.12.2026: רק מה שמוצג – מלאי פעיל, או "מלאי לא פעיל" (O.ina)
const sumL=()=>stockL();
const sumGet=br=>{const k=[O.P,O.cost,vatP(),br,O.sq||'',O.cf||'',!!O.ina,!!O.dnF];const m=O.sm;if(m&&m.k.every((x,i)=>x===k[i]))return m.r;const r=stockSum(sumL(),O.cost,vatP(),br);O.sm={k,r};return r};
const agH=a=>ils(a/100);
const sumH=br=>{const r=sumGet(br),M=mgr(),multi=hasBr()&&brs().length>1;
 const cell=(l,v,id)=>`<div style="flex:1 1 30%;min-width:84px;text-align:center"><b class="a" id="${id}" style="display:block;font-size:1.25em">${v}</b><small class="note">${l}</small></div>`;
 const val=!M?'':O.cost?cell('שווי לפני מע"מ',agH(r.v),'oxSumV'):cell('שווי לפני מע"מ',O.cerr?'לא נטען':'טוען…','oxSumV');
 return `<div class="card" id="oxsum" style="margin:8px 0"><div class="row" style="flex-wrap:wrap;gap:8px;justify-content:space-between">${cell('מוצרים',r.n,'oxSumN')}${cell(multi?'יחידות בסניף':'יחידות',r.u,'oxSumU')}${val}</div>`
 +(M&&multi?`<small class="note" id="oxSumA" style="display:block;margin-top:6px">כל הסניפים: ${r.ua} יחידות${O.cost?' · שווי '+agH(r.va)+' לפני מע"מ':''}</small>`:'')
 +(O.sq||O.cf?'<small class="note" style="display:block;margin-top:4px">לפי החיפוש/הקטגוריה שנבחרו</small>':'')+(M&&O.cost&&r.nc?`<small class="note" id="oxSumNC" style="display:block;margin-top:4px">${r.nc===1?'מוצר אחד':r.nc+' מוצרים'} בלי עלות – לא נכללים בשווי</small>`:'')+'</div>'};
// בכל מסך עם הקלדה – רענון לא בונה מחדש כשיש טקסט בתיבה (לקח)
const typing=()=>{const a=document.activeElement;return !!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.closest('#main'))};
const prod=id=>(O.P||[]).find(p=>p.id===id);
const srcOf=br=>{const s=O.cfg&&O.cfg.src&&O.cfg.src[br];return s&&s!=='stock'&&brs().some(b=>b.id===s)?s:'stock'};
const payMode=()=>{const p=O.cfg&&O.cfg.pay;return p&&p.mode==='link'&&p.has?'link':'phone'};
/* 15.11.2026 (החלטה 32, חלק א – בלי חיבור לחברת הסליקה): payKind – 'phone' (פרטי אשראי, כמו היום) / 'link' / 'both' (שניהם).
   afterOn – "חיוב רק אחרי ליקוט" (רק עם קישור): קודם מסגרת (orderAuth), ובסוף הליקוט "חויב" (markOrderPaid {amt}). עסק בלי השדות החדשים – בדיוק כמו קודם */
const payCfg=()=>O.cfg&&O.cfg.pay||{};
const payKind=()=>{const m=payMode();return m==='link'&&payCfg().kind==='both'?'both':m};
const afterOn=()=>payMode()==='link'&&payCfg().after===true;
const mgP=()=>{const m=payCfg().mg;return typeof m==='number'&&m>=0&&m<=50?m:10};
const frOf=a=>window.ArCalc&&ArCalc.frameOf?ArCalc.frameOf(a,mgP()):Math.ceil(Math.round(a*(100+mgP()))/100-1e-9);
const loading=t=>({t,h:O.err?`<div class="card"><p class="note">${esc(O.err)}</p><button class="btn g w" data-a="oxRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'});
const deny=t=>({t,h:'<div class="empty">אין לך הרשאה להזמנות</div>'});
ACT.oxRe=()=>load(true);

/* ---------- כניסה: אריח לעובד, שורה ב"עוד" למנהל, באנר בבית ---------- */
window.oxTile=()=>on()?`<button class="tile" data-a="go" data-v="ox" style="font-size:1.15rem;text-align:center;border-color:var(--acc);color:var(--acc)">${ico('doc')}הזמנות</button>`:'';
{const m=V.more;if(m)V.more=()=>{const r=m();if(on()&&!(isA()&&typeof adOrd==='function'&&adOrd())&&r&&r.h)r.h=r.h.replace('<div class="mlist">',`<div class="mlist"><button class="opt" data-a="go" data-v="ox"><span>הזמנות<small>הזמנות לקוחות, מלאי ותשלום</small></span>${openN()?`<span class="tag t1">${openN()}</span>`:''}${ico('chev')}</button>`);return r}}
{const h=V.home;if(h)V.home=()=>{const r=h();if(on()&&r&&r.h){if(!O.L&&bzB())load();const n=openN(),s=sumMonth();if(O.L&&(n||s))r.h=r.h.replace(/(<div class="chips hacts")/,`<button class="ban" style="margin-top:12px" data-a="go" data-v="ox"><span class="tag t1">הזמנות</span><span style="flex:1"><b>${n}</b> פתוחות · החודש שולם <b>${ils(s)}</b></span>${ico('chev')}</button>$1`)}return r}}
const openN=()=>(O.L||[]).filter(o=>!['done','cancel'].includes(o.status)).length;
/* 14.11.2026 (שלב 1, סבב 2): הסכום לתשלום – gross בהזמנה עם vm (לקוח עסקי כולל מע"מ, אחרי הנחה כללית); הזמנה ישנה – total, כמו קודם */
const amtOf=o=>o&&(o.vm==='ex'||o.vm==='inc')&&typeof o.gross==='number'?o.gross:(o&&o.total||0);
const sumMonth=()=>{const d=new Date(),m0=new Date(d.getFullYear(),d.getMonth(),1).getTime();return(O.L||[]).filter(o=>o.paid&&o.paid.at>=m0&&o.status!=='cancel').reduce((s,o)=>s+(o.paid&&typeof o.paid.amt==='number'?o.paid.amt:amtOf(o)),0)};

/* ---------- רשימת הזמנות ---------- */
const FL=[['open','פתוחות'],['new','חדשה'],['work','בטיפול'],['wait_pay','ממתין לתשלום'],['paid','שולם'],['out','יצא למשלוח'],['done','הושלם'],['cancel','בוטלה'],['all','הכול']];
let OBR='';
V.ox=()=>{const T='הזמנות';if(!on())return deny(T);if(!O.L){fill();load();return loading(T)}
 const L0=O.L.filter(o=>!OBR||o.br===OBR),cnt=k=>k==='all'?L0.length:k==='open'?L0.filter(o=>!['done','cancel'].includes(o.status)).length:L0.filter(o=>o.status===k).length;
 const L=L0.filter(o=>O.st==='all'||(O.st==='open'?!['done','cancel'].includes(o.status):o.status===O.st));
 const B=myBr(),bc=B.length>1?`<div class="chips scroll-x nw" role="group" aria-label="סינון לפי סניף" style="margin:8px 0"><button class="chip ${OBR?'':'on'}" data-a="oxBr" data-id="" aria-pressed="${!OBR}">כל הסניפים</button>${B.map(b=>`<button class="chip ${OBR===b.id?'on':''}" data-a="oxBr" data-id="${esc(b.id)}" aria-pressed="${OBR===b.id}">${esc(b.name)}</button>`).join('')}</div>`:'';
 const sc=`<div class="chips scroll-x nw" role="group" aria-label="סינון לפי סטטוס" style="margin:8px 0">${FL.map(([k,l])=>`<button class="chip ${O.st===k?'on':''}" data-a="oxSt" data-k="${k}" aria-pressed="${O.st===k}">${l} ${cnt(k)}</button>`).join('')}</div>`;
 const top=`<div class="row" style="margin-bottom:8px"><button class="btn grow" data-a="go" data-v="oxNew">${ico('plus')}הזמנה חדשה</button><button class="btn g grow" data-a="go" data-v="oxStock">מלאי</button></div>${mgr()?'<button class="btn g s w" data-a="go" data-v="oxCfg">'+(hasBr()?'מאיזה סניף יורד המלאי':'הגדרות הזמנות')+'</button>':''}${prOk()?'<button class="btn g s w" style="margin-top:6px" data-a="go" data-v="oxProf">רווחיות הזמנות</button>':''}`;
 const kp=mgr()?`<div class="card" style="margin:8px 0"><div class="row" style="justify-content:space-between"><span><small class="note">פתוחות</small><br><b class="amt">${cnt('open')}</b></span><span><small class="note">ממתין לתשלום</small><br><b class="amt">${cnt('wait_pay')}</b></span><span><small class="note">שולם החודש</small><br><b class="amt">${ils(sumMonth())}</b></span></div></div>`:'';
 return{t:T,s:hasBr()&&mine()?mine().map(bn).join(', '):'הזמנות לקוחות',h:dayH()+top+kp+bc+sc+(L.length?L.map(row).join(''):`<div class="empty">אין הזמנות${O.st==='open'?' פתוחות':''}</div>`)+`<button class="btn g s w" style="margin-top:8px" data-a="oxRe">רענן</button>`}};
/* 7.12.2026 (חלק ב): אישור שורה "לבדיקה" מהמזכירה – ordLineOk */
ACT.oxChkOk=async el=>{el.disabled=true;try{const r=await fnCall('ordLineOk',{id:el.dataset.id,pid:el.dataset.p});const o=(O.L||[]).find(x=>x.id===el.dataset.id);if(o){o.chk=(o.chk||[]).filter(x=>x!==el.dataset.p)}toast(r&&r.left?'אושר – נשארו '+r.left+' לבדיקה':'השורה אושרה');rerender()}catch(e){el.disabled=false;err(e)}};
/* 7.12.2026: מקור ההזמנה – מייל / ווטסאפ (המזכירה) / דף הקישור */
const SRCT={mail:['מהמייל','נוצרה מהזמנה במייל'],wa:['מהווטסאפ','נוצרה מהזמנה בווטסאפ'],'web-link':['מהקישור','נשלחה מדף ההזמנה בקישור'],site:['מהאתר','הזמנה ששולמה באתר החנות']}; // site – א7 (יישור האתר)
/* א7: הזמנה מהאתר – התשלום, החשבונית והמיילים באתר. כאן: רק "בטיפול" / "יצא" / "הושלם" (SITE_NEXT בשרת), בלי תשלום וחשבונית, ביטול – מנהל בלבד */
const SITE_NX={new:['work'],work:['out','done','new'],out:['done']};const isSiteO=o=>!!o&&o.src==='site';
const srcTag=o=>{const x=SRCT[o.src];return x?`<span class="tag" title="${x[1]}">${x[0]}</span>`:''};
const row=o=>`<button class="li" data-a="go" data-v="oxOrd" data-arg="${esc(o.id)}"><div class="m"><b>${o.loc?'חדשה':'#'+o.no} · ${esc(o.cust&&o.cust.name||'')}</b><small>${tm(o.at)}${hasBr()&&o.br!==NB?' · '+esc(bn(o.br)):''} · ${(o.items||[]).length} פריטים</small></div>${OXQ.tag(o)}${srcTag(o)}<span class="tag">${stL(o)}</span><b class="a">${ils(amtOf(o))}</b></button>`;
ACT.oxSt=el=>{O.st=el.dataset.k;rerender()};
ACT.oxBr=el=>{OBR=el.dataset.id;if(O.day)O.day.at=0;rerender()};

/* ---------- הזמנה חדשה ---------- */
/* 00:19: שם פרטי/משפחה, רחוב/עיר/קומה/דירה. name/addr = חיבור (תאימות להזמנות ולקוחות ישנים) */
const CPK=['fn','ln','st','city','fl','apt'];
function custJoin(D){const t=k=>String(D[k]||'').trim();const cap=(v,n)=>v.slice(0,n).trim();if(t('fn')||t('ln'))D.name=cap([t('fn'),t('ln')].filter(Boolean).join(' '),60);if(t('st')||t('city')||t('fl')||t('apt'))D.addr=cap([t('st'),t('city'),t('fl')&&'קומה '+t('fl'),t('apt')&&'דירה '+t('apt')].filter(Boolean).join(', '),150);return D}
window.__custJoin=custJoin;
// 12.11.2026: בדיקה מקדימה (כמו בתחילת oxSave) – לפני מסך הכרטיס שלפני הסיום, כדי לא לשלוח למסך הכרטיס ואז לשגיאה
window.__oxPre=()=>{const D=draft();custJoin(D);try{if(hasBr()&&!D.br)throw new Error('בחר סניף');if(!D.name.trim())throw new Error('חסר שם לקוח');if(!D.phone.trim())throw new Error('חסר טלפון');if(!D.items.length)throw new Error('הוסף לפחות פריט אחד');itemsOut(D.items,it=>ctx(D,it),it=>ncOn(D,it))/* כמו ב-oxSave: גם קרטונים שלמים */}catch(e){return e.message}return ''};
function draft(){if(!O.draft){const B=myBr();O.draft={br:B.length===1?B[0].id:'',name:'',fn:'',ln:'',phone:'',tz:'',addr:'',st:'',city:'',fl:'',apt:'',mail:'',note:'',items:[],q:'',req:rid()}}return O.draft}
/* 12.11.2026 (תמחור חשבונית, שלב 5א): מוצר "רק קרטונים סגורים" (cto, ct ≥ 2) בהזמנה של לקוח סיטונאי – בטופס מקלידים קרטונים (1 = קרטון),
   ונשלח לשרת במארזים (קרטונים × ct). המחיר נשאר מחיר מארז. לקוח רגיל / מוצר בלי ct תקין – כמו קודם. השרת אוכף (cartons ב-orders.js).
   21.12.2026 (החלטת בעל העסק): קרטון סגור = ברירת המחדל לכל מוצר עם "כמות בקרטון" (בלי סימון cto). בכל שורה אפשר לבחור "ללא קרטון" (it.nc) – כמות במארזים ומחיר חנות */
const ctoOf=p=>p&&Number.isInteger(p.ct)&&p.ct>=2?p.ct:0;
const ctW=(D,it)=>D&&D.custId&&D.wholesale===true&&it&&it.pid&&!it.gk?ctoOf(prod(it.pid)):0; // כמות בקרטון בשורה של סיטונאי (גם אם נבחר "ללא קרטון")
const ncOn=(D,it)=>it&&it.nc&&ctW(D,it)?true:undefined;
const ctx=(D,it)=>it&&it.nc?0:ctW(D,it); // gk = מתנה ממבצע: מארז אחד, לא קרטון (החלטה 9, 12.11)
const pkQ=(D,it)=>{const n=+String(it.qty).replace(',','.')||0,c=ctx(D,it);return c?n*c:n}; // כמות במארזים (כמו בשרת)
const ctTag=c=>` <span class="tag">קרטון (${c} מארזים)</span>`;
window.__oxPk=pkQ;window.__oxCt=ctx;
/* 21.12.2026: בחירה בשורה של סיטונאי – קרטון (מחיר סיטונאי) / ללא קרטון (מחיר חנות). מוצר בלי "כמות בקרטון" – רק סימון. משמש גם את ox-flow.js */
const ncBtns=(a,i,c,nc)=>`<div class="chips" role="group" aria-label="צורת המכירה" style="margin:4px 0;flex-wrap:wrap"><button type="button" class="chip${nc?'':' on'}" data-a="${a}" data-n="${i}" data-v="ct" aria-pressed="${!nc}">קרטון (${c})</button><button type="button" class="chip${nc?' on':''}" data-a="${a}" data-n="${i}" data-v="nc" aria-pressed="${!!nc}">ללא קרטון – מחיר חנות</button></div>`;
const ncH=(D,it,i)=>{const c=ctW(D,it);if(c)return ncBtns('oxLnCt',i,c,!!it.nc);return D&&D.custId&&D.wholesale===true&&it.pid&&!it.gk&&prod(it.pid)?'<small class="note" data-oxnoct style="color:#e0a800">חסרה "כמות בקרטון" במלאי – נמכר ביחידות במחיר סיטונאי</small>':''};
window.__oxNcH=ncH;
const defP=(D,it)=>{const p=prod(it.pid);try{const b=window.__obBiz;if(b&&b.defOf)return b.defOf(D,it.pid,false,!!it.nc)}catch(e){}return unitP(p,D.br)};
ACT.oxLnCt=el=>{const D=draft(),it=D.items[+el.dataset.n],nc=el.dataset.v==='nc';if(!it||!ctW(D,it)||!!it.nc===nc)return;if(nc)it.nc=true;else delete it.nc;
 // הכמות לא מומרת לבד (1 קרטון ≠ 1 מארז) – מסומנת לבדיקה. המחיר תמיד לפי הצורה החדשה, גם אם שונה ידנית קודם
 if((+String(it.qty).replace(',','.')||0)>1)it.chk=1;else delete it.chk;delete it.dk;delete it.lp;delete it.dp;it.price=String(defP(D,it));it.auto=1;redrawLines();if(typeof window.__obApply==='function')window.__obApply(D)};
const lineH=(it,i,br)=>{const p=it.pid?prod(it.pid):null,src=hasBr()&&br?srcOf(br):null,D=draft(),cq=ctx(D,it);
 let stock='';if(p){const from=it.from||br||NB;stock=`<small class="note">זמין${hasBr()?' ב'+esc(bn(from)):''}: <b>${av(p,from)}</b>${rq(p,from)?` (פיזי ${n3(q(p,from))}, שמור ${n3(rq(p,from))})`:''}${costH(p.id)}${av(p,from)<pkQ(D,it)?' – אין מספיק זמין, ההזמנה תישמר והזמין ירד למינוס':''}</small>`;}
 const sel=p&&hasBr()&&br&&src==='stock'?`<label class="f"><span>הסחורה מסניף</span><select data-i="oxLn" data-k="from" data-n="${i}">${brs().map(b=>`<option value="${esc(b.id)}"${(it.from||br)===b.id?' selected':''}>${esc(b.name)} (זמין ${av(p,b.id)})</option>`).join('')}</select></label>`:p&&hasBr()&&br&&src!=='stock'?`<small class="note">יורד ממלאי ${esc(bn(src))} (הגדרת המנהל)</small>`:'';
 return `<div class="card" style="margin:6px 0${it.chk?';border:2px solid #e0a800':''}"${it.chk?' data-oxchk="1"':''}>${it.chk?'<small class="note" data-oxchkn style="color:#e0a800;font-weight:700">לבדיקה: הכמות נספרת עכשיו ב'+(cq?'קרטונים':'מארזים')+'</small>':''}${p?`<b>${esc(p.name)}</b>${it.gk?' <span class="tag">מתנה מהמבצע</span>':''}`:`<label class="f"><span>פריט</span><input data-i="oxLn" data-k="n" data-n="${i}" value="${esc(it.n||'')}" maxlength="80"></label>`}
 <div class="row"><label class="f grow"><span>כמות${cq?ctTag(cq):''}</span><input data-i="oxLn" data-k="qty" data-n="${i}" inputmode="${cq?'numeric':'decimal'}" value="${esc(it.qty)}"></label><label class="f grow"><span>${cq?'מחיר למארז ₪':'מחיר ליחידה ₪'}</span><input data-i="oxLn" data-k="price" data-n="${i}" inputmode="decimal" value="${esc(it.price)}"></label></div>
 ${p?'':freeH(it,i,br)}${ncH(D,it,i)}${stock}${sel}<button type="button" class="btn g s" data-a="oxLnDel" data-n="${i}">הסר שורה</button></div>`};
/* שורה ידנית (00:18): עלות ליחידה וסניף השורה (רשות; ברירת מחדל = סניף ההזמנה, רק סניפים שמותרים לעובד). לא משנה מלאי */
const freeH=(it,i,br)=>{const B=myBr();return `<div class="row"><label class="f grow"><span>עלות ליחידה ₪ (רשות)</span><input data-i="oxLn" data-k="c" data-n="${i}" inputmode="decimal" value="${esc(it.c==null?'':it.c)}"></label>${B.length>1?`<label class="f grow"><span>סניף השורה</span><select data-i="oxLn" data-k="lb" data-n="${i}"><option value="">כמו ההזמנה</option>${B.filter(b=>b.id!==br).map(b=>`<option value="${esc(b.id)}"${it.lb===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}</select></label>`:''}</div>`};
// "לפי המלאי": מוצע הסניף שיש בו מספיק (קודם הסניף של ההזמנה) – כמו בשרת
function suggest(p,br,qty){if(!hasBr()||!br||srcOf(br)!=='stock')return '';if(av(p,br)>=qty)return '';const c=brs().map(b=>b.id).filter(b=>av(p,b)>=qty);return c.length?c[0]:''}
V.oxNew=()=>{const T='הזמנה חדשה';if(!on())return deny(T);if(!O.P){load();return loading(T)}if(!O.busy&&!O.pMore&&!O.sc&&!OXQ.off()&&Date.now()-(O.at||0)>60000)load(); /* 3.12.2026: מלאי טרי (חשבונית / הכנסת מלאי ממסך אחר) – רענון ברקע בכל פתיחה, לכל היותר פעם בדקה */const D=draft(),B=myBr();
 const brH=B.length>1?`<label class="f"><span>סניף ההזמנה</span><select data-i="oxD" data-k="br" required><option value="">בחר סניף</option>${B.map(b=>`<option value="${esc(b.id)}"${D.br===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}</select></label>`:B.length===1?`<p class="note">סניף: ${esc(B[0].name)}</p>`:'';
 const f=(l,k,t,x)=>`<label class="f"><span>${l}</span><input data-i="oxD" data-k="${k}" type="${t||'text'}" value="${esc(D[k])}" ${x||''}></label>`;
 const hits=D.q?(O.P||[]).filter(p=>p.on!==false&&(String(p.name).includes(D.q)||bcHit(p,D.q.trim()))).slice(0,8):[];
 const tot=D.items.reduce((s,it)=>s+Math.round(pkQ(D,it)*(+it.price||0)*100),0)/100;
 return{t:T,s:'פרטי לקוח ומוצרים',h:`<div class="card">${brH}${f('שם פרטי','fn','text','maxlength="30" autocomplete="off"')}${f('שם משפחה','ln','text','maxlength="30" autocomplete="off"')}${f('טלפון','phone','tel','inputmode="tel" autocomplete="off"')}
 <details><summary class="note" style="min-height:44px;display:flex;align-items:center">ת.ז, כתובת ומייל (רשות)</summary>${f('ת.ז','tz','text','inputmode="numeric" maxlength="9"')}${f('רחוב ומספר','st','text','maxlength="80"')}${f('עיר','city','text','maxlength="40"')}${f('קומה','fl','text','maxlength="10"')}${f('דירה','apt','text','maxlength="10"')}${f('מייל','mail','email','dir="ltr"')}</details>${shipH(D)}</div>
 <div class="sec"><h3>מוצרים</h3></div>
 <label class="f"><span>חיפוש מוצר (שם או ברקוד)</span><input data-i="oxQ" value="${esc(D.q)}" autocomplete="off" id="oxq"></label>
 <div id="oxhits">${hitsH(hits,D)}</div>
 <button type="button" class="btn g s w" data-a="oxFree">＋ שורה חופשית (לא מהמלאי)</button>
 <div id="oxlines">${D.items.map((it,i)=>lineH(it,i,D.br)).join('')}</div>
 ${f('הערה (לא להקליד פרטי אשראי)','note','text','maxlength="300"')}
 <div class="card" style="margin:10px 0"><div class="row" style="justify-content:space-between"><b>סה״כ</b><b class="amt" id="oxtot">${ils(tot)}</b></div><p class="note" style="margin:4px 0 0">הסכום הסופי מחושב בשרת.</p></div>
 <button class="btn w" data-a="oxSave">שמור הזמנה</button><button class="btn g w" style="margin-top:8px" data-a="oxDrop">נקה טופס</button>`}};
/* 2026-11-10: כתובת משלוח נפרדת – להזמנה בלבד (לא משנה את כתובת הלקוח). בכל העסקים */
const SHK=[['st','רחוב ומספר',80],['city','עיר',40],['fl','קומה',10],['apt','דירה',10]];
const shipH=D=>D.ship?`<div class="card" style="margin:8px 0" id="oxship"><div class="row" style="justify-content:space-between;align-items:center"><b>כתובת משלוח נפרדת</b><button type="button" class="btn g s" data-a="oxShipX">הסר</button></div><p class="note" style="margin:0">להזמנה הזו בלבד. כתובת הלקוח לא משתנה.</p>${SHK.map(([k,l,m])=>`<label class="f"><span>${l}</span><input data-i="oxS" data-k="${k}" maxlength="${m}" autocomplete="off" value="${esc(D.ship[k]||'')}"></label>`).join('')}</div>`:'<button type="button" class="btn g s w" data-a="oxShip" style="margin-top:6px">＋ כתובת משלוח נפרדת</button>';
ACT.oxShip=()=>{draft().ship={st:'',city:'',fl:'',apt:''};rerender()};
ACT.oxShipX=()=>{draft().ship=null;rerender()};
INP.oxS=el=>{const D=draft();if(D.ship)D.ship[el.dataset.k]=el.value};
const hitsH=(hits,D)=>hits.map(p=>`<button type="button" class="li" data-a="oxAdd" data-id="${esc(p.id)}"><div class="m"><b>${esc(p.name)}</b><small>${hasBr()&&D.br?'זמין ב'+esc(bn(D.br))+': '+av(p,D.br)+' · ':''}סה״כ זמין: ${hasBr()?avAll(p):av(p,NB)}${costH(p.id)}</small></div><b class="a">${ils(unitP(p,D.br))}</b></button>`).join('')||(D.q?'<p class="note">לא נמצא מוצר. אפשר להוסיף שורה חופשית או מוצר חדש במסך המלאי.</p>':'');
INP.oxD=el=>{const D=draft();D[el.dataset.k]=el.value;if(el.dataset.k==='br'){D.items.forEach(it=>{if(it.pid){const p=prod(it.pid);it.from=suggest(p,D.br,pkQ(D,it))||'';if(it.auto&&p)it.price=String(unitP(p,D.br))}});redrawLines()}};
INP.oxQ=el=>{const D=draft();D.q=el.value;const hits=D.q?(O.P||[]).filter(p=>p.on!==false&&(String(p.name).includes(D.q)||bcHit(p,D.q.trim()))).slice(0,8):[];const h=document.getElementById('oxhits');if(h)h.innerHTML=hitsH(hits,D)};
INP.oxLn=el=>{const D=draft(),it=D.items[+el.dataset.n];if(!it)return;it[el.dataset.k]=el.value;if(el.dataset.k==='price')it.auto=0;if(el.dataset.k==='qty'&&it.chk){delete it.chk;const c=el.closest('.card');if(c){c.style.border='';const n=c.querySelector('[data-oxchkn]');if(n)n.remove()}}if(el.dataset.k==='from'||el.tagName==='SELECT')redrawLines();else totRedraw()};
function totRedraw(){const D=draft(),t=document.getElementById('oxtot');if(t)t.textContent=ils(D.items.reduce((s,it)=>s+Math.round(pkQ(D,it)*(+it.price||0)*100),0)/100)}
function redrawLines(){const D=draft(),l=document.getElementById('oxlines');if(l)l.innerHTML=D.items.map((it,i)=>lineH(it,i,D.br)).join('');totRedraw()}
window.__oxRedraw=()=>{if(O.draft)redrawLines()};
/* 12.11.2026: מצב סיטונאי הוחלף אחרי שהוקלדו כמויות – שורות קרטון עם כמות מסומנות לבדיקה והודעה בולטת. הכמות לא משתנה אוטומטית */
window.__oxWsChg=(D,was)=>{const now=D.wholesale===true;if(was===now||D!==O.draft)return;let hit=0;D.items.forEach(it=>{if(!it.gk&&!it.nc&&ctoOf(it.pid?prod(it.pid):null)&&(+String(it.qty).replace(',','.')||0)>0){it.chk=1;hit++}else delete it.chk});redrawLines();if(hit)toast('שים לב: הכמות במוצרים שנמכרים בקרטון נספרת עכשיו ב'+(now?'קרטונים':'מארזים')+' – בדוק את הכמויות')}; // הלקוח הוחלף (סיטונאי ↔ רגיל) – תגית "קרטון" והסכום מתעדכנים
ACT.oxAdd=el=>{const D=draft(),p=prod(el.dataset.id);if(!p)return;const ex=D.items.find(it=>it.pid===p.id&&!it.gk&&!ncOn(D,it));if(ex)ex.qty=String((+ex.qty||0)+1);else D.items.push({pid:p.id,qty:'1',price:String(unitP(p,D.br)),auto:1,from:suggest(p,D.br,ctx(D,{pid:p.id})||1)});D.q='';rerender()};
ACT.oxFree=()=>{draft().items.push({n:'',qty:'1',price:''});rerender()};
ACT.oxLnDel=el=>{draft().items.splice(+el.dataset.n,1);rerender()};
ACT.oxDrop=()=>ask('לנקות את הטופס?',()=>{O.draft=null;rerender()},'כן, נקה');
const num=v=>{const x=+String(v).replace(',','.');return isFinite(x)?x:NaN};
/* א7: הזמנה מהאתר – המחיר כפי ששולם (גם שלילי בשורות ההנחה/הזיכוי); השרת מוודא שרק הוקטן (siteLines) */
function siteOut(items){return items.map(it=>{const qty=num(it.qty);if(!(qty>0))throw new Error('כמות לא תקינה');const o={qty,price:Number(it.price)};if(it.pid){o.pid=it.pid;if(it.from)o.from=it.from}else o.n=String(it.n||'').trim();return o})}
/* 16.12.2026 (שלב ב'): תצוגת הנחה בשורה – dk 'pct' (lp, dp) / 'cust' (lp). נשלחת רק כשהיא מתאימה למחיר (כמו lineDisc בשרת); אחרת – שורה רגילה */
const dkOf=(it,price)=>{const lp=+it.lp,dp=+it.dp;if(!it||(it.dk!=='pct'&&it.dk!=='cust')||!(lp>price)||!isFinite(lp))return {};if(it.dk==='cust')return{dk:'cust',lp};
 if(!(dp>0&&dp<100)||Math.abs(Math.round(lp*(100-dp))-Math.round(price*100))>1)return {};return{dk:'pct',lp,dp}};
window.__oxDk=dkOf;
function itemsOut(items,ctF,ncF){const out=[];for(const it of items){const cq=ctF?ctF(it):0;let qty=num(it.qty);const price=num(it.price);if(!(qty>0))throw new Error('כמות לא תקינה');if(cq){if(!Number.isInteger(qty))throw new Error((it.n||(prod(it.pid)||{}).name||'פריט')+': כמות קרטונים – מספר שלם');qty*=cq}if(!(price>=0))throw new Error('מחיר לא תקין');
 const o={qty,price};if(it.pid){o.pid=it.pid;if(it.from)o.from=it.from;const nc=ncF?ncF(it):undefined;if(typeof nc==='boolean')o.nc=nc}else{if(!String(it.n||'').trim())throw new Error('חסר שם לשורה חופשית');o.n=String(it.n).trim();const c=String(it.c==null?'':it.c).trim();if(c){const v=num(c);if(!(v>=0))throw new Error('עלות לא תקינה');o.c=v}if(it.lb)o.lb=it.lb;const sp=String(it.sup||'').trim();if(sp)o.sup=sp.slice(0,60)}Object.assign(o,dkOf(it,price));out.push(o)}return out}
ACT.oxSave=async el=>{const D=draft();custJoin(D);let items;try{if(hasBr()&&!D.br)throw new Error('בחר סניף');if(!D.name.trim())throw new Error('חסר שם לקוח');if(!D.phone.trim())throw new Error('חסר טלפון');if(!D.items.length)throw new Error('הוסף לפחות פריט אחד');items=itemsOut(D.items,it=>ctx(D,it),it=>ncOn(D,it))}catch(e){return toast(e.message)}
 if(D.wsC&&D.wsC!==D.custId){D.req=rid();D.wsC=''} // הלקוח הוחלף אחרי טעינת סיטונאי – הטיוטה מקבלת מזהה חדש (השרת קושר סיטונאי ל-reqId)
 const cust={name:D.name,phone:D.phone};if(D.tz)cust.tz=D.tz;CPK.forEach(k=>{const v=String(D[k]||'').trim();if(v)cust[k]=v});if(D.addr&&!CPK.slice(2).some(k=>cust[k]))cust.addr=D.addr;if(D.mail)cust.mail=D.mail;
 const xp=(D.phs||[]).map(v=>String(v||'').trim()).filter(Boolean);if(xp.length)cust.phs=xp;
 if(D.ship){const sp={};SHK.forEach(([k])=>{const v=String(D.ship[k]||'').trim();if(v)sp[k]=v});if(Object.keys(sp).length){if(!sp.st)return toast('כתובת משלוח: חסר רחוב ומספר');cust.ship=sp}}
 O.np={k:D.req,np:D.items.map(it=>!!(it.auto&&it.pid&&!it.gk)),ws:!!(D.custId&&D.wholesale===true)};
 el.disabled=true;try{const r=await fnCall('createOrder',{reqId:D.req,br:hasBr()?D.br:undefined,cust,custId:D.custId||undefined,items,note:D.note||undefined,cell:D.cellOut});O.draft=null;
  toast(r.q?'ההזמנה נשמרה במכשיר – תישלח ותקבל מספר כשיהיה חיבור':`הזמנה #${r.no} נשמרה · ${ils(r.gross!=null?r.gross:r.total)}`);if(r.warn&&r.warn.length)setTimeout(()=>toast('שים לב: אין מספיק מלאי זמין – '+r.warn.map(w=>w.n+(hasBr()?' ב'+bn(w.br):'')).join(', ')),2700);
  await load(true);NAV.pop();{const i=NAV.map(x=>x.v).lastIndexOf('ox');if(i>=0){NAV.length=i+1;render(0)}else go('ox')}return r}catch(e){el.disabled=false;err(e)}}; // מחזיר את ההזמנה שנשמרה (לכרטיס מטופס ההזמנה)

/* ---------- כרטיס הזמנה ---------- */
/* 2.12.2026 (מלאי שמור): בכרטיס ההזמנה – האם המלאי שמור / שוחרר / ירד, ומתי צפויה התפוגה (upd + 7 ימים, כמו rsvDue בשרת). הזמנה ישנה (בלי rv) – כלום */
const rsvH=o=>{if(!o||o.rv!==1)return '';const r=o.rsv||{};let t='';
 if(r.out)t=`הסחורה יצאה – המלאי הפיזי ירד ב-${tm(r.out)}${r.rel?` (השמירה שוחררה קודם לכן ב-${tm(r.rel)})`:''}`;
 else if(r.on)t=`<b>המלאי שמור להזמנה</b> מ-${tm(r.at)}. ${isSiteO(o)?'אם ההזמנה לא תצא עד מועד ההזמנה באתר':'אם ההזמנה לא תתקדם'} – השמירה תשתחרר אוטומטית ב-${tm(Math.max((o.upd||0)+7*864e5,typeof r.due==='number'?r.due:0))}`; /* 8.12.2026 (א6): הזמנה מהאתר – rsv.due (תאריך ההזמנה באתר) כשמאוחר יותר */
 else if(r.rel)t=`<b>המלאי השמור שוחרר</b> ב-${tm(r.rel)} (${isSiteO(o)?'ההזמנה לא יצאה עד מועד ההזמנה באתר':'ההזמנה לא התקדמה 7 ימים'}). כשהסחורה תצא – המלאי הפיזי ירד כרגיל`; /* א7: הזמנה מהאתר – בלי "7 ימים" */
 else if(r.cx)t=`המלאי השמור שוחרר בביטול ההזמנה (${tm(r.cx)})`;
 return t?`<div class="card"><p class="note" style="margin:0">${t}</p></div>`:''};
V.oxOrd=id=>{const T='הזמנה';if(!on())return deny(T);if(!O.L){fill();load();return loading(T)}const o=O.L.find(x=>x.id===id);if(!o)return{t:T,h:'<div class="empty">ההזמנה לא נמצאה</div>'};
 const c=o.cust||{},open=['new','work','wait_pay'].includes(o.status);
 // משוב סבב 2 (החלטות 13–16): לקוח בשוטף – "נשלח" (data-s=out; השרת רושם ממתין לתשלום + shp) במקום "ממתין לתשלום", בלי כפתורי תשלום (רק "סמן שולם").
 // הזמנה שנשלחה (o.shp) – נעולה לעריכה ולא חוזרת ל"בטיפול". לקוח מיידי/פרטי – כמו קודם
 const lk=!!o.shp,trm=!!o.custId&&!!window.__onTerms&&window.__onTerms(o.custId),ot=!lk&&trm,np=lk||trm;
 let nl=NEXT[o.status]||[];if(lk)nl=nl.filter(s=>s!=='work');else if(bizFin(o)&&['new','work','wait_pay'].includes(o.status))nl=nl.filter(s=>s!=='wait_pay'&&s!=='out');else if(ot&&(o.status==='work'||o.status==='wait_pay'))nl=['out'].concat(nl.filter(s=>s!=='wait_pay'));
 const so=isSiteO(o);if(so)nl=SITE_NX[o.status]||[]; /* א7 */
 const pf=o.status==='out'&&!!o.pkf;if(pf)nl=[];
 const bpd=bizFin(o)&&o.status==='paid'&&!o.inv;if(bpd)nl=[]; /* 1.12.2026: הזמנה עסקית שסומנה "שולם" לפני השינוי – חוזרת ל"בטיפול" (מנהל: ביטול "שולם" ← "בטיפול") ומסתיימת ב"טופל" */ // "ממתין למשלוח": במקום "הושלם" – "הגיע" (oxArr), רק למנהל / שליח
 const ce=canEd(o);
 const items=(o.items||[]).map((it,i)=>`<div class="li" style="cursor:default"><div class="m"><b>${esc(it.n)}</b>${it.sup?` <span class="tag">ספק: ${esc(it.sup)}</span>`:''}<small>${it.ct?`${n3(it.qty/it.ct)} × קרטון (${it.ct} מארזים) · ${ils(it.price)} למארז`:`${n3(it.qty)} × ${ils(it.price)}${it.nc?' · ללא קרטון':''}`}${it.dk==='pct'&&typeof it.lp==='number'?` (מחיר ${ils(it.lp)}, הנחה ${it.dp}%)`:it.dk==='cust'&&typeof it.lp==='number'?` (מחיר רגיל ${ils(it.lp)}, הנחת לקוח)`:''}${it.from&&hasBr()?' · מסניף '+esc(bn(it.from)):''}</small>${it.pid&&(o.chk||[]).includes(it.pid)?`<div class="row" style="margin-top:4px"><span class="tag" title="המזכירה זיהתה את המוצר לא בוודאות">לבדיקה</span><button class="btn g" style="min-height:40px" data-a="oxChkOk" data-id="${esc(o.id)}" data-p="${esc(it.pid)}">המוצר נכון – אישור</button></div>`:''}</div><b class="a">${ils(Math.round(it.qty*it.price*100)/100)}</b>${ce&&!(so&&it.adj)?`<button type="button" class="btn s g" style="min-height:44px;flex:none" data-a="oxEd1" data-id="${esc(o.id)}" data-n="${i}" aria-label="עריכת ${esc(it.n)}">עריכה</button>`:''}</div>`).join('');
 const nx=nl.map(s=>`<button class="btn g grow" data-a="oxStat" data-id="${esc(o.id)}" data-s="${s}">${s==='out'&&ot&&o.status!=='paid'?'נשלח':ST[s]}</button>`).join('')+(pf&&(mgr()||wp('dlv'))?`<button class="btn grow" data-a="oxArr" data-id="${esc(o.id)}">הגיע</button>`:'');
 const LNK=`<button class="btn w" data-a="oxPay" data-id="${esc(o.id)}">לתשלום</button><p class="note">נפתח דף הסליקה של העסק. מקלידים שם את פרטי האשראי של הלקוח – הם לא נשמרים באפליקציה.</p>`,TEL=`<a class="btn w" href="tel:${esc(c.phone)}" data-a="oxCall" data-id="${esc(o.id)}" style="display:flex;align-items:center;justify-content:center;text-decoration:none">תשלום בטלפון</a><p class="note">התקשר ללקוח וגבה בטלפון. אחר כך סמן "שולם".</p>`,pk=payKind(); // החלטה 32: שניהם – קישור (או מסגרת) וגם טלפון
 const pay=open&&!bizFin(o)&&!so?(np?'':pk==='phone'?TEL:(afterOn()?authH(o):LNK)+(pk==='both'?TEL:''))+(payGate(o,np)?`<button class="btn g w" disabled data-a="oxPaid" data-id="${esc(o.id)}">סמן שולם</button><p class="note" id="oxpaygate">${pkOld(o)?'ההזמנה השתנתה אחרי הליקוט – יש ללקט מחדש. אחר כך אפשר לרשום תשלום.':'אפשר לרשום תשלום רק אחרי שהליקוט הסתיים.'}</p>`:`<button class="btn g w" data-a="oxPaid" data-id="${esc(o.id)}">סמן שולם</button>`):'';
 const paid=o.paid?`<div class="card"><b>שולם ${ils(o.paid.amt!=null?o.paid.amt:o.total)}</b><p class="note" style="margin:4px 0 0">${(PM.find(x=>x[0]===o.paid.method)||[0,o.paid.method])[1]}${o.paid.last4?' · ****'+esc(o.paid.last4):''}${o.paid.conf?' · אישור '+esc(o.paid.conf):''} · ${tm(o.paid.at)}${o.paid.sup?' · זיכוי אצל '+esc(o.paid.sup.name):''}</p>${mgr()&&(o.status==='paid'||(o.status==='done'&&lk))?`<button class="btn g s" data-a="oxUnpay" data-id="${esc(o.id)}">ביטול "שולם"</button>`:''}</div>`:'';
 const lg=O.log[id];if(lg===undefined){O.log[id]=null;logLoad(id)}
 return{t:o.loc?'הזמנה חדשה':'הזמנה #'+o.no,s:stL(o),h:`<div class="card"><div class="row" style="justify-content:space-between"><span><b>${esc(c.name||'')}</b>${SRCT[o.src]?' '+srcTag(o):''}</span><span class="tag">${stL(o)}</span></div>${lk?`<p class="note" style="margin:4px 0 0">נשלח בתאריך ${new Date(o.shp.at).toLocaleDateString('he-IL')}</p>`:''}
 <p style="margin:6px 0"><a href="tel:${esc(c.phone)}" dir="ltr" data-a="oxCall" data-id="${esc(o.id)}" style="color:var(--acc);display:inline-flex;min-height:44px;align-items:center">${esc(c.phone||'')}</a>${o.calledAt?` <small class="note">· חייגת ${tm(o.calledAt)}</small>`:''}</p>
 ${(c.phs||[]).length?`<p class="note" style="margin:0">טלפון נוסף: ${c.phs.map(p=>`<a href="tel:${esc(p)}" dir="ltr" style="color:var(--acc)">${esc(p)}</a>`).join(', ')}</p>`:''}${c.addr?`<p class="note" style="margin:0">${esc(c.addr)}</p>`:''}${c.ship&&c.ship.addr?`<p style="margin:4px 0 0"><b>משלוח ל:</b> ${esc(c.ship.addr)}</p>`:''}${o.web?`<p style="margin:4px 0 0"><b>${o.web.ship==='ship'?'משלוח':'איסוף עצמי'}</b>${o.web.cid?` · <span class="note">הטלפון שייך ללקוח קיים – לא קושר אוטומטית</span>`:''}</p>`:''}${c.mail?`<p class="note" style="margin:0" dir="ltr">${esc(c.mail)}</p>`:''}${c.tz?`<p class="note" style="margin:0">ת.ז ${esc(c.tz)}</p>`:''}
 <p class="note" style="margin:6px 0 0">${tm(o.at)}${hasBr()&&o.br!==NB?' · סניף '+esc(bn(o.br)):''}${o.byName?' · הזין '+esc((window.NM&&window.NM.byPfx&&window.NM.byPfx(o.byName))||o.byName):''}</p>${o.note?`<p style="margin:6px 0 0">${esc(o.note)}</p>`:''}</div>
 <div class="sec"><h3>פריטים</h3>${ce&&!so?`<button class="btn s g" data-a="oxEdNew" data-id="${esc(o.id)}">＋ הוספת מוצר</button>`:''}</div>${items}
 <div class="card"><div class="row" style="justify-content:space-between"><b>${amtOf(o)!==o.total?'לתשלום':'סה״כ'}</b><b class="amt">${ils(amtOf(o))}</b></div>${ce?'':'<p class="note" style="margin:4px 0 0">הסכום נעול.</p>'}</div>${rsvH(o)}${profH(o)}
 ${so?`<div class="card" id="oxsite"><b>הזמנה מהאתר${o.site&&o.site.no?' '+esc(o.site.no):''}</b><p class="note" style="margin:4px 0 0">${o.site&&o.site.ship==='pick'?'איסוף עצמי':'משלוח'}. הלקוח שילם באתר. התשלום, החשבונית והמיילים ללקוח – באתר. "בטיפול", סיום הליקוט, "יצא" ו"הושלם" מתעדכנים באתר אוטומטית, ובסיום הליקוט האתר מחייב לפי מה שיש בפועל.${o.pk&&o.pk.st==='ok'?' <b>הליקוט הסתיים – אי אפשר לשנות פריטים.</b>':''}</p></div>`:''}
 ${o.status==='cancel'?`<div class="card"><b>בוטלה</b><p class="note" style="margin:4px 0 0">${esc(o.cancel&&o.cancel.reason||'')}</p></div>`:''}
 ${paid}${pay?`<div class="sec"><h3>תשלום</h3></div>${pay}`:''}
 ${nx?`<div class="sec"><h3>שינוי סטטוס</h3></div><div class="row">${nx}</div>`:''}${bpd?`<p class="note" id="oxbpd">לקוח עסקי: התשלום נרשם מכרטיס הלקוח, ואת ההזמנה מסיימים ב"טופל". ${mgr()?'לחצו "ביטול \"שולם\"" ואחר כך "בטיפול".':'מנהל מחזיר אותה ל"בטיפול".'}</p>`:''}
 ${(!lk||mgr())&&(!so||mgr())&&!o.inv&&o.status!=='done'&&o.status!=='cancel'&&(o.status!=='paid'||mgr())?`<button class="btn g w" style="margin-top:14px" data-a="oxCancel" data-id="${esc(o.id)}">ביטול הזמנה</button>`:''}
 <div class="sec"><h3>היסטוריה</h3></div>${lg?lg.map(x=>`<div class="note" style="padding:6px 0;border-bottom:1px solid var(--line)">${tm(x.t)} · ${esc(LOGW[x.act]||x.act)}${x.note?' · '+esc(x.note):''}</div>`).join('')||'<p class="note">אין</p>':'<p class="note">טוען…</p>'}`}};
const LOGW={rsvwarn:'התראה: המלאי השמור ישתחרר מחר',rsvexp:'המלאי השמור שוחרר (פג תוקף)',create:'נוצרה',edit:'נערכה',status:'סטטוס',ship:'נשלח',paid:'סומן שולם',unpay:'בוטל "שולם"',cancel:'בוטלה',called:'חייגו ללקוח',payOpen:'נפתח דף התשלום',paySend:'נשלח קישור תשלום ללקוח',auth:'המסגרת אושרה',pick:'ליקוט',pickok:'הלקוח אישר את השינויים',pickforce:'מנהל עקף אישור לקוח',pickfin:'טופל – ממתין למשלוח',arrived:'הגיע',chk:'שורה "לבדיקה" אושרה',wa:'הודעת ווטסאפ ללקוח'}; // pick* – ord-pick.js (משוב סבב 3)
async function logLoad(id){if(((O.L||[]).find(x=>x.id===id)||{}).loc){O.log[id]=[];return}try{const r=await fsx('/ord/'+id+'/log?pageSize=100');O.log[id]=((r&&r.documents)||[]).map(dec).sort((a,b)=>b.t-a.t)}catch(e){O.log[id]=[]}if(cur().v==='oxOrd'&&!typing())rerender()}
async function after(id){O.log[id]=undefined;await load(true)}
ACT.oxStat=async el=>{el.disabled=true;try{const r=await fnCall('setOrderStatus',{id:el.dataset.id,status:el.dataset.s});toast(r&&r.q?'נשמר במכשיר – יישלח כשיהיה חיבור':'הסטטוס עודכן');await after(el.dataset.id)}catch(e){el.disabled=false;err(e)}};
ACT.oxArr=el=>{const id=el.dataset.id;ask('ההזמנה הגיעה ללקוח? ההזמנה תיסגר.',async()=>{try{await fnCall('orderArrived',{id});toast('נרשם: הגיע. ההזמנה נסגרה');await after(id)}catch(e){err(e)}},'כן, הגיע')};
ACT.oxCall=el=>{fnCall('markOrderCalled',{id:el.dataset.id}).then(()=>after(el.dataset.id)).catch(()=>{})/* החיוג עצמו – הקישור tel: */};
/* 12.11.2026: באפליקציה (תוסף PayBrowser) – דף הסליקה נפתח בתוך האפליקציה וממלא לבד את פרטי הכניסה (אם מנהל־העל הגדיר). קוד SMS – ידני.
   פרטי הכניסה רק עוברים מהשרת לתוסף: לא נשמרים, לא נרשמים ולא מוצגים. שרת ישן (בלי auto) – פתיחה רגילה. במחשב – כמו קודם */
ACT.oxPay=async el=>{el.disabled=true;const PB=window.Capacitor&&Capacitor.Plugins&&Capacitor.Plugins.PayBrowser;
 try{let r;try{r=await fnCall('getPayLink',Object.assign({id:el.dataset.id},PB?{auto:true}:{}))}catch(e){if(!PB||!['bad-field','bad-auto'].includes(e.reason))throw e;r=await fnCall('getPayLink',{id:el.dataset.id})}
  const u=String(r&&r.link||'');if(!/^https:\/\//.test(u)){if(r)r.auto=null;throw new Error('קישור התשלום לא תקין')}
  if(PB){const a=r.auto||{};const p=PB.open({url:u,user:String(a.user||''),pass:String(a.pass||'')});r.auto=null;await p}else window.open(u,'_system');
  O.log[el.dataset.id]=undefined;setTimeout(rerender,600)}catch(e){err(e)}finally{el.disabled=false}};
ACT.oxPaid=el=>{const id=el.dataset.id,o=(O.L||[]).find(x=>x.id===id);if(!o)return;if(el.disabled)return;
 dlg(`<h3>סימון שולם · ${ils(amtOf(o))}</h3><form data-f="oxPaidF"><input type="hidden" name="id" value="${esc(id)}"><label class="f"><span>אמצעי תשלום</span><select name="method" required>${PM.filter(([k])=>!(k==='link'&&afterOn())).map(([k,l])=>`<option value="${k}"${k===(payMode()==='link'&&!afterOn()?'link':'phone')?' selected':''}>${l}</option>`).join('')}</select></label>
 <label class="f"><span>4 ספרות אחרונות של הכרטיס (רשות)</span><input name="last4" inputmode="numeric" maxlength="4" pattern="\\d{4}" autocomplete="off"></label><label class="f"><span>מספר אישור (רשות)</span><input name="conf" maxlength="20" autocomplete="off" dir="ltr"></label>
 <p class="note">לא מקלידים כאן מספר כרטיס מלא, תוקף או קוד – זה נדחה.</p><div class="row"><button class="btn grow">שולם</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.oxPaidF=async f=>{const x=fd(f),b=f.querySelector('button');if(x.last4&&!/^\d{4}$/.test(x.last4))return toast('4 ספרות בדיוק');b.disabled=true;
 try{const r=await fnCall('markOrderPaid',{id:x.id,method:x.method,last4:x.last4||undefined,conf:x.conf||undefined});closeDlg();if(r&&r.q){toast('נשמר במכשיר – התשלום יירשם לבד כשיהיה חיבור');return rerender()}toast('סומן שולם');await after(x.id);paidProf(x.id)}catch(e){b.disabled=false;err(e)}};
/* ---------- החלטה 32 (חלק א): חיוב אחרי ליקוט – מסגרת ("שלח קישור ללקוח" / "אמלא בשיחה" → "המסגרת אושרה"), ובסוף הליקוט "חויב" ----------
   המסגרת = סכום ההזמנה × (1+מרווח), מעוגלת לשקל למעלה (ArCalc.frameOf). העובד מקליד אותה באתר הסליקה כעסקת מסגרת/אישור בלבד.
   "חויב" רק כשהליקוט הסתיים (pk.st 'ok') והסכום הסופי בתוך המסגרת; השרת אוכף (markOrderPaid {method:'link', amt}). לקוח בשוטף – לא מגיע לכאן (np) */
const agr=x=>Math.round(x*100);
/* תיקון סבב 1 (ליקוי 2): חותמת סיום הליקוט (pk.fin) – אותו חישוב כמו pickKey בשרת (orders.js). שונה → "חויב" חסום עד ליקוט מחדש. הזמנה בלי fin – כמו קודם */
const pkKey=items=>JSON.stringify((Array.isArray(items)?items:[]).map(x=>[String(x&&x.n||'').slice(0,80),x?x.qty:null,x?x.price:null,x&&x.pid||'']));
const pkOld=o=>{const f=o.pk&&o.pk.fin;return !!(f&&typeof f==='object'&&(f.k!==pkKey(o.items)||agr(+f.due||0)!==agr(amtOf(o))))};
/* החלטה 36: עסק עם "חיוב אחרי ליקוט" – "סמן שולם" (כל אמצעי) מושבת עד שהליקוט הסתיים ולא השתנה מאז. לקוח בשוטף (np) ועסק בלי after – כמו קודם. השרת אוכף (pay-pick / pick-old) */
const payGate=(o,np)=>afterOn()&&!np&&(!(o.pk&&o.pk.st==='ok')||pkOld(o));
const AV={};let AM=null; // AV – איך העובד בחר (קישור/שיחה) לכל הזמנה; AM – ההודעה עם הקישור, בזיכרון בלבד עד סגירת החלון
function authH(o){const A=amtOf(o),au=o.auth&&typeof o.auth.amt==='number'?o.auth:null,id=esc(o.id),fr=frOf(A);
 if(!au||agr(A)>agr(au.amt))return `<div class="card" id="oxauth">${au?`<p style="margin:0 0 6px;color:var(--bad)"><b>הסכום חורג מהמסגרת (${ils(au.amt)})</b> – יש לשלוח ללקוח קישור חדש</p>`:''}<p class="note" style="margin:0 0 6px">חיוב אחרי ליקוט: קודם מאשרים מסגרת (אישור בלבד, בלי חיוב). החיוב – בסוף הליקוט, לפי מה שיש בפועל.</p>
  <div class="row" style="justify-content:space-between"><b>מסגרת לאישור</b><b class="amt" id="oxfr">${ils(fr)}</b></div><small class="note" style="display:block;margin:2px 0 8px">סכום ההזמנה ${ils(A)} + מרווח <bdi>${mgP()}%</bdi>. באתר הסליקה מקלידים את הסכום הזה כעסקת מסגרת / אישור בלבד.</small>
  <div class="row" style="gap:8px"><button class="btn grow" data-a="oxAuthSend" data-id="${id}">שלח קישור ללקוח</button><button class="btn g grow" data-a="oxAuthCall" data-id="${id}">אמלא בשיחה</button></div>
  <button class="btn g w" style="margin-top:8px" data-a="oxAuthOk" data-id="${id}">המסגרת אושרה</button>${payCfg().chg==='auto'?'<p class="note" style="margin:6px 0 0">חיוב אוטומטי דורש חיבור לחברת הסליקה – בינתיים ידני.</p>':''}</div>`;
 const inf=[au.last4?'****'+esc(au.last4):'',au.via==='link'?'קישור ללקוח':'בשיחה',tm(au.at)].filter(Boolean).join(' · ');
 if(!(o.pk&&o.pk.st==='ok'))return `<div class="card" id="oxauth"><b>מסגרת אושרה: ${ils(au.amt)}</b><p class="note" style="margin:4px 0 0">${inf}. החיוב – בסוף הליקוט, לפי הסכום הסופי.</p></div>`;
 if(pkOld(o))return `<div class="card" id="oxauth" style="border-color:var(--acc)"><p style="margin:0 0 6px;color:var(--bad)"><b>ההזמנה השתנתה אחרי הליקוט – יש ללקט מחדש</b></p><p class="note" style="margin:0 0 6px">מסגרת אושרה: ${ils(au.amt)} · ${inf}. "חויב" יופיע אחרי ליקוט מחדש.</p><button type="button" class="btn w" data-a="oxPkGo" data-id="${id}" data-v="oxPick" data-arg="${id}">ליקוט מחדש</button></div>`;
 return `<div class="card" id="oxauth" style="border-color:var(--acc)"><div class="row" style="justify-content:space-between"><span>סכום סופי</span><b class="amt">${ils(A)}</b></div><div class="row" style="justify-content:space-between"><span>מסגרת שאושרה</span><b>${ils(au.amt)}</b></div><small class="note">${inf}</small>
  <p style="margin:8px 0 6px"><b>לחייב ${ils(A)} באתר הסליקה</b> (בתוך המסגרת שאושרה).</p><button class="btn g w" data-a="oxPay" data-id="${id}">פתיחת אתר הסליקה</button><button class="btn w" style="margin-top:8px" data-a="oxCharged" data-id="${id}">חויב ${ils(A)}</button></div>`}
const intl=p=>{const d=String(p||'').replace(/\D/g,'');return /^0\d{8,9}$/.test(d)?'972'+d.slice(1):d};
ACT.oxAuthCall=el=>{AV[el.dataset.id]='call';return ACT.oxPay(el)};
ACT.oxAuthSend=async el=>{const id=el.dataset.id,o=(O.L||[]).find(x=>x.id===id);if(!o)return;el.disabled=true;
 try{let r;try{r=await fnCall('getPayLink',{id,send:true})}catch(e){if(e.reason!=='bad-field')throw e;r=await fnCall('getPayLink',{id})} // שרת ישן – בלי send
  const u=String(r&&r.link||'');if(!/^https:\/\//.test(u))throw new Error('קישור התשלום לא תקין');
  const fr=r&&typeof r.fr==='number'?r.fr:frOf(amtOf(o)),c=o.cust||{};AV[id]='link';
  AM={ph:String(c.phone||''),t:`שלום ${String(c.name||'').trim()}, לאישור הזמנה מספר ${o.no}: נא לאשר בקישור מסגרת אשראי עד ${ils(fr)} (אישור בלבד, בלי חיוב). החיוב הסופי יהיה לפי מה שיסופק בפועל, אחרי הכנת ההזמנה.\n${u}`};
  dlg(`<h3>שליחת קישור ללקוח</h3><p class="note">מסגרת: <b>${ils(fr)}</b>. ההודעה נפתחת באפליקציה שבוחרים, עם הסכום ועם הקישור. אחרי שהלקוח אישר – "המסגרת אושרה".</p>
   <div class="row" style="gap:8px"><button type="button" class="btn grow" data-a="oxAmGo" data-k="wa">ווטסאפ</button><button type="button" class="btn g grow" data-a="oxAmGo" data-k="sms">SMS</button><button type="button" class="btn g grow" data-a="oxAmGo" data-k="sh">שיתוף</button></div>
   <button type="button" class="btn g w" style="margin-top:8px" data-a="oxAmX">סגירה</button>`);
  O.log[id]=undefined}catch(e){err(e)}finally{el.disabled=false}};
ACT.oxAmGo=async el=>{if(!AM)return closeDlg();const k=el.dataset.k,t=AM.t,p=AM.ph;AM=null;closeDlg();
 if(k==='wa')window.open('https://wa.me/'+intl(p)+'?text='+encodeURIComponent(t),'_system');
 else if(k==='sms')window.open('sms:'+p.replace(/[^\d+]/g,'')+'?body='+encodeURIComponent(t),'_system');
 else{const C=window.Capacitor;if(typeof isNat==='function'&&isNat()&&C.Plugins.Share){try{await C.Plugins.Share.share({text:t,dialogTitle:'שליחת הקישור ללקוח'})}catch(e){if(!/cancel/i.test(String(e&&e.message)))toast('השיתוף נכשל')}setTimeout(rerender,600);return}
  try{if(navigator.share)await navigator.share({text:t});else{await navigator.clipboard.writeText(t);toast('ההודעה הועתקה – הדביקו אותה ללקוח')}}catch(e){if(!(e&&e.name==='AbortError')){try{await navigator.clipboard.writeText(t);toast('ההודעה הועתקה – הדביקו אותה ללקוח')}catch(x){toast('השיתוף נכשל')}}}}
 setTimeout(rerender,600)};
ACT.oxAmX=()=>{AM=null;closeDlg()};
ACT.oxAuthOk=el=>{const id=el.dataset.id,o=(O.L||[]).find(x=>x.id===id);if(!o)return;const v=AV[id]||'call';
 dlg(`<h3>המסגרת אושרה</h3><form data-f="oxAuthF"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="amt" value="${frOf(amtOf(o))}"><div class="row" style="justify-content:space-between;margin:0 0 4px"><span>מסגרת שאושרה</span><b class="amt" id="oxauthfr">${ils(frOf(amtOf(o)))}</b></div><p class="note" style="margin:0 0 8px">מחושבת לבד: סכום ההזמנה ${ils(amtOf(o))} + מרווח <bdi>${mgP()}%</bdi>.</p>
 <label class="f"><span>איך אושרה</span><select name="via"><option value="link"${v==='link'?' selected':''}>הלקוח מילא בקישור</option><option value="call"${v==='call'?' selected':''}>מילאתי בשיחה</option></select></label>
 <label class="f"><span>4 ספרות אחרונות של הכרטיס (רשות)</span><input name="last4" inputmode="numeric" maxlength="4" pattern="\\d{4}" autocomplete="off"></label>
 <p class="note">לא מקלידים כאן מספר כרטיס מלא, תוקף או קוד – זה נדחה.</p><div class="row"><button class="btn grow">אישור</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
/* החלטה 35: אין שדה סכום – נשלחת המסגרת שהוצגה (המחושבת). השרת מחשב בעצמו; אם ההזמנה השתנתה בינתיים – auth-amt, וההזמנה נטענת מחדש */
FRM.oxAuthF=async f=>{const x=fd(f),a=num(x.amt),b=f.querySelector('button');if(!(a>0))return toast('סכום לא תקין');if(x.last4&&!/^\d{4}$/.test(x.last4))return toast('4 ספרות בדיוק');b.disabled=true;
 try{await fnCall('orderAuth',{id:x.id,amt:Math.round(a*100)/100,via:x.via==='link'?'link':'call',last4:x.last4||undefined});closeDlg();toast('נרשם: המסגרת אושרה');await after(x.id)}catch(e){b.disabled=false;err(e);if(e&&e.reason==='auth-amt'){closeDlg();await after(x.id)}}};
ACT.oxCharged=el=>{const id=el.dataset.id,o=(O.L||[]).find(x=>x.id===id);if(!o)return;const A=amtOf(o);
 ask(`לסמן שחויב ${ils(A)} באתר הסליקה?`,async()=>{try{const r=await fnCall('markOrderPaid',{id,method:'link',amt:A});toast('נרשם: חויב '+ils(A)+(r&&r.ar&&r.ar.no?' · מסמך #'+r.ar.no:''));await after(id);paidProf(id)}catch(e){err(e);if(e&&e.reason==='pick-old')await after(id)}},'כן, חויב')};
const reasonDlg=(ttl,fn,ok,ex)=>{dlg(`<h3>${esc(ttl)}</h3><form data-f="oxWhy"><label class="f"><span>סיבה (חובה)</span><input name="r" required maxlength="200"></label>${ex||''}<div class="row"><button class="btn r grow">${ok}</button><button type="button" class="btn g grow" data-a="closeDlg">חזרה</button></div></form>`);O.why=fn};
FRM.oxWhy=async f=>{const r=fd(f).r.trim();if(!r)return;const b=f.querySelector('button');b.disabled=true;try{await O.why(r,f);closeDlg()}catch(e){b.disabled=false;err(e)}};
const cxQ=q=>q.del?'ההזמנה נמחקה מהמכשיר (היא עוד לא נשלחה)':'הביטול נשמר במכשיר – יישלח כשיהיה חיבור';
ACT.oxCancel=el=>{const id=el.dataset.id,o=(O.L||[]).find(x=>x.id===id);
 // החלטה 21: הזמנה שנשלחה (מנהל בלבד) – המלאי חוזר רק אם מסמנים "החזרה למלאי" (כבוי כברירת מחדל). הזמנה שלא נשלחה – כמו קודם
 if(o&&o.shp)return reasonDlg('לבטל הזמנה שכבר נשלחה?',async(r,f)=>{const rs=!!(f&&f.querySelector('input[name=rs]:checked'));const q=await fnCall('cancelOrder',{id,reason:r,restock:rs});toast(q&&q.q?cxQ(q):rs?'ההזמנה בוטלה והמלאי הוחזר':'ההזמנה בוטלה (המלאי לא הוחזר)');await after(id)},'בטל הזמנה',
  '<label class="row" style="gap:8px;align-items:center;min-height:44px;margin:4px 0 10px"><input type="checkbox" name="rs" id="oxrs"> <span>החזרה למלאי</span></label><p class="note" style="margin:0 0 10px">הסחורה כבר יצאה. סמנו רק אם היא חזרה בפועל.</p>');
 reasonDlg('לבטל את ההזמנה? המלאי יחזור.',async r=>{const q=await fnCall('cancelOrder',{id,reason:r});toast(q&&q.q?cxQ(q):'ההזמנה בוטלה');if(q&&q.del){NAV.pop();return render(0)}await after(id)},'בטל הזמנה')};
ACT.oxUnpay=el=>{const id=el.dataset.id;reasonDlg('לבטל את סימון "שולם"? ההזמנה תחזור ל"ממתין לתשלום".',async r=>{await fnCall('unpayOrder',{id,reason:r});toast('"שולם" בוטל');await after(id)},'בטל "שולם"')};
// 21.12.2026: עריכה – קרטון / ללא קרטון בשורות של לקוח סיטונאי. שורה מלפני השינוי (בלי ct ובלי nc) – נערכת במארזים, המחיר שלה לא משתנה
const edCt=(o,it)=>o&&o.custId&&o.vm==='ex'&&it.pid&&!it.adj&&!isSiteO(o)?ctoOf(prod(it.pid)):0;
const edLoose=(o,it)=>!it.ct&&!(o.cell&&it.qty===1)&&edCt(o,it)>0&&!Number.isInteger(it.qty/edCt(o,it))/* מארז בודד בהזמנת ניוד = מתנה */;
// מחיר סיטונאי של המוצר – לפני שמציגים מחיר לקרטון. בלי אינטרנט: המחיר משוער (np) והשרת קובע בשליחה
const edWp=async p=>{const E=O.ed,o=E&&E.o,b=window.__obBiz;if(!o||!b||!b.wpFor)return true;try{await b.wpFor(o,p);return true}catch(e){if(e&&(e.reason==='not-wholesale'||e.offline))return true;/* הלקוח כבר לא סיטונאי / בלי חיבור */toast('מחיר הלקוח לא נטען – לא בוצע שינוי. לנסות שוב.');return false}};
const ed1Keep=()=>{const f=document.querySelector('form[data-f="oxEd1F"]'),E=O.ed,it=f&&E&&E.items[E.i];if(!it)return;const x=fd(f);it.qty=x.q;if(!E.site)it.price=x.p}; // מה שהוקלד – לפני ציור מחדש
ACT.oxEdCt=async el=>{const E=O.ed,it=E&&E.items[+el.dataset.n],nc=el.dataset.v==='nc';if(!it||it.nc===nc)return;const p=prod(it.pid),c=edCt(E.o,it);if(!p||!c)return;if(!await edWp(p.id))return;/* גם ל"ללא קרטון": מחיר קבוע של הלקוח */if(O.ed!==E||it.nc===nc||!document.querySelector('form[data-f="oxEd1F"]'))return;ed1Keep();
 it.nc=nc;it.ct=nc?0:c;it.dk='';delete it.lp;delete it.dp;it.price=it.p0=String(edPrice(p,nc));it.np=1;dlg(ed1H());toast('לבדוק את הכמות – עכשיו '+(nc?'במארזים':'בקרטונים'))};
/* 22.12.2026 (בקשת בעל העסק): עריכה לכל מוצר בנפרד (oxEd1 – כפתור בכל שורה) ו"הוספת מוצר" (oxEdNew) במקום חלון אחד לכל המוצרים.
   לשרת נשלחת תמיד הרשימה המלאה (updateOrder), עם ver – ההזמנה כפי שמוצגת. np = מחיר שעוד לא נקבע (הוספה בלי חיבור) – השרת קובע */
const edOf=o=>({id:o.id,site:isSiteO(o),br:o.br,o,q:'',items:(o.items||[]).map(it=>{const c=edCt(o,it);return !it.ct&&it.nc!==true&&c&&Number.isInteger(it.qty/c)?Object.assign({},it,{ct:c}):it}/* שורה ישנה של קרטונים שלמים – נערכת בקרטונים, כמו שהשרת שומר */).map(it=>({pid:it.pid,n:it.n,qty:String(it.ct?n3(it.qty/it.ct):it.qty),price:String(it.price),p0:String(it.price),from:it.from||'',c:it.c,lb:it.lb,ct:it.ct||0,nc:it.nc===true||edLoose(o,it),adj:it.adj||'',sup:it.sup||'',dk:it.dk||'',lp:it.lp,dp:it.dp,np:it.np||0}))}); // א7: הזמנה מהאתר – המחיר נעול, שורות ההתאמה (adj) נעולות // שורת קרטונים (ct) – עורכים בקרטונים
ACT.oxEd1=el=>{const o=(O.L||[]).find(x=>x.id===el.dataset.id);if(!o||!canEd(o))return;const i=+el.dataset.n,E=edOf(o);if(!E.items[i]||(E.site&&E.items[i].adj))return;O.ed=E;E.i=i;dlg(ed1H())};
const ed1H=()=>{const E=O.ed,it=E.items[E.i];return `<h3>${it.add?'הוספת מוצר':'עריכת מוצר'}</h3><p style="margin:0 0 8px;overflow-wrap:anywhere"><b>${esc(it.n||'פריט')}</b></p>${it.dup?'<p class="note" style="margin:0 0 8px">המוצר כבר בהזמנה – הכמות הוגדלה באחד.</p>':''}<form data-f="oxEd1F"><div class="row"><label class="f grow"><span>כמות${it.ct?ctTag(it.ct):''}</span><input name="q" inputmode="decimal" autocomplete="off" value="${esc(it.qty)}"></label><label class="f grow"><span>${it.ct?'מחיר למארז ₪':'מחיר ₪'}</span><input name="p" inputmode="decimal" autocomplete="off" value="${esc(it.price)}"${E.site?' readonly':''}></label></div>${edCt(E.o,it)&&(it.ct||it.nc)?ncBtns('oxEdCt',E.i,edCt(E.o,it),it.nc):''}<p class="note">${E.site?'הזמנה מהאתר: המחירים נקבעו באתר. אפשר רק להקטין כמות או להסיר מוצר (חוסר).':'שינוי מחיר נרשם בהיסטוריה. המלאי מתעדכן לפי ההפרש.'}</p><div class="row"><button class="btn grow">שמור</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div>${it.add?'':'<button type="button" class="btn g w" style="margin-top:8px;color:var(--bad)" data-a="oxEd1X">הסרת המוצר מההזמנה</button>'}</form>`};
/* 17.12.2026 (בקשת בעל העסק): הוספת מוצר בעריכה. מחיר – כמו בהזמנה חדשה (מחיר הלקוח/הסניף; המחיר הסופי, המינימום והמבצעים – בשרת). לקוח סיטונאי – בקרטונים, עם בחירה "ללא קרטון" */
ACT.oxEdNew=el=>{const o=(O.L||[]).find(x=>x.id===el.dataset.id);if(!o||!canEd(o)||isSiteO(o))return;O.ed=edOf(o);dlg(`<h3>הוספת מוצר</h3><label class="f"><span>שם או ברקוד</span><input data-i="oxEdQ" value="" autocomplete="off"></label><div id="oxedh"></div><button type="button" class="btn g w" style="margin-top:8px" data-a="closeDlg">ביטול</button>`);const q=document.querySelector('#dlg input[data-i="oxEdQ"]');if(q)q.focus()};
const edHits=t=>{t=String(t||'').trim();if(!t)return'';/* 22.12.2026: אותו חיפוש חכם של "הזמנה חדשה" */let H=null;try{const o=O.ed.o;if(window.__osHits)H=window.__osHits({custId:o.custId||'',br:o.br,wholesale:o.vm==='ex'},t).map(r=>r.p)}catch(e){}if(!H)H=(O.P||[]).filter(p=>p.on!==false&&(String(p.name).includes(t)||bcHit(p,t))).slice(0,8);return H.length?H.map(p=>`<button type="button" class="li" data-a="oxEdAdd" data-p="${esc(p.id)}"><div class="m"><b>${esc(p.name)}</b></div><b class="a">${ils(edPrice(p))}</b></button>`).join(''):'<p class="note">לא נמצא מוצר.</p>'};
const edPrice=(p,nc)=>{const E=O.ed,o=E.o||{};try{const b=window.__obBiz;if(b&&b.defOf)return b.defOf({custId:o.custId||'',br:o.br,wholesale:o.vm==='ex'},p.id,false,!!nc)}catch(e){}return unitP(p,o.br)};
INP.oxEdQ=el=>{if(!O.ed)return;O.ed.q=el.value;const h=document.getElementById('oxedh');if(h)h.innerHTML=edHits(el.value)};
ACT.oxEdAdd=async el=>{const E=O.ed,p=prod(el.dataset.p);if(!E||!p)return;const o=E.o||{},ct=o.custId&&o.vm==='ex'?ctoOf(p):0;if(o.custId&&o.vm==='ex'&&(!await edWp(p.id)||O.ed!==E||!document.getElementById('oxedh')))return;
 const k=E.items.findIndex(it=>it.pid===p.id&&!it.adj&&!it.nc&&(it.ct||0)===ct);if(k>=0){const x=E.items[k];x.qty=String(n3((num(x.qty)||0)+1));x.dup=1;E.i=k}else{const pr=String(edPrice(p));E.items.push({pid:p.id,n:p.name,qty:'1',price:pr,p0:pr,from:'',ct,nc:false,adj:'',sup:'',dk:'',add:1,np:1});E.i=E.items.length-1}
 dlg(ed1H())};
ACT.oxEd1X=()=>{const E=O.ed,it=E&&E.items[E.i];if(!it)return;if(E.items.filter(x=>!(E.site&&x.adj)).length<2)return toast('זה המוצר היחיד בהזמנה. לביטול – "ביטול הזמנה".');ask(`להסיר את "${it.n||'המוצר'}" מההזמנה?`,()=>edSend(E,E.items.filter(x=>x!==it)),'כן, הסר')};
FRM.oxEd1F=f=>{const x=fd(f),E=O.ed,it=E&&E.items[E.i];if(!it)return;const L=E.items.map(y=>y===it?Object.assign({},y,{qty:x.q},E.site?{}:{price:x.p}):y);return edSend(E,L,f.querySelector('button'))};
async function edSend(E,L,b){let items;try{items=E.site?siteOut(L):itemsOut(L,it=>it.ct||0,it=>edCt(E.o,it)&&(it.ct||it.nc)?!!it.nc:undefined)}catch(e){return toast(e.message)}
 O.np={k:E.id,np:L.map(it=>!!it.np&&it.price===it.p0)};if(b)b.disabled=true;
 const go1=ver=>fnCall('updateOrder',Object.assign({id:E.id,items},typeof ver==='number'?{ver}:{}));const key=o=>JSON.stringify((o&&o.items||[]).map(y=>[y.pid||y.n,y.qty,y.price,y.nc===true]));
 try{let r;try{r=await go1(E.o.upd)}catch(e){if(!e||e.reason!=='stale')throw e;/* ההזמנה עודכנה מאז שנטענה: הפריטים לא השתנו (למשל רק סטטוס) – שולחים שוב; השתנו – לא דורסים */
   const was=key(E.o);await load(true);const n=(O.L||[]).find(y=>y.id===E.id);if(!n||!canEd(n)||key(n)!==was){closeDlg();rerender();return toast('ההזמנה השתנתה בינתיים ונטענה מחדש – בדקו ושנו שוב')}r=await go1(n.upd)}
  closeDlg();toast((r.q?'נשמר במכשיר – יישלח כשיהיה חיבור · ':'נשמר · ')+ils(r.gross!=null?r.gross:r.total));if(r.warn&&r.warn.length)setTimeout(()=>toast('אין מספיק מלאי זמין: '+r.warn.map(w=>w.n).join(', ')),2700);await after(E.id);if(r.q)rerender()}catch(e){if(b)b.disabled=false;err(e)}}

/* ---------- מלאי ---------- */
let SBR='';
/* 22.12.2026: הסתרה – מוצר מוסתר (on:false, אותו שדה של "לא זמין להזמנה") לא מוצג במלאי ולא בהזמנות, רק במסך "מלאי לא פעיל" (V.oxIna).
   חוזר לבד כשהוא נכנס בתמחור חשבוניות או בהכנסת מלאי (pricing.js piFinish, orders.js stockIn), או ביד – "החזרה למלאי" */
V.oxIna=()=>stockV(1);
V.oxStock=()=>stockV(0);
const inaN=()=>(O.P||[]).filter(p=>p.on===false).length;
const stockV=ina=>{O.ina=ina;const T=ina?'מלאי לא פעיל':'מלאי';if(!on())return deny(T);if(!O.P){if(!O.L)fill();load();return loading(T)}const B=myBr();if(hasBr()&&!SBR&&B.length)SBR=B[0].id;const br=hasBr()?SBR:NB;
 const bc=B.length>1?`<div class="chips scroll-x nw" role="group" aria-label="סניף" style="margin:8px 0">${B.map(b=>`<button class="chip ${SBR===b.id?'on':''}" data-a="oxSBr" data-id="${esc(b.id)}" aria-pressed="${SBR===b.id}">${esc(b.name)}</button>`).join('')}</div>`:B.length===1?`<p class="note">סניף: ${esc(B[0].name)}</p>`:'';
 const L=stockL();
 return{t:T,s:hasBr()?bn(br):'כמויות במלאי',h:`${ina?'<p class="note" style="margin-top:0">המוצרים כאן לא מוצגים במלאי הרגיל ולא קופצים בהזמנות. מוצר חוזר למלאי לבד כשהוא נכנס בתמחור חשבוניות.</p>':`<div class="row" style="margin-bottom:8px"><button class="btn grow" data-a="oxIn">הכנסת מלאי</button><button class="btn g grow" data-a="oxNewP">מוצר חדש</button></div><button class="btn g s w" style="margin-bottom:8px;min-height:44px" data-a="go" data-v="piQ">📷 תמונות למוצרים</button><button class="btn g s w" style="margin-bottom:8px;min-height:44px" data-a="go" data-v="oxIna">מלאי לא פעיל (${inaN()})</button>`}${sumH(br)}${catBar()}${bc}
 ${(O.P||[]).some(p=>p.dn&&(p.on===false)===!!ina)||O.dnF?`<div class="chips" style="margin:8px 0"><button class="chip${O.dnF?' on':''}" data-a="oxDnF" aria-pressed="${!!O.dnF}">שם כפול – לבדוק (${(O.P||[]).filter(p=>p.dn&&(p.on===false)===!!ina).length})</button></div>`:''}
 <label class="f"><span>חיפוש (שם או ברקוד)</span><input data-i="oxSQ" value="${esc(O.sq||'')}" autocomplete="off"></label>
 <div id="oxpl">${plH(L,br)}</div><button class="btn g s w" style="margin-top:8px" data-a="oxHist">היסטוריית תנועות</button>${mgr()&&!ina?'<div class="row" style="margin-top:16px"><button class="btn g s grow" data-a="oxWipe" style="color:var(--bad)">מחיקת כל המלאי</button><button class="btn g s grow" data-a="oxRest">שחזור מלאי מגיבוי</button></div>':''}`}};
const PL_MAX=150; // 17.11.2026: מציגים עד 150 שורות (ועוד בכפתור) – עם אלפי מוצרים ציור של כולם איטי בטלפון
/* חיפוש במלאי הרגיל שמתאים גם למוצר מוסתר – רומזים, כדי שלא יפתחו אותו שוב כמוצר חדש */
const inaH=()=>{if(O.ina||!O.sq)return'';const n=stockM(1).length;return n?`<button class="btn g s w" style="margin-top:8px;min-height:44px" data-a="go" data-v="oxIna">${n===1?'מוצר אחד מתאים':n+' מוצרים מתאימים'} במלאי לא פעיל – הצג</button>`:''};
const plH=(L,br)=>plRows(L.slice(0,O.plN||PL_MAX),br)+(L.length>(O.plN||PL_MAX)?`<button class="btn g s w" style="margin-top:8px;min-height:44px" data-a="oxMore">הצג עוד (${L.length-(O.plN||PL_MAX)} נוספים)</button>`:'')+(O.pMore?'<p class="note">טוען עוד מוצרים…</p>':'')+(O.pErr&&!O.pMore?`<div class="card" style="margin-top:8px"><p class="neg" style="margin-top:0"><b>לא כל המוצרים נטענו</b> (נטענו ${(O.P||[]).length}). הרשימה והסיכום חלקיים.</p><button class="btn w" style="min-height:44px" data-a="oxPRetry">נסה שוב</button></div>`:'')+inaH();
ACT.oxPRetry=()=>{O.pErr=0;load(true)}; // תיקון סבב 1 (ליקוי 8): כשל בטעינת עמוד – לא חותכים בשקט
ACT.oxMore=()=>{O.plN=(O.plN||PL_MAX)+PL_MAX;const br=hasBr()?SBR:NB;const x=document.getElementById('oxpl');if(x)x.innerHTML=plH(stockL(),br)};
const plRows=(L,br)=>L.map(p=>`<div class="li" style="cursor:default;flex-wrap:wrap">${window.ProdImg?ProdImg.thumb(p):''}<div class="m"><b>${esc(p.name)}${p.nc?' <span class="tag">לא נספר</span>':''}${p.dn?' <span class="tag" style="color:var(--bad)">שם כפול – לבדוק</span>':''}</b><small>${ils(unitP(p,br))}${p.barcode?' · '+esc(p.barcode):''}${p.sku?' · קוד '+esc(p.sku):''}${p.sup?' · ספק: '+esc(p.sup):''}${p.cat?' · '+esc(catNm(p.cat))+(p.sub?' / '+esc(catNm(p.sub)):''):''}${costH(p.id)}${costXH(p.id)}${prH(p.id,unitP(p,br))}${p.pk?' · מארז '+p.pk:''}${p.ct?' · קרטון '+p.ct:''}</small><small class="note" style="width:100%">${hasBr()&&brs().length>1?brs().map(b=>esc(b.name)+': '+stk3(p,b.id)).join('<br>'):stk3(p,br)}</small>${p.note?`<small class="note" style="width:100%;white-space:pre-wrap;overflow-wrap:anywhere">הערות: ${esc(p.note)}</small>`:''}</div><b class="a${q(p,br)<0?' neg':''}">${n3(q(p,br))}</b>
 <div class="row" style="width:100%"><button class="btn g s grow" data-a="oxZero" data-id="${esc(p.id)}">נגמר במלאי</button>${mgr()?`<button class="btn g s grow" data-a="oxFix" data-id="${esc(p.id)}">תיקון כמות</button>`:''}<button class="btn g s grow" data-a="oxEditP" data-id="${esc(p.id)}">עריכה</button><button class="btn g s grow" data-a="oxHide" data-id="${esc(p.id)}">${p.on===false?'החזרה למלאי':'הסתרה'}</button>${p.dn&&mgr()?`<button class="btn g s grow" data-a="oxDnOk" data-id="${esc(p.id)}">נבדק</button>`:''}</div></div>`).join('')||`<div class="empty">${O.ina?'אין מוצרים מוסתרים':O.sq||O.cf?'לא נמצאו מוצרים':'אין מוצרים. הוסף מוצר חדש.'}</div>`;
INP.oxSQ=el=>{O.sq=el.value;O.plN=0;const br=hasBr()?SBR:NB,L=stockL();const x=document.getElementById('oxpl');if(x)x.innerHTML=plH(L,br);const y=document.getElementById('oxsum');if(y)y.outerHTML=sumH(br)};
ACT.oxSBr=el=>{SBR=el.dataset.id;rerender()};
/* 17.11.2026 (החלטה 10): מוצרים מכספית עם שם זהה ומחיר/וריאנט שונה מסומנים dn – מסנן שמציג רק אותם, ו"נבדק" (מנהל, cxDnOk) מסיר את הסימון */
ACT.oxDnF=()=>{O.dnF=O.dnF?0:1;O.plN=0;rerender()};
ACT.oxDnOk=async el=>{const p=prod(el.dataset.id);if(!p)return;el.disabled=true;try{await fnCall('cxDnOk',{pid:p.id});p.dn=false;O.sm=null;toast('סומן כנבדק');rerender()}catch(e){el.disabled=false;err(e)}};
const sbr=()=>hasBr()?SBR:undefined;
ACT.oxZero=el=>{const p=prod(el.dataset.id);if(!p)return;ask(`לסמן "${p.name}" כנגמר במלאי${hasBr()?' ב'+bn(SBR):''}? הכמות תתאפס.`,async()=>{try{await fnCall('stockSet',{reqId:rid(),pid:p.id,br:sbr(),qty:0});toast('עודכן');await load(true)}catch(e){err(e)}},'כן, נגמר')};
ACT.oxHide=el=>{const p=prod(el.dataset.id);if(!p)return;const to=p.on===false,k=qAll(p);
 const q1=()=>{OXQ.set('prodOn',{id:p.id,on:to});toast((to?'המוצר חזר למלאי':'המוצר הוסתר')+' – נשמר במכשיר, יישלח כשיהיה חיבור');rerender()};
 const go1=async()=>{if(OXQ.off()||OXQ.has('prod:'+p.id,'prodOn')){try{return q1()}catch(e){return err(e)}}el.disabled=true;try{/* הפרטים נקראים מהשרת לפני השמירה, כדי לא לדרוס מחיר או שם שהשתנו בינתיים */const c=dec(await fsx('/prod/'+encodeURIComponent(p.id)));if(DC.stale)throw new Error('אין חיבור לאינטרנט');
  await fnCall('saveProduct',{id:p.id,name:c.name,price:c.price,barcode:c.barcode||'',on:to});O.P=O.P.map(x=>x.id===p.id?Object.assign({},x,{on:to}):x);O.sm=null;toast(to?'המוצר חזר למלאי':'המוצר הוסתר');rerender();load(true)}catch(e){el.disabled=false;if(e&&e.offline)try{return q1()}catch(z){return err(z)}err(e)}};
 if(to)return go1();ask(`להסתיר את "${p.name}"?${k>0?' יש ממנו '+n3(k)+' יחידות במלאי.':''} הוא יעבור ל"מלאי לא פעיל", ולא יופיע בהזמנות, בקופה ובאתר.`,go1,'כן, הסתר')};
ACT.oxFix=el=>{const p=prod(el.dataset.id);if(!p)return;dlg(`<h3>תיקון כמות · ${esc(p.name)}</h3><form data-f="oxFixF"><input type="hidden" name="id" value="${esc(p.id)}"><label class="f"><span>הכמות הנכונה${hasBr()?' ב'+esc(bn(SBR)):''}</span><input name="q" inputmode="decimal" value="${n3(q(p,hasBr()?SBR:NB))}" required></label><div class="row"><button class="btn grow">שמור</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
/* 11.11.2026: מחיקת כל המלאי (מנהל) – הקלדת "מחק" לאישור; השרת שומר גיבוי מלא לפני המחיקה. שחזור – מהגיבוי האחרון */
ACT.oxWipe=()=>dlg(`<h3>מחיקת כל המלאי</h3><p>יימחקו <b>כל המוצרים</b> (${(O.P||[]).length}) עם הכמויות, העלויות והמחירים, בכל הסניפים.</p><p class="note">לא נמחקים: קטגוריות, הזמנות והיסטוריית תנועות. לפני המחיקה נשמר גיבוי, ואפשר לשחזר אותו בכפתור "שחזור מלאי מגיבוי".</p><form data-f="oxWipeF"><input type="hidden" name="req" value="${rid()}"><label class="f"><span>כדי לאשר הקלידו: מחק</span><input name="cf" autocomplete="off" required></label><div class="row"><button class="btn r grow">מחק את כל המלאי</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`);
FRM.oxWipeF=async f=>{const x=fd(f);if(String(x.cf||'').trim()!=='מחק')return toast('כדי למחוק יש להקליד: מחק');const b=f.querySelector('button');b.disabled=true;try{const r=await fnCall('wipeStock',{reqId:x.req,confirm:'מחק'});closeDlg();toast('נמחקו '+(r&&r.n||0)+' מוצרים. נשמר גיבוי');await load(true)}catch(e){b.disabled=false;err(e)}};
ACT.oxRest=()=>ask('לשחזר את המלאי מהגיבוי האחרון? מוצרים שקיימים עכשיו נשארים כמו שהם.',async()=>{try{const r=await fnCall('restoreStock',{reqId:rid()});toast('שוחזרו '+(r&&r.n||0)+' מוצרים'+(r&&r.skip?' ('+r.skip+' כבר קיימים)':''));await load(true)}catch(e){err(e)}},'שחזר');
FRM.oxFixF=async f=>{const x=fd(f),v=num(x.q);if(!isFinite(v))return toast('כמות לא תקינה');const b=f.querySelector('button');b.disabled=true;try{await fnCall('stockSet',{reqId:rid(),pid:x.id,br:sbr(),qty:v});closeDlg();toast('עודכן');await load(true)}catch(e){b.disabled=false;err(e)}};
const pForm=(p)=>`<h3>${p?'עריכת מוצר':'מוצר חדש'}</h3>${p&&window.ProdImg?ProdImg.box(p):''}<form data-f="oxPF">${p?`<input type="hidden" name="id" value="${esc(p.id)}">`:`<input type="hidden" name="req" value="${rid()}">`}${fld('שם המוצר','name',p?p.name:'','text','required maxlength="60"')}${fld('מחיר מכירה ₪','price',p?p.price:'','text','required inputmode="decimal"')}${fld('ברקוד (רשות)','barcode',p?p.barcode||'':'','text','inputmode="numeric" maxlength="30" dir="ltr"')}
 ${pExtH(p)}${p?'':fld('כמות פתיחה'+(hasBr()?' ב'+esc(bn(SBR)):'')+' (רשות)','qty','','text','inputmode="decimal"')}<div class="row">${fld('עלות לפני מע"מ ₪','costx',p&&costOf(p.id)!=null?exVat(costOf(p.id)):'','text','inputmode="decimal" data-i="oxCostX"').replace('<label class="f">','<label class="f grow">')}${fld('מחיר עלות כולל מע"מ ₪ (ריק = לא משתנה)','cost',p&&costOf(p.id)!=null?costOf(p.id):'','text','inputmode="decimal" data-i="oxCostInc"').replace('<label class="f">','<label class="f grow">')}</div><p class="note" style="margin:0 0 8px">ממלאים אחד מהשניים והשני יתמלא לבד (מע"מ ${vatP()}%).</p>${p&&p.cx?`<p class="note" style="margin:0 0 8px">קוד כספית: <b dir="ltr">${esc(p.cx)}</b></p>`:''}${p&&mgr()?`<button type="button" class="btn g s w" style="margin-bottom:8px;min-height:44px" data-a="oxPHist" data-id="${esc(p.id)}">היסטוריית מחיר ועלות</button>`:''}${p&&siteOn()?`<div id="oxWebP" class="card" data-id="${esc(p.id)}" style="margin-bottom:8px"><p class="note" style="margin:0">מחיר באתר: טוען…</p></div>`:''}<label class="f"><span>קוד פריט (רשות)</span><input name="sku" maxlength="30" value="${esc(p&&p.sku||'')}"></label><label class="f"><span>ספק (רשות)</span><input name="sup" maxlength="60" value="${esc(p&&p.sup||'')}"></label><label class="f"><span>הערות (רשות, עד 500 תווים)</span><textarea name="note" maxlength="500" rows="3" style="width:100%;box-sizing:border-box">${esc(p&&p.note||'')}</textarea></label>${p?`<label class="cb" style="min-height:44px;display:flex;align-items:center;gap:6px"><input type="checkbox" name="off"${p.on===false?' checked':''}> מוסתר (מלאי לא פעיל, לא מופיע בהזמנות)</label>`:''}
 <div class="row"><button class="btn grow">שמור</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`;
INP.oxCostX=el=>{const o=el.form&&el.form.elements.cost;if(!o)return;const n=num(el.value);o.value=el.value.trim()&&n>=0?String(incVat(n)):''};
INP.oxCostInc=el=>{const o=el.form&&el.form.elements.costx;if(!o)return;const n=num(el.value);o.value=el.value.trim()&&n>=0?String(exVat(n)):''};
ACT.oxNewP=()=>{PF_CB=null;dlg(pForm(null))};
/* 17.11.2026 (סנכרון כספית A1): היסטוריית מחיר ועלות של מוצר (priceLog, דרך השרת – מנהל בלבד). מוצג בחלון נפרד; "חזרה" פותח שוב את טופס המוצר */
const SRC={app:'באפליקציה',caspit:'מכספית',conf:'התנגשות עם כספית – האפליקציה קובעת',code:'שינוי קוד כספית'};
/* 26.11.2026: גם שם (n), ברקוד (b), קטגוריה (g) וקוד כספית (x) – טקסט, לא סכום */
const HK={c:'עלות',p:'מחיר',n:'שם',b:'ברקוד',g:'קטגוריה',x:'קוד כספית',w:'מחיר באתר'}; /* w – מחיר לאתר (7.12.2026, setWebPrice); ריק = מחיר החנות */
const hvk=(k,v)=>k==='w'&&v==null?'מחיר החנות':hv(v);
const hv=v=>v==null||v===''?'—':typeof v==='number'?ils(v):esc(String(v).replace('›',' › '));
ACT.oxPHist=async el=>{const id=el.dataset.id,p=prod(id);if(!p)return;dlg('<h3>היסטוריית מחיר ועלות</h3><p class="note">טוען…</p>');
 try{const r=await fnCall('cxHist',{pid:id});dlg(`<h3>היסטוריית מחיר ועלות</h3><p class="note" style="margin-top:0">${esc(p.name)}${r.codes&&r.codes.length?' · קוד כספית '+r.codes.map(esc).join(', '):''}</p><div style="max-height:55vh;overflow:auto">${(r.log||[]).map(x=>`<div class="li" style="cursor:default"><div class="m"><b>${HK[x.k]||'מחיר'}: ${x.src==='conf'?'בכספית '+hv(x.old)+' · נשאר '+hv(x.new):hvk(x.k,x.old)+' ← '+hvk(x.k,x.new)}</b><small>${tm(x.at)} · ${SRC[x.src]||esc(x.src||'')}</small></div></div>`).join('')||'<p class="note">אין שינויים רשומים עדיין</p>'}</div>${r.codes&&r.codes.length?`<button class="btn g w" style="min-height:44px;margin-bottom:8px" data-a="oxCxCode" data-id="${esc(id)}">שינוי קוד כספית</button>`:''}${p.cxv?`<p class="note">וריאנט של פריט בכספית (קוד ${esc(p.cxv)}) – לא נשלח לכספית בנפרד.</p><button class="btn g w" style="min-height:44px;margin-bottom:8px" data-a="oxCxvNo" data-id="${esc(id)}">לא וריאנט</button>`:''}<div class="row"><button class="btn g grow" style="min-height:44px" data-a="oxEditP" data-id="${esc(id)}">חזרה למוצר</button><button class="btn g grow" style="min-height:44px" data-a="closeDlg">סגור</button></div>`)}
 catch(e){dlg(`<h3>היסטוריית מחיר ועלות</h3><p class="note">${esc(e.message||'הטעינה נכשלה')}</p><button class="btn g w" data-a="closeDlg">סגור</button>`)}};
/* 26.11.2026: שינוי קוד כספית של מוצר מקושר (cxCode – מנהל). קוד מקושר למוצר אחר – השרת חוסם; הקוד הישן לא נמחק בכספית */
ACT.oxCxCode=el=>{const id=el.dataset.id,p=prod(id);if(!p)return;dlg(`<h3>שינוי קוד כספית</h3><p class="note" style="margin-top:0">${esc(p.name)}${p.cx?' · עכשיו: '+esc(p.cx):''}</p><form data-f="oxCxCodeF" data-id="${esc(id)}"><label class="f"><span>הקוד החדש</span><input name="code" dir="ltr" maxlength="30" autocomplete="off" style="min-height:48px" required></label><p class="note">קוד שכבר קיים בכספית ולא מקושר – המוצר יקושר אליו. קוד חדש – המוצר יישלח לכספית כפריט חדש בקוד הזה. הקוד הקודם נשאר בכספית (נרשם בהיסטוריה).</p><div class="row"><button class="btn grow" style="min-height:48px">שמירה</button><button type="button" class="btn g grow" style="min-height:48px" data-a="oxPHist" data-id="${esc(id)}">ביטול</button></div></form>`)};
FRM.oxCxCodeF=async f=>{const id=f.dataset.id,code=String(fd(f).code||'').trim(),b=f.querySelector('button');if(!/^[0-9A-Za-z_-]{1,30}$/.test(code))return toast('קוד: אותיות לטיניות, ספרות ומקף, עד 30 תווים');b.disabled=true;
 try{const r=await fnCall('cxCode',{pid:id,code});toast(r.same?'זה כבר הקוד':r.mode==='new'?'נשמר – יישלח לכספית כפריט חדש':'נשמר – קושר לקוד הקיים בכספית');closeDlg()}catch(e){b.disabled=false;toast(e&&e.message||'הפעולה נכשלה')}};
/* 26.11.2026: "לא וריאנט" – מסיר את הקישור כווריאנט (cxv); הקביעה האוטומטית לא תחזור על המוצר */
ACT.oxCxvNo=el=>{const id=el.dataset.id;ask('המוצר אינו וריאנט של הפריט בכספית? הוא יחזור להופיע ברשימת הכפולים (הברקוד שלו קיים בכספית).',async()=>{try{await fnCall('cxDnOk',{pid:id,v:true});toast('נשמר');closeDlg()}catch(e){toast(e&&e.message||'הפעולה נכשלה')}},'כן, לא וריאנט')};
ACT.oxEditP=el=>{PF_CB=null;const p=prod(el.dataset.id);if(p){dlg(pForm(p));webPLoad(p.id)}};
/* מחיר לאתר (7.12.2026, יישור האתר – א1): prod/{id}/p/web – מחיר מיוחד לאתר החנות בלבד (לא לדף ההזמנה בקישור ולא להזמנות באפליקציה).
   ריק = מחיר החנות (מחיר הסניף הקבוע – הסניף הפעיל הראשון, כמו בדף הקישור). מנהל משנה (setWebPrice, נרשם בהיסטוריה); עובד עם הזמנות רואה בלבד.
   השדה מחוץ לטופס המוצר (form="oxWebNo") – Enter בו לא שומר את המוצר, והמחיר לאתר לא נשלח ב-saveProduct */
const webStore=p=>{const B=brs();return unitP(p,B.length?B[0].id:NB)};
const webH=(p,v)=>{const has=typeof v==='number'&&v>0;
 return `<b>מחיר באתר</b><p class="note" style="margin:4px 0 8px">${has?ils(v)+' · מחיר מיוחד לאתר':'כמו בחנות: '+ils(webStore(p))}</p>${mgr()?`<label class="f"><span>מחיר מיוחד לאתר ₪ כולל מע"מ (ריק = מחיר החנות)</span><input id="oxWebIn" form="oxWebNo" inputmode="decimal" value="${has?v:''}"></label><div class="row"><button type="button" class="btn g s grow" style="min-height:44px" data-a="oxWebSave" data-id="${esc(p.id)}">שמור מחיר לאתר</button>${has?`<button type="button" class="btn g s grow" style="min-height:44px" data-a="oxWebClr" data-id="${esc(p.id)}">חזרה למחיר החנות</button>`:''}</div>`:'<p class="note" style="margin:0">רק מנהל יכול לשנות את המחיר באתר.</p>'}`};
const webBox=id=>{const y=document.getElementById('oxWebP');return y&&y.dataset.id===id?y:null};
async function webPLoad(id){const p=prod(id);if(!siteOn()||!p||!webBox(id))return;let v=null;
 try{const j=await fsx('/prod/'+encodeURIComponent(id)+'/p/web');v=j&&j.fields?fvj({mapValue:j}).price:null}catch(e){if(e.code!==404){const y=webBox(id);if(y)y.innerHTML='<p class="note" style="margin:0">מחיר באתר: הטעינה נכשלה</p>';return}}
 const y=webBox(id);if(y)y.innerHTML=webH(p,v)}
const webSet=async(el,price)=>{const id=el.dataset.id,p=prod(id);if(!siteOn()||!p)return;el.disabled=true;
 try{const r=await fnCall('setWebPrice',{pid:id,price});const v=r&&'price'in r?r.price:price;toast(r&&r.same?'המחיר באתר לא השתנה':v==null?'המחיר באתר חזר למחיר החנות':'המחיר באתר נשמר');const y=webBox(id);if(y)y.innerHTML=webH(p,v)}catch(e){el.disabled=false;err(e)}};
ACT.oxWebSave=el=>{const i=document.getElementById('oxWebIn'),t=i?String(i.value).trim():'';if(!t)return webSet(el,null);const v=num(t);if(!(v>0))return toast('מחיר באתר: מספר גדול מ-0 (ריק = מחיר החנות)');webSet(el,v)};
ACT.oxWebClr=el=>webSet(el,null);
/* מדבקות (24.11.2026, lbl-print.js): אותו טופס מוצר מלא, ואחרי שמירה ורענון המלאי – PF_CB(id, d) */
let PF_CB=null;
window.__oxOn=on;
window.__oxNewP=async(pre,cb)=>{if(!O.P)await load();if(hasBr()&&!SBR){const B=myBr();if(B.length)SBR=B[0].id}dlg(pForm(null));PF_CB=cb||null;
 const f=document.querySelector('#dlg form[data-f=oxPF]');if(f&&pre){if(pre.name)f.elements.name.value=pre.name;if(pre.barcode)f.elements.barcode.value=pre.barcode}};
window.__oxEditP=async(id,cb)=>{if(!O.P)await load();const p=prod(id);if(!p)return false;dlg(pForm(p));webPLoad(id);PF_CB=cb||null;return true};
FRM.oxPF=async f=>{const x=fd(f),price=num(x.price);if(!x.name.trim())return toast('חסר שם');if(!(price>=0))return toast('מחיר לא תקין');const d={name:x.name.trim(),price,barcode:x.barcode.trim()};
 if(!(x.cost&&x.cost.trim())&&x.costx&&x.costx.trim()){const e=num(x.costx);if(!(e>=0))return toast('עלות לא תקינה');x.cost=String(incVat(e))}/* רק 'לפני מע"מ' מולא – מחשבים כולל */
 if(x.cost&&x.cost.trim()){const c=num(x.cost);if(!(c>=0))return toast('עלות לא תקינה');if(!x.id||c!==costOf(x.id))d.cost=c}
 if(x.id){d.id=x.id;d.on=!x.off}else{d.reqId=x.req;if(x.qty&&x.qty.trim()){const v=num(x.qty);if(!(v>=0))return toast('כמות לא תקינה');d.qty=v;d.br=sbr()}else if(hasBr())d.br=SBR}
 try{Object.assign(d,pExtRead(f,x,!x.id))}catch(e){return toast(e.message)}
 if(d.sup&&window.supSyncNames)window.supSyncNames([d.sup]);/* סנכרון ספקים: ספק חדש מהמוצר – לכרטסת (מנהל) */
 const b=f.querySelector('button');b.disabled=true;try{const r=await fnCall('saveProduct',d);closeDlg();toast('המוצר נשמר');await load(true);if(PF_CB){const c=PF_CB;PF_CB=null;try{c(r&&r.id||x.id,d)}catch(e){}}}catch(e){b.disabled=false;err(e)}};
// הכנסת מלאי – כמה שורות בבת אחת
ACT.oxIn=()=>{O.inL=[{pid:'',qty:''}];O.inReq=rid();dlg(inH())};
const inH=()=>`<h3>הכנסת מלאי${hasBr()?' · '+esc(bn(SBR)):''}</h3><form data-f="oxInF">${O.inL.map((l,i)=>`<div class="row"><label class="f grow"><span>מוצר</span><select name="p${i}"><option value="">בחר</option>${(O.P||[]).map(p=>`<option value="${esc(p.id)}"${l.pid===p.id?' selected':''}>${esc(p.name)}${p.on===false?' (לא פעיל)':''}${p.barcode?' · '+esc(p.barcode):''}</option>`).join('')}</select></label><label class="f" style="width:96px"><span>כמות</span><input name="q${i}" inputmode="decimal" value="${esc(l.qty)}"></label></div>`).join('')}
 <button type="button" class="btn g s w" data-a="oxInAdd">＋ שורה</button><div class="row" style="margin-top:8px"><button class="btn grow">הוסף למלאי</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`;
const inRead=()=>{const f=document.querySelector('#dlg form');if(!f)return;const x=fd(f);O.inL=O.inL.map((l,i)=>({pid:x['p'+i]||'',qty:x['q'+i]||''}))};
ACT.oxInAdd=()=>{inRead();O.inL.push({pid:'',qty:''});dlg(inH())};
FRM.oxInF=async f=>{inRead();const lines=[];for(const l of O.inL){if(!l.pid&&!l.qty)continue;const v=num(l.qty);if(!l.pid)return toast('בחר מוצר בכל שורה');if(!(v>0))return toast('כמות לא תקינה');lines.push({pid:l.pid,qty:v})}if(!lines.length)return toast('אין שורות');
 const b=f.querySelector('button.grow:not(.g)');b.disabled=true;try{await fnCall('stockIn',{reqId:O.inReq,br:sbr(),lines});closeDlg();toast('המלאי עודכן');await load(true)}catch(e){b.disabled=false;err(e)}};
ACT.oxHist=async()=>{dlg('<h3>היסטוריית תנועות</h3><p class="note">טוען…</p>');try{const L=(await runQ('stockLog',brWhere(),300)).sort((a,b)=>b.at-a.at).slice(0,150);
 dlg(`<h3>היסטוריית תנועות</h3><div style="max-height:60vh;overflow:auto">${L.map(x=>`<div class="note" style="padding:6px 0;border-bottom:1px solid var(--line)">${tm(x.at)} · <b>${esc(x.name)}</b>${hasBr()?' · '+esc(bn(x.br)):''} · ${WHY[x.why]||x.why} · ${typeof x.rd==='number'?`שמור <bdi dir="ltr">${x.rd>0?'+':''}${n3(x.rd)}</bdi>`:`<bdi dir="ltr">${x.delta>0?'+':''}${n3(x.delta)}</bdi>`}${x.no?' · הזמנה #'+x.no:''}${x.note?' · '+esc(x.note):''}${x.by&&window.NM&&window.NM.byUid&&window.NM.byUid(x.by)?' · ע"י '+esc(window.NM.byUid(x.by)):''}</div>`).join('')||'<p class="note">אין תנועות</p>'}</div><button class="btn g w" data-a="closeDlg">סגור</button>`)}catch(e){dlg(`<h3>היסטוריית תנועות</h3><p class="note">${esc(e.message)}</p><button class="btn g w" data-a="closeDlg">סגור</button>`)}};

/* ---------- מקור המלאי לכל סניף (מנהל) ---------- */
V.oxCfg=()=>{const T=hasBr()?'מאיזה סניף יורד המלאי':'הגדרות הזמנות';/* 25.11: כפתור ההגדרות מוצג לכל מנהל, גם בלי סניפים */if(!on()||!mgr())return deny(T);if(!O.cfg){load();return loading(T)}if(O.sc)return scV(T);const B=brs();
 return{t:T,s:B.length?'לכל סניף בנפרד':'מע"מ, מסמכים ומחירים',h:`<p class="note"${B.length?'':' hidden'}>"לפי המלאי" – בכל שורה מוצע הסניף שיש בו מספיק, והעובד יכול לשנות. סניף קבוע – כל ההזמנות של הסניף יורדות ממלאי של הסניף שנבחר; הסחורה מועברת לסניף ההזמנה.</p>
 <form class="card" data-f="oxCfgF"${B.length?'':' hidden'}>${B.map(b=>`<label class="f"><span>הזמנות של ${esc(b.name)}</span><select name="${esc(b.id)}"><option value="stock">לפי המלאי</option>${B.map(x=>`<option value="${esc(x.id)}"${srcOf(b.id)===x.id?' selected':''}>תמיד מ${esc(x.name)}</option>`).join('')}</select></label>`).join('')}<button class="btn w">שמור</button></form>
 ${webCard()}${wnCard()}<form class="card" data-f="oxVatF"><label class="f"><span>אחוז מע"מ (לחישוב עלות לפני/אחרי מע"מ)</span><input name="vat" inputmode="decimal" value="${vatP()}" required></label><button class="btn w">שמור</button></form>`}};
/* 7.12.2026: דף הזמנה בקישור ללקוחות – מנהל מדליק/מכבה, מעתיק ושולח בווטסאפ. הקישור נשמר בשרת (ordcfg/main.web.url) */
const webCard=()=>{const w=(O.cfg&&O.cfg.web)||{};return `<div class="card"><h3 style="margin-top:0">דף הזמנה בקישור ללקוחות</h3><p class="note" style="margin-top:0">לקוחות בוחרים מוצרים מהקטלוג ושולחים הזמנה. ההזמנה נכנסת כ"חדשה" עם המחיר הרגיל והמבצעים, והמלאי נשמר כרגיל.</p>
 <label class="row" style="min-height:44px"><input type="checkbox" data-c="oxWebOn"${w.on?' checked':''}> <span>הדף פעיל</span></label>${w.on&&w.url?`<p class="note" dir="ltr" style="word-break:break-all">${esc(w.url)}</p><div class="row"><button class="btn g grow" style="min-height:44px" data-a="oxWebCopy">העתק קישור</button><button class="btn g grow" style="min-height:44px" data-a="oxWebWa">שלח בווטסאפ</button></div>`:''}</div>`};
/* 7.12.2026 (חלק ג): הודעות ווטסאפ אוטומטיות לפי סטטוס – מנהל מדליק כל הודעה. נשלח רק בתבנית שאושרה ב-Meta (ordcfg/main.owt) */
const WNL=[['new','ההזמנה התקבלה'],['ok','ההזמנה אושרה (עברה לטיפול)'],['rdy','מוכנה לאיסוף'],['out','יצאה למשלוח'],['done','סופקה'],['bal','נותרה יתרה לתשלום'],['when','שינוי במועד המשלוח']];
const wnCard=()=>{const c=O.cfg||{},wn=c.wn||{},owt=c.owt||{};return `<div class="card"><h3 style="margin-top:0">הודעות ווטסאפ אוטומטיות ללקוח</h3><p class="note" style="margin-top:0">נשלחות מהמספר העסקי, רק בתבנית שאושרה ב-Meta. בלי תבנית מאושרת או בלי חיבור – לא נשלח כלום, וכפתורי השליחה הידניים נשארים. כל ניסיון נרשם ביומן ההזמנה.</p>
 ${WNL.map(([k,l])=>`<label class="row" style="min-height:44px"><input type="checkbox" data-c="oxWn" data-k="${k}"${wn[k]?' checked':''}> <span>${l}${owt[k]?'':' <small class="note">· התבנית עוד לא אושרה</small>'}</span></label>`).join('')}</div>`};
CHG.oxWn=async el=>{const k=el.dataset.k,on=!!el.checked;el.disabled=true;try{const r=await fnCall('setOrderCfg',{wn:{[k]:on}});O.cfg=Object.assign(O.cfg||{},{wn:r.wn});toast('נשמר')}catch(e){el.checked=!on;err(e)}finally{el.disabled=false}};
CHG.oxWebOn=async el=>{const on=!!el.checked;el.disabled=true;try{const r=await fnCall('setOrderCfg',{web:{on}});O.cfg=Object.assign(O.cfg||{},{web:r.web});toast(on?'הדף פעיל':'הדף כבוי');rerender()}catch(e){el.checked=!on;err(e)}finally{el.disabled=false}};
ACT.oxWebCopy=async()=>{const u=O.cfg&&O.cfg.web&&O.cfg.web.url;if(!u)return;try{await navigator.clipboard.writeText(u);toast('הקישור הועתק')}catch(e){toast('לא ניתן להעתיק – סמנו את הקישור והעתיקו ידנית')}};
ACT.oxWebWa=()=>{const u=O.cfg&&O.cfg.web&&O.cfg.web.url;if(!u)return;window.open('https://wa.me/?text='+encodeURIComponent('להזמנה אונליין: '+u),'_system')};
FRM.oxVatF=async f=>{const x=fd(f),v=num(x.vat);if(!(v>=0&&v<=100))return toast('אחוז מע"מ: מספר בין 0 ל-100');const b=f.querySelector('button');b.disabled=true;try{await fnCall('setOrderCfg',{vat:r2(v)});toast('נשמר');await load(true)}catch(e){err(e)}finally{b.disabled=false}};
FRM.oxCfgF=async f=>{const src=fd(f),b=f.querySelector('button');b.disabled=true;try{await fnCall('setOrderCfg',{src});toast('נשמר');await load(true)}catch(e){err(e)}finally{b.disabled=false}};

/* ---------- מנהל־על: תשלום בהזמנות, בכרטיס העסק ---------- */
const PAYC={};
{const s=V.sab;if(s)V.sab=id=>{const r=s(id);try{const b=(ADM.L||[]).find(x=>x.id===id);if(!SY.sa||!b||(b.missing&&id!==BZ0)||!r||!r.h)return r;const pf=(b.dataRoot==='legacy'||b.missing)&&id===BZ0?'':'/b/'+id;
 const c=PAYC[id];if(c===undefined){PAYC[id]=null;Promise.all([fsx(pf+'/ordcfg/main',{},true).then(d=>dec(d).pay||{}).catch(()=>({})),fsx(pf+'/cfg/main',{},true).then(d=>{const j=JSON.parse(fvj(d.fields&&d.fields.data)||'{}');return(j.cats||[]).filter(c=>c.beh==='sup').flatMap(c=>(c.subs||[]).map(x=>({id:x.id,name:x.name})))}).catch(()=>[])]).then(([p,sups])=>{PAYC[id]=Object.assign({},p,{sups})}).finally(()=>{if(cur().v==='sab')rerender()})}
 const p=c||{},mode=p.mode==='link'?(p.kind==='both'?'both':'link'):'phone'; // החלטה 32: both = שניהם (mode 'link' בשרת)
 r.h+=`<div class="sec"><h3>תשלום בהזמנות</h3></div><form class="card" data-f="oxPayF" data-id="${esc(id)}"><p class="note" style="margin-top:0">${c===null?'טוען…':p.mode==='link'&&p.has?'מוגדר קישור סליקה. מטעמי אבטחה הקישור לא מוצג – אפשר להחליף אותו.':p.mode==='phone'?'מוגדר: תשלום בטלפון.':'עדיין לא הוגדר. ברירת המחדל: תשלום בטלפון.'} העובדים לא רואים את הקישור, רק כפתור "לתשלום".</p>
 <p class="note" style="margin:0 0 4px">אמצעי גבייה:</p><div class="chips" role="radiogroup" style="flex-wrap:wrap"><label class="chip" style="min-height:44px"><input type="radio" name="mode" value="phone"${mode==='phone'?' checked':''}> פרטי אשראי (תשלום בטלפון)</label><label class="chip" style="min-height:44px"><input type="radio" name="mode" value="link"${mode==='link'?' checked':''}> קישור סליקה</label><label class="chip" style="min-height:44px"><input type="radio" name="mode" value="both"${mode==='both'?' checked':''}> שניהם</label></div>
 <label class="f"><span>הקישור שייך לספק (זיכוי אצלו על כל הזמנה ששולמה בקישור; יסומן אוטומטית כספק קיזוז)</span><select name="sup"><option value="">בלי ספק</option>${(p.sups||[]).map(x=>`<option value="${esc(x.id)}"${p.sup&&p.sup.id===x.id?' selected':''}>${esc(x.name)}</option>`).join('')}</select></label>
 <label class="f"><span>קישור לדף הסליקה (https)${p.mode==='link'&&p.has?' – רשות':''}</span><input name="link" type="url" dir="ltr" maxlength="500" placeholder="https://" autocomplete="off"></label>${p.mode==='link'&&p.has?'<p class="note" style="margin:0 0 6px" id="oxpaykeep">השאירו ריק כדי לא לשנות את הקישור. החלפת הקישור לאתר אחר מוחקת את פרטי הכניסה.</p>':''}
 <div class="card" style="margin:8px 0" id="oxpaycred"><b>כניסה אוטומטית לאתר הסליקה</b><p class="note" style="margin:4px 0">פרטי כניסה: <b>${c===null?'…':p.cred?'מוגדרים':'לא מוגדרים'}</b></p>
 <label class="f"><span>מייל / שם משתמש (רשות)</span><input name="cuser" dir="ltr" maxlength="120" autocomplete="off" value=""></label><label class="f"><span>סיסמה (רשות)</span><input name="cpass" type="password" dir="ltr" maxlength="200" autocomplete="new-password" value=""></label>
 ${p.cred?'<label class="row" style="min-height:44px;gap:8px"><input type="checkbox" name="cdel" value="1">מחק פרטי כניסה</label>':''}
 <p class="note" style="margin:4px 0 0">נשמר מוצפן בשרת; אף אחד לא רואה אותם, גם לא כאן. באפליקציה האתר נפתח בתוך האפליקציה וממלא לבד. אם האתר שולח קוד SMS – מקלידים אותו ידנית בדף שנפתח. במחשב – פתיחה רגילה.</p></div>
 <div class="card" style="margin:8px 0" id="oxpayafter"><b>חיוב אחרי ליקוט</b><p class="note" style="margin:4px 0">רק כשיש קישור. קודם מאשרים ללקוח מסגרת (אישור בלבד), והחיוב – בסוף הליקוט לפי מה שיש בפועל.</p>
 <label class="row" style="min-height:44px;gap:8px;align-items:center"><input type="checkbox" name="after" value="1"${p.after===true?' checked':''}> חיוב רק אחרי ליקוט</label>
 <label class="f"><span>אחוז מרווח למסגרת (0–50)</span><input name="mg" inputmode="decimal" maxlength="5" value="${typeof p.mg==='number'?p.mg:10}"></label>
 <p class="note" style="margin:4px 0">אופן החיוב:</p><div class="chips" role="radiogroup"><label class="chip" style="min-height:44px"><input type="radio" name="chg" value="man"${p.chg!=='auto'?' checked':''}> ידני</label><label class="chip" style="min-height:44px"><input type="radio" name="chg" value="auto"${p.chg==='auto'?' checked':''}> אוטומטי</label></div>
 <p class="note" style="margin:4px 0 0">אוטומטי: דורש חיבור לחברת הסליקה – בינתיים ידני.</p></div><button class="btn w">שמור</button></form>`}catch(e){}return r}}
FRM.oxPayF=async f=>{const id=f.dataset.id,x=fd(f),kind=['phone','link','both'].includes(x.mode)?x.mode:'phone',mg=String(x.mg==null?'':x.mg).trim()===''?10:num(x.mg);x.mode=kind==='phone'?'phone':'link'; // החלטה 32
 if(!(mg>=0&&mg<=50))return toast('אחוז מרווח: מספר בין 0 ל-50');const P1=PAYC[id]||{},keep=x.mode==='link'&&!String(x.link||'').trim()&&P1.mode==='link'&&!!P1.has; // 12.11.2026: קישור קיים + שדה ריק → לא נשלח link (השרת שומר את הקיים)
 if(x.mode==='link'&&!keep&&!/^https:\/\/[^\s]+\.[^\s]+/.test(x.link||''))return toast('קישור חייב להתחיל ב-https://');const b=f.querySelector('button');b.disabled=true;
 /* 12.11.2026: cred נשלח רק כשהוקלדה סיסמה; cred:null = מחיקה; בלי שינוי – לא נשלח (הקיים נשאר). הטופס מתרוקן מיד (f.reset) */
 const pw=String(x.cpass||''),cr=x.cdel?null:pw?Object.assign({pass:pw},String(x.cuser||'').trim()?{user:String(x.cuser).trim()}:{}):undefined;x.cpass='';f.querySelectorAll('[name=cuser],[name=cpass]').forEach(e=>{e.value=''});{const d=f.querySelector('[name=cdel]');if(d)d.checked=false}
 try{const P0=PAYC[id]||{},su=x.sup?(P0.sups||[]).find(s=>s.id===x.sup):null;const a={bizId:id,mode:x.mode,link:x.mode==='link'&&!keep?x.link.trim():undefined,sup:x.mode==='link'&&su?{id:su.id,name:su.name}:x.mode==='link'&&keep?null:undefined}; /* סבב 2: "בלי ספק" עם קישור קיים – null (השרת מנקה); undefined = שומר */if(cr!==undefined)a.cred=cr;
  Object.assign(a,{kind,after:x.mode==='link'&&!!x.after,mg:Math.round(mg*100)/100,chg:x.chg==='auto'?'auto':'man'}); // החלטה 32
  let r;try{r=await fnCall('setBusinessPayLink',a)}catch(e){if(cr!==undefined&&e.reason==='bad-field')throw new Error('שמירת פרטי הכניסה דורשת עדכון שרת. הקישור לא נשמר – נסו שוב בלי פרטי כניסה, או אחרי עדכון השרת');if(e.reason==='bad-field')throw new Error('הגדרות אמצעי הגבייה והחיוב אחרי ליקוט דורשות עדכון שרת. לא נשמר');throw e}
  PAYC[id]=Object.assign({},P0,{mode:r.mode,has:r.has,sup:r.sup||null,kind:r.kind||a.kind,after:typeof r.after==='boolean'?r.after:a.after,mg:typeof r.mg==='number'?r.mg:a.mg,chg:r.chg||a.chg},typeof r.cred==='boolean'?{cred:r.cred}:{});toast('נשמר');rerender()}catch(e){err(e)}finally{b.disabled=false}};

/* ---------- 17:47–17:59: הזמנה ששולמה דרך קישור הספק → הכנסה בסניף ההזמנה + זיכוי אצל הספק ----------
   השרת כותב ordpay/{ordId} (st paid/void). היומן נמצא במכשיר המנהל (S), ולכן כאן – רק אצל מנהל – כל רשומה הופכת לתנועת הכנסה אחת:
   tx.id='op_'+ordId, t:'inc', קטגוריה "הכנסות מהזמנות", br = סניף ההזמנה, off:{sub:ספק} = זכות אצל הספק לקיזוז (המנגנון הקיים offBal/offPay).
   הזכות עצמה לא נספרת שוב: offBal סופר את ההכנסה הזו כזכות, וחשבונית הספק נרשמת כהוצאה רגילה ומשולמת ב'קיזוז'. void → t.x=1 (מבוטל, לא נמחק). */
const OPC='c_ordinc';
function opCat(){let c=S.cats.find(x=>x.id===OPC);if(!c){c={id:OPC,kind:'inc',name:'הכנסות מהזמנות',beh:'simple'};S.cats.push(c)}let u=S.subs.find(x=>x.cat===OPC&&x.name==='תשלום בקישור');if(!u){u={id:'s_ordlink',cat:OPC,name:'תשלום בקישור'};S.subs.push(u)}return u.id}
const ymd2=t=>{const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
let OPB=0;
async function opSync(){if(OPB||!isA()||!bzF('orders')||typeof S==='undefined'||!S)return 0;OPB=1;let n=0;
 /* 2,000 השינויים האחרונים (לפי upd) – רשומה ישנה יותר כבר נקלטה בסנכרון קודם */const warn=[];try{const L=await runQ('ordpay',null,2000,'upd');for(const r of L){if(!r.ord||!(r.amt>=0)||!r.sup||!r.sup.id)continue;const id='op_'+r.ord;let t=S.tx.find(x=>x.id===id);
   /* בודק סבב 1, ליקוי 2: הספק של הקישור מסומן אוטומטית כ"ספק קיזוז" כדי שהזכות תיראה בכרטיס שלו ותהיה ניתנת לקיזוז */const u=subById(r.sup.id);if(u&&!u.offset&&r.st==='paid'){u.offset=true;n++;toast('הספק "'+u.name+'" סומן כספק קיזוז – הזיכויים מהזמנות בקישור מופיעים בכרטיס שלו')}
   if(r.st==='paid'){const f={t:'inc',cat:OPC,sub:opCat(),date:ymd2(r.at),amt:Math.round(r.amt*100)/100,note:'הזמנה #'+r.no,off:{sub:r.sup.id},ordp:r.ord};if(r.br&&r.br!==NB)f.br=r.br;
    if(!t){S.tx.push(Object.assign({id},f));n++}else if(t.x||t.amt!==f.amt||t.date!==f.date||t.br!==f.br||!t.off||t.off.sub!==f.off.sub){delete t.x;Object.assign(t,f);n++}}
   else if(r.st==='void'&&t&&!t.x){t.x=1;n++;try{const B=offBal(r.sup.id);if(B.bal<-0.004)warn.push((u?u.name:r.sup.name)+': '+ils(B.bal))}catch(e){}}}
  if(warn.length)setTimeout(()=>toast('שים לב: יתרת זכות שלילית אצל '+warn.join(', ')),2700);
  if(n){save();if(!typing())rerender()}}catch(e){}finally{OPB=0}return n}
{const L0=load;load=async f=>{if(f&&O.day)O.day.at=0;await L0(f);opSync()}} // רענון מלא (אחרי שמירה/תשלום) – גם סיכום היום נטען מחדש
/* סנכרון רק כשהמנהל בבית או במסכי ההזמנות (לא טיימר כללי שמתערב בפעולות אחרות) */let OPT=0;const opMaybe=()=>{if(Date.now()-OPT<120000)return;OPT=Date.now();opSync()};
{const h1=V.home;if(h1)V.home=()=>{const r=h1();try{if(isA()&&bzB()&&bzF('orders'))setTimeout(opMaybe,1500)}catch(e){}return r}}

/* 17:51: שיוך ספק לסניף (subs[].br, רשות). בכרטיס הספק – בחירת סניף; חשבונית חדשה של הספק מקבלת אותו כסניף ברירת מחדל (brGuess).
   חשבוניות קיימות לא משתנות. עסק עם פחות מ-2 סניפים – שום שינוי. */
{const c0=V.card;if(c0)V.card=id=>{const r=c0(id);try{const u=subById(id),c=u&&cat(u.cat);if(!isA()||!u||!c||c.beh!=='sup'||!r||!r.h||brs().length<2)return r;
 r.h+=`<div class="sec"><h3>סניף הספק</h3></div><div class="card"><label class="f"><span>חשבוניות של הספק נרשמות כהוצאה בסניף</span><select data-c="oxSupBr" data-id="${esc(u.id)}"><option value="">לא משויך (לפי זיהוי)</option>${brs().map(b=>`<option value="${esc(b.id)}"${u.br===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}</select></label>${u.offset?'<p class="note" style="margin:0">הזיכויים מהזמנות ששולמו בקישור של הספק מצטברים בכרטיס הקיזוז שלו.</p>':''}</div>`}catch(e){}return r}}
CHG.oxSupBr=el=>{const u=subById(el.dataset.id);if(!u)return;if(el.value&&brs().some(b=>b.id===el.value))u.br=el.value;else delete u.br;save();toast('נשמר')};
if(typeof brGuess==='function'){const g0=brGuess;brGuess=function(t){try{const u=t&&t.sub?subById(t.sub):null;if(u&&u.br&&!(t&&t.br)&&brList().some(b=>b.id===u.br))return{id:u.br,sure:true}}catch(e){}return g0(t)}}

/* 18:56: העברה פנימית בדוח "לפי סניף" – הזכות אצל ספק קיזוז שנוצלה (תשלום 'קיזוז' על חשבונית הספק) כשסניף ההכנסה ≠ סניף החשבונית.
   הקצאה: הזכות הוותיקה ביותר מנוצלת ראשונה (יתרת פתיחה – בלי סניף, לא מעבירה). החודש = תאריך הקיזוז. סך העסק = 0. שאר הדוחות לא משתנים. */
function brXfer(m){const N={};let any=false;
 for(const u of S.subs.filter(x=>x&&x.offset)){const src=[];const b0=typeof u.offBal0==='number'?u.offBal0:0;if(b0>0)src.push({br:null,left:b0,d:''});
  live().filter(t=>t.t==='inc'&&t.off&&t.off.sub===u.id&&+t.amt>0).sort((a,b)=>String(a.date).localeCompare(String(b.date))).forEach(t=>src.push({br:txBr(t),left:+t.amt,d:t.date}));
  const use=[];live().filter(t=>t.t==='exp'&&t.sub===u.id).forEach(t=>(t.pays||[]).forEach(p=>{if(p&&p.m==='קיזוז'&&+p.a>0)use.push({br:txBr(t),a:+p.a,d:String(p.d||t.date||'')})}));
  use.sort((a,b)=>a.d.localeCompare(b.d));let i=0;
  for(const x of use){let need=x.a;while(need>0.004&&i<src.length){const c=Math.min(need,src[i].left);if(src[i].br&&x.br&&src[i].br!==x.br&&x.d.startsWith(m)){N[src[i].br]=rnd((N[src[i].br]||0)-c);N[x.br]=rnd((N[x.br]||0)+c);any=true}src[i].left-=c;need-=c;if(src[i].left<=0.004)i++}}}
 return any?N:null}
if(typeof brTable==='function'){const bt0=brTable;brTable=function(m){const h=bt0(m);try{if(!h)return h;const X=brXfer(m);if(!X)return h;const E=brFil(),L=brList(),ids=new Set(L.map(b=>b.id));
  const rows=brAll().filter(b=>(ids.has(b.id)||(!brMineIds()&&live().some(t=>t.date.startsWith(m)&&txBr(t)===b.id)))&&(!E.length||E.includes(b.id)));
  const v=b=>X[b.id]||0,tot=rnd(rows.reduce((s,b)=>s+v(b),0));
  return h+`<div class="tw" style="margin-top:6px"><table id="brXfer"><thead><tr><th>העברה פנימית</th><th class="n">סכום</th></tr></thead><tbody>${rows.map(b=>`<tr><td>${esc(b.name)}</td><td class="n ${v(b)>=0?'pos':'neg'}"><bdi dir="ltr">${v(b)>0?'+':''}</bdi>${ils(v(b))}</td></tr>`).join('')}</tbody><tfoot><tr><th>סה״כ לעסק</th><th class="n">${ils(tot)}</th></tr></tfoot></table></div><p class="note">זכות אצל ספק קיזוז שנוצלה לחשבונית בסניף אחר. מתקזז לאפס ברמת העסק; לא נכלל בהכנסות ובהוצאות.</p>`}catch(e){return h}}}

/* ---------- fb/ord-catalog: קטגוריות, מחיר לסניף, סיטונאי, מארז/קרטון, סניף בית, ייבוא מלאי, העברות ----------
   מחיר בפועל: bp[סניף] ?? price (מוצר ישן בלי bp – כמו קודם). מחיר סיטונאי לא נמצא על מסמך המוצר: נטען דרך getWsPrices.
   מי רואה סיטונאי – נקבע בשרת (WS_SHOW ב-orders.js); כאן wsCan() רק מסתיר כפתור, ושתי הנקודות צריכות להשתנות יחד.
   ללקוח בהזמנה: draft().custId + draft().wholesale – ממולאים ע"י מסך הלקוחות (fb/ord-cust); כאן רק נקראים. */
const unitP=(p,br)=>{const v=p&&p.bp&&typeof p.bp==='object'?p.bp[br]:undefined;return typeof v==='number'?v:(+(p&&p.price)||0)};
const catNm=id=>{const c=(O.C||[]).find(x=>x.id===id);return c?c.name:''};
const topC=()=>(O.C||[]).filter(c=>!c.parent);
const subC=id=>(O.C||[]).filter(c=>c.parent===id);
const catBar=()=>{const T=topC();if(!T.length&&!mgr())return '';return `<div class="row" style="margin:8px 0">${T.length?`<label class="f grow" style="margin:0"><span>קטגוריה</span><select data-c="oxCF"><option value="">הכול</option>${T.map(c=>`<option value="${esc(c.id)}"${O.cf===c.id?' selected':''}>${esc(c.name)}</option>${subC(c.id).map(u=>`<option value="${esc(u.id)}"${O.cf===u.id?' selected':''}>– ${esc(u.name)}</option>`).join('')}`).join('')}</select></label>`:''}</div>
 <div class="row" style="margin-bottom:8px">${mgr()?'<button class="btn g s grow" data-a="oxCats">קטגוריות</button>':''}${mgr()?'':'<button class="btn g s grow" data-a="go" data-v="oxImp">ייבוא מלאי</button>'}${hasBr()&&brs().length>1?'<button class="btn g s grow" data-a="go" data-v="oxXfer">העברות</button>':''}</div>`};
const bcHit=(p,t)=>!!t&&(String(p.barcode||'')===t||(Array.isArray(p.bcx)&&p.bcx.includes(t))||String(p.sku||'')===t||String(p.cx||'')===t); // 17.11.2026: גם ברקוד נוסף / קוד פריט / קוד כספית
const stockM=ina=>(O.P||[]).filter(p=>(p.on===false)===!!ina&&(!O.dnF||p.dn)&&(!O.sq||String(p.name).includes(O.sq)||bcHit(p,O.sq.trim()))&&(!O.cf||p.cat===O.cf||p.sub===O.cf));
const stockL=()=>stockM(O.ina);
CHG.oxCF=el=>{O.cf=el.value;O.plN=0;rerender()};
const wsCan=()=>mgr()||!!(O.draft&&O.draft.custId&&O.draft.wholesale===true);
// טופס מוצר: קטגוריה/תת, מחיר שונה לסניף (נפתח לפי צורך), סיטונאי (מנהל ועובד עם ord), מארז, קרטון, סניף בית
/* 26.11.2026: קטגוריה חובה (גם בעריכה), תת קטגוריה רשות, ו"＋ חדשה" בתוך הטופס – cat-pick.js */
if(window.CatPick)CatPick.reg('ox',{cats:()=>{if(!Array.isArray(O.C))O.C=[];return O.C}});
const pExtH=p=>{const c=p&&p.cat||'',B=brs(),bp=p&&p.bp||{};
 const cs=window.CatPick?CatPick.h('ox',c,p&&p.sub):'';
 const bh=B.length>1?`<details${Object.keys(bp).length?' open':''}><summary class="note" style="min-height:44px;display:flex;align-items:center">מחיר שונה לסניף (ריק = מחיר המכירה)</summary>${B.map(b=>fld('מחיר ב'+esc(b.name)+' ₪','bp_'+b.id,bp[b.id]!=null?bp[b.id]:'','text','inputmode="decimal"')).join('')}</details>`:'';
 return cs+bh+`<div class="row"><label class="f grow"><span>כמות במארז</span><input name="pk" inputmode="numeric" value="${esc(p&&p.pk||'')}"></label><label class="f grow"><span>כמות בקרטון</span><input name="ct" inputmode="numeric" value="${esc(p&&p.ct||'')}"></label></div>`
 +(B.length>1?`<label class="f"><span>סניף הבית של הפריט</span><select name="home"><option value="">לא נקבע</option>${B.map(b=>`<option value="${esc(b.id)}"${p&&p.home===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}</select></label>`:'')
 +fld('מחיר סיטונאי ₪ (ריק = לא משתנה)','wp','','text','inputmode="decimal"')
 +/* סנכרון ספקים (19.11.2026): ספק המוצר, עם רשימת כל הספקים (כרטסת + מלאי). ריק = בלי ספק */`<label class="f"><span>ספק (רשות)</span><input name="sup" maxlength="60" list="oxPSupDL" autocomplete="off" value="${esc(p&&p.sup||'')}" placeholder="שם הספק"></label>${window.supDL?window.supDL('oxPSupDL'):''}`}; // 00:13: גם עובד עם ord
function pExtRead(f,x,isNew){const d={};if(window.CatPick&&f&&f.querySelector&&f.querySelector('.cpk')){const v=CatPick.val(f);if(!v.cat)throw new Error('בחרו קטגוריה למוצר (אפשר גם לפתוח קטגוריה חדשה)');d.cat=v.cat;d.sub=v.sub||null;
  const s=d.sub&&(O.C||[]).find(c=>c.id===d.sub);if(s&&s.parent!==d.cat)throw new Error('תת־הקטגוריה לא שייכת לקטגוריה שנבחרה')}
 const B=brs();if(B.length>1){const bp={};let any=false;for(const b of B){const v=String(x['bp_'+b.id]||'').trim();if(v){const n=num(v);if(!(n>=0))throw new Error('מחיר לסניף לא תקין');bp[b.id]=n;any=true}else if(!isNew)bp[b.id]=''}if(any||!isNew)d.bp=bp;d.home=x.home||null}
 for(const k of['pk','ct']){const v=String(x[k]||'').trim();if(v){const n=num(v);if(!(n>0)||!Number.isInteger(n))throw new Error('מארז/קרטון: מספר שלם');d[k]=n}else if(!isNew)d[k]=null}
 if(x.wp&&x.wp.trim()){const n=num(x.wp);if(!(n>=0))throw new Error('מחיר סיטונאי לא תקין');d.wp=n}
 /* 19.11.2026: שדה שלא קיים בטופס (קוד פריט) – לא נשלח, כדי שעריכה לא תמחק ערך מהייבוא */for(const k of['sku','sup']){if(!(k in x))continue;const v=String(x[k]||'').replace(/\s+/g,' ').trim();if(v)d[k]=v;else if(!isNew)d[k]=null}
 {const nt=String(x.note||'').trim();if(nt.length>500)throw new Error('הערות: עד 500 תווים');if(nt)d.note=nt;else if(!isNew)d.note=null}return d}

/* קטגוריות (מנהל) */
ACT.oxCats=()=>dlg(catsH());
const catsH=()=>`<h3>קטגוריות</h3><div style="max-height:45vh;overflow:auto">${topC().map(c=>`<div class="li" style="cursor:default"><div class="m"><b>${esc(c.name)}</b><small>${subC(c.id).map(u=>esc(u.name)).join(' · ')||'אין תת־קטגוריות'}</small></div></div>`).join('')||'<p class="note">עדיין אין קטגוריות</p>'}</div>
 <form data-f="oxCatF"><label class="f"><span>שם</span><input name="name" required maxlength="40"></label><label class="f"><span>תחת קטגוריה (לתת־קטגוריה)</span><select name="parent"><option value="">קטגוריה ראשית</option>${topC().map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label><div class="row"><button class="btn grow">הוסף</button><button type="button" class="btn g grow" data-a="closeDlg">סגור</button></div></form>`;
FRM.oxCatF=async f=>{const x=fd(f),b=f.querySelector('button');if(!x.name.trim())return;b.disabled=true;try{await fnCall('saveCat',{name:x.name.trim(),parent:x.parent||undefined});O.C=await runQ('cat',null,500).catch(()=>O.C);toast('נשמר');dlg(catsH())}catch(e){b.disabled=false;err(e)}};

/* מחיר סיטונאי בהזמנה: כפתור רק כשמותר (wsCan); המחירים נטענים מהשרת ומוחלים על שורות המוצרים */
{const n0=V.oxNew;V.oxNew=()=>{const r=n0();try{if(r&&r.h&&O.P&&wsCan())r.h=r.h.replace('<div class="sec"><h3>מוצרים</h3></div>',`<div class="sec"><h3>מוצרים</h3><button class="btn s g" data-a="oxWs">החל מחיר סיטונאי</button></div>`)}catch(e){}return r}}
ACT.oxWs=async el=>{const D=draft();el.disabled=true;try{const W=await wsLoad(D);let k=0;D.items.forEach(it=>{if(it.pid&&typeof W[it.pid]==='number'){it.price=String(W[it.pid]);it.auto=0;k++}});O.wsP=W;toast(k?'הוחל מחיר סיטונאי על '+k+' שורות':'אין מחיר סיטונאי למוצרים שבהזמנה');rerender()}catch(e){err(e)}finally{el.disabled=false}};
/* מנהל: כל המחירים, בעמודים (next) – בלי חיתוך. עובד: רק שורות ההזמנה, ללקוח שמקושר לטיוטה (reqId) */
async function wsLoad(D){if(mgr()){const W={};let a;for(let g=0;g<200;g++){const r=await fnCall('getWsPrices',a?{after:a}:{});Object.assign(W,r&&r.wp||{});if(!r||!r.next)break;a=r.next}return W}
 const pids=[...new Set(D.items.filter(it=>it.pid).map(it=>it.pid))].slice(0,100);if(!pids.length)return {};D.wsC=D.custId;const r=await fnCall('getWsPrices',{custId:D.custId,reqId:D.req,pids});return r&&r.wp||{}}

/* העברות בין סניפים: רשימה + העברה ידנית */
V.oxXfer=()=>{const T='העברות בין סניפים';if(!on())return deny(T);if(!O.P){load();return loading(T)}if(O.sc)return scV(T);if(O.xf===undefined){O.xf=null;xfLoad()}
 const XW={order:'הזמנה',cancel:'ביטול הזמנה',edit:'עריכת הזמנה',manual:'ידנית'};
 return{t:T,s:'סחורה שעברה מסניף לסניף',h:`<button class="btn w" data-a="oxXfNew">העברה ידנית</button><div class="sec"><h3>אחרונות</h3></div>${O.xf?O.xf.map(x=>`<div class="li" style="cursor:default"><div class="m"><b>${esc(x.name)}</b><small>${tm(x.at)} · ${esc(bn(x.from))} ← ${esc(bn(x.to))} · ${XW[x.why]||esc(x.why)}${x.no?' · הזמנה #'+x.no:''}${x.note?' · '+esc(x.note):''}</small></div><b class="a">${n3(x.qty)}</b></div>`).join('')||'<div class="empty">אין העברות</div>':'<p class="note">טוען…</p>'}`}};
async function xfLoad(){try{const m=mine()&&hasBr()?mine().slice(0,30):null;
 /* עובד עם סניפים מוגבלים: שתי שאילתות (מקור / יעד בסניפים שלו) – כך החוקים מאשרים את הרשימה */
 const inF=f=>({fieldFilter:{field:{fieldPath:f},op:'IN',value:{arrayValue:{values:m.map(x=>({stringValue:x}))}}}});
 const L0=m?[].concat(...await Promise.all([runQ('xfer',inF('from'),300),runQ('xfer',inF('to'),300)])):await runQ('xfer',null,300);
 const L=[...new Map(L0.map(x=>[x.id,x])).values()];O.xf=L.sort((a,b)=>b.at-a.at).slice(0,150)}catch(e){O.xf=[]}if(cur().v==='oxXfer'&&!typing())rerender()}
ACT.oxXfNew=()=>{const B=brs(),M=mine(),F=M?B.filter(b=>M.includes(b.id)):B;if(!F.length)return toast('אין סניף מקור שמשויך אליך');
 dlg(`<h3>העברה ידנית</h3><form data-f="oxXfF"><input type="hidden" name="req" value="${rid()}"><label class="f"><span>מוצר</span><select name="pid" required><option value="">בחר</option>${(O.P||[]).map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>
 <div class="row"><label class="f grow"><span>מסניף</span><select name="from">${F.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label><label class="f grow"><span>לסניף</span><select name="to">${B.map((b,i)=>`<option value="${esc(b.id)}"${i===1?' selected':''}>${esc(b.name)}</option>`).join('')}</select></label></div>
 <label class="f"><span>כמות</span><input name="qty" inputmode="decimal" required></label><label class="f"><span>הערה (רשות)</span><input name="note" maxlength="200"></label><div class="row"><button class="btn grow">העבר</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.oxXfF=async f=>{const x=fd(f),v=num(x.qty);if(!x.pid)return toast('בחר מוצר');if(x.from===x.to)return toast('סניף המקור והיעד זהים');if(!(v>0))return toast('כמות לא תקינה');const b=f.querySelector('button');b.disabled=true;
 try{const r=await fnCall('transferStock',{reqId:x.req,pid:x.pid,from:x.from,to:x.to,qty:v,note:x.note||undefined});closeDlg();toast(r&&r.warn?'הועבר. שים לב: בסניף המקור המלאי במינוס':'הועבר');O.xf=undefined;await load(true)}catch(e){b.disabled=false;err(e)}};

/* ייבוא מלאי (מנהל, ועובד עם ord – כולל סיטונאי ועלות, 00:12): קובץ ← התאמת עמודות (נזכרת) ← תצוגה מקדימה עם שורות שגויות ← ייבוא במנות של 200 */
const IMF0=[['name','שם המוצר',1],['price','מחיר מכירה',1],['barcode','ברקוד'],['qty','כמות'],['cat','קטגוריה'],['sub','תת־קטגוריה'],['wp','מחיר סיטונאי'],['cost','מחיר עלות'],['costx','עלות לפני מע"מ'],['pk','כמות במארז'],['ct','כמות בקרטון'],['sku','קוד פריט'],['sup','ספק'],['note','הערות']];
const IMF=IMF0; // 00:12: גם עובד מייבא סיטונאי ועלות
const IMK='lp-ox-imp-map';
const imMap0=()=>{try{return JSON.parse(localStorage.getItem(IMK)||'{}')||{}}catch(e){return{}}};
V.oxImp=()=>{const T='ייבוא מלאי';if(!on())return deny(T);if(!O.P){load();return loading(T)}if(O.sc)return scV(T);const I=O.im;
 if(!I)return{t:T,s:'Excel או CSV',h:`${impCardH('prod')}<div class="card"><p class="note" style="margin-top:0">שורה ראשונה = כותרות. אחרי בחירת הקובץ בוחרים איזו עמודה היא איזה שדה. מוצר קיים (לפי ברקוד, ואם אין – לפי שם מדויק) מתעדכן ולא נוצר פעמיים.</p><label class="btn w" style="display:flex;align-items:center;justify-content:center">בחר קובץ<input type="file" accept=".xlsx,.xls,.csv" data-c="oxImpFile" style="position:absolute;opacity:0;width:1px;height:1px"></label></div>`};
 const opt=(k)=>`<option value="">— לא לייבא —</option>${I.head.map((h,i)=>`<option value="${i}"${String(I.map[k])===String(i)?' selected':''}>${esc(String(h||'עמודה '+(i+1)))}</option>`).join('')}`;
 const pv=imRows(),bad=pv.filter(r=>r.err),good=pv.length-bad.length;
 return{t:T,s:esc(I.file),h:`<div class="card"><b>התאמת עמודות</b>${IMF.map(([k,l,req])=>`<label class="f"><span>${l}${req?' (חובה)':''}</span><select data-c="oxImpMap" data-k="${k}">${opt(k)}</select></label>`).join('')}</div>
 ${hasBr()?`<label class="f"><span>הכמות נכנסת לסניף</span><select data-c="oxImpBr">${myBr().map(b=>`<option value="${esc(b.id)}"${I.br===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}</select></label>`:''}
 <label class="cb" style="min-height:44px;display:flex;align-items:center;gap:6px"><input type="checkbox" data-c="oxImpAdd"${I.add?' checked':''}> הוסף כמות גם למוצרים קיימים (בלי סימון – מוצר קיים מתעדכן בשם/מחיר בלבד)</label>
 <label class="cb" style="min-height:44px;display:flex;align-items:center;gap:6px"><input type="checkbox" data-c="oxImpSkip"${I.skip?' checked':''}> דלג על מוצרים שכבר קיימים (לא לשנות בהם כלום – רק להוסיף מוצרים חדשים)</label>
 <div class="card"><b>${good} שורות תקינות</b>${bad.length?` · <span class="neg">${bad.length} שגויות (לא ייובאו)</span>`:''}<div style="max-height:40vh;overflow:auto;margin-top:6px">${pv.slice(0,60).map(r=>`<div class="note" style="padding:4px 0;border-bottom:1px solid var(--line)${r.err?';color:var(--neg,#e66)':''}">${r.n}. ${esc(r.o.name||'')} · ${esc(String(r.o.price!=null?r.o.price:''))}${r.o.qty?' · כמות '+esc(String(r.o.qty)):''}${r.err?' – '+esc(r.err):''}</div>`).join('')}${pv.length>60?`<p class="note">ועוד ${pv.length-60} שורות…</p>`:''}</div></div>
 <button class="btn w" data-a="oxImpGo"${good?'':' disabled'}>ייבא ${good} שורות</button><button class="btn g w" style="margin-top:8px" data-a="oxImpX">קובץ אחר</button>`}};
CHG.oxImpFile=async el=>{const f=el.files&&el.files[0];if(!f)return;try{if(/\.pdf$/i.test(f.name))throw new Error('ייבוא מלאי – רק Excel או CSV');const T=await readTable(f);const rows=(T||[]).filter(r=>Array.isArray(r)&&r.some(c=>String(c).trim()));if(rows.length<2)throw new Error('בקובץ אין שורות מתחת לכותרות');
 const head=rows[0].map(c=>String(c==null?'':c).trim()),M0=imMap0(),map={};for(const[k]of IMF){const v=M0[k];const i=v?head.indexOf(v):-1;if(i>-1)map[k]=i};/* 10.11: זיהוי אוטומטי לפי שם הכותרת כשאין התאמה שמורה */const IMG={name:/^(שם ?ה?(מוצר|פריט)|שם|מוצר|פריט|תיאור)$/,price:/^(מחיר( מכירה| לצרכן)?)$/,barcode:/^(ברקוד|מק"?ט ברקוד|barcode)$/i,qty:/^(כמות|מלאי|כמות במלאי|יתרה)$/,cat:/^קטגוריה$/,sub:/^תת.?קטגוריה$/,wp:/^מחיר סיטונאי$/,cost:/^(עלות|מחיר עלות|מחיר קנייה)$/,costx:/^(עלות|מחיר) (לפני|ללא) מע["״”']?מ$/,note:/^(הערות|הערה|תיאור נוסף)$/,pk:/^כמות במארז$/,ct:/^כמות בקרטון$/};const used=new Set(Object.values(map));for(const[k]of IMF){if(map[k]!=null||!IMG[k])continue;const i=head.findIndex((h,j)=>!used.has(j)&&IMG[k].test(h));if(i>-1){map[k]=i;used.add(i)}}
 O.im={file:f.name,head,rows:rows.slice(1),map,br:hasBr()?(SBR||(myBr()[0]||{}).id||''):'',add:false,req:rid()};rerender()}catch(e){err(e)}};
CHG.oxImpMap=el=>{const I=O.im;if(!I)return;if(el.value==='')delete I.map[el.dataset.k];else I.map[el.dataset.k]=+el.value;I.req=rid();const m={};for(const[k,i]of Object.entries(I.map))m[k]=I.head[i];try{localStorage.setItem(IMK,JSON.stringify(m))}catch(e){}rerender()};
CHG.oxImpBr=el=>{if(O.im){O.im.br=el.value;O.im.req=rid()}};
CHG.oxImpAdd=el=>{if(O.im){O.im.add=el.checked;if(el.checked)O.im.skip=false;O.im.req=rid();rerender()}};
CHG.oxImpSkip=el=>{if(O.im){O.im.skip=el.checked;if(el.checked)O.im.add=false;O.im.req=rid();rerender()}};
ACT.oxImpX=()=>{O.im=null;rerender()};
const cellN=v=>{if(typeof v==='number')return v;const s=String(v==null?'':v).replace(/[₪\s,]/g,'');if(s==='')return null;return /^-?\d+(\.\d+)?$/.test(s)?+s:NaN};
function imRows(){const I=O.im,M=I.map,out=[];if(M.name==null||M.price==null)return I.rows.map((r,i)=>({n:i+2,o:{},err:'יש לבחור עמודות לשם ולמחיר'}));
 I.rows.forEach((r,i)=>{const g=k=>M[k]==null?'':r[M[k]];const o={name:String(g('name')).trim()},e=[];if(!o.name)e.push('חסר שם');
  const pr=cellN(g('price'));if(pr==null||isNaN(pr)||pr<0)e.push('מחיר לא תקין');else o.price=pr;
  const bc=String(g('barcode')).trim();if(bc){if(/^[0-9A-Za-z-]{3,30}$/.test(bc))o.barcode=bc;else e.push('ברקוד לא תקין')}
  for(const k of['qty','wp','cost','pk','ct']){if(M[k]==null)continue;const v=cellN(g(k));if(v==null)continue;if(isNaN(v)||v<0||((k==='pk'||k==='ct')&&!Number.isInteger(v)))e.push(IMF.find(x=>x[0]===k)[1]+' לא תקין');else if(v||k==='wp'||k==='cost')o[k]=v}
  if(M.costx!=null){const v=cellN(g('costx'));if(v!=null){if(isNaN(v)||v<0)e.push('עלות לפני מע"מ לא תקינה');else if(o.cost==null)o.cost=incVat(v)}}/* אם יש גם כולל מע"מ – הוא גובר */
  for(const[k,l,mx]of[['sku','קוד פריט',30],['sup','ספק',60]]){if(M[k]==null)continue;const v=String(g(k)).replace(/\s+/g,' ').trim();if(v.length>mx)e.push(l+': עד '+mx+' תווים');else if(v)o[k]=v}
  if(M.note!=null){const v=String(g('note')).replace(/\s+/g,' ').trim();if(v.length>500)e.push('הערות: עד 500 תווים');else if(v)o.note=v}
  for(const k of['cat','sub']){const v=String(g(k)).trim();if(v)o[k]=v.slice(0,40)}if(o.sub&&!o.cat)e.push('תת־קטגוריה בלי קטגוריה');
  out.push({n:i+2,o,err:e.join(', ')})});return out}
ACT.oxImpGo=async el=>{const I=O.im;if(!I)return;const R=imRows().filter(r=>!r.err),G=R.map(r=>r.o);if(!G.length)return;if(hasBr()&&!I.br&&(G.some(o=>o.qty)||!mgr()))return toast('בחר סניף');el.disabled=true;
 if(mgr()){try{await impSend('prod',G,R.map(r=>r.n),Object.assign({addQty:!!I.add&&!I.skip},I.skip?{skipEx:true}:{},hasBr()?{br:I.br}:{}),el,I.req.slice(1,21));O.im=null;rerender();toast('הקובץ נשלח לשרת – אפשר לצאת מהאפליקציה. ההתקדמות מוצגת כאן')}catch(e){el.disabled=false;el.textContent='נסה שוב';err(e)}return} /* 11.11.2026: מנהל – ייבוא ברקע בשרת (startImport). עובד – כמו קודם */
 let a=0,u=0,b=0,sk=0;try{for(let k=0;k<G.length;k+=200){el.textContent='מייבא… '+Math.min(k+200,G.length)+'/'+G.length;const r=await fnCall('importProducts',{reqId:(I.req+'_'+(k/200)).slice(0,40),br:hasBr()?I.br:undefined,addQty:!!I.add&&!I.skip,skipEx:I.skip?true:undefined,rows:G.slice(k,k+200)});a+=r.added||0;u+=r.updated||0;sk+=r.same||0;b+=(r.bad||[]).length}
  O.im=null;toast(`יובא: ${a} חדשים, ${u} עודכנו${sk?', '+sk+' דולגו (קיימים)':''}${b?', '+b+' נדחו':''}`);await load(true);rerender()}catch(e){el.disabled=false;el.textContent='נסה שוב';err(e)}};
/* ---------- ייבוא ברקע (11.11.2026, שלב 3) ----------
   מנהל: הקובץ (אחרי התאמת העמודות והבדיקה במכשיר) נשלח לשרת ב-startImport, 200 שורות בקריאה, עם מזהה עבודה אחד. השרת מייבא לבד –
   אפשר לצאת מהאפליקציה. השורות לא נשמרות במכשיר בשום שלב (רק בזיכרון עד סוף השליחה). שליחה חוזרת של חלק (ניתוק) לא מכפילה (השרת מזהה).
   כרטיס התקדמות (רשימת הלקוחות, ייבוא המלאי, מרכז הייבוא) קורא את impJobs – מונים בלבד, מנהל בלבד (חוקים). מתעדכן כל 4 שניות רק
   כשיש ייבוא פעיל והמסך פתוח; כשחוזרים לאפליקציה – מיד. "נסה שוב" לחלקים שנכשלו – startImport {retry}. "סגור" – רק מסתיר (מזהים במכשיר). */
const IMP={L:null,busy:0,at:0,tm:0,iv:4000,sig:''},IHK='lp-imp-hide',IKN={cust:'לקוחות',prod:'מוצרים ומלאי'};
const impJid=()=>{const a=new Uint8Array(20),c='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';crypto.getRandomValues(a);return [...a].map(x=>c[x%62]).join('')};
const impErr=e=>e&&e.offline?new Error('לא הצלחנו להגיע לשירות הייבוא בשרת. בדקו את החיבור לאינטרנט. אם יש חיבור – ייתכן ששירות הייבוא עוד לא הופעל בשרת: פנו למנהל המערכת.'):e;
/* סבב 2: מזהה העבודה קבוע לקובץ (נגזר מ-req, שמתחלף רק בקובץ/התאמה/סניף/"הוסף כמות" חדשים) – "נסה שוב" אחרי תקלה בשליחה שולח שוב עם אותו מזהה, והשרת מדלג על חלקים שכבר קיבל (לא מכפיל כמות ולא פותח עבודה נוספת) */
async function impSend(kind,rows,ns,opt,el,job){if(!/^[A-Za-z0-9]{20}$/.test(job||''))job=impJid();const N=200;
 for(let at=0;at<rows.length;at+=N){if(el)el.textContent='שולח לשרת… '+Math.min(at+N,rows.length)+'/'+rows.length;
  for(let k=0;;k++){try{await fnCall('startImport',Object.assign({job,kind,total:rows.length,at,rows:rows.slice(at,at+N),ns:ns.slice(at,at+N)},opt||{}));break}catch(e){if(!e.offline||k>=2)throw impErr(e);await new Promise(r=>setTimeout(r,1500*(k+1)))}}}
 IMP.at=0;impLoad(true);return job}
const impHid=()=>{try{const a=JSON.parse(localStorage.getItem(IHK)||'[]');return Array.isArray(a)?a:[]}catch(e){return[]}};
const impView=()=>['ocList','oxImp','imp'].includes(cur().v);
/* סבב 2: "נתקע" = בייבוא, ושום דבר לא התקדם 10 דקות (חלק שלא הופעל בשרת). מוצג עם "נסה שוב" (השרת מפעיל אותו מחדש), ולא נבדק יותר אוטומטית */
const impStuck=j=>j.st==='run'&&Date.now()-(j.upd||j.t||0)>6e5;
const impAct=j=>(j.st==='run'&&!impStuck(j))||(j.st==='up'&&Date.now()-(j.upd||j.t||0)<6e5);
async function impLoad(force){if(!mgr()||!bzF('orders')||IMP.busy||(!force&&IMP.L&&Date.now()-IMP.at<3000))return;IMP.busy=1;const was=IMP.L;
 try{const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'impJobs'}],orderBy:[{field:{fieldPath:'t'},direction:'DESCENDING'}],limit:5}})});
  IMP.L=(r||[]).filter(x=>x.document).map(x=>dec(x.document));IMP.at=Date.now();
  if(was)IMP.L.forEach(j=>{const o=was.find(x=>x.id===j.id);if(o&&impAct(o)&&!impAct(j)){if(j.k==='prod')load(true);else if(window.__ocLoad)window.__ocLoad(true)}})} // הסתיים עכשיו – רענון הרשימה
 catch(e){IMP.L=IMP.L||[]}finally{IMP.busy=0;const el=document.getElementById('impc');if(el)el.innerHTML=impIn(el.dataset.k);clearTimeout(IMP.tm);const A=IMP.L.filter(impAct),sg=A.map(j=>j.id+':'+((j.dn||0)+(j.fr||0))+':'+(j.recv||0)).join();IMP.iv=sg&&sg===IMP.sig?Math.min(IMP.iv*2,60000):4000;IMP.sig=sg;/* סבב 2: בלי התקדמות – בדיקה פחות תכופה (4→8→…→60 שניות) */if(A.length&&!document.hidden&&impView())IMP.tm=setTimeout(()=>impLoad(true),IMP.iv)}}
function impRow(j){const c=j.cnt||{},tot=j.total||0,dn=(j.dn||0)+(j.fr||0),stale=j.st==='up'&&!impAct(j),end=j.st==='done'||j.st==='part',B=Array.isArray(j.bad)?j.bad:[],F=Array.isArray(j.fail)?j.fail:[];
 const stuck=impStuck(j),head=j.st==='done'?'הסתיים':j.st==='part'?'הסתיים – חלק לא יובא':stale?'השליחה לא הושלמה':stuck?'נתקע':j.st==='up'?'שולח לשרת…':'מייבא בשרת…';
 return `<div class="card" style="margin-bottom:8px"><b>ייבוא ${IKN[j.k]||''}: ${head}</b><p class="note" style="margin:4px 0">${dn} מתוך ${tot} שורות${tot?' ('+Math.round(dn*100/tot)+'%)':''} · ${tm(j.t)}</p>
 <p style="margin:4px 0">חדשים: <b>${c.c||0}</b> · עודכנו: <b>${c.u||0}</b>${j.k==='cust'?` · ללא שינוי: <b>${c.s||0}</b>`:c.s?` · דולגו (קיימים): <b>${c.s}</b>`:''}${c.b?` · שגויות: <b>${c.b}</b>`:''}</p>
 ${impAct(j)?'<p class="note" style="margin:4px 0">אפשר לצאת מהאפליקציה – הייבוא ממשיך בשרת.</p>':''}
 ${stale?`<p class="note" style="margin:4px 0">רק חלק מהקובץ הגיע לשרת (האפליקציה נסגרה או החיבור נותק בזמן השליחה). מה שהגיע – יובא. כדי להשלים, בחרו את הקובץ שוב: ${j.k==='cust'?'לקוחות קיימים לא יוכפלו':'מוצרים קיימים לא יוכפלו'+(j.addQty?', אבל הכמות של שורות שכבר יובאו תתווסף שוב':'')}.</p>`:''}
 ${B.length?`<details><summary class="note" style="min-height:44px;display:flex;align-items:center;cursor:pointer">שורות שגויות (${c.b>B.length?B.length+' מתוך '+c.b:B.length})</summary>${B.slice(0,50).map(b=>`<p class="note" style="margin:2px 0">שורה ${esc(String(b.n))}: ${esc(b.m||b.r||'')}</p>`).join('')}</details>`:''}
 ${stuck?'<p class="note" style="margin:4px 0;color:var(--bad)">אין התקדמות כבר יותר מ-10 דקות. "נסה שוב" יפעיל את הייבוא מחדש בשרת – שורות שכבר יובאו לא יוכפלו.</p>':''}
 ${F.length?`<p class="note" style="margin:4px 0;color:var(--bad)">${j.fr||0} שורות לא יובאו בגלל תקלה.</p>`:''}${F.length||stuck?`<button class="btn w" data-a="impRetry" data-id="${esc(j.id)}">נסה שוב</button>`:''}
 ${end||stale?`<button class="btn g s w" style="margin-top:6px" data-a="impHide" data-id="${esc(j.id)}">סגור</button>`:''}</div>`}
const impIn=k=>{const h=impHid();return (IMP.L||[]).filter(j=>(!k||j.k===k)&&!h.includes(j.id)&&(impAct(j)||Date.now()-(j.fin||j.upd||j.t||0)<864e5)).map(impRow).join('')};
function impCardH(k){if(!mgr()||!bzF('orders'))return '';if(!IMP.L||Date.now()-IMP.at>15000)setTimeout(()=>impLoad(),0);return `<div id="impc" data-k="${k||''}">${impIn(k)}</div>`}
window.impCardH=impCardH;window.__imp={send:impSend,load:impLoad,iv:()=>IMP.iv};
ACT.impRetry=async el=>{el.disabled=true;try{const r=await fnCall('startImport',{retry:el.dataset.id});toast(r&&r.n?'נשלח שוב לשרת':'אין חלקים לנסות שוב – הייבוא מתקדם');IMP.iv=4000;IMP.sig='';await impLoad(true)}catch(e){el.disabled=false;err(impErr(e))}};
ACT.impHide=el=>{try{localStorage.setItem(IHK,JSON.stringify(impHid().concat([el.dataset.id]).slice(-30)))}catch(e){}const c=document.getElementById('impc');if(c)c.innerHTML=impIn(c.dataset.k)};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&impView())impLoad(true)});
/* ---------- רווחיות הזמנות (12.11.2026). מתג ordP ("רווחיות הזמנות"); מנהל – תמיד. העלות של כל שורה נשמרת בהזמנה (it.c) ברגע ההזמנה;
   הזמנה ישנה בלי c – העלות הנוכחית. שורה בלי עלות: ordcfg/main.nc ('skip' = לא נספרת ומסומנת, ברירת מחדל; 'zero' = עלות 0).
   הסיכום לתקופה – בשרת (ordProfit, נאכף שם לפי המתג והסניפים). הרווח = הסכום ששולם בפועל פחות העלות (כולל מע"מ), ולצדו לפני מע"מ. ---------- */
const prOk=()=>on()&&(mgr()||wp('ordP'));
const ncOf=()=>O.cfg&&O.cfg.nc==='zero'?'zero':'skip';
/* אותה נוסחה כמו בשרת (functions/lib/ord-profit.js, profitOf), באגורות */
const ordProfitOf=o=>{let cost=0,skip=0,miss=0,deal=0;const nc=ncOf();for(const it of o.items||[]){if(!it)continue;const qt=typeof it.qty==='number'?it.qty:0,pr=typeof it.price==='number'?it.price:0;if(typeof it.dq==='number'&&it.dq>0&&typeof it.du==='number'&&it.du>0)deal+=Math.round(it.dq*it.du*100);const c=typeof it.c==='number'?it.c:(it.pid?costOf(it.pid):null);if(c==null){miss++;if(nc!=='zero')skip+=Math.round(qt*pr*100)}else cost+=Math.round(qt*c*100)}const t0=Math.round((typeof o.total==='number'?o.total:0)*100),vm=(o.vm==='ex'||o.vm==='inc')&&typeof o.gross==='number',total=vm?Math.round(o.gross*100):t0;if(vm&&skip)skip=t0?Math.round(skip*total/t0):0;return Object.assign({total,cost,profit:total-skip-cost,miss},deal?{deal}:{})}; /* 15.12.2026: deal – רווח ממבצע בקנייה (כמו ord-profit.js) */ // סבב 2: כמו ord-profit.js (gross בהזמנה עם vm)
const exV=a=>ils(r2(a/(1+vatP()/100)));
const vatSplit=(o,p)=>{const v=typeof o.vr==='number'&&o.vr>=0&&o.vr<=100?o.vr:vatP(),ex=r2(p/(1+v/100));return{ex,vat:r2(p-ex)}}; // סבב משוב 1: רווח לפני מע"מ + מע"מ (סכומם = הרווח כולל מע"מ)
const missH=n=>n?`<p class="note" style="margin:4px 0 0">חסר מחיר עלות ב-${n} שורות – ${ncOf()==='zero'?'נחשבו בעלות 0':'לא נספרו ברווח'}</p>`:'';
const noC=(o,r)=>ncOf()!=='zero'&&r.miss>0&&r.miss>=(o.items||[]).filter(Boolean).length,NOC='<p class="note" style="margin:4px 0 0">אין מחיר עלות לאף פריט בהזמנה – אי אפשר לחשב רווח.</p>';
const profH=o=>{if(!prOk()||o.status==='cancel')return'';const r=ordProfitOf(o);if(noC(o,r))return`<div class="card" id="oxprof">${NOC}</div>`;return`<div class="card" id="oxprof"><div class="row" style="justify-content:space-between"><span>עלות</span><b>${ils(r.cost/100)}</b></div><div class="row" style="justify-content:space-between;margin-top:4px"><b>רווח (לפני מע"מ)</b><b class="amt ${r.profit<0?'neg':'pos'}">${ils(vatSplit(o,r.profit/100).ex)}</b></div><p class="note" style="margin:4px 0 0">מע"מ: ${ils(vatSplit(o,r.profit/100).vat)}</p>${(r.deal||0)>0?`<div class="row" style="justify-content:space-between;margin-top:4px"><span>רווח נוסף ממבצע בקנייה (לפני מע"מ)</span><b class="amt pos">${ils(vatSplit(o,r.deal/100).ex)}</b></div>`:''}${missH(r.miss)}</div>`};
/* 12.11.2026: חלונית חגיגית אחרי "שולם" – בצבעי האפליקציה (--acc/--card), סכום גדול עם מונה שעולה מ-0 (מכבד "הפחתת תנועה"), ושורת עידוד מתחלפת.
   הפסד / אין עלות – טקסט ניטרלי בלי עידוד. #oxpaidp מכיל בסוף את הסכום */
const CHEER=['עבודה מצוינת – ככה בונים עסק.','עוד הזמנה מוצלחת. כל הכבוד!','יפה מאוד! הלקוחות מרגישים את השירות שלך.','עוד צעד קדימה. ממשיכים ככה!','מכירה טובה. תודה על ההשקעה!'];
let CHI=-1;const cheer=()=>{let i=Math.floor(Math.random()*CHEER.length);if(i===CHI)i=(i+1)%CHEER.length;CHI=i;return CHEER[i]};
const countUp=(el,to)=>{const fin=ils(to);let rm=false;try{rm=matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){}if(!el||rm||!window.requestAnimationFrame||!(to>0)){if(el)el.textContent=fin;return}
 let t0=null,n=0;const D=800;el.textContent=ils(0);const st=t=>{if(!el.isConnected)return;n++;if(t0==null)t0=t;const k=Math.min(1,Math.max((t-t0)/D,n/60));if(k>=1){el.textContent=fin;return}const e=1-Math.pow(1-k,3);el.textContent=ils(Math.round(to*e*100)/100);requestAnimationFrame(st)};requestAnimationFrame(st);
 setTimeout(()=>{if(el.isConnected)el.textContent=fin},D+400)}; // ביטחון: הערך הסופי תמיד מוצג
const paidProf=id=>{if(!prOk())return;const o=(O.L||[]).find(x=>x.id===id);if(!o)return;const r=ordProfitOf(o);if(noC(o,r))return dlg(`<h3>ההזמנה שולמה</h3>${NOC}<button class="btn w" data-a="closeDlg">סגור</button>`);
 const vs=vatSplit(o,(r.profit+(r.deal||0))/100),p=vs.ex,good=p>0;/* 15.12.2026: כולל רווח ממבצע בקנייה */
 dlg(`<div class="card" id="oxpaidc" style="border:2px solid var(--acc);background:var(--card);text-align:center;margin:0 0 10px;padding:18px 12px"><h3 style="margin:0 0 6px;color:var(--acc)">${good?'כל הכבוד! ההזמנה שולמה':'ההזמנה שולמה'}</h3>
 <p class="note" style="margin:0">${good?'סך הכול הרווחת':p<0?'סך הכול הפסד בהזמנה':'סך הכול רווח'}</p><b id="oxpaidp" class="${p<0?'neg':''}" style="display:block;font-size:2.2rem;line-height:1.2;margin:4px 0;${p<0?'':'color:var(--acc)'}">${ils(p)}</b>
 ${(r.deal||0)>0?`<p class="note" style="margin:0">כולל ${ils(vatSplit(o,r.deal/100).ex)} רווח ממבצע בקנייה</p>`:''}${good?`<p style="margin:6px 0 0;font-weight:600" id="oxcheer">${esc(cheer())}</p>`:''}</div>
 <p class="note" style="margin:4px 0">מכירה ${ils(r.total/100)} · עלות ${ils(r.cost/100)} · רווח לפני מע"מ · מע"מ: ${ils(vs.vat)}</p>${missH(r.miss)}<button class="btn w" data-a="closeDlg">סגור</button>`);
 if(good)countUp(document.getElementById('oxpaidp'),p)};
const ilD=t=>new Date(t).toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'});
const dAdd=(d,n)=>{const[y,m,x]=d.split('-').map(Number);return new Date(Date.UTC(y,m-1,x+n)).toISOString().slice(0,10)};
const PFK=[['today','היום'],['yest','אתמול'],['week','השבוע'],['month','החודש'],['pmonth','חודש קודם'],['custom','תאריכים אחרים']];
const pfRange=k=>{const t=ilD(Date.now());if(k==='yest'){const y=dAdd(t,-1);return[y,y]}if(k==='week')return[dAdd(t,-new Date(t+'T12:00:00Z').getUTCDay()),t];if(k==='month')return[t.slice(0,8)+'01',t];if(k==='pmonth'){const f=dAdd(t.slice(0,8)+'01',-1);return[f.slice(0,8)+'01',f]}return[t,t]};
const PF=()=>O.pf||(O.pf={k:'today',from:ilD(Date.now()),to:ilD(Date.now()),paid:false,br:'',r:null,b:0,err:''});
/* כל טעינה מקבלת מספר; תשובה של טעינה ישנה (התקופה/הסינון השתנו בינתיים) – לא מוצגת */
async function pfLoad(){const P=PF(),n=P.seq=(P.seq||0)+1;P.b=1;P.err='';P.r=null;if(cur().v==='oxProf')rerender();let r=null,e0='';try{r=await fnCall('ordProfit',Object.assign({from:P.from,to:P.to,paid:P.paid},P.br?{br:P.br}:{}))}catch(e){e0=e.message||'הטעינה נכשלה'}if(n!==P.seq)return;P.r=r;P.err=e0;P.b=0;if(cur().v==='oxProf')rerender()}
/* הזמנה ישנה שלא ברשימה הטעונה (500 האחרונות) – נטענת לפני הפתיחה */
ACT.oxPfGo=async el=>{const id=el.dataset.id;if(!(O.L||[]).some(x=>x.id===id)){try{const d=dec(await fsx('/ord/'+id));(O.L=O.L||[]).push(d)}catch(e){return err(e)}}go('oxOrd',id)};
ACT.oxPfK=el=>{const P=PF();P.k=el.dataset.k;if(P.k!=='custom'){[P.from,P.to]=pfRange(P.k);pfLoad()}else rerender()};
ACT.oxPfPaid=()=>{const P=PF();P.paid=!P.paid;pfLoad()};
ACT.oxPfBr=el=>{PF().br=el.dataset.id||'';pfLoad()};
ACT.oxPfRe=()=>pfLoad();
FRM.oxPfF=f=>{const x=fd(f),P=PF(),ok=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'');if(!ok(x.from)||!ok(x.to))return toast('בחר תאריכים');if(x.to<x.from)return toast('תאריך הסיום לפני תאריך ההתחלה');P.from=x.from;P.to=x.to;pfLoad()};
CHG.oxNc=async el=>{const v=el.value==='zero'?'zero':'skip';el.disabled=true;try{await fnCall('setOrderCfg',{nc:v});O.cfg=Object.assign(O.cfg||{},{nc:v});toast('נשמר');pfLoad()}catch(e){err(e)}finally{el.disabled=false}};
V.oxProf=()=>{const T='רווחיות הזמנות';if(!prOk())return{t:T,h:'<div class="empty">אין לך הרשאה לרווחיות הזמנות</div>'};if(!O.L&&!O.busy)load();const P=PF();if(!P.r&&!P.b&&!P.err)setTimeout(pfLoad,0);
 const B=myBr(),chip=(a,k,on,l,x)=>`<button class="chip ${on?'on':''}" data-a="${a}" ${x||''} aria-pressed="${on}">${l}</button>`;
 const kc=`<div class="chips scroll-x nw" role="group" aria-label="תקופה" style="margin:8px 0">${PFK.map(([k,l])=>chip('oxPfK',k,P.k===k,l,`data-k="${k}"`)).join('')}</div>`;
 const cf=P.k==='custom'?`<form data-f="oxPfF" class="card" style="margin:8px 0"><div class="row" style="flex-wrap:wrap;gap:8px"><label class="f grow"><span>מתאריך</span><input type="date" name="from" value="${esc(P.from)}" required></label><label class="f grow"><span>עד תאריך</span><input type="date" name="to" value="${esc(P.to)}" required></label></div><button class="btn w">הצג</button></form>`:'';
 const bc=`<div class="chips scroll-x nw" role="group" aria-label="סינון" style="margin:8px 0">${chip('oxPfPaid','',P.paid,'רק הזמנות ששולמו')}${B.length>1?chip('oxPfBr','',!P.br,'כל הסניפים','data-id=""')+B.map(b=>chip('oxPfBr','',P.br===b.id,esc(b.name),`data-id="${esc(b.id)}"`)).join(''):''}</div>`;
 const rg=P.from===P.to?dfmt(P.from):dfmt(P.from)+' – '+dfmt(P.to),R=P.r;
 const body=P.b&&!R?'<p class="note" style="padding:16px">טוען…</p>':P.err?`<div class="card"><p class="note">${esc(P.err)}</p><button class="btn g" data-a="oxPfRe">נסה שוב</button></div>`:!R?'':
  `<div class="card" style="margin:8px 0" id="oxpfsum"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px"><span><small class="note">הזמנות</small><br><b class="amt">${R.n}</b></span><span><small class="note">סך הכול</small><br><b class="amt">${ils(R.total)}</b></span><span><small class="note">עלות</small><br><b class="amt">${ils(R.cost)}</b></span><span><small class="note">רווח</small><br><b class="amt ${R.profit<0?'neg':'pos'}">${ils(R.profit)}</b></span></div>${R.deal>0?`<p class="note" style="margin:6px 0 0">רווח נוסף ממבצעים בקנייה: <b class="amt pos">${ils(R.deal)}</b> (לפני מע"מ: ${exV(R.deal)}) · רווח כולל ${ils(R.profit+R.deal)}</p>`:''}<p class="note" style="margin:6px 0 0">רווח לפני מע"מ: ${exV(R.profit)}${P.paid?' · רק הזמנות ששולמו':' · בלי הזמנות מבוטלות'}</p>${missH(R.miss)}</div>`
  +(R.rows.length?R.rows.map(x=>`<button class="li" data-a="oxPfGo" data-id="${esc(x.id)}"><div class="m"><b>#${esc(String(x.no))} · ${esc(x.name)}</b><small>${tm(x.at)}${hasBr()&&x.br!==NB?' · '+esc(bn(x.br)):''} · ${esc(ST[x.st]||x.st)} · מכירה ${ils(x.total)}${x.miss?' · חסרה עלות':''}</small></div><b class="a ${x.profit<0?'neg':'pos'}">${ils(x.profit)}</b></button>`).join(''):'<div class="empty">אין הזמנות בתקופה הזו</div>');
 const nc=mgr()?`<div class="card" style="margin-top:12px"><label class="f"><span>שורה בהזמנה בלי מחיר עלות (הגדרה לכל העסק)</span><select data-c="oxNc"><option value="skip"${ncOf()==='skip'?' selected':''}>לא נספרת ברווח, ומסומנת "חסרה עלות"</option><option value="zero"${ncOf()==='zero'?' selected':''}>נחשבת בעלות 0 (כל המחיר רווח)</option></select></label></div>`:'';
 return{t:T,s:rg,h:kc+cf+bc+body+nc+`<button class="btn g s w" style="margin-top:8px" data-a="oxPfRe">רענן</button>`}};
/* ---------- 12.11.2026: סיכום בראש מסך ההזמנות (#oxday) – היום / אתמול / מתאריך עד תאריך. הזמנות, הכנסות, שולם; רווח רק למי שמורשה (prOk).
   מהשרת: ordProfit (מורשה רווחיות) או ordProfit{lite} (בלי רווח). שרת ישן / כשל – חישוב מההזמנות שנטענו (לפי שעון ישראל) עם הערה.
   לפי סינון הסניף שבמסך (OBR); השרת מגביל עובד לסניפים שלו. כל טעינה מקבלת מספר – תשובה ישנה לא מוצגת. ---------- */
const DAY=()=>O.day||(O.day={k:'today',from:ilD(Date.now()),to:ilD(Date.now()),r:null,b:0,err:'',seq:0,at:0,loc:0,br:''});
const dayLoc=(D,br)=>{const L=(O.L||[]).filter(o=>o.status!=='cancel'&&(!br||o.br===br)&&typeof o.at==='number'&&ilD(o.at)>=D.from&&ilD(o.at)<=D.to);
 const ag=v=>Math.round((typeof v==='number'?v:0)*100);const r={n:L.length,total:L.reduce((s,o)=>s+ag(amtOf(o)),0)/100,paid:0,paidN:0};
 L.forEach(o=>{if(o.paid){r.paidN++;r.paid+=ag(o.paid.amt!=null?o.paid.amt:amtOf(o))}});r.paid/=100;
 if(prOk()){let pr=0,dl=0;L.forEach(o=>{const x=ordProfitOf(o);if(!noC(o,x)){pr+=x.profit;dl+=x.deal||0}});r.profit=pr/100;if(dl)r.deal=dl/100}return r};
async function dayLoad(){const D=DAY(),n=D.seq=(D.seq||0)+1,br=OBR||'';D.b=1;D.err='';D.br=br;let r=null,loc=0;
 const a=Object.assign({from:D.from,to:D.to},br?{br}:{});
 try{r=await fnCall('ordProfit',prOk()?a:Object.assign(a,{lite:true}))}catch(e){r=null}
 if(n!==D.seq)return;
 if(!r||typeof r.n!=='number'){if(!O.L&&!O.busy)await load();if(n!==D.seq)return;r=dayLoc(D,br);loc=1}
 else if(typeof r.paid!=='number'){const x=dayLoc(D,br);r=Object.assign({},r,{paid:x.paid,paidN:x.paidN});loc=2} // שרת ישן בלי "שולם" – רק השולם מקומי
 D.r=r;D.loc=loc;D.b=0;D.at=Date.now();if(cur().v==='ox'&&!typing())rerender()}
const DAYK=[['today','היום'],['yest','אתמול'],['custom','תאריכים']];
const dayH=()=>{const D=DAY();if(!D.b&&(!D.r||!D.at||D.br!==(OBR||'')))setTimeout(dayLoad,0);const R=D.r,P=prOk();
 const chip=([k,l])=>`<button class="chip ${D.k===k?'on':''}" data-a="oxDayK" data-k="${k}" aria-pressed="${D.k===k}">${l}</button>`;
 const rg=D.from===D.to?dfmt(D.from):dfmt(D.from)+' – '+dfmt(D.to);
 const cf=D.k==='custom'?`<form data-f="oxDayF" style="margin:6px 0"><div class="row" style="flex-wrap:wrap;gap:8px"><label class="f grow" style="margin:0"><span>מתאריך</span><input type="date" name="from" value="${esc(D.from)}" required></label><label class="f grow" style="margin:0"><span>עד תאריך</span><input type="date" name="to" value="${esc(D.to)}" required></label></div><button class="btn g w" style="margin-top:6px">הצג</button></form>`:'';
 const cell=(l,v,x)=>`<div style="flex:1 1 40%;min-width:120px;text-align:center;padding:6px 4px;border:1px solid var(--line);border-radius:12px">${v}<small class="note" style="display:block">${l}</small>${x||''}</div>`;
 const big=(v,id,cls)=>`<b class="amt${cls?' '+cls:''}" id="${id}" style="display:block;font-size:1.35rem">${v}</b>`;
 const body=!R?`<p class="note" style="margin:8px 0">${D.b?'טוען…':''}</p>`:`<div class="row" style="flex-wrap:wrap;gap:8px;margin-top:8px">${cell('הזמנות',big(R.n,'oxdayN'))}${cell('הכנסות',big(ils(R.total),'oxdayT'))}${cell('שולם',big(ils(R.paid||0),'oxdayP'),R.paidN!=null?`<small class="note" style="display:block">${R.paidN} הזמנות</small>`:'')}${P&&typeof R.profit==='number'?`<button type="button" class="li" data-a="oxDayProf" style="flex:1 1 40%;min-width:120px;display:block;text-align:center;padding:6px 4px;border:1px solid var(--acc);border-radius:12px;margin:0">${big(ils(R.profit),'oxdayR',R.profit<0?'neg':'pos')}<small class="note" style="display:block">רווח ← פירוט</small>${R.deal>0?`<small class="note" style="display:block">+ ${ils(R.deal)} ממבצעים בקנייה</small>`:''}</button>`:''}</div>`
  +(D.loc?`<small class="note" style="display:block;margin-top:6px" id="oxdayLoc">לפי ההזמנות שנטענו${D.loc===2?' (שולם)':''}</small>`:'');
 return `<div class="card" id="oxday" style="margin:0 0 10px;border:2px solid var(--acc)"><div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px"><b style="color:var(--acc)">סיכום הזמנות · ${rg}</b></div><div class="chips scroll-x" role="group" aria-label="תקופה" style="margin:6px 0 0">${DAYK.map(chip).join('')}</div>${cf}${body}</div>`};
ACT.oxDayK=el=>{const D=DAY();D.k=el.dataset.k;if(D.k!=='custom'){[D.from,D.to]=pfRange(D.k);D.r=null;dayLoad()}else rerender()};
FRM.oxDayF=f=>{const x=fd(f),D=DAY(),ok=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'');if(!ok(x.from)||!ok(x.to))return toast('בחר תאריכים');if(x.to<x.from)return toast('תאריך הסיום לפני תאריך ההתחלה');if(dAdd(x.from,366)<x.to)return toast('תקופה של עד שנה');D.from=x.from;D.to=x.to;D.r=null;dayLoad()};
ACT.oxDayProf=()=>{if(!prOk())return;const D=DAY(),P=PF();P.k=D.k==='today'||D.k==='yest'?D.k:'custom';P.from=D.from;P.to=D.to;P.br=OBR||'';P.r=null;P.err='';P.b=0;go('oxProf')};
window.__ox=O;window.__oxAfter=after;window.__oxLoad=f=>load(f);/* חוסרים (19.11.2026): טעינת המלאי לזיהוי מוצר */window.__oxLoadAll=async()=>{await load();/* B2b: מוצג עותק שמור – מחכים לתשובה מהשרת (מדבקות, חוסרים) */for(let i=0;i<100&&O.busy&&O.sc;i++)await new Promise(r=>setTimeout(r,100))};window.__pExtRead=pExtRead;/* לבדיקה (ui-hs.js 47) *//* ord-pick.js (משוב סבב 3) */window.__payMode=payMode;window.__payKind=payKind;window.__oxAuthH=o=>afterOn()?authH(o):''; /* החלטה 32 */window.__oxMgr=mgr;window.__oxBizFin=bizFin;window.__oxStL=stL;window.__opSync=opSync;window.__brXfer=brXfer;window.__ordProfitOf=ordProfitOf;
/* B2b (24.11.2026): כל עוד מוצג עותק שמור (O.sc וכו') – פעולות של הזמנות, לקוחות, ליקוט, קווים, חשבוניות (ar) וקישור הזמנה לחוסר
   מחכות לתשובה מהשרת (scWait – "מעדכן מהשרת… נסה שוב בעוד רגע"). נעטף פעם אחת אחרי שכל הקבצים נטענו (DOMContentLoaded), כך שגם פעולה
   שקובץ אחר החליף/עטף נחסמת. רשימת הפעולות – SCN למטה. __oxScR: [שמות, דגל] – כל קובץ מוסיף את הדגל שלו */
const SCR=window.__oxScR=[[/./,()=>O.sc],[/^(oxEditP|oxNewP|oxPF|obUnder)$/,()=>O.csc]];
/* תיקון בדיקה (B2b): רשימה סגורה של הפעולות של קובצי ההזמנות (orders-staff, orders-cust, ord-biz, ord-pick, orders-lines, ord-search, ar-docs, ar-inv)
   וקישור הזמנה לחוסר (hs.js) – לא לפי תחילית, כדי לא לחסום פעולות אחרות באפליקציה (ייבוא CSV של הוצאות imp*, בקשות לעדכון ar*). פעולה חדשה בקבצים האלה – להוסיף כאן.
   מחוץ לרשימה (תצוגה, סינון, מעבר): oxProfit oxSall oxRe oxSt oxBr oxPRetry oxMore oxSBr oxDnF oxImpX impHide oxPf* oxDay* oxHist oxPHist oxAmX oxCats ocRe oxPkBack oxSoRe olSec olPV osClr.
   CHG (שינוי בשדה) – רק מה שכותב או מתחיל ייבוא: oxNc, oxImpFile, ocFile. */
const SCN={ACT:new Set('arAllocSkip arCr arCrAll arCrM arCrP arDSend arDShare arDView arDocV arIss arIssX arLogoDel arMon arOc arPfV arRc arRcAI arSendD arShare arView arVm arVoid impRetry obAlOk obCfgOff obCpDel obCpEd obEdit obNew obRowAdd obRowX obSave obTgl obUnder ocCardCopy ocCardDel ocCardSet ocCardView ocCdAdd ocCdX ocCfAdd ocCfDel ocCfg ocCopyAll ocCpMv ocCpSave ocDupAdd ocDupNew ocDupOpen ocEdit ocFt ocGo ocImp ocMerge ocMergeK ocNew ocPAdd ocPDel ocRest ocWipe ocWs olAdd olCfg olDel olOk olPD olPDok olPE olRm osAi osAlDel oxAmGo oxAuthCall oxAuthOk oxAuthSend oxCancel oxCharged oxDnOk oxEditP oxFix oxImpGo oxIn oxInAdd oxNewP oxPaid oxPay oxSoQty oxRest oxSoSt oxUnpay oxArr oxPvOk oxPvRe dlvArr oxWipe oxWs oxXfNew oxZero hsOrdPick hsOrdSel'.split(' ')),FRM:new Set('oxSoQtyF arAllocF arCfgF arCrF arDSendF arDueF arInvCfgF arMonF arOffF arPaidF arRcF arSendF arSndF arVoidF obCfgF obCpF ocCardF ocCfgF ocF ocMapF ocWipeF olCF olPF oxAuthF oxCatF oxCfgF oxFixF oxInF oxPF oxPaidF oxPayF oxVatF oxWhy oxWipeF oxXfF'.split(' ')),CHG:new Set('oxNc oxImpFile ocFile'.split(' '))};
/* 22.12.2026: פעולות שעובדות גם בלי חיבור (נכנסות לתור ב-ox-offline.js). oxWhy – חלון הסיבה; ביטול "שולם" עצמו נחסם ב-oxUnpay */
const OFFOK=/^(oxCancel|oxWhy|arIss|arIssX|oxPaid|oxPaidF|arPaidF|arRc|arRcF|arCr|arCrP|arCrM|arCrAll|arCrF|arDocV)$/;
const scBlk=k=>!(OFFOK.test(k)&&OXQ.off())&&SCR.some(([re,f])=>{try{return re.test(k)&&!!f()}catch(e){return false}});window.__oxScBlk=scBlk;
function scGate(){[['ACT',ACT],['FRM',FRM],['CHG',typeof CHG!=='undefined'?CHG:null]].forEach(([n,T])=>{if(T)SCN[n].forEach(k=>{const f=T[k];if(typeof f!=='function'||f.scg)return;const g=function(el){if(scBlk(k)){
 /* 22.12.2026: הלחיצה לא הולכת לאיבוד – טוענים עכשיו, ואם המסך לא הוחלף הפעולה נפתחת לבד (רק ACT; טופס – לוחצים שוב). בלי חיבור – הודעה ברורה */
 if(O.off||OXQ.off())toast('אין חיבור – הפעולה הזו (כמו תשלום בקישור או שליחת מסמך) עובדת רק עם אינטרנט');else scWait();
 if(n==='ACT'&&!O.off&&!OXQ.off()&&el&&el.isConnected){const c=cur(),t0=Date.now(),me=g.w={};OXQ.kick();const w=()=>{if(g.w!==me||cur().v!==c.v||cur().a!==c.a||Date.now()-t0>12000||document.querySelector('#dlg[open]'))return;if(scBlk(k))return setTimeout(w,200);f.call(this,{dataset:Object.assign({},el.dataset),disabled:false,isConnected:false})};setTimeout(w,200)}else OXQ.kick();
 if(n==='CHG'){try{if(el&&el.type==='file')el.value='';rerender()}catch(e){}}return}return f.apply(this,arguments)};g.scg=1;T[k]=g})})}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',scGate);else setTimeout(scGate,0);
})();
