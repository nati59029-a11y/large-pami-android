/* עזרה ויצירת קשר (שלב 5ב, 20.12.2026; החלטות 35–38). קובץ עצמאי, נטען אחרי index.html ואחרי help-faq.js (window.HELP_FAQ).
   1. V.help – שאלות נפוצות עם חיפוש פשוט, טופס פנייה (נושא, תיאור, צילום מסך לא חובה) ← helpApi (נשמר בשרת, 5 פניות בשעה), קישורים לתנאי השימוש ולמדיניות הפרטיות.
      כניסה: "עוד" ← קבוצת "מערכת", וקישור בהגדרות. הטקסטים כלליים – בלי אזכור של עסק מסוים. "בקשות לעדכון האפליקציה" הקיימות (V.ar, רק בלארג' פעמי) לא נוגעים.
   2. [data-legal] – תנאי השימוש / מדיניות הפרטיות (legal-terms.html, legal-privacy.html): באנדרואיד בחלון מלא בתוך האפליקציה, באתר בלשונית חדשה; גם ממסך הכניסה. הטיוטה ממתינה לבדיקת עו"ד (החלטה 38).
   3. מנהל־על: V.helpQ – רשימת הפניות מכל העסקים (פתוחות / טופלו), צילום המסך, סימון "טופל". כפתור במסך העסקים (V.sa).
   משתמש ב: V, ACT, FRM, CHG, INP, esc, toast, dlg, closeDlg, go, rerender, fnCall, ico, SY, ADM, fd. */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined')return;
