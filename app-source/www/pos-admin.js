/* POS:M4 – אזור הניהול של הקופה (אפיון ה 1.ג, 3.3). באפליקציה בלבד – במסך הקופה אין שום הגדרה.
   V.posAdm    – בית ניהול הקופה (מחליף את המסך של שלב 0): קופות ומכשירים (המסך של שלב 0, בלי טופס ההגדרות הישן), מדורי ההגדרות
                 לפי הסכמה, חיפוש, "השתנו לאחרונה", "הצג מתקדם", יומן שינויים (בעל העסק / מנהל־על), מצב המערכת, מנהל־על.
   V.posCfgSec – מדור הגדרות (cur().a = sec). מדור ריק או ששייך כולו למודול כבוי – לא מוצג. הגדרה בלי הרשאה – נעולה עם "רק בעל העסק" וכו'.
   V.posCfgLog – יומן שינויים: בעל העסק ומנהל־על בלבד; "בטל" על שורה (posCfgUndo).
   כל כתיבה – רק posCfgSet / posCfgUndo בשרת. הגדרה רגישה: בעל העסק מאשר בהקלדה חוזרת (appr:'self'); מנהל – קוד של בעל העסק (apprPin).
   מתג 'pos' כבוי (או עסק legacy / מסך ניהול העסקים) = לא מוסיף ולא משנה כלום. רכיבי D1 בלבד, בלי צבע קבוע. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined'||!window.PosCfgSchema)return;
const SC=window.PosCfgSchema;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const on=()=>{try{return bzF('pos')&&bzB()&&!SY.mg}catch(e){return false}};
const mgr=()=>{try{return isA()||!!(SY&&SY.sa)}catch(e){return false}};
const M={c:null,err:'',busy:0,adv:0,q:'',log:null,logErr:''};
const err=e=>toast(e&&e.message||'הפעולה נכשלה');
const WHO_HE={sa:'רק מנהל־על',own:'רק בעל העסק',mgr:'מנהל'};
const RANK={mgr:1,own:2,sa:3};
const DAYS=['א׳','ב׳','ג׳','ד׳','ה׳','ו׳','ש׳'];
const SEC_HE=Object.fromEntries(SC.SECS);
const HE=window.PosCfgHe||{val:(k,v)=>String(v),help:(k,f)=>f||''};
const vHe=(r,o)=>HE.val(r.k,o);
const typing=()=>{const a=document.activeElement;return !!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.closest('#main'))};
const VIEWS=['posAdm','posCfgSec','posCfgLog','posSa','posStatus'];
function load(){if(M.busy||M.err)return;M.busy=1;fnCall('posCfg',{}).then(r=>{M.c=r}).catch(e=>{M.err=e&&e.message||'הטעינה נכשלה'}).finally(()=>{M.busy=0;if(VIEWS.includes(cur().v)&&!typing()&&!document.querySelector('#dlg[open]'))rerender()})}
const reset=()=>{M.c=null;M.err='';M.log=null;M.logErr='';try{PosCfg.reset()}catch(e){}};
const deny=T=>({t:T,h:'<div class="empty">התכונה לא פעילה בעסק הזה</div>'});
const loading=T=>({t:T,h:M.err?`<div class="card"><p class="note" style="margin:0">${esc(M.err)}</p><button class="btn g w" data-a="posAdmRe" style="margin-top:10px">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'});
ACT.posAdmRe=()=>{reset();rerender()};
window.PosAdm={reset,state:()=>M};

/* ---------- עזרי הרשאה ותצוגה ---------- */
const role=()=>M.c&&M.c.role||'mgr';
function whoOf(k){const sa=M.c&&M.c.sa?{lock:M.c.sa.lock,who:M.c.sa.who}:{};return SC.whoOf(k,sa)}
const can=k=>RANK[role()]>=RANK[whoOf(k)];
const shown=r=>!(M.c&&M.c.off&&M.c.off[r.k])&&(M.adv||!r.adv||(M.c&&M.c.src&&M.c.src[r.k]==='biz'));
const ag=r=>r.u==='ag';
const money=v=>v==null?'':String(v/100);
function fmt(r,v){if(v===null||v===undefined)return 'לא הוגדר';if(r.t==='img')return 'תמונה';if(r.t==='bool')return v?'כן':'לא';if(ag(r)&&typeof v==='number')return '₪'+(v/100).toLocaleString('he-IL');
 if(r.t==='days')return v.map(d=>DAYS[d]).join(' ');if(r.t==='enum'&&r.k)return vHe(r,v);if(r.t==='list'&&r.k&&Array.isArray(v))return v.map(x=>vHe(r,x)).join(', ');if(Array.isArray(v))return v.map(x=>ag(r)?'₪'+x/100:x).join(', ');if(typeof v==='object')return JSON.stringify(v);return String(v)}
const unit=r=>({ag:' (₪)',pct:' (%)',min:' (דקות)',day:' (ימים)',yr:' (שנים)'})[r.u]||'';

