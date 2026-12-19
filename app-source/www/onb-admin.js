/* שאלון לקוח חדש (שלב 2א, 19.12.2026) – בצד האפליקציה. קובץ נפרד, בלי שורות חדשות ב-index.html.
   1. מנהל־על, כרטיס העסק (V.sab): "שלח שאלון" → onbCreate → וואטסאפ עם הודעה מוכנה וקישור (בלי מספר אם אין טלפון לעסק); מצב השאלון.
   2. מנהל־על, רשימת העסקים (V.sa): כפתור "שאלונים ותורים" → V.onbQ: פריטים בתשלום (אישור/דחייה), הצעות שינוי, פריטים לטיפול ("טופל"),
      רשימת שאלונים (תשובות, ביטול קישור) ועריכת מחירון (לפני מע"מ). הכול דרך onbAdmin – השרת בודק שוב שזה מנהל־על.
   3. מכשיר של מנהל העסק: b/{bizId}.onbCats (רק השרת כותב) = קטגוריות שהשאלון בחר. onbCatsGo מוסיף רק שם שעוד אין (אותו סוג, השוואה בלי גרשיים),
      בלי לשנות או למחוק קטגוריה קיימת, ופעם אחת לכל רשימה (S.onbC = מזהה הרשימה שכבר הוחלה – שדה חדש, תוספת בלבד). */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined')return;
const OK=()=>{try{return typeof ADM!=='undefined'&&!!ADM.sa}catch(e){return false}};
const ST={sent:'נשלח, עוד לא נפתח',started:'באמצע',submitted:'הושלם',expired:'פג תוקף',revoked:'בוטל'};
const dt=t=>{try{return new Date(t).toLocaleDateString('he-IL')}catch(e){return''}};
const nis=p=>p==null?'מחיר בהצעה':Number(p).toLocaleString('he-IL')+' ₪ לפני מע"מ';
const O=()=>{if(!ADM.onb)ADM.onb={};return ADM.onb};
async function load(bizId){const o=O(),k=bizId||'*';if(o['busy'+k])return;o['busy'+k]=1;
 try{const r=await fnCall('onbAdmin',bizId?{act:'list',bizId}:{act:'list'});o[k]=r||{onb:[],q:[]};o['err'+k]=''}catch(e){o['err'+k]=e.message||'שגיאה'}finally{o['busy'+k]=0}
 try{const c=cur();if((c.v==='sab'&&c.a===bizId)||(c.v==='onbQ'&&!bizId))rerender()}catch(e){}}
const stTxt=x=>(ST[x.st]||x.st)+(x.st==='started'?` (${x.answered}/${x.shown})`:'')+(x.mode==='proposal'?' · הצעת שינוי':'');

/* ---- 1. כרטיס העסק ---- */
const f0=V.sab;
if(f0)V.sab=function(id){const r=f0.apply(this,arguments);try{if(r&&r.h&&OK()){const b=(ADM.L||[]).find(x=>x.id===id);if(b&&!b.missing){
 const D=O()[id];if(!D&&!O()['err'+id])load(id);const last=D&&D.onb&&D.onb[0];
 const h=`<div class="sec"><h3>שאלון לקוח</h3></div><div class="card" id="onbC">${D?last?`<p style="margin-top:0"><b>${esc(stTxt(last))}</b></p><p class="note">נשלח ${esc(dt(last.at))}${last.st==='sent'||last.st==='started'?' · בתוקף עד '+esc(dt(last.exp)):''}</p>`:'<p class="note" style="margin-top:0">עוד לא נשלח שאלון לעסק הזה.</p>':O()['err'+id]?`<p class="note">${esc(O()['err'+id])}</p>`:'<p class="note">טוען…</p>'}
  <button class="btn w" data-a="onbSend" data-id="${esc(id)}">שלח שאלון בוואטסאפ</button><button class="btn g w" data-a="go" data-v="onbQ" style="margin-top:8px">שאלונים ותורים</button></div>`;
 r.h+=h}}}catch(e){}return r};