const SUP=()=>{try{return typeof ADM!=='undefined'&&!!ADM.sa}catch(e){return false}};
const FAQ=()=>Array.isArray(window.HELP_FAQ)?window.HELP_FAQ:[];
const X={q:'',shot:'',busy:0,adm:null,err:'',admBusy:0};
const call=(d)=>{d=Object.assign({},d);try{if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d.bizId=SY.bizId}catch(e){}return fnCall('helpApi',d)};
const norm=s=>String(s||'').replace(/["'׳״`’]/g,'').toLowerCase();

/* ---------- שאלות נפוצות + חיפוש ---------- */
function faqHtml(){const q=norm(X.q).trim(),L=FAQ().filter(x=>!q||norm(x.q+' '+x.a+' '+x.tag).includes(q));
 if(!L.length)return `<div class="empty">לא נמצאה תשובה${q?' ל"'+esc(X.q.trim())+'"':''}. אפשר לשלוח לנו פנייה למטה.</div>`;
 let h='',tag='';for(const x of L){if(!q&&x.tag!==tag){tag=x.tag;h+=`<h4 style="margin:14px 0 4px;color:var(--acc)">${esc(tag)}</h4>`}
  h+=`<details class="card" style="margin:6px 0;padding:10px 14px"><summary style="cursor:pointer;min-height:44px;display:flex;align-items:center"><b>${esc(x.q)}</b></summary><p style="margin:6px 0 4px;white-space:pre-wrap">${esc(x.a)}</p></details>`}
 return h}
INP.helpQ=el=>{X.q=el.value;const l=document.getElementById('helpL');if(l)l.innerHTML=faqHtml()};

/* ---------- צילום מסך: קטן לפני השליחה (עד כ-300KB) ---------- */
function shrink(file){return new Promise((res,rej)=>{if(!file||!/^image\//.test(file.type))return rej(new Error('בחרו קובץ תמונה'));
 const u=URL.createObjectURL(file),im=new Image();im.onload=()=>{try{let w=im.naturalWidth,h=im.naturalHeight;const m=1280;if(Math.max(w,h)>m){const k=m/Math.max(w,h);w=Math.round(w*k);h=Math.round(h*k)}
  const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(im,0,0,w,h);let q=.8,d=c.toDataURL('image/jpeg',q);while(d.length>300000&&q>.3){q-=.1;d=c.toDataURL('image/jpeg',q)}
  URL.revokeObjectURL(u);d.length>390000?rej(new Error('התמונה גדולה מדי')):res(d)}catch(e){rej(e)}};im.onerror=()=>{URL.revokeObjectURL(u);rej(new Error('לא ניתן לקרוא את התמונה'))};im.src=u})}
CHG.helpShot=async el=>{const f=el.files&&el.files[0];if(!f){X.shot='';return}
 try{X.shot=await shrink(f);const s=document.getElementById('helpShotS');if(s)s.textContent='✓ צילום מצורף'}catch(e){X.shot='';el.value='';toast(e.message||'הצילום לא נטען')}};

/* ---------- המסך ---------- */
const canSend=()=>{try{return !SY.mg}catch(e){return true}};
V.help=()=>{
 const form=canSend()?`<div class="sec"><h3>לא מצאתם תשובה? כתבו לנו</h3></div><form class="card" data-f="helpSend"><label class="f"><span>נושא</span><input name="subject" maxlength="80" required autocomplete="off"></label>
  <label class="f"><span>מה קרה? (תארו במילים שלכם)</span><textarea name="body" rows="5" maxlength="2000" required></textarea></label>
  <label class="f"><span>צילום מסך (לא חובה)</span><input type="file" accept="image/*" data-c="helpShot"></label><p class="note" id="helpShotS" style="margin:0 0 8px"></p>
  <button class="btn w" style="min-height:48px"${X.busy?' disabled':''}>שליחת פנייה</button><p class="note">הפנייה נשמרת אצלנו ונענה בהקדם. אפשר לשלוח עד 5 פניות בשעה.</p></form>`:'<p class="note">שליחת פנייה זמינה בתוך עסק.</p>';
 return{t:'עזרה',s:'שאלות נפוצות ויצירת קשר',h:`<div class="card"><label class="f" style="margin:0"><span>חיפוש בשאלות נפוצות</span><input type="search" data-i="helpQ" value="${esc(X.q)}" placeholder="למשל: גיבוי, עובד, קטגוריה" autocomplete="off"></label></div>
  <div id="helpL">${faqHtml()}</div>${form}
  <div class="sec"><h3>מסמכים</h3></div><div class="row" style="gap:8px"><button class="btn g grow" style="min-height:48px" data-legal="legal-terms.html">תנאי שימוש</button><button class="btn g grow" style="min-height:48px" data-legal="legal-privacy.html">מדיניות פרטיות</button></div>`}};
FRM.helpSend=async f=>{if(X.busy)return;const x=fd(f),b=f.querySelector('button');X.busy=1;b.disabled=true;
 try{await call({op:'send',subject:String(x.subject||''),body:String(x.body||''),shot:X.shot||undefined});X.shot='';f.reset();toast('✓ הפנייה נשלחה. תודה!')}
 catch(e){toast(e.message||'השליחה נכשלה')}finally{X.busy=0;b.disabled=false}};

/* ---------- מסמכים משפטיים בחלון מלא (גם ממסך הכניסה) ---------- */
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('[data-legal]');if(!a)return;e.preventDefault();e.stopPropagation();
 const f=a.dataset.legal;if(f!=='legal-terms.html'&&f!=='legal-privacy.html')return;
 /* באתר למחשב כותרות האבטחה (X-Frame-Options) חוסמות iframe – שם נפתח בלשונית חדשה; באנדרואיד – חלון מלא בתוך האפליקציה */
 let nat=false;try{nat=!!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform())}catch(x){}
 if(!nat){window.open(f,'_blank','noopener');return}
 const old=document.getElementById('legalOv');if(old)old.remove();
 const o=document.createElement('div');o.id='legalOv';o.setAttribute('style','position:fixed;inset:0;z-index:2147483000;background:#111;display:flex;flex-direction:column');
 o.innerHTML='<div style="display:flex;justify-content:flex-start;padding:8px;padding-top:max(8px,env(safe-area-inset-top))"><button class="btn g s" id="legalX" style="min-height:44px">סגור</button></div><iframe title="מסמך" style="flex:1;border:0;width:100%;background:#fff"></iframe>';
 document.body.appendChild(o);o.querySelector('#legalX').onclick=()=>o.remove();o.querySelector('iframe').src=f},true);

/* ---------- כניסות: "עוד" ← מערכת, והגדרות ---------- */
try{if(typeof MGK==='object'&&MGK)MGK.help='sys'}catch(e){}
{const o=V.more;if(typeof o==='function')V.more=function(){const r=o.apply(this,arguments);try{if(r&&typeof r.h==='string'&&r.h.includes('<div class="mlist">')&&!r.h.includes('data-v="help"'))
 r.h=r.h.replace('<div class="mlist">',()=>'<div class="mlist"><button class="opt" data-a="go" data-v="help"><span>עזרה<small>שאלות נפוצות, חיפוש ופנייה אלינו</small></span>'+ico('chev')+'</button>')}catch(e){}return r}}
{const o=V.settings;if(typeof o==='function')V.settings=function(){const r=o.apply(this,arguments);try{if(r&&typeof r.h==='string'&&!r.h.includes('data-v="help"'))
 r.h+='<div class="sec"><h3>עזרה</h3></div><button class="opt" data-a="go" data-v="help"><span>עזרה ויצירת קשר<small>שאלות נפוצות, פנייה אלינו, תנאי שימוש ופרטיות</small></span>'+ico('chev')+'</button>'}catch(e){}return r}}

