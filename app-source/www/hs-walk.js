/* חוסרים – "כל המוצרים" (23.12.2026): מעבר שבועי על כל מוצרי החנות. נטען אחרי hs.js ו-orders-staff.js. דורש חוסרים (suppliers) + הזמנות (ord).
   לשונית "כל המוצרים" במסך החוסרים (window.hsWalk.tab – רשימה, חיפוש, סינון), ומסך V.hsW – מוצר אחד בכל פעם (הקודם / דלג / הבא).
   לכל מוצר: "חסר במדף" / "צריך לשבוע הקרוב" (hsr עם ur, דרך __hs.mk), הזנת מלאי (stockSet), עריכה (טופס המוצר הקיים, __oxEditP),
   אוסף ספקים (prod.alts, דרך saveProduct) – החוסר מופיע אצל כל ספקי האוסף, והשבתה (on:false – "מלאי לא פעיל"; החוסרים הפתוחים של המוצר עוברים ל"נמחקו").
   צבעים וגדלים: מוצרים נפרדים של אותו מוצר (C.groupAll) מופיעים ברצף; מוצר עם ברקוד אחד – רשימת prod.cols, ובסימון "חסר" בוחרים מה חסר (hsr.vr).
   "עברתי השבוע" נשמר רק במכשיר (localStorage), לפי משתמש, סניף ושבוע (מיום ראשון). */
