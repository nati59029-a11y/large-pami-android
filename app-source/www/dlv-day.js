/* DLV – משלוחים ואספקות (3.12.2026, פרק 7 באפיון). קובץ עצמאי, נטען אחרי ord-pick.js (שם מסך השליח הקיים V.dlv – "ממתין למשלוח" ו"הגיע").
   - כרטיס ההזמנה (V.oxOrd): קטע "משלוח" – סוג (שליח שלנו / איסוף עצמי / חברת שילוח), איש קשר, טלפון, תאריך, חלון שעות, עלות, הערות לשליח, אחראי ואזור.
     הכתובת – מהכתובת שכבר בהזמנה. עלות המשלוח נשמרת לתיעוד בלבד ולא נכנסת לסכום ההזמנה.
   - V.dlvDay (data-arg = תאריך): משלוחי היום לפי אזורים, סידור ידני (למעלה/למטה ← "שמירת הסדר"), הדפסה / PDF.
   - V.dlvO: פרטי משלוח – התקשרות, Waze / Google Maps בקישור, סטטוס משלוח, "נמסר" (מלא או חלקי לכל שורה) עם צילום או חתימה, "נכשל" / "נדחה" עם סיבה.
   - אזורים: מנהל, מתוך מסך היום.
   כל כתיבה וקריאה – דרך functions/dlv.js; ההרשאות נאכפות בשרת. סטטוס המשלוח נפרד מסטטוס ההזמנה. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const NB='_';
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const mgr=()=>isA()||!!(SY&&SY.sa);
const base=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders');
const ordOn=()=>base()&&wp('ord');
const crOn=()=>base()&&(mgr()||wp('dlv'));
const anyOn=()=>ordOn()||crOn();
const err=e=>toast(e&&e.message||'הפעולה נכשלה');
const rid=()=>{const a=new Uint8Array(12);crypto.getRandomValues(a);return 'r'+[...a].map(x=>x.toString(36).padStart(2,'0')).join('').slice(0,22)};
const n3=x=>Math.round(x*1000)/1000;
const tm=t=>{if(!t)return '';const d=new Date(t);return d.toLocaleDateString('he-IL',{day:'numeric',month:'numeric'})+' '+d.toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'})};
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'});
const dHe=d=>{const p=String(d||'').split('-');return p.length===3?`${+p[2]}.${+p[1]}.${p[0]}`:''};
const ST={wait:'ממתין לתיאום',ready:'מוכן',out:'יצא',way:'בדרך',done:'סופק',fail:'ניסיון מסירה נכשל',rej:'נדחה'};
const STT={wait:'',ready:' t3',out:' t3',way:' t3',done:'',fail:' t4',rej:' t4'};
const TP={our:'שליח שלנו',self:'איסוף עצמי',co:'חברת שילוח'};
const stH=x=>x.st==='done'&&x.pt?'סופק חלקית':ST[x.st]||x.st;
const win=x=>x.w1?(x.w1+(x.w2?'–'+x.w2:'')):'';
const D={d:'',L:null,z:[],busy:0,err:'',dirty:0,mgr:0,cr:0,ord:0,pf:{}};
const ordOf=id=>(window.__ox&&window.__ox.L||[]).find(o=>o.id===id);
async function load(d){D.d=d||D.d||today();D.busy=1;D.err='';try{const r=await fnCall('dlvDay',{d:D.d});D.L=r.L||[];D.z=r.z||[];D.mgr=!!r.mgr;D.cr=!!r.cr;D.ord=!!r.ord;D.dirty=0}catch(e){D.err=e&&e.message||'הטעינה נכשלה'}finally{D.busy=0;if(/^dlv/.test(cur().v))rerender()}}
const zN=id=>{const z=D.z.find(x=>x.id===id);return z?z.n:''};

/* ---------- מסך היום ---------- */
V.dlvDay=a=>{const T='משלוחים לפי יום';if(!anyOn())return{t:T,h:'<div class="empty">אין לך הרשאה למשלוחים</div>'};
 const d=typeof a==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(a)?a:(D.d||today());
 if(D.d!==d||(!D.L&&!D.busy&&!D.err)){D.L=null;load(d)}
 const top=`<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center"><input type="date" class="f grow" value="${esc(d)}" data-c="dlvDate" style="min-height:44px"><button type="button" class="btn g s" data-a="dlvDayGo" data-d="${esc(today())}">היום</button>${D.mgr?'<button type="button" class="btn g s" data-a="dlvZones">אזורים</button>':''}</div>`;
 if(!D.L)return{t:T,h:top+(D.err?`<div class="card"><p class="note">${esc(D.err)}</p></div>`:'<div class="empty">טוען…</div>')};
 const L=D.L;
 const card=(x,i,n)=>`<div class="card" style="margin:6px 0"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:4px"><button type="button" class="li" style="flex:1;min-width:60%;text-align:start;border:0;background:none;padding:0" data-a="go" data-v="dlvO" data-arg="${esc(x.id)}"><div class="m"><b>${i+1}. #${x.no} · ${esc(x.name)}</b><small>${esc(x.addr||'בלי כתובת')}${win(x)?' · '+esc(win(x)):''}</small></div></button><span class="tag${STT[x.st]||''}">${esc(stH(x))}</span></div>
  <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><small class="note">${esc(TP[x.tp]||'')}${x.rn?' · '+esc(x.rn):''}${x.it.length?' · '+x.it.length+' פריטים':''}</small><span class="grow"></span><button type="button" class="btn g s" data-a="dlvMv" data-i="${i}" data-k="-1" ${i===0?'disabled':''} aria-label="למעלה">▲</button><button type="button" class="btn g s" data-a="dlvMv" data-i="${i}" data-k="1" ${i===n-1?'disabled':''} aria-label="למטה">▼</button></div></div>`;
 let h='';const groups=[];
 D.z.forEach(z=>{const g=L.filter(x=>x.z===z.id);if(g.length)groups.push([z.n,g])});
 const nz=L.filter(x=>!x.z||!D.z.some(z=>z.id===x.z));if(nz.length)groups.push([D.z.length?'בלי אזור':'',nz]);
 h=groups.map(([n,g])=>(n?`<div class="mh"><span>${esc(n)}</span><span>${g.length}</span></div>`:'')+g.map(x=>card(x,L.indexOf(x),L.length)).join('')).join('');
 const foot=`<div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap">${D.dirty?'<button type="button" class="btn grow" data-a="dlvOrdSave">שמירת הסדר</button>':''}<button type="button" class="btn g grow" data-a="dlvPdf"${L.length?'':' disabled'}>PDF</button>${window.A4P?A4P.pb('dlvPdf',L.length?'':'disabled'):''}<button type="button" class="btn g grow" data-a="dlvDayRe">רענון</button></div>`;
 return{t:T,s:dHe(d)+' · '+L.length+' משלוחים',h:top+(L.length?h:'<div class="empty">אין משלוחים בתאריך הזה</div>')+foot}};