/* ---------- טפסים רגילים במקום הקלדת JSON (השרת מקבל בדיוק את אותו מבנה כמו קודם) ----------
   rec  – אובייקט עם שדות קבועים · rows – רשימת שורות (arr:true = מערך; אחרת = אובייקט לפי שדה key) · hours – שעות לפי יום.
   שדות שהטופס לא מכיר נשמרים כמו שהם (מיזוג עם הערך הקיים). */
const DAYN=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
const FORMS={
 'rpt.weekly':{kind:'rec',fields:{d:{t:'enum',vals:[0,1,2,3,4,5,6],he:'יום',lab:o=>DAYN[o]||String(o)},t:{t:'time',he:'שעה'}}},
 'rpt.alerts':{kind:'rec',fields:{drop:{t:'num',he:'ירידה במכירות',u:'pct'},voids:{t:'int',he:'מספר ביטולים ביום'},bigRet:{t:'int',u:'ag',he:'החזרה גדולה – מעל'}}},
 'rpt.acct':{kind:'rec',fields:{mail:{t:'str',he:'המייל של רואה החשבון',nul:true},every:{t:'enum',vals:['1m','2m','3m'],he:'כל כמה זמן'},fmt:{t:'list',vals:['pdf','xlsx','csv'],he:'סוגי קבצים'},auto:{t:'bool',he:'שליחה אוטומטית'}}},
 'bc.prefixes':{kind:'rec',fields:{gift:{t:'str',max:3,he:'כרטיס מתנה'},cpn:{t:'str',max:3,he:'קופון'},rcpt:{t:'str',max:3,he:'קבלה'}}},
 hours:{kind:'hours'},
 peakSeasons:{kind:'rows',arr:true,key:'n',add:'הוסף עונה',fields:{n:{t:'str',he:'שם העונה',max:60},from:{t:'date',he:'מתאריך (לא חובה)',opt:true},to:{t:'date',he:'עד תאריך (לא חובה)',opt:true},x:{t:'num',he:'פי כמה גדלות המכירות'}}},
 acctQs:{kind:'rows',arr:true,key:'q',add:'הוסף שאלה',fields:{q:{t:'str',he:'השאלה',max:500},st:{t:'enum',vals:['open','sent','done'],he:'מצב'},a:{t:'str',he:'התשובה (לא חובה)',opt:true,max:1000}}},
 retRefundPolicy:{kind:'rows',key:'m',add:'הוסף אמצעי תשלום',fields:{m:{t:'enum',vals:['*'].concat(SC.PAY),he:'כששולם ב'},v:{t:'list',vals:['same','cash','voucher','card','gift','transfer','bit'],he:'אפשר להחזיר ב'}}},
 'inv.shelfLoc':{kind:'rows',key:'b',add:'הוסף סניף',fields:{b:{t:'str',he:'קוד הסניף',max:40},v:{t:'bool',he:'מציגים מיקום מדף'}}},
 'sa.who':{kind:'rows',key:'k',add:'הוסף הגדרה',fields:{k:{t:'enum',vals:SC.ROWS.filter(x=>!SC.isSa(x.k)).map(x=>x.k),he:'ההגדרה',lab:o=>(SC.BY[o]&&SC.BY[o].he)||o},v:{t:'enum',vals:['sa','own','mgr'],he:'מי משנה'}}},
 rollout:{kind:'rows',key:'f',add:'הוסף תכונה',fields:{f:{t:'str',he:'שם התכונה',max:60},on:{t:'bool',he:'פעילה'},uids:{t:'strs',he:'משתמשים (מופרד בפסיקים)'}}}
};
const isO=x=>x&&typeof x==='object'&&!Array.isArray(x);
/* שדה בטופס: ערך קיים שלא ברשימה – נוסף לרשימה כדי שלא יאבד */
const fdOf=(r,f,fd,v)=>{const o=Object.assign({},fd,{k:r.k+'.'+f});if(o.t==='enum'&&v!=null&&!o.vals.some(x=>String(x)===String(v)))o.vals=o.vals.concat([v]);return o};
const cell=(r,f,fd,v,nm,dis)=>`<label class="f" style="margin:4px 0"><span>${esc(fd.he)}${unit(fd)}</span>${input(fdOf(r,f,fd,v),v,nm+'__'+f,dis)}</label>`;
const ROWST='border:1px solid var(--line);border-radius:12px;padding:6px 10px;margin:6px 0';
function rowsOf2(r,v){const F=FORMS[r.k];if(F.arr)return Array.isArray(v)?v.map(x=>isO(x)?x:{}):[];
 if(!isO(v))return [];return Object.entries(v).map(([k,x])=>F.fields.v?{[F.key]:k,v:x}:Object.assign({},isO(x)?x:{},{[F.key]:k}))}