(function(){'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined'||!window.__hs||!window.HsCore)return;
const C=window.HsCore,X=window.__hs,NB='_';
const fnCall=(n,d)=>{if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const OX=()=>window.__ox||{};
const ok=()=>X.on()&&X.ordOn();
const rid=()=>{const a=new Uint8Array(12);crypto.getRandomValues(a);return 'r'+[...a].map(x=>x.toString(36).padStart(2,'0')).join('').slice(0,22)};
const n3=x=>Math.round(x*1000)/1000;
const num=v=>{const s=String(v==null?'':v).trim().replace(',','.');const n=Number(s);return s!==''&&isFinite(n)?n:null};
const oerr=e=>toast(e&&e.reason==='manager-only'?'הזנת מלאי לעובד תפעל אחרי עדכון השרת':e&&e.message||'הפעולה נכשלה');
const hasBr=()=>brAll().some(b=>b.on);
const myBr=()=>hasBr()?brList():[];
const PG=60;
const W0=()=>({who:'',br:'',sq:'',cat:'',sup:'',left:false,n:PG,pid:'',q:{},busy:{},done:null,dk:'',ld:0,al:null,c:null});
let W=W0();
const chk=()=>{const w=(SY&&SY.uid||'')+'|'+(SY&&SY.bizId||'');if(W.who!==w){W=W0();W.who=w}const B=myBr();if(!B.length)W.br=NB;else if(!B.some(b=>b.id===W.br))W.br=B[0].id};

/* ---------- מה כבר עברתי השבוע ---------- */
const PRE='lp-hsw|';
const wk=()=>{const d=new Date();d.setDate(d.getDate()-d.getDay());return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate()};
const done=()=>{const k=PRE+W.who+'|'+W.br+'|'+wk();if(W.dk!==k||!W.done){W.dk=k;W.done=new Set();
 try{for(let i=localStorage.length-1;i>=0;i--){const y=localStorage.key(i);if(y&&y.startsWith(PRE)&&!y.endsWith('|'+wk()))localStorage.removeItem(y)}const a=JSON.parse(localStorage.getItem(k)||'[]');if(Array.isArray(a))W.done=new Set(a)}catch(e){}}return W.done};
const mark=id=>{const D=done();if(D.has(id))return;D.add(id);try{localStorage.setItem(W.dk,JSON.stringify([...D]))}catch(e){}};

/* ---------- מוצרים ---------- */
function load(){if(W.ld)return;const o=OX();if(o.P&&!o.pMore)return;W.ld=1;const w=W;
 Promise.resolve(o.P?new Promise(r=>setTimeout(r,900)):window.__oxLoadAll()).catch(()=>{}).then(()=>{w.ld=0;if(W===w&&(OX().P||OX().err))paint()})}
const typing=()=>{const a=document.activeElement;return !!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.closest('#main'))};
const mine=()=>{const v=cur().v;return v==='hsW'||(v==='hs'&&X.HS().tab==='all')};
function paint(){try{if(mine()&&!typing()&&!document.querySelector('#dlg[open]'))rerender()}catch(e){}}
const prod=id=>(OX().P||[]).find(p=>p.id===id);
const setP=(id,o)=>{const O=OX();O.P=(O.P||[]).map(p=>p.id===id?Object.assign({},p,o):p);O.sm=null};
const catNm=id=>{const c=(OX().C||[]).find(x=>x.id===id);return c?c.name:''};
const col=new Intl.Collator('he',{numeric:true});
/* כל המוצרים הפעילים, לפי קטגוריה ואז שם. נבנה מחדש רק כשהמוצרים או הקטגוריות השתנו */
function act(){const O=OX();if(W.c&&W.c.P===O.P&&W.c.C===O.C)return W.c.L;const cn=new Map((O.C||[]).map(c=>[c.id,String(c.name||'')]));
 const L=(O.P||[]).filter(p=>p&&p.on!==false&&p.name).map(p=>({p,s:[p.name,p.barcode,p.sku,p.cx,p.sup].concat(p.bcx||[],p.cols||[],p.al||[],(p.alts||[]).flatMap(a=>[a.sup,a.n,a.bc])).filter(Boolean).join(' ').toLowerCase()}));
 /* מי ליד מי (C.groupAll). מחושב מחדש רק כששם, קטגוריה או הפרדה השתנו – לא בכל שינוי מלאי */
 const sg=JSON.stringify(L.map(x=>[x.p.id,x.p.name,cn.has(x.p.cat)?x.p.cat:'',x.p.sub||'',x.p.sep||'']))+JSON.stringify([...cn]);
 if(W.gs!==sg){W.gs=sg;W.g=C.groupAll(L.map(({p})=>({id:p.id,n:p.name,cat:cn.has(p.cat)?p.cat:'',sub:cn.get(p.sub)||'',sep:p.sep||''})));W.ord=null}
 L.forEach(x=>{x.g=W.g.get(x.p.id);x.c=cn.get(x.g.k)||'\uffff'});
 if(!W.ord){const lt=(a,b)=>a<b?-1:a>b?1:0;L.sort((a,b)=>col.compare(a.c,b.c)||lt(a.g.k,b.g.k)||col.compare(a.g.u,b.g.u)||col.compare(a.g.h,b.g.h)||lt(a.g.h,b.g.h)||lt(a.g.f,b.g.f)&&(col.compare(a.g.s,b.g.s)||lt(a.g.f,b.g.f))||col.compare(a.p.name,b.p.name)||lt(a.p.id,b.p.id));W.ord=new Map(L.map((x,i)=>[x.p.id,i]))}
 else L.sort((a,b)=>W.ord.get(a.p.id)-W.ord.get(b.p.id));
 const F=new Map();L.forEach(x=>{const k=x.g.f;if(!F.has(k))F.set(k,[]);F.get(k).push(x.p.id)});const M=new Map();F.forEach(a=>{if(a.length>1)a.forEach((id,i)=>M.set(id,{i:i+1,n:a.length,ids:a}))});W.c={P:O.P,C:O.C,L,M};return L}
const famOf=p=>{act();return W.c.M.get(p.id)||null};
const famT=p=>{const f=famOf(p);return f?`<span class="tag">צבע / גודל ${f.i} מתוך ${f.n}</span>`:''};
const supsOf=p=>[p.sup].concat((p.alts||[]).map(a=>a.sup)).filter(Boolean);
function list(all){const q=W.sq.toLowerCase().split(/\s+/).filter(Boolean),D=done();
 return act().filter(x=>(!W.cat||x.p.cat===W.cat||x.p.sub===W.cat||x.g.k===W.cat)&&(!W.sup||supsOf(x.p).some(s=>X.supK(s)===W.sup))&&q.every(w=>x.s.includes(w))&&(all||!W.left||!D.has(x.p.id))).map(x=>x.p)}
const qty=p=>{const v=p.q&&typeof p.q==='object'?p.q[W.br]:0;return typeof v==='number'?v:0};

/* ---------- החוסר הפתוח של המוצר ---------- */
/* מפה פעם אחת לכל ציור (idx) – לא סריקה של כל החוסרים לכל מוצר */
const nkOf=n=>C.keyOf(n,window.ProdMatch||null);
function idx(){const H=X.HS(),M=new Map(),N=new Map();(H.L||[]).concat(H.pend||[]).forEach(x=>{const id=x.pr&&x.pr.id;if(id){if(!M.has(id))M.set(id,x)}else if(x.nk&&!N.has(x.nk))N.set(x.nk,x)});return{M,N}}
const hsOf=(p,I)=>{I=I||idx();return I.M.get(p.id)||I.N.get(nkOf(p.name))||null};
const supId=nm=>{const k=X.supK(nm),s=k&&X.supList().find(x=>X.supK(x.name)===k);return s?s.id:k?C.nameId(nm):''};
const urTag=x=>!x?'':x.od?'<span class="tag">כבר הוזמן</span>':`<span class="tag${x.ur==='week'?'':' t1'}">${C.UR_L[x.ur]||'ברשימת החוסרים'}</span>${x.st==='pend'?'<span class="tag">ממתין לאישור מנהל</span>':''}`;
/* כל החוסרים של המוצר (לא רק הראשון) */
const hsAll=p=>{const H=X.HS(),k=nkOf(p.name);return(H.L||[]).concat(H.pend||[]).filter(x=>x.pr&&x.pr.id?x.pr.id===p.id:!!k&&x.nk===k)};
const custT=x=>x.cust&&(x.cust.nm||x.cust.ph)?'בקשה של '+(x.cust.nm||x.cust.ph):x.ord&&x.ord.id?'הזמנה #'+(x.ord.no||''):'';
const canTouch=x=>x.st==='open'||X.apr()||x.by===SY.uid;
/* עדכון שדות בחוסר קיים (דחיפות / ספקים) */
async function hsPut(x,F,u){F=Object.assign({},F,{ub:fbBy().slice(0,100),ut:X.nextUt(x)});await fsx('/hsr/'+x.id+'?'+X.mask(Object.keys(F))+(u?'&currentDocument.updateTime='+encodeURIComponent(u):''),{method:'PATCH',body:JSON.stringify({fields:X.flds(F)})});Object.assign(x,F);X.upLocal(x)}
const lock=async(id,el,fn)=>{if(W.busy[id])return;W.busy[id]=1;if(el)el.disabled=true;try{await fn()}finally{delete W.busy[id];if(el)el.disabled=false}};

const stale=()=>typeof DC!=='undefined'&&DC.stale;
/* החוסר כמו שהוא עכשיו בשרת: {x,u}. בלי חיבור, או כשיש לו שינוי שמחכה לשליחה – מה שבמכשיר. נסגר / נמחק – null */
async function cur1(x){if(window.OQ&&OQ.mine().some(i=>i.c==='hsr'&&i.id===x.id))return{x};let d;
 try{d=await fsx('/hsr/'+x.id)}catch(e){if(e&&e.offline)return{x};if(!e||e.code!==404)throw e;X.upLocal(Object.assign({},x,{st:'del'}));return null}
 if(stale())return{x};const y=X.DEC(d);if(!X.valid(y))return null;X.upLocal(y);return y.st==='open'||y.st==='pend'?{x:y,u:d.updateTime||''}:null}
async function curHs(p){const a=hsOf(p),r=a&&await cur1(a);if(r)return r;let L=[];try{L=await X.byPid(p.id)}catch(e){if(!e||!e.offline)throw e}
 for(const y of L){const z=await cur1(y);if(z)return z}return{x:null}}
/* המוצר ישר מהשרת (ספק או מחיר שהשתנו במכשיר אחר). בלי חיבור – מה שבמכשיר; must – בלי חיבור לא ממשיכים */
async function fresh(id,must){try{const c=fvj({mapValue:await fsx('/prod/'+encodeURIComponent(id))});if(stale()){if(must)throw new Error('אין חיבור לאינטרנט')}else if(c&&c.name){const O=OX();O.P=(O.P||[]).map(p=>p.id===id?Object.assign({},c,{id}):p);O.sm=null}}catch(e){if(must||!e||!e.offline)throw e}return prod(id)}
/* vr – הצבעים שנבחרו בחלון; undefined = עוד לא נבחרו */
ACT.hwNeed=el=>need(el.dataset.id,el.dataset.k,el);
function need(id,ur,el,vr,base){let p=prod(id);if(!p||!ok()||!C.UR.includes(ur))return;
 if(X.HS().L===null)return toast('החוסרים עוד נטענים – נסו שוב בעוד רגע');
 return lock(p.id,el,async()=>{try{const[r,q]=await Promise.all([curHs(p),fresh(p.id)]),x=r.x;p=q||p;if(p.on===false){toast('המוצר הושבת במכשיר אחר');return rerender()}
  if(!x||(!x.od&&canTouch(x))){if(!vr&&C.vrOf(p.cols).length)return vrOpen(p,ur,x);
   /* הבחירה השתנתה במכשיר אחר מאז שהחלון נפתח – מציגים את שתיהן יחד, ולא דורסים */
   if(vr&&C.vrOf(x&&x.vr).join('|')!==base){vrOpen(p,ur,x,vr);return toast('הבחירה השתנתה במכשיר אחר. בדקו ואשרו שוב.')}}
  if(x){if(x.od)return toast('המוצר כבר הוזמן'+(x.od.sup?' מ'+x.od.sup:''));if(!canTouch(x))return toast('המוצר כבר ממתין לאישור המנהל');
    if(x.ur===ur&&(!vr||C.vrOf(x.vr).join('|')===vr.join('|'))){mark(p.id);return toast('המוצר כבר ברשימת החוסרים')}try{await hsPut(x,vr?{ur,vr}:{ur},r.u)}catch(e){if(e&&[400,409,412].includes(e.code))return toast('הפריט השתנה במכשיר אחר. נסו שוב.');if(e&&e.code===403)return toast('לא עודכן: הפריט השתנה במכשיר אחר, או שהשרת עוד לא עודכן');throw e}toast('עודכן: '+C.UR_L[ur])}
   else{const b=C.bundle(p,supId),r=C.build({n:p.name,sups:b.sups,sx:b.sx,ur,vr,why:'store',pr:{id:p.id,bc:p.barcode,sku:p.sku}},window.ProdMatch||null);if(!r.ok)return toast(r.err);
    let y;try{y=await X.mk(r.d,0)}catch(e){if(e&&e.code===403)return toast('לא נשמר. הכפתור יפעל אחרי עדכון השרת.');throw e}X.upLocal(y);X.tilePaint();toast(y.st==='pend'?'נשלח לאישור המנהל':ur==='week'?'נכנס להזמנה – לא דחוף':'נכנס להזמנה')}
   mark(p.id)}catch(e){X.err(e)}
  rerender()})}
/* ---------- צבעים וגדלים (מוצר עם ברקוד אחד) ---------- */
const chip=(a,i,t,on)=>`<button type="button" class="chip${on?' on':''}" style="min-height:44px" data-a="${a}" data-n="${i}" aria-pressed="${on}">${esc(t)}</button>`;
const vrOpen=(p,ur,x,add)=>{const old=C.vrOf(x&&x.vr);W.vp={id:p.id,ur,L:[...new Set(C.vrOf(p.cols).concat(old,add||[]))].slice(0,40),b:old.join('|'),S:new Set(old.concat(add||[]))};vrDlg()};
const vrDlg=()=>{const v=W.vp,p=v&&prod(v.id);if(!p)return;dlg(`<h3>${esc(p.name)}</h3><p class="note" style="margin-top:0">אילו צבעים או גדלים צריך? · ${C.UR_L[v.ur]}</p>
 <div class="hs-tg" style="max-height:46vh;overflow:auto">${chip('hwVall','','הכול',v.S.size===v.L.length)}${v.L.map((t,i)=>chip('hwV',i,t,v.S.has(t))).join('')}</div>
 <div class="row" style="margin-top:12px"><button type="button" class="btn grow" data-a="hwVok">הוספה לחוסרים${v.S.size?' ('+v.S.size+')':''}</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div>`)};
ACT.hwV=el=>{const v=W.vp,t=v&&v.L[+el.dataset.n];if(t===undefined||!v)return;v.S.has(t)?v.S.delete(t):v.S.add(t);vrDlg()};
ACT.hwVall=()=>{const v=W.vp;if(!v)return;v.S=v.S.size===v.L.length?new Set():new Set(v.L);vrDlg()};
ACT.hwVok=el=>{const v=W.vp;if(!v)return;if(!v.S.size)return toast('בחרו לפחות צבע או גודל אחד');const vr=v.L.filter(t=>v.S.has(t));W.vp=null;closeDlg();return need(v.id,v.ur,el,vr,v.b)};
/* ---------- הפרדה: המערכת זיהתה בטעות כאותו מוצר ---------- */
const famDlg=()=>{const v=W.fm,p=v&&prod(v.id);if(!p)return;dlg(`<h3>לא אותו מוצר?</h3>${v.ids.length>1?`<p class="note" style="margin-top:0">המערכת חיברה את המוצרים האלה כצבעים או גדלים של אותו מוצר. סמנו את מי שלא שייך.</p>
 <div style="max-height:46vh;overflow:auto">${v.ids.map((id,i)=>{const q=prod(id);return q?`<label class="opt" style="min-height:44px"><span>${esc(q.name)}</span><input type="checkbox" data-c="hwFamC" data-n="${i}"${v.S.has(id)?' checked':''}></label>`:''}).join('')}</div>
 <button type="button" class="btn w" style="margin-top:12px" data-a="hwFamOk">הפרדת המסומנים</button>`:'<p class="note" style="margin-top:0">המוצר הופרד, והוא מופיע לבדו.</p>'}
 ${v.sep?'<button type="button" class="btn g w" style="margin-top:8px" data-a="hwFamBack">החזרה לסידור האוטומטי</button>':''}<button type="button" class="btn g w" style="margin-top:8px" data-a="closeDlg">ביטול</button>`)};
ACT.hwFam=el=>{const p=prod(el.dataset.id);if(!p)return;const f=famOf(p);W.fm={id:p.id,sep:p.sep||'',ids:f?f.ids.slice():[p.id],S:new Set(f?[p.id]:[])};famDlg()};
CHG.hwFamC=el=>{const v=W.fm,id=v&&v.ids[+el.dataset.n];if(id)el.checked?v.S.add(id):v.S.delete(id)};
const sepPut=(L,sep,el,msg)=>lock(W.fm.id,el,async()=>{let n=0;try{for(const id of L){await savP(id,{sep});setP(id,{sep:sep||undefined});n++}}catch(e){if(e&&e.reason==='bad-field')toast('ההפרדה תפעל אחרי עדכון השרת');else if(n)toast(`נשמרו ${n} מתוך ${L.length}. לחצו שוב כדי להשלים.`);else oerr(e)}
 if(n===L.length){W.fm=null;closeDlg();toast(msg)}rerender()});
ACT.hwFamOk=el=>{const v=W.fm;if(!v)return;if(!v.S.size)return toast('סמנו לפחות מוצר אחד');if(v.S.size===v.ids.length)return toast('השאירו לפחות מוצר אחד לא מסומן');
 return sepPut([...v.S],Date.now().toString(36)+Math.random().toString(36).slice(2,6),el,'הופרד')};
ACT.hwFamBack=el=>{const v=W.fm;if(!v||!v.sep)return;return sepPut((OX().P||[]).filter(x=>x.sep===v.sep).map(x=>x.id),'',el,'חזר לסידור האוטומטי')};
/* הגדרת הרשימה במוצר */
const colGet=async id=>{const c=fvj({mapValue:await fsx('/prod/'+encodeURIComponent(id))})||{};if(typeof DC!=='undefined'&&DC.stale)throw new Error('אין חיבור לאינטרנט');return C.vrOf(c.cols)};
const colDlg=()=>{const c=W.co,p=c&&prod(c.id);if(!p)return;dlg(`<h3>צבעים וגדלים: ${esc(p.name)}</h3><p class="note" style="margin-top:0">למוצר שכל הצבעים או הגדלים שלו באותו ברקוד. כשהמוצר חסר, בוחרים מהרשימה מה צריך.</p>
 <form data-f="hwCoF" autocomplete="off"><label class="f"><span>כל צבע או גודל בשורה (או עם פסיק ביניהם)</span><textarea name="t" rows="7" maxlength="1300" placeholder="אדום&#10;כחול&#10;לבן">${esc(c.t)}</textarea></label>
 <div class="row"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
const colOpen=(id,L)=>{setP(id,{cols:L});W.co={id,b:L.join('|'),t:L.join('\n')};colDlg()};
ACT.hwCol=el=>{const p=prod(el.dataset.id);if(p)return lock(p.id,el,async()=>{try{colOpen(p.id,await colGet(p.id))}catch(e){oerr(e)}})};
FRM.hwCoF=f=>{const c=W.co;if(!c)return;const R=String(f.t.value||'').split(/[\n,،]+/).map(v=>v.replace(/\s+/g,' ').trim()).filter(Boolean);if(R.some(v=>v.length>30))return toast('כל צבע או גודל – עד 30 תווים');const cols=[...new Set(R)];if(cols.length>40)return toast('אפשר עד 40 צבעים או גדלים');
 return lock(c.id,f.querySelector('button'),async()=>{try{const now=await colGet(c.id);if(now.join('|')!==c.b){colOpen(c.id,now);return toast('הרשימה השתנתה במכשיר אחר. זה המצב המעודכן – הוסיפו שוב את השינוי שלכם.')}await savP(c.id,{cols})}catch(e){return e&&e.reason==='bad-field'?toast('צבעים וגדלים יפעלו אחרי עדכון השרת'):oerr(e)}
  setP(c.id,{cols});W.co=null;closeDlg();toast(cols.length?'הצבעים והגדלים נשמרו':'הרשימה נמחקה');rerender()})};
ACT.hwUn=el=>{const p=prod(el.dataset.id),x=p&&hsOf(p);if(!x||!canTouch(x))return;const f=()=>lock(p.id,el,async()=>{if(await X.setSt(x.id,'del','del')){toast('הוסר מהחוסרים');rerender()}});
 /* חוסר שלא נוצר כאן, או ששייך ללקוח – שואלים קודם */const c=custT(x);if(!c&&x.ur)return f();ask(`להסיר את "${x.n}" מהחוסרים?${c?' זו '+c+'.':''} אפשר לשחזר אחר כך ב"נמחקו".`,f,'כן, הסר')};

/* ---------- מלאי ---------- */
INP.hwQ=el=>{W.q[el.dataset.id]=el.value};
FRM.hwQF=f=>{const id=f.dataset.id,p=prod(id),v=num(f.q.value);if(!p)return;if(v===null||v<0)return toast('כתבו כמה נשאר (מספר, 0 ומעלה)');
 return lock(id,f.querySelector('button'),async()=>{const br=W.br;try{await fnCall('stockSet',{reqId:rid(),pid:id,br:hasBr()?br:undefined,qty:v});const c=prod(id);if(c)setP(id,{q:Object.assign({},c.q||{},{[br]:v}),nc:undefined});delete W.q[id];mark(id);if(document.activeElement)document.activeElement.blur();toast('המלאי נשמר: '+n3(v));rerender()}catch(e){oerr(e)}})};

/* ---------- עריכה והשבתה ---------- */
ACT.hwEdit=async el=>{const id=el.dataset.id;try{await fresh(id,1);if(!await window.__oxEditP(id,()=>rerender()))toast('המוצר לא נמצא')}catch(e){oerr(e)}};
/* שמירת מוצר קיים: השם, המחיר והברקוד נקראים קודם מהשרת, כדי לא לדרוס שינוי שנעשה בינתיים */
async function savP(id,o){const d=await fsx('/prod/'+encodeURIComponent(id));if(typeof DC!=='undefined'&&DC.stale)throw new Error('אין חיבור לאינטרנט');const c=fvj({mapValue:d})||{};
 await fnCall('saveProduct',Object.assign({id,name:c.name,price:c.price,barcode:c.barcode||'',on:c.on!==false},o))}
ACT.hwOff=el=>{const p=prod(el.dataset.id);if(!p)return;if(X.HS().L===null)return toast('החוסרים עוד נטענים – נסו שוב בעוד רגע');const cs=hsAll(p).filter(x=>!x.od).map(custT).filter(Boolean);const br=Object.values(p.q||{}).reduce((s,v)=>s+(typeof v==='number'?v:0),0);
 ask(`להשבית את "${p.name}"?${br>0?' רשומות ממנו '+n3(br)+' יחידות במלאי.':''} הוא ייעלם מהרשימה הזאת, מההזמנות, מהקופה ומהמלאי הרגיל. אפשר להחזיר אותו מ"מלאי לא פעיל".${cs.length?' שימו לב: יורדת גם '+cs.join(', ')+'.':''}`,()=>lock(p.id,null,async()=>{
  const L=list(),i=L.findIndex(x=>x.id===p.id);
  try{await savP(p.id,{on:false})}catch(e){if(!(e&&e.offline&&window.OXQ))return oerr(e);try{OXQ.set('prodOn',{id:p.id,on:false})}catch(z){return oerr(z)}}
  try{(await X.byPid(p.id)).forEach(X.upLocal)}catch(e){}
  const A=hsAll(p);setP(p.id,{on:false});let bad=0,od=0;for(const x of A){if(x.od)od++;else if(!canTouch(x)||!await X.setSt(x.id,'del','del'))bad++}
  if(cur().v==='hsW'&&W.pid===p.id)W.pid=(L[i+1]||L[i-1]||{}).id||'';
  toast('המוצר הושבת'+(od?'. הוא כבר הוזמן, ולכן נשאר בחוסרים עד שיגיע':'')+(bad?'. חוסר שלו נשאר ברשימה – צריך להסיר אותו שם':''));rerender()}),'כן, השבת')};

/* ---------- אוסף ספקים ---------- */
const altRow=(a,i)=>`<div class="card" style="padding:10px 12px"><label class="f"><span>ספק</span><input data-i="hwAl" data-n="${i}" data-k="sup" list="hwSupL" maxlength="60" value="${esc(a.sup||'')}" autocomplete="off"></label>
 <label class="f"><span>שם המוצר אצל הספק (ריק = אותו שם)</span><input data-i="hwAl" data-n="${i}" data-k="n" maxlength="60" value="${esc(a.n||'')}" autocomplete="off"></label>
 <label class="f"><span>ברקוד אצל הספק (רשות)</span><input data-i="hwAl" data-n="${i}" data-k="bc" maxlength="30" dir="ltr" value="${esc(a.bc||'')}" autocomplete="off"></label>
 <button type="button" class="btn g s w" data-a="hwAlRm" data-n="${i}">הסרת הספק</button></div>`;
const altDlg=()=>{const A=W.al,p=A&&prod(A.id);if(!p)return;dlg(`<h3>אוסף ספקים: ${esc(p.name)}</h3><p class="note" style="margin-top:0">כשהמוצר חסר, הוא יופיע אצל כל הספקים שכאן – אותו מוצר עם ברקוד אחר, או מוצר משלים.</p>
 <p class="note">${p.sup?'ספק ראשי: <b>'+esc(p.sup)+'</b>':'למוצר אין ספק ראשי. אפשר להוסיף אותו ב"עריכת המוצר".'}</p>
 <datalist id="hwSupL">${X.supList().map(s=>`<option value="${esc(s.name)}">`).join('')}</datalist>
 <div style="max-height:46vh;overflow:auto">${A.L.map(altRow).join('')}</div>
 ${A.L.length<9?'<button type="button" class="btn g s w" style="margin-top:8px" data-a="hwAlAdd">＋ ספק נוסף</button>':''}
 <div class="row" style="margin-top:10px"><button type="button" class="btn grow" data-a="hwAlSave">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div>`)};
/* האוסף נקרא מהשרת בפתיחה ושוב בשמירה – ספק שנוסף בינתיים במכשיר אחר לא נדרס */
const altJ=L=>JSON.stringify((L||[]).map(a=>[a.sup||'',a.n||'',a.bc||'']));
const altGet=async id=>{const c=fvj({mapValue:await fsx('/prod/'+encodeURIComponent(id))})||{};if(typeof DC!=='undefined'&&DC.stale)throw new Error('אין חיבור לאינטרנט');return Array.isArray(c.alts)?c.alts:[]};
const altOpen=(id,A)=>{setP(id,{alts:A});const L=A.map(a=>Object.assign({},a));W.al={id,b:altJ(A),L:L.length?L:[{}]};altDlg()};
ACT.hwAlt=el=>{const p=prod(el.dataset.id);if(p)return lock(p.id,el,async()=>{try{altOpen(p.id,await altGet(p.id))}catch(e){oerr(e)}})};
INP.hwAl=el=>{const r=W.al&&W.al.L[+el.dataset.n];if(r)r[el.dataset.k]=el.value};
ACT.hwAlAdd=()=>{if(!W.al)return;W.al.L.push({});altDlg()};
ACT.hwAlRm=el=>{if(!W.al)return;W.al.L.splice(+el.dataset.n,1);altDlg()};
ACT.hwAlSave=el=>{const A=W.al,p=A&&prod(A.id);if(!p)return;const c=v=>String(v||'').replace(/\s+/g,' ').trim(),alts=[];
 for(const r of A.L){const a={sup:c(r.sup)},n=c(r.n),bc=c(r.bc);if(!a.sup&&!n&&!bc)continue;if(!a.sup)return toast('כתבו שם ספק בכל שורה');if(bc&&!/^[0-9A-Za-z-]{3,30}$/.test(bc))return toast('ברקוד: ספרות או אותיות באנגלית, 3 עד 30');if(n)a.n=n;if(bc)a.bc=bc;alts.push(a)}
 return lock(p.id,el,async()=>{try{const now=await altGet(p.id);if(altJ(now)!==A.b){altOpen(p.id,now);return toast('האוסף השתנה במכשיר אחר. זה המצב המעודכן – הוסיפו שוב את השינוי שלכם.')}await savP(p.id,{alts})}catch(e){return e&&e.reason==='bad-field'?toast('אוסף ספקים יפעל אחרי עדכון השרת'):oerr(e)}
  setP(p.id,{alts});W.al=null;closeDlg();if(window.supSyncNames)window.supSyncNames(alts.map(a=>a.sup));let msg='אוסף הספקים נשמר';
  /* המוצר כבר בחוסרים – מוסיפים לו את הספקים החדשים (ספק שנוסף שם ביד נשאר; ספק שהוסר מהאוסף – יורד) */
  const q=prod(p.id),x=hsOf(q);if(x&&!x.od&&canTouch(x)){const b0=C.bundle(p,supId),b=C.bundle(q,supId),own=x.gen?[]:(x.sups||[]).map((id,i)=>({id,name:(x.supN||[])[i]||''})).filter(s=>!b0.sups.some(y=>y.id===s.id)&&!b.sups.some(y=>y.id===s.id));
   const S=b.sups.concat(own).slice(0,C.MAXS);try{await hsPut(x,{gen:!S.length,sups:S.map(s=>s.id),supN:S.map(s=>s.name.slice(0,60)),sx:b.sx});msg+=', והחוסר עודכן אצל כל הספקים'}catch(e){msg+=', אבל החוסר הפתוח לא עודכן'}}
  toast(msg);rerender()})};

/* ---------- תצוגה ---------- */
const bt=(a,id,t,cl,x)=>`<button type="button" class="btn ${cl||'g'} s" style="min-height:44px" data-a="${a}" data-id="${esc(id)}"${x||''}>${t}</button>`;
const needB=(p,x,big)=>{const b=(k,t)=>`<button type="button" class="btn ${x&&(x.ur===k)?'':'g'}${big?'':' s'} grow" style="min-height:${big?56:44}px" data-a="hwNeed" data-k="${k}" data-id="${esc(p.id)}" aria-pressed="${!!(x&&x.ur===k)}">${t}</button>`;return b('shelf','חסר במדף')+b('week','צריך לשבוע הקרוב')};
const sub=p=>[p.cat?catNm(p.cat)+(p.sub?' / '+catNm(p.sub):''):'',supsOf(p).length?(supsOf(p).length>1?'ספקים: ':'ספק: ')+[...new Set(supsOf(p))].join(', '):'בלי ספק'].filter(Boolean).join(' · ');
const vrTg=x=>x?C.vrOf(x.vr).map(t=>`<span class="tag">${esc(t)}</span>`).join(''):'';
const rowH=(p,I)=>{const x=hsOf(p,I);return `<div class="card hs-it" data-hw="${esc(p.id)}" style="padding:10px 12px"><button type="button" data-a="hwOpen" data-id="${esc(p.id)}" style="all:unset;display:block;width:100%;cursor:pointer;min-height:44px"><b style="overflow-wrap:anywhere">${done().has(p.id)?'✓ ':''}${esc(p.name)}</b><small>${esc(sub(p))} · במלאי ${n3(qty(p))}${famOf(p)&&p.barcode?' · ברקוד '+esc(p.barcode):''}</small></button>
 ${x||famOf(p)?`<div class="hs-tg">${famT(p)}${urTag(x)}${vrTg(x)}</div>`:''}<div class="hs-acts">${needB(p,x)}</div><div class="hs-acts">${bt('hwEdit',p.id,'עריכה')}${bt('hwOpen',p.id,'מלאי ועוד')}</div></div>`};
const rowsH=()=>{const L=list(),I=idx();return (L.length?`<p class="note" style="margin:6px 0">${L.length} מוצרים</p>`:'')+L.slice(0,W.n).map(p=>rowH(p,I)).join('')+(L.length>W.n?`<button type="button" class="btn g w" data-a="hwMore">הצג עוד (${L.length-W.n} נוספים)</button>`:'')+(L.length?'':`<div class="empty">${W.left&&!W.sq?'עברתם על כל המוצרים השבוע 🎉':'לא נמצאו מוצרים'}</div>`)};
const wait=()=>{const O=OX();if(!O.P){load();return O.err&&!W.ld?`<div class="card"><p class="note" style="margin:0">${esc(O.err)}</p><button type="button" class="btn g w" style="margin-top:10px" data-a="hwRe">נסה שוב</button></div>`:'<div class="empty">טוען מוצרים…</div>'}if(O.pMore)load();return ''};
const part=()=>{const O=OX();return O.pMore?'<p class="note">טוען עוד מוצרים…</p>':O.pErr?'<p class="note neg">לא כל המוצרים נטענו – הרשימה חלקית.</p>':''};
const brH=()=>{const B=myBr();return B.length>1?`<div class="hs-tg" role="group" aria-label="סניף">${B.map(b=>`<button type="button" class="chip${W.br===b.id?' on':''}" data-a="hwBr" data-id="${esc(b.id)}" aria-pressed="${W.br===b.id}">${esc(b.name)}</button>`).join('')}</div>`:''};
function tab(){if(!ok())return '<div class="empty">צריך הרשאת הזמנות כדי לראות את המוצרים</div>';chk();const w=wait();if(w)return w;
 const A=act(),D=done(),n=A.filter(x=>D.has(x.p.id)).length,off=(OX().P||[]).filter(p=>p.on===false).length,CT=(OX().C||[]).filter(c=>!c.parent);
 const SN=new Map();A.forEach(x=>supsOf(x.p).forEach(s=>{const k=X.supK(s);if(k&&!SN.has(k))SN.set(k,s)}));const SL=[...SN].sort((a,b)=>col.compare(a[1],b[1]));
 return `<div class="card"><b>עברתם השבוע על ${n} מתוך ${A.length} מוצרים</b><button type="button" class="btn w" style="margin-top:10px;min-height:48px" data-a="hwGo">${n&&n<A.length?'המשך מעבר מוצר אחר מוצר':'מעבר מוצר אחר מוצר'}</button>${n?'<button type="button" class="btn g s w" style="margin-top:8px" data-a="hwZero">התחלה מחדש</button>':''}</div>${part()}${brH()}
 <label class="f"><span>חיפוש (שם, ברקוד או ספק)</span><input data-i="hwS" value="${esc(W.sq)}" autocomplete="off"></label>
 <div class="row"><label class="f grow"><span>קטגוריה</span><select data-c="hwC"><option value="">הכול</option>${CT.map(c=>`<option value="${esc(c.id)}"${W.cat===c.id?' selected':''}>${esc(c.name)}</option>`).join('')}</select></label>
 <label class="f grow"><span>ספק</span><select data-c="hwP"><option value="">הכול</option>${SL.map(([k,s])=>`<option value="${esc(k)}"${W.sup===k?' selected':''}>${esc(s)}</option>`).join('')}</select></label></div>
 <div class="hs-tg"><button type="button" class="chip${W.left?' on':''}" data-a="hwLeft" aria-pressed="${W.left}">רק מה שעוד לא עברתי</button><button type="button" class="chip" data-a="go" data-v="oxIna">מוצרים מושבתים (${off})</button></div>
 <div id="hwL">${rowsH()}</div>`}
const lp=()=>{const e=document.getElementById('hwL');if(e)e.innerHTML=rowsH()};
INP.hwS=el=>{W.sq=el.value;W.n=PG;lp()};
CHG.hwC=el=>{W.cat=el.value;W.n=PG;el.blur();rerender()};
CHG.hwP=el=>{W.sup=el.value;W.n=PG;el.blur();rerender()};
ACT.hwLeft=()=>{W.left=!W.left;W.n=PG;rerender()};
ACT.hwMore=()=>{W.n+=PG;lp()};
ACT.hwBr=el=>{W.br=el.dataset.id;W.q={};rerender()};
ACT.hwRe=()=>{OX().err='';rerender()};
ACT.hwZero=()=>ask('להתחיל את המעבר מחדש? הסימון "עברתי" יתאפס. החוסרים והמלאי שנרשמו נשארים.',()=>{done().clear();try{localStorage.removeItem(W.dk)}catch(e){}closeDlg();rerender()},'כן, מההתחלה');
ACT.hwOpen=el=>{W.pid=el.dataset.id;go('hsW')};
/* הבא: המוצר הבא ברשימה שעוד לא עברו עליו; אין כזה – הראשון שנשאר מתחילת הרשימה */
const nextId=()=>{const L=list(true),D=done(),i=L.findIndex(p=>p.id===W.pid),f=p=>!D.has(p.id)&&p.id!==W.pid;return ((L.slice(i+1).find(f)||L.find(f))||{}).id||''};
ACT.hwGo=()=>{W.pid='';W.pid=nextId()||(list(true)[0]||{}).id||'';if(!W.pid)return toast('אין מוצרים ברשימה');go('hsW')};
const toP=id=>{W.pid=id;rerender();try{window.scrollTo(0,0)}catch(e){}};
ACT.hwNext=()=>{mark(W.pid);toP(nextId()||'#end')};
ACT.hwPrev=()=>{const L=list(true),i=W.pid==='#end'?L.length:L.findIndex(p=>p.id===W.pid);if(i>0)toP(L[i-1].id)};
V.hsW=()=>{const T='מעבר על המוצרים';if(!ok())return{t:T,h:'<div class="empty">המסך הזה לא זמין</div>'};chk();const H=X.HS();if(!H.busy&&(H.L===null||Date.now()-H.at>60000))X.load();
 const w=wait();if(w)return{t:T,h:w};const L=list(true),D=done(),n=L.filter(p=>D.has(p.id)).length,p=prod(W.pid),i=L.findIndex(y=>y.id===W.pid);
 if(!p||p.on===false)return{t:T,h:`<div class="empty">${W.pid==='#end'?'סיימתם לעבור על כל המוצרים ברשימה 🎉':'המוצר לא נמצא ברשימה'}</div><button type="button" class="btn w" data-a="hwBack" data-v="sup">לחוסרים לפי ספק</button><button type="button" class="btn g w" style="margin-top:8px" data-a="hwBack" data-v="all">לרשימת המוצרים</button>`};
 const x=hsOf(p),c=OX().cost&&OX().cost[p.id],al=(p.alts||[]).length;
 return{t:T,s:`${i>=0?'מוצר '+(i+1)+' מתוך '+L.length+' · ':''}עברתם על ${n}`,h:`${part()}${brH()}<div class="card" data-hwp="${esc(p.id)}"><h3 style="margin:0;overflow-wrap:anywhere">${esc(p.name)}</h3>
 <p class="note" style="margin:6px 0">${esc(sub(p))}${p.barcode?' · ברקוד <bdi dir="ltr">'+esc(p.barcode)+'</bdi>':''}</p><p class="note" style="margin:0">מחיר ${ils(+p.price||0)}${typeof c==='number'?' · עלות '+ils(c)+' (כולל מע"מ)':''} · רשום במלאי <b>${n3(qty(p))}</b></p>
 ${x||famOf(p)?`<div class="hs-tg" style="margin-top:8px">${famT(p)}${urTag(x)}${vrTg(x)}${x&&custT(x)?`<span class="tag">${esc(custT(x))}</span>`:''}</div>`:''}
 <div class="hs-acts" style="margin-top:12px">${needB(p,x,1)}</div>${x&&!x.od&&canTouch(x)?`<div class="hs-acts">${bt('hwUn',p.id,'הסרה מהחוסרים')}</div>`:''}</div>
 <form class="card" data-f="hwQF" data-id="${esc(p.id)}" autocomplete="off"><label class="f"><span>כמה נשאר במלאי${myBr().length>1?' ב'+esc(brNm(W.br)):''}</span><input name="q" data-i="hwQ" data-id="${esc(p.id)}" inputmode="decimal" value="${esc(W.q[p.id]||'')}" placeholder="${n3(qty(p))}"></label><button class="btn g w">שמירת המלאי</button></form>
 <div class="hs-acts">${bt('hwEdit',p.id,'עריכת המוצר')}${bt('hwAlt',p.id,'אוסף ספקים'+(al?' ('+al+')':''))}${bt('hwCol',p.id,'צבעים וגדלים'+(C.vrOf(p.cols).length?' ('+C.vrOf(p.cols).length+')':''))}${famOf(p)||p.sep?bt('hwFam',p.id,p.sep&&!famOf(p)?'הופרד מהקבוצה':'לא אותו מוצר?'):''}${bt('hwOff',p.id,'השבתה')}</div>
 <div class="row" style="margin-top:14px"><button type="button" class="btn g grow" style="min-height:52px" data-a="hwPrev"${i>0?'':' disabled'}>הקודם</button><button type="button" class="btn grow" style="min-height:52px" data-a="hwNext">${D.has(p.id)?'למוצר הבא':'דלג למוצר הבא'}</button></div>`}};
ACT.hwBack=el=>{X.HS().tab=el.dataset.v==='sup'?'sup':'all';const i=NAV.map(x=>x.v).lastIndexOf('hs');if(i>=0){NAV.length=i+1;render(0)}else go('hs')};
window.hsWalk={tab};
})();
