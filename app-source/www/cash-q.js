/* CASH-Q (22.12.2026, שלב 3 של "עבודה בלי אינטרנט"): סגירת קופה ואישור הפקדה שנשלחו בלי חיבור נשמרים במכשיר ונשלחים לבד.
   - נשמר: כל מה שהטופס בנה (fields) + הצילומים (IndexedDB). החותמת t נקבעת ברגע השליחה (הכללים מקבלים רק זמן קרוב לשעון השרת).
   - שליחה: המסמך (עם zlast / סימון ההוצאות, commit אחד – כמו zcCommit ו-FRM.dpSend) ואז הצילומים. מזהה קבוע ו-exists:false – לא נוצרת כפילות.
   - האפליקציה על המסך – מכאן; לא על המסך או סגורה – אנדרואיד (LPS.exts).
   - הפקדה שאחת ההוצאות שלה כבר סומנה בהפקדה אחרת – השרת דוחה, לא דורסים; הפריט נשאר עם הסבר עד שמנסים שוב או מוחקים. */
(function(){
'use strict';
if(!window.LPS)return;
const NOW='__LP_NOW__',K=LK('lp-cashq');
const off=()=>navigator.onLine===false;
const offE=()=>{const e=new Error('אין חיבור לאינטרנט');e.offline=true;return e};
const all=()=>{try{const a=JSON.parse(localStorage.getItem(K));return Array.isArray(a)?a:[]}catch(e){return[]}};
const wr=a=>{if(a.length)localStorage.setItem(K,JSON.stringify(a));else localStorage.removeItem(K)};
const mine=()=>all().filter(x=>x.u===SY.uid);
const get=id=>mine().find(x=>x.id===id);
const upd=it=>{try{wr(all().map(x=>x.id===it.id&&x.u===it.u?it:x))}catch(e){}};
const fdel=async k=>{try{const d=await idb();await new Promise(z=>{const t=d.transaction('f','readwrite');t.objectStore('f').delete(k);t.oncomplete=z;t.onerror=z})}catch(e){}};
const drop=it=>{wr(all().filter(x=>!(x.id===it.id&&x.u===it.u)));fdel(it.f)};
const NM={zc:'סגירת קופה',dp:'אישור הפקדה'};
/* o: { k:'zc'|'dp', id, fields, nm, up (המסמך כבר נשלח, נשארו צילומים), reg,d,tm,op | ids }; all = 'PAGES:…' */
async function add(o,pics){const it=Object.assign({},o,{u:SY.uid,np:Math.ceil(pics.length/CH),f:'cq:'+o.id,at:Date.now()});await fput(it.f,pics);
 try{wr(all().filter(x=>!(x.id===it.id&&x.u===it.u)).concat(it))}catch(e){fdel(it.f);throw new Error('אין מקום לשמור במכשיר')}
 LPS.later();if(!off())setTimeout(flush,2000);return it}
const flds=(it,t)=>Object.assign({},it.fields,{t});
const base=(it)=>(it.k==='zc'?'/closings/':'/deposits/')+it.id;
/* המסמך כבר בענן? (תשובה של ניסיון קודם שאבדה). עובד לא קורא סגירות, אבל "הסגירה האחרונה" (zlast) מצביעה עליה */
async function there(it){try{if(it.k==='dp')return gv(await fsx(base(it)),'uid')===SY.uid;return gv(await fsx('/zlast/'+it.reg),'id')===it.id}catch(e){if(e.offline)throw e;return false}}
const dpWrites=(it,f)=>[{update:{name:docName('deposits/'+it.id),fields:f},currentDocument:{exists:false}}].concat(it.ids.map(c=>({update:{name:docName('cashout/'+c),fields:{dp:sv(it.id)}},updateMask:{fieldPaths:['dp']},currentDocument:{exists:true}})));
const part=(it,k,v)=>({method:'POST',body:JSON.stringify({fields:{data:sv(v.slice(k*CH,(k+1)*CH))}})});
/* 1 = נשלח, 2 = נשלח בלי הצילומים (עברו 15 דקות) */
async function one(it){const v=await fget(it.f);if(!v)throw Object.assign(new Error('הצילומים לא נמצאו במכשיר'),{no:1});
 if(!it.up){const f=flds(it,iv(Date.now()));
  try{if(it.k==='zc')await zcCommit(it.id,f,it.reg,it.d,it.tm,it.op);else await fsx(':commit',{method:'POST',body:JSON.stringify({writes:dpWrites(it,f)})})}
  catch(e){if(e.offline||!e.code||e.code>=500||e.code===429||e.code===401)throw e;
   if(!e.sent&&e.code!==409&&!(await there(it))){/* ייתכן שהסגירה כבר שם ולא ניתן לקרוא אותה: אם השרת מקבל צילום – היא קיימת */
    let ok=0;try{await fsx(base(it)+'/p?documentId=0',part(it,0,v));ok=1}catch(z){if(z.offline)throw z;ok=z.code===409}
    if(!ok)throw Object.assign(new Error(it.k==='dp'?'השרת לא קיבל את ההפקדה – ייתכן שאחת ההוצאות כבר סומנה בהפקדה אחרת':'השרת לא קיבל את הסגירה. בדוק עם המנהל אם היא הגיעה אליו'),{no:1})}}
  it.up=Date.now();upd(it)}
 for(let k=0;k<it.np;k++){try{await fsx(base(it)+'/p?documentId='+k,part(it,k,v))}catch(e){if(e.code===409)continue;if(e.code===403)return 2;throw e}}
 return 1}
function done(it,r){drop(it);DPQ.at=0;toast(NM[it.k]+' ('+it.nm+') '+(r===2?'נשלחה למנהל בלי הצילומים, כי עבר הזמן להעלאה. ספר למנהל':'נשלחה'));LPS.later();redraw()}
let FP=null;
function flush(){if(FP)return FP;if(off()||LPS.bg()||!mine().some(x=>!x.err))return Promise.resolve(0);
 FP=(async()=>{await LPS.sync();const u=SY.uid;let n=0;for(const x of mine().sort((a,b)=>a.at-b.at)){if(x.err||SY.uid!==u||!get(x.id))continue;try{const r=await one(x);done(x,r);n++}catch(e){if(e.no){x.err=e.message;upd(x);redraw()}if(e.offline)break}}return n})().catch(()=>0).then(n=>{FP=null;return n});return FP}
const redraw=()=>{try{const a=document.activeElement;if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))return;const v=cur().v;if((v==='zc'&&!(ZC&&(ZC.f||ZC.o||ZC.z.some(Boolean))))||(v==='dp'&&!(DP&&DP.pics.length)))rerender();else if(isW()&&document.body.classList.contains('wk')&&WS==='home')rerender()}catch(e){}};

