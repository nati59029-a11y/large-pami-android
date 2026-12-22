/* 21.12.2026 – אליאקספרס, סבב 1 שלב E (+H): מסכי התהליך באפליקציה. קובץ עצמאי, נטען אחרי aex-browser.js, aex-set.js ו-po.js.
   כל העבודה (בקשה, אישור, מעקב) – במסכי האפליקציה. מסך אליאקספרס (AexBrowser) – לתשלום בלבד, ונפתח על הקישורים שהשרת מחזיר.
   מסכים: V.aex (הבקשות שלי / כל הבקשות + מצב התקרה), V.aexNew (בקשה חדשה – סל), V.aexC (כרטיס בקשה: תשלום, אישור, מעקב משלוח).
   שרת: functions/aex-req.js (aexReq, aexAct, aexStart, aexDone, aexShip, aexList, aexGet) ו-aex.js (aexMe). סכומים בשרת באגורות; כאן – שקלים.
   שלב F: בכרטיס – עלות נחיתה, קליטה למלאי (מסך הקליטה הקיים poRcv), מצב הרישום בהוצאות (מנהל), החזרה / בעיה / זיכוי (functions/aex-fin.js: aexRet) ותזכורת מחלוקת.
   סבב 2 שלב 3: "סוג מוצר" לכל שורה (aexMe.ty) – הצעה אוטומטית: מוצר מאושר מראש ← מילת זיהוי ← בינה מלאכותית בשרת (aexMe({sug})) ← "ללא סוג". אפשר לשנות לפני השליחה.
   הכול מוסתר כשהתוספת aex כבויה (SY.biz.features.aex === true בלבד) או כשאין הרשאה (aexMe.lv: req / buy / free). */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined'||typeof FRM==='undefined')return;
const GEN='הפעולה נכשלה, נסה שוב';
const OLDMSG='התכונה תפעל אחרי עדכון השרת';
const CAN=['req','buy','free'];
const ST={wait:'ממתין לאישור',ok:'אפשר לשלם',open:'בתשלום',done:'שולם',rej:'נדחה',cx:'בוטל'};
const STT={wait:' t1',ok:' t3',open:' t1',done:' t3',rej:' t4',cx:' t4'};
const SHIP=['ord','sent','way','il','post','arr'];
const SHIPN={ord:'הוזמן',sent:'נשלח',way:'בדרך',il:'הגיע לארץ',post:'בסניף דואר',arr:'הגיע'};
const WHY={item:'מחיר ליחידה מעל התקרה',buy:'מעל תקרת קנייה',mon:'מעל התקרה החודשית',lv:'אין הרשאה לקנות בלי אישור',pct:'יותר מ-5% מעל המאושר',nn:'יותר מדי "לא בוצעה" החודש',again:'פתיחה חוזרת אחרי "לא בוצעה"'};
const REJ=['המחיר גבוה מדי','אין צורך כרגע','יש כבר במלאי','לבחור מוצר אחר','אין תקציב החודש'];
const on=()=>{try{return(typeof isA==='function'&&isA()||typeof isW==='function'&&isW()||!!(SY&&SY.sa))&&!!(SY&&SY.biz&&SY.biz.features&&SY.biz.features.aex===true)}catch(e){return false}};
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const isOld=e=>!!e&&!e.offline&&(e.reason==='internal'||(!e.reason&&(e.message===GEN||e.message==='אין לך הרשאה לפעולה הזו')));
const msg=e=>!e?GEN:e.offline?(e.message||'אין חיבור לאינטרנט'):isOld(e)?OLDMSG:(e.message||GEN);
const offline=()=>{try{return navigator.onLine===false}catch(e){return false}};
const money=a=>a==null?'—':(a/100).toLocaleString('he-IL',{maximumFractionDigits:2})+' ₪';
const when=t=>{try{return t?new Date(t).toLocaleString('he-IL',{dateStyle:'short',timeStyle:'short'}):''}catch(e){return''}};
function toAg(v){v=String(v==null?'':v).trim().replace(',','.');if(!/^\d{1,6}(\.\d{1,2})?$/.test(v))return null;const a=Math.round(parseFloat(v)*100);return a>=0&&a<=10000000?a:null}
const rid=()=>{const a=new Uint8Array(12);(window.crypto||{getRandomValues:x=>x.forEach((_,i)=>x[i]=Math.random()*256)}).getRandomValues(a);return 'a'+[...a].map(x=>x.toString(36).padStart(2,'0')).join('').slice(0,22)};
const urlOk=u=>{try{const x=new URL(String(u||'').trim()),h=x.hostname.toLowerCase();return x.protocol==='https:'&&['aliexpress.com','aliexpress.us','aliexpress.ru'].some(a=>h===a||h.endsWith('.'+a))}catch(e){return false}};
const X={lq:null,lqAt:0,me:null,meLd:0,meErr:'',L:null,Ld:0,Lerr:'',flt:'all',cards:{},w:null,wLd:0,wAt:0,draft:null,busy:0,dn:{}};
const mgr=()=>!!(X.me&&X.me.mgr);
const can=()=>on()&&!!X.me&&X.me.on===true&&CAN.includes(X.me.lv);
const reV=re=>{try{if(re.test(cur().v))rerender()}catch(e){}};
const guard=async(el,fn)=>{if(X.busy)return;X.busy=1;if(el)el.disabled=true;try{return await fn()}finally{X.busy=0;if(el)el.disabled=false}};
const note=t=>`<p class="note">${t}</p>`;
const lsKey=k=>'aex'+k+':'+((SY&&SY.bizId)||'')+':'+((SY&&SY.uid)||'');
const lsGet=k=>{try{return JSON.parse(localStorage.getItem(lsKey(k))||'null')}catch(e){return null}};
const lsSet=(k,v)=>{try{if(v==null)localStorage.removeItem(lsKey(k));else localStorage.setItem(lsKey(k),JSON.stringify(v))}catch(e){}};
const brName=id=>{try{const b=(typeof brAll==='function'?brAll():[]).find(x=>x.id===id);return b?b.name:''}catch(e){return''}};

/* ---------- הרשאה ותקרות (aexMe) ---------- */
async function loadMe(force){if(X.meLd||!on()||(!force&&(X.me||X.meErr)))return;X.meLd=1;X.meErr='';
 try{X.me=await fnCall('aexMe',{})}catch(e){X.me=null;X.meErr=msg(e)}X.meLd=0;reV(/^(home|aex|aexNew|poL|aexC|aexSet|aexPre)$/)}
const quotaH=()=>{const m=X.me;if(!m)return'';
 if(m.mgr)return`<div class="card"><b>מנהל – בלי הגבלה</b><p class="note" style="margin:4px 0 0">נוצל החודש (${esc(m.month||'')}): ${esc(money(m.used))}</p></div>`;
 if(m.lv==='req')return`<div class="card"><b>בקשת קנייה</b><p class="note" style="margin:4px 0 0">כל בקשה עוברת לאישור מנהל. נוצל החודש: ${esc(money(m.used))}</p></div>`;
 if(m.lv==='free')return`<div class="card"><b>קנייה בלי הגבלה</b><p class="note" style="margin:4px 0 0">נוצל החודש: ${esc(money(m.used))}</p></div>`;
 const left=Math.max(0,(m.mon||0)-(m.used||0));
 return`<div class="card"><b>נשאר החודש: ${esc(money(left))}</b><p class="note" style="margin:4px 0 0">נוצל ${esc(money(m.used))} מתוך ${esc(money(m.mon))} · קנייה אחת עד ${esc(money(m.buy))} · מחיר מוצר עד ${esc(money(m.item))}${m.noAprMax>0?' · עד '+esc(money(m.noAprMax))+' משלמים מיד בלי אישור':''}</p></div>`};
const gate=T=>{if(!on())return{t:T,h:'<div class="empty">התוספת "אליאקספרס" לא פעילה בעסק הזה</div>'};loadMe();
 if(X.meErr)return{t:T,h:`<div class="card"><p>${esc(X.meErr)}</p><button class="btn g" data-a="aexMeRe">נסה שוב</button></div>`};
 if(!X.me)return{t:T,h:'<div class="empty">טוען…</div>'};
 if(!can())return{t:T,h:'<div class="empty">אין לך הרשאה לבקשות קנייה באליאקספרס. פנו למנהל.</div>'};return null};