ACT.onbSend=el=>{if(!OK())return;const id=el.dataset.id,b=(ADM.L||[]).find(x=>x.id===id),D=O()[id],open=D&&D.onb&&D.onb.find(x=>x.st==='sent'||x.st==='started');
 ask(open?`יש כבר שאלון פתוח לעסק. לשלוח קישור חדש? הקישור הקודם יפסיק לעבוד, והתשובות שכבר נענו יישמרו.`:`לשלוח ל"${b?b.name||id:id}" שאלון הקמה? ייפתח וואטסאפ עם הודעה מוכנה.`,async()=>{
  try{const r=await fnCall('onbCreate',{bizId:id});if(!r||!r.link){toast('הקישור לא נוצר: חסרה הגדרת אתר (INVITE_SITE) בשרת');return}
   const I=(ADM.info||{})[id]||{},ph=String(I.phone||'').replace(/\D/g,''),n=/^0\d{8,9}$/.test(ph)?'972'+ph.slice(1):'';
   const t=`שלום${b&&b.name?' '+b.name:''},\nכדי שנכין את האפליקציה בדיוק לעסק שלכם, נשמח שתמלאו שאלון קצר (כ-10–15 דקות). אפשר לעצור ולהמשיך אחר כך – הכול נשמר.\n${r.link}\nהקישור בתוקף 14 יום.`;
   window.open('https://wa.me/'+n+'?text='+encodeURIComponent(t),'_system');
   toast(r.mode==='proposal'?'נשלח שאלון (העסק פעיל – התשובות ייצרו הצעה בלבד)':'נשלח שאלון');delete O()[id];delete O()['*'];rerender()}catch(e){toast(e.message)}},'שלח')};

