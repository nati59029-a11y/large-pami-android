/* דוחות לרו"ח (שלב 4א, 20.12.2026; החלטות בעל המוצר 13, 24, 26–31). קובץ עצמאי, נטען אחרי index.html ואחרי acct-core.js (window.ACCTC).
   שלושה מסכים בקבוצה "כספים" ב"עוד" – רק למנהל העסק (ומנהל־על). עובד לא רואה אותם (וגם השרת דוחה אותו).
     V.acctPl  – רווח והפסד לתקופה (חודש / חודשיים / רבעון / שנה / טווח), מתג "לפי תאריך רישום / לפי תאריך תשלום", הוצאות קבועות שעוד לא אושרו – "צפוי".
     V.acctVat – סיכום מע"מ לתקופת הדיווח (חודשי / דו-חודשי מההגדרות), עוסק פטור – "אין דיווח מע"מ". הגדרות: תדירות, מעמד, שיעור, קטגוריות בלי מע"מ.
     V.acctPk  – חבילה לרו"ח: 6 סימונים, תקופה (ברירת מחדל – תקופת המע"מ האחרונה שהסתיימה), מייל הרו"ח, חיבור Gmail של העסק (שליחה בלבד),
                 "שלח לרו"ח" (אישור במסך: למי ומה) או "שתף מהטלפון" (קובץ zip). הקבצים נבנים בשרת (acctApi) מהגיבוי בענן של העסק – לפני כן מעדכנים את הגיבוי.
   החישוב במסך – מהנתונים במכשיר, באותה ליבה בדיוק כמו בשרת (acct-core.js). לא משנה רשומות ולא נוגע בדוחות הקיימים.
   משתמש ב: V, ACT, CHG, S, SY, fnCall, esc, toast, dlg, closeDlg, go, cur, rerender, isA, ils, mfmt, NOWM, dfmt, ico, uid, abkRun, abkGet, abkSig, MGK, catsOf. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined'||typeof window.ACCTC==='undefined')return;
const AC=window.ACCTC;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const on=()=>{try{return (typeof isA==='function'&&isA())||!!(SY&&SY.sa&&SY.bizId)}catch(e){return false}};
const nowM=()=>typeof NOWM==='function'?NOWM():new Date().toISOString().slice(0,7);
const mf=m=>typeof mfmt==='function'?mfmt(m):m;
const pf=p=>p?(p.from===p.to?mf(p.from):mf(p.from)+' – '+mf(p.to)):'';
const money=n=>typeof ils==='function'?ils(n):String(n);
const err=e=>toast(e&&e.message||'הפעולה נכשלה');
const big='style="min-height:48px"';
const UNVER='(לא מאומת – לבדוק מול רו"ח)';
const KINDS=[['m1','חודש'],['m2','חודשיים'],['q','רבעון'],['y','שנה'],['r','טווח']];
const X={cfg:null,gm:null,configured:false,clock:false,log:[],ld:0,err:'',at:0,
 pl:{kind:'m1',p:AC.per('m1',nowM()),mode:'reg'},vat:{p:null},pk:{p:null,inc:new Set(AC.KEYS),busy:0}};
const rr=v=>{try{if(String(cur().v).startsWith(v)&&!document.querySelector('#dlg[open]'))rerender()}catch(e){}};
async function load(force){if(X.ld||(!force&&((X.cfg&&Date.now()-X.at<5*60e3)||(X.err&&Date.now()-X.errAt<60e3))))return;X.ld=1;
 try{const r=await fnCall('acctApi',{op:'status'});X.cfg=r.cfg;X.gm=r.gm;X.configured=!!r.configured;X.clock=!!r.clock;X.log=r.log||[];X.err='';X.at=Date.now()}
 catch(e){X.err=e&&e.message||'הטעינה נכשלה';X.errAt=Date.now()}finally{X.ld=0;['acctVat','acctPk'].forEach(rr)}}
const cfg=()=>X.cfg||{freq:'m1',st:'murshe',patur:false,mail:'',rate:AC.VAT0,nv:[],nvInc:false,src:{}};
const lastV=()=>AC.lastVat(cfg().freq,nowM());

/* ---------- בורר תקופה ---------- */
function perBar(st,key,opt){const k=st.kind||'m1',p=st.p;
 const chips=opt&&opt.kinds===false?'':`<div class="chips" style="margin-bottom:8px">${KINDS.map(([v,n])=>`<button class="chip ${k===v?'on':''}" data-a="acctK" data-k="${key}" data-v="${v}" aria-pressed="${k===v}">${n}</button>`).join('')}</div>`;
 const nav=k==='r'?`<div class="row" style="gap:8px"><label class="f grow" style="margin:0"><span>מחודש</span><input type="month" value="${p.from}" data-c="acctR" data-k="${key}" data-s="from"></label><label class="f grow" style="margin:0"><span>עד חודש</span><input type="month" value="${p.to}" data-c="acctR" data-k="${key}" data-s="to"></label></div><p class="note">עד 12 חודשים.</p>`
  :`<div class="row" style="justify-content:space-between;flex-wrap:nowrap;gap:6px"><button class="ib" style="flex:none" data-a="acctNav" data-k="${key}" data-d="-1" aria-label="תקופה קודמת">${ico('chev')}</button><b style="font-size:1rem;flex:1;min-width:0;text-align:center">${esc(pf(p))}</b><button class="ib" style="transform:scaleX(-1);flex:none" data-a="acctNav" data-k="${key}" data-d="1" aria-label="תקופה הבאה">${ico('chev')}</button></div>`;
 return `<div class="card">${chips}${nav}</div>`}