CHG.dlvDate=el=>{if(/^\d{4}-\d{2}-\d{2}$/.test(el.value)){D.L=null;D.d=el.value;load(el.value);rerender()}};
ACT.dlvDayGo=el=>{D.L=null;D.d=el.dataset.d;load(D.d);rerender()};
ACT.dlvDayRe=()=>{D.L=null;load(D.d);rerender()};
ACT.dlvMv=el=>{const i=+el.dataset.i,k=+el.dataset.k,L=D.L,j=i+k;if(!L||j<0||j>=L.length)return;
 /* בתוך האזור: מחליפים עם המשלוח הקרוב באותו אזור */const zi=L[i].z||'';let t=j;while(t>=0&&t<L.length&&(L[t].z||'')!==zi)t+=k;if(t<0||t>=L.length)t=j;
 [L[i],L[t]]=[L[t],L[i]];D.dirty=1;rerender()};
ACT.dlvOrdSave=async el=>{el.disabled=true;try{await fnCall('dlvOrd',{d:D.d,ids:D.L.map(x=>x.id)});D.dirty=0;toast('הסדר נשמר');rerender()}catch(e){el.disabled=false;err(e)}};
ACT.dlvZones=()=>{dlg(`<h3>אזורי משלוח</h3><p class="note">אזור בכל שורה. שינוי שם שומר על המשלוחים שכבר שויכו; אזור שנמחק מהרשימה – המשלוחים שלו יוצגו "בלי אזור".</p><textarea id="dlvZt" class="f w" rows="8" style="min-height:160px">${esc(D.z.map(z=>z.n).join('\n'))}</textarea><div class="row" style="margin-top:8px;gap:6px"><button type="button" class="btn grow" data-a="dlvZok">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div>`)};
ACT.dlvZok=async el=>{const t=document.getElementById('dlvZt');if(!t)return;const names=t.value.split('\n').map(s=>s.trim()).filter(Boolean);
 /* לפי הסדר: שורה N שומרת את המזהה של האזור ה-N הקיים (שינוי שם), שורות נוספות – אזור חדש */
 const z=names.map((n,i)=>Object.assign({n},D.z[i]?{id:D.z[i].id}:{}));
 el.disabled=true;try{const r=await fnCall('dlvCfg',{z});D.z=r.z||[];closeDlg();toast('נשמר');rerender()}catch(e){el.disabled=false;err(e)}};