function jsForm(r,v,nm,dis){const F=FORMS[r.k];
 if(F.kind==='rec'){const o=isO(v)?v:{};return Object.entries(F.fields).map(([f,fd])=>cell(r,f,fd,o[f],nm,dis)).join('')}
 if(F.kind==='hours'){const o=isO(v)?v:{};return `<small class="note">שעה ריקה = סגור באותו יום</small>`+DAYN.map((n,i)=>{const h=Array.isArray(o[i])?o[i]:[];
  return `<div class="jrow" data-d="${i}" style="${ROWST};display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="min-width:52px">${n}</b>
   <label class="f" style="margin:0;flex:1"><span>פתיחה</span>${input({t:'time'},h[0],nm+'__o',dis)}</label><label class="f" style="margin:0;flex:1"><span>סגירה</span>${input({t:'time'},h[1],nm+'__c',dis)}</label></div>`}).join('')}
 const one=(x,i)=>`<div class="jrow"${i==null?'':` data-i="${i}"`} style="${ROWST}">${Object.entries(F.fields).map(([f,fd])=>cell(r,f,fd,x[f],nm,dis)).join('')}${dis?'':'<button type="button" class="btn s g" data-a="posJsDel">מחק</button>'}</div>`;
 const rows=rowsOf2(r,v);
 return `<div data-js="${esc(nm)}"><div class="jrows">${rows.map(one).join('')||(dis?'<small class="note">אין</small>':'')}</div>${dis?'':`<template>${one({})}</template><button type="button" class="btn s g" data-a="posJsAdd">+ ${esc(F.add||'הוסף שורה')}</button>`}</div>`}
ACT.posJsAdd=el=>{const w=el.closest('[data-js]');if(!w)return;const t=w.querySelector('template');w.querySelector('.jrows').appendChild(t.content.cloneNode(true))};
ACT.posJsDel=el=>{const x=el.closest('.jrow');if(x)x.remove()};
function cellRead(box,r,f,fd,nm,pv){const o=fdOf(r,f,fd,null);const el=box.querySelector(`[name="${nm}__${f}"]`);if(!el)return undefined;
 const s=String(el.value||'').trim();
 if((fd.t==='str'||fd.t==='date')&&s==='')return fd.nul?null:fd.opt?undefined:'';
 if((fd.t==='num'||fd.t==='int')&&s==='')return fd.opt?undefined:{__bad:1};
 let x=read(box,o,nm+'__'+f);if(fd.t==='enum'&&x===undefined)x=s;
 if(fd.t==='list'&&Array.isArray(x)&&Array.isArray(pv))x=pv.filter(y=>x.includes(y)).concat(x.filter(y=>!pv.includes(y)));/* שומרים על הסדר הקיים */
 if(typeof x==='number'&&!Number.isFinite(x))return {__bad:1};return x}
function jsRead(fm,r,nm){const F=FORMS[r.k],cur0=M.c&&M.c.cfg?M.c.cfg[r.k]:undefined;let bad=false;
 const chk=x=>{if(x&&x.__bad)bad=true;return x};
 const wrap=fm.querySelector(`[data-k="${r.k}"]`);if(!wrap)return undefined;
 if(F.kind==='rec'){const out=Object.assign({},isO(cur0)?cur0:{});for(const[f,fd]of Object.entries(F.fields)){const x=chk(cellRead(wrap,r,f,fd,nm,out[f]));if(x===undefined)delete out[f];else out[f]=x}return bad?{__bad:1}:out}
 if(F.kind==='hours'){const out={};if(isO(cur0))for(const[k,x]of Object.entries(cur0))if(!/^[0-6]$/.test(k))out[k]=x;
  wrap.querySelectorAll('.jrow').forEach(rw=>{const o=rw.querySelector(`[name="${nm}__o"]`).value,c=rw.querySelector(`[name="${nm}__c"]`).value;if(o&&c)out[rw.dataset.d]=[o,c];else if(o||c)bad=true});
  if(bad)return {__bad:1};return !Object.keys(out).length&&r.nul?null:out}
 const prev=rowsOf2(r,cur0),list=[];
 wrap.querySelectorAll('.jrows>.jrow').forEach(rw=>{const base=rw.dataset.i!=null&&prev[+rw.dataset.i]?Object.assign({},prev[+rw.dataset.i]):{};
  for(const[f,fd]of Object.entries(F.fields)){const x=chk(cellRead(rw,r,f,fd,nm,base[f]));if(x===undefined)delete base[f];else base[f]=x}
  const key=base[F.key];if(key===''||key==null)return;list.push(base)});
 if(bad)return {__bad:1};
 if(F.arr)return list;
 const out={};for(const x of list){const k=String(x[F.key]);if(F.fields.v)out[k]=x.v;else{const y=Object.assign({},x);delete y[F.key];out[k]=y}}return out}

