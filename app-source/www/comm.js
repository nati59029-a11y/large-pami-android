/* COMM – עמלות עובדים (3.12.2026, פרק 11 באפיון). קובץ עצמאי, נטען אחרי dlv-day.js.
   - V.cmR (מנהל): דוח עמלות חודשי – סה"כ לכל עובד, פירוט לכל הזמנה (כולל שורות תיקון), "סגירת חודש" באישור, הגדרות העמלה, שינוי העובד המזוכה.
   - V.cmMe (כל עובד): העמלות שלי בחודש וההתקדמות מול היעד.
   החישוב, הצבירה, הנעילה וההרשאות – בשרת (functions/comm.js). כאן רק תצוגה. כניסה: כפתור ברשימת ההזמנות (V.ox). */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const mgr=()=>isA()||!!(SY&&SY.sa);
const base=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders');
const err=e=>toast(e&&e.message||'הפעולה נכשלה');
const nowM=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'}).slice(0,7);
const mHe=m=>{const p=String(m||'').split('-');return p.length===2?`${+p[1]}/${p[0]}`:''};
const ils=x=>'₪'+(Math.round((+x||0)*100)/100).toLocaleString('he-IL',{minimumFractionDigits:0,maximumFractionDigits:2});
const COND={paid:'שולם',done:'סופק',ok:'אושר'};
const R={m:'',d:null,busy:0,err:'',open:'',me:null,meM:'',cfg:null,staff:[]};
async function loadR(m){R.m=m;R.busy=1;R.err='';try{R.d=await fnCall('commRep',{m})}catch(e){R.err=e&&e.message||'הטעינה נכשלה'}finally{R.busy=0;if(/^cm/.test(cur().v))rerender()}}
async function loadMe(m){R.meM=m;R.busy=1;R.err='';try{R.me=await fnCall('commMine',{m})}catch(e){R.err=e&&e.message||'הטעינה נכשלה'}finally{R.busy=0;if(/^cm/.test(cur().v))rerender()}}
const mPick=(m,c)=>`<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center"><input type="month" class="f grow" value="${esc(m)}" data-c="${c}" style="min-height:44px"><button type="button" class="btn g s" data-a="cmRe">רענון</button></div>`;
const lineH=(l,canMove)=>`<div class="li" style="flex-wrap:wrap;gap:4px"><div class="grow">${l.k==='tier'?'<b>בונוס מדרגה</b>':l.no?`הזמנה #${l.no}`:'הזמנה'}<div class="note">${esc(l.why||'')}${l.b?' · מכירות '+ils(l.b):''}</div></div><b dir="ltr">${ils(l.amt)}</b>${canMove&&l.ord&&l.k==='ord'?`<button type="button" class="btn g s" data-a="cmMove" data-id="${esc(l.ord)}">עובד מזוכה</button>`:''}</div>`;
const progH=x=>{const L=[];if(x.hit)L.push(`הושגה מדרגה: יעד ${ils(x.hit.t)}`);if(x.next){const left=Math.max(0,x.next.t-(+x.b||0));const pc=Math.min(100,Math.round((+x.b||0)*100/x.next.t));L.push(`ליעד הבא (${ils(x.next.t)}): נשארו ${ils(left)}<div style="height:8px;border-radius:4px;background:var(--line,#ddd);margin-top:4px"><div style="height:8px;border-radius:4px;width:${pc}%;background:var(--acc,#2a7)"></div></div>`)}return L.length?`<p class="note">${L.join('<br>')}</p>`:''};