ACT.aexMeRe=()=>{X.me=null;X.meErr='';loadMe(true);rerender()};

/* ---------- רשימה ---------- */
async function loadL(force){if(X.Ld||(!force&&(X.L||X.Lerr)))return;X.Ld=1;X.Lerr='';
 try{const r=await fnCall('aexList',{});X.L=r.L||[]}catch(e){X.L=null;X.Lerr=msg(e)}X.Ld=0;reV(/^aex$/)}
const shipSum=r=>{const a=Array.isArray(r.sh)?r.sh:[];if(!a.length)return'';const u=[...new Set(a.map(x=>x&&x.st?x.st:x))].filter(Boolean);return u.map(k=>SHIPN[k]||k).join(' · ')};
const rowH=r=>`<button class="li" data-a="go" data-v="aexC" data-arg="${esc(r.id)}"><div class="m"><b>${esc(r.n||'בקשה')}${r.cnt>1?' ועוד '+(r.cnt-1):''}</b><small>${esc(when(r.at))}${mgr()&&r.byName?' · '+esc(r.byName):''}${r.br&&r.br!=='_'&&brName(r.br)?' · '+esc(brName(r.br)):''}${r.st==='done'&&shipSum(r)?' · '+esc(shipSum(r)):''}${r.st==='wait'&&r.why?' · '+esc(WHY[r.why]||''):''}${r.rt>0?' · החזרה פתוחה':''}</small></div><span class="tag${STT[r.st]||''}">${esc(ST[r.st]||r.st)}</span><b class="a">${esc(money(r.st==='done'&&r.paid?r.paid:r.est))}</b></button>`;
V.aex=()=>{const T='אליאקספרס',g=gate(T);if(g)return g;loadL();
 const M=mgr(),L0=X.L||[],L=L0.filter(r=>X.flt==='all'||r.st===X.flt||(X.flt==='mine'&&r.by===SY.uid));
 const chips=[['all','הכול'],...(M?[['mine','שלי']]:[]),['wait','ממתין'],['ok','אפשר לשלם'],['open','בתשלום'],['done','שולם'],['rej','נדחה'],['cx','בוטל']];
 const cnt=k=>L0.filter(r=>k==='all'||r.st===k||(k==='mine'&&r.by===SY.uid)).length;
 let h=quotaH()+`<button class="btn w" data-a="go" data-v="aexNew">＋ בקשה חדשה</button>`;
 if(lsGet('draft'))h+=`<button class="ban" style="margin-top:8px" data-a="go" data-v="aexNew"><span class="tag t1">טיוטה</span><span style="flex:1">יש בקשה שלא נשלחה (נשמרה בטלפון)</span></button>`;
 h+=`<div class="sec"><h3>${M?'כל הבקשות':'הבקשות שלי'}</h3></div><div class="chips scroll-x nw" role="group" aria-label="סינון לפי מצב">${chips.map(([k,l])=>`<button class="chip${X.flt===k?' on':''}" data-a="aexFlt" data-k="${k}">${l} (${cnt(k)})</button>`).join('')}</div>`;
 if(X.Lerr)h+=`<div class="card"><p>${esc(X.Lerr)}</p><button class="btn g" data-a="aexLRe">נסה שוב</button></div>`;
 else if(!X.L)h+='<div class="empty">טוען…</div>';
 else h+=L.length?L.map(rowH).join(''):'<div class="empty">אין בקשות במצב הזה</div>';
 if(window.AexBrowser&&AexBrowser.avail())h+=`<button class="btn g w" style="margin-top:14px" data-a="aexOut">התנתק מחשבון אליאקספרס בטלפון הזה</button>`;
 return{t:T,s:M?'כל הבקשות':'הבקשות שלי',h}};
ACT.aexOut=()=>ask('להתנתק מחשבון אליאקספרס בטלפון הזה? בקנייה הבאה יהיה צריך להתחבר שוב.',()=>guard(null,async()=>{await AexBrowser.logout()}),'התנתק');
ACT.aexFlt=el=>{X.flt=el.dataset.k||'all';rerender()};
ACT.aexLRe=()=>{X.L=null;X.Lerr='';loadL(true);rerender()};
ACT.aexGo=()=>{if(!on())return;go('aex')};

/* ---------- בקשה חדשה ---------- */
const emptyLine=()=>({n:'',url:'',var:'',qty:'1',unit:'',stock:false,pn:'',pid:'',cat:'',cb:'',cn:''});
/* סוגי מוצרים (aexMe.ty). cat = שם הסוג; cb = מי בחר: pre / kw / ai / prev (הקנייה הקודמת) / me (המשתמש – לא נדרס); cn = השם/הקישור שעבורו הוצע */
const tys=()=>X.me&&Array.isArray(X.me.ty)?X.me.ty:[];
const norm=s=>String(s||'').toLowerCase().replace(/\s+/g,' ').trim();
function tyGuess(n,ty){const s=norm(n);if(!s)return'';for(const t of ty||[])for(const k of t.kw||[]){const w=norm(k);if(w.length>=2&&s.includes(w))return t.n}return''}
const preCat=l=>{try{const L=X.me&&Array.isArray(X.me.pre)?X.me.pre:[],u=String(l.url||'').trim(),e=u&&L.find(x=>x.url===u&&x.cat);return e&&tys().some(t=>t.n===e.cat)?e.cat:''}catch(e){return''}};
const CBN={pre:'לפי המוצר המאושר מראש',kw:'לפי מילת זיהוי',ai:'הצעה של בינה מלאכותית',prev:'מהקנייה הקודמת'};
function setCat(i,t,cb){const l=X.draft&&X.draft.lines[i];if(!l||l.cb==='me')return;l.cat=t;l.cb=t?cb:'';saveDraft();
 const f=cur0(),sl=f&&f.querySelector('select[name="cat'+i+'"]'),nt=f&&f.querySelector('[data-aexcb="'+i+'"]');if(sl)sl.value=t;if(nt)nt.textContent=t&&CBN[cb]?'הוצע אוטומטית – '+CBN[cb]+'. אפשר לשנות.':''}
/* הצעה לשורה i אחרי שינוי שם / קישור: מאושר מראש ← מילת זיהוי (במכשיר) ← בינה מלאכותית (בשרת, רק שם המוצר) ← ריק */
async function sugCat(i){const l=X.draft&&X.draft.lines[i],ty=tys();if(!l||!ty.length||l.cb==='me')return;const key=l.url+'|'+l.n;if(l.cn===key)return;l.cn=key;if(l.cb==='prev')l.cb='';/* השם / הקישור השתנו – זו כבר לא הבחירה מהקנייה הקודמת */
 let t=preCat(l);if(t)return setCat(i,t,'pre');t=tyGuess(l.n,ty);if(t)return setCat(i,t,'kw');
 if(!String(l.n).trim()||!X.me.tyAi||offline())return setCat(i,'','');
 try{const r=await fnCall('aexMe',{sug:[String(l.n).trim().slice(0,120)]}),s=r&&r.sug&&r.sug[0];/* לא לפי האובייקט: readForm יוצר שורות חדשות בכל הקלדה. לפי המפתח (גם אם שורה אחרת נמחקה והמספר זז) */
  /* כל השורות עם אותו שם וקישור (למשל שתי וריאציות); בחירה ידנית (setCat) וסוג מהקנייה הקודמת לא נדרסים */
  const c=s&&s.t&&ty.some(x=>x.n===s.t)?s.t:'';(X.draft?X.draft.lines:[]).forEach((x,j)=>{if(x.cn===key&&x.url+'|'+x.n===key&&x.cb!=='prev')setCat(j,c,s&&s.by||'')})}catch(e){/* בלי הצעה – "ללא סוג" */}}
/* "הזמן שוב" / "להזמין שוב": שורות עם fc – הסוג הקודם נשמר אם הוא עדיין ברשימה, ואחרת רצה ההצעה הרגילה. רץ בציור הטופס, כש-aexMe כבר נטען */
function fillCats(d){const ty=tys(),todo=[];d.lines.forEach((l,i)=>{if(!l.fc)return;delete l.fc;
 if(l.cat&&ty.some(t=>t.n===l.cat)){l.cb='prev';l.cn=l.url+'|'+l.n}else{l.cat='';l.cb='';l.cn='';todo.push(i)}});saveDraft();todo.forEach(i=>sugCat(i))}