const stOf=key=>key==='pl'?X.pl:key==='vat'?X.vat:X.pk;
ACT.acctK=el=>{const st=stOf(el.dataset.k),v=el.dataset.v;st.kind=v;if(v!=='r')st.p=AC.per(v,st.p.to);rerender()};
ACT.acctNav=el=>{const st=stOf(el.dataset.k);const k=st.kind||cfg().freq;st.p=AC.shift(k==='r'?'m1':k,st.p,+el.dataset.d);rerender()};
CHG.acctR=el=>{const st=stOf(el.dataset.k),v=el.value;if(!AC.okM(v))return;const p=Object.assign({},st.p,{[el.dataset.s]:v});if(p.from>p.to){if(el.dataset.s==='from')p.to=p.from;else p.from=p.to}if(AC.months(p.from,p.to).length>12||AC.addM(p.from,11)<p.to){toast('טווח של עד 12 חודשים');p.to=AC.addM(p.from,11)}st.p=p;rerender()};

/* ---------- רווח והפסד ---------- */
const row=(l,v,cls,sm)=>`<tr><td>${esc(l)}${sm?`<br><small class="note" style="margin:0">${esc(sm)}</small>`:''}</td><td class="n ${cls||''}">${money(v)}</td></tr>`;
V.acctPl=()=>{if(!on())return{t:'רווח והפסד',h:'<div class="empty">המסך הזה למנהל בלבד</div>'};
 const st=X.pl,R=AC.pl(S,{from:st.p.from,to:st.p.to,mode:st.mode});
 const mode=`<div class="card"><div class="chips"><button class="chip ${st.mode==='reg'?'on':''}" data-a="acctMode" data-v="reg" aria-pressed="${st.mode==='reg'}">לפי תאריך רישום</button><button class="chip ${st.mode==='pay'?'on':''}" data-a="acctMode" data-v="pay" aria-pressed="${st.mode==='pay'}">לפי תאריך תשלום</button></div>${st.mode==='pay'?'<p class="note">חשבוניות ספק והוצאות קבועות – לפי מתי ששולמו (חשבונית שלא שולמה לא נספרת). הכנסות, משכורות ושאר התנועות – לפי תאריך הרישום.</p>':'<p class="note">כל תנועה לפי התאריך שנרשם בה – כמו בהשוואות.</p>'}</div>`;
 let h='<div class="dsduo">'+perBar(st,'pl')+mode+'</div>';
 h+=`<div class="hero hk" style="--hk:${R.profit>=0?'var(--inc)':'var(--exp)'}"><small>רווח בפועל · ${esc(pf(st.p))}</small><div class="big">${money(R.profit)}</div><small>${R.fix.tot?'כולל הוצאות קבועות צפויות: <b>'+money(R.profitExp)+'</b>':'אין הוצאות קבועות שממתינות'}</small></div>`;
 const kk=(l,v)=>`<div class="k"><small>${l}</small><b>${money(v)}</b></div>`;
 h+=`<div class="kg">${kk('הכנסות',R.inc.tot)}${kk('הוצאות',R.exp.tot)}${kk('משכורות',R.sal.tot)}${kk('צפוי (קבועות)',R.fix.tot)}</div>`;
 h+=`<div class="sec"><h3>הכנסות</h3></div><div class="tw"><table><tbody>${R.inc.cats.map(c=>row(c.name,c.amt)).join('')||'<tr><td colspan="2" class="empty">אין הכנסות בתקופה</td></tr>'}</tbody><tfoot><tr><td>סה״כ הכנסות</td><td class="n">${money(R.inc.tot)}</td></tr></tfoot></table></div>`;
 h+=`<div class="sec"><h3>הוצאות לפי קטגוריה</h3></div><div class="tw"><table><tbody>${R.exp.cats.map(c=>row(c.name,c.amt)).join('')||'<tr><td colspan="2" class="empty">אין הוצאות בתקופה</td></tr>'}</tbody><tfoot><tr><td>סה״כ הוצאות</td><td class="n">${money(R.exp.tot)}</td></tr></tfoot></table></div>`;
 h+=`<div class="sec"><h3>משכורות</h3></div><div class="tw"><table><tbody>${row('משכורות ('+R.sal.n+' תנועות)',R.sal.tot)}</tbody></table></div>`;
 h+=`<div class="sec"><h3>הוצאות קבועות שעוד לא אושרו <span class="tag t1">צפוי</span></h3></div><div class="tw"><table><tbody>${R.fix.items.map(f=>row(f.name,f.amt,'',mf(f.m)+' · צפוי')).join('')||'<tr><td colspan="2" class="empty">אין</td></tr>'}</tbody><tfoot><tr><td>סה״כ צפוי</td><td class="n">${money(R.fix.tot)}</td></tr></tfoot></table></div>`;
 h+=`<div class="tw"><table><tbody>${row('רווח בפועל (הכנסות פחות הוצאות ומשכורות)',R.profit,R.profit>=0?'pos':'neg')}${row('רווח כולל צפוי (אחרי ההוצאות הקבועות שעוד לא אושרו)',R.profitExp,R.profitExp>=0?'pos':'neg')}</tbody></table></div>`;
 h+='<p class="note">בלי הפקדות לבנק'+(S.ownExp===false?' ובלי משיכות בעלים':'')+'. זיכויים נספרים כסכום שלילי. הדוח מחושב מהנתונים שבמכשיר.</p>';
 return{t:'רווח והפסד',s:pf(st.p),h}};