/* ---------- דוח מנהל ---------- */
V.cmR=()=>{const T='עמלות עובדים';if(!base()||!mgr())return{t:T,h:'<div class="empty">המסך למנהל בלבד</div>'};
 const m=R.m||nowM();if(!R.d&&!R.busy&&!R.err)loadR(m);
 const top=mPick(m,'cmM')+`<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><button type="button" class="btn g s grow" data-a="cmCfg">הגדרות עמלה</button><button type="button" class="btn g s grow" data-a="go" data-v="cmMe">העמלות שלי</button></div>`;
 if(!R.d||R.d.m!==m)return{t:T,h:top+(R.err?`<div class="card"><p class="note">${esc(R.err)}</p></div>`:'<div class="empty">טוען…</div>')};
 const d=R.d;
 const head=`<div class="card"><div class="row" style="justify-content:space-between;flex-wrap:wrap"><b>חודש ${esc(mHe(m))}</b><span class="tag${d.closed?'':' t3'}">${d.closed?'סגור':'פתוח'}</span></div><p>סה"כ עמלות: <b>${ils(d.tot)}</b></p>${d.cfg?`<p class="note">העמלה נצברת כשההזמנה: ${esc(COND[d.cfg.cond]||'שולם')}. ביטול או זיכוי אחרי צבירה – שורת תיקון שלילית.${d.closed?' החודש נעול – תיקונים עוברים לחודש הבא.':' בונוס מדרגות נכתב בסגירת החודש (מוצג כאן כהערכה).'}</p>`:'<p class="note">עוד לא הוגדרו עמלות – "הגדרות עמלה".</p>'}${!d.closed&&d.cfg?'<button type="button" class="btn w" data-a="cmClose">סגירת חודש</button>':''}</div>`;
 const E=d.E.map(e=>`<div class="card"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px"><b>${esc(e.un||'עובד')}</b><b>${ils(e.amt)}</b></div><p class="note">${e.n} הזמנות · מכירות לפני מע"מ ${ils(e.b)}${e.tier?' · מדרגה '+ils(e.tier):''}${!d.closed&&e.est?' · מדרגה צפויה '+ils(e.est):''}</p>${progH(e)}<button type="button" class="btn g s w" data-a="cmOpen" data-u="${esc(e.u)}">${R.open===e.u?'הסתרת הפירוט':'פירוט לפי הזמנה'}</button>${R.open===e.u?e.L.map(l=>lineH(l,true)).join(''):''}</div>`).join('');
 return{t:T,h:top+head+(E||'<div class="empty">אין עמלות בחודש הזה</div>')}};
CHG.cmM=el=>{if(/^\d{4}-\d{2}$/.test(el.value)){R.d=null;R.m=el.value;loadR(el.value);rerender()}};
CHG.cmMeM=el=>{if(/^\d{4}-\d{2}$/.test(el.value)){R.me=null;loadMe(el.value);rerender()}};
ACT.cmRe=()=>{if(cur().v==='cmMe'){R.me=null;loadMe(R.meM||nowM())}else{R.d=null;loadR(R.m||nowM())}rerender()};
ACT.cmOpen=el=>{R.open=R.open===el.dataset.u?'':el.dataset.u;rerender()};
ACT.cmClose=()=>{const m=R.m||nowM();ask(`לסגור את חודש ${mHe(m)}? בונוס המדרגות ייכתב, והחודש יינעל. תיקונים אחרי הסגירה יעברו לחודש הבא.`,async()=>{try{const r=await fnCall('commClose',{m});toast('החודש נסגר · '+ils(r.tot));R.d=null;loadR(m)}catch(e){err(e)}},'סגירה')};
ACT.cmMove=async el=>{const id=el.dataset.id;try{if(!R.staff.length){const r=await fnCall('commCfg',{});R.cfg=r.cfg;R.staff=r.staff||[]}}catch(e){return err(e)}
 dlg(`<h3>העובד המזוכה בהזמנה</h3><p class="note">ברירת המחדל: מי שיצר את ההזמנה. שינוי יוצר שורת תיקון לעובד הקודם ושורה לעובד החדש, בחודש הפתוח.</p><select id="cmU" class="f w">${R.staff.map(s=>`<option value="${esc(s.id)}">${esc(s.name||s.id)}</option>`).join('')}</select><div class="row" style="margin-top:8px;gap:6px"><button type="button" class="btn grow" data-a="cmMoveOk" data-id="${esc(id)}">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div>`)};
ACT.cmMoveOk=async el=>{const u=(document.getElementById('cmU')||{}).value;if(!u)return;el.disabled=true;try{await fnCall('commSetEmp',{id:el.dataset.id,u});closeDlg();toast('עודכן');R.d=null;loadR(R.m||nowM())}catch(e){el.disabled=false;err(e)}};

