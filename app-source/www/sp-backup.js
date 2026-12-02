/* ספיישל פרינט – שלב 8: גיבוי ושחזור (תוספת sp). נטען אחרי bake-cost.js.
   גיבוי: SPBK.collect → שדה רשות spx בקובץ הגיבוי (כמו bkx של bake-cost.js) = {v,at,c:[{id,d}],p:[..],l:[..],g:{types,items,biz,mail}|null}
   (לקוחות spc, כרטיסיות spp, יומן spl, והגדרות spcfg/main בלי חיבור Gmail וללא אסימונים – אסימון Gmail לא נקרא ולא נשמר בגיבוי).
   רק מנהל ורק כשהתוספת דלוקה (bzF('sp') && bzB()). כשל באיסוף – הגיבוי ממשיך בלי spx (ה-try/catch ב-bkCollect).
   שחזור: השחזור הרגיל של האפליקציה לא נוגע בנתוני ספיישל פרינט. כפתור ייעודי קורא ל-spRestore (שרת, מנהל) בקבוצות של עד 100 מסמכים –
   השרת יוצר רק רשומות שחסרות (create), לא דורס ולא מוחק, ומאמת כל מסמך. שחזור כפול = הכול "כבר קיים". */
(function(){'use strict';
if(typeof ACT==='undefined'||typeof fsx!=='function'||typeof bzF!=='function'||typeof fnCall!=='function')return;
const ID=/^[A-Za-z0-9_-]{1,100}$/;
const feat=()=>{try{return !!(bzF('sp')&&bzB()&&!SY.mg)}catch(e){return false}};
const mgr=()=>{try{return isA()||!!(SY&&SY.sa)}catch(e){return false}};
const ok=x=>!!(x&&typeof x==='object'&&!Array.isArray(x)&&Array.isArray(x.c)&&Array.isArray(x.p)&&Array.isArray(x.l));
async function listAll(path){const out=[];let tk='';
 for(let i=0;i<1000;i++){const j=await fsx(path+'?pageSize=300'+(tk?'&pageToken='+encodeURIComponent(tk):''));((j&&j.documents)||[]).forEach(d=>out.push(d));tk=j&&j.nextPageToken;if(!tk)break}
 return out}
const plain=d=>{const d2={};Object.entries(d.fields||{}).forEach(([k,v])=>{const x=fvj(v);if(x!==null&&x!==undefined)d2[k]=x});return{id:idOf(d),d:d2}};
const CFG=['types','items','biz','mail','minp'];
let RST=null;
window.SPBK={
 collect:async()=>{if(!mgr()||!feat())return undefined;
  const[c,p,l,g]=await Promise.all([listAll('/spc'),listAll('/spp'),listAll('/spl'),fsx('/spcfg/main').catch(e=>{if(e&&e.code===404)return null;throw e})]);
  const cfg=g?plain(g).d:null,gx={};if(cfg)CFG.forEach(k=>{if(cfg[k]!==undefined)gx[k]=cfg[k]});
  return{v:1,at:Date.now(),c:c.map(plain).filter(x=>ID.test(x.id)),p:p.map(plain).filter(x=>ID.test(x.id)),l:l.map(plain).filter(x=>ID.test(x.id)),g:Object.keys(gx).length?gx:null}},
 pick:o=>o&&ok(o.spx)?o.spx:null,
 ok,
 note:r=>{const x=r&&r.spx;if(!ok(x)){RST=null;return''}RST=x;
  return`<p class="note">הגיבוי כולל גם נתוני ספיישל פרינט (${x.c.length} לקוחות, ${x.p.length} כרטיסיות, ${x.l.length} פעולות). השחזור הרגיל לא משנה אותם בענן.</p>${mgr()&&feat()&&(x.c.length+x.p.length+x.l.length)?'<button type="button" class="btn g w" style="margin:0 0 8px" data-a="spRst">לשחזר נתוני ספיישל פרינט (רק רשומות שחסרות בענן)</button>':''}`},
 restore:async x=>{const res={made:0,dup:0,bad:0};if(!mgr()||!feat()||!ok(x))return res;
  const run=async(s,docs)=>{for(let i=0;i<docs.length;i+=100){const r=await fnCall('spRestore',{s,docs:docs.slice(i,i+100)});res.made+=+r.made||0;res.dup+=+r.dup||0;res.bad+=+r.bad||0}};
  await run('spc',x.c);await run('spp',x.p);await run('spl',x.l);
  if(x.g)await run('cfg',[{id:'main',d:x.g}]);
  return res}};
ACT.spRst=async el=>{if(!RST)return;if(el)el.disabled=true;
 try{const r=await SPBK.restore(RST);toast('ספיישל פרינט: נוצרו '+r.made+(r.dup?', '+r.dup+' כבר קיימים (לא שונו)':'')+(r.bad?', '+r.bad+' נכשלו':''))}
 catch(e){toast(tkErr(e));if(el)el.disabled=false}};
})();