ACT.acctMode=el=>{X.pl.mode=el.dataset.v==='pay'?'pay':'reg';rerender()};

/* ---------- סיכום מע"מ ---------- */
V.acctVat=()=>{if(!on())return{t:'סיכום מע"מ',h:'<div class="empty">המסך הזה למנהל בלבד</div>'};
 load();const c=cfg(),st=X.vat;if(!st.p||st.f!==c.freq){st.p=lastV();st.f=c.freq}st.kind=c.freq;
 let h=X.err&&!X.cfg?`<div class="card"><p class="note">לא נטענו הגדרות המע"מ מהשרת (${esc(X.err)}). מוצג לפי ברירת המחדל: חודשי, ${AC.VAT0}%.</p><button class="btn g" data-a="acctLoad">נסו שוב</button></div>`:(!X.cfg?'<p class="note">טוען הגדרות…</p>':'');
 h+=perBar(st,'vat',{kinds:false});
 if(c.patur){h+='<div class="card"><h3>עוסק פטור, אין דיווח מע"מ</h3><p class="note">אפשר לשנות בהגדרות למטה.</p></div>'}
 else{const R=AC.vat(S,{from:st.p.from,to:st.p.to,rate:c.rate,nv:c.nv});
  h+=`<div class="hero hk" style="--hk:${R.due>=0?'var(--exp)':'var(--inc)'}"><small>${R.due>=0?'לתשלום':'להחזר'} · ${esc(pf(st.p))}</small><div class="big">${money(Math.abs(R.due))}</div><small>${UNVER}</small></div>`;
  h+=`<div class="tw"><table><tbody>${row('הכנסות (כולל מע"מ)',R.incBase,'',R.nInc+' תנועות')}${row('מע"מ עסקאות',R.out)}${row('הוצאות (כולל מע"מ)',R.expBase,'',R.nExp+' תנועות, בלי משכורות, הפקדות ומשיכות בעלים')}${row('מע"מ תשומות',R.inp)}${row(R.due>=0?'לתשלום':'להחזר',Math.abs(R.due),R.due>=0?'neg':'pos')}</tbody></table></div>`;
  h+=`<p class="note">המע"מ מחושב מהסכום הכולל לפי ${R.rate}% – ברשומות אין שדה מע"מ נפרד ${UNVER}. לפי תאריך הרישום (תאריך החשבונית).</p>`;
  if(R.ex.noInvN)h+=`<p class="note">${R.ex.noInvN} הוצאות בלי חשבונית מס (תעודת משלוח, "שולם בלי חשבונית", "ממתין לחשבונית") בסך ${money(R.ex.noInv)} – לא נספרו בתשומות.</p>`;
  if(R.ex.lcN)h+=`<p class="note">${R.ex.lcN} החזרי הלוואה וחיובי כרטיס אשראי בסך ${money(R.ex.lc)} – לא נספרו בתשומות (אין עליהם חשבונית מס).</p>`;
  if(R.ex.nvInc||R.ex.nvExp)h+=`<p class="note">בלי מע"מ (קטגוריות שסומנו): הכנסות ${money(R.ex.nvInc)}, הוצאות ${money(R.ex.nvExp)}.</p>`;
  if(c.nvInc)h+=`<p class="note">בשאלון סומן שיש הכנסות בלי מע"מ (ייצוא וכו'). באפליקציה אין שדה כזה ברשומה – סמנו למטה קטגוריות הכנסה בלי מע"מ ${UNVER}.</p>`}
 h+=vatCfg();
 return{t:'סיכום מע"מ',s:c.patur?'עוסק פטור':(c.freq==='m2'?'דו-חודשי':'חודשי'),h}};