/* ---------- אנדרואיד ----------
   סגירה: קודם עם zlast; אם לא התקבל (לא מתקדמת בזמן) – בלעדיו (S = סירוב לא עוצר). הצילום הראשון בלי S: אם הסגירה לא קיימת הוא נדחה, והפריט נשאר אצלנו */
LPS.exts.push({re:/^cq-/,items:()=>mine().filter(x=>!x.err).map(it=>({id:'cq-'+it.id,q:'cq',r:it,sig:it.id+(it.up?'u':''),make:async()=>{const v=await fget(it.f);if(!v)return null;const L=[],C=w=>L.push(['POST','TS',FSR()+':commit',JSON.stringify({writes:w})]);
   if(!it.up){const t={integerValue:NOW},f=flds(it,t);if(it.k==='dp'){C(dpWrites(it,f))}else{const cw={update:{name:docName('closings/'+it.id),fields:f},currentDocument:{exists:false}};
     C([cw,{update:{name:docName('zlast/'+it.reg),fields:{d:sv(it.d),tm:sv(it.tm||''),od:sv(it.op.od||''),otm:sv(it.op.otm||''),id:sv(it.id),uid:sv(SY.uid),t}}}]);C([cw])}}
   for(let k=0;k<it.np;k++)L.push(['POST','',FSB()+base(it)+'/p?documentId='+k,part(it,k,v).body]);return L}})),
 got:d=>{if(d.st!=='done'||d.uid!==SY.uid)return 0;const it=get(d.id.slice(3));if(!it)return 0;drop(it);DPQ.at=0;setTimeout(redraw,100);return 1}});

/* ---------- תצוגה ---------- */
const card=()=>{const L=mine();return L.length?`<div class="card" id="cqbar" role="status" style="border-color:var(--acc);margin-bottom:10px"><b>${L.length>1?L.length+' סגירות והפקדות ממתינות':(NM[L[0].k]+' אחת ממתינה').replace('אישור הפקדה אחת ממתינה','אישור הפקדה אחד ממתין')} לשליחה</b>${L.map(x=>`<p class="note" style="margin:4px 0 0${x.err?';color:var(--bad)':''}">${esc(NM[x.k]+' · '+x.nm)}${x.err?'<br>'+esc(x.err):''}</p>${x.err?`<div class="row" style="margin-top:6px"><button type="button" class="btn g s grow" data-a="cqRe" data-id="${esc(x.id)}">נסה שוב</button><button type="button" class="btn g s grow" data-a="cqRm" data-id="${esc(x.id)}">מחק מהמכשיר</button></div>`:''}`).join('')}<p class="note" style="margin:6px 0 8px">${L.some(x=>!x.err)?LPS.note():''}</p><button type="button" class="btn g s" data-a="cqNow">נסה לשלוח עכשיו</button></div>`:''};
ACT.cqNow=async()=>{if(off())return toast('אין חיבור לאינטרנט. '+LPS.note());toast('שולח…');await flush();rerender()};
ACT.cqRe=el=>{const x=get(el.dataset.id);if(!x)return;delete x.err;upd(x);ACT.cqNow()};
ACT.cqRm=el=>{const x=get(el.dataset.id);if(!x)return;ask('למחוק את '+NM[x.k]+' ('+x.nm+') מהמכשיר? היא לא תישלח, והצילומים יימחקו.',()=>{drop(x);LPS.later();rerender()},'כן, מחק')};
function wrap(){['zc','dp'].forEach(v=>{const f=V[v];if(f)V[v]=function(){const r=f.apply(this,arguments);try{const h=card();if(h&&r&&r.h)r.h=h+r.h}catch(e){}return r}});const c=LPS.card;LPS.card=()=>c()+card()}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wrap);else setTimeout(wrap,0);
window.CQ={off,add,flush,mine,n:()=>mine().length,ids:()=>new Set(mine().filter(x=>x.k==='dp').flatMap(x=>x.ids||[]))};
})();
