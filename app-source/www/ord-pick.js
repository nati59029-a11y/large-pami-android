/* ORD:PICK – מסך טיפול/ליקוט (משימה 2026-11-14_הזמנות-לקוח-עסקי-וחשבוניות, משוב בעל הפרויקט סעיף 6, החלטות 19–20). קובץ עצמאי, נטען אחרי orders-staff.js, ord-biz.js ו-prod-match.js.
   - לחיצה על "בטיפול" (וגם "טיפול בהזמנה" בכרטיס של הזמנה בטיפול) פותחת את V.oxPick: כל מוצרי ההזמנה, לכל מוצר "יש במלאי" / "אין במלאי", וכפתור "הכול במלאי" – לכל ההזמנות.
   - "אין" ← 3 אפשרויות: (1) להוריד מההזמנה – הסכום יורד; (2) מוצר דומה – "יש לעדכן את הלקוח" + חיפוש מוצר חלופי שמחליף את השורה (המחיר לפי כללי המחיר בשרת);
     (3) להזמין מספק – ספק מוצע מהמוצר (prod.sup) עם אפשרות שינוי, אחרת מקלידים; כמות; תאריך צפי (רשות). נכנס לרשימה הפנימית "להזמין מספקים" – לא נשלח לספק ולא משנה מלאי.
   - "סיום וסיכום": orderPick (סימונים) ← updateOrder הקיים (רק כשיש הורדה/החלפה) ← מסך סיכום: כל השינויים במוצרים ובמחירים (לפני/אחרי), הוראה לחייג ללקוח, "הלקוח אישר את השינויים".
     עד האישור השרת לא מאפשר "נשלח" / "ממתין לתשלום" / "יצא" / "הושלם" (מנהל יכול לעקוף – כאן שואלים אותו קודם). הזמנה בלי שינויים – לא נחסמת. הזמנה ישנה בלי pk – כמו קודם.
   - V.oxSup: "להזמין מספקים", מקובץ לפי ספק, עם "הוזמן" / "הגיע" / "לא צריך".
   - 15.11.2026 (החלטה 32): בסיכום (בלי שינויים ממתינים) – מסגרת / "חויב" של חיוב אחרי ליקוט (window.__oxAuthH מ-orders-staff.js).
   כל כתיבה – דרך השרת (functions/ord-pick.js, orders.js). */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined'||!window.__ox)return;