/* שדה לפי סוג (שם השדה: pa_<מפתח>; obj: pa_<מפתח>__<שדה>) */
function input(r,v,nm,dis){const d=dis?' disabled':'';
 switch(r.t){
  case 'bool':return `<select name="${nm}"${d}><option value="1"${v?' selected':''}>כן</option><option value="0"${!v?' selected':''}>לא</option></select>`;
  case 'enum':return `<select name="${nm}"${d}>${r.vals.map(o=>`<option value="${esc(String(o))}"${o===v?' selected':''}>${esc(r.lab?r.lab(o):vHe(r,o))}</option>`).join('')}</select>`;
  case 'list':return `<div>${r.vals.map(o=>`<label class="chip"><input type="checkbox" name="${nm}" value="${esc(o)}"${(v||[]).includes(o)?' checked':''}${d}> ${esc(r.lab?r.lab(o):vHe(r,o))}</label>`).join(' ')}</div>`;
  case 'days':return `<div>${DAYS.map((n,i)=>`<label class="chip"><input type="checkbox" name="${nm}" value="${i}"${(v||[]).includes(i)?' checked':''}${d}> ${n}</label>`).join(' ')}</div>`;
  case 'time':return `<input type="time" name="${nm}" value="${esc(v||'')}" dir="ltr"${d}>`;
  case 'date':return `<input type="date" name="${nm}" value="${esc(v||'')}" dir="ltr"${d}>`;
  case 'int':case 'num':return `<input name="${nm}" inputmode="decimal" dir="ltr" value="${esc(v==null?'':ag(r)?money(v):String(v))}" placeholder="${r.nul?'ריק = לא הוגדר':''}"${d}>`;
  case 'nums':return `<input name="${nm}" dir="ltr" value="${esc((v||[]).map(x=>ag(r)?x/100:x).join(', '))}" placeholder="מופרד בפסיקים"${d}>`;
  case 'strs':return `<input name="${nm}" value="${esc((v||[]).join(', '))}" placeholder="מופרד בפסיקים"${d}>`;
  case 'text':return `<textarea name="${nm}" rows="${Math.min(r.lines||6,8)}" maxlength="${r.max||400}"${d}>${esc(v==null?'':String(v))}</textarea>`;
  /* 15.12.2026: תמונת לוגו – הקובץ מומר כאן לשחור-לבן ברוחב הקבלה (posImg), והערך (data URL) נשמר בשדה הנסתר */
  case 'img':return `<div class="posimg"><img alt="תצוגת הלוגו" src="${esc(v||'')}" style="display:${v?'block':'none'};max-width:240px;background:#fff;padding:6px;border-radius:6px;margin:4px 0"><input type="hidden" name="${nm}" value="${esc(v||'')}">${d?'':`<input type="file" accept="image/*" data-posimg="${esc(nm)}" aria-label="בחירת תמונת לוגו"> <button type="button" class="btn g" data-posimgclr="${esc(nm)}">הסר לוגו</button><small class="note" data-posimgmsg></small>`}</div>`;
  case 'json':return `<textarea name="${nm}" dir="ltr" rows="3"${d}>${esc(v==null?'':JSON.stringify(v))}</textarea>`;
  default:return `<input name="${nm}" value="${esc(v==null?'':String(v))}" maxlength="${r.max||200}"${d}>`}}
function read(fm,r,nm){if(r.t==='json'&&FORMS[r.k])return jsRead(fm,r,nm);const els=fm.querySelectorAll(`[name="${nm}"]`);if(!els.length)return undefined;const s=String(els[0].value||'').trim();
 const num=x=>{const n=Number(String(x).replace(',','.'));return ag(r)?Math.round(n*100):r.t==='int'?Math.round(n):n};
 switch(r.t){
  case 'bool':return s==='1';
  case 'enum':return r.vals.find(o=>String(o)===s);
  case 'list':return Array.from(els).filter(x=>x.checked).map(x=>x.value);
  case 'days':return Array.from(els).filter(x=>x.checked).map(x=>+x.value);
  case 'int':case 'num':return s===''&&r.nul?null:num(s);
  case 'nums':return s?s.split(/[,\s]+/).filter(Boolean).map(num):[];
  case 'strs':if(!s&&r.nul)return null;return s?s.split(',').map(x=>x.trim()).filter(Boolean):[];
  case 'text':return s;
  case 'img':return s?s:null;
  case 'json':if(!s&&r.nul)return null;try{return JSON.parse(s)}catch(e){return {__bad:1}}
  default:return s}}
/* 16.12.2026: cat.tiles – בחירת הכפתורים הקבועים במסך המכירה: מועדפים, קטגוריות ומוצרים, בסדר שנבחר (↑ ↓ ✕).
   נשמר כרשימה 'fav' / 'c:<קטגוריה>' / 'p:<מוצר>' בשדה נסתר (נקרא כמו כל 'strs'). שמות – מ-PosM6 (מוצרים וקטגוריות של הניהול) */
const P6=()=>window.PosM6;
const tlGet=w=>String(w.querySelector('input[type=hidden]').value||'').split(',').map(x=>x.trim()).filter(Boolean);
function tlName(x){const C=(P6()&&P6().C)||{};if(x==='fav')return'מועדפים';const id=x.slice(2);
 if(x.startsWith('c:')){const c=(C.cats||[]).find(y=>String(y.id)===id);return c?'קטגוריה: '+c.name:C.cats?'קטגוריה שנמחקה (לא תוצג)':'קטגוריה…'}
 if(x.startsWith('p:')){const p=(C.prods||[]).find(y=>String(y.id)===id);return p?'מוצר: '+p.name:C.prods?'מוצר שנמחק (לא יוצג)':'מוצר…'}return x}