/* ---------- הגדרות ---------- */
const F=[['fx','עמלה קבועה להזמנה (₪)'],['ps','אחוז מהמכירות לפני מע"מ'],['pp','אחוז ללקוח פרטי (במקום הכללי)'],['pb','אחוז ללקוח עסקי (במקום הכללי)'],['pg','אחוז מהרווח הגולמי'],['nb','בונוס על לקוח חדש (₪)'],['cb','בונוס גבייה – אחוז מהמכירות בהזמנה ששולמה']];
const tiersTxt=t=>(t||[]).map(x=>[x.t,x.b||'',x.p||''].join(',')).join('\n');
const fields=(v,pre)=>F.map(([k,l])=>`<label class="note">${l}<input class="f w" name="${pre}${k}" type="number" inputmode="decimal" min="0" step="any" value="${v&&v[k]!=null?esc(String(v[k])):''}"></label>`).join('')+`<label class="note">מדרגות לפי יעד חודשי – שורה לכל מדרגה: יעד מכירות (₪), בונוס (₪), אחוז מכל מכירות החודש<textarea class="f w" name="${pre}tiers" rows="3" placeholder="20000,300,\n40000,,2">${esc(tiersTxt(v&&v.tiers))}</textarea></label>`;
ACT.cmCfg=async()=>{try{const r=await fnCall('commCfg',{});R.cfg=r.cfg;R.staff=r.staff||[]}catch(e){return err(e)}
 const c=R.cfg||{},emp=c.emp||{};
 dlg(`<form data-f="cmCfgF"><h3>הגדרות עמלה</h3><label class="note">מתי העמלה נצברת<select class="f w" name="cond">${Object.entries(COND).map(([k,l])=>`<option value="${k}"${(c.cond||'paid')===k?' selected':''}>${l}</option>`).join('')}</select></label>${fields(c,'')}
  <h4>הגדרה אישית לעובד (רשות – שדה ריק = כמו בעסק)</h4>${R.staff.map(s=>`<details><summary>${esc(s.name||s.id)}${emp[s.id]?' · מוגדר':''}</summary>${fields(emp[s.id],'e_'+s.id+'_')}</details>`).join('')}
  <button class="btn w" style="margin-top:10px">שמירה</button></form>`)};
const parseTiers=t=>String(t||'').split('\n').map(s=>s.trim()).filter(Boolean).map(s=>{const p=s.split(/[,;]/).map(x=>x.trim());const o={t:+p[0]};if(p[1])o.b=+p[1];if(p[2])o.p=+p[2];return o});
const readSet=(form,pre)=>{const o={};for(const[k]of F){const e=form.elements[pre+k];if(e&&String(e.value).trim()!=='')o[k]=+String(e.value).replace(',','.')}const t=form.elements[pre+'tiers'];if(t&&t.value.trim())o.tiers=parseTiers(t.value);return o};
FRM.cmCfgF=async form=>{const set=Object.assign({cond:form.elements.cond.value},readSet(form,''));const emp={};for(const s of R.staff){const x=readSet(form,'e_'+s.id+'_');if(Object.keys(x).length)emp[s.id]=x}set.emp=emp;
 const b=form.querySelector('button');if(b)b.disabled=true;
 try{const r=await fnCall('commCfg',{set});R.cfg=r.cfg;closeDlg();toast('נשמר');R.d=null;loadR(R.m||nowM())}catch(e){if(b)b.disabled=false;err(e)}};

/* ---------- העמלות שלי ---------- */
V.cmMe=()=>{const T='העמלות שלי';if(!base())return{t:T,h:'<div class="empty">אין לך הרשאה</div>'};
 const m=R.meM||nowM();if(!R.me&&!R.busy&&!R.err)loadMe(m);
 const top=mPick(m,'cmMeM');
 if(!R.me||R.me.m!==m)return{t:T,h:top+(R.err?`<div class="card"><p class="note">${esc(R.err)}</p></div>`:'<div class="empty">טוען…</div>')};
 const x=R.me;if(!x.on)return{t:T,h:top+'<div class="empty">לא הוגדרו עמלות בעסק</div>'};
 return{t:T,h:top+`<div class="card"><div class="row" style="justify-content:space-between"><b>חודש ${esc(mHe(m))}</b><span class="tag${x.closed?'':' t3'}">${x.closed?'סגור':'פתוח'}</span></div><p>העמלות שלי: <b>${ils(x.amt)}</b></p><p class="note">${x.n||0} הזמנות · מכירות לפני מע"מ ${ils(x.b)} · נצבר כשההזמנה: ${esc(COND[x.cond]||'שולם')}${!x.closed&&x.est?' · בונוס מדרגה צפוי '+ils(x.est):''}</p>${progH(x)}</div>`+((x.L||[]).map(l=>lineH(l,false)).join('')||'<div class="empty">אין עמלות בחודש הזה</div>')}};

/* ---------- כניסה ---------- */
{const f=V.ox;if(f)V.ox=()=>{const r=f();try{if(r&&r.h&&base()&&!r.h.includes('data-cm="1"')){const e=`<button type="button" class="btn g s w" style="margin-top:6px" data-cm="1" data-a="go" data-v="${mgr()?'cmR':'cmMe'}">${mgr()?'עמלות עובדים':'העמלות שלי'}</button>`;const k='<div class="chips scroll-x nw" role="group" aria-label="סינון לפי סטטוס"';r.h=r.h.includes(k)?r.h.replace(k,e+k):r.h}}catch(e){}return r}}
})();