function vatCfg(){const c=cfg(),src=k=>c.src&&c.src[k]==='onb'?' <small class="note" style="margin:0">(מהשאלון)</small>':'';
 const cats=(typeof catsOf==='function'?[...catsOf('inc'),...catsOf('exp')]:[]).filter(x=>x&&x.id!=='e_dep'&&x.id!=='e_own'&&x.beh!=='emp');
 return `<div class="card"><h3>הגדרות מע"מ</h3>
 <p class="note" style="margin:6px 0">תדירות דיווח${src('freq')}</p><div class="chips"><button class="chip ${c.freq==='m1'?'on':''}" data-a="acctSet" data-k="freq" data-v="m1">חודשי</button><button class="chip ${c.freq==='m2'?'on':''}" data-a="acctSet" data-k="freq" data-v="m2">דו-חודשי</button></div>
 <p class="note" style="margin:6px 0">מעמד${src('st')}</p><div class="chips"><button class="chip ${!c.patur?'on':''}" data-a="acctSet" data-k="st" data-v="murshe">עוסק מורשה / חברה</button><button class="chip ${c.patur?'on':''}" data-a="acctSet" data-k="st" data-v="patur">עוסק פטור</button></div>
 <label class="f"><span>שיעור מע"מ (%)</span><input type="number" inputmode="decimal" min="0" max="100" step="0.5" value="${c.rate}" data-c="acctRate"></label>
 ${c.patur?'':`<details><summary>קטגוריות בלי מע"מ (${c.nv.length})</summary><p class="note">למשל ארנונה, ביטוח, עמלות בנק, ספק פטור, הכנסה מייצוא. מה שמסומן לא נכנס לחישוב המע"מ.</p>${cats.map(x=>`<label class="row" style="gap:8px;padding:6px 0"><input type="checkbox" data-c="acctNv" data-id="${esc(x.id)}"${c.nv.includes(x.id)?' checked':''}><span>${esc(x.name)} <small class="note" style="margin:0">${x.kind==='inc'?'הכנסה':'הוצאה'}</small></span></label>`).join('')}</details>`}</div>`}