function tlListH(L,dis){return L.length?L.map((x,i)=>`<div class="jrow" style="${ROWST};display:flex;align-items:center;gap:6px"><span style="flex:1">${esc(tlName(x))}</span>${dis?'':`<button type="button" class="btn s g" data-a="posTlMv" data-i="${i}" data-d="-1" aria-label="להזיז למעלה">↑</button><button type="button" class="btn s g" data-a="posTlMv" data-i="${i}" data-d="1" aria-label="להזיז למטה">↓</button><button type="button" class="btn s g" data-a="posTlDel" data-i="${i}" aria-label="הסרה">✕</button>`}</div>`).join(''):'<small class="note">לא נבחר כלום – בקופה יוצגו מועדפים וכל הקטגוריות</small>'}
const tlCatsH=()=>{const C=(P6()&&P6().C)||{};return'<option value="fav">מועדפים</option>'+(C.cats||[]).map(c=>`<option value="c:${esc(c.id)}">קטגוריה: ${esc(c.name)}</option>`).join('')};
function tlDraw(w){const h=w.querySelector('input[type=hidden]');w.querySelector('[data-ptl]').innerHTML=tlListH(tlGet(w),h.disabled);const sc=w.querySelector('[data-ptl-cat]');if(sc)sc.innerHTML=tlCatsH()}
function tlSet(w,L){w.querySelector('input[type=hidden]').value=L.join(',');tlDraw(w)}
function tlField(r,v,nm,dis,head,help){const m=P6(),C=m&&m.C||{};const L=Array.isArray(v)?v:[];
 if(m&&typeof m.load==='function'&&(!C.cats||!C.prods))Promise.resolve(m.load()).then(()=>document.querySelectorAll('[data-k="cat.tiles"]').forEach(tlDraw)).catch(()=>{});
 return`<div class="f" data-k="${esc(r.k)}">${head}<input type="hidden" name="${nm}" value="${esc(L.join(','))}"${dis?' disabled':''}><div data-ptl>${tlListH(L,dis)}</div>
  ${dis?'':`<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px"><select data-ptl-cat aria-label="קטגוריה להוספה" style="flex:1;min-width:160px">${tlCatsH()}</select><button type="button" class="btn s" data-a="posTlAddC">הוספה</button></div>
  <input data-ptl-q autocomplete="off" aria-label="חיפוש מוצר להוספה" placeholder="הוספת מוצר: שם או ברקוד" style="margin-top:6px"><div data-ptl-res></div>`}${help}</div>`}
const tlW=el=>el.closest('[data-k="cat.tiles"]');
ACT.posTlAddC=el=>{const w=tlW(el);if(!w)return;const v=w.querySelector('[data-ptl-cat]').value,L=tlGet(w);if(v&&!L.includes(v)){L.push(v);tlSet(w,L)}};
ACT.posTlAddP=el=>{const w=tlW(el);if(!w)return;const v='p:'+el.dataset.v,L=tlGet(w);if(!L.includes(v)){L.push(v);tlSet(w,L)}const q=w.querySelector('[data-ptl-q]');if(q)q.value='';w.querySelector('[data-ptl-res]').innerHTML=''};
ACT.posTlDel=el=>{const w=tlW(el);if(!w)return;const L=tlGet(w);L.splice(+el.dataset.i,1);tlSet(w,L)};
ACT.posTlMv=el=>{const w=tlW(el);if(!w)return;const L=tlGet(w),i=+el.dataset.i,j=i+(+el.dataset.d);if(j<0||j>=L.length)return;const t=L[i];L[i]=L[j];L[j]=t;tlSet(w,L)};
document.addEventListener('input',ev=>{const q=ev.target;if(!q||!q.matches||!q.matches('[data-ptl-q]'))return;const w=tlW(q),res=w&&w.querySelector('[data-ptl-res]');if(!res)return;
 const s=q.value.trim().toLowerCase(),P=(P6()&&P6().C&&P6().C.prods)||null;if(!s){res.innerHTML='';return}if(!P){res.innerHTML='<small class="note">טוען מוצרים…</small>';return}
 const F=P.filter(p=>p&&p.on!==false&&(String(p.name||'').toLowerCase().includes(s)||String(p.barcode||'')===s||String(p.sku||'').toLowerCase()===s)).slice(0,8);
 res.innerHTML=F.length?F.map(p=>`<button type="button" class="opt" data-a="posTlAddP" data-v="${esc(p.id)}"><span>${esc(p.name)}<small>${esc(p.barcode||'')}</small></span></button>`).join(''):'<small class="note">לא נמצא</small>'});