/* ---------- הדפסה / PDF ---------- */
let H2P=null;
function loadH2P(){if(window.html2pdf)return Promise.resolve();if(H2P)return H2P;
 H2P=new Promise((ok,no)=>{const s=document.createElement('script');s.src='vendor/html2pdf/html2pdf.bundle.min.js';s.onload=()=>ok();s.onerror=()=>{H2P=null;s.remove();no(new Error('טעינת רכיב ה-PDF נכשלה'))};document.head.appendChild(s)});return H2P}
ACT.dlvPdf=async el=>{if(!D.L||!D.L.length||D.pdf)return;D.pdf=1;el.disabled=true;toast('מכין PDF…');let w;
 try{await loadH2P();w=document.createElement('div');w.dir='rtl';w.style.cssText='font-family:sans-serif;color:#000;background:#fff;padding:6px;font-size:12px';
  const td='border:1px solid #999;padding:4px;vertical-align:top';
  w.innerHTML=`<h2 style="margin:0 0 6px">משלוחים · ${esc(dHe(D.d))}</h2><table style="width:100%;border-collapse:collapse"><tr>${['#','הזמנה','לקוח','כתובת','טלפון','שעות','אזור','פריטים','הערות'].map(x=>`<th style="${td};background:#eee">${x}</th>`).join('')}</tr>${D.L.map((x,i)=>`<tr><td style="${td}">${i+1}</td><td style="${td}">${x.no}</td><td style="${td}">${esc(x.name)}${x.ct?'<br>'+esc(x.ct):''}</td><td style="${td}">${esc(x.addr)}</td><td style="${td}" dir="ltr">${esc(x.ph||x.phone)}</td><td style="${td}">${esc(win(x))}</td><td style="${td}">${esc(zN(x.z))}</td><td style="${td}">${x.it.map(t=>esc(t.n)+' × '+n3(t.q)).join('<br>')}</td><td style="${td}">${esc(x.nt)}</td></tr>`).join('')}</table>`;
  document.body.appendChild(w);
  const buf=await window.html2pdf().set({margin:8,html2canvas:{scale:2},jsPDF:{unit:'mm',format:'a4',orientation:'landscape'}}).from(w).outputPdf('arraybuffer');
  if(window.A4P&&A4P.take())await A4P.file('משלוחים-'+D.d+'.pdf',new Uint8Array(buf),'application/pdf');else if(typeof saveFile==='function')await saveFile('משלוחים-'+D.d+'.pdf',new Uint8Array(buf),'application/pdf');else toast('השמירה אינה זמינה')}
 catch(e){toast('יצירת ה-PDF נכשלה')}finally{if(w)w.remove();D.pdf=0;try{el.disabled=false}catch(e){}}};

