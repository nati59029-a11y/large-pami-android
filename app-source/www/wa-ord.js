/* WA-ORD – הזמנות מווצאפ (27.12.2026). שרת: functions/secretary-wa-ord.js (secWaOrd). קובץ עצמאי, נטען אחרי orders-staff.js ו-prod-match.js.
   V.woL – רשימת הלקוחות שכתבו (צריך אותך / מחכה ללקוח / בשיחה / הוזמן). V.woC – כרטיס לקוח: ההזמנה הפתוחה (עריכה), השיחה, פרטים והזמנות קודמות.
   V.woS – הגדרות (מנהל). עובד עם הרשאת הזמנות / מנהל. כל שינוי – בשרת; שינוי בהזמנה מחייב אישור חדש של הלקוח. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const call=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const mgr=()=>isA()||!!(SY&&SY.sa);
const on=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders')&&bzF('secretary')&&wp('ord');
const S={L:null,err:'',busy:0,f:'all',C:{},cerr:'',cbusy:0,act:0,cfg:null,sx:''};
const er=e=>toast(e&&e.message||'הפעולה נכשלה');
const n3=x=>Math.round((+x||0)*1000)/1000;
const tm=t=>{if(!t)return '';const d=new Date(t),h=d.toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'});return d.toDateString()===new Date().toDateString()?h:d.toLocaleDateString('he-IL',{day:'numeric',month:'numeric'})+' '+h};
const STL={need:'🔴 צריך אותך',man:'👤 אתם ממשיכים',wait:'🟡 מחכה ללקוח',bot:'🤖 בשיחה',done:'✅ הוזמן',idle:'בלי הזמנה פתוחה'};
const deny=t=>({t,h:'<div class="empty">אין לך הרשאה להזמנות, או שהתוספת לא פעילה בעסק</div>'});
const at=(...v)=>v.includes(cur().v);

/* ---------- רשימה ---------- */
async function lLoad(q){if(S.busy)return;S.busy=1;try{S.L=await call('secWaOrd',{op:'list'});S.err=''}catch(e){if(!q||!S.L)S.err=e&&e.message||'הטעינה נכשלה'}finally{S.busy=0;if(at('woL'))rerender()}}
const FL=[['all','הכול'],['need','צריך אותך'],['wait','מחכה ללקוח'],['bot','בשיחה'],['done','הוזמן']];
const inF=(c,f)=>f==='all'||c.st===f||(f==='need'&&c.st==='man');
V.woL=()=>{const T='הזמנות מווצאפ';if(!on())return deny(T);
 if(!S.L){if(!S.busy&&!S.err)lLoad();return{t:T,h:S.err?`<div class="card"><p class="note">${esc(S.err)}</p><button type="button" class="btn g w" data-a="woRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 const R=S.L,q=S.sx.trim(),L=R.cards.filter(c=>inF(c,S.f)&&(!q||(c.name+' '+c.show+' '+c.wa).includes(q)||c.show.replace(/\D/g,'').includes(q.replace(/\D/g,'')||'x')));
 const st=R.stop?'⛔ "עצור הכל" מופעל – המזכירה לא עונה ללקוחות':!R.on?'כבוי – המזכירה לא מנהלת הזמנות בווצאפ':(R.mode==='auto'?'פועל לבד':'פועל – כל הודעה מחכה לאישור שלכם')+(R.who==='test'?' · רק למספרי הניסיון':' · לכל הלקוחות');
 return{t:T,s:L.length+' לקוחות',h:`<div class="card"><p style="margin:0">${esc(st)}</p>${mgr()?'<button type="button" class="btn g s w" data-a="go" data-v="woS" style="margin-top:8px">הגדרות הזמנות בווצאפ</button><button type="button" class="btn g s w" data-a="go" data-v="woQ" style="margin-top:6px">תשובות קבועות ללקוחות</button>':''}</div>
 <div class="chips scroll-x nw" role="group" aria-label="סינון לקוחות">${FL.map(([k,l])=>{const n=k==='all'?0:R.cards.filter(c=>inF(c,k)).length;return `<button type="button" class="chip${S.f===k?' on':''}" data-a="woF" data-k="${k}" aria-pressed="${S.f===k}">${l}${n?` (${n})`:''}</button>`}).join('')}</div>
 ${R.cards.length>6?`<label class="f"><span>חיפוש לפי שם או טלפון</span><input id="woSx" data-i="woSx" value="${esc(S.sx)}" autocomplete="off"></label>`:''}
 ${L.length?L.map(c=>`<button type="button" class="li" data-a="go" data-v="woC" data-arg="${esc(c.wa)}"${c.st==='need'?' style="border-color:var(--bad)"':''}><div class="m"><b>${esc(c.name||c.show)}</b><small>${STL[c.st]||''}${c.why?' – '+esc(c.why):''}</small>${c.qa&&mgr()?'<small>💬 לענות כך תמיד?</small>':''}<small>${c.name?`<span dir="ltr">${esc(c.show)}</span> · `:''}${tm(c.lastIn||c.upd)}${c.n?` · ${c.n} הזמנות`:''}</small></div>${c.lines?`<b class="a">${c.total?ils(c.total):c.lines+' שורות'}</b>`:c.last?`<small class="note">#${c.last.no}</small>`:''}</button>`).join(''):'<div class="empty">אין לקוחות להצגה. כרטיס נפתח לבד לכל לקוח שכותב בווצאפ, כשהתכונה פועלת.</div>'}
 <button type="button" class="btn g s w" data-a="woRe" style="margin-top:8px">רענן</button>`}};
ACT.woRe=()=>{S.L=null;S.err='';lLoad();rerender()};
ACT.woF=el=>{S.f=el.dataset.k;rerender()};
document.addEventListener('input',ev=>{const t=ev.target;if(t&&t.id==='woSx'){S.sx=t.value;clearTimeout(S.sT);S.sT=setTimeout(()=>{if(!at('woL'))return;rerender();const x=document.getElementById('woSx');if(x){x.focus();try{x.setSelectionRange(x.value.length,x.value.length)}catch(e){}}},350)}if(t&&t.id==='woPq')pHits(t.value)});

/* ---------- כרטיס לקוח ---------- */
async function cLoad(wa,q){if(S.cbusy)return;S.cbusy=1;try{const r=await call('secWaOrd',{op:'get',wa});if(!S.act)S.C[wa]=r;S.cerr=''}catch(e){if(!q||!S.C[wa])S.cerr=e&&e.message||'הטעינה נכשלה'}finally{S.cbusy=0;if(at('woC')&&!typing())rerender()}}
const typing=()=>{const a=document.activeElement;return !!document.querySelector('#dlg[open]')||!!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.value)};
const curW=()=>String(cur().a||'');
const ASK={pick:'מחכים שהלקוח יבחר מוצר',none:'מוצר לא נמצא – מחכים לניסוח אחר',qty:'מחכים לכמות',lq:'מחכים לכמות',ls:'מחכים למוצר אחר',add:'מחכים למוצר נוסף',out:'מוצר אזל – מחכים לבחירה',ct:'מחכים לבחירת קרטונים',dlv:'מחכים: איסוף או משלוח',br:'מחכים לבחירת סניף',zone:'מחכים לאזור משלוח',addr:'מחכים לכתובת',far:'הכתובת מחוץ לאזור המשלוחים',name:'מחכים לשם',qt:'נשלחה הצעת מחיר – מחכים שהלקוח ילחץ "להזמין"',min:'מתחת למינימום למשלוח',sum:'הסיכום מוכן',empty:'',padd:'הלקוח שאל על מחיר'};
function cartH(r){const c=r.cart;if(!c||!c.items.length&&!c.ask)return `<div class="card"><b>ההזמנה</b><p class="note">אין הזמנה פתוחה.</p><button type="button" class="btn g s w" data-a="woAdd">➕ להתחיל הזמנה ללקוח</button></div>`;
 const b=(a,t,x)=>`<button type="button" class="btn g s" data-a="${a}" ${x||''}>${t}</button>`;
 const dl=c.dlv==='pick'?'🏬 איסוף עצמי'+((r.brs.find(x=>x.id===c.br)||{}).name?' – '+esc(r.brs.find(x=>x.id===c.br).name):''):c.dlv==='ship'?'🚚 משלוח – '+esc([c.zone,c.addr].filter(Boolean).join(', ')):'עוד לא נבחר איסוף או משלוח';
 return `<div class="card" id="woCart"><div class="row" style="justify-content:space-between;gap:8px"><b>${c.qt?'הצעת מחיר':'ההזמנה הפתוחה'}</b><span class="tag${c.ok?' t1':''}">${c.ok?'הלקוח אישר':c.sent?'הסיכום נשלח':'עוד לא אושרה'}</span></div>
 ${!c.ok&&ASK[c.ask]?`<p class="note" style="margin:4px 0">${ASK[c.ask]}</p>`:''}
 ${c.items.map((l,i)=>{const q=c.q&&c.q.items.find(x=>x.pid===l.pid&&n3(x.qty)===n3(l.qty));return `<div class="li" style="cursor:default;flex-wrap:wrap${c.askI===i?';border-color:var(--acc)':''}"><div class="m"><b style="overflow-wrap:anywhere">${esc(l.n||l.txt)}</b>${!l.pid?'<small style="color:var(--bad)">לא זוהה מוצר</small>':l.txt&&l.txt!==l.n?`<small>הלקוח כתב: "${esc(l.txt)}"</small>`:''}</div>${q?`<b class="a">${ils(q.qty*q.price)}</b>`:''}
  <div class="row" style="width:100%;gap:6px;flex-wrap:wrap;margin-top:6px">${b('woQty','כמות: '+(l.qty==null?'חסרה':n3(l.qty)),`data-i="${i}"`)}${b('woProd',l.pid?'החלפת מוצר':'בחירת מוצר',`data-i="${i}"`)}${b('woDel','הסרה',`data-i="${i}"`)}${mgr()&&l.pid&&l.txt&&l.txt!==l.n?b('woAl','לזכור את הכינוי',`data-i="${i}"`):''}</div></div>`}).join('')}
 <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">${b('woAdd','➕ מוצר')}${b('woDlv','איסוף / משלוח')}${b('woInfo','שם והערה')}</div>
 <p style="margin:8px 0 0">${dl}</p>${c.name?`<p style="margin:4px 0 0">👤 ${esc(c.name)}</p>`:''}${c.note?`<p style="margin:4px 0 0">📝 ${esc(c.note)}</p>`:''}
 ${c.q&&(c.ask==='sum'||c.ask==='qt')?`${c.q.vm==='ex'?`<p class="note" style="margin:8px 0 0">לפני מע"מ ${ils(c.q.net)} · מע"מ ${ils(c.q.vat)}</p>`:''}<div class="row" style="justify-content:space-between;margin-top:8px"><b>סה"כ לתשלום</b><b class="a">${ils(c.q.gross)}</b></div>`:''}
 ${c.ok?`<button type="button" class="btn w" data-a="woOk" style="margin-top:10px">אישור ופתיחת ההזמנה</button>`:`<button type="button" class="btn w" data-a="woSum" style="margin-top:10px">${c.ask==='qt'?'שליחת הצעת המחיר ללקוח':c.ask==='sum'?(c.sent?'לשלוח שוב את הסיכום':'שליחת סיכום מעודכן ללקוח'):'לשלוח ללקוח את השאלה הבאה'}</button>`}
 <button type="button" class="btn g s w" data-a="woClose" style="margin-top:6px">סגירת ההזמנה הפתוחה בלי להזמין</button></div>`}
V.woC=wa0=>{const T='כרטיס לקוח';if(!on())return deny(T);const wa=String(wa0||curW()),r=S.C[wa];
 if(!r){if(!S.cbusy&&!S.cerr)cLoad(wa);return{t:T,h:S.cerr?`<div class="card"><p class="note">${esc(S.cerr)}</p><button type="button" class="btn g w" data-a="woCRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 const k=r.card,u=r.cust,hrs=Math.floor((k.win||0)/36e5),win=k.win>0;
 return{t:T,s:k.name||k.show,h:`<div class="card"${k.st==='need'?' style="border-color:var(--bad)"':''}><div class="row" style="justify-content:space-between;gap:8px;align-items:flex-start"><div style="min-width:0"><b style="overflow-wrap:anywhere">${esc((u&&u.name)||k.name||k.show)}</b><br><a href="tel:${esc(k.show.replace(/-/g,''))}" dir="ltr" style="color:var(--acc)">${esc(k.show)}</a></div><span class="tag">${u?(u.ws?'סיטונאי':'פרטי'):'לקוח חדש'}</span></div>
 <p style="margin:8px 0 0"><b>${STL[k.st]||''}</b>${k.why?' – '+esc(k.why):''}</p>
 ${u&&u.addr?`<p class="note" style="margin:4px 0 0">כתובת: ${esc(u.addr)}</p>`:''}
 <p class="note" style="margin:4px 0 0">${win?`אפשר לכתוב ללקוח עוד ${hrs?hrs+' שעות':'פחות משעה'}`:'עברו 24 שעות מההודעה האחרונה. אי אפשר לכתוב ללקוח מכאן עד שיכתוב שוב.'}</p>
 <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap">${k.man||k.need?`<button type="button" class="btn grow" data-a="woBack">החזר למזכירה</button>`:''}${!k.man?`<button type="button" class="btn g grow" data-a="woTake">אני ממשיך</button>`:''}</div></div>
 ${r.cands.length?`<div class="card" style="border-color:var(--bad)"><b>הטלפון שייך לכמה לקוחות. מי מזמין?</b>${r.cands.map(c=>`<button type="button" class="li" data-a="woCust" data-id="${esc(c.id)}"><div class="m"><b>${esc(c.name||'בלי שם')}</b></div></button>`).join('')}</div>`:''}
 ${r.pend?`<div class="card" style="border-color:var(--acc)"><b>הודעה שמחכה לאישור שלך</b><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(r.pend.text)}</p>${r.pend.btns.length?`<p class="note">כפתורים ללקוח: ${esc(r.pend.btns.join(' · '))}</p>`:''}<div class="row" style="gap:6px"><button type="button" class="btn grow" data-a="woPSend" data-id="${esc(r.pend.id)}"${win?'':' disabled'}>שליחה ללקוח</button><button type="button" class="btn g grow" data-a="woPDrop" data-id="${esc(r.pend.id)}">לא לשלוח</button></div></div>`:''}
 ${k.qa&&mgr()?`<div class="card" style="border-color:var(--acc)"><b>לענות כך תמיד על השאלה הזו?</b><p style="overflow-wrap:anywhere;margin:6px 0">הלקוח שאל: ${esc(k.qa.q)}</p><p class="note" style="white-space:pre-wrap;overflow-wrap:anywhere">ענית: ${esc(k.qa.a)}</p><div class="row" style="gap:6px"><button type="button" class="btn grow" data-a="woQaY">כן, לענות תמיד</button><button type="button" class="btn g grow" data-a="woQaN">לא</button></div></div>`:''}
 ${cartH(r)}
 <div class="card"><b>השיחה</b><div id="woMsgs" style="max-height:340px;overflow-y:auto;margin-top:8px">${r.msgs.length?r.msgs.map(m=>`<div style="margin:6px 0;display:flex;justify-content:${m.d==='i'?'flex-start':'flex-end'}"><div style="max-width:86%;padding:8px 10px;border-radius:12px;background:${m.d==='i'?'var(--line)':'transparent'};border:1px solid ${m.d==='i'?'var(--line)':'var(--acc)'};white-space:pre-wrap;overflow-wrap:anywhere">${esc(m.text)}<small class="note" style="display:block;margin:4px 0 0">${m.d==='i'?'לקוח':m.auto?'המזכירה':'העסק'} · ${tm(m.t)}</small></div></div>`).join(''):'<p class="note">אין הודעות</p>'}</div>
 ${win?`<form data-f="woSay" autocomplete="off" style="margin-top:8px"><label class="f"><span>לכתוב ללקוח בעצמכם (המזכירה תפסיק לענות בשיחה הזו)</span><textarea id="woSayT" name="t" rows="3" maxlength="2000"></textarea></label><div class="row" style="gap:6px"><button class="btn g grow">שליחה</button><button type="button" class="btn g grow" data-a="woGd">להסביר למזכירה מה לענות</button></div></form>`:''}</div>
 <div class="card"><b>הזמנות קודמות</b>${r.ords.length?r.ords.map((o,i)=>`<button type="button" class="li" data-a="go" data-v="oxOrd" data-arg="${esc(o.id)}"><div class="m"><b>#${o.no}${o.wa?' · ווצאפ':''}</b><small>${tm(o.at)} · ${esc(o.stL)}</small></div><b class="a">${ils(o.total)}</b></button>${i===0&&win&&o.st!=='cancel'?`<button type="button" class="btn g s w" data-a="woUpd" data-id="${esc(o.id)}" style="margin-bottom:8px">שליחת הזמנה מעודכנת ללקוח</button>`:''}`).join(''):'<p class="note">עוד אין</p>'}${r.fav.length?`<p class="note" style="margin:8px 0 0">מזמין בדרך כלל: ${esc(r.fav.map(f=>f.n).join(', '))}</p>`:''}</div>
 <form class="card" data-f="woMemo" autocomplete="off"><label class="f"><span>הערה פנימית (הלקוח לא רואה)</span><textarea name="t" rows="2" maxlength="500">${esc(k.memo)}</textarea></label><button class="btn g s w">שמירת ההערה</button></form>
 <button type="button" class="btn g s w" data-a="woCRe">רענן</button>`}};
ACT.woCRe=()=>{const w=curW();delete S.C[w];S.cerr='';cLoad(w);rerender()};
async function op(o,msg){if(S.act)return false;S.act=1;const wa=curW();document.querySelectorAll('#main .btn,#dlg .btn').forEach(b=>{b.disabled=true});
 try{const r=await call('secWaOrd',Object.assign({wa},o));S.C[wa]=r;S.L=null;closeDlg();if(r.warn)dlg(`<h3>שימו לב</h3><p>${esc(r.warn)}</p><button type="button" class="btn w" data-a="closeDlg">הבנתי</button>`);else if(r.created)toast('נפתחה הזמנה מספר '+r.created.no);else if(msg)toast(msg);return true}
 catch(e){er(e);if(e&&/השתנתה|לא אישר/.test(e.message||'')){closeDlg();S.act=0;cLoad(wa,1)}return false}finally{S.act=0;document.querySelectorAll('#dlg .btn').forEach(b=>{b.disabled=false});if(at('woC'))rerender()}}
const cart=()=>(S.C[curW()]||{}).cart;
const ed=(e,m)=>{const c=cart();return op({op:'edit',e:Object.assign(c?{id:c.id,ver:c.ver}:{},e)},m||'עודכן. הלקוח צריך לאשר סיכום חדש')};
const faqDlg=(x,wa)=>dlg(`<h3>${x.id?'עריכת תשובה קבועה':'תשובה קבועה חדשה'}</h3><form data-f="woFaqF" data-id="${esc(x.id||'')}" data-wa="${esc(wa||'')}" autocomplete="off"><label class="f"><span>כשלקוח שואל</span><input name="q" maxlength="200" value="${esc(x.q||'')}"></label><label class="f"><span>המזכירה עונה (מילה במילה)</span><textarea name="t" rows="4" maxlength="1000">${esc(x.a||'')}</textarea></label><p class="note">כל הלקוחות יקבלו את התשובה הזו. לא לכתוב כאן פרטים של לקוח מסוים.</p><div class="row"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`);
FRM.woFaqF=async f=>{const q=f.q.value.trim(),a=f.t.value.trim();if(q.length<3||a.length<2)return toast('צריך לכתוב שאלה ותשובה');const b=f.querySelector('.btn');b.disabled=true;const d={op:'faqSet',q,a};if(f.dataset.id)d.id=f.dataset.id;if(f.dataset.wa)d.wa=f.dataset.wa;
 try{S.faq=(await call('secWaOrd',d)).faq;if(d.wa&&S.C[d.wa]){S.C[d.wa].card.qa=null;S.L=null}closeDlg();toast('נשמר. מעכשיו המזכירה עונה כך');rerender()}catch(e){b.disabled=false;er(e)}};
ACT.woQaY=()=>{const w=curW(),r=S.C[w];if(r&&r.card.qa)faqDlg(r.card.qa,w)};
ACT.woQaN=()=>op({op:'qaNo'});
ACT.woUpd=el=>{const id=el.dataset.id;ask('לשלוח ללקוח את המוצרים והסכום המעודכנים של ההזמנה?',()=>op({op:'ordUpd',ord:id},'נשלח ללקוח'),'כן, לשלוח')};
ACT.woGd=()=>{const k=(S.C[curW()]||{}).card;dlg(`<h3>להסביר למזכירה מה לענות</h3>${k&&k.ql?`<p class="note" style="overflow-wrap:anywhere">הלקוח שאל: ${esc(k.ql)}</p>`:''}<form data-f="woGdF" autocomplete="off"><label class="f"><span>במילים שלכם</span><textarea name="t" rows="3" maxlength="1000" placeholder="למשל: תגידי שיש חניה מאחורי החנות"></textarea></label><p class="note">המזכירה תנסח הודעה. היא נשלחת רק אחרי שתלחצו "שליחה".</p><div class="row"><button class="btn grow">לנסח</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.woGdF=async f=>{const text=f.t.value.trim(),wa=curW();if(!text)return toast('כתבו מה לענות');const b=f.querySelector('.btn');b.disabled=true;try{const r=await call('secWaOrd',{op:'guide',wa,text});closeDlg();const x=document.getElementById('woSayT');if(x&&curW()===wa){x.value=r.text;x.focus();x.scrollIntoView({block:'center'})}}catch(e){b.disabled=false;er(e)}};
async function fqLoad(){if(S.fb)return;S.fb=1;try{S.faq=(await call('secWaOrd',{op:'faqGet'})).faq;S.fe=''}catch(e){S.fe=e&&e.message||'הטעינה נכשלה'}finally{S.fb=0;if(at('woQ'))rerender()}}
V.woQ=()=>{const T='תשובות קבועות ללקוחות';if(!on()||!mgr())return deny(T);if(!S.faq){if(!S.fb&&!S.fe)fqLoad();return{t:T,h:S.fe?`<div class="card"><p class="note">${esc(S.fe)}</p><button type="button" class="btn g w" data-a="woFqRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 return{t:T,h:`<div class="card"><p style="margin:0">כשלקוח שואל אחת מהשאלות האלה, המזכירה עונה את התשובה שכתבתם. על משלוחים, זמן אספקה ואיך מזמינים היא עונה לבד לפי ההגדרות.</p></div>${S.faq.length?S.faq.map(x=>`<div class="card"><b style="overflow-wrap:anywhere">${esc(x.q)}</b><p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0 10px">${esc(x.a)}</p><div class="row" style="gap:6px"><button type="button" class="btn g s grow" data-a="woFqE" data-id="${esc(x.id)}">עריכה</button><button type="button" class="btn g s grow" data-a="woFqD" data-id="${esc(x.id)}">מחיקה</button></div></div>`).join(''):'<div class="empty">עוד אין תשובות קבועות</div>'}<button type="button" class="btn w" data-a="woFqN">➕ תשובה קבועה</button>`}};
ACT.woFqRe=()=>{S.faq=null;S.fe='';fqLoad();rerender()};ACT.woFqN=()=>faqDlg({});ACT.woFqE=el=>{const x=(S.faq||[]).find(v=>v.id===el.dataset.id);if(x)faqDlg(x)};
ACT.woFqD=el=>{const id=el.dataset.id;ask('למחוק את התשובה הקבועה? המזכירה תעביר את השאלה הזו לנציג.',async()=>{try{S.faq=(await call('secWaOrd',{op:'faqDel',id})).faq;closeDlg();toast('נמחקה');rerender()}catch(e){er(e)}},'כן, למחוק')};
ACT.woTake=()=>op({op:'take'},'המזכירה עצרה בשיחה הזו');
ACT.woBack=()=>op({op:'back'},'המזכירה ממשיכה מההודעה הבאה של הלקוח');
ACT.woCust=el=>op({op:'cust',id:el.dataset.id});
ACT.woPSend=el=>op({op:'sendDraft',id:el.dataset.id},'נשלח ללקוח');
ACT.woPDrop=el=>op({op:'dropDraft',id:el.dataset.id});
ACT.woSum=()=>op({op:'summary'},'נשלח ללקוח');
ACT.woOk=()=>{const c=cart();if(c)ask(`לפתוח הזמנה על ${ils(c.q.gross)}? הלקוח יקבל הודעה.`,()=>op({op:'approve',id:c.id,ver:c.ver}),'כן, לפתוח')};
ACT.woClose=()=>{const c=cart();if(c)ask('לסגור את ההזמנה הפתוחה? השורות יימחקו. הלקוח לא מקבל הודעה.',()=>op({op:'close',id:c.id},'נסגרה'),'כן, לסגור')};
ACT.woDel=el=>ed({k:'del',i:+el.dataset.i});
ACT.woQty=el=>{const l=cart().items[+el.dataset.i];dlg(`<h3>כמות: ${esc(l.n||l.txt)}</h3><form data-f="woQtyF" data-n="${+el.dataset.i}" autocomplete="off"><label class="f"><span>כמות</span><input name="q" inputmode="decimal" value="${l.qty==null?'':n3(l.qty)}"></label><div class="row"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.woQtyF=f=>{const q=+String(f.q.value).replace(',','.');if(!(q>0))return toast('כמות לא תקינה');return ed({k:'qty',i:+f.dataset.n,qty:q})};
let PI=-1;
const prods=()=>((window.__ox&&__ox.P)||[]);
function pick(i){PI=i;const l=i>=0?cart().items[i]:null;dlg(`<h3>${i>=0?'בחירת מוצר':'הוספת מוצר'}</h3>${l&&l.txt?`<p class="note">הלקוח כתב: "${esc(l.txt)}"</p>`:''}<label class="f"><span>חיפוש מוצר</span><input id="woPq" value="${esc(l&&!l.pid?l.txt:'')}" autocomplete="off"></label><div id="woPh"></div><button type="button" class="btn g w" data-a="closeDlg">ביטול</button>`);
 pHits(l&&!l.pid?l.txt:'');if(!prods().length&&window.__oxLoadAll)window.__oxLoadAll().then(()=>{const x=document.getElementById('woPq');if(x)pHits(x.value)}).catch(er)}
function pHits(q){const h=document.getElementById('woPh');if(!h)return;q=String(q||'').trim();if(!q){h.innerHTML='';return}const P=prods().filter(p=>p.on!==false);if(!P.length){h.innerHTML='<p class="note">טוען מוצרים…</p>';return}
 if(!S.ix||S.ixs!==prods()){S.ixs=prods();S.ix=window.ProdMatch?ProdMatch.index(P):null}
 const L=S.ix?ProdMatch.search(S.ix,q,{limit:8}).map(r=>r.p):P.filter(p=>String(p.name).includes(q)).slice(0,8);
 h.innerHTML=L.length?L.map(p=>`<button type="button" class="li" data-a="woPk" data-p="${esc(p.id)}"><div class="m"><b>${esc(p.name)}</b></div></button>`).join(''):'<p class="note">לא נמצא מוצר</p>'}
ACT.woProd=el=>pick(+el.dataset.i);ACT.woAdd=()=>pick(-1);
ACT.woPk=el=>ed(PI>=0?{k:'prod',i:PI,pid:el.dataset.p}:{k:'add',pid:el.dataset.p,qty:1});
ACT.woAl=el=>{const l=cart().items[+el.dataset.i];ask(`לזכור ש"${l.txt}" הוא "${l.n}"? מעכשיו המזכירה תזהה את זה לבד אצל כל הלקוחות.`,async()=>{try{await call('secWaOrd',{op:'alias',pid:l.pid,al:l.txt});closeDlg();toast('הכינוי נשמר')}catch(e){er(e)}},'כן, לזכור')};
ACT.woDlv=()=>{const r=S.C[curW()],c=r.cart;dlg(`<h3>איסוף או משלוח</h3><form data-f="woDlvF" autocomplete="off"><label class="f"><span>איך מקבלים</span><select name="d">${r.can.pick?`<option value="pick"${c.dlv==='pick'?' selected':''}>איסוף עצמי</option>`:''}${r.can.ship?`<option value="ship"${c.dlv==='ship'?' selected':''}>משלוח</option>`:''}</select></label>
 ${r.brs.length>1?`<label class="f"><span>סניף לאיסוף</span><select name="b">${r.brs.map(b=>`<option value="${esc(b.id)}"${b.id===c.br?' selected':''}>${esc(b.name)}</option>`).join('')}</select></label>`:''}
 ${r.can.ship?`<label class="f"><span>אזור משלוח</span><select name="z">${r.zones.map(z=>`<option${z===c.zone?' selected':''}>${esc(z)}</option>`).join('')}</select></label><label class="f"><span>כתובת למשלוח</span><input name="a" maxlength="150" value="${esc(c.addr||(r.cust&&r.cust.addr)||'')}"></label>`:''}
 <div class="row"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.woDlvF=f=>ed({k:'dlv',dlv:f.d.value,br:f.b?f.b.value:'',zone:f.z?f.z.value:'',addr:f.a?f.a.value:''});
ACT.woInfo=()=>{const c=cart();dlg(`<h3>שם והערה להזמנה</h3><form data-f="woInfoF" autocomplete="off"><label class="f"><span>שם</span><input name="n" maxlength="60" value="${esc(c.name)}"></label><label class="f"><span>הערה (מופיעה גם בסיכום ללקוח)</span><textarea name="t" rows="2" maxlength="200">${esc(c.note)}</textarea></label><div class="row"><button class="btn grow">שמירה</button><button type="button" class="btn g grow" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.woInfoF=f=>ed({k:'info',name:f.n.value,note:f.t.value});
FRM.woSay=f=>{const t=f.t.value.trim();if(!t)return toast('כתבו הודעה');return op({op:'say',text:t},'נשלח ללקוח')};
FRM.woMemo=f=>op({op:'memo',text:f.t.value},'נשמר');

/* ---------- הגדרות ---------- */
async function sLoad(){if(S.cb)return;S.cb=1;try{S.cfg=await call('secWaOrd',{op:'cfgGet'});S.se=''}catch(e){S.se=e&&e.message||'הטעינה נכשלה'}finally{S.cb=0;if(at('woS'))rerender()}}
const zRow=z=>`<div class="row woZ" style="gap:8px;align-items:flex-end;flex-wrap:wrap;margin-bottom:14px"><label class="f" style="margin:0;flex:1 1 100%"><span>שם האזור</span><input data-z="name" maxlength="40" value="${esc(z.name||'')}"></label><b style="flex:1 1 100%">לקוח פרטי</b><label class="f grow" style="margin:0;min-width:0;flex:1 1 40%"><span>מחיר משלוח ₪</span><input data-z="price" inputmode="decimal" value="${z.price==null?'':z.price}"></label><label class="f grow" style="margin:0;min-width:0;flex:1 1 40%"><span>חינם מ-₪</span><input data-z="free" inputmode="decimal" value="${z.free||''}"></label><label class="f grow" style="margin:0;min-width:0;flex:1 1 40%"><span>במבצע: חינם מ-₪</span><input data-z="freeP" inputmode="decimal" placeholder="אין מבצע" value="${z.freeP||''}"></label><label class="f grow" style="margin:0;min-width:0;flex:1 1 40%"><span>מינימום הזמנה ₪</span><input data-z="min" inputmode="decimal" value="${z.min||''}"></label><b style="flex:1 1 100%">לקוח עסקי / סיטונאי (לפני מע"מ)</b><label class="f grow" style="margin:0;min-width:0;flex:1 1 40%"><span>מחיר משלוח ₪</span><input data-z="priceW" inputmode="decimal" value="${z.priceW==null?'':z.priceW}"></label><label class="f grow" style="margin:0;min-width:0;flex:1 1 40%"><span>חינם מ-₪</span><input data-z="freeW" inputmode="decimal" value="${z.freeW||''}"></label><button type="button" class="btn g s w" data-a="woZDel">✕ הסרת האזור</button></div>`;
const cb=(n,v,l,note)=>`<label class="row" style="gap:10px;min-height:44px;align-items:center;flex-wrap:nowrap"><input type="checkbox" name="${n}"${v?' checked':''} style="width:22px;height:22px;flex:none"><span>${l}${note?`<small class="note" style="display:block;margin:0">${note}</small>`:''}</span></label>`;
V.woS=()=>{const T='הגדרות הזמנות בווצאפ';if(!on()||!mgr())return deny(T);
 if(!S.cfg){if(!S.cb&&!S.se)sLoad();return{t:T,h:S.se?`<div class="card"><p class="note">${esc(S.se)}</p><button type="button" class="btn g w" data-a="woSRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 const c=S.cfg.cfg;
 return{t:T,h:`${S.cfg.connected?'':'<div class="card"><p>ווצאפ עוד לא מחובר לעסק.</p></div>'}${S.cfg.stop?'<div class="card"><p>⛔ "עצור הכל" מופעל במסך המזכירה, ולכן שום הודעה לא תישלח לבד.</p></div>':''}
 <form data-f="woCfg" autocomplete="off"><div class="card">${cb('on',c.on,'<b>המזכירה מקבלת הזמנות בווצאפ</b>','הזמנה נפתחת רק אחרי שהלקוח אישר את הסיכום')}
 ${cb('edb',c.edb,'<b>דפים אכילים בווצאפ</b>',S.cfg.edbOn?'לקוח שכותב "דף אכיל" ושולח תמונה מקבל טיוטה, ורק אחרי שהוא מאשר היא מודפסת בחנות':'צריך קודם להפעיל את גיטי בהגדרות של "דף אכיל מהמייל"')}
 <label class="f"><span>איך היא עונה</span><select name="mode"><option value="sug"${c.mode==='sug'?' selected':''}>מציעה – אני מאשר כל הודעה</option><option value="auto"${c.mode==='auto'?' selected':''}>לבד – עונה ללקוח מיד</option></select></label>
 <label class="f"><span>למי</span><select name="who"><option value="test"${c.who==='test'?' selected':''}>רק למספרי ניסיון</option><option value="all"${c.who==='all'?' selected':''}>לכל הלקוחות</option></select></label>
 <label class="f"><span>מספרי ניסיון (מספר בכל שורה)</span><textarea name="nums" rows="3" dir="ltr">${esc(c.nums.join('\n'))}</textarea></label>
 <p class="note">בשבת ובחג לא עונים. הודעות שהגיעו בזמן הזה מטופלות אחרי צאתם. טלפון של עובד או מנהל לא נחשב לקוח.</p></div>
 <div class="card"><b>אישור עובד</b><p class="note">מעל הסכום הזה ההזמנה מחכה לאישור שלכם גם אחרי שהלקוח אישר.</p><div class="row" style="gap:8px"><label class="f grow" style="min-width:0"><span>לקוח פרטי ₪</span><input name="limP" inputmode="decimal" value="${c.limP}"></label><label class="f grow" style="min-width:0"><span>סיטונאי ₪</span><input name="limW" inputmode="decimal" value="${c.limW}"></label></div></div>
 <div class="card"><b>איסוף ומשלוח</b>${cb('pick',c.pick,'איסוף עצמי')}${cb('brAsk',c.brAsk,'לשאול מאיזה סניף לאסוף','כשיש יותר מסניף אחד')}${cb('ship',c.ship,'משלוח','צריך להגדיר לפחות אזור אחד')}<div id="woZs">${c.zones.map(zRow).join('')}</div><button type="button" class="btn g s w" data-a="woZAdd">➕ אזור משלוח</button><label class="f" style="margin-top:10px"><span>תוך כמה זמן מגיע משלוח (התשובה ללקוח; ריק = לנציג)</span><textarea name="eta" rows="3" maxlength="300">${esc(c.eta||'')}</textarea></label><p class="note" style="margin:8px 0 0">הסכום למשלוח חינם נבדק על המוצרים בלבד, אחרי הנחות. ללקוח פרטי – כולל מע"מ, לסיטונאי – לפני מע"מ. כדי לסיים מבצע מוחקים את "במבצע: חינם מ-" ושומרים.</p></div>
 <div class="card"><b>אחרי האישור</b>${cb('payLink',c.payLink,'לשלוח קישור תשלום ללקוח פרטי',S.cfg.hasPay?'':'עוד לא מוגדר קישור תשלום בעסק')}</div>
 <div class="card"><label class="f"><span>משפט פתיחה ללקוח חדש (רשות)</span><textarea name="hello" rows="2" maxlength="300" placeholder='שלום, כאן העוזרת האוטומטית להזמנות. אפשר לכתוב "נציג" או "עזרה" בכל שלב.'>${esc(c.hello)}</textarea></label></div>
 <button class="btn w">שמירה</button></form>`}};
ACT.woSRe=()=>{S.cfg=null;S.se='';sLoad();rerender()};
ACT.woZAdd=()=>{const z=document.getElementById('woZs');if(!z)return;if(z.children.length>=10)return toast('עד 10 אזורים');z.insertAdjacentHTML('beforeend',zRow({}))};
ACT.woZDel=el=>{const z=el.closest('.woZ');if(z)z.remove()};
FRM.woCfg=async f=>{const nm=v=>{const s=String(v||'').replace(/,/g,'').trim();return s===''?NaN:+s},zs=[...f.querySelectorAll('.woZ')].map(z=>{const g=k=>z.querySelector(`[data-z=${k}]`).value;return{name:g('name').trim(),price:nm(g('price')),min:nm(g('min'))||0,free:nm(g('free'))||0,freeP:nm(g('freeP'))||0,priceW:isNaN(nm(g('priceW')))?null:nm(g('priceW')),freeW:nm(g('freeW'))||0}}).filter(z=>z.name||!isNaN(z.price));
 if(zs.some(z=>!z.name||!(z.price>=0)))return toast('אזור משלוח: צריך שם ומחיר (אפשר 0)');const lp=nm(f.limP.value),lw=nm(f.limW.value);if(!(lp>=0)||!(lw>=0))return toast('סכום לאישור עובד לא תקין');
 const cfg={on:f.on.checked,edb:f.edb.checked,mode:f.mode.value,who:f.who.value,nums:f.nums.value.split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean),limP:lp,limW:lw,pick:f.pick.checked,ship:f.ship.checked,brAsk:f.brAsk.checked,payLink:f.payLink.checked,zones:zs,hello:f.hello.value.trim(),eta:f.eta.value.trim()};
 const run=async()=>{const b=f.querySelector('button:not([type])');if(b)b.disabled=true;try{S.cfg=await call('secWaOrd',{op:'cfgSet',cfg});S.L=null;closeDlg();toast('נשמר');rerender()}catch(e){if(b)b.disabled=false;er(e)}};
 const c=S.cfg.cfg;if(cfg.on&&cfg.who==='all'&&cfg.mode==='auto'&&!(c.on&&c.who==='all'&&c.mode==='auto'))ask('המזכירה תענה לבד לכל הלקוחות. להפעיל?',run,'כן, להפעיל');else run()};

/* ---------- כניסות, התראה ורענון ---------- */
window.woOpen=wa=>{if(!on())return;S.L=null;if(wa){delete S.C[wa];S.cerr='';go('woC',wa)}else go('woL')};
window.woEntry=()=>on()?'<button type="button" class="btn g s w" data-a="go" data-v="woL" style="margin-bottom:8px">הזמנות מווצאפ וכרטיסי לקוחות</button>':'';
{const f=V.ox;if(f)V.ox=function(){const r=f.apply(this,arguments);try{if(r&&r.h&&on()&&!r.h.includes('data-v="woL"')){const k='<div class="chips scroll-x nw" role="group" aria-label="סינון לפי סטטוס"';r.h=r.h.replace(k,'<button type="button" class="btn g s w" style="margin-top:6px" data-a="go" data-v="woL">הזמנות מווצאפ</button>'+k)}}catch(e){}return r}}
setInterval(()=>{try{if(document.hidden||S.act||!on())return;if(at('woC')&&S.C[curW()])cLoad(curW(),1);else if(at('woL')&&S.L&&!typing())lLoad(1)}catch(e){}},20000);
})();