document.addEventListener('keydown',ev=>{const q=ev.target;if(ev.key==='Enter'&&q&&q.matches&&q.matches('[data-ptl-q]'))ev.preventDefault()});
function field(r){const c=M.c,v=c.cfg[r.k],ok=can(r.k),nm='pa_'+r.k;
 const lock=ok?'':` <span class="tag t4">${esc(WHO_HE[whoOf(r.k)]||'נעול')}</span>`;
 const sens=r.sens?' <span class="tag t1">רגישה</span>':'';
 const br=r.brOk?' <span class="tag t3">אפשר לסניף</span>':'';
 const hl=HE.help(r.k,r.help);const help=hl?`<small class="note">${esc(hl)}</small>`:'';
 if(r.k==='cat.tiles')return tlField(r,v,nm,!ok,`<span>${esc(r.he)}${sens}${br}${lock}</span>`,help);
 if(r.t==='json'&&FORMS[r.k])return `<div class="f" data-k="${esc(r.k)}"><span>${esc(r.he)}${unit(r)}${sens}${br}${lock}</span>${jsForm(r,v,nm,!ok)}${help}</div>`;
 if(r.t==='obj'){const fs=Object.entries(r.fields).map(([f,fd])=>`<label class="f"><span>${esc(fd.he||f)}${unit(fd)}</span>${input(Object.assign({},fd,{k:r.k+'.'+f}),v&&v[f],nm+'__'+f,!ok)}</label>`).join('');
  return `<div class="f" data-k="${esc(r.k)}"><span><b>${esc(r.he)}</b>${unit(r)}${sens}${lock}</span>${fs}${help}</div>`}
 return `<label class="f" data-k="${esc(r.k)}"><span>${esc(r.he)}${unit(r)}${sens}${br}${lock}</span>${input(r,v,nm,!ok)}${help}</label>`}
const rowsOf=sec=>SC.ROWS.filter(r=>r.sec===sec&&shown(r));

/* ---------- בית ניהול הקופה ---------- */
const orig=V.posAdm;
function devCard(){/* קופות ומכשירים – המסך של שלב 0 (pos-base.js), בלי טופס ההגדרות הישן */
 if(typeof orig!=='function')return '';let h='';try{h=orig().h||''}catch(e){return ''}
 const i=h.indexOf('<div class="card"><h3 style="margin-top:0">הגדרות קופה</h3>');return i>0?h.slice(0,i):h}
V.posAdm=()=>{const T='ניהול קופה';if(!on()||!mgr())return deny(T);
 if(!M.c){load();return loading(T)}
 const c=M.c,r=role(),q=M.q.trim();
 const st=c.on?(c.st==='susp'?'<span class="tag t4">מושעית</span>':c.st==='trial'?'<span class="tag t1">ניסיון</span>':'<span class="tag t3">פעילה</span>'):'<span class="tag t4">סגורה</span>';
 const secs=SC.SECS.filter(([s])=>rowsOf(s).length).map(([s,n])=>`<button class="opt" data-a="go" data-v="posCfgSec" data-arg="${s}"><span>${esc(n)}<small>${rowsOf(s).length} הגדרות</small></span>${ico('chev')}</button>`).join('');
 let found='';
 if(q){const ql=q.toLowerCase();const hits=SC.ROWS.filter(x=>!(c.off&&c.off[x.k])&&(x.he.includes(q)||x.k.toLowerCase().includes(ql)||HE.help(x.k,x.help).includes(q))).slice(0,30);
  found=`<div class="card"><h3 style="margin-top:0">תוצאות (${hits.length})</h3>${hits.length?hits.map(x=>`<button class="opt" data-a="go" data-v="posCfgSec" data-arg="${x.sec}"><span>${esc(x.he)}<small>${esc(SEC_HE[x.sec])} · ${esc(fmt(x,c.cfg[x.k]))}</small></span>${ico('chev')}</button>`).join(''):'<div class="empty">לא נמצא</div>'}</div>`}
 const recent=c.upd?`<p class="note" style="margin:6px 0 0">שינוי אחרון: ${esc(new Date(c.upd).toLocaleString('he-IL'))} · גרסה ${esc(String(c.ver))}</p>`:'';
 const h=`<div class="card"><h3 style="margin-top:0">קופה ${st}</h3><p class="note" style="margin:0">סוג העסק: ${esc(c.type)} · ${r==='sa'?'משנה כמנהל־על':r==='own'?'בעל העסק':'מנהל'}</p>${recent}
  ${c.on?'':'<p class="note">הקופה עוד לא נפתחה לעסק. מנהל־העל פותח אותה (סוג עסק ותבנית).</p>'}</div>
  ${devCard()}
  <div class="card"><h3 style="margin-top:0">הגדרות</h3>
   <label class="f"><span>חיפוש בהגדרות</span><input id="posAdmQ" value="${esc(M.q)}" placeholder="למשל: החזרה, מע״מ, קבלה"></label>
   <label class="chip"><input type="checkbox" data-a="posAdmAdv"${M.adv?' checked':''}> הצג הגדרות מתקדמות</label></div>
  ${found}<div class="mlist">${secs}</div>
  <div class="mlist" style="margin-top:12px">
   ${r==='own'||r==='sa'?`<button class="opt" data-a="go" data-v="posCfgLog"><span>יומן שינויים<small>מי שינה מה ומתי, וביטול שינוי</small></span>${ico('chev')}</button>`:''}
   <button class="opt" data-a="go" data-v="posStatus"><span>מצב המערכת<small>גרסה, סנכרון, מדפסת, תור ממתין, דיווח על בעיה</small></span>${ico('chev')}</button>
   ${r==='sa'?`<button class="opt" data-a="go" data-v="posSa"><span>מנהל־על<small>פתיחה, השעיה, סוג עסק, מודולים, נעילות, תבניות</small></span>${ico('chev')}</button>`:''}
  </div>`;
 return{t:T,h}};