async function setCfg(d){if(!X.cfg){toast('ההגדרות עוד לא נטענו');return}try{const r=await fnCall('acctApi',Object.assign({op:'setCfg'},d));X.cfg=r.cfg;X.gm=r.gm;X.log=r.log||X.log;X.at=Date.now();toast('✓ נשמר');rerender()}catch(e){err(e)}}
ACT.acctSet=el=>setCfg({[el.dataset.k]:el.dataset.v});
CHG.acctRate=el=>{const v=+el.value;if(!(v>=0&&v<=100))return toast('שיעור לא תקין');setCfg({rate:v})};
CHG.acctNv=el=>{const s=new Set(cfg().nv);if(el.checked)s.add(el.dataset.id);else s.delete(el.dataset.id);setCfg({nv:[...s]})};
ACT.acctLoad=()=>{X.at=0;load(true)};

/* ---------- חבילה לרו"ח ---------- */
const SZ=n=>n>=1048576?(Math.round(n/104857.6)/10)+'MB':Math.max(1,Math.round(n/1024))+'KB';
V.acctPk=()=>{if(!on())return{t:'חבילה לרו"ח',h:'<div class="empty">המסך הזה למנהל בלבד</div>'};
 load();const c=cfg(),st=X.pk;if(!st.p||st.f!==c.freq){st.p=lastV();st.f=c.freq;st.kind=c.freq}
 let h=X.err&&!X.cfg?`<div class="card"><p class="note">${esc(X.err)}</p><button class="btn g" data-a="acctLoad">נסו שוב</button></div>`:(!X.cfg?'<p class="note">טוען…</p>':'');
 h+=perBar(st,'pk');
 h+=`<div class="card"><h3>מה לכלול</h3>${AC.KEYS.map(k=>`<label class="row" style="gap:8px;padding:8px 0;min-height:44px"><input type="checkbox" data-c="acctInc" data-k="${k}"${st.inc.has(k)?' checked':''}><span>${esc(AC.KEY_HE[k])}${k==='pay'&&X.clock?' <small class="note" style="margin:0">כולל דוח שעון הנוכחות</small>':''}</span></label>`).join('')}
  <p class="note">רווח והפסד בחבילה – ${X.pl.mode==='pay'?'לפי תאריך תשלום':'לפי תאריך רישום'} (כמו במסך רווח והפסד).</p></div>`;
 h+=`<div class="card"><h3>הרו"ח</h3><label class="f"><span>מייל הרו"ח${c.src&&c.src.mail==='onb'?' (מהשאלון)':''}</span><input type="email" dir="ltr" inputmode="email" autocomplete="off" value="${esc(c.mail||'')}" data-c="acctMail" placeholder="name@example.com"></label>
  <p class="note" style="margin:6px 0">שליחה מהמייל של העסק: ${X.gm?(X.gm.st==='ok'?'<b dir="ltr">'+esc(X.gm.addr)+'</b> <span class="tag t3">מחובר</span>':'<b dir="ltr">'+esc(X.gm.addr)+'</b> <span class="tag t1">החיבור פג</span>'):'<span class="tag t2">Gmail לא מחובר</span>'}</p>
  ${X.configured?`<div class="row" style="gap:8px">${!X.gm||X.gm.st!=='ok'?`<button class="btn g grow" ${big} data-a="acctGm">${X.gm?'חבר מחדש':'חבר Gmail של העסק'}</button>`:''}${X.gm?`<button class="btn g grow" ${big} data-a="acctGmOff">נתק</button>`:''}</div><p class="note">Gmail משמש רק לשליחת החבילה (לא קריאת מיילים). עד שמתחבר – "שתף מהטלפון".</p>`:'<p class="note">חיבור Gmail עוד לא הוגדר בשרת. אפשר לשתף את הקובץ מהטלפון.</p>'}</div>`;
 const can=X.gm&&X.gm.st==='ok'&&c.mail;
 h+=`<div class="row" style="gap:8px;margin:12px 0">${can?`<button class="btn grow" ${big} data-a="acctGo" data-v="mail"${st.busy?' disabled':''}>שלח לרו"ח</button>`:''}<button class="btn ${can?'g ':''}grow" ${big} data-a="acctGo" data-v="share"${st.busy?' disabled':''}>שתף מהטלפון</button></div>`;
 if(st.busy)h+=`<p class="note">${esc(st.msg||'מכין…')}</p>`;
 h+='<p class="note">הקבצים נבנים בשרת מהגיבוי בענן של העסק. לפני כן האפליקציה מעדכנת את הגיבוי.</p>';
 const L=(X.log||[]).filter(x=>x.kind==='send'||x.kind==='share');
 if(L.length)h+=`<div class="sec"><h3>שליחות אחרונות</h3></div>${L.map(x=>`<div class="li"><div class="m"><b>${x.kind==='send'?'נשלח ל-<span dir="ltr">'+esc(x.to)+'</span>':'שותף מהטלפון'}</b><small>${esc(new Date(x.at).toLocaleString('he-IL'))} · ${esc(pf({from:x.from,to:x.toM}))} · ${x.parts||1} קבצים · ${SZ(x.size||0)}</small></div>${x.ok?'<span class="tag t3">בוצע</span>':'<span class="tag t1">נכשל</span>'}</div>`).join('')}`;
 return{t:'חבילה לרו"ח',s:pf(st.p),h}};
