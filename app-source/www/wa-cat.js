/* הקטלוג בווצאפ (27.12.2026): V.wcQ. שרת: functions/secretary-wa-cat.js (secWaCat), מנהל בלבד. מוצר עם תמונה ומחיר נכנס לקטלוג לבד. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const S={d:null,e:'',b:0,k:''},T='הקטלוג בווצאפ';
const key=()=>String(SY&&SY.bizId||'')+'|'+String(SY&&SY.uid||'');
const mgr=()=>isA()||!!(SY&&SY.sa);
const at=()=>cur().v==='wcQ';
async function run(op,x,msg){if(S.b)return;const k=key();S.b=1;S.op=op;if(at())rerender();try{let d=Object.assign({op},x||{});if(SY.sa&&SY.bizId)d.bizId=SY.bizId;const r=await window.fnCall('secWaCat',d);if(k!==key())return;S.d=r;S.e='';if(msg)toast(msg)}catch(e){if(k===key()){S.e=e&&e.message||'הפעולה נכשלה';if(S.d)toast(S.e)}}finally{S.b=0;S.op='';if(at())rerender()}}
const tm=t=>t?new Date(t).toLocaleString('he-IL',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'}):'עוד לא';
const sw=(k,v,l,n)=>`<label class="chip" style="min-height:48px;width:100%;justify-content:flex-start;margin-top:8px;white-space:normal"><input type="checkbox" data-wcs="${k}"${v?' checked':''}${S.b?' disabled':''}> ${l}</label>${n?`<p class="note" style="margin:4px 0 0">${n}</p>`:''}`;
V.wcQ=()=>{if(!mgr())return{t:T,h:'<div class="empty">המסך פתוח למנהל בלבד</div>'};
 if(S.k!==key()){S.k=key();S.d=null;S.e='';S.b=0}
 if(!S.d){if(!S.b&&!S.e)setTimeout(()=>run('get'),0);return{t:T,h:S.e?`<div class="card"><p class="note" role="alert" style="overflow-wrap:anywhere">${esc(S.e)}</p><button type="button" class="btn g w" data-a="wcRe">נסה שוב</button></div>`:'<div class="empty">טוען…</div>'}}
 const d=S.d,err=d.err?`<div class="card" role="alert" style="border:1.5px solid var(--bad)"><p style="margin:0;overflow-wrap:anywhere">${esc(d.err)}</p><button type="button" class="btn g w" data-a="wcRe" style="margin-top:8px">נסה שוב</button></div>`:'';
 if(!d.connected)return{t:T,h:err||'<div class="card"><p style="margin:0">קודם מחברים את מספר הווצאפ של העסק.</p></div>'};
 const pics=`<button type="button" class="btn g w" data-a="go" data-v="piQ" style="margin-top:8px">📷 תמונות למוצרים</button>`;
 if(!d.cat)return{t:T,h:err+`<div class="card"><p style="margin:0 0 8px">הלקוחות יראו בפרופיל העסק בווצאפ קטלוג עם תמונות, מחירים וקטגוריות, ויוכלו לשלוח לכם סל.</p><p class="note">נכנס כל מוצר פעיל שיש לו תמונה ומחיר. המחיר הוא לצרכן, כולל מע"מ. מחיר, מלאי ותמונה מתעדכנים לבד פעם בשעה.</p><button type="button" class="btn w" data-a="wcStart"${S.b?' disabled':''}>${S.b?'מחבר…':'חיבור הקטלוג'}</button>${pics}</div>`};
 return{t:T,h:err+`<div class="card"><b>${d.n} מוצרים בקטלוג</b><p class="note" style="margin:4px 0 8px">עדכון אחרון: ${tm(d.at)}${d.wait?' · Meta עוד בודקת את המוצרים':''}${d.full?' · מוצגים 5,000 המוצרים הראשונים':''}</p>
 <button type="button" class="btn w" data-a="wcSync"${S.b?' disabled':''}>${S.op==='sync'?'מעדכן…':'עדכון עכשיו'}</button>${d.link?`<button type="button" class="btn g w" data-a="wcView" style="margin-top:8px">פתיחת הקטלוג בווצאפ</button>`:''}${pics}</div>
 <div class="card"><b>מה הלקוחות רואים</b>${d.vis===null?'<p class="note">לא הצלחנו לקרוא מ-Meta אם הקטלוג מוצג.</p>':sw('vis',d.vis,'להציג את הקטלוג ללקוחות')+sw('cart',d.cart,'לאפשר ללקוח לשלוח סל','סל שמגיע נפתח כהזמנה אם ההזמנות בווצאפ פעילות. אם לא – הוא מגיע כהודעה רגילה.')}${sw('auto',d.auto,'לעדכן מחיר, מלאי ותמונות לבד פעם בשעה')}</div>
 ${d.cats.length?`<div class="card"><b>קטגוריות</b><p style="margin:6px 0 0;overflow-wrap:anywhere">${d.cats.map(esc).join(' · ')}</p><p class="note" style="margin:6px 0 0">לפי הקטגוריות של המלאי.</p></div>`:''}
 ${d.bad.length?`<div class="card"><b>מוצרים ש-Meta לא קיבלה</b>${d.bad.map(x=>`<p style="margin:8px 0 0;overflow-wrap:anywhere"><b>${esc(x.n||'מוצר')}</b><br><span class="note" dir="auto">${esc(x.m||'')}</span></p>`).join('')}</div>`:''}
 <div class="card"><b>מוצרים מוסתרים מהקטלוג</b>${d.hide.map(x=>`<div class="li" style="cursor:default"><div class="m"><b style="overflow-wrap:anywhere">${esc(x.n)}</b></div><button type="button" class="btn g s" data-a="wcShow" data-id="${esc(x.id)}"${S.b?' disabled':''}>להחזיר</button></div>`).join('')||'<p class="note" style="margin:6px 0">אין</p>'}<button type="button" class="btn g w" data-a="wcHide" style="margin-top:8px">הסתרת מוצר</button></div>`}};
ACT.wcRe=()=>{S.e='';S.d=null;rerender()};
ACT.wcStart=()=>ask(S.d&&S.d.vis?'לחשבון הווצאפ כבר מחובר קטלוג שמוצג ללקוחות. המוצרים והמחירים יתווספו אליו, והלקוחות יראו אותם מיד. להמשיך?':'לחבר קטלוג לחשבון הווצאפ של העסק? המוצרים עם התמונות יישלחו ל-Meta. הלקוחות יראו אותם רק אחרי שתבחרו להציג.',()=>{closeDlg();run('start',{seen:!!(S.d&&S.d.vis)},'הקטלוג חובר')},'כן, לחבר');
ACT.wcSync=()=>run('sync',null,'הקטלוג עודכן');
ACT.wcView=()=>{if(S.d&&/^https:\/\/wa\.me\/c\/\d+$/.test(S.d.link))openExt(S.d.link)};
document.addEventListener('change',e=>{const el=e.target,k=el&&el.dataset&&el.dataset.wcs;if(!k||!at())return;const v=el.checked;
 if(k==='vis'&&v){el.checked=false;return ask(`להציג את הקטלוג לכל הלקוחות? יש בו ${S.d.n} מוצרים עם מחירים.`,()=>{closeDlg();run('set',{vis:true},'הקטלוג מוצג ללקוחות')},'כן, להציג')}
 run('set',{[k]:v},'נשמר')});
/* הסתרת מוצר: חיפוש ונגיעה */
const O=()=>window.__ox||{};const find=q=>{const P=O().P||[],L=P.filter(p=>Array.isArray(p.im)&&p.im.length&&p.on!==false);q=String(q||'').trim();if(!q)return L.slice(0,15);if(window.ProdMatch)return ProdMatch.search(ProdMatch.index(L),q,{limit:12}).map(r=>r.p);return L.filter(p=>String(p.name).includes(q)).slice(0,12)};
const hits=q=>find(q).map(p=>`<button type="button" class="li" data-a="wcHid" data-id="${esc(p.id)}"><div class="m"><b style="overflow-wrap:anywhere">${esc(p.name)}</b></div></button>`).join('')||'<p class="note">לא נמצא מוצר עם תמונה</p>';
const hp=()=>{const h=document.getElementById('wcH'),q=document.getElementById('wcX');if(h&&q)h.innerHTML=hits(q.value)};
ACT.wcHide=()=>{const P=O().P||[];dlg(`<h3>הסתרת מוצר מהקטלוג</h3><label class="f"><span>חיפוש מוצר</span><input id="wcX" autocomplete="off"></label><div id="wcH">${P.length?hits(''):'<p class="note">טוען מוצרים…</p>'}</div><button type="button" class="btn g w" data-a="closeDlg">ביטול</button>`);if(!P.length&&window.__oxLoadAll)window.__oxLoadAll().then(hp).catch(e=>toast(e&&e.message||'לא נטען'))};
document.addEventListener('input',e=>{if(e.target&&e.target.id==='wcX')hp()});
ACT.wcHid=el=>{const id=el.dataset.id;closeDlg();run('hide',{pid:id,on:true},'המוצר הוסתר מהקטלוג')};
ACT.wcShow=el=>run('hide',{pid:el.dataset.id,on:false},'המוצר חזר לקטלוג');
})();