ACT.posAdmAdv=el=>{M.adv=el.checked?1:0;rerender()};
/* 15.12.2026: לוגו לקבלה – כל תמונה (PNG/JPG) → שחור-לבן, רוחב עד 576 נקודות (80 מ"מ), גובה עד 240; גדול מדי – מוקטן */
function posImg(file){return new Promise((ok,no)=>{if(!file||!/^image\//.test(file.type||''))return no(new Error('זה לא קובץ תמונה'));
 const u=URL.createObjectURL(file),im=new Image();im.onerror=()=>{URL.revokeObjectURL(u);no(new Error('לא הצלחתי לקרוא את התמונה'))};
 im.onload=()=>{URL.revokeObjectURL(u);let out='';for(const W of [576,480,384,288]){const sc=Math.min(W/im.naturalWidth,240/im.naturalHeight,1)||1,w=Math.max(8,Math.round(im.naturalWidth*sc)),h=Math.max(8,Math.round(im.naturalHeight*sc));
   const cv=document.createElement('canvas');cv.width=w;cv.height=h;const g=cv.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,w,h);g.drawImage(im,0,0,w,h);
   const d=g.getImageData(0,0,w,h),p=d.data;for(let i=0;i<p.length;i+=4){const y=(p[i]*299+p[i+1]*587+p[i+2]*114)/1000,a=p[i+3]/255,v=(y*a+255*(1-a))<160?0:255;p[i]=p[i+1]=p[i+2]=v;p[i+3]=255}
   g.putImageData(d,0,0);out=cv.toDataURL('image/png');if(out.length<=60000)break}
  out.length<=60000?ok(out):no(new Error('התמונה מורכבת מדי – נסו לוגו פשוט יותר'))};im.src=u})}
document.addEventListener('change',e=>{const t=e.target;if(!t||!t.dataset||t.dataset.posimg==null)return;const box=t.closest('.posimg');if(!box)return;const m=box.querySelector('[data-posimgmsg]');
 posImg(t.files&&t.files[0]).then(v=>{box.querySelector('input[type=hidden]').value=v;const im=box.querySelector('img');im.src=v;im.style.display='block';if(m)m.textContent='התמונה מוכנה – לחצו "שמור"'}).catch(x=>{if(m)m.textContent=x.message;else toast(x.message)})});
document.addEventListener('click',e=>{const b=e.target&&e.target.closest&&e.target.closest('[data-posimgclr]');if(!b)return;const box=b.closest('.posimg');if(!box)return;
 box.querySelector('input[type=hidden]').value='';const im=box.querySelector('img');im.removeAttribute('src');im.style.display='none';const f=box.querySelector('input[type=file]');if(f)f.value='';const m=box.querySelector('[data-posimgmsg]');if(m)m.textContent='הלוגו יוסר – לחצו "שמור"'});
document.addEventListener('input',e=>{const t=e.target;if(t&&t.id==='posAdmQ'){M.q=t.value;clearTimeout(M.qt);M.qt=setTimeout(()=>{const p=t.selectionStart;rerender();const n=document.getElementById('posAdmQ');if(n){n.focus();try{n.setSelectionRange(p,p)}catch(x){}}},350)}});

/* ---------- מדור הגדרות ---------- */
V.posCfgSec=()=>{const sec=cur().a,T=SEC_HE[sec]||'הגדרות';if(!on()||!mgr())return deny(T);
 if(!M.c){load();return loading(T)}
 const rows=rowsOf(sec);if(!rows.length)return{t:T,h:'<div class="empty">אין הגדרות במדור הזה</div>'};
 const any=rows.some(r=>can(r.k));
 const h=`<div class="card"><form data-f="posCfgSecF" data-sec="${esc(sec)}">${rows.map(field).join('')}${any?'<button class="btn w">שמירה</button>':''}</form>
  <p class="note">הגדרה שלא שונתה – ברירת המחדל (הערך לעסק הנוכחי מהאפיון). הגדרה נעולה – רק מי שמסומן משנה אותה.${role()==='sa'?' את השינוי ירשם ביומן "כמנהל־על".':''}</p></div>`;
 return{t:T,h}};
FRM.posCfgSecF=async f=>{const c=M.c;if(!c)return;const sec=f.dataset.sec,set={};
 for(const r of rowsOf(sec)){if(!can(r.k))continue;let v;
  if(r.t==='obj'){v={};for(const[fk,fd]of Object.entries(r.fields)){const x=read(f,fd,'pa_'+r.k+'__'+fk);if(x!==undefined)v[fk]=x}}else v=read(f,r,'pa_'+r.k);
  if(v===undefined)continue;if(v&&v.__bad)return toast('ערך לא תקין: '+r.he);
  if(JSON.stringify(v)!==JSON.stringify(c.cfg[r.k]))set[r.k]=v}
 if(!Object.keys(set).length)return toast('אין שינוי');
 await save({set})};