CHG.acctInc=el=>{const s=X.pk.inc;if(el.checked)s.add(el.dataset.k);else s.delete(el.dataset.k);rerender()};
CHG.acctMail=el=>{const v=String(el.value||'').trim();if(v===cfg().mail)return;if(v&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))return toast('כתובת מייל לא תקינה');setCfg({mail:v})};
const openExt=u=>{try{const C=window.Capacitor;if(C&&C.isNativePlatform&&C.isNativePlatform())window.open(u,'_system');else window.open(u,'_blank','noopener')}catch(e){location.href=u}};
ACT.acctGm=async()=>{try{const r=await fnCall('acctApi',{op:'gmConnect'});openExt(r.url);dlg('<h3>חיבור Gmail</h3><p>אחרי האישור בדפדפן חוזרים לכאן ולוחצים "בדוק חיבור".</p><div class="row"><button class="btn grow" data-a="acctGmChk">בדוק חיבור</button><button class="btn g grow" data-a="closeDlg">סגור</button></div>')}catch(e){err(e)}};
ACT.acctGmChk=async()=>{closeDlg();X.at=0;await load(true);toast(X.gm&&X.gm.st==='ok'?'✓ Gmail מחובר':'Gmail עדיין לא מחובר');rerender()};
ACT.acctGmOff=()=>ask('לנתק את Gmail מהחבילה לרו"ח?',async()=>{try{await fnCall('acctApi',{op:'gmOff'});X.at=0;await load(true);toast('נותק');rerender()}catch(e){err(e)}},'כן, לנתק');
const spec=()=>({from:X.pk.p.from,to:X.pk.p.to,inc:AC.KEYS.filter(k=>X.pk.inc.has(k)),mode:X.pl.mode});
const busy=(m)=>{X.pk.busy=m?1:0;X.pk.msg=m||'';rr('acctPk')};
/* הגיבוי בענן – מעדכנים לפני הבנייה (אם לא עודכן ב-10 הדקות האחרונות) */
/* שלב 5א (איחוד הגיבויים): הגיבוי בענן = הקובץ המוצפן (abkRun). השרת בונה את החבילה מהקובץ המוצפן החדש ביותר של העסק */
async function fresh(){const lb=typeof abkGet==='function'?abkGet().last:'',t=Date.parse(lb||'');if(Number.isFinite(t)&&Date.now()-t<10*60e3&&(typeof abkSig!=='function'||abkGet().sig===abkSig()))return true;
 if(typeof abkRun!=='function')return true;busy('מעדכן את הגיבוי בענן…');const ok=await abkRun('acct');return ok||new Promise(res=>{busy('');ask('עדכון הגיבוי בענן נכשל. להמשיך עם הגיבוי הקודם'+(lb?' (מ-'+new Date(lb).toLocaleString('he-IL')+')':'')+'?',()=>res(true),'כן, להמשיך');const d=document.getElementById('dlg');if(d)d.addEventListener('close',()=>setTimeout(()=>res(false),0),{once:true})})}