const O=window.__ox;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const on=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders')&&wp('ord');
const mgr=()=>isA()||!!(SY&&SY.sa);
const NB='_';
const err=e=>toast(e&&e.message||'הפעולה נכשלה');
const num=v=>{const x=+String(v==null?'':v).replace(',','.');return String(v==null?'':v).trim()!==''&&isFinite(x)?x:NaN};
const n3=x=>Math.round(x*1000)/1000;
const ag=x=>Math.round(x*100);
const rid=()=>{const a=new Uint8Array(12);crypto.getRandomValues(a);return 'r'+[...a].map(x=>x.toString(36).padStart(2,'0')).join('').slice(0,22)};
const dec=d=>Object.assign({id:idOf(d)},Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,fvj(v)])));
const prod=id=>(O.P||[]).find(p=>p.id===id);
const ordOf=id=>(O.L||[]).find(o=>o.id===id);
const brs=()=>brAll().filter(b=>b.on);
const hasBr=()=>brs().length>0;
const q=(p,br)=>{const v=p&&p.q&&typeof p.q==='object'?p.q[br]:0;return typeof v==='number'?v:0};
/* 2.12.2026 (מלאי שמור): מוצר חלופי / מוצר שמוסיפים – לפי הזמין (q פחות השמור להזמנות, p.r). שורה שכבר בהזמנה – המלאי הפיזי (מה שיש על המדף) */
const av=(p,br)=>{const r=p&&p.r&&typeof p.r==='object'&&typeof p.r[br]==='number'?p.r[br]:0;return n3(q(p,br)-r)};
const unitP=(p,br)=>{const v=p&&p.bp&&typeof p.bp==='object'?p.bp[br]:undefined;return typeof v==='number'?v:(+(p&&p.price)||0)};
const amtOf=o=>o&&(o.vm==='ex'||o.vm==='inc')&&typeof o.gross==='number'?o.gross:(o&&o.total||0);
const lineT=it=>Math.round((+it.qty||0)*(+it.price||0)*100)/100;
const dmy=s=>{const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(String(s||''));return m?`${+m[3]}.${+m[2]}.${m[1]}`:''};
const tm=t=>{if(!t)return '';const d=new Date(t);return d.toLocaleDateString('he-IL',{day:'numeric',month:'numeric'})+' '+d.toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'})};
const after=async id=>{if(window.__oxAfter)await window.__oxAfter(id)};
const OPEN=['new','work','wait_pay'];
const canPick=o=>!!(o&&OPEN.includes(o.status)&&!o.shp&&(o.items||[]).length&&!(o.src==='site'&&o.pk&&o.pk.st==='ok')); // א7: הזמנה מהאתר שהליקוט שלה הסתיים – הסכום נשלח לחיוב באתר, אין ליקוט מחדש (השרת חוסם: site-charged)
const back=()=>{if(cur().v==='oxPick'){NAV.pop();render(0)}};
const bizFin=o=>!!(window.__oxBizFin&&window.__oxBizFin(o)); // 30.11.2026: לקוח עסקי בשוטף – "טופל" = תצוגה מקדימה של חשבונית המס ואז הפקה (ord-fin.js)
// מחיר משוער למוצר החלופי (להצגה בלבד – המחיר הסופי נקבע בשרת לפי כללי המחיר: מחיר קבוע ← סיטונאי ← רגיל)
// 21.12.2026: סיטונאי – כמות שאינה קרטונים שלמים = "ללא קרטון" (מחיר חנות). שורת קרטונים קיימת (it.ct) – רק קרטונים שלמים, כמו קודם
const ncQ=(o,pid,q)=>{const p=o.vm==='ex'&&o.custId?prod(pid):null,c=p&&Number.isInteger(p.ct)&&p.ct>=2?p.ct:0;return !!c&&!Number.isInteger(q/c)};
const estP=(o,pid,q)=>{try{const b=window.__obBiz;if(b&&b.defOf)return b.defOf({custId:o.custId||'',br:o.br,wholesale:o.vm==='ex'},pid,false,ncQ(o,pid,q))}catch(e){}return unitP(prod(pid),o.br)};

/* ---------- מצב הליקוט (בזיכרון, עד הסיום) ---------- */
const PS={};
function sess(o){let s=PS[o.id];if(!s||(!s.sent&&s.l.length!==o.items.length)){s=PS[o.id]={rq:rid(),upd:o.upd,sent:0,err:'',it:o.items.map(x=>Object.assign({},x)),l:o.items.map(()=>({ok:null,act:'',pid:'',q:'',sup:'',qty:'',eta:'',have:'',rest:'',sx:[]}))}}return s}
const supOf=it=>{const p=it&&it.pid?prod(it.pid):null;return p&&typeof p.sup==='string'?p.sup:it&&typeof it.sup==='string'?it.sup:''}; // 16.12.2026: שורה ידנית – הספק שנכתב בהזמנה

/* ---------- חיפוש מוצר חלופי (החיפוש החכם הקיים – ProdMatch) ---------- */
const IX={src:null,idx:null};
const ix=()=>{if(!window.ProdMatch)return null;if(IX.src!==O.P){IX.src=O.P;IX.idx=ProdMatch.index((O.P||[]).filter(p=>p.on!==false))}return IX.idx};
function hits(o,i,t){t=String(t||'').trim();if(!t)return[];const not=o.items[i]&&o.items[i].pid;const I=ix();
 const R=I?ProdMatch.search(I,t,{limit:7}).map(r=>r.p):(O.P||[]).filter(p=>p.on!==false&&String(p.name).includes(t)).slice(0,7);return R.filter(p=>p&&p.id!==not).slice(0,6)}
const hitsH=(o,i,t)=>{const H=hits(o,i,t);return H.length?H.map(p=>`<button type="button" class="li" data-a="oxPkRep" data-id="${esc(o.id)}" data-n="${i}" data-p="${esc(p.id)}"><div class="m"><b>${esc(p.name)}</b><small>זמין${hasBr()&&o.br!==NB?' ב'+esc(brNm(o.br)):''}: ${av(p,o.br)}</small></div><b class="a">${ils(estP(o,p.id,(sess(o).it[i]||{}).qty))}</b></button>`).join(''):(String(t||'').trim()?'<p class="note">לא נמצא מוצר.</p>':'')};

/* ---------- מסך הליקוט ---------- */
const chip=(on,a,o,i,k,t)=>`<button type="button" class="chip${on?' on':''}" data-a="${a}" data-id="${esc(o.id)}" data-n="${i}"${k?` data-k="${k}"`:''} aria-pressed="${!!on}">${t}</button>`;
// 17.12.2026: "להזמין מספק" – כמה ספקים (הראשון + sx), כמות וצפי. משמש גם ליתרה של "יש חלק"
function ordH(o,i,x,it,note){const sp=supOf(it),a=(k,j,v,ph)=>`<input data-i="oxPkF" data-k="${k}"${j!=null?` data-j="${j}"`:''} data-id="${esc(o.id)}" data-n="${i}" maxlength="60" value="${esc(v)}" list="oxSupDL" autocomplete="off"${ph?` placeholder="${ph}"`:''}>`;
 return`<label class="f" style="margin-top:6px"><span>ספק${sp?' (זוהה לפי המוצר – אפשר לשנות)':' (לא זוהה – כתבו את שם הספק)'}</span>${a('sup',null,x.sup)}</label>${window.supDL?window.supDL('oxSupDL'):''}
 ${(x.sx||[]).map((v,j)=>`<div class="row" style="gap:6px;align-items:flex-end;margin-bottom:8px"><label class="f grow" style="margin:0"><span>ספק נוסף ${j+2}</span>${a('sx',j,v,'שם הספק')}</label><button type="button" class="btn g s" data-a="oxPkSupRm" data-id="${esc(o.id)}" data-n="${i}" data-j="${j}" aria-label="הסרת הספק">✕</button></div>`).join('')}
 ${(x.sx||[]).length<4?`<button type="button" class="btn g s" data-a="oxPkSupAdd" data-id="${esc(o.id)}" data-n="${i}" style="margin-bottom:8px">+ ספק נוסף (מי שיזמין ראשון)</button>`:''}
 <div class="row" style="gap:8px"><label class="f grow"><span>כמות להזמין</span><input data-i="oxPkF" data-k="qty" data-id="${esc(o.id)}" data-n="${i}" inputmode="decimal" value="${esc(x.qty)}"></label><label class="f grow"><span>תאריך צפי (רשות)</span><input type="date" data-i="oxPkF" data-k="eta" data-id="${esc(o.id)}" data-n="${i}" value="${esc(x.eta)}"></label></div>
 <p class="note" style="margin:0">${note}${(x.sx||[]).some(v=>String(v||'').trim())?' המוצר יופיע אצל כל הספקים, וכשמזמינים אצל אחד – אצל השאר יופיע "הוזמן אצל…".':''}</p>`}
function lineH(o,s,i){const it=s.it[i],x=s.l[i],p=it.pid?prod(it.pid):null;
 let h=`<div class="card" style="margin:8px 0${x.ok===false?';border-color:var(--acc)':''}"><div class="row" style="justify-content:space-between;gap:8px;align-items:flex-start"><b style="flex:1;min-width:0;overflow-wrap:anywhere">${esc(it.n)}${it.sup?` <span class="tag">ספק: ${esc(it.sup)}</span>`:''}</b><b class="a">${ils(lineT(it))}</b></div>
 <small class="note">${n3(it.qty)} × ${ils(it.price)}${p?` · במלאי${hasBr()&&o.br!==NB?' ב'+esc(brNm(o.br)):''}: ${n3(q(p,o.br))}`:''}</small>
 <div class="row" style="margin-top:6px;gap:6px;flex-wrap:wrap">${chip(x.ok===true,'oxPkYes1',o,i,'','✓ יש במלאי')}${chip(x.ok===false&&x.act==='part','oxPkPart',o,i,'part','◐ יש חלק')}${chip(x.ok===false&&x.act!=='part','oxPkNo',o,i,'','✗ אין במלאי')}</div>`; /* 17.12.2026: "יש חלק" ישר בשורה (בעל העסק לא מצא אותו מתחת ל"אין") */
 if(x.ok===false){
  h+=`<div class="chips" role="group" aria-label="מה עושים עם המוצר" style="flex-wrap:wrap;gap:6px;margin-top:8px">${chip(x.act==='rm','oxPkAct',o,i,'rm','להוריד מההזמנה')}${chip(x.act==='rep','oxPkAct',o,i,'rep','מוצר דומה')}${chip(x.act==='ord','oxPkAct',o,i,'ord','להזמין מספק')}${chip(x.act==='part','oxPkAct',o,i,'part','יש חלק')}</div>`;
  if(x.act==='part'){const hv=num(x.have),ok=hv>0&&hv<it.qty,rs=ok?n3(it.qty-hv):'',bf=bizFin(o);h+=`<label class="f" style="margin-top:6px"><span>כמה יש (הוזמן ${n3(it.qty)}${it.ct>=2?` · בקרטונים של ${it.ct}`:''})</span><input data-i="oxPkF" data-k="have" data-id="${esc(o.id)}" data-n="${i}" inputmode="decimal" value="${esc(x.have)}"></label>
   <p style="margin:6px 0 4px"><b>מה לעשות עם מה שחסר${rs?` (${rs})`:''}?</b></p><div class="chips" role="group" aria-label="מה לעשות עם מה שחסר" style="flex-wrap:wrap;gap:6px">${chip(x.rest==='rm','oxPkRest',o,i,'rm','להוריד מההזמנה')}${chip(x.rest==='ord','oxPkRest',o,i,'ord','להזמין מספק')}</div>`;
   if(x.rest==='rm')h+=`<p class="note" style="margin:6px 0 0">השורה תישאר בהזמנה עם הכמות שיש${ok?`, והסכום ירד ב-${ils(Math.round((it.qty-hv)*it.price*100)/100)}`:''}. יש לעדכן את הלקוח.</p>`;
   if(x.rest==='ord')h+=ordH(o,i,x,it,`מה שחסר נכנס לרשימה "להזמין מספקים". לא נשלח לספק. ${bf?`בחשבונית רק הכמות שיש${ok?' ('+n3(hv)+')':''}, והלקוח מקבל הודעה על החוסר.`:`הכמות בהזמנה נשארת ${n3(it.qty)}: הלקוח מקבל עכשיו את מה שיש, והשאר כשיגיע מהספק.`}`)}
  if(x.act==='rm')h+=`<p class="note" style="margin:6px 0 0">המוצר יוסר מההזמנה, והסכום ירד ב-${ils(lineT(it))}.</p>`;
  if(x.act==='rep'){h+=`<p style="margin:6px 0 0;color:var(--acc)"><b>יש לעדכן את הלקוח</b> על המוצר החלופי.</p>`;
   if(x.pid){const np=prod(x.pid);h+=`<div class="li" style="cursor:default"><div class="m"><b>במקום: ${esc(np?np.name:x.pid)}</b><small>${n3(it.qty)} יח' · מחיר משוער ${ils(estP(o,x.pid,it.qty))} (המחיר הסופי לפי כללי המחיר)</small></div></div><button type="button" class="btn g s" data-a="oxPkRepX" data-id="${esc(o.id)}" data-n="${i}">בחירת מוצר אחר</button>`}
   else h+=`<label class="f" style="margin-top:6px"><span>חיפוש מוצר חלופי</span><input data-i="oxPkQ" data-id="${esc(o.id)}" data-n="${i}" value="${esc(x.q)}" autocomplete="off"></label><div id="oxpkh${i}">${hitsH(o,i,x.q)}</div>`}
  if(x.act==='ord')h+=ordH(o,i,x,it,`נכנס לרשימה "להזמין מספקים". לא נשלח לספק, ${bizFin(o)?'והמוצר יורד מההזמנה ומהחשבונית (הלקוח מקבל הודעה על החוסר).':'והמוצר נשאר בהזמנה.'}`);
 }
 return h+'</div>'}
V.oxPick=id=>{const T='טיפול בהזמנה';if(!on())return{t:T,h:'<div class="empty">אין לך הרשאה להזמנות</div>'};
 if(!O.L){const r=V.oxOrd(id);return Object.assign({},r,{t:T})}
 const o=ordOf(id);if(!o)return{t:T,h:'<div class="empty">ההזמנה לא נמצאה</div>'};
 if(!PS[id]&&o.pk&&o.pk.l)return sumV(o);
 if(!canPick(o))return{t:T,s:'#'+o.no,h:`<div class="empty">אי אפשר לטפל בהזמנה במצב הזה</div><button type="button" class="btn g w" data-a="oxPkBack">חזרה להזמנה</button>`};
 const s=sess(o),c=o.cust||{};
 return{t:T,s:'הזמנה #'+o.no,h:`<div class="card"><b>#${o.no} · ${esc(c.name||'')}</b><p class="note" style="margin:4px 0 0">סמנו לכל מוצר אם יש במלאי. למוצר שאין – בחרו מה עושים.</p></div>
 <button type="button" class="btn g w" data-a="oxPkAll" data-id="${esc(id)}" style="margin-top:8px">✓ הכול במלאי</button>
 ${s.l.map((x,i)=>lineH(o,s,i)).join('')}
 ${s.err?`<p class="note" style="color:var(--bad)">${esc(s.err)}</p>`:''}
 <button type="button" class="btn w" data-a="oxPkDone" data-id="${esc(id)}" style="margin-top:8px">${bizFin(o)?'טופל – תצוגה מקדימה של החשבונית':'סיום וסיכום'}</button>
 <button type="button" class="btn g s w" data-a="oxPkBack" style="margin-top:6px">חזרה בלי לשמור</button>`}};
const S_=el=>{const o=ordOf(el.dataset.id);if(!o)return null;const s=sess(o),i=+el.dataset.n;return{o,s,i,x:s.l[i]}};
ACT.oxPkYes1=el=>{const r=S_(el);if(!r)return;Object.assign(r.x,{ok:true,act:''});rerender()};
ACT.oxPkNo=el=>{const r=S_(el);if(!r)return;r.x.ok=false;rerender()};
ACT.oxPkAll=el=>{const o=ordOf(el.dataset.id);if(!o)return;sess(o).l.forEach(x=>Object.assign(x,{ok:true,act:''}));rerender()};
ACT.oxPkAct=el=>{const r=S_(el);if(!r)return;const pv=r.x.act;r.x.act=el.dataset.k;if(pv!==r.x.act&&(pv==='part'||r.x.act==='part'))r.x.qty=''; /* כמות היתרה ≠ כמות להזמנה מלאה */if(r.x.act==='part'&&!r.x.have){const it=r.s.it[r.i],p=it.pid?prod(it.pid):null,b=it.from||r.o.br;let hq=p?n3(q(p,b)-((p.r&&typeof p.r[b]==='number')?p.r[b]:0)+it.qty):0;if(it.ct>=2)hq=Math.floor(hq/it.ct)*it.ct;if(hq>0&&hq<it.qty)r.x.have=String(hq)} /* הזמין בסניף המקור + מה ששמור להזמנה הזו */if(r.x.act==='ord'){const it=r.s.it[r.i];if(!r.x.sup)r.x.sup=supOf(it);if(!r.x.qty)r.x.qty=String(n3(it.qty))}rerender()};
ACT.oxPkPart=el=>{const r=S_(el);if(!r)return;r.x.ok=false;ACT.oxPkAct(el)};
ACT.oxPkRest=el=>{const r=S_(el);if(!r)return;r.x.rest=el.dataset.k;if(r.x.rest==='ord'){const it=r.s.it[r.i],hv=num(r.x.have);if(!r.x.sup)r.x.sup=supOf(it);if(!r.x.qty&&hv>0&&hv<it.qty)r.x.qty=String(n3(it.qty-hv))}rerender()};
ACT.oxPkSupAdd=el=>{const r=S_(el);if(!r)return;r.x.sx=(r.x.sx||[]).concat('');rerender();const f=document.querySelectorAll(`[data-k=sx][data-n="${r.i}"]`);if(f.length)f[f.length-1].focus()};
ACT.oxPkSupRm=el=>{const r=S_(el);if(!r)return;(r.x.sx||[]).splice(+el.dataset.j,1);rerender()};
ACT.oxPkRep=el=>{const r=S_(el);if(!r)return;r.x.pid=el.dataset.p;rerender()};
ACT.oxPkRepX=el=>{const r=S_(el);if(!r)return;r.x.pid='';rerender()};
ACT.oxPkBack=()=>back();
INP.oxPkQ=el=>{const r=S_(el);if(!r)return;r.x.q=el.value;const h=document.getElementById('oxpkh'+r.i);if(h)h.innerHTML=hitsH(r.o,r.i,el.value)};
INP.oxPkF=el=>{const r=S_(el);if(!r)return;if(el.dataset.k==='sx'){(r.x.sx=r.x.sx||[])[+el.dataset.j]=el.value;return}
 if(el.dataset.k==='have'&&r.x.act==='part'&&r.x.rest==='ord'){const q=r.s.it[r.i].qty,o=num(r.x.have),nw=num(el.value),old=o>0&&o<q?String(n3(q-o)):'';if(!r.x.qty||r.x.qty===old){r.x.qty=nw>0&&nw<q?String(n3(q-nw)):'';const f=document.querySelector(`[data-i=oxPkF][data-k=qty][data-id="${r.o.id}"][data-n="${r.i}"]`);if(f)f.value=r.x.qty}} /* כמות היתרה עוקבת אחרי "כמה יש" כל עוד לא שונתה ידנית */
 r.x[el.dataset.k]=el.value};
ACT.oxPkDone=async el=>{const id=el.dataset.id,o=ordOf(id);if(!o)return;const s=sess(o);const L=[];
 for(let i=0;i<s.l.length;i++){const x=s.l[i],n=s.it[i].n;
  if(x.ok===null)return toast(`"${n}": סמנו יש או אין במלאי`);
  if(x.ok){L.push({i,ok:true});continue}
  if(!x.act)return toast(`"${n}": בחרו להוריד, מוצר דומה, להזמין או יש חלק`);
  if(x.act==='rep'&&!x.pid)return toast(`"${n}": בחרו מוצר חלופי`);
  const m={i,ok:false,act:x.act};
  if(x.act==='rep')m.pid=x.pid;
  if(x.act==='part'){const hv=num(x.have),ct=s.it[i].ct>=2?s.it[i].ct:0;if(!(hv>0)||!(hv<s.it[i].qty))return toast(`"${n}": כמה יש – יותר מ-0 ופחות מ-${n3(s.it[i].qty)}`);if(ct&&Math.round(hv*1000)%(ct*1000))return toast(`"${n}": כמה יש – בקרטונים שלמים (${ct} מארזים בקרטון)`);m.have=hv;
   if(!x.rest)return toast(`"${n}": מה לעשות עם מה שחסר – להוריד מההזמנה או להזמין מספק`);if(x.rest==='ord')m.rest='ord'}
  if(x.act==='ord'||(x.act==='part'&&x.rest==='ord')){const sp=String(x.sup||'').trim(),qt=num(x.qty);if(!sp)return toast(`"${n}": כתבו את שם הספק`);if(!(qt>0))return toast(`"${n}": כמות להזמין לא תקינה`);
   const ss=[sp];(x.sx||[]).forEach(v=>{const t=String(v||'').replace(/\s+/g,' ').trim();if(t&&!ss.some(y=>y.toLowerCase()===t.toLowerCase()))ss.push(t)});m.sup=sp;if(ss.length>1)m.sups=ss.slice(0,5);m.qty=qt;if(x.eta)m.eta=x.eta}
  L.push(m)}
 const bf=bizFin(o),drop=a=>a==='rm'||(bf&&a==='ord'),cut=x=>x.act==='part'&&(x.rest!=='ord'||bf); // יש חלק: הכמות יורדת, חוץ מ"להזמין" ללקוח רגיל (17.12.2026) // לקוח עסקי (30.11.2026): "להזמין מספק" יורד מההזמנה – החשבונית רק על מה שקיים
 if(L.every(m=>drop(m.act)))return toast('כל המוצרים מסומנים להורדה. לביטול ההזמנה – "ביטול הזמנה" בכרטיס ההזמנה');
 el.disabled=true;s.err='';
 // 19.11.2026: מוצרים שסומנו "להזמין מספק" – אחרי השמירה שואלים אם להוסיף גם לחוסרים (hs.js, window.hsAskSo). אותו מוצר פעמיים – שורה אחת, הכמויות מצטרפות (כמו בשרת)
 const SOQ=[];s.l.forEach((x,i)=>{if(x.act!=='ord'&&!(x.act==='part'&&x.rest==='ord'))return;const it=s.it[i],k=it.pid?'p:'+it.pid:'n:'+it.n,q=num(x.qty),sps=[x.sup].concat(x.sx||[]).map(v=>String(v||'').trim()).filter(Boolean),e=SOQ.find(y=>y.k===k);if(e){e.qty=n3(e.qty+q);e.sup=sps[0]||'';e.sups=sps}else SOQ.push({k,n:it.n,qty:q,sup:sps[0]||'',sups:sps})});
 try{const r=await fnCall('orderPick',Object.assign({id,reqId:s.rq,l:L},typeof s.upd==='number'?{upd:s.upd}:{}));s.sent=1;
  if(s.l.some(x=>drop(x.act)||x.act==='rep'||cut(x))&&!(r&&r.applied)){
   const items=[];s.it.forEach((it,i)=>{const x=s.l[i];if(drop(x.act))return;if(x.act==='rep'){items.push(Object.assign({pid:x.pid,qty:it.qty},ncQ(o,x.pid,it.qty)?{nc:true}:{}));return}
    const w={qty:cut(x)?num(x.have):it.qty,price:it.price};if(it.pid){w.pid=it.pid;if(it.from)w.from=it.from;if(it.nc||(!it.ct&&!(o.cell&&it.qty===1)&&ncQ(o,it.pid,w.qty)))w.nc=true}else{w.n=it.n;if(typeof it.c==='number')w.c=it.c;if(it.lb)w.lb=it.lb;if(it.sup)w.sup=it.sup}if(window.__oxDk)Object.assign(w,window.__oxDk(it,it.price));items.push(w)});
   try{const u=await fnCall('updateOrder',Object.assign({id,items},r&&typeof r.upd==='number'?{ver:r.upd}:{}));if(u&&u.warn&&u.warn.length)setTimeout(()=>toast('שים לב: אין מספיק במלאי – '+u.warn.map(w=>w.n).join(', ')),2700)}
   catch(e){el.disabled=false;if(e&&e.reason==='stale')return stale(id);s.err=(e&&e.message||'הפעולה נכשלה')+' – השינויים במוצרים לא נשמרו. תקנו ולחצו שוב "סיום וסיכום".';toast(s.err);rerender();return}}
  delete PS[id];await after(id);
  if(r&&r.q){toast('הסימון נשמר במכשיר – יישלח כשיהיה חיבור');if(r.st==='ok'||bf)back();else rerender();if(bf&&!s.l.some(x=>x.act==='rep'))go('oxInvPv',id)}
  else if(bf&&!s.l.some(x=>x.act==='rep')){back();go('oxInvPv',id)}
  else if(r&&r.st==='ok'){toast('הכול במלאי – אפשר להמשיך');back()}else rerender();
  if(SOQ.length&&typeof window.hsAskSo==='function')try{window.hsAskSo(ordOf(id)||o,SOQ)}catch(e){}}
 catch(e){el.disabled=false;if(e&&e.reason==='stale')return stale(id);err(e)}};
// תיקון אחרי בדיקה: עובד אחר שינה את ההזמנה בזמן הסימון – לא דורסים. טוענים מחדש ומתחילים סימון חדש
async function stale(id){toast('ההזמנה השתנתה בינתיים (מישהו אחר עדכן אותה). נטען מחדש – סמנו שוב.');delete PS[id];await after(id);const o=ordOf(id);if(o&&canPick(o))sess(o);rerender()}

/* ---------- סיכום השינויים ואישור הלקוח ---------- */
// 30.11.2026: "טופל" ללקוח עסקי – רק בהזמנה "בטיפול", עם ליקוט, בלי מוצר חלופי שממתין לאישור הלקוח, ובלי חשבונית קודמת
const finOk=o=>!!(o&&bizFin(o)&&o.status==='work'&&!o.inv&&o.pk&&o.pk.l&&!(o.pk.st==='chg'&&(o.pk.l||[]).some(x=>x.act==='rep')));
const finBtn=o=>finOk(o)?`<button type="button" class="btn w" data-a="go" data-v="oxInvPv" data-arg="${esc(o.id)}" style="margin-top:8px">טופל – תצוגה מקדימה של החשבונית</button>`:'';
function sumV(o){const pk=o.pk,B=pk.sum||{it:[]},c=o.cust||{},chg=pk.st==='chg';
 const used=new Set();
 const rows=(pk.l||[]).filter(x=>!x.ok).map(x=>{const b=B.it[x.i]||{n:'',qty:0,price:0};
  if(x.act==='rm')return`<div class="li" style="cursor:default"><div class="m"><b>הוסר: ${esc(b.n)}</b><small>${n3(b.qty)} × ${ils(b.price)}</small></div><b class="a neg">−${ils(lineT(b))}</b></div>`;
  if(x.act==='rep'){const k=(o.items||[]).findIndex((it,j)=>!used.has(j)&&it.pid===(x.rep&&x.rep.pid));if(k>=0)used.add(k);const nw=k>=0?o.items[k]:null;
   return`<div class="li" style="cursor:default"><div class="m"><b>הוחלף: ${esc(b.n)} ← ${esc(x.rep&&x.rep.n||'')}</b><small>${n3(b.qty)} יח' · מחיר ${ils(b.price)} ← ${nw?ils(nw.price):'—'}</small></div><b class="a">${nw?ils(lineT(nw)):''}</b></div>`}
  const sN=x=>esc((Array.isArray(x.sups)&&x.sups.length?x.sups:x.sup?[x.sup]:[]).join(' / '));
  if(x.act==='part'&&typeof x.have==='number'&&x.rest==='ord'){const it=(o.items||[]).find(y=>b.pid?y.pid===b.pid:y.n===b.n),cutQ=!!it&&it.qty===x.have;
   return`<div class="li" style="cursor:default"><div class="m"><b>יש חלק: ${esc(b.n)}</b><small>יש ${n3(x.have)} מתוך ${n3(b.qty)} · היתרה (${n3(x.qty)}) להזמין${x.sup?' מ'+sN(x):''}${x.eta?' · צפי '+dmy(x.eta):''}${cutQ?'':' · נשאר בהזמנה'}</small></div>${cutQ?`<b class="a neg">−${ils(Math.round((b.qty-x.have)*b.price*100)/100)}</b>`:''}</div>`}
  if(x.act==='part'&&typeof x.have==='number')return`<div class="li" style="cursor:default"><div class="m"><b>יש חלק: ${esc(b.n)}</b><small>${n3(x.have)} מתוך ${n3(b.qty)} · ${ils(b.price)} ליח'</small></div><b class="a neg">−${ils(Math.round((b.qty-x.have)*b.price*100)/100)}</b></div>`;
  if(x.act==='ord')return`<div class="li" style="cursor:default"><div class="m"><b>להזמין מספק: ${esc(b.n)}</b><small>${x.sup?'ספק '+sN(x)+' · ':''}${x.qty!=null?'כמות '+n3(x.qty):''}${x.eta?' · צפי '+dmy(x.eta):''} · נשאר בהזמנה</small></div></div>`;
  return''}).join('');
 const a0=typeof B.g==='number'?B.g:(B.t||0),a1=amtOf(o),d=(ag(a1)-ag(a0))/100;
 return{t:'סיכום שינויים',s:'הזמנה #'+o.no,h:`<div class="card"><b>#${o.no} · ${esc(c.name||'')}</b>${rows?'':'<p class="note" style="margin:4px 0 0">כל המוצרים במלאי – אין שינויים.</p>'}</div>
 ${rows?`<div class="sec"><h3>שינויים במוצרים</h3></div>${rows}`:''}
 <div class="card" style="margin-top:8px"><div class="row" style="justify-content:space-between"><span>סכום לפני</span><b>${ils(a0)}</b></div><div class="row" style="justify-content:space-between"><span>סכום אחרי</span><b class="amt">${ils(a1)}</b></div>${d?`<p class="note" style="margin:4px 0 0">הפרש: ${d>0?'+':'−'}${ils(Math.abs(d))}</p>`:''}</div>
 ${chg?`<div class="card" style="margin-top:8px;border-color:var(--acc)"><p style="margin:0"><b>התקשרו ללקוח</b>, עדכנו אותו בשינויים ובמחיר, ובקשו את אישורו.</p>
  <a class="btn g w" href="tel:${esc(c.phone||'')}" data-a="oxCall" data-id="${esc(o.id)}" style="display:flex;align-items:center;justify-content:center;text-decoration:none;margin-top:8px">חייג ללקוח <span dir="ltr" style="margin-inline-start:6px">${esc(c.phone||'')}</span></a>
  <button type="button" class="btn w" data-a="oxPkOk" data-id="${esc(o.id)}" style="margin-top:8px">הלקוח אישר את השינויים</button>
  <p class="note" style="margin:6px 0 0">עד האישור אי אפשר לסמן "נשלח" או "ממתין לתשלום".</p></div>`
  :`<p class="note">${pk.okAt?'הלקוח אישר את השינויים · '+tm(pk.okAt):'אין שינויים שדורשים אישור.'}</p>`}
 ${!chg&&OPEN.includes(o.status)&&!o.shp&&!(o.custId&&window.__onTerms&&window.__onTerms(o.custId))&&window.__oxAuthH?window.__oxAuthH(o):''}
 ${finBtn(o)}
 ${canPick(o)&&!chg?`<button type="button" class="btn g s w" data-a="oxPkRe" data-id="${esc(o.id)}" style="margin-top:8px">סימון מלאי מחדש</button>`:''}
 <button type="button" class="btn g w" data-a="oxPkBack" style="margin-top:6px">חזרה להזמנה</button>`}}
ACT.oxPkOk=async el=>{const id=el.dataset.id;el.disabled=true;try{const r=await fnCall('orderPickOk',{id});toast('נרשם: הלקוח אישר את השינויים'+(r&&r.q?' (יישלח כשיהיה חיבור)':''));await after(id);back()}catch(e){el.disabled=false;err(e)}};
ACT.oxPkRe=el=>{const o=ordOf(el.dataset.id);if(!o)return;delete PS[o.id];sess(o);rerender()};
// תיקון סבב 1 (החלטה 32): "ההזמנה השתנתה אחרי הליקוט" – ליקוט חדש מהכרטיס או מהסיכום
ACT.oxPkGo=el=>{const o=ordOf(el.dataset.id);if(!o||!canPick(o))return toast('אי אפשר לטפל בהזמנה במצב הזה');delete PS[o.id];sess(o);if(cur().v==='oxPick')rerender();else ACT.go(el)};

/* ---------- כרטיס ההזמנה: כניסה לליקוט, מצב השינויים, וחסימת "נשלח" עד אישור ---------- */
{const f=V.oxOrd;if(f)V.oxOrd=id=>{const r=f(id);try{if(!r||!r.h||!on())return r;const o=ordOf(id);if(!o)return r;const pk=o.pk;let h='';
 if(pk&&pk.st==='chg'&&!finOk(o))h=`<div class="card" style="border-color:var(--acc)"><b>יש שינויים שממתינים לאישור הלקוח</b><p class="note" style="margin:4px 0 0">עד האישור אי אפשר לסמן "נשלח" או "ממתין לתשלום".</p><button type="button" class="btn w" data-a="go" data-v="oxPick" data-arg="${esc(id)}" style="margin-top:6px">סיכום השינויים ואישור הלקוח</button></div>`;
 else if(canPick(o)&&o.status==='work')h=`${finBtn(o)}<button type="button" class="btn${finOk(o)?' g':''} w" data-a="go" data-v="oxPick" data-arg="${esc(id)}"${finOk(o)?' style="margin-top:6px"':''}>${pk?'סימון מלאי מחדש':'טיפול בהזמנה – סימון מלאי'}</button>${pk?`<p class="note" style="margin:4px 0 0">${pk.okAt?'הלקוח אישר את השינויים · '+tm(pk.okAt):'הליקוט הושלם'}</p>`:''}`;
 else if(pk&&pk.okAt)h=`<p class="note">הלקוח אישר את השינויים · ${tm(pk.okAt)}</p>`;
 const k='<div class="sec"><h3>פריטים</h3>';const at=r.h.indexOf(k);if(h&&at>=0)r.h=r.h.slice(0,at)+h+r.h.slice(at)}catch(e){}return r}}
{const f=ACT.oxStat;if(f)ACT.oxStat=async el=>{const id=el.dataset.id,s=el.dataset.s,o=ordOf(id);
 if(o&&o.pk&&o.pk.st==='chg'&&['out','wait_pay','done'].includes(s)&&s!==o.status){
  if(!mgr())return toast('הלקוח עוד לא אישר את השינויים במוצרים. קודם "סיכום השינויים ואישור הלקוח".');
  return ask('הלקוח עוד לא אישר את השינויים במוצרים. לעקוף ולהמשיך? (נרשם בהיסטוריה)',async()=>{try{await fnCall('setOrderStatus',{id,status:s,force:true});toast('הסטטוס עודכן');await after(id)}catch(e){err(e)}},'כן, לעקוף')}
 await f(el);
 if(s==='work'){const n=ordOf(id);if(n&&n.status==='work'&&canPick(n)&&cur().v==='oxOrd'&&cur().a===id)go('oxPick',id)}}}

/* ---------- להזמין מספקים ---------- */
const SO={L:null,busy:0,err:''};window.__so=SO;/* סנכרון ספקים (sup-sync.js) */
/* B2b (24.11.2026): "להזמין מספקים" (supord) נפתח מיד מהעותק השמור – תצוגה בלבד; SO.sc: הפעולות (oxSo*) מחכות, sup-sync לא רץ על העותק */
function soFill(){DC.sfill('so',(v,t)=>{if(SO.L||!Array.isArray(v))return;SO.L=v;SO.sc=1;SO.sct=t;if(['oxSup','ox'].includes(cur().v)&&!document.querySelector('#dlg[open]'))rerender()})}
if(Array.isArray(window.__oxScR))window.__oxScR.push([/^oxSo/,()=>SO.sc]);
async function soLoad(){if(SO.busy)return;SO.busy=1;SO.err='';
 try{await DC.swait('so');const m=brMineIds(),vs=a=>({arrayValue:{values:a.map(v=>({stringValue:v}))}});
  // עובד משויך לסניפים – השאילתה חייבת לסנן לפי סניף (החוקים); אחרת – רק פתוחות
  const where=m&&hasBr()?{fieldFilter:{field:{fieldPath:'br'},op:'IN',value:vs(m.slice(0,30))}}:{fieldFilter:{field:{fieldPath:'st'},op:'IN',value:vs(['open','ord'])}};
  const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'supord'}],where,limit:1000}})});
  SO.L=(r||[]).filter(x=>x.document).map(x=>dec(x.document)).filter(x=>x.st==='open'||x.st==='ord').sort((a,b)=>(a.at||0)-(b.at||0));if(!DC.stale){SO.sc=0;DC.sput('so',SO.L)}}
 catch(e){if(e&&e.code===403)DC.sdel('so');if(SO.sc&&SO.L&&e&&e.offline)DC.soff(e,SO.sct);else{if(SO.sc){SO.L=null;SO.sc=0}SO.err=e&&e.message||'הטעינה נכשלה'}}finally{SO.busy=0;if(cur().v==='oxSup')rerender()}}
