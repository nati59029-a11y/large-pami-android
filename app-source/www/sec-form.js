/* גיטי – "המזכירה ממלאת טפסים" (29.11.2026, שלב 5): (א) כרטיס "פרטי עסק לטפסים" בלשונית "מידע על העסק", (ב) לוח "מילוי הטופס" בתוך כרטיס "תטפלי בזה" (sec-th.js).
   השרת: secSens fcGet / fcSet / fcBank / fcSig; secMail fGet / fSet / fOpt (ו-thGo עם fver). פרטי בנק וחתימה לא חוזרים מהשרת – רק "יש/אין" + 4 ספרות.
   עריכת הכרטיס לא דורסת: נשלחים רק השדות ששונו (patch) עם ver; ver ישן → "הכרטיס השתנה" וטעינה מחדש.
   שרת ישן (bad-op) או מנהל עם הגבלת סניפים – שום דבר לא מוצג. נטען אחרי sec-th.js ו-secretary.js.
   טופס באתר (W1/W2, 29.11.2026): form.kind==='web' – אישור האתר (fOpt web:'go', "לשמור לפעם הבאה"), צילום של הטופס הממולא במקום PDF, עצירה → תשובות להעתקה
   (וקישור ממולא ל-Google Forms), ואחרי השליחה – צילום עמוד התוצאה. שרת ישן לא מחזיר kind web – שום דבר חדש לא מוצג. */