/* ---------- מנהל־על: פניות מכל העסקים ---------- */
async function admLoad(){if(X.admBusy)return;X.admBusy=1;try{X.adm=await call({op:'list'});X.err=''}catch(e){X.err=e.message||'שגיאה'}finally{X.admBusy=0}try{if(cur().v==='helpQ')rerender()}catch(e){}}
const dt=t=>{try{return new Date(t).toLocaleString('he-IL')}catch(e){return''}};
const ROLE={manager:'מנהל',employee:'עובד'};
const card=(r,done)=>`<div class="card"><b style="overflow-wrap:anywhere">${esc(r.subject)}</b><p class="note" style="margin:2px 0;overflow-wrap:anywhere">${esc(r.bizName||r.bizId)} · ${esc(ROLE[r.role]||r.role||'')} · ${esc(dt(r.at))}${r.email?'<br><bdi dir="ltr">'+esc(r.email)+'</bdi>':''}</p>
 <p style="margin:6px 0;white-space:pre-wrap;overflow-wrap:anywhere">${esc(r.body)}</p><div class="row" style="gap:8px">${r.hasShot?`<button class="btn g grow" style="min-height:44px" data-a="helpShotView" data-id="${esc(r.id)}">צילום מסך</button>`:''}<button class="btn ${done?'g ':''}grow" style="min-height:44px" data-a="helpDone" data-id="${esc(r.id)}" data-v="${done?0:1}">${done?'החזר לפתוחות':'סמן כטופל'}</button></div></div>`;
V.helpQ=()=>{const T='פניות תמיכה';if(!SUP())return{t:T,h:'<div class="empty">אין הרשאה</div>'};
 if(!X.adm){if(!X.err)admLoad();return{t:T,h:X.err?`<div class="card"><p>${esc(X.err)}</p><button class="btn g" data-a="helpRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 const o=X.adm.open||[],d=X.adm.done||[];
 return{t:T,s:o.length?o.length+' פתוחות':'הכול טופל',h:`<div class="sec"><h3>פתוחות (${o.length})</h3></div>${o.map(r=>card(r,0)).join('')||'<div class="empty">אין פניות פתוחות ✓</div>'}<div class="sec"><h3>טופלו (אחרונות)</h3></div>${d.map(r=>card(r,1)).join('')||'<div class="empty">אין</div>'}<button class="btn g w" data-a="helpRe" style="margin-top:12px">רענון</button>`}};
ACT.helpRe=()=>{X.adm=null;X.err='';rerender()};
ACT.helpDone=async el=>{if(!SUP())return;el.disabled=true;try{await call({op:'done',id:el.dataset.id,done:el.dataset.v==='1'});X.adm=null;toast(el.dataset.v==='1'?'סומן כטופל':'הוחזר לפתוחות');rerender()}catch(e){el.disabled=false;toast(e.message||'שגיאה')}};
ACT.helpShotView=async el=>{if(!SUP())return;el.disabled=true;try{const r=await call({op:'get',id:el.dataset.id});
 if(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(r.shot||''))dlg(`<h3>צילום מסך</h3><img src="${r.shot}" alt="צילום המסך שצורף לפנייה" style="max-width:100%;max-height:65vh;display:block;margin:0 auto"><button class="btn g w" data-a="closeDlg" style="margin-top:10px">סגור</button>`);else toast('אין צילום')}
 catch(e){toast(e.message||'שגיאה')}finally{el.disabled=false}};
{const s0=V.sa;if(s0)V.sa=function(){const r=s0.apply(this,arguments);try{if(r&&r.h&&SUP()&&r.h.includes('data-a="admNew"')&&!r.h.includes('data-v="helpQ"')){
 /* 20.12.2026: במסך הניהול לא קוראים לשרת (ui-mgmt) – המספר מוצג רק אחרי כניסה למסך פניות התמיכה */const n=X.adm&&X.adm.open?X.adm.open.length:0;
 r.h=r.h.replace('<button class="btn w" data-a="admNew">',()=>`<button class="btn g w" data-a="go" data-v="helpQ" style="margin-bottom:8px">פניות תמיכה${n?' ('+n+')':''}</button><button class="btn w" data-a="admNew">`)}}catch(e){}return r}}
})();