/* ---------- משלוח אחד ---------- */
const navQ=a=>encodeURIComponent(a);
V.dlvO=id=>{const T='משלוח';if(!anyOn())return{t:T,h:'<div class="empty">אין לך הרשאה למשלוחים</div>'};
 const x=(D.L||[]).find(y=>y.id===id);if(!x){if(!D.L&&!D.busy)load(D.d);return{t:T,h:'<div class="empty">טוען…</div>'}}
 const ph=x.ph||x.phone,lk=(h,t)=>`<a class="btn g grow" style="display:flex;align-items:center;justify-content:center;text-decoration:none;min-height:44px" target="_blank" rel="noopener" href="${esc(h)}">${t}</a>`;
 const nav=x.addr?`<div class="row" style="gap:6px;margin-top:6px">${lk('https://waze.com/ul?q='+navQ(x.addr)+'&navigate=yes','Waze')}${lk('https://www.google.com/maps/dir/?api=1&destination='+navQ(x.addr),'Google Maps')}</div>`:'';
 const call=`<div class="row" style="gap:6px;margin-top:6px">${ph?lk('tel:'+ph,'התקשרות'+(x.ct?' ל'+esc(x.ct):'')):''}${x.phone&&x.ph&&x.phone!==x.ph?lk('tel:'+x.phone,'התקשרות ללקוח'):''}</div>`;
 const fin=x.st==='done'&&!x.pt;
 const sb=['ready','out','way'].filter(s=>s!==x.st).map(s=>`<button type="button" class="btn g grow" data-a="dlvSt" data-id="${esc(id)}" data-s="${s}">${ST[s]}</button>`).join('');
 const act=fin?'':`<div class="sec"><h3>סטטוס משלוח</h3><div class="row" style="gap:6px;flex-wrap:wrap">${sb}</div>${D.cr?`<button type="button" class="btn w" style="margin-top:8px" data-a="dlvDone" data-id="${esc(id)}">${x.pt?'מסירת היתרה':'נמסר'}</button>`:''}<div class="row" style="gap:6px;margin-top:6px"><button type="button" class="btn r grow" data-a="dlvFail" data-id="${esc(id)}" data-s="fail">ניסיון מסירה נכשל</button><button type="button" class="btn r grow" data-a="dlvFail" data-id="${esc(id)}" data-s="rej">הלקוח דחה</button></div></div>`;
 const pf=D.pf[id];
 const pfH=pf&&pf.L?pf.L.map(p=>`<div class="card" style="margin:6px 0"><small>${p.full?'מסירה':'מסירה חלקית'} · ${tm(p.at)}</small>${p.du?`<img src="${esc(p.du)}" alt="" style="max-width:100%;display:block;margin-top:6px;background:#fff">`:'<p class="note" style="margin:4px 0 0">בלי צילום / חתימה</p>'}</div>`).join('')||'<p class="note">אין מסירות</p>':'';
 return{t:'#'+x.no+' · '+x.name,s:stH(x),h:`<div class="card"><p style="margin:0"><b>${esc(x.addr||'בלי כתובת')}</b></p><p class="note" style="margin:4px 0 0">${esc(TP[x.tp]||'')}${x.co?' · '+esc(x.co):''}${win(x)?' · '+esc(win(x)):''}${zN(x.z)?' · '+esc(zN(x.z)):''}${x.rn?' · אחראי: '+esc(x.rn):''}</p>${x.nt?`<p style="margin:6px 0 0">הערות לשליח: ${esc(x.nt)}</p>`:''}${x.fw&&(x.st==='fail'||x.st==='rej')?`<p style="margin:6px 0 0"><b>${esc(ST[x.fw.st]||'')}</b>: ${esc(x.fw.why)}</p>`:''}${call}${nav}</div>
  <div class="sec"><h3>פריטים</h3>${x.it.map(t=>`<div class="note">${esc(t.n)} × ${n3(t.q)}${t.dq?` · סופק ${n3(t.dq)}`:''}</div>`).join('')}</div>${act}
  <div class="sec"><h3>אישורי מסירה</h3>${pf?pfH:`<button type="button" class="btn g w" data-a="dlvPfL" data-id="${esc(id)}">הצגת צילומים וחתימות</button>`}</div>`}};
async function reload1(){await load(D.d)}
ACT.dlvSt=async el=>{el.disabled=true;try{await fnCall('dlvSt',{id:el.dataset.id,st:el.dataset.s});toast('עודכן: '+ST[el.dataset.s]);await reload1()}catch(e){el.disabled=false;err(e)}};
ACT.dlvFail=el=>{const id=el.dataset.id,s=el.dataset.s;dlg(`<h3>${s==='rej'?'הלקוח דחה את המשלוח':'ניסיון מסירה נכשל'}</h3><p class="note">הסיבה תירשם ביומן ההזמנה, ותישלח התראה לאחראי ולמנהל.</p><textarea id="dlvWhy" class="f w" rows="3" maxlength="200" placeholder="סיבה"></textarea><div class="row" style="margin-top:8px;gap:6px"><button type="button" class="btn r grow" data-a="dlvFailOk" data-id="${esc(id)}" data-s="${s}">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div>`)};
ACT.dlvFailOk=async el=>{const t=document.getElementById('dlvWhy'),why=t?t.value.trim():'';if(!why)return toast('כתבו סיבה');el.disabled=true;try{await fnCall('dlvSt',{id:el.dataset.id,st:el.dataset.s,why});closeDlg();toast('נרשם');await reload1()}catch(e){el.disabled=false;err(e)}};
ACT.dlvPfL=async el=>{const id=el.dataset.id;el.disabled=true;try{D.pf[id]=await fnCall('dlvPf',{id});rerender()}catch(e){el.disabled=false;err(e)}};

