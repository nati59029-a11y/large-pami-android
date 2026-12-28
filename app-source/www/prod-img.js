/* תמונות מוצרים (27.12.2026). שרת: functions/prod-img.js (prodImg). prod/{id}.im = [מזהה,…], הראשונה ראשית, עד 5.
   V.piQ – הרבה תמונות בבת אחת: תמונה אחת על המסך, מחפשים את הפריט, נגיעה בו משייכת, ועוברים לתמונה הבאה. ההעלאה ברקע.
   ProdImg.box – תמונות בעריכת מוצר · ProdImg.thumb – תמונה קטנה ברשימת המלאי · ProdImg.shareIn – תמונות ששותפו מאפליקציה אחרת. */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const call=(n,d)=>{if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const on=()=>!!(window.__oxOn&&window.__oxOn());
const Q={L:[],i:0,last:null,up:0,ok:0,fail:0,sx:'',nq:'',busy:0,ld:0,k:''};
const uk=()=>String(SY&&SY.bizId||'')+'|'+String(SY&&SY.uid||'');
const fresh=()=>{const k=uk();if(Q.k&&Q.k!==k){Q.L.forEach(x=>x.u&&URL.revokeObjectURL(x.u));Object.assign(Q,{L:[],i:0,last:null,ok:0,fail:0,sx:'',nq:'',busy:0,ld:0})}Q.k=k}; /* משתמש או עסק אחר באותו טלפון – לא רואה תמונות של הקודם */
const O=()=>window.__ox||{};const prods=()=>O().P||[];const prod=id=>prods().find(p=>p.id===id);
const ims=p=>p&&Array.isArray(p.im)?p.im.filter(x=>/^[0-9a-f]{20}$/.test(x)):[];
const url=(pid,id,s)=>STB()+'/'+encodeURIComponent('products/app/'+SY.bizId+'/'+pid+'/'+id+(s?'_s':'')+'.jpg')+'?alt=media';
const er=e=>toast(e&&e.message||'הפעולה נכשלה');
const at=v=>cur().v===v;
/* הקטנה בטלפון לפני השליחה */
async function shrink(f){const u=URL.createObjectURL(f);try{const i=new Image();i.src=u;await i.decode();const k=Math.min(1,1400/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(i.naturalWidth*k));c.height=Math.max(1,Math.round(i.naturalHeight*k));const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(i,0,0,c.width,c.height);const d=c.toDataURL('image/jpeg',.86);c.width=c.height=0;return d.slice(d.indexOf(',')+1)}catch(e){throw new Error('התמונה לא נפתחה')}finally{URL.revokeObjectURL(u)}}
const setIm=(pid,im)=>{const p=prod(pid);if(p)p.im=im};
async function add(pid,f){const r=await call('prodImg',{op:'add',pid,b64:await shrink(f)});setIm(pid,r.im);return r}

/* ---------- תמונה קטנה ברשימת המלאי ---------- */
const thumb=p=>{const L=ims(p);return L.length?`<button type="button" data-a="piView" data-id="${esc(p.id)}" aria-label="התמונה של ${esc(p.name)}" style="border:0;padding:0;background:none;width:52px;height:52px;flex:none;cursor:pointer"><img src="${esc(url(p.id,L[0],1))}" alt="" loading="lazy" data-nozoom style="width:52px;height:52px;object-fit:cover;border-radius:8px;background:#fff"></button>`:''};
ACT.piView=el=>{const p=prod(el.dataset.id);if(!p)return;dlg(`<h3 style="overflow-wrap:anywhere">${esc(p.name)}</h3>${ims(p).map(i=>`<img src="${esc(url(p.id,i))}" alt="${esc(p.name)}" data-nozoom style="width:100%;border-radius:10px;background:#fff;margin-bottom:8px">`).join('')}<button type="button" class="btn w" data-a="closeDlg">סגור</button>`)};

/* ---------- בעריכת מוצר ---------- */
const boxIn=p=>{const L=ims(p);return `<b>תמונות המוצר</b><p class="note" style="margin:4px 0 8px">${L.length?'הראשונה היא התמונה הראשית. לקוח שמבקש תמונה בווצאפ מקבל אותה.':'עוד אין תמונה.'}</p>
 <div style="display:flex;flex-wrap:wrap;gap:10px">${L.map((i,n)=>`<div style="width:104px"><img src="${esc(url(p.id,i,1))}" alt="תמונה ${n+1}" data-nozoom style="width:104px;height:104px;object-fit:cover;border-radius:8px;background:#fff;border:${n?'1px solid var(--line)':'2px solid var(--acc)'}">${n?`<button type="button" class="btn g s w" data-a="piMain" data-p="${esc(p.id)}" data-id="${i}" style="margin-top:4px">לראשית</button>`:'<div class="note" style="text-align:center;margin-top:4px;min-height:36px">ראשית</div>'}<button type="button" class="btn g s w" data-a="piPhDel" data-p="${esc(p.id)}" data-id="${i}" style="margin-top:4px">הסרה</button></div>`).join('')}</div>
 ${L.length<5?`<label class="btn g w" style="margin-top:8px;min-height:48px;display:flex;align-items:center;justify-content:center;cursor:pointer">הוספת תמונה<input type="file" accept="image/*" multiple data-pi="box" data-p="${esc(p.id)}" hidden></label>`:'<p class="note">יש 5 תמונות – המקסימום.</p>'}`};
const box=p=>on()&&p?`<div class="card" id="piBox" data-id="${esc(p.id)}" style="margin:0 0 12px">${boxIn(p)}</div>`:'';
const boxRe=id=>{const b=document.getElementById('piBox'),p=prod(id);if(b&&p&&b.dataset.id===id)b.innerHTML=boxIn(p)};
async function many(pid,F){const b=document.getElementById('piBox');if(b&&b.dataset.id===pid)b.insertAdjacentHTML('beforeend','<p class="note">מעלה…</p>');let n=0;for(const f of F.slice(0,5))try{await add(pid,f);n++}catch(e){er(e);break}boxRe(pid);if(n)toast(n===1?'התמונה נשמרה':n+' תמונות נשמרו');if(at('piQ'))paint()}
const act=async(op,el)=>{const pid=el.dataset.p;el.disabled=true;try{const r=await call('prodImg',{op,pid,id:el.dataset.id});setIm(pid,r.im);boxRe(pid);toast(op==='del'?'התמונה הוסרה':'זו התמונה הראשית עכשיו')}catch(e){el.disabled=false;er(e)}};
ACT.piMain=el=>act('main',el);
ACT.piPhDel=el=>{if(el.dataset.y){act('del',el);return}el.dataset.y=1;el.textContent='בטוח? להסיר';el.style.color='var(--bad)';setTimeout(()=>{if(el.isConnected){delete el.dataset.y;el.textContent='הסרה';el.style.color=''}},5000)}; /* בלי חלון נוסף – הטופס של המוצר פתוח */

/* ---------- הרבה תמונות ---------- */
const nameQ=n=>{const s=String(n||'').replace(/\.[a-z0-9]{2,5}$/i,'').replace(/[_]+/g,' ').trim();const d=/\d{7,14}/.exec(s);if(d&&prods().some(p=>p.barcode===d[0]))return d[0];return /[א-ת]{2}/.test(s)&&!/^(תמונה|צילום|וואטסאפ|WhatsApp)/i.test(s)?s:''};
const addF=(F,go1)=>{fresh();const L=[...F].filter(f=>f&&/^image\//.test(f.type||'image/'));if(!L.length)return toast('לא נבחרו תמונות');const e=Q.i>=Q.L.length;Q.L.push(...L.map(f=>({f,n:f.name||'',u:''})));if(e)Q.sx=nameQ(Q.L[Q.i].n);toast(L.length===1?'נוספה תמונה':'נוספו '+L.length+' תמונות');if(go1||!at('piQ'))go('piQ');else rerender()};
let IX=null,IXP=null;
const find=q=>{q=String(q||'').trim();const P=prods();if(!q||!P.length)return [];if(IXP!==P){IXP=P;IX=window.ProdMatch?ProdMatch.index(P.filter(p=>p.on!==false)):null}return IX?ProdMatch.search(IX,q,{limit:12}).map(r=>r.p):P.filter(p=>String(p.name).includes(q)).slice(0,12)};
const hit=(p,a)=>`<button type="button" class="li" data-a="${a}" data-id="${esc(p.id)}">${ims(p).length?`<img src="${esc(url(p.id,ims(p)[0],1))}" alt="" loading="lazy" data-nozoom style="width:44px;height:44px;object-fit:cover;border-radius:6px;background:#fff;flex:none">`:''}<div class="m"><b style="overflow-wrap:anywhere">${esc(p.name)}</b><small>${p.barcode?esc(p.barcode)+' · ':''}${ims(p).length?'יש '+(ims(p).length===1?'תמונה אחת':ims(p).length+' תמונות'):'בלי תמונה'}</small></div></button>`;
const hitsH=()=>{if(!prods().length)return '<p class="note">טוען מוצרים…</p>';const L=find(Q.sx),l=Q.last&&prod(Q.last);return (l&&!Q.sx.trim()?`<p class="note" style="margin:0 0 6px">עוד תמונה של אותו פריט?</p>${hit(l,'piSet')}`:'')+(L.length?'<p class="note" style="margin:0 0 6px">נגיעה בפריט = זו התמונה שלו</p>'+L.map(p=>hit(p,'piSet')).join(''):Q.sx.trim()?'<p class="note">לא נמצא פריט. אפשר לנסות חלק מהשם או ברקוד.</p>':'')};
const noImg=()=>{const q=Q.nq.trim(),A=prods().filter(p=>p.on!==false&&!ims(p).length);const L=q?find(q).filter(p=>!ims(p).length):A;return{n:A.length,L:L.slice(0,30)}};
const noH=()=>{const N=noImg();return N.L.length?N.L.map(p=>`<div class="li" style="cursor:default"><div class="m"><b style="overflow-wrap:anywhere">${esc(p.name)}</b>${p.barcode?`<small>${esc(p.barcode)}</small>`:''}</div><label class="btn g s" style="flex:none;min-height:44px;display:flex;align-items:center;cursor:pointer" aria-label="הוספת תמונה ל${esc(p.name)}">הוספה<input type="file" accept="image/*" multiple data-pi="one" data-p="${esc(p.id)}" hidden></label></div>`).join(''):`<p class="note">${Q.nq.trim()?'לא נמצא מוצר בלי תמונה בשם הזה':'לכל המוצרים יש תמונה'}</p>`};
const stH=()=>`${Q.up?`מעלה ${Q.up}… `:''}${Q.ok?`✓ נשמרו ${Q.ok}`:''}${Q.fail?` · <span style="color:var(--bad)">${Q.fail} לא עלו וחזרו לסוף הרשימה</span>`:''}`;
function paint(){if(!at('piQ'))return;const s=document.getElementById('piSt');if(s)s.innerHTML=stH();const n=document.getElementById('piNo');if(n)n.innerHTML=noH();const c=document.getElementById('piNc');if(c)c.textContent='מוצרים בלי תמונה ('+noImg().n+')'}
V.piQ=()=>{const T='תמונות למוצרים';fresh();if(!on())return{t:T,h:'<div class="empty">אין לך הרשאה למוצרים, או שהתוספת לא פעילה בעסק</div>'};
 if(!prods().length&&!Q.busy&&Date.now()-Q.ld>20000&&window.__oxLoadAll){Q.busy=1;Q.ld=Date.now();window.__oxLoadAll().then(()=>{Q.busy=0;const x=Q.L[Q.i];if(x&&!Q.sx)Q.sx=nameQ(x.n);if(at('piQ'))rerender()}).catch(e=>{Q.busy=0;er(e)})}
 const x=Q.L[Q.i];if(x&&!x.u)x.u=URL.createObjectURL(x.f);
 return{t:T,s:x?'תמונה '+(Q.i+1)+' מתוך '+Q.L.length:'',h:`<label class="btn ${x?'g ':''}w" style="min-height:52px;display:flex;align-items:center;justify-content:center;cursor:pointer">${x?'להוסיף עוד תמונות':'בחירת תמונות מהגלריה'}<input type="file" accept="image/*" multiple data-pi="many" hidden></label>
 <p class="note" id="piSt" style="min-height:1.3em">${stH()}</p>
 ${x?`<div class="card"><img src="${x.u}" alt="התמונה לשיוך" data-nozoom style="display:block;width:100%;max-height:42vh;object-fit:contain;border-radius:10px;background:#fff">
 <label class="f" style="margin-top:10px"><span>איזה פריט זה? (שם או ברקוד)</span><input id="piSx" value="${esc(Q.sx)}" autocomplete="off" enterkeyhint="search"></label><div id="piH">${hitsH()}</div>
 <div class="row" style="gap:8px;margin-top:8px"><button type="button" class="btn g grow" data-a="piPhSkip">דילוג – אחר כך</button><button type="button" class="btn g grow" data-a="piDrop">לא צריך את התמונה</button></div></div><p class="note">תמונות שעוד לא שויכו נשמרות רק עד שסוגרים את האפליקציה.</p>`
 :`<div class="card"><p style="margin:0">בוחרים תמונות מהגלריה (אפשר הרבה יחד), או משתפים אותן לאפליקציה מכל מקום בטלפון (עד 20 בכל שיתוף) ובוחרים "תמונות למוצרים". כל תמונה מוצגת לבד: מחפשים את הפריט, נוגעים בו, והתמונה שלו.</p></div>
 <div class="sec"><h3 id="piNc">מוצרים בלי תמונה (${noImg().n})</h3></div><label class="f"><span>חיפוש</span><input id="piNx" value="${esc(Q.nq)}" autocomplete="off"></label><div id="piNo">${prods().length?noH():'<p class="note">טוען מוצרים…</p>'}</div>`}`}};
const next=()=>{const x=Q.L[Q.i];if(x&&x.u){URL.revokeObjectURL(x.u);x.u=''}Q.L.splice(Q.i,1);if(Q.i>=Q.L.length)Q.i=0;Q.sx=Q.L[Q.i]?nameQ(Q.L[Q.i].n):'';rerender();try{document.getElementById('main').scrollTop=0;scrollTo(0,0)}catch(e){}};
let chain=Promise.resolve(); /* העלאה אחת בכל פעם – לא מעמיס על הטלפון */
ACT.piSet=el=>{const x=Q.L[Q.i],pid=el.dataset.id;if(!x)return;const p=prod(pid);if(p&&ims(p).length>=5)return toast('לפריט הזה כבר יש 5 תמונות');Q.last=pid;Q.up++;const f=x.f,n=x.n,rt=x.r,k0=uk();next();
 chain=chain.then(()=>{if(uk()!==k0)throw new Error('המשתמש הוחלף, והתמונה לא נשמרה');return add(pid,f)}).then(()=>{Q.ok++;if(rt)Q.fail--},e=>{if(uk()!==k0){er(e);return}if(!rt)Q.fail++;Q.L.push({f,n,u:'',r:1});er(e)}).then(()=>{Q.up--;if(at('piQ')&&Q.L.length===1&&!document.getElementById('piSx'))rerender();else paint()})};
ACT.piPhSkip=()=>{const x=Q.L[Q.i];if(!x)return;if(Q.L.length<2)return toast('זו התמונה האחרונה');next();Q.L.push(x);Q.sx=nameQ(Q.L[Q.i].n);rerender()};
ACT.piDrop=()=>{const x=Q.L[Q.i];if(x&&x.r)Q.fail--;next()};
document.addEventListener('input',ev=>{const t=ev.target;if(!t)return;if(t.id==='piSx'){Q.sx=t.value;clearTimeout(Q.t);Q.t=setTimeout(()=>{const h=document.getElementById('piH');if(h)h.innerHTML=hitsH()},150)}else if(t.id==='piNx'){Q.nq=t.value;clearTimeout(Q.t);Q.t=setTimeout(()=>{const h=document.getElementById('piNo');if(h)h.innerHTML=noH()},150)}});
document.addEventListener('change',ev=>{const t=ev.target;if(!t||!t.dataset||!t.dataset.pi||!t.files||!t.files.length)return;const F=[...t.files];t.value='';if(t.dataset.pi==='many')addF(F);else many(t.dataset.p,F)});
/* שיתוף לאפליקציה: רק תמונות */
const shOk=items=>on()&&!!items&&items.length>0&&items.every(x=>x&&(!x.kind||x.kind==='doc')&&/^image\//.test(x.mime||''));
async function shareIn(items,P){toast('פותח תמונות למוצרים…');const F=[];let bad=0;for(const x of items)try{const d=await P.read({id:x.id});const b=du2b(d.dataURL);F.push(typeof File==='function'?new File([b],x.name||'',{type:b.type||x.mime}):Object.assign(b,{name:x.name||''}))}catch(e){bad++}if(bad)toast(bad+' תמונות לא נקראו');if(F.length)addF(F,1)}
window.ProdImg={thumb,box,shOk,shareIn,url,ims};
})();