/* שמירה עם אישור שני להגדרה רגישה */
async function save(data,undoId){
 const send=async extra=>{const d=Object.assign({},data,extra);return undoId?fnCall('posCfgUndo',Object.assign({logId:undoId},extra)):fnCall('posCfgSet',d)};
 try{await send({});done()}catch(e){const r=e&&(e.reason||e.details&&e.details.reason);
  if(r==='appr-needed'&&role()==='own'){if(!(await confirmSelf()))return;try{await send({appr:'self'});done()}catch(x){err(x)}return}
  if(r==='appr-needed'&&role()==='mgr'){const pin=await askPin();if(!pin)return;try{await send({apprPin:pin});done()}catch(x){err(x)}return}
  err(e)}}
function done(){toast('נשמר');reset();rerender()}
function confirmSelf(){return new Promise(res=>{window.__posAppr=res;dlg(`<h3>הגדרה רגישה</h3><p>זו הגדרה שדורשת אישור נוסף. כדי לאשר, כתבו <b>מאשר</b>.</p><input id="posApprTxt" autocomplete="off"><div class="row" style="margin-top:10px"><button class="btn grow" data-a="posApprOk">אישור</button><button class="btn g grow" data-a="posApprNo">ביטול</button></div>`)})}
function askPin(){return new Promise(res=>{window.__posAppr=res;dlg(`<h3>אישור של בעל העסק</h3><p>הגדרה רגישה – בעל העסק מקליד את הקוד שלו.</p><input id="posApprPin" type="password" inputmode="numeric" maxlength="8" dir="ltr" autocomplete="off"><div class="row" style="margin-top:10px"><button class="btn grow" data-a="posApprOk">אישור</button><button class="btn g grow" data-a="posApprNo">ביטול</button></div>`)})}
ACT.posApprOk=()=>{const t=document.getElementById('posApprTxt'),p=document.getElementById('posApprPin');const f=window.__posAppr;window.__posAppr=null;closeDlg();
 if(!f)return;if(t)f(t.value.trim()==='מאשר');else f(p?p.value.trim():'')};
ACT.posApprNo=()=>{const f=window.__posAppr;window.__posAppr=null;closeDlg();if(f)f(null)};

/* ---------- יומן שינויים (בעל העסק / מנהל־על) ---------- */
async function logLoad(){const j=await fsx('/poscfglog?pageSize=100&orderBy=at%20desc');M.log=((j&&j.documents)||[]).map(d=>Object.assign({id:idOf(d)},fvj({mapValue:d})))}
V.posCfgLog=()=>{const T='יומן שינויים';if(!on()||!mgr())return deny(T);
 if(!M.c){load();return loading(T)}
 if(role()!=='own'&&role()!=='sa')return{t:T,h:'<div class="empty">היומן זמין לבעל העסק בלבד. "שינוי אחרון" מופיע במסך ניהול הקופה.</div>'};
 if(!M.log){if(!M.logErr&&!M.logBusy){M.logBusy=1;logLoad().catch(e=>{M.logErr=e&&e.message||'הטעינה נכשלה'}).finally(()=>{M.logBusy=0;if(cur().v==='posCfgLog')rerender()})}
  return{t:T,h:M.logErr?`<div class="card"><p class="note">${esc(M.logErr)}</p></div>`:'<div class="empty">טוען…</div>'}}
 const last={};for(const l of M.log)if(!last[l.scope+'|'+l.key])last[l.scope+'|'+l.key]=l.id;
 const src={ui:'',tpl:'תבנית',undo:'ביטול',open:'פתיחה'};
 const rows=M.log.map(l=>{const r=SC.BY[l.key];const n=r?r.he:l.key;
  return `<div class="li" style="cursor:default"><div class="m"><b>${esc(n)}</b><small>${esc(fmt(r||{},l.old))} ← ${esc(fmt(r||{},l.new))} · ${esc(new Date(l.at).toLocaleString('he-IL'))} · ${esc(l.role==='sa'?'מנהל־על':l.role==='own'?'בעל העסק':'מנהל')}${l.scope&&l.scope!=='main'?' · '+esc(l.scope):''}${src[l.src]?' · '+src[l.src]:''}${l.appr?' · אושר':''}</small></div>
   ${last[l.scope+'|'+l.key]===l.id&&r&&l.src!=='open'?`<button class="btn s g" data-a="posCfgUndo" data-id="${esc(l.id)}">בטל</button>`:''}</div>`}).join('');
 return{t:T,h:`<div class="card">${rows||'<div class="empty">אין שינויים עדיין</div>'}</div><p class="note">היומן גלוי לבעל העסק ולמנהל־העל בלבד.</p>`}};
ACT.posCfgUndo=async el=>{el.disabled=true;await save({},el.dataset.id);el.disabled=false};

window.addEventListener('lp-biz-change',reset);
})();
