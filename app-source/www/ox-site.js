/* OX-SITE – קטלוג באתר החנות (8.12.2026, יישור האתר לאפליקציה – שלב א5). קובץ עצמאי, נטען אחרי orders-staff.js.
   כרטיס במסך "הגדרות הזמנות" (V.oxCfg, מנהל בלבד): אילו קטגוריות מוצגות באתר, מוצרים מוסתרים, סניף המחיר והמלאי, "סנכרן עכשיו".
   מוצג רק כשלעסק יש אתר מחובר (siteCfgGet מחזיר site:true – SITE_BIZ_ID בשרת). אחרת לא מוצג כלום.
   א6 (סבב 1): בכרטיס גם רשימת הזמנות מהאתר שלא נכנסו לתור, עם "נסה שוב" (siteOrdRetry).
   ההגדרות נשמרות בשרת (setSiteCfg → ordcfg/site), הסנכרון רץ בשרת כל 30 דקות (siteCatSync) או עכשיו (siteCatSyncNow). אין כתיבה מכאן ל-Firestore. */
(function(){
'use strict';
if(typeof V==='undefined'||typeof V.oxCfg!=='function'||typeof ACT==='undefined')return;
if(typeof window.lpSiteOn!=='function'||!window.lpSiteOn())return; /* 13.12.2026: רק בגרסת הבדיקה או באמולטור (index.html, lpSiteOn). בגרסה הרגילה – בלי כרטיס ובלי קריאות לשרת */
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(typeof SY!=='undefined'&&SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const mgr=()=>isA()||!!(typeof SY!=='undefined'&&SY&&SY.sa);
const O=()=>window.__ox||{};
const err=e=>toast(e&&e.message||'הפעולה נכשלה');
const onScr=()=>{try{return cur().v==='oxCfg'}catch(e){return false}};
const redraw=()=>{if(onScr())rerender()};
let S=null,BZ=null,Q='';/* S: undefined = לא נטען; 'load' = בטעינה; {site,cfg,brDef,last} */
const brs=()=>(typeof brAll==='function'?brAll():[]).filter(b=>b.on);
const brName=id=>{const b=brs().find(x=>x.id===id);return b?b.name:id};
const cfg=()=>(S&&S.cfg)||{cats:[],hide:[],br:null};
const WHY={pack:'במוצר באתר יש כמה יחידות בחבילה','many-site':'כמה מוצרים באתר עם אותו ברקוד/מק"ט','many-app':'כמה מוצרים באפליקציה עם אותו ברקוד/מק"ט','no-cat':'למוצר אין קטגוריה'};
async function load(){const bz=(typeof SY!=='undefined'&&SY&&SY.bizId)||'';if(S&&S!=='load'&&BZ===bz)return;S='load';BZ=bz;try{S=await fnCall('siteCfgGet',{})}catch(e){S={site:false,e:1}}redraw()}
function lastH(l){if(!l)return '<p class="note">עוד לא היה סנכרון.</p>';const n=l.n||{},c=Array.isArray(l.conf)?l.conf:[];
 return `<p class="note">סנכרון אחרון: ${esc(new Date(l.at).toLocaleString('he-IL'))} · ${n.shown||0} מוצרים מוצגים באתר${n.created?` · ${n.created} נוספו עכשיו`:''}${n.conf?` · ${n.conf} לא חוברו`:''}</p>`+
 (c.length?`<details><summary class="note">מוצרים שלא חוברו לאתר (${n.conf})</summary>${c.map(x=>`<div class="li"><span>${esc(x.name||x.pid)}</span><small class="note">${esc(WHY[x.why]||x.why)}</small></div>`).join('')}</details>`:'')}
/* החלטה 8 (12.12.2026): הצעות קישור לפי מק"ט (last.sug) – קישור אוטומטי רק לפי ברקוד. "אשר קישור" / "דחה" (siteLinkDecide, מנהל). עד האישור – לא מקושר */
function sugH(l){const L=l&&Array.isArray(l.sug)?l.sug:[];if(!L.length)return '';const n=(l.n&&l.n.sug)||L.length;
 return `<div class="card" id="oxsitesug"><h4 style="margin-top:0">הצעות קישור לפי מק"ט (${n})</h4><p class="note" style="margin-top:0">המוצרים האלה תואמים רק לפי מק"ט (לא לפי ברקוד), ולכן לא קושרו אוטומטית. בדקו שזה אותו מוצר. "דחה" – המוצר יקבל מוצר נפרד באתר.</p>${L.map(x=>`<div class="row" style="min-height:44px;flex-wrap:wrap"><span class="grow">${esc(x.name||x.pid)} ↔ באתר: ${esc(x.sname||x.site)}<br><small class="note">מק"ט ${esc(x.sku||'')}</small></span><button class="btn g" style="min-height:44px" data-a="oxSiteLinkOk" data-pid="${esc(x.pid)}" data-site="${esc(x.site)}">אשר קישור</button><button class="btn w" style="min-height:44px" data-a="oxSiteLinkNo" data-pid="${esc(x.pid)}" data-site="${esc(x.site)}">דחה</button></div>`).join('')}</div>`}
/* א6 (סבב 1): הזמנות מהאתר ששולמו ולא נכנסו לתור (siteCfgGet.errs) – הסיבה, ו"נסה שוב" (siteOrdRetry). השרת מנסה שוב לבד כל 30 דקות */
function errsH(){const A=Array.isArray(S.errs)?S.errs:[],L=A.filter(x=>x.k!=='st'),M=A.filter(x=>x.k==='st');return (L.length?errIn(L):'')+(M.length?errSt(M):'')}
/* א7: עדכוני סטטוס לאתר שלא הושלמו (app_status.res) – למשל חיוב שנכשל או חסר מחיר משלוח באתר. השרת מנסה שוב לבד כל 30 דקות */
const ST_HE={packing:'בטיפול',ready:'סיום ליקוט',out:'יצא',done:'הושלם',cancel:'ביטול'};
function errSt(M){return `<div class="card" id="oxsterr" style="border:1px solid var(--bad)"><h4 style="margin-top:0">עדכונים לאתר שלא הושלמו (${M.length})</h4><p class="note" style="margin-top:0">ההזמנה התקדמה באפליקציה, אבל האתר לא הצליח לעדכן אותה (ולא חייב). תקנו את הסיבה ולחצו "נסה שוב".</p>${M.map(x=>`<div class="row" style="min-height:44px"><span class="grow">${esc(x.oid)} · ${esc(ST_HE[x.st]||x.st)} – ${esc(x.he||x.why)}<br><small class="note">${esc(new Date(x.at).toLocaleString('he-IL'))}</small></span><button class="btn g" style="min-height:44px" data-a="oxSiteRetry" data-id="${esc(x.oid)}">נסה שוב</button></div>`).join('')}</div>`}
function errIn(L){
 return `<div class="card" style="border:1px solid var(--bad)"><h4 style="margin-top:0">הזמנות מהאתר שלא נכנסו לתור (${L.length})</h4><p class="note" style="margin-top:0">הלקוח שילם באתר, אבל ההזמנה לא נכנסה לתור ההזמנות ולא נשמר לה מלאי. תקנו את הסיבה ולחצו "נסה שוב".</p>${L.map(x=>`<div class="row" style="min-height:44px"><span class="grow">${esc(x.no||x.oid)} – ${esc(x.he||x.why)}<br><small class="note">${esc(new Date(x.at).toLocaleString('he-IL'))}${x.n>1?` · ${x.n} ניסיונות`:''}</small></span><button class="btn g" style="min-height:44px" data-a="oxSiteRetry" data-id="${esc(x.oid)}">נסה שוב</button></div>`).join('')}</div>`}
function resH(){const q=Q.trim().toLowerCase();if(!q)return '';const hide=new Set(cfg().hide);
 const L=(O().P||[]).filter(p=>!hide.has(p.id)&&String(p.name||'').toLowerCase().includes(q)).slice(0,15);
 return L.length?L.map(p=>`<div class="row" style="min-height:44px"><span class="grow">${esc(p.name)}</span><button class="btn g" style="min-height:44px" data-a="oxSiteHide" data-id="${esc(p.id)}">הסתר באתר</button></div>`).join(''):'<p class="note">לא נמצאו מוצרים</p>'}
function card(){if(S&&S!=='load'&&BZ!==((typeof SY!=='undefined'&&SY&&SY.bizId)||''))S=null;if(S===null||S===undefined){load();return ''}if(S==='load')return '<div class="card"><p class="note">טוען את הגדרות האתר…</p></div>';if(!S.site)return '';
 const c=cfg(),B=brs(),cats=(O().C||[]).filter(x=>!x.parent),on=new Set(c.cats),P=new Map((O().P||[]).map(p=>[p.id,p]));
 return `<div class="card"><h3 style="margin-top:0">קטלוג באתר החנות</h3><p class="note" style="margin-top:0">מוצרים מהקטגוריות שמסומנות כאן מוצגים באתר. המחיר באתר: "מחיר באתר" של המוצר אם נקבע, אחרת המחיר של הסניף שנבחר. "אזל" לפי המלאי. האתר מתעדכן כל 30 דקות, או מיד ב"סנכרן עכשיו".</p>
 ${S.cfg?'':'<p class="note"><b>האתר עוד לא מחובר:</b> סמנו קטגוריות כדי להתחיל. עד אז מוצרי האתר נשארים כמו שהם.</p>'}
 ${B.length?`<label class="f"><span>מחיר ומלאי לפי סניף</span><select data-c="oxSiteBr"><option value="">${esc('ברירת מחדל ('+brName(S.brDef)+')')}</option>${B.map(b=>`<option value="${esc(b.id)}"${c.br===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}</select></label>`:''}
 <h4>קטגוריות באתר</h4>${cats.length?cats.map(x=>`<label class="row" style="min-height:44px"><input type="checkbox" data-c="oxSiteCat" data-k="${esc(x.id)}"${on.has(x.id)?' checked':''}> <span>${esc(x.name)}</span></label>`).join(''):'<p class="note">אין קטגוריות</p>'}
 <h4>מוצרים מוסתרים באתר</h4>${c.hide.length?c.hide.map(id=>`<div class="row" style="min-height:44px"><span class="grow">${esc((P.get(id)||{}).name||'מוצר שנמחק')}</span><button class="btn g" style="min-height:44px" data-a="oxSiteShow" data-id="${esc(id)}">הצג באתר</button></div>`).join(''):'<p class="note">אין</p>'}
 <label class="f"><span>הסתרת מוצר – חיפוש</span><input type="search" data-i="oxSiteQ" value="${esc(Q)}" placeholder="שם מוצר"${S.cfg?'':' disabled'}></label><div id="oxSiteRes">${resH()}</div>
 <button class="btn w" style="min-height:44px" data-a="oxSiteSync"${S.cfg?'':' disabled'}>סנכרן עכשיו</button>${lastH(S.last)}${sugH(S.last)}${errsH()}</div>`}
async function save(x,el){if(el)el.disabled=true;try{const r=await fnCall('setSiteCfg',x);S.cfg=r.cfg;toast('נשמר');redraw()}catch(e){err(e);redraw()}finally{if(el)el.disabled=false}}
CHG.oxSiteCat=el=>{const k=el.dataset.k,s=new Set(cfg().cats);if(el.checked)s.add(k);else s.delete(k);save({cats:[...s]},el)};
CHG.oxSiteBr=el=>save({br:el.value||null},el);
INP.oxSiteQ=el=>{Q=el.value;const r=document.getElementById('oxSiteRes');if(r)r.innerHTML=resH()};
ACT.oxSiteHide=el=>{const h=cfg().hide.concat(el.dataset.id);Q='';save({hide:h},el)};
ACT.oxSiteShow=el=>save({hide:cfg().hide.filter(x=>x!==el.dataset.id)},el);
ACT.oxSiteSync=async el=>{el.disabled=true;el.textContent='מסנכרן…';try{const r=await fnCall('siteCatSyncNow',{});S.last=r;toast(`האתר עודכן · ${(r.n&&r.n.written)||0} שינויים`)}catch(e){err(e)}finally{el.disabled=false;el.textContent='סנכרן עכשיו';redraw()}};
const linkDo=async(el,ok)=>{el.disabled=true;try{const r=await fnCall('siteLinkDecide',{pid:el.dataset.pid,site:el.dataset.site,ok});if(S.last){S.last.sug=r.sug||[];if(S.last.n)S.last.n.sug=Math.max(0,(S.last.n.sug||1)-1)}toast(ok?'המוצר קושר לאתר':'ההצעה נדחתה')}catch(e){err(e)}finally{el.disabled=false;redraw()}};
ACT.oxSiteLinkOk=el=>linkDo(el,true);
ACT.oxSiteLinkNo=el=>linkDo(el,false);
ACT.oxSiteRetry=async el=>{el.disabled=true;try{const r=await fnCall('siteOrdRetry',{id:el.dataset.id});S.errs=r.errs||[];toast(r.ok?'ההזמנה נכנסה לתור':r.st?'נשלח לאתר לניסיון נוסף':'עדיין לא נכנסה – בדקו את הסיבה')}catch(e){err(e)}finally{el.disabled=false;redraw()}};
const base=V.oxCfg;
V.oxCfg=function(){const r=base.apply(this,arguments);try{if(r&&typeof r.h==='string'&&r.h.includes('oxVatF')&&mgr()&&!O().sc)r.h+=card()}catch(e){}return r};
})();