/* מסירה: כמות לכל שורה (ברירת מחדל – כל מה שנשאר) + צילום או חתימה */
const M={id:'',img:'',t:''};
ACT.dlvDone=el=>{const x=(D.L||[]).find(y=>y.id===el.dataset.id);if(!x)return;M.id=x.id;M.img='';M.t='';M.rq=rid();
 dlg(`<h3>מסירה · #${x.no}</h3><p class="note">כמה נמסר בכל שורה. מה שלא נמסר נשאר שמור להזמנה.</p>${x.it.map((t,i)=>{const l=n3(t.q-(t.dq||0));return `<div class="row" style="gap:6px;align-items:center;margin:4px 0"><span class="grow">${esc(t.n)}<small class="note"> (נשאר ${l})</small></span><input type="number" inputmode="decimal" class="f" style="width:90px;min-height:44px" id="dlvQ${i}" value="${l}" min="0" max="${l}" step="any"></div>`}).join('')}
  <div class="sec"><h3>אישור מסירה (רשות)</h3><div class="row" style="gap:6px"><button type="button" class="btn g grow" data-a="dlvCam" style="min-height:44px">צילום</button><button type="button" class="btn g grow" data-a="dlvPad" style="min-height:44px">חתימת הלקוח</button></div><canvas id="dlvPadC" hidden style="width:100%;height:180px;border:1px dashed var(--line);border-radius:10px;background:#fff;touch-action:none;margin-top:6px"></canvas><p class="note" id="dlvPfN" style="margin:4px 0 0"></p></div>
  <div class="row" style="margin-top:8px;gap:6px"><button type="button" class="btn grow" data-a="dlvDoneOk">אישור מסירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div>`)};