const newDraft=()=>({reqId:rid(),br:'',note:'',lines:[emptyLine()]});
const saveDraft=()=>{if(X.draft)lsSet('draft',X.draft)};
const prods=()=>{try{return(window.__ox&&Array.isArray(__ox.P)?__ox.P:[])}catch(e){return[]}};
function readForm(f){const d=X.draft||(X.draft=newDraft()),x=fd(f);d.note=x.note||'';if(x.br!==undefined)d.br=x.br;
 d.lines=d.lines.map((l,i)=>{const pn=x['pn'+i]===undefined?String(l.pn||''):String(x['pn'+i]).trim(),p=pn&&prods().find(q=>q.name===pn);
  /* pid קיים נשמר (הזמן שוב / "להזמין שוב") אלא אם המשתמש בחר מוצר אחר או ריקן את הבחירה */
  const pid=p?p.id:(pn===String(l.pn||'')?(l.pid||''):'');
  const ct=x['cat'+i]===undefined?String(l.cat||''):String(x['cat'+i]),cb=ct!==String(l.cat||'')?'me':(l.cb||'');
  return{n:x['n'+i]||'',url:String(x['url'+i]||'').trim(),var:x['var'+i]||'',qty:x['qty'+i]||'1',unit:x['unit'+i]||'',stock:x['stock'+i]==='on',pn,pid,cat:ct,cb,cn:l.cn||''}});saveDraft();return d}
const estOf=d=>d.lines.reduce((s,l)=>{const q=parseInt(l.qty,10),u=toAg(l.unit);return s+(q>0&&u?q*u:0)},0);
function verdict(d){const m=X.me,est=estOf(d);if(!m||!est)return'';const maxU=Math.max(0,...d.lines.map(l=>toAg(l.unit)||0));
 let t;if(m.mgr||m.lv==='free')t='אפשר לשלם מיד';
 else if(m.lv==='req')t='יעבור לאישור מנהל';
 else if(maxU>m.item)t='יעבור לאישור מנהל – מחיר ליחידה מעל '+money(m.item);
 else if(est>m.buy)t='יעבור לאישור מנהל – מעל תקרת קנייה ('+money(m.buy)+')';
 else if((m.used||0)+est>m.mon)t='יעבור לאישור מנהל – מעל התקרה החודשית';
 else if(m.noAprMax>0&&est>m.noAprMax)t='יעבור לאישור מנהל – מעל '+money(m.noAprMax);
 else t='בתוך התקרה – אפשר לשלם מיד';
 return`סה"כ מוצהר: ${money(est)} · ${t} (התצוגה להערכה בלבד, השרת מחליט)`}