(function(){
'use strict';
const E=s=>esc(s),X=()=>window.__sec||{};
const can=()=>!(X().st&&X().st.brLimited);
const rr=()=>{try{rerender()}catch(e){}};
const LAB={name:'שם העסק',vat:'ח"פ / ע.מ.',type:'סוג עסק',contact:'איש קשר',role:'תפקיד',idn:'ת.ז.',phone:'טלפון',email:'מייל',addr:'כתובת',city:'עיר',zip:'מיקוד',site:'אתר',field:'תחום עיסוק',est:'תאריך הקמה'};
const MX={name:80,vat:20,type:40,contact:60,role:40,idn:20,phone:30,email:120,addr:120,city:60,zip:12,site:200,field:80,est:20};
const LTR={vat:1,idn:1,phone:1,email:1,zip:1,site:1,est:1},INM={vat:'numeric',idn:'numeric',phone:'tel',zip:'numeric',email:'email'};
const ER={busy:'עסוק, נסו שוב',deadline:'עסוק, נסו שוב','deadline-exceeded':'עסוק, נסו שוב','fc-stale':'הכרטיס השתנה בינתיים. נטענו הפרטים מחדש','form-stale':'הטופס השתנה בינתיים. נטען מחדש','form-sent':'הטופס כבר נשלח','no-form':'הטופס עדיין בהכנה','branch-limited':'הפעולה אינה זמינה למנהל עם הגבלת סניפים','not-manager':'הפעולה למנהלים בלבד','rate-limit':'יותר מדי שינויים בזמן קצר. נסו שוב בעוד שעה','saving':'מצב חיסכון – אפשר למלא את הטופס בעצמך','web-changed':'הטופס באתר השתנה. טענו אותו מחדש','form-dom':'קודם צריך לאשר את האתר ולטעון את הטופס','web-sig':'אין חתימה בטופס באתר'};
const msg=e=>{const r=e&&e.reason;if(r&&ER[r])return ER[r];if(/deadline|timeout|timed out/i.test(String(e&&(e.code||e.message)||'')))return 'עסוק, נסו שוב';return e&&e.message||'הפעולה נכשלה'};
const old=e=>e&&(e.reason==='bad-op'||e.reason==='not-manager'||e.reason==='branch-limited');
const bt=(a,t,x,ex)=>`<button type="button" class="${x||'btn grow'}" data-a="${a}" style="min-height:44px"${ex||''}>${t}</button>`;

/* ---------------- (א) כרטיס פרטי עסק לטפסים ---------------- */
const FC={st:'',r:null,off:false,busy:0};/* st: ''|'load'|'ok' */
function fcLoad(force){if(FC.off||FC.st==='load'||(FC.st==='ok'&&!force))return;FC.st='load';
 fnCall('secSens',{op:'fcGet'}).then(r=>{if(!r||typeof r.f!=='object'||r.f===null)throw {reason:'bad-op'};FC.r=r;FC.st='ok'}).catch(e=>{FC.st='';if(old(e)||!FC.r)FC.off=old(e)||FC.off;if(!old(e)&&FC.r)toast(msg(e))}).finally(()=>{if(!FC.off)rr()})}
const newK=()=>'x'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
function fcCardH(){if(FC.off||!can())return '';if(!FC.r){fcLoad();return ''}
 const r=FC.r,f=r.f||{},ext=r.ext||[],bk=r.bank||{},sg=r.sig||{};
 const inp=(k)=>`<label class="f"><span>${E(LAB[k])}</span><input name="${k}" maxlength="${MX[k]}" autocomplete="off" dir="${LTR[k]?'ltr':'auto'}"${INM[k]?` inputmode="${INM[k]}"`:''} value="${E(f[k]||'')}" style="min-height:44px"></label>`;
 return `<div class="card" style="margin-top:8px" id="secFc"><b>פרטי עסק לטפסים</b><p class="note" style="margin:4px 0">כשהמזכירה ממלאת טופס שהגיע במייל, היא לוקחת את הפרטים מכאן. ת.ז. נשמרת כפרט רגיל (לא מוצפנת). פרטי בנק וחתימה מוצפנים, והמזכירה תכניס אותם לטופס רק כשתאשרו לכל טופס בנפרד.</p>
 <form data-f="secFcF">${Object.keys(LAB).map(inp).join('')}
 ${ext.length?`<p class="note" style="margin:8px 0 2px">שדות נוספים</p>${ext.map(e=>`<div style="display:flex;gap:6px;align-items:flex-end"><label class="f" style="flex:1;min-width:0"><span>${E(e.lab)}</span><input name="x_${E(e.k)}" maxlength="300" autocomplete="off" dir="auto" value="${E(e.v||'')}" style="min-height:44px"></label><button type="button" class="chip" data-a="secFcXDel" data-k="${E(e.k)}" style="min-height:44px" aria-label="מחיקת השדה ${E(e.lab)}">מחיקה</button></div>`).join('')}`:''}
 ${ext.length<50?`<p class="note" style="margin:8px 0 2px">להוסיף שדה נוסף (לא חובה)</p><label class="f"><span>שם השדה</span><input name="nl" maxlength="60" autocomplete="off" dir="auto" style="min-height:44px"></label><label class="f"><span>הערך</span><input name="nv" maxlength="300" autocomplete="off" dir="auto" style="min-height:44px"></label>`:''}
 <button class="btn w" style="margin-top:8px;min-height:44px">שמירת הפרטים</button></form>
 <div class="secli" style="display:block;margin-top:10px"><p style="margin:0"><b>פרטי בנק</b> <span class="sectags${bk.has?' g':''}">${bk.has?'קיים · 4 ספרות אחרונות: <bdi dir="ltr">'+E(bk.last4||'')+'</bdi>':'לא הוגדר'}</span></p><div class="row" style="margin-top:6px">${bt('secFcBank',bk.has?'עדכון פרטי בנק':'הוספת פרטי בנק','btn g grow')}${bk.has?bt('secFcBankDel','מחיקה','btn g grow'):''}</div></div>
 <div class="secli" style="display:block;margin-top:6px"><p style="margin:0"><b>חתימה</b> <span class="sectags${sg.has?' g':''}">${sg.has?'קיימת':'לא הועלתה'}</span></p><div class="row" style="margin-top:6px"><label class="btn g grow" style="min-height:44px;display:flex;align-items:center;justify-content:center;cursor:pointer">${sg.has?'החלפת חתימה (PNG)':'העלאת חתימה (PNG)'}<input type="file" accept="image/png" data-c="secFcSig" hidden></label><button type="button" class="btn g grow" data-a="secFcPad" style="min-height:44px">לחתום באצבע</button>${sg.has?bt('secFcSigDel','מחיקה','btn g grow'):''}</div><p class="note" style="margin:4px 0 0">תמונת PNG עד 200KB, רצוי על רקע שקוף.</p></div></div>`}
async function fcCall(d,ok){if(FC.busy)return false;FC.busy=1;try{const r=await fnCall('secSens',d);if(r&&typeof r.f==='object'){FC.r=r}if(ok)toast(ok);return true}
 catch(e){if(e&&e.reason==='fc-stale'){FC.st='';fcLoad(true)}if(old(e)){FC.off=true}toast(msg(e));return false}finally{FC.busy=0;rr()}}
FRM.secFcF=async fm=>{const r=FC.r;if(!r)return;const x=fd(fm),ch={};
 for(const k of Object.keys(LAB)){const v=String(x[k]||'').replace(/\s+/g,' ').trim();if(v!==(r.f[k]||''))ch[k]=v}
 let ext=(r.ext||[]).map(e=>({k:e.k,lab:e.lab,v:String(x['x_'+e.k]==null?e.v:x['x_'+e.k]).trim()})),ec=ext.some((e,i)=>e.v!==((r.ext[i]||{}).v||''));
 const nl=String(x.nl||'').replace(/\s+/g,' ').trim(),nv=String(x.nv||'').trim();
 if(nl||nv){if(!nl)return toast('כתבו שם לשדה הנוסף');ext=ext.concat([{k:newK(),lab:nl,v:nv}]);ec=true}
 if(!Object.keys(ch).length&&!ec)return toast('אין שינוי');
 const d={op:'fcSet',patch:true,ver:r.ver||0};if(Object.keys(ch).length)d.f=ch;if(ec)d.ext=ext;
 const b=fm.querySelector('button:last-of-type');if(b)b.disabled=true;await fcCall(d,'נשמר')};
ACT.secFcXDel=el=>{const r=FC.r,k=el.dataset.k;if(!r||!k)return;ask('למחוק את השדה הנוסף מהכרטיס?',()=>fcCall({op:'fcSet',patch:true,ver:r.ver||0,ext:(r.ext||[]).filter(e=>e.k!==k)},'נמחק'),'מחיקה')};
ACT.secFcBank=()=>dlg(`<h3>פרטי בנק</h3><p class="note">הפרטים מוצפנים בשרת ולא יוצגו שוב – רק 4 ספרות אחרונות. כל טופס יקבל אותם רק באישור שלכם.</p><form data-f="secFcBk"><label class="f"><span>שם / מספר הבנק</span><input name="bank" maxlength="40" required autocomplete="off" dir="auto" style="min-height:44px"></label><label class="f"><span>סניף</span><input name="br" maxlength="5" required inputmode="numeric" autocomplete="off" dir="ltr" style="min-height:44px"></label><label class="f"><span>מספר חשבון</span><input name="acct" maxlength="20" required inputmode="numeric" autocomplete="off" dir="ltr" style="min-height:44px"></label><label class="f"><span>שם בעל החשבון (לא חובה)</span><input name="nm" maxlength="60" autocomplete="off" dir="auto" style="min-height:44px"></label><div class="row" style="margin-top:8px"><button class="btn grow" style="min-height:44px">שמירה מוצפנת</button>${bt('closeDlg','ביטול','btn g grow')}</div></form>`);
FRM.secFcBk=async fm=>{const x=fd(fm),d={op:'fcBank',bank:String(x.bank||'').trim(),br:String(x.br||'').trim(),acct:String(x.acct||'').trim(),nm:String(x.nm||'').trim()};
 if(!/^\d{1,5}$/.test(d.br))return toast('סניף: ספרות בלבד');if(d.acct.replace(/\D/g,'').length<4)return toast('מספר חשבון: לפחות 4 ספרות');
 if(await fcCall(d,'נשמר מוצפן'))closeDlg()};
ACT.secFcBankDel=()=>ask('למחוק את פרטי הבנק מהכרטיס?',()=>fcCall({op:'fcBank',del:true},'נמחק'),'מחיקה');
/* 30.11.2026: חתימה באצבע – ציור על משטח ריק, נשמרת כ-PNG שקוף דרך אותה פעולה (fcSig) כמו העלאת קובץ */
const PAD={c:null,n:0};
ACT.secFcPad=()=>{dlg(`<h3>חתימה</h3><p class="note" style="margin:0 0 6px">חתמו באצבע בתוך המסגרת.</p><canvas id="secPadC" style="width:100%;height:200px;border:1px dashed var(--line);border-radius:10px;background:#fff;touch-action:none;display:block"></canvas><div class="row" style="margin-top:8px;gap:6px"><button type="button" class="btn grow" data-a="secPadOk" style="min-height:44px">שמירה</button><button type="button" class="btn g grow" data-a="secPadClr" style="min-height:44px">ניקוי</button><button type="button" class="btn g grow" data-a="closeDlg" style="min-height:44px">ביטול</button></div>`);
 setTimeout(()=>{const c=document.getElementById('secPadC');if(!c)return;const r=c.getBoundingClientRect(),k=Math.min(2,window.devicePixelRatio||1);c.width=Math.round(r.width*k);c.height=Math.round(r.height*k);
  const x=c.getContext('2d');x.scale(k,k);x.lineWidth=2.6;x.lineCap='round';x.lineJoin='round';x.strokeStyle='#10204a';PAD.c=c;PAD.n=0;let on=false;
  const pt=e=>{const b=c.getBoundingClientRect();return[e.clientX-b.left,e.clientY-b.top]};
  c.addEventListener('pointerdown',e=>{on=true;try{c.setPointerCapture(e.pointerId)}catch(_){}const[a,b]=pt(e);x.beginPath();x.moveTo(a,b);x.lineTo(a+.1,b+.1);x.stroke();PAD.n++;e.preventDefault()});
  c.addEventListener('pointermove',e=>{if(!on)return;const[a,b]=pt(e);x.lineTo(a,b);x.stroke();PAD.n++;e.preventDefault()});
  const up=()=>{on=false};c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up)},60)};
ACT.secPadClr=()=>{const c=PAD.c;if(!c)return;c.getContext('2d').clearRect(0,0,c.width,c.height);PAD.n=0};
ACT.secPadOk=()=>{const c=PAD.c;if(!c||PAD.n<3)return toast('עוד לא חתמתם');
 const W=c.width,H=c.height,d=c.getContext('2d').getImageData(0,0,W,H).data;let x0=W,y0=H,x1=-1,y1=-1;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(d[(y*W+x)*4+3]>8){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
 if(x1<0)return toast('עוד לא חתמתם');const p=8;x0=Math.max(0,x0-p);y0=Math.max(0,y0-p);x1=Math.min(W-1,x1+p);y1=Math.min(H-1,y1+p);
 const w=x1-x0+1,h=y1-y0+1,o=document.createElement('canvas');o.width=w;o.height=h;o.getContext('2d').drawImage(c,x0,y0,w,h,0,0,w,h);
 const du=o.toDataURL('image/png');if(du.length*.75>200*1024)return toast('החתימה גדולה מדי – נסו שוב');
 closeDlg();PAD.c=null;fcCall({op:'fcSig',png:du,w,h},'החתימה נשמרה')};
ACT.secFcSigDel=()=>ask('למחוק את החתימה מהכרטיס?',()=>fcCall({op:'fcSig',del:true},'נמחקה'),'מחיקה');
CHG.secFcSig=el=>{const file=el.files&&el.files[0];el.value='';if(!file)return;
 if(file.type!=='image/png')return toast('צריך קובץ PNG');if(file.size>200*1024)return toast('החתימה גדולה מדי (עד 200KB)');
 const rd=new FileReader();rd.onload=()=>{const du=String(rd.result||''),im=new Image();im.onload=()=>{const w=im.naturalWidth,h=im.naturalHeight;if(!w||!h||w>2000||h>2000)return toast('מידות החתימה: עד 2000 פיקסלים');
  fcCall({op:'fcSig',png:du,w,h},'החתימה נשמרה')};im.onerror=()=>toast('הקובץ אינו תמונה תקינה');im.src=du};rd.onerror=()=>toast('הקריאה נכשלה');rd.readAsDataURL(file)};

/* ---------------- (ב) לוח "מילוי הטופס" בכרטיס "תטפלי בזה" ---------------- */
const FS={};/* mailId -> {f, load, miss, off, vals, save, pv:[], pvv, busy, err} */
let FOFF=false;
const fs_=id=>FS[id]||(FS[id]={f:null,load:0,miss:0,vals:{},save:{},pv:null,pvv:0,busy:0});
const SRC={card:'מהכרטיס',qa:'התשובה שלך',biz:'פרטי העסק',know:'מידע על העסק',ai:'הצעה – לא ודאי',bank:'מהכרטיס (בנק)'};
const rep=id=>{try{window.__secTh&&window.__secTh.repaint(id)}catch(e){}};
async function fmLoad(id,force){const o=fs_(id);if(FOFF||o.load||(o.f&&!force))return;o.load=1;o.miss=0;
 try{const r=await fnCall('secMail',{op:'fGet',id});if(!r||!r.form)throw {reason:'bad-op'};o.f=r.form;o.err='';o.pv=null;o.pvv=0;
  if(r.form.pdf&&window.LP_PDF){const v=r.form.ver;window.LP_PDF.pages('data:application/pdf;base64,'+r.form.pdf,{max:6,scale:1.4,maxW:900}).then(p=>{if(o.f&&o.f.ver===v){o.pv=p.pages;o.pvv=p.total;rep(id)}}).catch(()=>{o.pv=[];rep(id)})}}
 catch(e){if(e&&e.reason==='bad-op'){FOFF=true}else if(e&&e.reason==='no-form'){o.miss=1}else o.err=msg(e)}
 finally{o.load=0;rep(id)}}
const askIds=f=>(f&&f.st==='ask'?(f.ask||[]):[]);
function fmBlock(th,id){if(FOFF||!(th.steps||[]).some(s=>s.k==='form'))return false;const o=FS[id];return !o||!o.f||o.f.st==='ask'||o.f.st==='sending'||o.f.st==='sent'||(o.f.askN||0)>0||(o.f.kind==='web'&&o.f.st!=='ready')}
function fieldV(f){if(f.sens==='bank')return f.ok?'יוכנס מהכרטיס (באישורך)':'לא ייכלל';if(f.sens==='sig'||f.t==='sig')return f.ok?'החתימה תתווסף':'ללא חתימה';if(f.t==='chk')return f.ok?(f.val?'מסומן':'לא מסומן'):'';return f.val||''}
function askH(f,o){const v=o.vals[f.id]!=null?o.vals[f.id]:'',sg=f.sug&&!v?`<button type="button" class="chip" data-a="secFmSug" data-id="${E(f.id)}" data-v="${E(f.sug)}" style="min-height:44px">הצעה: ${E(f.sug)}</button>`:'';
 let c;if(f.t==='chk')c=`<label class="chip" style="min-height:44px;display:flex;align-items:center;gap:6px"><input type="checkbox" data-q="${E(f.id)}"${v==='1'?' checked':''}> לסמן</label>`;
 else if((f.t==='rad'||f.t==='sel')&&(f.opts||[]).length)c=`<select class="secin" data-q="${E(f.id)}" style="min-height:44px"><option value="">(להשאיר ריק)</option>${f.opts.map(x=>`<option${x===v?' selected':''}>${E(x)}</option>`).join('')}</select>`;
 else c=`<input class="secin" data-q="${E(f.id)}" maxlength="500" dir="auto" value="${E(v)}" style="min-height:44px" aria-label="${E(f.lab)}">`;
 return `<div style="margin:8px 0"><label class="note" style="display:block;margin:0 0 2px;overflow-wrap:anywhere" dir="auto">${E(f.lab)}</label>${c}${sg}<label class="chip" style="min-height:44px;display:flex;align-items:center;gap:6px;margin-top:4px"><input type="checkbox" data-sv="${E(f.id)}"${o.save[f.id]?' checked':''}> לשמור בכרטיס פרטי העסק</label></div>`}
function fmH(id,th){if(FOFF||!(th.steps||[]).some(s=>s.k==='form'))return '';const o=fs_(id);
 if(!o.f){if(!o.load&&!o.err&&!o.miss)setTimeout(()=>fmLoad(id),0);
  if(o.miss)return `<div class="card" id="secFm" style="margin:8px 0"><b>מילוי הטופס</b><p class="note" style="margin:4px 0">הטופס עדיין בהכנה. אפשר לרענן בעוד רגע.</p>${bt('secFmRe','לרענן','btn g w')}</div>`;
  if(o.err)return `<div class="card" id="secFm" style="margin:8px 0"><b>מילוי הטופס</b><p class="note" style="margin:4px 0;color:var(--bad)">${E(o.err)}</p>${bt('secFmRe','לנסות שוב','btn g w')}</div>`;
  return `<div class="card" id="secFm" style="margin:8px 0"><b>מילוי הטופס</b><p class="note" style="margin:4px 0">טוען את הטופס…</p></div>`}
 if(o.f.kind==='web')return webH(id,o);
 const f=o.f,F=f.fields||[],A=askIds(f),idm=new Map(F.map(x=>[x.id,x])),has=f.has||{},ac=(f.ask||[]).map(i=>idm.get(i)).filter(Boolean);
 const hasSig=F.some(x=>x.sens==='sig'||x.t==='sig'),hasBank=F.some(x=>x.sens==='bank');
 const pv=o.pv===null?'<p class="note" style="margin:4px 0">טוען תצוגה מקדימה…</p>':o.pv.length?`<div id="secFmPv" style="max-height:55vh;overflow:auto;border:1px solid var(--line);border-radius:8px;margin:6px 0" tabindex="0" role="document" aria-label="תצוגה מקדימה של הטופס">${o.pv.map((u,i)=>`<img src="${u}" alt="עמוד ${i+1} מתוך ${o.pvv||o.pv.length}" style="display:block;width:100%;height:auto;${i?'border-top:1px solid var(--line)':''}">`).join('')}</div>${o.pvv>o.pv.length?`<p class="note" style="margin:2px 0">מוצגים ${o.pv.length} עמודים ראשונים מתוך ${o.pvv}</p>`:''}`:'<p class="note" style="margin:4px 0">התצוגה המקדימה אינה זמינה. הטופס יישלח כפי שהוא מופיע ברשימת השדות.</p>';
 const sh=F.length?`<details style="margin:6px 0"><summary style="min-height:44px;display:flex;align-items:center;cursor:pointer"><b>השדות (${F.length})</b></summary>${F.map(x=>`<div class="secli" style="display:block;overflow-wrap:anywhere"><p style="margin:0" dir="auto"><b>${E(x.lab)}</b>: <span dir="auto">${E(fieldV(x))||'<i class="note">ריק</i>'}</span></p>${x.from||x.sens?`<small class="note">${E(SRC[x.from]||x.from||'')}${x.ok?'':' · לא ודאי'}</small>`:''}</div>`).join('')}</details>`:'';
 const tg=(k,t,n,on,en)=>`<label class="chip" style="min-height:44px;display:flex;align-items:center;gap:6px;margin:4px 0;width:100%"><input type="checkbox" data-opt="${k}"${on?' checked':''}${en?'':' disabled'}> ${t}${en?'':` <small class="note">${n}</small>`}</label>`;
 const tgs=(hasSig?tg('sig','להוסיף חתימה לטופס הזה','אין חתימה בכרטיס פרטי העסק',f.sig,has.sig):'')+(hasBank?tg('bank','לכלול פרטי בנק בטופס הזה','אין פרטי בנק בכרטיס פרטי העסק',f.bank,has.bank):'');
 return `<div class="card" id="secFm" style="margin:8px 0"><b>מילוי הטופס</b> <small class="note" dir="auto" style="overflow-wrap:anywhere">${E(f.fn||'')}</small>
 ${f.st==='sent'?'<p class="note" style="margin:4px 0">✓ הטופס כבר נשלח.</p>':''}${pv}
 ${ac.length?`<div class="secin1" style="margin:6px 0" role="note"><b>❓ המזכירה צריכה כמה פרטים (${f.askN||ac.length})</b></div>${ac.map(x=>askH(x,o)).join('')}${bt('secFmAns',o.busy?'שומרת…':'שמירת התשובות','btn w',o.busy?' disabled':'')}<p class="note" style="margin:4px 0">שדה שנשאר ריק יישאר ריק בטופס.</p>`:'<p class="note" style="margin:6px 0">✓ כל השדות מולאו. אפשר לעבור על הרשימה ולאשר.</p>'}
 ${sh}${tgs?`<div style="margin:6px 0">${tgs}</div>`:''}</div>`}
/* ---------------- טופס באתר ---------------- */
const img=(b,alt)=>b?`<div style="max-height:55vh;overflow:auto;border:1px solid var(--line);border-radius:8px;margin:6px 0" tabindex="0" role="document" aria-label="${E(alt)}"><img src="data:image/jpeg;base64,${b}" alt="${E(alt)}" style="display:block;width:100%;height:auto"></div>`:'';
const ansT=f=>(f.fields||[]).map(x=>x.lab+': '+(x.sens==='bank'?'':(x.val||x.sug||''))).join('\n');
function webH(id,o){const f=o.f,w=f.web||{},F=f.fields||[],idm=new Map(F.map(x=>[x.id,x])),ac=(f.ask||[]).map(i=>idm.get(i)).filter(Boolean),has=f.has||{},hasBank=F.some(x=>x.sens==='bank');
 const host=`<bdi dir="ltr" style="overflow-wrap:anywhere">${E(w.host||'')}</bdi>`,busy=o.busy?' disabled':'';
 const go=(t)=>bt('secFwGo',o.busy?'המזכירה טוענת את הטופס…':t,'btn w',busy);
 let h=`<div class="card" id="secFm" style="margin:8px 0"><b>מילוי טופס באתר</b> <small class="note">${host}</small>`;
 if(f.st==='dom'){h+=`<p class="note" style="margin:6px 0">המזכירה תיכנס לאתר ${host}, תמלא את הטופס ותצלם אותו – <b>בלי לשלוח</b>. השליחה רק אחרי שתראו את הצילום ותאשרו.</p>
  <p class="note" style="margin:4px 0;overflow-wrap:anywhere" dir="ltr">${E(w.u||'')}</p>
  ${w.domOk?'<p class="note" style="margin:4px 0">✓ האתר כבר ברשימת האתרים המאושרים.</p>':`<label class="chip" style="min-height:44px;display:flex;align-items:center;gap:6px;margin:4px 0;width:100%"><input type="checkbox" id="secFwSave"> לאשר את האתר הזה גם לפעם הבאה</label>`}
  ${go(w.domOk?'לטעון את הטופס':'לאשר את האתר ולטעון את הטופס')}<p class="note" style="margin:4px 0">אתר שדורש סיסמה, "אני לא רובוט", תשלום או העלאת קובץ – המזכירה לא תמלא, ותכין לכם את התשובות להעתקה.</p></div>`;return h}
 if(f.st==='sent'){const r=w.res||{};h+=r.st==='unsure'?'<p class="secin1" style="margin:6px 0" role="alert">⚠ המזכירה לחצה "שליחה", אבל לא ראתה אישור ברור. בדקו באתר שהטופס התקבל.</p>':'<p class="note" style="margin:6px 0">✓ הטופס נשלח באתר.</p>';
  if(r.text)h+=`<p class="note" style="margin:4px 0;overflow-wrap:anywhere" dir="auto">${E(r.text)}</p>`;return h+img(w.rshot,'צילום העמוד אחרי השליחה')+'</div>'}
 if(w.maybe||f.st==='sending')h+='<p class="secin1" style="margin:6px 0" role="alert">⚠ ייתכן שהטופס כבר נשלח באתר. בדקו באתר עצמו – המזכירה לא תשלח שוב לבד.</p>';
 if(f.st==='no'){h+=`<p class="secin1" style="margin:6px 0" role="note">את הטופס הזה המזכירה לא שולחת לבד: ${E(w.whyT||'')}.</p><p class="note" style="margin:4px 0">התשובות מוכנות – אפשר להעתיק ולמלא באתר.</p>`;
  h+=`<div class="row" style="margin:6px 0">${bt('secFwCopy','העתקת התשובות','btn g grow')}${w.link?bt('secFwLink','פתיחת הטופס ממולא','btn g grow'):bt('secFwOpen','פתיחת האתר','btn g grow')}</div>`}
 else if(f.st==='fail'&&w.last)h+=`<p class="secin1" style="margin:6px 0" role="alert">הטופס לא נשלח: ${E(w.last)}. אפשר לטעון אותו מחדש.</p>`;
 if(f.st!=='no')h+=w.shot?`<p class="note" style="margin:6px 0 2px">כך ייראה הטופס באתר (עוד לא נשלח):</p>${img(w.shot,'צילום הטופס הממולא')}`:'';
 h+=ac.length?`<div class="secin1" style="margin:6px 0" role="note"><b>❓ המזכירה צריכה כמה פרטים (${f.askN||ac.length})</b></div>${ac.map(x=>askH(x,o)).join('')}${bt('secFmAns',o.busy?'שומרת…':'שמירת התשובות','btn w',busy)}<p class="note" style="margin:4px 0">שדה שנשאר ריק יישאר ריק בטופס.</p>`:(f.st==='ready'?'<p class="note" style="margin:6px 0">✓ כל השדות מולאו. עברו על הצילום והרשימה, ואז "לבצע" ישלח את הטופס באתר.</p>':'');
 h+=F.length?`<details style="margin:6px 0"><summary style="min-height:44px;display:flex;align-items:center;cursor:pointer"><b>השדות (${F.length})</b></summary>${F.map(x=>`<div class="secli" style="display:block;overflow-wrap:anywhere"><p style="margin:0" dir="auto"><b>${E(x.lab)}</b>: <span dir="auto">${E(fieldV(x))||'<i class="note">ריק</i>'}</span></p>${x.from||x.sens?`<small class="note">${E(SRC[x.from]||x.from||'')}${x.ok?'':' · לא ודאי'}</small>`:''}</div>`).join('')}</details>`:'';
 if(hasBank&&f.st!=='no')h+=`<label class="chip" style="min-height:44px;display:flex;align-items:center;gap:6px;margin:4px 0;width:100%"><input type="checkbox" data-opt="bank"${f.bank?' checked':''}${has.bank?'':' disabled'}> לכלול פרטי בנק בטופס הזה${has.bank?'':' <small class="note">אין פרטי בנק בכרטיס פרטי העסק</small>'}</label>`;
 if(['ready','ask','fail'].includes(f.st))h+=bt('secFwGo',o.busy?'המזכירה טוענת את הטופס…':'לטעון את הטופס מחדש','btn g w',busy);
 return h+'</div>'}
ACT.secFwGo=()=>{const id=mid(),o=id&&FS[id];if(!o||!o.f||o.busy)return;const c=document.getElementById('secFwSave');fmOp(id,{op:'fOpt',ver:o.f.ver||0,web:'go',save:!!(c&&c.checked)},'הטופס נטען')};
ACT.secFwCopy=()=>{const id=mid(),o=id&&FS[id];if(!o||!o.f)return;const t=ansT(o.f);(navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(t):Promise.reject()).then(()=>toast('התשובות הועתקו'),()=>toast('ההעתקה נכשלה'))};
ACT.secFwLink=()=>{const id=mid(),o=id&&FS[id],u=o&&o.f&&o.f.web&&o.f.web.link;if(u&&/^https:\/\//.test(u))window.open(u,'_system')};
ACT.secFwOpen=()=>{const id=mid(),o=id&&FS[id],u=o&&o.f&&o.f.web&&o.f.web.u;if(u&&/^https:\/\//.test(u))window.open(u,'_system')};
const grab=id=>{const o=fs_(id),b=document.getElementById('secFm');if(!b)return o;b.querySelectorAll('[data-q]').forEach(e=>{o.vals[e.dataset.q]=e.type==='checkbox'?(e.checked?'1':''):e.value.trim()});b.querySelectorAll('[data-sv]').forEach(e=>{o.save[e.dataset.sv]=e.checked});return o};
const mid=()=>{const b=document.getElementById('secThBox');return b&&b.dataset.id||''};
async function fmOp(id,d,ok){const o=fs_(id);if(o.busy)return;o.busy=1;rep(id);
 try{await fnCall('secMail',Object.assign({id},d));o.f=null;o.pv=null;o.vals={};o.save={};if(ok)toast(ok)}
 catch(e){if(e&&e.reason==='form-stale'){o.f=null}if(e&&e.reason==='bad-op')FOFF=true;toast(msg(e))}
 finally{o.busy=0;o.load=0;if(!FOFF)await fmLoad(id,true);rep(id)}}
ACT.secFmRe=()=>{const id=mid();if(!id)return;const o=fs_(id);o.f=null;o.err='';o.miss=0;fmLoad(id,true)};
ACT.secFmSug=el=>{const id=mid();if(!id)return;const o=grab(id);o.vals[el.dataset.id]=el.dataset.v;rep(id)};
ACT.secFmAns=()=>{const id=mid();if(!id)return;const o=grab(id),f=o.f;if(!f)return;const vals={},save=[];
 for(const x of (f.ask||[])){const v=o.vals[x]!=null?o.vals[x]:'';vals[x]=v;if(v&&o.save[x])save.push(x)}
 if(!Object.keys(vals).length)return;const d={op:'fSet',ver:f.ver,vals};if(save.length)d.save=save;fmOp(id,d,'התשובות נשמרו')};
/* מתגי חתימה/בנק: שולחים את שני המצבים הנוכחיים (השרת מחליף את שניהם) */
document.addEventListener('change',e=>{const c=e.target&&e.target.closest&&e.target.closest('#secFm [data-opt]');if(!c)return;const id=mid(),o=id&&FS[id];if(!o||!o.f)return;
 const b=document.getElementById('secFm'),v=k=>{const x=b.querySelector(`[data-opt="${k}"]`);return x?x.checked:o.f[k]===true};grab(id);
 fmOp(id,{op:'fOpt',ver:o.f.ver,sig:v('sig'),bank:v('bank')},'עודכן')});
/* thGo: גרסת הטופס שהמנהל ראה */
const fver=id=>{const o=FS[id];return o&&o.f?o.f.ver:0};
window.__secForm={cardH:fcCardH,panelH:fmH,block:fmBlock,fver,reload:id=>{const o=fs_(id);o.f=null;fmLoad(id,true)},isOff:()=>FOFF,_fc:FC,_fs:FS};
})();
