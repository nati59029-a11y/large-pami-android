/* DEAL-DAY – מבצע יומי לקבוצות הווצאפ (27.12.2026). כותבים פעם אחת (מוצרים, מחיר, תמונה), ובוחרים את הקבוצה בחלון השיתוף של הטלפון.
   אין שליחה אוטומטית לקבוצות. הטיוטה נשמרת במכשיר הזה בלבד, לפי עסק. לא משנה מחירים באפליקציה. קובץ עצמאי. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const on=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders')&&wp('ord');
const key=()=>'dealday_'+(SY&&SY.bizId||'');
const blank=()=>({head:'🔥 המבצע היומי',L:[],end:'',tail:'להזמנות: שלחו לנו הודעה פרטית בווצאפ',img:''});
let D=null,K="";
function ld(){if(D&&K===key())return D;K=key();try{const v=JSON.parse(localStorage.getItem(K)||'null');D=Object.assign(blank(),v&&typeof v==='object'?v:{});if(!Array.isArray(D.L))D.L=[]}catch(e){D=blank()}return D}
const sv=()=>{try{localStorage.setItem(K,JSON.stringify(D))}catch(e){toast('אין מקום לשמור את התמונה במכשיר')}};
const nm=v=>{const s=String(v==null?'':v).replace(/,/g,'').trim();return s!==''&&isFinite(+s)?+s:NaN};
const pr=v=>{const n=nm(v);return (Number.isInteger(n)?n:n.toFixed(2))+' ₪'};
const LN=x=>`• ${x.n} – *${pr(x.p)}*${nm(x.was)>nm(x.p)?` במקום ${pr(x.was)}`:''}`;
const text=()=>{const d=ld();return ['*'+(d.head.trim()||'המבצע היומי')+'*','',...d.L.filter(x=>x.n.trim()&&nm(x.p)>=0).map(LN),'',d.end.trim()?'⏰ '+d.end.trim():'',d.tail.trim()].filter((x,i,a)=>x||(i&&a[i-1])).join('\n').trim()};
V.dealDay=()=>{const T='מבצע יומי';if(!on())return{t:T,h:'<div class="empty">אין לך הרשאה להזמנות</div>'};const d=ld();
 return{t:T,h:`<div class="card"><p class="note" style="margin:0">מכינים את ההודעה ולוחצים "שתף לווצאפ". בחלון שנפתח בוחרים את הקבוצות. המחיר כאן מופיע רק בהודעה, ולא משנה את המחיר באפליקציה.</p></div>
 <div class="card"><label class="f"><span>כותרת</span><input data-dd="head" maxlength="80" value="${esc(d.head)}"></label>
 <b>מוצרים במבצע</b>${d.L.map((x,i)=>`<div style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px"><label class="f"><span>מוצר</span><input data-dd="n" data-x="${i}" maxlength="90" value="${esc(x.n)}"></label><div class="row" style="gap:6px;align-items:flex-end"><label class="f grow" style="min-width:0"><span>מחיר מבצע ₪</span><input data-dd="p" data-x="${i}" inputmode="decimal" value="${esc(String(x.p==null?'':x.p))}"></label><label class="f grow" style="min-width:0"><span>במקום ₪ (רשות)</span><input data-dd="was" data-x="${i}" inputmode="decimal" value="${esc(String(x.was==null?'':x.was))}"></label><button type="button" class="btn g s" data-a="ddDel" data-x="${i}" aria-label="הסרת המוצר">✕</button></div></div>`).join('')}
 <button type="button" class="btn g s w" data-a="ddAdd" style="margin-top:8px">➕ הוספת מוצר</button></div>
 <div class="card"><label class="f"><span>עד מתי (רשות)</span><input data-dd="end" maxlength="60" placeholder="עד השעה 20:00" value="${esc(d.end)}"></label><label class="f"><span>שורת סיום</span><input data-dd="tail" maxlength="160" value="${esc(d.tail)}"></label>
 ${d.img?`<img src="${esc(d.img)}" alt="תמונת המבצע" style="width:100%;max-height:260px;object-fit:contain;border-radius:12px"><button type="button" class="btn g s w" data-a="ddImgX" style="margin-top:6px">הסרת התמונה</button>`:`<label class="btn g s w" style="display:flex;justify-content:center;align-items:center">🖼 הוספת תמונה<input type="file" accept="image/*" id="ddImg" hidden></label>`}</div>
 <div class="card"><b>כך תיראה ההודעה</b><div id="ddPrev" style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px">${esc(text())}</div></div>
 <button type="button" class="btn w" data-a="ddShare">שתף לווצאפ</button>
 <div class="row" style="gap:6px;margin-top:6px"><button type="button" class="btn g s grow" data-a="ddCopy">העתקת הטקסט</button><button type="button" class="btn g s grow" data-a="ddNew">מבצע חדש</button></div>
 <p class="note">רוצים תזכורת כל יום? ב"משימות קבועות" יש שגרה מוכנה: "פרסום המבצע בקו הטלפוני ובקבוצות ווצאפ".</p>`}};
document.addEventListener('input',ev=>{const t=ev.target;if(!t||!t.dataset||!t.dataset.dd){if(t&&t.id==='ddPq')hits(t.value);return}const d=ld(),k=t.dataset.dd;if(t.dataset.x!=null){const x=d.L[+t.dataset.x];if(!x)return;x[k]=t.value}else d[k]=t.value;sv();const p=document.getElementById('ddPrev');if(p)p.textContent=text()});
document.addEventListener('change',async ev=>{const t=ev.target;if(!t||t.id!=='ddImg'||!t.files||!t.files[0])return;const u=URL.createObjectURL(t.files[0]);try{const i=new Image();i.src=u;await i.decode();const k=Math.min(1,1280/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(i.naturalWidth*k));c.height=Math.max(1,Math.round(i.naturalHeight*k));const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(i,0,0,c.width,c.height);ld().img=c.toDataURL('image/jpeg',.82);sv();rerender()}catch(e){toast('אי אפשר לפתוח את התמונה הזו')}finally{URL.revokeObjectURL(u)}});
const prods=()=>((window.__ox&&__ox.P)||[]).filter(p=>p.on!==false);
ACT.ddAdd=()=>{if(ld().L.length>=15)return toast('עד 15 מוצרים בהודעה');dlg('<h3>הוספת מוצר למבצע</h3><label class="f"><span>חיפוש מוצר</span><input id="ddPq" autocomplete="off"></label><div id="ddPh"></div><button type="button" class="btn g w" data-a="ddFree">מוצר בכתיבה חופשית</button><button type="button" class="btn g w" data-a="closeDlg" style="margin-top:6px">ביטול</button>');if(!prods().length&&window.__oxLoadAll)window.__oxLoadAll().then(()=>{const x=document.getElementById('ddPq');if(x)hits(x.value)}).catch(()=>{})};
function hits(q){const h=document.getElementById('ddPh');if(!h)return;q=String(q||'').trim();if(!q){h.innerHTML='';return}const P=prods(),L=window.ProdMatch?ProdMatch.search(ProdMatch.index(P),q,{limit:8}).map(r=>r.p):P.filter(p=>String(p.name).includes(q)).slice(0,8);
 h.innerHTML=L.length?L.map(p=>`<button type="button" class="li" data-a="ddPk" data-p="${esc(p.id)}"><div class="m"><b>${esc(p.name)}</b></div>${typeof p.price==='number'?`<b class="a">${ils(p.price)}</b>`:''}</button>`).join(''):'<p class="note">לא נמצא מוצר</p>'}
ACT.ddPk=el=>{const p=prods().find(x=>x.id===el.dataset.p);if(!p)return;ld().L.push({n:p.name,p:'',was:typeof p.price==='number'?p.price:''});sv();closeDlg();rerender()};
ACT.ddFree=()=>{ld().L.push({n:'',p:'',was:''});sv();closeDlg();rerender()};
ACT.ddDel=el=>{ld().L.splice(+el.dataset.x,1);sv();rerender()};
ACT.ddImgX=()=>{ld().img='';sv();rerender()};
ACT.ddNew=()=>ask('להתחיל מבצע חדש? המוצרים והתמונה הנוכחיים יימחקו מהמסך.',()=>{const d=ld();D=Object.assign(blank(),{head:d.head,tail:d.tail});sv();closeDlg();rerender()},'כן, להתחיל');
async function shT(t){const C=window.Capacitor;if(isNat()&&C.Plugins.Share){try{await C.Plugins.Share.share({text:t,dialogTitle:'שיתוף המבצע'})}catch(e){if(!/cancel/i.test(String(e&&e.message)))throw e}return}
 if(navigator.share){try{await navigator.share({text:t})}catch(e){if(!e||e.name!=='AbortError')throw e}return}await navigator.clipboard.writeText(t);toast('הטקסט הועתק')}
const bad=()=>{const d=ld();if(!d.L.length)return 'הוסיפו לפחות מוצר אחד';if(d.L.some(x=>!x.n.trim()))return 'חסר שם של מוצר';if(d.L.some(x=>!(nm(x.p)>0)))return 'חסר מחיר מבצע';return ''};
ACT.ddShare=async el=>{const b=bad();if(b)return toast(b);const d=ld(),t=text();el.disabled=true;try{if(d.img){try{await navigator.clipboard.writeText(t)}catch(e){}await shareFile({name:'deal.jpg',mime:'image/jpeg',b:await(await fetch(d.img)).blob()},t);toast('אם הטקסט לא הופיע ליד התמונה – הוא הועתק, ואפשר להדביק אותו')}else await shT(t)}catch(e){toast('השיתוף נכשל. אפשר להעתיק את הטקסט')}finally{el.disabled=false}};
ACT.ddCopy=async()=>{const b=bad();if(b)return toast(b);try{await navigator.clipboard.writeText(text());toast('הטקסט הועתק')}catch(e){toast('ההעתקה נכשלה')}};
{const f=V.ox;if(f)V.ox=function(){const r=f.apply(this,arguments);try{if(r&&r.h&&on()&&!r.h.includes('data-v="dealDay"')){const k='<div class="chips scroll-x nw" role="group" aria-label="סינון לפי סטטוס"';r.h=r.h.replace(k,'<button type="button" class="btn g s w" style="margin-top:6px" data-a="go" data-v="dealDay">מבצע יומי</button>'+k)}}catch(e){}return r}}
})();