/* ---- 2. שאלונים ותורים ---- */
const s0=V.sa;
if(s0)V.sa=function(){const r=s0.apply(this,arguments);try{if(r&&r.h&&OK()&&r.h.includes('data-a="admNew"'))r.h=r.h.replace('<button class="btn w" data-a="admNew">','<button class="btn g w" data-a="go" data-v="onbQ" style="margin-bottom:8px">שאלונים ותורים</button><button class="btn w" data-a="admNew">')}catch(e){}return r};
const bn=id=>{const b=(ADM.L||[]).find(x=>x.id===id);return b?b.name||id:id};
const pre=t=>`<p class="note" style="white-space:pre-wrap;margin:4px 0 0">${esc(t)}</p>`;
const lst=a=>a&&a.length?'<ul style="margin:4px 0;padding-inline-start:1.2em">'+a.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'<p class="note" style="margin:2px 0">אין</p>';
V.onbQ=()=>{const T='שאלונים ותורים';if(!OK())return{t:T,h:'<div class="empty">אין הרשאה</div>'};const D=O()['*'];
 if(!D){if(!O()['err*'])load(null);return{t:T,h:O()['err*']?`<div class="card"><p>${esc(O()['err*'])}</p><button class="btn g" data-a="onbRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 const q=D.q||[],paid=q.filter(x=>x.kind==='paid'&&x.st==='open'),prop=q.filter(x=>x.kind==='prop'&&x.st==='open'),hd=q.filter(x=>x.kind==='handle'&&x.st==='open');
 const btns=(x,a)=>`<div class="row" style="margin-top:8px">${a.map(([act,l,c])=>`<button class="btn ${c||''} grow" data-a="onbAct" data-act="${act}" data-id="${esc(x.id)}">${l}</button>`).join('')}</div>`;
 const P=paid.map(x=>`<div class="card"><b>${esc(x.label)}</b><p class="note" style="margin:2px 0">${esc(bn(x.bizId))} · ${esc(nis(x.price))}</p>${x.why&&x.why!==x.label?pre('בגלל: '+x.why):''}${btns(x,[['approve',x.feat?'אשר והפעל':'אשר'],['reject','דחה','g']])}</div>`).join('')||'<div class="empty">אין</div>';
 const R=prop.map(x=>{const s=x.res||{};return`<div class="card"><b>${esc(bn(x.bizId))}</b><p class="note" style="margin:2px 0">הצעת שינוי מהשאלון (עסק פעיל – לא שונה כלום)</p><p style="margin:6px 0 0">יופעל:</p>${lst((s.std||[]).map(y=>(y.k&&window.onbFN&&onbFN[y.k])||y.k))}<p style="margin:6px 0 0">קטגוריות להוספה: ${(s.cats||[]).length}</p><p style="margin:6px 0 0">בתשלום:</p>${lst((s.paid||[]).map(y=>y.label))}<p style="margin:6px 0 0">לטיפול:</p>${lst((s.handle||[]).map(y=>y.label))}${btns(x,[['approve','אשר ופתח'],['reject','דחה','g']])}</div>`}).join('')||'<div class="empty">אין</div>';
 const Hh=hd.map(x=>`<div class="card"><b>${esc(x.label)}</b><p class="note" style="margin:2px 0">${esc(bn(x.bizId))}</p>${x.a&&x.a!==x.label?pre(x.a):''}${btns(x,[['done','טופל']])}</div>`).join('')||'<div class="empty">אין</div>';
 const L=(D.onb||[]).slice(0,60).map(x=>`<div class="li" style="cursor:default;flex-wrap:wrap"><div class="m"><b>${esc(bn(x.bizId))}</b><small>${esc(stTxt(x))} · ${esc(dt(x.at))}</small></div><button class="btn g s" data-a="onbView" data-id="${esc(x.id)}">תשובות</button>${x.st==='sent'||x.st==='started'?`<button class="btn g s" data-a="onbAct" data-act="revoke" data-id="${esc(x.id)}">בטל קישור</button>`:''}</div>`).join('')||'<div class="empty">עוד לא נשלחו שאלונים</div>';
 const pr=D.price||{base:null,items:{}},PF=(typeof ADM_FT!=='undefined'?ADM_FT:[]).concat(typeof ADM_HD!=='undefined'?ADM_HD:[]).filter(([k])=>['yemot','feedback','secretary','pos','cxSales','cellular','bake','dailyRep','showLbl'].includes(k));
 const pf=(l,n,v)=>fld(l,n,v==null?'':v,'number','min="0" step="any" inputmode="decimal" placeholder="לא נקבע"');
 const M=`<form class="card" data-f="onbPrice"><p class="note" style="margin-top:0">מחירים לפני מע"מ. מוצגים ללקוח ליד כל תוספת בתשלום. ריק = "מחיר בהצעה".</p>${pf('מחיר בסיס','base',pr.base)}${PF.map(([k,l])=>pf(l,'p_'+k,pr.items&&pr.items[k])).join('')}<button class="btn w">שמירת מחירון</button></form>`;
 return{t:T,s:'מנהל־על',h:`<div class="sec"><h3>בתשלום – ממתין לאישור (${paid.length})</h3></div>${P}<div class="sec"><h3>הצעות שינוי (${prop.length})</h3></div>${R}<div class="sec"><h3>לטיפול (${hd.length})</h3></div>${Hh}<div class="sec"><h3>שאלונים</h3></div>${L}<div class="sec"><h3>מחירון</h3></div>${M}<button class="btn g w" data-a="onbRe" style="margin-top:12px">רענון</button>`}};
ACT.onbRe=()=>{ADM.onb={};rerender()};
ACT.onbAct=el=>{if(!OK())return;const act=el.dataset.act,id=el.dataset.id,L={approve:'לאשר?',reject:'לדחות?',done:'לסמן "טופל"?',revoke:'לבטל את הקישור? הלקוח לא יוכל להמשיך למלא.'};
 const go=async()=>{el.disabled=true;try{await fnCall('onbAdmin',{act,id});toast(act==='approve'?'אושר':act==='reject'?'נדחה':act==='done'?'סומן "טופל"':'הקישור בוטל');ADM.onb={};rerender()}catch(e){el.disabled=false;toast(e.message)}};
 if(act==='done')go();else ask(L[act]||'להמשיך?',go,'כן')};
ACT.onbView=async el=>{if(!OK())return;el.disabled=true;try{const r=await fnCall('onbAdmin',{act:'get',id:el.dataset.id});let h='',sec='';
 for(const x of r.rows||[]){if(x.sec!==sec){sec=x.sec;h+=`<p style="margin:12px 0 2px"><b>${esc(sec)}</b></p>`}h+=`<p class="note" style="margin:2px 0"><b>${esc(x.q)}</b><br>${esc(x.a)}</p>`}
 dlg(`<h3>תשובות – ${esc(bn(r.bizId))}</h3><div style="max-height:60vh;overflow:auto">${h||'<p class="note">עוד אין תשובות</p>'}</div><button class="btn g w" data-a="onbClose" style="margin-top:10px">סגור</button>`)}catch(e){toast(e.message)}finally{el.disabled=false}};
ACT.onbClose=()=>closeDlg();
FRM.onbPrice=async f=>{if(!OK())return;const x=fd(f),num=v=>{v=String(v==null?'':v).trim();if(v==='')return null;const n=Number(v);return isFinite(n)&&n>=0&&n<=100000?n:NaN};
 const base=num(x.base),items={};if(Number.isNaN(base))return toast('מחיר לא תקין');
 for(const k of Object.keys(x))if(k.startsWith('p_')){const v=num(x[k]);if(Number.isNaN(v))return toast('מחיר לא תקין');items[k.slice(2)]=v}
 const b=f.querySelector('button');b.disabled=true;try{await fnCall('onbAdmin',{act:'price',base,items});toast('המחירון נשמר');ADM.onb={};rerender()}catch(e){toast(e.message)}finally{b.disabled=false}};
window.onbFN={scan:'זיהוי מסמכים',shelf:'מחירים ומבצעים למדף',tasks:'משימות',suppliers:'ספקים וחשבוניות ספק',cashClose:'סגירת קופה והפקדות',orders:'הזמנות',groups:'קבוצות התכתבות',showHs:'חוסרים',showAct:'יומן שימוש בעובדים',showEnt:'יומן הכנסות והוצאות'};

/* ---- 3. קטגוריות מהשאלון – במכשיר של מנהל העסק ---- */
function key(s){return String(s||'').replace(/["'׳״`’]/g,'').trim()}
function onbCatsMerge(st,o){if(!st||!Array.isArray(st.cats)||!o||typeof o.id!=='string'||!Array.isArray(o.add)||st.onbC===o.id)return -1;let n=0;
 for(const c of o.add){if(!c||(c.k!=='inc'&&c.k!=='exp')||typeof c.n!=='string')continue;const nm=c.n.trim().slice(0,40);if(!nm)continue;
  if(st.cats.some(x=>x&&x.kind===c.k&&key(x.name)===key(nm)))continue;st.cats.push({id:'q'+(typeof uid==='function'?uid():Date.now().toString(36)+n),kind:c.k,name:nm,beh:'simple'});n++}
 st.onbC=o.id;return n}
window.onbCatsMerge=onbCatsMerge;
window.onbCatsGo=function(){try{if(typeof S==='undefined'||!S||typeof SY==='undefined'||SY.mg||!SY.biz||!SY.biz.onbC)return;if(typeof isW==='function'&&isW())return;
 const n=onbCatsMerge(S,SY.biz.onbC);if(n<0)return;save();if(n>0){try{if(typeof isA==='function'&&isA())pubCfg().catch(()=>{})}catch(e){}try{rerender()}catch(e){}}}catch(e){}};
})();
