/* גיטי – "תטפלי בזה" (29.11.2026, שלב 4): כרטיס תוכנית טיפול במייל – חלון "המזכירה שואלת לגבי מייל" ומסך המייל.
   השרת (secMail: thPlan / thAns / thEdit / thGo / thNo) בונה תוכנית צעדים; כאן רק מציגים, מאפשרים עריכה, עונים לשאלה, ומבצעים באישור.
   תאימות: שרת שלא מכיר את הפעולות (אין שדה th ב-get, או bad-op) – הכפתור לא מוצג וההתנהגות הקיימת ("הכנת תשובה") נשארת.
   נטען אחרי secretary.js; מתחבר דרך window.__secTh ו-window.__secNml (secretary.js). */
(function(){
'use strict';
const DEF='לטפל במייל לפי הבקשה של הלקוח';
/* 23.12.2026: השולח מבקש מסמך (sec_draft.dreq) – שם המסמך בכפתור, והוראה ברורה כשלא נכתבה הנחיה */
const DQ={rc:'קבלה',inv:'חשבונית',ir:'חשבונית מס קבלה'},thL=q=>DQ[q]?'תטפלי בזה – הכנת '+DQ[q]+' לאישור':'תטפלי בזה';
const DT={inv:'חשבונית מס',ir:'חשבונית מס קבלה',rc:'קבלה'},PM={cash:'מזומן',transfer:'העברה בנקאית',chq:'צ\'ק',card:'כרטיס אשראי',other:'אחר'};
const IDB={mail:'לפי כתובת המייל בכרטיס',vat:'לפי ח"פ מהמייל',mgr:'נבחר על ידך',name:'לפי השם שציינת',hist:'לפי טיפול קודם במייל מאותו שולח',rule:'לפי כלל קבוע'};
const ER={'branch-limited':'הפעולה אינה זמינה למנהל עם הגבלת סניפים','not-manager':'הפעולה למנהלים בלבד','plan-stale':'התוכנית השתנתה בינתיים – נטענה מחדש','plan-miss':'חסרים פרטים בתוכנית – אפשר להשלים בעריכה','th-ask':'המזכירה מחכה לתשובה שלך לפני ביצוע','th-done':'המייל כבר טופל לפי התוכנית','th-started':'חלק מהתוכנית כבר בוצע. אפשר להמשיך או לבטל','in-progress':'הביצוע כבר בדרך – נסו שוב בעוד רגע','sus':'המייל מסומן כחשוד – המזכירה לא מטפלת בו','saving':'מצב חיסכון – אפשר לטפל במייל בעצמך','bad-to':'כתובת היעד חייבת להיות מכרטיס הלקוח או מהשולח','not-paid':'הלקוח לא כתב ששילם – אפשר חשבונית מס בלבד','paid':'הלקוח כתב ששילם – חשבונית מס קבלה או קבלה','need-cust':'קבלה – צריך לבחור לקוח או לפתוח לקוח חדש','bad-plan':'התוכנית לא תקינה','bad-note':'ההנחיה חייבת להיות באורך 1 עד 500 תווים','bad-answer':'התשובה חייבת להיות באורך 1 עד 500 תווים','no-ask':'אין שאלה פתוחה','no-th':'אין תוכנית טיפול למייל הזה','no-from':'אין כתובת שולח תקינה'};
Object.assign(ER,{busy:'עסוק, נסו שוב',deadline:'עסוק, נסו שוב','form-ask':'חסרים פרטים בטופס – ענו על השאלות בכרטיס הטופס','form-stale':'הטופס השתנה מאז התצוגה המקדימה. נטענה גרסה חדשה – בדקו ואשרו שוב','form-sent':'הטופס כבר נשלח','bad-fver':'צריך לפתוח את התצוגה המקדימה של הטופס לפני האישור','form-bad':'לא הצלחתי לפתוח או למלא את הקובץ'});
Object.assign(ER,{'bad-billto':'פרטי "על שם" לא תקינים: שם חובה (עד 120 תווים), ח"פ / ע.מ. – 9 ספרות','bad-q':'כתבו לפחות 2 תווים','no-rows':'כל הקבלות הוסרו. כדי לא להפיק כלום – "לא לטפל"'});
let SUP=null;const S={};/* mailId -> {th,busy,edit,sid:{v,s},nid} */
const E=s=>esc(s),X=()=>window.__sec||{};
const sidN=()=>{try{const a=new Uint8Array(12);crypto.getRandomValues(a);return 's'+Array.from(a,b=>b.toString(16).padStart(2,'0')).join('')}catch(e){return 's'+Date.now().toString(36)+Math.random().toString(36).slice(2,8)}};
const mny=n=>'₪'+(Math.round((+n||0)*100)/100).toLocaleString('he-IL');
const sum=a=>a.t==='rc'?+a.amt||0:(a.lines||[]).reduce((t,l)=>t+(+l.q||0)*(+l.p||0),0);
const can=()=>!(X().st&&X().st.brLimited);
const box=()=>document.getElementById('secThBox');
const st=id=>S[id]||(S[id]={th:null,busy:0,edit:0});
/* 1.12.2026: תקלה בשירות ה-AI – הסיבה המדויקת בהודעה (אותם נוסחים כמו AIR בשיחה עם גיטי, secretary.js); סיבה לא מוכרת – הקוד מהשרת */
const AIR={'ai-quota':'נגמרה המכסה או אין חיוב פעיל בחשבון ה-AI','ai-rejected':'שירות ה-AI דחה את הבקשה – מפתח או מודל לא תקינים','ai-model':'מודל ה-AI לא נמצא בשירות','ai-overloaded':'עומס זמני בשירות ה-AI','ai-timeout':'שירות ה-AI לא ענה בזמן','ai-network':'אין חיבור מהשרת לשירות ה-AI','ai-error':'שגיאה לא מוכרת בשירות ה-AI'};
const aiWhy=e=>{const r=e&&e.reason;if(typeof r!=='string'||!/^ai-/.test(r))return '';return ' (סיבה: '+(Object.prototype.hasOwnProperty.call(AIR,r)?AIR[r]:r)+')'};
const err=e=>((e&&/bad-billto/.test(String(e.message||''))&&ER['bad-billto'])||e&&e.reason&&ER[e.reason]||e&&e.message||'הפעולה נכשלה')+aiWhy(e);
const fail=(id,e)=>{if(e&&e.reason==='bad-op'){SUP=false;S[id]=null;paint(id);const b=window.__secNml&&document.getElementById('secNMl');if(b&&document.getElementById('secThB'))b.innerHTML=window.__secNml.ask();return}
 toast(err(e));if(e&&e.reason==='plan-stale')reload(id)};
async function reload(id){try{const r=await fnCall('secMail',{op:'get',id});if(r&&r.th!==undefined){st(id).th=r.th;st(id).edit=0;paint(id)}}catch(e){}}
/* 28.12.2026: כמה קבלות מאותו מייל – קבלה לכל שורת תשלום */
const docsOf=th=>((th&&th.steps)||[]).filter(s=>s.k==='doc'),dH=d=>String(d||'').split('-').reverse().join('/'),dSum=L=>L.reduce((t,s)=>t+sum(s.a||{}),0);
function stepT(s,th){const a=s.a||{};
 if(s.k==='cust'){const c=a.card||{};return 'לפתוח לקוח חדש: '+[c.bn||c.ct,c.vat&&'ח"פ '+c.vat,c.phone,c.mail,c.city,c.st].filter(Boolean).join(' · ')}
 if(s.k==='doc'){return 'להפיק '+(DT[a.t]||a.t)+' על '+mny(sum(a))+(a.vm==='ex'?' (לפני מע"מ)':' (כולל מע"מ)')+(a.pay?' · '+(PM[a.pay.method]||a.pay.method):'')+(a.d?' · תשלום מיום '+dH(a.d):'')+((a.lines||[]).length?' · '+a.lines.map(l=>l.n).join(', '):'')+(a.billTo&&a.billTo.name?' · על שם: '+a.billTo.name+(a.billTo.bn?' ('+a.billTo.bn+')':'')+(a.billTo.addr?', '+a.billTo.addr:''):'')}
 if(s.k==='send'){const n=docsOf(th).length;return n>1?'לשלוח את כל '+n+' הקבלות במייל אחד אל '+(a.to||''):'לשלוח את המסמך אל '+(a.to||'')}
 if(s.k==='reply')return 'לשלוח ללקוח תשובה: '+(a.text||'');
 if(s.k==='askCust')return 'לשאול את הלקוח: '+(a.text||'');
 if(s.k==='askMgr')return 'לשאול אותך: '+(a.text||'');
 if(s.k==='form'){const u=a.src&&a.src.t==='url'?String(a.src.u||''):'';if(u){let h=u;try{h=new URL(u).hostname}catch(e){}return 'למלא את הטופס באתר '+h+' (צילום לאישור, בלי לשלוח)'}return 'למלא את הטופס'+(a.fn?': '+a.fn:'')}
 if(s.k==='web')return 'לשלוח את הטופס באתר – רק אחרי שתראו את הצילום ותאשרו';
 if(s.k==='fsend')return 'לשלוח את הטופס הממולא אל '+(a.to||'')+' (באותו שרשור)';
 if(s.k==='done')return 'לסמן את המייל כטופל';return s.k}
function resT(s){const r=s.res||{};if(s.st==='fail')return '✗ נכשל'+(s.why?' ('+s.why+')':'');if(s.st==='skip'||r.skip)return '✓ דולג – כבר בוצע';if(s.st!=='ok')return '';
 if(s.k==='cust')return '✓ נפתח לקוח';if(s.k==='doc')return '✓ מסמך '+(r.no!=null?'מספר '+r.no:'')+(r.draft?' (טיוטה)':'')+(r.dup?' (כבר קיים)':'');if(s.k==='send')return '✓ נשלח';if(s.k==='web')return r.res==='unsure'?'⚠ נלחץ "שליחה" – לבדוק באתר':'✓ נשלח באתר';return '✓ בוצע'}
const SL={form:'מילוי טופס',fsend:'שליחת הטופס',web:'שליחת הטופס באתר',cust:'פתיחת לקוח חדש',doc:'הפקת מסמך',send:'שליחת המסמך',reply:'תשובה ללקוח',askCust:'שאלה ללקוח',done:'סימון כטופל'};
const WN={'rows-more':'במייל נראים יותר תשלומים ממה שבתוכנית. בדקו מה חסר. לקבלה על כל תשלום כתבו ב"לדייק": קבלה נפרדת לכל שורה.','rows-nod':'לחלק מהקבלות לא נמצא תאריך תשלום. אפשר להשלים בעריכה.','rows-cut':'המייל ארוך, וייתכן שלא כל התשלומים נקראו. בדקו שכל השורות מופיעות.','method-other':'אמצעי התשלום לא זוהה – יירשם "אחר". אפשר לשנות בעריכה.','cust-mgr':'בחרת את הלקוח בעריכה, והדיוק הזכיר לקוח אחר – הלקוח לא שונה. אפשר לבחור לקוח אחר בעריכה.','rc-only':'קבלה בלבד, לפי הבקשה שלך: לא תופק חשבונית מס, והסכום יירשם כזכות בכרטיס הלקוח. צריך גם חשבונית מס? כתבו בדיוק "חשבונית מס קבלה".','to-unverified':'השולח לא מזוהה: הכתובת לא מאומתת ולא בכרטיס לקוח. הטופס יישלח אליה רק אחרי שתסמנו שבדקתם.'},MS={phone:'חסר טלפון ללקוח החדש – יש להשלים בעריכה.',cust:'חסר לקוח – יש לבחור בעריכה.'};
function custT(th){if(th.cust)return 'לקוח קיים: '+E(th.custN||th.cust)+(th.idBy?' <small class="note">('+E(IDB[th.idBy]||th.idBy)+')</small>':'');
 const nc=(th.steps||[]).some(s=>s.k==='cust');return nc?'לקוח חדש – ייפתח כרטיס (פרטים בצעד 1)':''}
const bt=(a,t,x)=>`<button type="button" class="${x||'btn grow'}" data-a="${a}" style="min-height:44px">${t}</button>`;
function viewH(id){const o=st(id),th=o.th;if(!th)return '';const stp=th.st,busy=o.busy;
 const L=(th.steps||[]).filter(s=>s.k!=='askMgr');
 const wr=(th.warn||[]).map(w=>WN[w]).filter(Boolean).concat((th.miss||[]).map(m=>MS[m]).filter(Boolean));
 const sh=L.length?`<ol style="margin:6px 0;padding-inline-start:22px">${L.map(s=>{const r=resT(s);return `<li style="margin:4px 0;overflow-wrap:anywhere" dir="auto">${E(stepT(s,th))}${r?`<div class="note" style="margin:2px 0">${E(r)}</div>`:''}</li>`}).join('')}</ol>`:'';
 const wh=wr.length?`<div class="secin1" style="margin:6px 0;border-color:var(--bad)" role="note">${wr.map(w=>'<div>⚠ '+E(w)+'</div>').join('')}</div>`:'';
 const cu=custT(th),ch=cu?`<p class="note" style="margin:4px 0">${cu}</p>`:'';
 const DL=docsOf(th),tot=DL.length>1?`<p style="margin:4px 0" id="secThTot"><b>${DL.length} קבלות נפרדות · סך הכל ${mny(dSum(DL))}</b></p>`:'';
 let h=`<b>התוכנית של המזכירה</b>${th.note?`<p class="note" style="margin:4px 0" dir="auto">הבקשה: ${E(th.note)}</p>`:''}`;
 if(stp==='ask'){
  h+=`<div class="secin1" style="margin:6px 0" role="note"><b>❓ המזכירה שואלת:</b> <span dir="auto">${E(th.q)}</span></div>`;
  if((th.cands||[]).length)h+=`<div class="chips" style="margin:6px 0">${th.cands.map(c=>`<button type="button" class="chip" data-a="secThCand" data-v="${E(c.name||c.bn)}" style="min-height:44px">${E(c.name||c.bn)}</button>`).join('')}</div>`;
  h+=`<textarea class="secin" id="secThAns" data-keep="th|${E(id)}|a|${+th.ver||0}" maxlength="500" dir="auto" aria-label="תשובה למזכירה" placeholder="התשובה שלך">${E(o.ans||'')}</textarea><div class="row" style="margin-top:6px">${bt('secThAns','שליחת תשובה')}${bt('secThNo','לא לטפל','btn g grow')}</div>`;
  return h}
 h+=ch+tot+sh+wh;
 /* 30.11.2026: טופס לשולח לא מזוהה – סימון מפורש לפני שליחה */
 if(th.unv&&stp!=='ask'&&stp!=='done'&&stp!=='wait')h+=`<label class="chip" style="min-height:44px;width:100%;justify-content:flex-start;gap:8px;margin:6px 0"><input type="checkbox" data-c="secThUnv"${o.unvOk?' checked':''}> <span>בדקתי את הטופס ואת הכתובת <bdi dir="ltr">${E(th.from||'')}</bdi> – אפשר לשלוח</span></label>`;
 if(!o.edit&&stp!=='done'&&window.__secForm)h+=window.__secForm.panelH(id,th);
 if(stp==='wait')h+=`<p class="note" style="margin:6px 0">המזכירה שאלה את הלקוח וממתינה לתשובה. כשתגיע – התוכנית תתעדכן ותקבלו התראה. שום דבר לא יבוצע לבד.</p>`+`<div class="row">${bt('secThNo','לא לטפל','btn g grow')}</div>`;
 else if(stp==='done')h+=`<p class="note" style="margin:6px 0">✓ המייל טופל לפי התוכנית.</p>${offerH(id)}${o.ctx==='dlg'?`<div class="row">${bt('secThClose','סגירה','btn g grow')}</div>`:''}`;
 else if(stp==='run')h+=`<p class="note" style="margin:6px 0">הביצוע בדרך…</p><div class="row">${bt('secThGo',busy?'מבצעת…':'להמשיך לבצע')}${bt('secThRe','לרענן','btn g grow')}</div>`;
 else if(o.edit)h+=editH(th);
 else{
  if(stp==='fail')h+=`<p class="note" style="margin:6px 0;color:var(--bad)">אחד הצעדים נכשל. אפשר לנסות שוב – ימשיך מהצעד שנכשל, בלי לשכפל מסמך.</p>`;
  if(!(th.steps||[]).some(s=>s.st==='ok'))h+=refH(id,th);
  const blocked=busy||(th.miss||[]).length||(window.__secForm&&window.__secForm.block(th,id));
  h+=`<div class="row"><button type="button" class="btn grow" data-a="secThGo" style="min-height:44px"${blocked?' disabled':''}>${busy?'מבצעת…':stp==='fail'?'לנסות שוב':'לבצע'}</button>${(stp==='plan'||stp==='fail')?bt('secThEd','עריכה','btn g grow'):''}</div><div class="row" style="margin-top:6px">${bt('secThNo','לא לטפל','btn g grow')}</div>`}
 return h}
/* 1.12.2026: "לדייק" את התוכנית – הדיוקים מצטברים (השרת שומר את כולם ומתכנן מחדש עם הלקוח שכבר נבחר). רק תוכנית – הביצוע רק ב"לבצע" */
function refH(id,th){const o=st(id),R=(th.qa||[]).filter(x=>x.r);
 return (R.length?`<div class="note" style="margin:6px 0" id="secThRefs"><b>הדיוקים שלך (${R.length}):</b><ol style="margin:2px 0 0;padding-inline-start:20px">${R.map(x=>`<li dir="auto">${E(x.a)}</li>`).join('')}</ol></div>`:'')
 +`<textarea class="secin" id="secThRef" data-keep="th|${E(id)}|r" maxlength="500" dir="auto" aria-label="לדייק את התוכנית" placeholder="לדייק את התוכנית: למשל &quot;הלקוח הוא אמשינאוו&quot; או &quot;החשבונית על שם החברה שבמייל&quot;" style="min-height:44px">${E(o.ref||'')}</textarea><div class="row" style="margin:6px 0">${bt('secThRefGo',o.busy?'המזכירה מעדכנת…':'לדייק','btn g grow')}</div>`}
let EK='';/* מזהה לשמירת מה שהוקלד בעריכה: מייל + גרסת התוכנית */
function inp(i,f,v,lab,ty,ex){return `<label class="note" style="display:block;margin:6px 0 2px">${lab}</label><input class="secin" style="min-height:44px" data-i="${i}" data-f="${f}" data-keep="${EK}${i}|${f}" value="${E(v==null?'':v)}" dir="${ty==='ltr'?'ltr':'auto'}" ${ex||''}>`}
function sel(i,f,v,lab,opts){return `<label class="note" style="display:block;margin:6px 0 2px">${lab}</label><select class="secin" style="min-height:44px" data-i="${i}" data-f="${f}" data-keep="${EK}${i}|${f}">${opts.map(o=>`<option value="${E(o[0])}"${o[0]===v?' selected':''}>${E(o[1])}</option>`).join('')}</select>`}
function editH(th){const L=(th.steps||[]),o=st(th.id);EK='th|'+E(th.id)+'|e|'+(+th.ver||0)+'|';let h='<p class="note" style="margin:6px 0">עריכת התוכנית. השרת בודק אותה שוב לפני שמירה.</p>';
 /* 1.12.2026: בחירת לקוח קיים – גם בלי מועמדים (חיפוש). לקוח קיים שנבחר → הצעד "פתיחת לקוח חדש" יוסר בשמירה */
 const cs=[],seen={};[th.cust?{id:th.cust,name:th.custN||th.cust}:null].concat(th.cands||[],o.cs||[]).forEach(c=>{if(c&&c.id&&!seen[c.id]){seen[c.id]=1;cs.push(c)}});
 h+=`<div class="card" style="margin:8px 0" id="secThCust"><b>לקוח</b>`+sel(-1,'cust',o.cPick!=null?o.cPick:th.cust||'','לקוח קיים',[['',(L.some(s=>s.k==='cust')?'(לקוח חדש – לפי הצעד)':'(לא נבחר)')]].concat(cs.map(c=>[c.id,(c.name||c.bn||c.id)+(c.bn&&c.name&&c.bn!==c.name?' · '+c.bn:'')])))
  +`<label class="note" style="display:block;margin:6px 0 2px">חיפוש לקוח קיים (שם, מייל או ח"פ)</label><div class="row"><input class="secin grow" id="secThCq" style="min-height:44px" maxlength="80" dir="auto" value="${E(o.cq||'')}"><button type="button" class="btn g" data-a="secThCs" style="min-height:44px">חיפוש</button></div>${o.cs&&!o.cs.length?'<p class="note" style="margin:4px 0">לא נמצא לקוח</p>':''}${o.cPart?'<p class="note" style="margin:4px 0">ייתכן שלא כל הלקוחות נסרקו – אפשר לחפש מילה מדויקת יותר.</p>':''}${L.some(s=>s.k==='cust')?'<p class="note" style="margin:4px 0">בחירת לקוח קיים תסיר את הצעד "פתיחת לקוח חדש".</p>':''}</div>`;
 L.forEach((s,i)=>{const a=s.a||{};h+=`<div class="card" style="margin:8px 0"><b>${i+1}. ${E(SL[s.k]||s.k)}</b>`;
  if(s.k==='cust'){const c=a.card||{};h+=inp(i,'bn','bn'in c?c.bn:'','שם העסק')+inp(i,'ct',c.ct,'איש קשר')+inp(i,'vat',c.vat,'ח"פ / ע.מ.','ltr','inputmode="numeric"')+inp(i,'phone',c.phone,'טלפון','ltr','inputmode="tel"')+inp(i,'mail',c.mail,'מייל','ltr')+inp(i,'city',c.city,'עיר')+inp(i,'st',c.st,'כתובת')}
  else if(s.k==='doc'&&docsOf(th).length>1)h+=inp(i,'amt',a.amt,'סכום (₪)','ltr','inputmode="decimal"')+inp(i,'d',a.d,'תאריך התשלום','ltr','type="date"')+sel(i,'m',(a.pay||{}).method||'other','אמצעי תשלום',Object.keys(PM).map(k=>[k,PM[k]]))+`<label class="row" style="gap:8px;align-items:center;min-height:44px"><input type="checkbox" data-c="secThRm" data-i="${i}" data-rm="1"${o.rm&&o.rm[i]?' checked':''}> <span>בלי הקבלה הזו</span></label>`;
  else if(s.k==='doc'){h+=sel(i,'t',a.t,'סוג מסמך',Object.keys(DT).map(k=>[k,DT[k]]));
   if(a.t==='rc')h+=inp(i,'amt',a.amt,'סכום (₪)','ltr','inputmode="decimal"');else(a.lines||[]).forEach((l,j)=>{h+=inp(i,'n'+j,l.n,'שורה '+(j+1)+' – תיאור')+inp(i,'q'+j,l.q,'כמות','ltr','inputmode="decimal"')+inp(i,'p'+j,l.p,'מחיר ליחידה (₪)','ltr','inputmode="decimal"')});
   if(a.t!=='inv')h+=sel(i,'m',(a.pay||{}).method||'other','אמצעי תשלום',Object.keys(PM).map(k=>[k,PM[k]]));
   const b=a.billTo||{};h+=`<p class="note" style="margin:8px 0 0"><b>על שם אחר (חד-פעמי, לא חובה)</b> – רק השם במסמך משתנה; החוב והכרטיס נשארים של הלקוח.</p>`+inp(i,'btn',b.name,'שם על המסמך')+inp(i,'btb',b.bn,'ח"פ / ע.מ. (9 ספרות)','ltr','inputmode="numeric" maxlength="9"')+inp(i,'bta',b.addr,'כתובת על המסמך')}
  else if(s.k==='fsend')h+=sel(i,'to',a.to,'לשלוח אל',(th.to||[a.to]).map(x=>[x,x]))+`<textarea class="secin" data-i="${i}" data-f="text" data-keep="${EK}${i}|text" maxlength="2000" dir="auto" aria-label="טקסט">${E(a.text||'')}</textarea>`;
  else if(s.k==='send')h+=sel(i,'to',a.to,'לשלוח אל',(th.to||[a.to]).map(x=>[x,x]));
  else if(s.k==='reply'||s.k==='askCust')h+=`<textarea class="secin" data-i="${i}" data-f="text" data-keep="${EK}${i}|text" maxlength="5000" dir="auto" aria-label="טקסט">${E(a.text||'')}</textarea>`;
  h+='</div>'});
 return h+`<div class="row">${bt('secThSave','שמירת שינויים')}${bt('secThEx','ביטול','btn g grow')}</div>`}
function paint(id){const x=X(),c=x.ml&&x.ml.card;if(c&&c.mail&&x.ml.cur===id&&S[id]&&S[id].ctx==='card')c.th=S[id].th||null;const b=box();if(b&&b.dataset.id===id)b.innerHTML=viewH(id)}
function collect(id){const th=st(id).th,b=box(),v=(i,f)=>{const e=b.querySelector(`[data-i="${i}"][data-f="${f}"]`);return e?e.value.trim():undefined},nm=x=>Number(String(x).replace(',','.'));
 const mu=docsOf(th).length>1,rm=i=>mu&&!!b.querySelector(`[data-i="${i}"][data-rm]:checked`);
 const steps=th.steps.map((s,i)=>{if(rm(i))return null;const a=JSON.parse(JSON.stringify(s.a||{}));
  if(s.k==='cust'){const c={};['bn','ct','vat','phone','mail','city','st'].forEach(f=>{const x=v(i,f);if(x)c[f]=x});a.card=c}
  else if(s.k==='doc'&&mu){const d=v(i,'d');a.amt=nm(v(i,'amt'));a.pay=Object.assign({},a.pay||{},{method:v(i,'m')||(a.pay||{}).method||'other'});if(d)a.d=d;else delete a.d}
  else if(s.k==='doc'){const t=v(i,'t')||a.t,wasRc=a.t==='rc',out={t,vm:a.vm};let amt=a.amt,lines=a.lines;
   if(wasRc)amt=nm(v(i,'amt'));else lines=(a.lines||[]).map((l,j)=>({n:v(i,'n'+j),q:nm(v(i,'q'+j)),p:nm(v(i,'p'+j))}));
   if(t==='rc'){out.amt=wasRc?amt:sum({lines});if(a.d)out.d=a.d}else out.lines=wasRc?[{n:'תשלום לפי פנייה במייל',q:1,p:amt}]:lines;
   if(t!=='inv')out.pay=Object.assign({},a.pay||{},{method:v(i,'m')||(a.pay||{}).method||'other'});
   const bn=v(i,'btn');if(bn)out.billTo={name:bn,bn:(v(i,'btb')||'').replace(/\D/g,''),addr:v(i,'bta')||''};
   return {k:s.k,a:out}}
  else if(s.k==='send'||s.k==='fsend'){const x=v(i,'to');if(x)a.to=x;if(s.k==='fsend'){const t=v(i,'text');if(t!==undefined)a.text=t}}
  else if(s.k==='reply'||s.k==='askCust'){const x=v(i,'text');if(x!==undefined)a.text=x}
  return {k:s.k,a}});
 return steps.filter(Boolean)}
const MAXN=500;
async function act(id,fn,done){const o=st(id);if(o.busy)return;o.busy=1;paint(id);try{const r=await fn();if(r&&r.th){o.th=r.th;o.edit=0}if(done)await done(r)}catch(e){fail(id,e)}finally{o.busy=0;paint(id)}}
function mailId(){const b=box();return b&&b.dataset.id||''}
ACT.secThAsk=async el=>{const nb=document.getElementById('secNMl');if(!nb||!window.__secNml)return;const t=document.getElementById('secNMlT'),dq=DQ[nb.dataset.dq],note=(t&&t.value.trim()||(dq?'הלקוח מבקש '+dq+'. להכין אותה ולשלוח לו':DEF)).slice(0,MAXN);el.disabled=true;el.textContent='המזכירה בודקת…';
 try{const id=await window.__secNml.id(nb);if(!id)throw new Error('לא מצאתי את המייל. אפשר לפתוח אותו בתיבת המייל.');
  const r=await fnCall('secMail',{op:'thPlan',id,note});if(!r||!r.th)throw new Error('התוכנית לא הוכנה');
  const o=st(id);o.th=r.th;o.edit=0;o.ctx='dlg';o.nid=nb.dataset.id;if(document.getElementById('secNMl')===nb)nb.innerHTML=`<div id="secThBox" data-id="${E(id)}">${viewH(id)}</div>`}
 catch(e){el.disabled=false;el.textContent=thL(nb.dataset.dq);if(e&&e.reason==='bad-op'){SUP=false;if(document.getElementById('secNMl')===nb)nb.innerHTML=window.__secNml.ask(note);return}toast(err(e))}};
ACT.secThCard=async el=>{const id=el.dataset.id,t=document.getElementById('secThNote'),note=(t&&t.value.trim()||DEF).slice(0,MAXN);el.disabled=true;el.textContent='המזכירה בודקת…';
 try{const r=await fnCall('secMail',{op:'thPlan',id,note});if(!r||!r.th)throw new Error('התוכנית לא הוכנה');const o=st(id);o.th=r.th;o.edit=0;o.ctx='card';keepDel('th|'+id+'|n');rerr()}
 catch(e){el.disabled=false;el.textContent='תטפלי בזה';if(e&&e.reason==='bad-op'){SUP=false;rerr();return}toast(err(e))}};
const rerr=()=>{try{rerender()}catch(e){}};
ACT.secThCand=el=>{const t=document.getElementById('secThAns');if(t){t.value=el.dataset.v;t.focus()}};
ACT.secThAns=()=>{const id=mailId(),t=document.getElementById('secThAns'),a=t?t.value.trim():'';if(!id)return;if(!a)return toast('כתבו תשובה למזכירה');if(a.length>MAXN)return toast(ER['bad-answer']);const o=st(id);o.ans=a;
 act(id,()=>fnCall('secMail',{op:'thAns',id,ver:o.th.ver,a}),()=>{o.ans='';keepDel('th|'+id+'|a|')})};
ACT.secThEd=()=>{const id=mailId();if(!id)return;st(id).edit=1;st(id).rm={};paint(id)};
ACT.secThEx=()=>{const id=mailId();if(!id)return;const o=st(id);keepDel('th|'+id+'|e|');o.edit=0;o.cPick=null;paint(id)};
const keepDel=p=>{try{window.__keepT.del(p)}catch(e){}};
ACT.secThRe=()=>{const id=mailId();if(id)reload(id)};
ACT.secThSave=()=>{const id=mailId();if(!id)return;const o=st(id),b=box(),data={op:'thEdit',id,ver:o.th.ver,steps:collect(id)},c=b.querySelector('[data-f="cust"]');
 /* "על שם": בדיקה מקומית עם הודעה בעברית (השרת בודק שוב) */
 const bv=f=>{const e=b.querySelector(`[data-f="${f}"]`);return e?e.value.trim():''};if(!bv('btn')&&(bv('btb')||bv('bta')))return toast('"על שם": כתבו שם למסמך, או רוקנו את כל השדות');if(bv('btn')&&bv('btb')&&!/^\d{9}$/.test(bv('btb').replace(/\D/g,'')))return toast(ER['bad-billto']);
 if(c&&c.value&&c.value!==o.th.cust)data.cust=c.value;if(c&&c.value)data.steps=data.steps.filter(s=>s.k!=='cust');/* לקוח קיים – בלי פתיחת לקוח חדש */
 if(docsOf(o.th).length&&!data.steps.some(s=>s.k==='doc'))return toast(ER['no-rows']);
 act(id,()=>fnCall('secMail',data),()=>{keepDel('th|'+id+'|e|');o.cs=null;o.cq='';o.cPick=null;o.cPart=false;toast('התוכנית עודכנה')})};
ACT.secThCs=async el=>{const id=mailId();if(!id)return;const o=st(id),q=(document.getElementById('secThCq')||{}).value||'',c=box().querySelector('[data-f="cust"]');o.cq=q.trim();if(c)o.cPick=c.value;if(o.cq.length<2)return toast('כתבו לפחות 2 תווים');
 el.disabled=true;try{const r=await fnCall('secMail',{op:'thCust',id,q:o.cq});o.cs=r&&Array.isArray(r.cands)?r.cands:[];o.cPart=!!(r&&r.part);if(o.cs.length===1)o.cPick=o.cs[0].id}catch(e){fail(id,e)}finally{el.disabled=false;paint(id)}};
ACT.secThRefGo=()=>{const id=mailId(),t=document.getElementById('secThRef'),a=t?t.value.trim():'';if(!id)return;if(!a)return toast('כתבו מה לדייק בתוכנית');if(a.length>MAXN)return toast('עד '+MAXN+' תווים');const o=st(id);o.ref=a;
 act(id,()=>fnCall('secMail',{op:'thRef',id,ver:o.th.ver,a}),r=>{o.ref='';keepDel('th|'+id+'|r');const c=r&&r.chg||[];toast(c.length?'התוכנית עודכנה: '+c.join(' · '):'התוכנית לא השתנתה')})};
ACT.secThNo=()=>{const id=mailId();if(!id)return;const o=st(id),nb=document.getElementById('secNMl');
 ask('לבטל את הטיפול של המזכירה? המייל יישאר כמו שהוא.',async()=>{try{await fnCall('secMail',{op:'thNo',id});o.th=null;o.edit=0;toast('הטיפול בוטל');
   if(o.ctx==='dlg'&&window.__secNml){closeDlg()}else{paint(id);rerr()}}catch(e){fail(id,e)}},'לא לטפל')};
ACT.secThClose=()=>{const id=mailId(),o=S[id];closeDlg();if(o&&o.nid&&window.__secNml)window.__secNml.end(o.nid,'המייל טופל לפי התוכנית')};
ACT.secThGo=()=>{const id=mailId();if(!id)return;const o=st(id),th=o.th;if(!th||(th.miss||[]).length)return;const SF=window.__secForm,hasF=(th.steps||[]).some(s=>s.k==='form')&&SF&&!SF.isOff();if(hasF&&SF.block(th,id))return toast('קודם עברו על הטופס וענו על השאלות');if(th.unv&&!o.unvOk&&(th.steps||[]).some(s=>s.k==='fsend'&&s.st!=='ok'&&s.st!=='skip'))return toast('קודם סמנו שבדקתם את הטופס ואת הכתובת');
 const d=(th.steps||[]).find(s=>s.k==='doc'),sn=(th.steps||[]).find(s=>s.k==='send'),nc=(th.steps||[]).some(s=>s.k==='cust');
 const wf=(th.steps||[]).some(s=>s.k==='web'),wh=(()=>{const f=(th.steps||[]).find(s=>s.k==='form'),u=f&&f.a&&f.a.src&&f.a.src.u;try{return u?new URL(u).hostname:''}catch(e){return ''}})();
 const msg=wf?'לשלוח עכשיו את הטופס באתר '+wh+'? הוא יישלח עם הערכים שבצילום. אי אפשר לבטל שליחה של טופס.':'לבצע עכשיו? '+[nc&&'ייפתח לקוח חדש',d&&(docsOf(th).length>1?'יופקו '+docsOf(th).length+' קבלות נפרדות, סך הכל '+mny(dSum(docsOf(th))):'יופק מסמך ('+(DT[d.a.t]||'')+') על '+mny(sum(d.a))),sn&&'יישלח אל '+sn.a.to].filter(Boolean).join(', ')+'. אי אפשר לבטל מסמך אחרי ההפקה.';
 if(!o.sid||o.sid.v!==th.ver)o.sid={v:th.ver,s:sidN()};const sd=o.sid.s,ver=th.ver;
 ask(msg,async()=>{
  /* ask() החליף את החלון: בחלון ההתראה מציגים את התוצאה בחלון חדש */
  const inD=o.ctx==='dlg';let r;
  try{r=await fnCall('secMail',Object.assign(hasF?{op:'thGo',id,ver,sid:sd,fver:SF.fver(id)}:{op:'thGo',id,ver,sid:sd},th.unv&&o.unvOk?{unvOk:true}:{}));if(r&&r.th)o.th=r.th}catch(e){if(inD){dlg(`<h3>הביצוע לא הושלם</h3><p class="note">${E(err(e))}</p>${bt('closeDlg','סגירה','btn g w')}`)}else{fail(id,e)}if(e&&e.reason==='plan-stale')await reload(id);if(hasF&&e&&/^form-(stale|ask)$/.test(e.reason))SF.reload(id);return}
  if(inD){dlg(`<h3>${o.th&&o.th.st==='done'?'הטיפול הסתיים':'הביצוע לא הושלם'}</h3><div id="secThBox" data-id="${E(id)}">${viewH(id)}</div>${o.th&&o.th.st==='done'?'':bt('closeDlg','סגירה','btn g w')}`);
   if(o.th&&o.th.st==='done'){try{await fnCall('secNotes',{op:'done',id:o.nid})}catch(e){}X().nl=null}}
  else{paint(id);rerr()}
 },'לבצע')};
/* בדיקת תמיכה בשרת בלי תופעות לוואי: op get מחזיר th (null או תוכנית) רק בשרת שמכיר את "תטפלי בזה" */
async function probe(){if(SUP===false)return;const nb=document.getElementById('secNMl');if(!nb||!window.__secNml||!can())return;
 try{const id=await window.__secNml.id(nb);if(!id)return;const r=await fnCall('secMail',{op:'get',id});if(!r||r.th===undefined){SUP=false;return}SUP=true;
  nb.dataset.dq=r.draft&&DQ[r.draft.dreq]?r.draft.dreq:'';const o=st(id);if(r.th&&r.th.st&&r.th.st!=='no')o.th=r.th;o.ctx='dlg';o.nid=nb.dataset.id;
  if(document.getElementById('secNMl')!==nb||!document.getElementById('secNMlT'))return;
  if(o.th)nb.innerHTML=`<div id="secThBox" data-id="${E(id)}">${viewH(id)}</div>`;else nb.innerHTML=window.__secNml.ask(document.getElementById('secNMlT').value,nb.dataset.dq)}catch(e){}}
const o0=ACT.secNOpen;if(typeof o0==='function')ACT.secNOpen=function(el){const r=o0.apply(this,arguments);if(SUP!==false)setTimeout(probe,0);return r};

/* ---------- כללי לקוח (שלב 6): הצעת כלל אחרי ביצוע מוצלח, רשימה בכרטיס הלקוח, ביטול (גם מההתראה) ----------
   השרת: secMail cruleSet / cruleList / cruleOff. אין תקרת סכום (החלטה). תיאור שורת החשבונית – חובה, נקבע ביצירת הכלל.
   שרת ישן (bad-op) – הכול מוסתר בשקט. */
const RM={auto:'תמיד לבד',offer:'רק להציע'},RTL={auto:'לפי המייל',inv:'חשבונית מס',ir:'חשבונית מס קבלה',rc:'קבלה'};
const RL={};/* custId -> {st:'load'|'ok'|'off',rules:[]} */let RLOFF=false;
const rlErr=(e,id)=>{if(e&&e.reason==='bad-op'){RLOFF=true;return}if(id)RL[id]={st:'off',rules:[]}};
function rlLoad(cid,force){const c=RL[cid];if(RLOFF||(c&&!force))return;RL[cid]={st:'load',rules:(c&&c.rules)||[]};
 fnCall('secMail',{op:'cruleList',cust:cid}).then(r=>{if(!r||!Array.isArray(r.rules))throw 0;RL[cid]={st:'ok',rules:r.rules};rerr()}).catch(e=>{rlErr(e,cid);rerr()})}
function offerH(id){const o=st(id),th=o.th;if(!th||th.st!=='done'||!th.cust||th.rule||th.auto||RLOFF||!can())return '';
 if(o.rl)return `<div class="secin1" style="margin:6px 0" role="note">✓ נוצר כלל ללקוח ${E(th.custN||'')}: ${E(RM[o.rl.mode]||'')} · ${E(RTL[o.rl.t]||'')} · שורה: ${E(o.rl.line||'')}. אפשר לראות ולבטל בכרטיס החשבון של הלקוח.</div>`;
 if(o.rlNo)return '';
 const d=(th.steps||[]).find(s=>s.k==='doc'&&s.st==='ok'),sn=(th.steps||[]).find(s=>s.k==='send'&&s.st==='ok');if(!d||!sn||(d.res&&d.res.draft))return '';
 const a=d.a||{},ln=o.rlLine!=null?o.rlLine:(a.t==='rc'?'':(a.lines&&a.lines[0]&&a.lines[0].n)||'');
 return `<div class="card" id="secThRule" style="margin:8px 0"><b>לטפל בזה אוטומטית בפעם הבאה?</b>
  <p class="note" style="margin:4px 0">כשהלקוח ${E(th.custN||'')} ישלח בקשה דומה, המזכירה תכין את המסמך לפי הכלל הזה. הכלל חל על כל סכום – אין הגבלה. אפשר לבטל בכל רגע.</p>
  <label class="note" style="display:block;margin:6px 0 2px">מה לעשות</label><select class="secin" id="secRlMode" style="min-height:44px"><option value="offer">רק להציע – היא מכינה ואני מאשרת בלחיצה</option><option value="auto">תמיד לבד – מפיקה ושולחת בלי לשאול</option></select>
  <label class="note" style="display:block;margin:6px 0 2px">סוג המסמך</label><select class="secin" id="secRlT" style="min-height:44px">${Object.keys(RTL).map(k=>`<option value="${k}"${k===(a.t==='rc'?'rc':'auto')?' selected':''}>${E(RTL[k])}</option>`).join('')}</select>
  <label class="note" style="display:block;margin:6px 0 2px">תיאור שורת החשבונית (חובה)</label><input class="secin" id="secRlLine" style="min-height:44px" maxlength="80" dir="auto" value="${E(ln)}" placeholder="למשל: שירותי ייעוץ חודשיים">
  <div class="row" style="margin-top:8px">${bt('secThRuleMk','יצירת הכלל')}${bt('secThRuleNo','לא עכשיו','btn g grow')}</div></div>`}
ACT.secThRuleNo=()=>{const id=mailId();if(!id)return;st(id).rlNo=1;paint(id)};
ACT.secThRuleMk=async el=>{const id=mailId();if(!id)return;const o=st(id),th=o.th,ln=(document.getElementById('secRlLine').value||'').trim(),mode=document.getElementById('secRlMode').value,t=document.getElementById('secRlT').value;
 o.rlLine=ln;if(!ln)return toast('כתבו תיאור לשורת החשבונית');if(!th||!th.cust)return;el.disabled=true;
 try{const r=await fnCall('secMail',{op:'cruleSet',cust:th.cust,mode,t,line:ln,in:id});o.rl=r&&r.rule||{mode,t,line:ln};delete RL[th.cust];toast('הכלל נוצר');paint(id)}
 catch(e){el.disabled=false;if(e&&e.reason==='bad-op'){RLOFF=true;paint(id);return}toast(err(e))}};
const rlDocT=r=>RTL[r.t]||RTL.auto;
function ruleRowH(r){const on=r.on===true;return `<div class="secli" style="display:block;overflow-wrap:anywhere"><p style="margin:0" dir="auto"><b>${E(RM[r.mode]||'')}</b> <span class="sectags${on?' g':''}">${on?'פעיל':'כבוי'}</span></p>
 <p class="note" style="margin:2px 0" dir="auto">${E(rlDocT(r))} · שורה: ${E(r.line||'')}${(r.mails||[]).length?' · מכתובת: '+E(r.mails.join(', ')):''}${r.n?' · בוצע '+r.n+' פעמים':''}</p>
 ${on?`<button type="button" class="btn g w" data-a="secThRuleOff" data-id="${E(r.id)}" style="min-height:44px">ביטול הכלל</button>`:''}</div>`}
ACT.secThRuleOff=el=>{const rid=el.dataset.id;if(!rid)return;
 ask('לבטל את הכלל? המייל הבא מהלקוח לא יטופל לבד.',async()=>{try{await fnCall('secMail',{op:'cruleOff',id:rid});toast('הכלל בוטל');delete RL[rid];closeDlg();rerr()}
  catch(e){closeDlg();if(e&&e.reason==='bad-op'){RLOFF=true;return}toast(err(e))}},'לבטל את הכלל')};
function noteH(n){if(!n||n.st==='done'||n.st==='gone')return '';
 if(n.fmail&&can())return `<div class="card" id="secThFm" style="margin:8px 0" data-id="${E(n.id)}" data-m="${E(n.fmail)}" data-k="${n.fk==='url'?'url':'att'}"><b>יש טופס במייל – למלא?</b><p class="note" style="margin:4px 0 6px">${n.fk==='url'?'במייל יש קישור לטופס באתר.':'במייל יש קובץ טופס.'} אם תבחרו "כן, למלא", המזכירה תכין את הטופס ותראה לך אותו לפני הכול. שום דבר לא יישלח בלי אישור שלך.</p><div class="row">${bt('secThFmYes','כן, למלא')}${bt('secThFmNo','לא','btn g grow')}</div></div>`;
 if(n.crule&&!RLOFF)return `<div class="card" id="secThNoteR" style="margin:8px 0"><b>בוצע לבד לפי כלל</b><p class="note" style="margin:4px 0 6px">אם זה לא מה שרצית, אפשר לבטל את הכלל – המייל הבא מהלקוח כבר לא יטופל לבד.</p><button type="button" class="btn r w" data-a="secThRuleOff" data-id="${E(n.crule)}" style="min-height:44px">לבטל את הכלל</button></div>`;
 if(n.cmail)return `<div class="card" style="margin:8px 0"><button type="button" class="btn w" data-a="secThOpenMail" data-id="${E(n.cmail)}" style="min-height:44px">פתיחת התוכנית</button></div>`;
 return ''}
/* מילוי טפסים שלב 6: התראת "יש טופס במייל – למלא?" (השרת: מפתח form|<mailId>|att/url → n.fmail, n.fk). "כן" = thPlan רגיל עם הוראה קבועה
   (התוכנית מוצגת בחלון, והביצוע רק אחרי "לבצע"); "לא" = רק סימון ההתראה כטופלה – המייל עצמו לא משתנה */
const FMN={att:'למלא את הטופס שמצורף למייל',url:'למלא את הטופס שבקישור במייל'};
ACT.secThFmYes=async el=>{const b=document.getElementById('secThFm');if(!b)return;const id=b.dataset.m,nid=b.dataset.id;el.disabled=true;el.textContent='המזכירה מכינה את הטופס…';
 try{const r=await fnCall('secMail',{op:'thPlan',id,note:FMN[b.dataset.k]||FMN.att});if(!r||!r.th)throw new Error('התוכנית לא הוכנה');SUP=true;
  const o=st(id);o.th=r.th;o.edit=0;o.ctx='dlg';o.nid=nid;if(document.getElementById('secThFm')===b)b.outerHTML=`<div class="card" id="secThBox" data-id="${E(id)}" style="margin:8px 0">${viewH(id)}</div>`}
 catch(e){el.disabled=false;el.textContent='כן, למלא';toast(e&&e.reason==='bad-op'?'האפשרות עוד לא זמינה בשרת. אפשר לפתוח את המייל ולמלא בעצמך':err(e))}};
ACT.secThFmNo=async()=>{const b=document.getElementById('secThFm');if(!b)return;const nid=b.dataset.id;closeDlg();toast('בסדר, לא אמלא את הטופס');
 try{await fnCall('secNotes',{op:'done',id:nid})}catch(e){}const x=X();if(x)x.nl=null;rerr()};
ACT.secThOpenMail=el=>{const x=X(),id=el.dataset.id;if(!id||!x)return;closeDlg();x.nml=null;x.set=0;x.edit=0;x.mrv=0;x.tab='mail';x.ml={f:x.ml&&x.ml.f||'all',list:null,cur:id,card:null,clean:null};x.rep=null;go('sec')};
function rulesH(cid){if(RLOFF||!cid)return '';const c=RL[cid];if(!c){rlLoad(cid);return ''}
 if(!c.rules||!c.rules.length)return '';
 return `<div class="sec"><h3>כללים של המזכירה ללקוח הזה</h3></div><div class="card" id="secThRules">${c.rules.map(ruleRowH).join('')}</div>`}
window.__secTh={
 /* כפתור בחלון ההתראה (רק כשידוע שהשרת תומך) */
 btnH:q=>SUP===true&&can()?`<button type="button" class="btn${DQ[q]?'':' g'} w" id="secThB" data-a="secThAsk" style="margin:6px 0;min-height:44px">${thL(q)}</button>`:'',
 /* בלוק במסך המייל: R = תשובת op get */
 cardH:(R,id)=>{if(SUP===false||!R||!R.mail||!id||!can()||R.mail.st==='sus')return '';if(R.th===undefined){if(SUP!==true)return ''}else SUP=true;
  const o=st(id);if(R.th&&R.th.st!=='no'&&(!o.th||o.th.ver<R.th.ver))o.th=R.th;o.ctx='card';
  if(o.th&&o.th.st!=='no')return `<div class="card" id="secThBox" data-id="${E(id)}" style="margin:8px 0">${viewH(id)}</div>`;
  return `<div class="card" id="secThBox" data-id="${E(id)}" style="margin:8px 0"><b>תטפלי בזה</b><p class="note" style="margin:4px 0 6px">המזכירה תכין תוכנית (פתיחת לקוח, מסמך, שליחה) ותראה לך אותה. שום דבר לא יבוצע בלי אישור שלך.</p><textarea class="secin" id="secThNote" data-keep="th|${E(id)}|n" maxlength="500" dir="auto" aria-label="הנחיה למזכירה" placeholder="אפשר להוסיף הנחיה (לא חובה)"></textarea><button type="button" class="btn w" data-a="secThCard" data-id="${E(id)}" style="margin-top:6px;min-height:44px">תטפלי בזה</button></div>`},
 noteH,rulesH,repaint:paint,_s:S};
if(typeof CHG!=='undefined')CHG.secThUnv=el=>{const id=mailId();if(id)st(id).unvOk=!!el.checked};
if(typeof CHG!=='undefined')CHG.secThRm=el=>{const id=mailId();if(id)(st(id).rm=st(id).rm||{})[el.dataset.i]=!!el.checked};
})();