const supK=s=>String(s||'').trim().toLowerCase();
V.oxSup=()=>{const T='להזמין מספקים';if(!on())return{t:T,h:'<div class="empty">אין לך הרשאה להזמנות</div>'};
 if(!SO.L){if(!SO.busy&&!SO.err){soFill();soLoad()}return{t:T,h:SO.err?`<div class="card"><p class="note">${esc(SO.err)}</p><button type="button" class="btn g w" data-a="oxSoRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 // 17.12.2026: שורה עם כמה ספקים (sups) מופיעה אצל כל אחד מהם; "הוזמן" אצל אחד (osup) – אצל השאר "הוזמן אצל…"
 const sOf=x=>{const a=Array.isArray(x.sups)&&x.sups.length?x.sups:[x.sup];const o=[];a.forEach(v=>{if(typeof v==='string'&&v.trim()&&!o.some(y=>supK(y)===supK(v)))o.push(v)});return o.length?o:['']};
 const G=new Map();SO.L.forEach(x=>sOf(x).forEach(sp=>{const k=supK(sp);if(!G.has(k))G.set(k,{n:sp,L:[]});G.get(k).L.push(x)}));
 const gs=[...G.values()].sort((a,b)=>String(a.n).localeCompare(String(b.n),'he'));
 const b=(x,st,t,sp)=>`<button type="button" class="btn g s grow" style="white-space:nowrap" data-a="oxSoSt" data-id="${esc(x.id)}" data-s="${st}"${sp!=null?` data-sup="${esc(sp)}"`:''}>${t}</button>`;
 const row=(x,g)=>{const ss=sOf(x),oth=ss.filter(v=>supK(v)!==supK(g.n)),os=x.st==='ord'&&x.osup?x.osup:'',here=!os||supK(os)===supK(g.n);
  return`<div class="li" style="cursor:default;flex-wrap:wrap"><div class="m"><b>${esc(x.n)}</b><small>כמות ${n3(x.qty)} · הזמנה #${x.no}${x.cust?' · '+esc(x.cust):''}${x.eta?' · צפי '+dmy(x.eta):''}${hasBr()&&x.br&&x.br!==NB?' · '+esc(brNm(x.br)):''}</small>${oth.length?`<small>רשום גם אצל: ${esc(oth.join(', '))}</small>`:''}</div><span class="tag${x.st==='ord'?' t1':''}">${x.st==='ord'?(os&&!here?'הוזמן אצל '+esc(os):'הוזמן'):'להזמין'}</span>
  <div class="row" style="width:100%;gap:6px;flex-wrap:wrap">${x.st==='open'?b(x,'ord','הוזמן',g.n):''}${b(x,'done','הגיע')}<button type="button" class="btn g s grow" style="white-space:nowrap" data-a="oxSoQty" data-id="${esc(x.id)}">כמות</button><button type="button" class="btn g s grow" style="white-space:nowrap" data-a="go" data-v="oxOrd" data-arg="${esc(x.ord)}">להזמנה</button>${b(x,'void','לא צריך')}</div></div>`};
 return{t:T,s:SO.L.length+' פריטים',h:`<p class="note">רשימה פנימית – לא נשלחת לספק. כשהסחורה מגיעה מסמנים "הגיע", ומכניסים אותה למלאי ב"הכנסת מלאי".</p>
 ${gs.length?gs.map(g=>`<div class="sec"><h3>${esc(g.n)} (${g.L.length})</h3></div>${g.L.map(x=>row(x,g)).join('')}`).join(''):'<div class="empty">אין מוצרים להזמין</div>'}
 <button type="button" class="btn g s w" data-a="oxSoRe" style="margin-top:8px">רענן</button>`}};
ACT.oxSoRe=()=>{SO.L=null;SO.err='';soLoad();rerender()};
ACT.oxSoSt=el=>{const id=el.dataset.id,st=el.dataset.s,sp=el.dataset.sup;const run=async()=>{el.disabled=true;try{await fnCall('supOrdSet',Object.assign({id,st},st==='ord'&&sp?{sup:sp}:{}));const x=(SO.L||[]).find(y=>y.id===id);if(x){if(st==='done'||st==='void')SO.L=SO.L.filter(y=>y!==x);else{x.st=st;if(st==='ord'&&sp&&!x.osup)x.osup=sp}}toast(st==='done'?'סומן: הגיע. אל תשכחו להכניס למלאי':'עודכן');rerender()}catch(e){el.disabled=false;if(e&&e.reason==='so-taken'){toast((e.message||'כבר הוזמן אצל ספק אחר')+' – הרשימה נטענת מחדש');ACT.oxSoRe();return}err(e)}};
 if(st==='void')ask('להוריד את המוצר מהרשימה "להזמין מספקים"?',run,'כן, להוריד');else run()};
// 17.12.2026: שינוי הכמות ב"להזמין מספקים"
ACT.oxSoQty=el=>{const x=(SO.L||[]).find(y=>y.id===el.dataset.id);if(!x)return;
 dlg(`<h3>כמות להזמין: ${esc(x.n)}</h3><form data-f="oxSoQtyF" data-id="${esc(x.id)}" autocomplete="off"><label class="f"><span>כמות</span><input name="q" inputmode="decimal" value="${esc(String(n3(x.qty)))}"></label>
 <div class="row" style="margin-top:10px"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.oxSoQtyF=async f=>{const x=(SO.L||[]).find(y=>y.id===f.dataset.id),q=num(f.q.value);if(!x)return closeDlg();if(!(q>0))return toast('כמות לא תקינה');
 const bt=f.querySelector('button:not([type])');if(bt)bt.disabled=true;try{await fnCall('supOrdSet',{id:x.id,qty:q});x.qty=q;closeDlg();toast('הכמות עודכנה');rerender()}catch(e){if(bt)bt.disabled=false;err(e)}};
// כניסה מרשימת ההזמנות
{const f=V.ox;if(f)V.ox=()=>{const r=f();try{if(!r||!r.h||!on())return r;if(SO.L===null&&!SO.busy&&!SO.err&&O.L){soFill();soLoad()}const n=SO.L?SO.L.length:0;
 const a0=r.h.indexOf('data-v="oxStock"'),at=a0>=0?r.h.indexOf('</div>',a0)+6:-1;if(at>5)r.h=r.h.slice(0,at)+`<button type="button" class="btn g s w" data-a="go" data-v="oxSup" style="margin-bottom:6px">להזמין מספקים${n?` (${n})`:''}</button>`+r.h.slice(at)}catch(e){}return r}} // אחרי שורת "הזמנה חדשה / מלאי / לקוחות"
/* ---------- 30.11.2026: "טופל" ללקוח עסקי – תצוגה מקדימה של חשבונית המס, ורק אחרי "אשר והפק" הפקה ושליחה (functions/ord-fin.js) ----------
   התצוגה לא צורכת מספר ולא כותבת כלום. עובד: משנה רק כמות (0 = השורה יורדת), עד הכמות שלוקטה. מנהל: גם מחיר, תיאור, שורה חדשה והנחה.
   כל שינוי → "עדכן תצוגה" (השרת מחשב מחדש). "אשר והפק" שולח את אותן שורות ואת החתימה של התצוגה – השרת מפיק רק אם הן זהות (אחרת pv-stale).
   "בטל" – לא מופק כלום, ההזמנה נשארת "בטיפול". */
const PV={};
const pvMgr=()=>mgr();
async function pvLoad(id,edit){const P=PV[id]||(PV[id]={});P.busy=1;P.err='';if(cur().v==='oxInvPv')rerender();
 try{const r=await fnCall('orderInvPv',Object.assign({id},edit||{}));P.r=r;P.sent=edit||null;P.dirty=0;P.lines=edit&&edit.lines?edit.lines.map(x=>Object.assign({},x)):r.lines.map((l,i)=>Object.assign({},l,{k:i}));{const nw=r.lines.filter(l=>l.k==null&&l.pid);let j=0;P.lines.forEach(l=>{if(l.pid&&l.k==null&&+l.q>0){const s0=nw[j++];if(s0){l.n=s0.n;if(!l.pe)l.p=s0.p}}})}/* סבב 2: מוצר חדש – השם והמחיר מהשרת *//* תיקון סבב 1: שורה שאופסה נשארת ברשימה (עובד שולח את כל השורות) */P.disc=r.disc||0}
 catch(e){P.err=e&&e.message||'התצוגה המקדימה נכשלה'}finally{P.busy=0;if(cur().v==='oxInvPv'&&!document.querySelector('#dlg[open]'))rerender()}}
const ilsA=a=>ils(a/100);
V.oxInvPv=id=>{const T='תצוגה מקדימה – חשבונית מס';if(!on())return{t:T,h:'<div class="empty">אין לך הרשאה להזמנות</div>'};
 const o=ordOf(id);if(!o)return{t:T,h:'<div class="empty">ההזמנה לא נמצאה</div>'};
 if(o.inv)return{t:T,s:'#'+o.no,h:`<div class="empty">להזמנה כבר יש חשבונית (#${esc(o.inv.no)})</div><button type="button" class="btn g w" data-a="oxPvX">חזרה להזמנה</button>`};
 if(OXQ.has(id,'orderFin'))return{t:T,s:'#'+o.no,h:'<div class="empty">הפקת החשבונית ממתינה לחיבור לאינטרנט. היא תופק ותישלח ללקוח לבד.</div><button type="button" class="btn g w" data-a="oxPvX" data-id="'+esc(id)+'">חזרה להזמנה</button>'};
 if(OXQ.off()&&!(PV[id]&&PV[id].r))return{t:T,s:'#'+o.no,h:`<div class="card"><b>#${esc(o.no)} · ${esc((o.cust||{}).name||'')}</b><p style="margin:6px 0 0">סה״כ: <b class="amt">${ils(o.gross!=null?o.gross:o.total)}</b></p><p class="note" style="margin:6px 0 0">אין אינטרנט, ולכן אי אפשר להציג את החשבונית. אפשר לשמור את ההפקה: כשיהיה חיבור החשבונית תופק ותישלח ללקוח לבד. אם הסכום ייצא שונה, היא לא תופק בלי אישור שלך.</p></div><button type="button" class="btn w" data-a="oxPvLater" data-id="${esc(id)}" style="margin-top:8px">להפיק כשיהיה אינטרנט</button><button type="button" class="btn g w" style="margin-top:6px" data-a="oxPvX" data-id="${esc(id)}">חזרה להזמנה</button>`};
 const P=PV[id];if(!P||(!P.r&&!P.busy&&!P.err)){pvLoad(id);return{t:T,s:'#'+o.no,h:'<div class="empty">מכין תצוגה מקדימה…</div>'}}
 if(!P.r)return{t:T,s:'#'+o.no,h:P.busy?'<div class="empty">מכין תצוגה מקדימה…</div>':`<div class="card"><p class="note" style="color:var(--bad)">${esc(P.err)}</p></div><button type="button" class="btn g w" data-a="oxPvRe" data-id="${esc(id)}">נסה שוב</button><button type="button" class="btn g w" style="margin-top:6px" data-a="oxPvX">חזרה להזמנה</button>`};
 const r=P.r,M=pvMgr(),c=o.cust||{},vmT=r.vm==='ex'?'לפני מע"מ':'כולל מע"מ';
 const lk=l=>!M&&!(l.pid&&l.k==null)&&(l.k==null||l.k>=(o.items||[]).length||!(+l.p>0));/* תיקון סבב 1: שורת התאמה/הנחה – נעולה לעובד (גם בשרת) */
 const row=(l,i)=>lk(l)?`<div class="card" style="margin:6px 0"><div class="row" style="gap:6px;justify-content:space-between"><b style="overflow-wrap:anywhere">${esc(l.n)}</b><span class="note">${n3(+l.q)} × ${ils(+l.p)}</span></div></div>`:`<div class="card" style="margin:6px 0"><div class="row" style="gap:6px;align-items:flex-end;flex-wrap:wrap">
  ${M?`<label class="f grow" style="min-width:140px;margin:0"><span>תיאור</span><input data-i="oxPvF" data-id="${esc(id)}" data-n="${i}" data-k="n" maxlength="120" value="${esc(l.n)}"></label>`:`<b class="grow" style="min-width:120px;overflow-wrap:anywhere">${esc(l.n)}</b>`}
  <label class="f" style="width:84px;margin:0"><span>כמות</span><input data-i="oxPvF" data-id="${esc(id)}" data-n="${i}" data-k="q" inputmode="decimal" value="${esc(l.q)}"></label>
  ${M?`<label class="f" style="width:96px;margin:0"><span>מחיר (${vmT})</span><input data-i="oxPvF" data-id="${esc(id)}" data-n="${i}" data-k="p" inputmode="decimal" value="${esc(l.p==null?'':l.p)}" placeholder="מחירון"></label>`:`<span class="note" style="padding-bottom:10px">× ${l.p==null?'לפי המחירון':ils(l.p)}</span>`}
  <button type="button" class="btn g s" data-a="oxPvRm" data-id="${esc(id)}" data-n="${i}" aria-label="הסר שורה">✕</button></div></div>`;
 const miss=(r.miss||[]).length?`<div class="card" style="border-color:var(--acc)"><b>חסרו בליקוט – לא בחשבונית</b>${r.miss.map(m=>`<div class="note">${esc(m.n)}${m.qty?' × '+n3(m.qty):''}</div>`).join('')}<p class="note" style="margin:4px 0 0">הלקוח יקבל הודעה על החוסר.</p></div>`:'';
 return{t:T,s:'הזמנה #'+o.no,h:`<div class="card"><b>#${o.no} · ${esc(c.name||'')}</b><p class="note" style="margin:4px 0 0">זו תצוגה מקדימה בלבד – עוד לא הופקה חשבונית ולא נשלח כלום.${r.draft?' החשבונית תצא כטיוטה (מסמכים רשמיים כבויים).':''}</p></div>
 ${miss}<div class="sec"><h3>שורות החשבונית</h3></div>${P.lines.map(row).join('')}
 <label class="f" style="margin-top:6px"><span>הוספת מוצר מהקטלוג</span><input data-i="oxPvQ" data-id="${esc(id)}" value="${esc(P.q||'')}" autocomplete="off"></label><div id="oxpvh">${pvHits(o,P.q)}</div>
 ${M?`<button type="button" class="btn g s w" data-a="oxPvAdd" data-id="${esc(id)}">＋ שורה חופשית</button><label class="f" style="margin-top:6px"><span>הנחה כללית (%)</span><input data-i="oxPvD" data-id="${esc(id)}" inputmode="decimal" value="${esc(P.disc||'')}"></label>`:'<p class="note">אפשר לשנות כמות (0 = להוריד את השורה) ולהוסיף מוצרים מהקטלוג – במחיר של הלקוח. מחיר, תיאור והנחה – מנהל.</p>'}
 ${P.dirty?`<p class="note" style="color:var(--bad)">שיניתם את החשבונית – לחצו "עדכן תצוגה" לפני ההפקה.</p><button type="button" class="btn w" data-a="oxPvRe" data-id="${esc(id)}"${P.busy?' disabled':''}>עדכן תצוגה</button>`:
 `<div class="card" style="margin-top:8px"><div class="row" style="justify-content:space-between"><span>לפני מע"מ</span><b>${ilsA(r.net)}</b></div><div class="row" style="justify-content:space-between"><span>מע"מ</span><b>${ilsA(r.vat)}</b></div>${r.disc?`<p class="note" style="margin:0">כולל הנחה ${r.disc}%</p>`:''}<div class="row" style="justify-content:space-between"><span>סה״כ</span><b class="amt">${ilsA(r.gross)}</b></div></div>
 <button type="button" class="btn g w" data-a="oxPvShow" data-id="${esc(id)}" style="margin-top:8px">הצג את החשבונית (כמו שתצא)</button>
 <button type="button" class="btn w" data-a="oxPvOk" data-id="${esc(id)}" style="margin-top:8px"${P.busy?' disabled':''}>אשר והפק</button>`}
 ${P.err?`<p class="note" style="color:var(--bad)">${esc(P.err)}</p>`:''}
 <button type="button" class="btn g w" data-a="oxPvX" data-id="${esc(id)}" style="margin-top:6px">בטל – לא להפיק</button>`}};
const pvP=el=>{const P=PV[el.dataset.id];return P&&P.r?P:null};
const pvHits=(o,t)=>{t=String(t||'').trim();if(!t)return '';const I=ix();const R=(I?ProdMatch.search(I,t,{limit:7}).map(r=>r.p):(O.P||[]).filter(p=>p.on!==false&&String(p.name).includes(t))).filter(p=>p&&p.on!==false).slice(0,6);
 return R.length?R.map(p=>`<button type="button" class="li" data-a="oxPvPick" data-id="${esc(o.id)}" data-p="${esc(p.id)}"><div class="m"><b>${esc(p.name)}</b><small>זמין${hasBr()&&o.br!==NB?' ב'+esc(brNm(o.br)):''}: ${av(p,o.br)}</small></div>${ico('plus','chev')}</button>`).join(''):'<p class="note">לא נמצא מוצר.</p>'};
INP.oxPvQ=el=>{const P=pvP(el),o=ordOf(el.dataset.id);if(!P||!o)return;P.q=el.value;const h=document.getElementById('oxpvh');if(h)h.innerHTML=pvHits(o,el.value)};
ACT.oxPvPick=el=>{const P=pvP(el),p=prod(el.dataset.p);if(!P||!p)return;P.lines.push({pid:p.id,n:String(p.name||''),q:1,p:null,k:undefined});P.q='';P.dirty=1;rerender()};
INP.oxPvF=el=>{const P=pvP(el);if(!P)return;const l=P.lines[+el.dataset.n];if(!l)return;const k=el.dataset.k;l[k]=el.value;if(k==='p')l.pe=1;P.dirty=1;const b=document.querySelector('[data-a="oxPvOk"]');if(b){b.disabled=true;b.textContent='עדכנו תצוגה קודם'}};
INP.oxPvD=el=>{const P=pvP(el);if(!P)return;P.disc=el.value;P.dirty=1;const b=document.querySelector('[data-a="oxPvOk"]');if(b){b.disabled=true;b.textContent='עדכנו תצוגה קודם'}};
ACT.oxPvRm=el=>{const P=pvP(el);if(!P)return;const i=+el.dataset.n;if(pvMgr())P.lines.splice(i,1);else P.lines[i].q=0;P.dirty=1;rerender()};
ACT.oxPvAdd=el=>{const P=pvP(el);if(!P||!pvMgr())return;P.lines.push({n:'',q:1,p:0,k:undefined});P.dirty=1;rerender()};
// הקלט לשרת מהשורות במסך. בלי שינוי – בלי lines (החשבונית מההזמנה כמו שהיא)
function pvEdit(P){const L=[];for(const l of P.lines){const q=num(l.q),p=num(l.p);if(!(q>=0))throw new Error('כמות לא תקינה');
  if(l.pid&&l.k==null){const x={pid:l.pid,q:n3(q)};if(pvMgr()&&l.pe){if(!isFinite(p))throw new Error('מחיר לא תקין');x.p=Math.round(p*100)/100}L.push(x);continue} /* סבב 2: מוצר חדש – המחיר מהשרת (מנהל רשאי לשנות) */
  if(pvMgr()&&!isFinite(p))throw new Error('מחיר לא תקין');
  const x={n:String(l.n||'').trim(),q:n3(q),p:pvMgr()?Math.round(p*100)/100:l.p};if(l.k!=null)x.k=l.k;if(pvMgr()&&!x.n)throw new Error('חסר תיאור לשורה');L.push(x)}
 const e={lines:L};if(pvMgr()){const d=String(P.disc==null?'':P.disc).trim();const dv=d===''?0:num(d);if(!(dv>=0&&dv<=100))throw new Error('הנחה: אחוז בין 0 ל-100');e.disc=dv}return e}
ACT.oxPvRe=el=>{const id=el.dataset.id,P=PV[id];if(!P||!P.r){delete PV[id];pvLoad(id);return}let e;try{e=pvEdit(P)}catch(x){return toast(x.message)}pvLoad(id,e)};
ACT.oxPvShow=async el=>{const P=pvP(el);if(!P)return;const du='data:application/pdf;base64,'+P.r.b64;try{if(typeof pdfView==='function'&&await pdfView(du,'תצוגה מקדימה – חשבונית מס'))return;if(typeof dxShareDU==='function')await dxShareDU(du,'תצוגה מקדימה – חשבונית מס')}catch(e){err(e)}};
ACT.oxPvLater=el=>{const id=el.dataset.id;try{OXQ.set('orderFin',{id})}catch(e){return err(e)}delete PV[id];toast('נשמר במכשיר – החשבונית תופק ותישלח לבד כשיהיה חיבור');NAV.pop();render(0)};
ACT.oxPvX=el=>{const id=el.dataset&&el.dataset.id;if(id)delete PV[id];if(cur().v==='oxInvPv'){NAV.pop();render(0)}};
ACT.oxPvOk=el=>{const id=el.dataset.id,P=pvP(el),o=ordOf(id);if(!P||P.dirty||!o)return;
 ask(`להפיק חשבונית מס על ${ilsA(P.r.gross)} ולשלוח ללקוח? ההזמנה תעבור ל"ממתין למשלוח".`,async()=>{P.busy=1;rerender();
  try{const r=await fnCall('orderPickFin',Object.assign({id,sig:P.r.sig},P.sent||{}));delete PV[id];
   const s=(r.ar&&r.ar.sent)||[],ok=s.some(x=>x.ok);toast(`חשבונית מס #${r.ar&&r.ar.no}${r.ar&&r.ar.draft?' (טיוטה)':''} הופקה · ${s.length?(ok?'נשלחה ללקוח':'לא נשלחה – אפשר לשלוח מכרטיס הלקוח'):'ללקוח אין ערוץ שליחה – שלחו מכרטיס הלקוח'}`);
   await after(id);{const i=NAV.findIndex(n=>n.v==='ox');if(i>=0){NAV.length=i+1;render(0)}else go('ox')}
   const ms=r.miss||[],ph=String((o.cust||{}).phone||'').replace(/\D/g,'');
   if(ms.length&&ph)dlg(`<h3>הודעה ללקוח על החוסר</h3><p class="note">החשבונית במייל כוללת את רשימת החוסרים. אפשר לשלוח גם בווטסאפ:</p><a class="btn w" style="display:flex;align-items:center;justify-content:center;text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/${esc(ph.replace(/^0/,'972'))}?text=${encodeURIComponent('שלום, בהזמנה #'+o.no+' חסרו המוצרים הבאים ולא חויבו: '+ms.map(m=>m.n+(m.qty?' × '+n3(m.qty):'')).join(', '))}">שלח בווטסאפ</a><button type="button" class="btn g w" style="margin-top:8px" data-a="closeDlg">סגור</button>`)}
  catch(e){P.busy=0;P.err=e&&e.message||'ההפקה נכשלה';if(e&&e.reason==='pv-stale'){delete PV[id];pvLoad(id)}else rerender();err(e)}},'כן, הפק')};

/* ---------- 30.11.2026: משלוחים – שליח (עובד עם המתג dlv, בלי הרשאת הזמנות) ומנהל: רשימת "ממתין למשלוח" ו"הגיע" (dlvList / orderArrived) ---------- */
const DV={L:null,busy:0,err:''};
const dvOn=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders')&&(mgr()||wp('dlv'));
async function dvLoad(){if(DV.busy)return;DV.busy=1;DV.err='';try{DV.L=(await fnCall('dlvList',{})).L||[]}catch(e){DV.err=e&&e.message||'הטעינה נכשלה'}finally{DV.busy=0;if(cur().v==='dlv')rerender()}}
V.dlv=()=>{const T='משלוחים';if(!dvOn())return{t:T,h:'<div class="empty">אין לך הרשאה למשלוחים</div>'};
 if(!DV.L){if(!DV.busy&&!DV.err)dvLoad();return{t:T,h:DV.err?`<div class="card"><p class="note">${esc(DV.err)}</p></div><button type="button" class="btn g w" data-a="dlvRe">נסה שוב</button>`:'<div class="empty">טוען…</div>'}}
 return{t:T,s:DV.L.length+' ממתינים למשלוח',h:(DV.L.length?DV.L.map(x=>`<div class="card" style="margin:6px 0"><b>#${x.no} · ${esc(x.name)}</b>${x.addr?`<p style="margin:4px 0 0">${esc(x.addr)}</p>`:''}${x.phone?`<p style="margin:4px 0 0"><a href="tel:${esc(x.phone)}" dir="ltr" style="color:var(--acc)">${esc(x.phone)}</a></p>`:''}<p class="note" style="margin:4px 0 0">${x.n} פריטים${hasBr()&&x.br&&x.br!==NB?' · '+esc(brNm(x.br)):''} · ${tm(x.at)}</p><button type="button" class="btn w" data-a="dlvArr" data-id="${esc(x.id)}" style="margin-top:6px">הגיע</button></div>`).join(''):'<div class="empty">אין הזמנות שממתינות למשלוח</div>')+'<button type="button" class="btn g s w" data-a="dlvRe" style="margin-top:8px">רענן</button>'}};
ACT.dlvRe=()=>{DV.L=null;DV.err='';dvLoad();rerender()};
ACT.dlvArr=el=>{const id=el.dataset.id;ask('ההזמנה הגיעה ללקוח? ההזמנה תיסגר.',async()=>{try{await fnCall('orderArrived',{id});DV.L=(DV.L||[]).filter(x=>x.id!==id);toast('נרשם: הגיע');rerender();if(O.L)after(id).catch(()=>{})}catch(e){err(e)}},'כן, הגיע')};
// כניסה: שורה ב"עוד" לשליח ולמנהל
{const m=V.more;if(m)V.more=()=>{const r=m();try{if(dvOn()&&r&&r.h&&r.h.includes('<div class="mlist">'))r.h=r.h.replace('<div class="mlist">',`<div class="mlist"><button class="opt" data-a="go" data-v="dlv"><span>משלוחים<small>הזמנות שממתינות למשלוח – סימון "הגיע"</small></span>${ico('chev')}</button>`)}catch(e){}return r}}
window.__oxPick={PS,sess,SO};
})();