ACT.acctGo=async el=>{const via=el.dataset.v==='mail'?'mail':'share',sp=spec();if(!sp.inc.length)return toast('סמנו לפחות פריט אחד');if(X.pk.busy)return;
 try{if(!(await fresh()))return busy('');busy('מכין את החבילה…');const r=await fnCall('acctApi',Object.assign({op:'build',via},sp));busy('');const m=r.man;
  const what=`<p class="note" style="margin:6px 0">תקופה: <b>${esc(pf({from:m.from,to:m.toM}))}</b><br>כולל: ${esc(m.inc.map(k=>AC.KEY_HE[k]).join(', '))}<br>${m.reports} דוחות ו-${m.files} קבצים · ${SZ(m.size)}${m.parts>1?' · '+m.parts+' חלקים':''}<br>לפי הגיבוי בענן מ-${esc(m.bkAt?new Date(m.bkAt).toLocaleString('he-IL'):'—')}${m.missing?'<br>'+m.missing+' קבצים לא נמצאו בגיבוי ולא ייכללו':''}</p>`;
  if(via==='mail')dlg(`<h3>לשלוח לרו"ח?</h3><p>אל: <b dir="ltr">${esc(m.mail)}</b><br>מאת: <b dir="ltr">${esc(r.gm?r.gm.addr:'')}</b></p>${what}<div class="row"><button class="btn grow" ${big} data-a="acctSend">כן, לשלוח</button><button class="btn g grow" ${big} data-a="closeDlg">ביטול</button></div>`);
  else dlg(`<h3>שיתוף החבילה</h3>${what}${Array.from({length:m.parts},(_,i)=>`<button class="btn w" ${big} style="margin-top:8px" data-a="acctShare" data-i="${i}">${m.parts>1?'שתף חלק '+(i+1)+' מתוך '+m.parts:'שתף קובץ zip'}</button>`).join('')}<button class="btn g w" style="margin-top:8px" data-a="closeDlg">סגור</button>`);
 }catch(e){busy('');err(e)}};
ACT.acctSend=async()=>{closeDlg();busy('שולח…');try{const r=await fnCall('acctApi',Object.assign({op:'send',reqId:'a'+uid()+Date.now().toString(36)},spec()));busy('');toast(r.dup?'כבר נשלח':'✓ נשלח ל-'+r.to+(r.sent>1?' ('+r.sent+' מיילים)':''));X.at=0;load(true)}catch(e){busy('');err(e)}};
async function shareB64(name,b64){const C=window.Capacitor;
 if(C&&C.isNativePlatform&&C.isNativePlatform()){const f=await C.Plugins.Filesystem.writeFile({path:name,data:b64,directory:'CACHE'});await C.Plugins.Share.share({title:name,url:f.uri,dialogTitle:'שיתוף החבילה לרו"ח'});return}
 const bin=atob(b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);const file=new File([u],name,{type:'application/zip'});
 if(navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:name});return}
 const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=name;document.body.append(a);a.click();setTimeout(()=>{a.remove();URL.revokeObjectURL(a.href)},1500)}
ACT.acctShare=async el=>{const i=+el.dataset.i||0;el.disabled=true;const t=el.textContent;el.textContent='מכין…';
 try{const r=await fnCall('acctApi',Object.assign({op:'part',i},spec()));await shareB64(r.name,r.b64);el.textContent='✓ '+t}catch(e){el.disabled=false;el.textContent=t;if(!/cancel/i.test(String(e&&e.message)))err(e)}};

/* ---------- כניסה מ"עוד" (קבוצת "כספים") ---------- */
try{if(typeof MGK==='object'&&MGK){MGK.acctPl='fin';MGK.acctVat='fin';MGK.acctPk='fin'}}catch(e){}
const opt=(v,t,sm)=>`<button class="opt" data-a="go" data-v="${v}"><span>${t}<small>${sm}</small></span>${ico('chev')}</button>`;
{const o=V.more;if(typeof o==='function')V.more=function(){const r=o.apply(this,arguments);try{if(on()&&r&&typeof r.h==='string'&&r.h.includes('<div class="mlist">')&&!r.h.includes('data-v="acctPl"'))r.h=r.h.replace('<div class="mlist">',()=>'<div class="mlist">'+opt('acctPl','רווח והפסד','הכנסות, הוצאות, משכורות ורווח לתקופה')+opt('acctVat','סיכום מע"מ','עסקאות, תשומות ולתשלום לתקופת הדיווח')+opt('acctPk','חבילה לרו"ח','כל החומר לרו"ח בלחיצה אחת'))}catch(e){}return r}}
})();