ACT.dlvCam=()=>{let i=document.getElementById('dlvImgIn');if(!i){i=document.createElement('input');i.type='file';i.id='dlvImgIn';i.accept='image/*';i.setAttribute('capture','environment');i.hidden=true;i.dataset.c='dlvImgPick';document.body.append(i)}i.value='';i.click()};
CHG.dlvImgPick=el=>{const f=el.files&&el.files[0];if(!f)return;const r=new FileReader();r.onload=async()=>{let du=String(r.result||'');try{if(typeof ocrDown==='function')du=await ocrDown(du,1400)}catch(e){}if(!/^data:image\//.test(du))return toast('הקובץ אינו תמונה');M.img=du;M.t='img';const n=document.getElementById('dlvPfN');if(n)n.textContent='צולם ✓';const c=document.getElementById('dlvPadC');if(c)c.hidden=true};r.readAsDataURL(f)};
/* חתימה באצבע – אותה שיטה כמו חתימה בכרטיס פרטי העסק (sec-form.js) */
const PAD={c:null,n:0};
ACT.dlvPad=()=>{const c=document.getElementById('dlvPadC');if(!c)return;c.hidden=false;M.t='sig';M.img='';const n=document.getElementById('dlvPfN');if(n)n.textContent='חתמו בתוך המסגרת';
 const r=c.getBoundingClientRect(),k=Math.min(2,window.devicePixelRatio||1);c.width=Math.round(r.width*k);c.height=Math.round(r.height*k);
 const x=c.getContext('2d');x.scale(k,k);x.lineWidth=2.6;x.lineCap='round';x.lineJoin='round';x.strokeStyle='#10204a';PAD.c=c;PAD.n=0;let on=false;
 const pt=e=>{const b=c.getBoundingClientRect();return[e.clientX-b.left,e.clientY-b.top]};
 c.onpointerdown=e=>{on=true;try{c.setPointerCapture(e.pointerId)}catch(_){}const[a,b]=pt(e);x.beginPath();x.moveTo(a,b);x.lineTo(a+.1,b+.1);x.stroke();PAD.n++;e.preventDefault()};
 c.onpointermove=e=>{if(!on)return;const[a,b]=pt(e);x.lineTo(a,b);x.stroke();PAD.n++;e.preventDefault()};
 c.onpointerup=c.onpointercancel=()=>{on=false}};
ACT.dlvDoneOk=async el=>{const x=(D.L||[]).find(y=>y.id===M.id);if(!x)return;
 const l=[];for(let i=0;i<x.it.length;i++){const inp=document.getElementById('dlvQ'+i),v=+String(inp&&inp.value||'0').replace(',','.'),mx=n3(x.it[i].q-(x.it[i].dq||0));if(!isFinite(v)||v<0||v>mx+1e-9)return toast('כמות לא תקינה: '+x.it[i].n);l.push(n3(v))}
 if(!l.some(v=>v>0))return toast('לא סומנה כמות שנמסרה');
 if(M.t==='sig'){if(!PAD.c||PAD.n<3)return toast('עוד לא חתמו');M.img=PAD.c.toDataURL('image/png')}
 el.disabled=true;
 try{const r=await fnCall('dlvSt',{id:x.id,st:'done',reqId:M.rq,l});let im='';
  if(M.img){const CH=700000,np=Math.ceil(M.img.length/CH);if(np>4)im=' · הצילום גדול מדי ולא נשמר';else{try{for(let k=0;k<np;k++)await fnCall('dlvImg',{id:x.id,rq:r.rq||M.rq,t:M.t,k,np,data:M.img.slice(k*CH,(k+1)*CH)})}catch(e){im=' · שמירת האישור נכשלה'}}}
  closeDlg();delete D.pf[x.id];toast((r.pt?'נרשמה מסירה חלקית':'נרשם: סופק')+im);await reload1();if(window.__oxAfter&&ordOf(x.id))window.__oxAfter(x.id).catch(()=>{})}
 catch(e){el.disabled=false;err(e)}};

/* ---------- כרטיס ההזמנה: פרטי משלוח ---------- */
const STF={L:null,busy:0};
async function stfLoad(){if(STF.busy||STF.L)return;STF.busy=1;try{const j=await fsx('/staff?pageSize=300');STF.L=((j&&j.documents)||[]).map(d=>{const f=fvj({mapValue:d});return{uid:idOf(d),name:String(f.name||'').trim()||'עובד',on:f.active===true}}).filter(x=>x.on).sort((a,b)=>a.name.localeCompare(b.name,'he'))}catch(e){STF.L=[]}finally{STF.busy=0}}
async function zLoad(){if(D.zl)return;try{const r=await fnCall('dlvDay',{d:today()});D.z=r.z||[];D.zl=1}catch(e){}}
function dvSum(dv){if(!dv)return'';return `${esc(TP[dv.tp]||'')}${dv.d?' · '+esc(dHe(dv.d)):''}${dv.w1?' · '+esc(win(dv)):''}${dv.rn?' · '+esc(dv.rn):''} · <span class="tag${STT[dv.st]||''}">${esc(stH(dv))}</span>`}
{const f=V.oxOrd;if(f)V.oxOrd=id=>{const r=f(id);try{if(!r||!r.h||!ordOn())return r;const o=ordOf(id);if(!o||o.status==='cancel'&&!o.dv)return r;const dv=o.dv;
 const h=`<div class="card" style="margin:6px 0"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:4px"><b>משלוח</b>${dv?`<small>${dvSum(dv)}</small>`:'<small class="note">לא הוגדר</small>'}</div>${dv&&dv.fee?`<p class="note" style="margin:4px 0 0">עלות משלוח (לתיעוד): ${ils(dv.fee)}</p>`:''}<div class="row" style="gap:6px;margin-top:6px">${o.status!=='cancel'?`<button type="button" class="btn g grow" data-a="dlvEd" data-id="${esc(id)}">${dv?'עריכת פרטי משלוח':'הוספת פרטי משלוח'}</button>`:''}${dv&&dv.d?`<button type="button" class="btn g grow" data-a="dlvOpen" data-id="${esc(id)}" data-d="${esc(dv.d)}">למסך המשלוח</button>`:''}</div></div>`;
 const k='<div class="sec"><h3>פריטים</h3>';const at=r.h.indexOf(k);r.h=at>=0?r.h.slice(0,at)+h+r.h.slice(at):r.h+h}catch(e){}return r}}
ACT.dlvOpen=async el=>{D.d=el.dataset.d;D.L=null;await load(D.d);go('dlvO',el.dataset.id)};
ACT.dlvEd=async el=>{const o=ordOf(el.dataset.id);if(!o)return;el.disabled=true;await Promise.all([zLoad(),mgr()?stfLoad():null]);el.disabled=false;
 const v=o.dv||{},k=o.cust||{},sel=(n,opts,cv)=>`<select class="f w" name="${n}" style="min-height:44px">${opts.map(([a,b])=>`<option value="${esc(a)}"${a===(cv||'')?' selected':''}>${esc(b)}</option>`).join('')}</select>`;
 const ro=[['','(ללא)']];if(mgr())(STF.L||[]).forEach(s=>ro.push([s.uid,s.name]));else{ro.push([SY.uid,'אני']);}if(v.resp&&!ro.some(x=>x[0]===v.resp))ro.push([v.resp,v.rn||'אחראי']);
 const L=(t,h)=>`<label class="note" style="display:block;margin-top:6px">${t}</label>${h}`;
 const inp=(n,val,ty,ex)=>`<input class="f w" name="${n}" type="${ty||'text'}" value="${esc(val==null?'':val)}" style="min-height:44px"${ex||''}>`;
 dlg(`<h3>פרטי משלוח · #${o.no}</h3><form data-f="dlvEdF"><input type="hidden" name="id" value="${esc(o.id)}"><p class="note" style="margin:0">כתובת: ${esc((k.ship&&k.ship.addr)||k.addr||'לא הוזנה – מעדכנים בפרטי הלקוח בהזמנה')}</p>
  ${L('סוג משלוח',sel('tp',Object.entries(TP),v.tp||'our'))}${L('חברת שילוח (בחברת שילוח)',inp('co',v.co))}${L('איש קשר',inp('ct',v.ct))}${L('טלפון איש קשר',inp('ph',v.ph,'tel'))}
  ${L('תאריך מבוקש',inp('d',v.d||today(),'date'))}<div class="row" style="gap:6px"><span class="grow">${L('משעה',inp('w1',v.w1,'time'))}</span><span class="grow">${L('עד שעה',inp('w2',v.w2,'time'))}</span></div>
  ${L('עלות משלוח (לתיעוד, לא נכנסת לסכום ההזמנה)',inp('fee',v.fee,'number',' inputmode="decimal" min="0" step="any"'))}${L('הערות לשליח',`<textarea class="f w" name="nt" rows="2" maxlength="300">${esc(v.nt||'')}</textarea>`)}
  ${L('אחראי',sel('resp',ro,v.resp))}${L('אזור',sel('z',[['','(ללא)']].concat(D.z.map(z=>[z.id,z.n])),v.z))}
  <button class="btn w" style="margin-top:10px">שמירה</button></form>`)};
FRM.dlvEdF=async form=>{const g=n=>{const e=form.elements[n];return e?String(e.value||'').trim():''};const id=g('id');
 const dv={tp:g('tp')};for(const k of ['co','ct','ph','d','w1','w2','nt','resp','z'])if(g(k))dv[k]=g(k);if(dv.tp!=='co')delete dv.co;
 if(g('fee')){const f=+g('fee').replace(',','.');if(!isFinite(f)||f<0)return toast('עלות לא תקינה');dv.fee=f}
 const b=form.querySelector('button');if(b)b.disabled=true;
 try{await fnCall('dlvSave',{id,dv});closeDlg();toast('נשמר');if(window.__oxAfter)await window.__oxAfter(id);if(D.L&&dv.d===D.d)load(D.d)}catch(e){if(b)b.disabled=false;err(e)}};

/* ---------- כניסות ---------- */
const entry='<button type="button" class="btn g s w" style="margin-top:6px" data-a="go" data-v="dlvDay">משלוחים לפי יום</button>';
{const f=V.dlv;if(f)V.dlv=()=>{const r=f();try{if(r&&r.h&&anyOn()&&!r.h.includes('data-v="dlvDay"'))r.h=entry+r.h}catch(e){}return r}}
{const f=V.ox;if(f)V.ox=()=>{const r=f();try{if(r&&r.h&&ordOn()&&!r.h.includes('data-v="dlvDay"')){const k='<div class="chips scroll-x nw" role="group" aria-label="סינון לפי סטטוס"';r.h=r.h.includes(k)?r.h.replace(k,entry+k):r.h}}catch(e){}return r}}
})();