V.aexNew=()=>{const T='בקשה חדשה',g=gate(T);if(g)return g;
 if(!X.draft)X.draft=lsGet('draft')||newDraft();const d=X.draft;if(d.lines.some(l=>l.stock))ensureCat();if(d.lines.some(l=>l.fc))fillCats(d);const brs=(typeof brList==='function'?brList():[]),P=prods(),TY=tys();
 const line=(l,i)=>`<div class="card" data-aexl="${i}"><div class="row" style="justify-content:space-between"><b>מוצר ${i+1}</b>${d.lines.length>1?`<button type="button" class="btn s g" data-a="aexDel" data-i="${i}">הסר</button>`:''}</div>
 <label class="f"><span>קישור למוצר באליאקספרס</span><input name="url${i}" dir="ltr" inputmode="url" autocomplete="off" placeholder="https://www.aliexpress.com/item/..." value="${esc(l.url)}"></label>
 <label class="f"><span>שם המוצר</span><input name="n${i}" maxlength="120" autocomplete="off" value="${esc(l.n)}"></label>
 <div class="row" style="gap:8px"><label class="f grow"><span>כמות</span><input name="qty${i}" inputmode="numeric" dir="ltr" autocomplete="off" value="${esc(l.qty)}"></label>
 <label class="f grow"><span>מחיר ליחידה (₪)</span><input name="unit${i}" inputmode="decimal" dir="ltr" autocomplete="off" value="${esc(l.unit)}"></label></div>
 <p class="note" style="margin:0 0 6px">המחיר הוא המחיר שאתם רואים באליאקספרס (מוצהר – משמש לבדיקת התקרה, לא נבדק מול האתר).</p>
 <label class="f"><span>וריאציה (צבע / מידה, רשות)</span><input name="var${i}" maxlength="80" autocomplete="off" value="${esc(l.var)}"></label>
 <label class="chip" style="min-height:44px"><input type="checkbox" name="stock${i}"${l.stock?' checked':''}> למלאי (מוצר שנמכר בחנות)</label>
 ${P.length?`<label class="f"><span>מוצר מהקטלוג (רשות, ל"למלאי")</span><input name="pn${i}" list="aexPL" autocomplete="off" value="${esc(l.pn||'')}"></label>`:''}
 ${TY.length?`<label class="f"><span>סוג מוצר (לרישום בהוצאות)</span><select name="cat${i}"><option value="">ללא סוג</option>${TY.map(t=>`<option value="${esc(t.n)}"${l.cat===t.n?' selected':''}>${esc(t.n)}</option>`).join('')}</select></label><p class="note" style="margin:0 0 6px" data-aexcb="${i}">${l.cat&&CBN[l.cb]?'הוצע אוטומטית – '+CBN[l.cb]+'. אפשר לשנות.':''}</p>`:''}</div>`;
 return{t:T,s:'סל קנייה באליאקספרס',h:quotaH()+`<form data-f="aexReqF" id="aexF">${d.lines.map(line).join('')}
 ${P.length?`<datalist id="aexPL">${P.slice(0,3000).map(p=>`<option value="${esc(p.name)}">`).join('')}</datalist>`:(X.catLd?'<p class="note">טוען קטלוג מוצרים…</p>':'')}
 <button type="button" class="btn g w" style="margin:6px 0" data-a="aexAdd">＋ הוסף מוצר לסל</button>
 ${brs.length>1?`<label class="f"><span>סניף / מחלקה</span><select name="br">${brs.map(b=>`<option value="${esc(b.id)}"${d.br===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}</select></label>`:''}
 <label class="f"><span>הערה (רשות)</span><input name="note" maxlength="300" autocomplete="off" value="${esc(d.note)}"></label>
 <div class="card"><b id="aexEst">${esc(verdict(d))||'מלאו שם/קישור, כמות ומחיר'}</b></div>
 <button class="btn w">שליחת הבקשה</button>${note('אין חיבור לאינטרנט? הטיוטה נשמרת בטלפון ואפשר לשלוח אחר כך.')}
 <button type="button" class="btn g w" data-a="aexDraftX">מחיקת הטיוטה</button></form>`}};
document.addEventListener('input',e=>{const f=e.target&&e.target.closest&&e.target.closest('#aexF');if(!f||!X.draft)return;try{readForm(f);const b=document.getElementById('aexEst');if(b)b.textContent=verdict(X.draft)||'מלאו שם/קישור, כמות ומחיר'}catch(x){}});
const cur0=()=>document.getElementById('aexF');
ACT.aexAdd=()=>{const f=cur0();if(f)readForm(f);if(X.draft.lines.length>=30)return toast('עד 30 מוצרים בבקשה');X.draft.lines.push(emptyLine());saveDraft();rerender()};
ACT.aexDel=el=>{const f=cur0();if(f)readForm(f);X.draft.lines.splice(+el.dataset.i,1);if(!X.draft.lines.length)X.draft.lines.push(emptyLine());saveDraft();rerender()};
/* קטלוג המוצרים נטען לבד כשיש שורה "למלאי" (בלי כפתור) */
function ensureCat(){if(X.catLd||X.catTried||prods().length||typeof window.__oxLoadAll!=='function')return;X.catTried=1;X.catLd=1;
 Promise.resolve().then(()=>window.__oxLoadAll()).catch(()=>{}).then(()=>{X.catLd=0;reV(/^aexNew$/)})}
document.addEventListener('change',e=>{const t=e.target,f=t&&t.closest&&t.closest('#aexF');if(!f||!X.draft||!/^stock\d+$/.test(t.name||''))return;try{readForm(f);if(t.checked){ensureCat();rerender()}}catch(x){}});
/* סוג מוצר: הצעה אחרי עריכת השם או הקישור (ביציאה מהשדה – לא בכל הקשה) */
document.addEventListener('change',e=>{const t=e.target,f=t&&t.closest&&t.closest('#aexF'),m=/^(n|url)(\d+)$/.exec(t&&t.name||'');if(!f||!X.draft||!m)return;try{readForm(f);sugCat(+m[2])}catch(x){}});
/* העובד בחר סוג בעצמו – ההערה "הוצע אוטומטית" יורדת */
document.addEventListener('change',e=>{const t=e.target,f=t&&t.closest&&t.closest('#aexF'),m=/^cat(\d+)$/.exec(t&&t.name||'');if(!f||!X.draft||!m)return;try{readForm(f);const nt=f.querySelector('[data-aexcb="'+m[1]+'"]');if(nt)nt.textContent=''}catch(x){}});
/* כניסה רשמית לטופס בקשה ממולא (שלב G2 "להזמין שוב"): lines [{n,url,var,qty,unit (אגורות),stock,pn,pid}], opts {br} */
window.aexNewReq=(lines,o)=>{if(!on()||!Array.isArray(lines)||!lines.length)return false;o=o||{};
 X.draft={reqId:rid(),br:o.br&&o.br!=='_'?o.br:'',note:'',lines:lines.slice(0,30).map(l=>({n:String(l.n||'').slice(0,120),url:l.url||'',var:l.var||'',qty:String(l.qty||1),unit:l.unit>0?String(Math.round(l.unit)/100):'',stock:!!l.stock,pn:l.pn||pnOf(l.pid),pid:l.pid||'',cat:l.cat||'',fc:1}))};
 saveDraft();go('aexNew');return true};
ACT.aexDraftX=()=>ask('למחוק את הטיוטה?',()=>{X.draft=null;lsSet('draft',null);rerender()},'כן, מחק');
function build(d){const out=[];
 for(let i=0;i<d.lines.length;i++){const l=d.lines[i],k='מוצר '+(i+1)+': ';
  if(l.url&&!urlOk(l.url))throw new Error(k+'הקישור חייב להיות כתובת https של אליאקספרס');
  if(!l.url&&!String(l.n).trim())throw new Error(k+'הדביקו קישור או כתבו שם');
  const q=parseInt(l.qty,10);if(!(String(q)===String(l.qty).trim()&&q>=1&&q<=999))throw new Error(k+'כמות: מספר שלם 1 עד 999');
  const u=toAg(l.unit);if(!u)throw new Error(k+'מחיר ליחידה: סכום בשקלים (עד 2 ספרות אחרי הנקודה), גדול מאפס');
  const o={qty:q,unit:u};if(l.url)o.url=l.url;if(String(l.n).trim())o.n=String(l.n).trim();if(String(l.var).trim())o.var=String(l.var).trim();
  if(l.stock){o.stock=true;if(l.pid)o.pid=l.pid}if(l.cat&&tys().some(t=>t.n===l.cat))o.cat=l.cat;out.push(o)}
 return out}
FRM.aexReqF=f=>{if(!on())return;const b=f.querySelector('button:not([type=button])'),d=readForm(f);let lines;
 try{lines=build(d)}catch(e){return toast(e.message)}
 if(offline()){return toast('אין חיבור לאינטרנט – הטיוטה נשמרה בטלפון. שלחו אותה כשיחזור החיבור')}
 guard(b,async()=>{try{const o={reqId:d.reqId,lines};if(d.br)o.br=d.br;if(d.note.trim())o.note=d.note.trim();
   const r=await fnCall('aexReq',o);X.draft=null;lsSet('draft',null);X.L=null;X.cards={};X.me=null;loadMe(true);
   toast(r.st==='ok'?'הבקשה נשלחה – אפשר לשלם':'הבקשה נשלחה לאישור מנהל'+(r.why&&WHY[r.why]?' ('+WHY[r.why]+')':''));
   NAV.pop();go('aexC',r.id)}
  catch(e){if(e&&e.offline)toast('אין חיבור לאינטרנט – הטיוטה נשמרה בטלפון');else toast(msg(e))}})};

/* ---------- כרטיס בקשה ---------- */
async function loadC(id,force){const c=X.cards[id]||(X.cards[id]={});if(c.ld||(!force&&(c.d||c.err)))return;c.ld=1;c.err='';
 try{c.d=await fnCall('aexGet',{id})}catch(e){c.d=null;c.err=msg(e)}c.ld=0;reV(/^aexC$/)}
const reload=async id=>{await loadC(id,true);X.L=null;X.wAt=0;const d=getC(id);if(X.w&&d&&d.req.st!=='wait')X.w=X.w.filter(r=>r.id!==id);rerender()};
const tag=(t,c)=>`<span class="tag${c||''}">${esc(t)}</span>`;
const trkUrl=no=>no?'https://track.aliexpress.com/logisticsdetail.htm?tradeId='+encodeURIComponent(no):''; /* (לא מאומת) – אם לא עובר urlOk או אין תוסף, מספר המעקב מועתק */
/* ---------- שלב F: עלות נחיתה, קליטה למלאי, רישום בהוצאות, החזרה / בעיה (functions/aex-fin.js: aexRet; aex-ledger.js – הרישום ב-S.tx) ---------- */
const RWHY=[['nar','לא הגיע'],['dmg','הגיע פגום / שבור'],['wrong','לא תואם להזמנה'],['miss','חסר בחבילה'],['other','אחר']];
const RWHYN=Object.fromEntries(RWHY);
const RST={open:'נפתחה',sent:'נשלח חזרה',cr:'זיכוי התקבל',rej:'נדחתה'};
const RSTT={open:' t1',sent:' t1',cr:' t3',rej:' t4'};
const RSTH={'req-sent':'דיווח: שלחתי חזרה (לאישור מנהל)','req-cr':'דיווח: התקבל זיכוי (לאישור מנהל)'};
const FINW={sup:'לא נבחר ספק אליאקספרס בהגדרות (או כרטיס הספק של סוג המוצר הוסר)',cat:'קטגוריית הספק לא נמצאה',req:'חסר פרט חובה בטופס ההוצאה',form:'טופס ההוצאה לא אישר את הפרטים',other:'חסר פרט'};
const canRcv=()=>{try{return typeof V.poRcv==='function'&&(typeof bzF!=='function'||bzF('orders'))&&(typeof isA==='function'&&isA()||typeof wp==='function'&&(wp('ord')||wp('prc')))}catch(e){return false}};
const retLeft=(o,i)=>{const l=(o.lines||[])[i];return l?l.qty-(o.ret||[]).filter(x=>x.i===i&&x.st!=='rej').reduce((s,x)=>s+x.qty,0):0};
const crLeft=(o,i)=>{const l=(o.lines||[])[i];return l?(l.amt||0)-(o.ret||[]).filter(x=>x.i===i&&x.cr).reduce((s,x)=>s+x.cr.amt,0):0};
function finH(d,l,i,canSet){const o=d.ord,oid=esc(o.id||d.req.id);let h='';
 if(l.stock&&l.qty>0&&typeof l.amt==='number')h+=`<p class="note" style="margin:4px 0">עלות נחיתה ליחידה: <b>${esc(money(Math.round(l.amt/l.qty)))}</b> (כולל חלק יחסי מהמשלוח)</p>`;
 const P=d.po,j=P&&Array.isArray(P.li)?P.li.indexOf(i):-1,pl=j>=0&&P.lines?P.lines[j]:null;
 if(pl){const full=(pl.got||0)>=pl.qty;h+=`<p class="note" style="margin:4px 0">למלאי · הזמנת רכש #${esc(String(P.no||''))} · נקלט ${esc(String(pl.got||0))} מתוך ${esc(String(pl.qty))}</p>`;
  if(!full&&['ok','sent','part'].includes(P.st)){if(canRcv())h+=`<button class="btn g w" style="min-height:44px" data-a="aexRcv" data-po="${esc(P.id)}">קליטה למלאי</button>`;else if(l.sh&&l.sh.st==='arr')h+=note('ממתין לקליטה למלאי אצל מי שמורשה לרכש (המנהל קיבל התראה).')}}
 else if(l.stock&&!l.pid)h+=note('למלאי, אבל לא נבחר מוצר מהקטלוג – אין קליטה אוטומטית למלאי.');
 if(d.mgr&&Array.isArray(d.fin)){const f=d.fin.find(x=>x.k==='exp'&&x.i===i);if(f)h+=`<p class="note" style="margin:4px 0">${f.st==='ok'?'נרשם בהוצאות ✓':f.st==='man'?'לא נרשם בהוצאות – '+esc(FINW[f.why]||FINW.other):'ממתין לרישום בהוצאות (בטלפון של המנהל)'}</p>`}
 const R=(o.ret||[]).filter(x=>x.i===i);
 h+=R.map(x=>{const hist=(x.h||[]).slice().reverse().slice(0,8);const mine=canSet;
  const bt=(st,t,cls)=>`<button type="button" class="btn s${cls||' g'}" data-a="aexRetSt" data-o="${oid}" data-k="${esc(x.k)}" data-st="${st}">${t}</button>`;
  return`<div class="card" style="margin:8px 0 0;padding:8px"><div class="row" style="justify-content:space-between"><b>החזרה / בעיה · ${esc(String(x.qty))} יח'</b>${tag(RST[x.st]||x.st,RSTT[x.st])}</div>
  <p class="note" style="margin:4px 0">${esc(RWHYN[x.why]||'')}${x.note?' · '+esc(x.note):''}${x.out?' · יצא מהמלאי '+esc(String(x.out)):''}${x.cr?' · זיכוי '+esc(money(x.cr.amt)):''}</p>
  ${x.req?`<p style="margin:4px 0">${tag('ממתין לאישור מנהל',' t1')} ${esc(x.req.name||'')} דיווח: ${x.req.st==='cr'?'התקבל זיכוי '+esc(money(x.req.amt)):'שלחתי חזרה'}</p>`:''}
  ${mine?`<div class="row" style="flex-wrap:wrap;gap:6px">${d.mgr?`${x.st==='open'?bt('sent',x.req&&x.req.st==='sent'?'אישור: נשלח חזרה':'נשלח חזרה'):''}${x.st==='open'||x.st==='sent'?bt('cr',x.req&&x.req.st==='cr'?'אישור: התקבל זיכוי':'התקבל זיכוי','')+bt('rej','נדחתה'):''}${x.st==='rej'?bt('open','פתיחה מחדש'):''}`
   :`${x.st==='open'&&!(x.req&&x.req.st==='sent')?bt('sent','שלחתי חזרה'):''}${(x.st==='open'||x.st==='sent')&&!(x.req&&x.req.st==='cr')?bt('cr','דווח שהתקבל זיכוי',''):''}`}${x.img?`<button type="button" class="btn s g" data-a="aexRetImgV" data-o="${oid}" data-k="${esc(x.k)}">צפייה בצילום</button>`:x.st!=='cr'?`<button type="button" class="btn s g" data-a="aexRetImg" data-o="${oid}" data-k="${esc(x.k)}">צירוף צילום</button>`:''}</div>`:''}
  ${hist.length?`<div style="margin-top:6px">${hist.map(e=>`<p class="note" style="margin:2px 0">${esc(when(e.at))} · ${esc(e.name||'')} · ${esc(RST[e.st]||RSTH[e.st]||e.st||'')}${e.ok?' (לפי הדיווח של '+esc(e.ok)+')':''}${e.amt?' '+esc(money(e.amt)):''}${e.out?' · יצא מהמלאי '+esc(String(e.out)):''}${e.note?' · '+esc(e.note):''}</p>`).join('')}</div>`:''}</div>`}).join('');
 if(canSet&&retLeft(o,i)>0)h+=`<button type="button" class="btn g w" style="margin-top:8px;min-height:44px" data-a="aexRetNew" data-o="${oid}" data-i="${i}">החזרה / בעיה</button>`;
 return h}
function dueH(d){const o=d.ord;if(!o||!d.due||Date.now()<d.due)return'';
 const L=(o.lines||[]).filter((l,i)=>!(l.sh&&l.sh.st==='arr')&&!(o.ret||[]).some(x=>x.i===i&&x.st!=='rej'));if(!L.length)return'';
 return`<div class="card"><b>עבר זמן ההגעה – החבילה עדיין לא הגיעה</b><p class="note" style="margin:4px 0">כדאי לפתוח מחלוקת (בקשת החזר) באליאקספרס, ולרשום כאן: "החזרה / בעיה" ← "לא הגיע".</p></div>`}
function shipH(d){const o=d.ord;if(!o)return'';const own=d.req.by===SY.uid,canSet=own||d.mgr;
 const hist=(o.h||[]).slice().sort((a,b)=>(b.at||0)-(a.at||0)).slice(0,15);
 const open=(o.lines||[]).filter(l=>!(l.sh&&l.sh.st==='arr')).length;
 return dueH(d)+`<div class="sec"><h3>מעקב משלוח</h3></div>`+(o.lines||[]).map((l,i)=>{const s=l.sh||{},st=s.st||'ord',k=SHIP.indexOf(st),arr=st==='arr';
  return`<div class="card"><div class="row" style="justify-content:space-between"><b>${esc(l.n||'מוצר')}</b>${tag(SHIPN[st]||st,arr?' t3':' t1')}</div>
  <div class="chips nw" style="margin:6px 0">${SHIP.map((x,j)=>`<span class="chip${j<=k?' on':''}" style="cursor:default">${SHIPN[x]}</span>`).join('')}</div>
  ${s.tn?`<p style="margin:4px 0">מספר מעקב: <bdi dir="ltr"><b>${esc(s.tn)}</b></bdi> <button type="button" class="btn s g" data-a="aexTrk" data-tn="${esc(s.tn)}" data-no="${esc(o.no||'')}">פתח מעקב</button></p>`:''}
  ${arr?`<p class="note">הגיע${l.arrAt?' · '+esc(when(l.arrAt)):''}</p>`:''}
  ${canSet&&!arr?`<button class="btn w" style="font-size:1.1em;min-height:48px" data-a="aexArr" data-o="${esc(o.id||d.req.id)}" data-i="${i}">הגיע ✓</button>
  <form data-f="aexShipF" style="margin-top:8px"><input type="hidden" name="o" value="${esc(o.id||d.req.id)}"><input type="hidden" name="i" value="${i}">
  <label class="f"><span>מצב המשלוח</span><select name="st">${SHIP.filter(x=>x!=='arr').map(x=>`<option value="${x}"${x===st?' selected':''}>${SHIPN[x]}</option>`).join('')}</select></label>
  <label class="f"><span>מספר מעקב</span><input name="tn" dir="ltr" autocomplete="off" value="${esc(s.tn||'')}"></label><button class="btn g w">שמירת מעקב</button></form>`:''}
  ${canSet&&arr&&d.mgr?`<form data-f="aexShipF"><input type="hidden" name="o" value="${esc(o.id||d.req.id)}"><input type="hidden" name="i" value="${i}"><input type="hidden" name="st" value="post"><button class="btn g s">החזר ל"בסניף דואר" (מנהל)</button></form>`:''}${finH(d,l,i,canSet)}</div>`}).join('')
 +(canSet&&open>1?`<button class="btn g w" data-a="aexArr" data-o="${esc(o.id||d.req.id)}">כל החבילות הגיעו ✓</button>`:'')
 +(hist.length?`<div class="sec"><h3>היסטוריית משלוח</h3></div><div class="card">${hist.map(x=>`<p class="note" style="margin:2px 0">${esc(when(x.at))} · ${esc(x.name||'')} · ${esc(x.st?SHIPN[x.st]||x.st:'')}${x.tn?' · '+esc(x.tn):''}${x.note?' · '+esc(x.note):''}</p>`).join('')}</div>`:'')}
V.aexC=id=>{const T='בקשת קנייה',g=gate(T);if(g)return g;const c=X.cards[id]||{};loadC(id);
 if(c.err)return{t:T,h:`<div class="card"><p>${esc(c.err)}</p><button class="btn g" data-a="aexCRe" data-id="${esc(id)}">נסה שוב</button></div>`};
 if(!c.d)return{t:T,h:'<div class="empty">טוען…</div>'};
 const d=c.d,r=d.req,M=!!d.mgr,own=r.by===SY.uid,L=r.lines||[];
 let h=`<div class="card"><div class="row" style="justify-content:space-between"><b>${esc(ST[r.st]||r.st)}</b>${tag(money(r.st==='done'&&r.done?r.done.paid:r.est),'')}</div>
 <p class="note" style="margin:4px 0">${esc(r.byName||'')} · ${esc(when(r.at))}${r.br&&r.br!=='_'&&brName(r.br)?' · '+esc(brName(r.br)):''}</p>
 ${r.st==='wait'&&r.why?`<p style="margin:4px 0">סיבה לאישור מנהל: ${esc(WHY[r.why]||'')}</p>`:''}
 ${r.rej?`<p style="margin:4px 0">נדחה${r.rej.name?' ע"י '+esc(r.rej.name):''}${r.rej.why?': '+esc(r.rej.why):''}</p>`:''}
 ${r.note?`<p class="note">הערה: ${esc(r.note)}</p>`:''}
 ${r.o&&r.done&&r.done.no?`<p class="note" style="margin:4px 0">הזמנה באליאקספרס: <bdi dir="ltr">${esc(r.done.no)}</bdi></p>`:''}</div>`;
 h+=`<div class="sec"><h3>מוצרים</h3></div>`+L.map((l,i)=>`<div class="card"><b>${esc(l.n||'מוצר')}</b><p class="note" style="margin:4px 0">${esc(String(l.qty))} × ${esc(money(l.unit))} = ${esc(money(l.est))}${l.var?' · '+esc(l.var):''}${l.stock?' · למלאי':''}</p>${l.url&&(r.st==='ok'||r.st==='open')?`<button class="btn s g" data-a="aexLn" data-i="${i}" data-id="${esc(r.id)}">פתיחת הדף לתשלום</button>`:''}</div>`).join('');
 if(r.st==='ok'||r.st==='open')h+=`<button class="btn w" style="min-height:52px;font-size:1.1em" data-a="aexPay" data-id="${esc(r.id)}">לתשלום באליאקספרס</button>${note('מסך התשלום של אליאקספרס נפתח בתוך האפליקציה. אחרי התשלום חוזרים לכאן ומדווחים.')}`;
 if(r.st==='open')h+=`<div class="row" style="gap:8px;margin-top:8px"><button class="btn grow" data-a="aexDoneQ" data-id="${esc(r.id)}">בוצעה קנייה</button><button class="btn g grow" data-a="aexNone" data-id="${esc(r.id)}">לא בוצעה</button></div>`;
 if(M&&(r.st==='wait'))h+=`<div class="row" style="gap:8px"><button class="btn grow" data-a="aexOk" data-id="${esc(r.id)}">אשר</button><button class="btn r grow" data-a="aexRej" data-id="${esc(r.id)}">דחה</button></div>`;
 if(M&&(r.st==='wait'||r.st==='ok'))h+=`<button class="btn g w" style="margin-top:8px" data-a="aexQty" data-id="${esc(r.id)}">שינוי כמות</button>`;
 if((own||M)&&['wait','ok','open'].includes(r.st))h+=`<button class="btn g w" style="margin-top:8px" data-a="aexCx" data-id="${esc(r.id)}">ביטול הבקשה</button>`;
 if(r.st==='done')h+=shipH(d);
 h+=`<button class="btn g w" style="margin-top:8px" data-a="aexAgain" data-id="${esc(r.id)}">הזמן שוב</button>`;
 if((d.log||[]).length)h+=`<div class="sec"><h3>יומן</h3></div><div class="card">${d.log.slice(0,20).map(x=>`<p class="note" style="margin:2px 0">${esc(when(x.t))} · ${esc(x.name||'')} · ${esc(x.note||x.act||'')}</p>`).join('')}</div>`;
 return{t:T,h}};
ACT.aexCRe=el=>{const id=el.dataset.id;X.cards[id]=null;loadC(id,true);rerender()};
const getC=id=>X.cards[id]&&X.cards[id].d;
async function act(id,o,ok){try{await fnCall('aexAct',Object.assign({id},o));if(ok)toast(ok);await reload(id);return true}catch(e){toast(msg(e));return false}}
ACT.aexOk=el=>guard(el,()=>act(el.dataset.id,{act:'ok'},'הבקשה אושרה'));
ACT.aexCx=el=>{const id=el.dataset.id;ask('לבטל את הבקשה?',()=>guard(null,()=>act(id,{act:'cx'},'הבקשה בוטלה')),'כן, בטל')};
ACT.aexNone=el=>{const id=el.dataset.id;ask('לא בוצעה קנייה? הסכום השמור ישוחרר.',()=>guard(null,()=>act(id,{act:'none'},'נרשם: לא בוצעה קנייה')),'כן, לא בוצעה')};
ACT.aexRej=el=>{const id=el.dataset.id;dlg(`<h3>דחיית בקשה</h3><form data-f="aexRejF"><input type="hidden" name="id" value="${esc(id)}">${REJ.map((t,i)=>`<label class="chip" style="min-height:44px;display:block"><input type="radio" name="why" value="${esc(t)}"${i?'':' checked'}> ${esc(t)}</label>`).join('')}<label class="chip" style="min-height:44px;display:block"><input type="radio" name="why" value=""> אחר (כתבו)</label><label class="f"><span>הערה</span><input name="own" maxlength="150" autocomplete="off"></label><div class="row"><button class="btn r grow">דחה</button><button type="button" class="btn g grow" data-a="closeDlg">חזרה</button></div></form>`)};
FRM.aexRejF=f=>{const x=fd(f);const w=(x.why||'')+(x.own?(x.why?' – ':'')+x.own:'');closeDlg();guard(null,()=>act(x.id,w.trim()?{act:'rej',why:w.trim()}:{act:'rej'},'הבקשה נדחתה'))};
ACT.aexQty=el=>{const id=el.dataset.id,d=getC(id);if(!d)return;dlg(`<h3>שינוי כמות</h3><form data-f="aexQtyF"><input type="hidden" name="id" value="${esc(id)}">${d.req.lines.map((l,i)=>`<label class="f"><span>${esc(l.n||'מוצר')} (כעת ${esc(String(l.qty))})</span><input name="q${i}" inputmode="numeric" dir="ltr" value="${esc(String(l.qty))}"></label>`).join('')}<div class="row"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">חזרה</button></div></form>`)};
FRM.aexQtyF=f=>{const x=fd(f),d=getC(x.id);if(!d)return;const ch=[];
 for(let i=0;i<d.req.lines.length;i++){const q=parseInt(x['q'+i],10);if(!(String(q)===String(x['q'+i]).trim()&&q>=1&&q<=999))return toast('כמות: מספר שלם 1 עד 999');if(q!==d.req.lines[i].qty)ch.push({i,qty:q})}
 if(!ch.length)return closeDlg();closeDlg();guard(null,()=>act(x.id,{act:'qty',lines:ch},'הכמות עודכנה'))};
const pnOf=pid=>{const p=pid&&prods().find(q=>q.id===pid);return p?p.name:''};
ACT.aexAgain=el=>{const d=getC(el.dataset.id);if(!d)return;
 X.draft={reqId:rid(),br:d.req.br&&d.req.br!=='_'?d.req.br:'',note:'',lines:d.req.lines.map(l=>({n:l.n||'',url:l.url||'',var:l.var||'',qty:String(l.qty),unit:String(Math.round(l.unit)/100),stock:!!l.stock,pn:pnOf(l.pid),pid:l.pid||'',cat:l.cat||'',fc:1}))};saveDraft();go('aexNew')};

/* ---------- תשלום ו"בוצעה קנייה?" ---------- */
async function pay(id,idx){const d=getC(id);if(!d)return;
 if(!(window.AexBrowser&&AexBrowser.avail())){toast('מסך התשלום של אליאקספרס זמין רק באפליקציה המעודכנת בטלפון');return}
 const urls=d.req.lines.map(l=>l.url||null);if(!urls.some(Boolean)){toast('אין קישור למוצר בבקשה – אי אפשר לפתוח תשלום');return}
 let r;try{r=await fnCall('aexStart',{id})}catch(e){toast(msg(e));return}
 if(r&&r.ok===false){toast('הבקשה עברה לאישור מנהל'+(r.why&&WHY[r.why]?' ('+WHY[r.why]+')':''));return reload(id)}
 const us=(r&&r.urls)||urls,u=(idx!=null&&us[idx])||us.find(Boolean);
 if(!u||!AexBrowser.urlOk(u)){toast('הקישור לא תקין');return reload(id)}
 const res=await AexBrowser.open(u,{onOrder:()=>toast('זוהה דף "ההזמנה בוצעה"')});
 await reload(id);
 if(res)doneQ(id,!!(res&&res.order))}
ACT.aexPay=el=>guard(el,()=>pay(el.dataset.id));
ACT.aexLn=el=>guard(el,()=>pay(el.dataset.id,+el.dataset.i));
function doneQ(id,seen){const d=getC(id);if(!d||d.req.st!=='open')return;const r=d.req,sum=r.apr||r.est;
 dlg(`<h3>האם בוצעה קנייה?</h3>${seen?'<p class="note">זוהה דף "ההזמנה בוצעה" באליאקספרס.</p>':''}<form data-f="aexDoneF"><input type="hidden" name="id" value="${esc(id)}">
 <label class="f"><span>הסכום ששולם בפועל (₪)</span><input name="paid" inputmode="decimal" dir="ltr" autocomplete="off" value="${esc(String(Math.round(sum)/100))}"></label>
 <label class="f"><span>מספר הזמנה באליאקספרס (רשות)</span><input name="no" dir="ltr" autocomplete="off"></label>
 <div class="row"><button class="btn grow">כן, בוצעה</button><button type="button" class="btn g grow" data-a="aexNoneD" data-id="${esc(id)}">לא בוצעה</button></div>
 <button type="button" class="btn g w" style="margin-top:6px" data-a="closeDlg">עוד לא, אחזור</button></form>`)}
ACT.aexDoneQ=el=>doneQ(el.dataset.id,false);
ACT.aexNoneD=el=>{const id=el.dataset.id;closeDlg();guard(null,()=>act(id,{act:'none'},'נרשם: לא בוצעה קנייה'))};
FRM.aexDoneF=f=>{const x=fd(f),paid=toAg(x.paid);if(!paid||paid<1)return toast('הסכום ששולם: סכום בשקלים (עד 2 ספרות אחרי הנקודה)');
 const no=String(x.no||'').trim();if(no&&!/^[A-Za-z0-9-]{4,30}$/.test(no))return toast('מספר הזמנה: אותיות באנגלית, ספרות ומקף (4–30)');
 const id=x.id;if(!X.dn[id])X.dn[id]=lsGet('dn:'+id)||rid(),lsSet('dn:'+id,X.dn[id]);closeDlg();
 guard(null,async()=>{try{const o={id,reqId:X.dn[id],paid};if(no)o.no=no;const r=await fnCall('aexDone',o);lsSet('dn:'+id,null);delete X.dn[id];
   toast(r&&r.over?'נרשמה קנייה חריגה – המנהל קיבל התראה':'הקנייה נרשמה');X.me=null;loadMe(true);try{if(window.AexLed)AexLed.kick(1)}catch(e){}await reload(id)}catch(e){toast(msg(e))}})};

/* ---------- מעקב משלוח ---------- */
ACT.aexArr=el=>{const o=el.dataset.o,i=el.dataset.i;guard(el,async()=>{try{const r=await fnCall('aexShip',i===undefined?{o,st:'arr'}:{o,i:+i,st:'arr'});toast('סומן: הגיע');await reload(o);
  /* שלב F: מוצר "למלאי" – קליטה במסך הקליטה הקיים */if(r&&r.po&&canRcv())ask('המוצר הגיע. לקלוט אותו למלאי עכשיו?',()=>rcvGo(r.po),'כן, לקליטה')}catch(e){toast(msg(e))}})};
const rcvGo=p=>ACT.poRcvGo?ACT.poRcvGo({dataset:{id:p}}):go('poRcv',p); // שלב 5 סבב 2: דרך poRcvGo – טעינה מחדש של ההחזרות
ACT.aexRcv=el=>{const p=el.dataset.po;if(p&&canRcv())rcvGo(p)};
/* החזרה / בעיה: פתיחה (סיבה, כמות, הערה, צילום רשות) ושינוי מצב. reqId נשמר בטופס – שליחה כפולה לא יוצרת שתיים */
ACT.aexRetNew=el=>{const o=el.dataset.o,i=+el.dataset.i,d=getC(o);if(!d||!d.ord)return;const l=d.ord.lines[i]||{},left=retLeft(d.ord,i);X.rimg=null;
 dlg(`<h3>החזרה / בעיה · ${esc(l.n||'מוצר')}</h3><form data-f="aexRetF"><input type="hidden" name="o" value="${esc(o)}"><input type="hidden" name="i" value="${i}"><input type="hidden" name="k" value="${rid()}">
 ${RWHY.map(([k,t],j)=>`<label class="chip" style="min-height:44px;display:block"><input type="radio" name="why" value="${k}"${j?'':' checked'}> ${esc(t)}</label>`).join('')}
 <label class="f"><span>כמות (עד ${esc(String(left))})</span><input name="qty" inputmode="numeric" dir="ltr" autocomplete="off" value="${esc(String(left))}"></label>
 <label class="f"><span>הערה (חובה ב"אחר")</span><input name="note" maxlength="200" autocomplete="off"></label>
 <button type="button" class="btn g w" data-a="aexRetPick" id="aexRetPk">צילום המוצר (רשות)</button>
 ${note('הפתיחה כאן מתעדת את הבעיה באפליקציה. את המחלוקת עצמה פותחים באליאקספרס (בהזמנה ← "פתיחת מחלוקת").')}
 <div class="row"><button class="btn grow">פתיחה</button><button type="button" class="btn g grow" data-a="closeDlg">חזרה</button></div></form>`)};
ACT.aexRetPick=()=>{let f=document.getElementById('aexRetIn');if(!f){f=document.createElement('input');f.type='file';f.id='aexRetIn';f.accept='image/*';f.hidden=true;f.dataset.c='aexRetPicked';document.body.append(f)}f.value='';f.click()};
CHG.aexRetPicked=el=>{const f=el.files&&el.files[0];if(!f)return;const r=new FileReader();r.onload=async()=>{let du=String(r.result||'');try{if(typeof ocrDown==='function')du=await ocrDown(du,1600)}catch(e){}
 if(!/^data:image\/(jpeg|png|webp);base64,/.test(du))return toast('הקובץ אינו תמונה');X.rimg=du;const b=document.getElementById('aexRetPk');if(b)b.textContent='✓ צולם – החלפה';if(X.rimgFor){const t=X.rimgFor;X.rimgFor=null;upImg(t.o,t.k).then(()=>reload(t.o))}};r.readAsDataURL(f)};
const IMG_CH=700000,IMG_MAX=8;
async function upImg(o,k){const du=X.rimg;X.rimg=null;if(!du)return'';const np=Math.ceil(du.length/IMG_CH);if(np>IMG_MAX){toast('הצילום גדול מדי ולא נשמר');return''}
 try{for(let p=0;p<np;p++)await fnCall('aexRet',{op:'img',o,k,part:p,np,data:du.slice(p*IMG_CH,(p+1)*IMG_CH)});return'ok'}catch(e){toast('שמירת הצילום נכשלה: '+msg(e));return''}}
FRM.aexRetF=f=>{const x=fd(f),q=parseInt(x.qty,10);if(!(String(q)===String(x.qty).trim()&&q>=1&&q<=999))return toast('כמות: מספר שלם 1 עד 999');
 if(x.why==='other'&&!String(x.note||'').trim())return toast('כתבו מה הבעיה');closeDlg();
 guard(null,async()=>{try{const o={op:'new',o:x.o,i:+x.i,reqId:x.k,qty:q,why:x.why};if(String(x.note||'').trim())o.note=String(x.note).trim();await fnCall('aexRet',o);
   await upImg(x.o,x.k);toast('נפתחה החזרה / בעיה');await reload(x.o)}catch(e){toast(msg(e))}})};
ACT.aexRetSt=el=>{const o=el.dataset.o,k=el.dataset.k,st=el.dataset.st,d=getC(o);if(!d||!d.ord)return;const x=(d.ord.ret||[]).find(r=>r.k===k);if(!x)return;
 if(st==='cr'){const left=crLeft(d.ord,x.i);return dlg(`<h3>התקבל זיכוי</h3><form data-f="aexRetCrF"><input type="hidden" name="o" value="${esc(o)}"><input type="hidden" name="k" value="${esc(k)}">
  <label class="f"><span>סכום הזיכוי שהתקבל (₪, עד ${esc(money(left))})</span><input name="amt" inputmode="decimal" dir="ltr" autocomplete="off" value="${esc(String((x.req&&x.req.st==='cr'&&x.req.amt?Math.min(left,x.req.amt):Math.min(left,Math.round(((d.ord.lines[x.i]||{}).amt||0)*x.qty/Math.max(1,(d.ord.lines[x.i]||{}).qty||1))))/100))}"></label>
  <label class="f"><span>הערה (רשות)</span><input name="note" maxlength="200" autocomplete="off"></label>${note(d.mgr?'הזיכוי יירשם בהוצאות כסכום שלילי (זיכוי מאליאקספרס), והניצול החודשי של מי שביקש יירד.':'הדיווח עובר לאישור מנהל. רק אחרי האישור הזיכוי נרשם בהוצאות.')}
  <div class="row"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">חזרה</button></div></form>`)}
 const Q={sent:d.mgr?'לסמן שהמוצר נשלח חזרה לאליאקספרס? אם הוא נקלט למלאי – הכמות תצא מהמלאי.':'לדווח שהמוצר נשלח חזרה? הדיווח עובר לאישור מנהל.',rej:'לסמן שהבקשה נדחתה (לא יתקבל זיכוי)?',open:'לפתוח מחדש את ההחזרה?'};
 ask(Q[st]||'לעדכן?',()=>guard(null,async()=>{try{const r=await fnCall('aexRet',{op:'st',o,k,st});toast(r&&r.req?'הדיווח נשלח לאישור מנהל':RST[st]+(r&&r.out?' · יצא מהמלאי '+r.out:''));await reload(o)}catch(e){toast(msg(e))}}),'כן')};
FRM.aexRetCrF=f=>{const x=fd(f),a=toAg(x.amt);if(!a||a<1)return toast('סכום הזיכוי: סכום בשקלים (עד 2 ספרות אחרי הנקודה)');closeDlg();
 guard(null,async()=>{try{const o={op:'st',o:x.o,k:x.k,st:'cr',amt:a};if(String(x.note||'').trim())o.note=String(x.note).trim();const r=await fnCall('aexRet',o);toast(r&&r.req?'הדיווח נשלח לאישור מנהל':'נרשם זיכוי '+money(a));X.me=null;loadMe(true);
   try{if(window.AexLed)AexLed.kick(1)}catch(e){}await reload(x.o)}catch(e){toast(msg(e))}})};
ACT.aexRetImg=el=>{X.rimgFor={o:el.dataset.o,k:el.dataset.k};ACT.aexRetPick()};
ACT.aexRetImgV=el=>guard(el,async()=>{try{const r=await fnCall('aexRet',{op:'imgGet',o:el.dataset.o,k:el.dataset.k});if(!r||!/^data:image\//.test(r.du||''))return toast('הצילום לא נמצא');
  dlg(`<h3>צילום ההחזרה</h3><img alt="צילום" style="max-width:100%;height:auto;border-radius:8px" src="${esc(r.du)}"><button class="btn g w" data-a="closeDlg" style="margin-top:8px">סגור</button>`)}catch(e){toast(msg(e))}});
FRM.aexShipF=f=>{const x=fd(f),b=f.querySelector('button');guard(b,async()=>{try{const o={o:x.o,i:+x.i,st:x.st};if(x.tn!==undefined)o.tn=String(x.tn).trim();await fnCall('aexShip',o);toast('המעקב נשמר');await reload(x.o)}catch(e){toast(msg(e))}})};
const copy=t=>{try{(navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(t):Promise.reject()).then(()=>toast('מספר המעקב הועתק'),()=>toast(t))}catch(e){toast(t)}};
ACT.aexTrk=async el=>{const tn=el.dataset.tn,u=trkUrl(el.dataset.no);
 if(u&&window.AexBrowser&&AexBrowser.urlOk(u)&&AexBrowser.avail()){await AexBrowser.open(u);return}
 copy(tn)};

/* ---------- מרכז האישורים (מנהל) ---------- */
async function loadW(){if(X.wLd||!on())return;X.wLd=1;X.wAt=Date.now();
 try{const r=await fnCall('aexList',{st:'wait'});X.w=r.L||[]}catch(e){X.w=[]}X.wLd=0;reV(/^sec$/)}
window.__secAexH=()=>{try{if(!on())return'';if(!X.me&&!X.meLd&&!X.meErr)loadMe();if(!X.me||!X.me.mgr)return'';
  if(!X.w||(Date.now()-X.wAt>60000&&!X.wLd))loadW();
  const L=X.w||[];if(!L.length)return'';
  return`<div class="sec"><h3>בקשות אליאקספרס לאישור (${L.length})</h3></div><div class="card">${L.map(r=>`<div class="secli"><button type="button" class="secnb" data-a="aexOpen" data-id="${esc(r.id)}"><p><b>${esc(r.n||'בקשה')}${r.cnt>1?' ועוד '+(r.cnt-1):''}</b> · ${esc(money(r.est))}</p><small class="note">${esc(r.byName||'')}${r.why&&WHY[r.why]?' · '+esc(WHY[r.why]):''}</small></button><div class="secrow"><button class="chip" data-a="aexQOk" data-id="${esc(r.id)}">אשר</button><button class="chip" data-a="aexRej" data-id="${esc(r.id)}">דחה</button></div></div>`).join('')}</div>`}catch(e){return''}};
const wDrop=id=>{if(X.w)X.w=X.w.filter(r=>r.id!==id);X.wAt=0;X.L=null;delete X.cards[id]};
ACT.aexQOk=el=>guard(el,async()=>{const id=el.dataset.id;try{await fnCall('aexAct',{id,act:'ok'});toast('הבקשה אושרה');wDrop(id);rerender()}catch(e){toast(msg(e))}});
ACT.aexOpen=el=>{window.aexReqOpen(el.dataset.id)};
/* התראה (k:'aex') ו"נדחה/אושר" מהמרכז: פותחים את הבקשה */
window.aexReqOpen=id=>{if(!on()||!/^[A-Za-z0-9_-]{8,40}$/.test(String(id||'')))return;delete X.cards[id];go('aexC',String(id))};

/* ---------- מלאי חסר (שלב G2: aex-stock.js) – כמות התראות פתוחות לכפתור בבית ---------- */
async function loadLq(){if(X.lqLd||!can()||typeof V.lowqL!=='function'||Date.now()-X.lqAt<60000)return;X.lqLd=1;X.lqAt=Date.now();
 try{const r=await fnCall('lowqList',{});X.lq=(r.L||[]).length}catch(e){X.lq=null}X.lqLd=0;reV(/^home$/)}
/* ---------- כניסות: מסך הבית ומסך הרכש ---------- */
const entryH=cls=>`<button class="${cls||'btn g w'}" style="margin-top:12px" data-a="aexGo">אליאקספרס – בקשות קנייה</button>`;
{const h=V.home;if(h)V.home=function(){const r=h.apply(this,arguments);try{if(on()){if(!X.me&&!X.meLd&&!X.meErr)loadMe();
  if(can()&&r&&typeof r.h==='string'){loadLq();const c=entryH('btn g w')+(X.lq>0?`<button class="btn g w" style="margin-top:8px" data-a="go" data-v="lowqL">מלאי חסר (${X.lq})</button>`:'');if(/<div class="chips hacts"/.test(r.h))r.h=r.h.replace(/(<div class="chips hacts")/,()=>c+'<div class="chips hacts"');else r.h+=c}}}catch(e){}return r}}
{const f=V.poL;if(f)V.poL=function(arg){const r=f.apply(this,arguments);try{if(!arg&&on()){if(!X.me&&!X.meLd&&!X.meErr)loadMe();if(can()&&r&&typeof r.h==='string'&&!r.h.includes('data-a="aexGo"'))r.h=entryH('btn g s w').replace('margin-top:12px','margin-bottom:8px')+r.h}}catch(e){}return r}}
window.AexReq={tyGuess,reset:()=>{X.me=null;X.meErr='';X.L=null;X.Lerr='';X.cards={};X.w=null;X.draft=null;X.lq=null;X.lqAt=0;X.catTried=0;X.flt='all'},money,toAg,build,verdict,estOf,trkUrl,urlOk,loadMe,saveDraft,state:X};
})();
