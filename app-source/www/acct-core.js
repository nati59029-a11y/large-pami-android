/* דוחות לרו"ח – ליבת חישוב טהורה (שלב 4א, 20.12.2026; החלטות בעל המוצר 13, 26–31). בלי DOM ובלי מסד.
   אותו קובץ בדיוק נטען באפליקציה (www/acct-core.js → window.ACCTC) ובשרת (functions/lib/acct-core.js). בדיקה מוודאת ששני העותקים זהים.
   הנתונים: אובייקט S של האפליקציה (או data מהגיבוי בענן): tx, cats, subs, fixTpl, fixOk, ownExp, stm, stl, psl. לא משנה אותם.
   רווח והפסד:
     - "לפי תאריך רישום" (ברירת המחדל, כמו "השוואות" היום): כל תנועה לפי t.date ו-t.amt. זיכוי = סכום שלילי, החזר כספי = 0 (כמו היום).
     - "לפי תאריך תשלום": חשבונית ספק / הוצאה קבועה שיש לה מעקב תשלומים (hasPay) – לפי התשלומים (pays: d, a; כולל קיזוז זיכוי);
       חשבונית שעוד לא שולמה לא נספרת. כל שאר התנועות (הכנסות, משכורות, הוצאה פשוטה) – לפי תאריך הרישום (אין להן תאריך תשלום נפרד).
     - בלי הפקדות (e_dep), ובלי משיכות בעלים כשהן לא נספרות כהוצאה (S.ownExp===false) – כמו ownOut באפליקציה.
     - משכורות = קטגוריות שההתנהגות שלהן 'emp'. הוצאות קבועות שעוד לא אושרו לחודש (כמו fixPending) – "צפוי", בסכום נפרד.
   מע"מ (תמיד לפי תאריך הרישום – תאריך החשבונית):
     - ברשומות אין שדה מע"מ. ההנחה (לא מאומת – לבדוק מול רו"ח): כל סכום כולל מע"מ בשיעור rate (ברירת מחדל 18%, כמו באפליקציה),
       והמע"מ = סכום × rate / (100 + rate).
     - עסקאות: כל ההכנסות, חוץ מקטגוריות שסומנו "בלי מע"מ" (nv). תשומות: הוצאות בלי משכורות, הפקדות ומשיכות בעלים, בלי קטגוריות nv,
       ובלי תעודות משלוח (dn), "שולם בלי חשבונית" (ni) ו"שולם – ממתין לחשבונית" (await) – אין עליהן חשבונית מס.
     - עוסק פטור – אין דיווח מע"מ. */
(function(root,f){const M=f();if(typeof module==='object'&&module.exports)module.exports=M;else root.ACCTC=M})(typeof self!=='undefined'?self:this,function(){
'use strict';
const VAT0=18;
const MON_RE=/^\d{4}-(0[1-9]|1[0-2])$/,DAY_RE=/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const FREQ=['m1','m2'];
const MAX_MONTHS=24;
const r2=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:(typeof v==='string'&&/^-?\d+(\.\d+)?$/.test(v.trim())?+v:0);
const okM=m=>typeof m==='string'&&MON_RE.test(m);
const okD=d=>typeof d==='string'&&DAY_RE.test(d);
function addM(m,n){let y=+m.slice(0,4),mo=+m.slice(5,7)-1+n;y+=Math.floor(mo/12);mo=((mo%12)+12)%12;return y+'-'+String(mo+1).padStart(2,'0')}
function months(from,to){const out=[];if(!okM(from)||!okM(to)||from>to)return out;for(let m=from;m<=to&&out.length<MAX_MONTHS;m=addM(m,1))out.push(m);return out}
/* התקופה שמכילה את החודש m. kind: m1 חודש, m2 חודשיים (ינואר–פברואר, מרץ–אפריל… כמו דיווח דו-חודשי), q רבעון, y שנה */
function per(kind,m){if(!okM(m))return null;const y=m.slice(0,4),mo=+m.slice(5,7);
 if(kind==='m2'){const s=mo%2?mo:mo-1;return{from:y+'-'+String(s).padStart(2,'0'),to:y+'-'+String(s+1).padStart(2,'0')}}
 if(kind==='q'){const s=Math.floor((mo-1)/3)*3+1;return{from:y+'-'+String(s).padStart(2,'0'),to:y+'-'+String(s+2).padStart(2,'0')}}
 if(kind==='y')return{from:y+'-01',to:y+'-12'};
 return{from:m,to:m}}
/* התקופה הקודמת / הבאה מאותו סוג */
function shift(kind,p,d){const n=kind==='m2'?2:kind==='q'?3:kind==='y'?12:1;return per(kind,addM(p.from,n*d))}
/* תקופת המע"מ האחרונה שהסתיימה, לפי החודש הנוכחי (cur = "YYYY-MM") */
function lastVat(freq,cur){const k=freq==='m2'?'m2':'m1';const p=per(k,cur);return p?per(k,addM(p.from,-1)):null}
function freqOf(v){return FREQ.includes(v)?v:'m1'}
function rateOf(v){const n=typeof v==='number'?v:NaN;return Number.isFinite(n)&&n>=0&&n<=100?n:VAT0}

function catMap(d){const m=new Map();for(const c of (d&&Array.isArray(d.cats)?d.cats:[]))if(c&&typeof c.id==='string')m.set(c.id,c);return m}
function subMap(d){const m=new Map();for(const s of (d&&Array.isArray(d.subs)?d.subs:[])){if(!s||typeof s.id!=='string')continue;m.set(s.id,s);if(Array.isArray(s.mrg))for(const x of s.mrg)if(typeof x==='string'&&!m.has(x))m.set(x,s)}return m}
const behOf=(C,t)=>{const c=C.get(t.cat);return c&&typeof c.beh==='string'?c.beh:'simple'};
const catName=(C,id)=>{const c=C.get(id);return c&&typeof c.name==='string'&&c.name?c.name:(id==='p_inc'||id==='p_exp'?'ממתין לסיווג':'ללא קטגוריה')};
const subNm=(Sm,t)=>t.sub?((Sm.get(t.sub)||{}).name||'—'):(typeof t.desc==='string'&&t.desc?t.desc:'—');
const ownOut=(d,t)=>t.cat==='e_dep'||(t.cat==='e_own'&&!!d&&d.ownExp===false);
const live=d=>(d&&Array.isArray(d.tx)?d.tx:[]).filter(t=>t&&!t.x&&(t.t==='inc'||t.t==='exp')&&okD(t.date));
/* כמו hasPay באפליקציה */
const hasPay=(C,t)=>t.t==='exp'&&['sup','fixed'].includes(behOf(C,t))&&(t.kind||'inv')==='inv'&&num(t.amt)>0;
const inR=(m,from,to)=>m>=from&&m<=to;

/* הוצאות קבועות שעוד לא אושרו (כמו fxApplies + fxState באפליקציה) */
function fixPend(d,m){const tx=d&&Array.isArray(d.tx)?d.tx:[],ok=d&&d.fixOk&&typeof d.fixOk==='object'?d.fixOk:{},ids=new Set(tx.map(t=>t&&t.id));
 return (d&&Array.isArray(d.fixTpl)?d.fixTpl:[]).filter(t=>t&&t.act!==false&&(!t.start||t.start<=m)&&(!t.end||t.end>=m)).filter(t=>{const k=ok[m+'|'+t.id];if(!k)return true;if(k.skip)return false;return !ids.has(k.e)})}

/* רווח והפסד. o: { from, to ("YYYY-MM"), mode: 'reg' | 'pay' } */
function pl(d,o){const from=o.from,to=o.to,mode=o.mode==='pay'?'pay':'reg',C=catMap(d);
 const inc=new Map(),exp=new Map();let sal=0,nSal=0,n=0;
 const add=(M,t,v)=>{const k=t.cat||'';const x=M.get(k)||M.set(k,{id:k,name:catName(C,k),amt:0,n:0}).get(k);x.amt+=v;x.n++};
 for(const t of live(d)){if(ownOut(d,t))continue;
  if(mode==='pay'&&hasPay(C,t)){let v=0,any=false;for(const p of Array.isArray(t.pays)?t.pays:[]){if(!p||!okD(p.d)||!inR(p.d.slice(0,7),from,to))continue;v+=num(p.a);any=true}
   if(any){add(exp,t,v);n++}continue}
  if(!inR(t.date.slice(0,7),from,to))continue;
  const v=num(t.amt);n++;
  if(t.t==='inc')add(inc,t,v);
  else if(behOf(C,t)==='emp'){sal+=v;nSal++}
  else add(exp,t,v)}
 const fin=M=>[...M.values()].map(x=>Object.assign(x,{amt:r2(x.amt)})).sort((a,b)=>b.amt-a.amt||String(a.name).localeCompare(String(b.name),'he'));
 const fix=[],S=subMap(d);for(const m of months(from,to))for(const t of fixPend(d,m)){fix.push({m,id:t.id,name:(typeof t.name==='string'&&t.name)||((S.get(t.sub)||{}).name)||'הוצאה קבועה',amt:r2(num(t.amt))})}
 const I=fin(inc),E=fin(exp),ti=r2(I.reduce((s,x)=>s+x.amt,0)),te=r2(E.reduce((s,x)=>s+x.amt,0)),ts=r2(sal),tf=r2(fix.reduce((s,x)=>s+x.amt,0));
 const profit=r2(ti-te-ts);
 return{from,to,mode,n,inc:{tot:ti,cats:I},exp:{tot:te,cats:E},sal:{tot:ts,n:nSal},fix:{tot:tf,items:fix},profit,profitExp:r2(profit-tf)}}

/* סיכום מע"מ. o: { from, to, rate, patur, nv: [מזהי קטגוריות בלי מע"מ] } */
function vat(d,o){const from=o.from,to=o.to;
 if(o.patur)return{from,to,patur:true};
 const r=rateOf(o.rate),C=catMap(d),nv=new Set(Array.isArray(o.nv)?o.nv.filter(x=>typeof x==='string'):[]);
 const part=v=>v*r/(100+r);
 let ib=0,eb=0,ni=0,ne=0;const ex={nvInc:0,nvExp:0,noInv:0,noInvN:0,lc:0,lcN:0};
 for(const t of live(d)){if(!inR(t.date.slice(0,7),from,to))continue;const v=num(t.amt);
  if(t.t==='inc'){if(nv.has(t.cat)){ex.nvInc+=v;continue}ib+=v;ni++;continue}
  const bh=behOf(C,t);if(t.cat==='e_dep'||t.cat==='e_own'||bh==='emp')continue;
  /* החזר הלוואה וחיוב כרטיס אשראי – אין עליהם חשבונית מס, לא נכנסים לתשומות */
  if(bh==='loan'||bh==='cc'){ex.lc+=v;ex.lcN++;continue}
  if(nv.has(t.cat)){ex.nvExp+=v;continue}
  /* "שולם בלי חשבונית" – אותו תנאי כמו niT באפליקציה */
  if(t.dn||t.ni===1||(t.ni!==0&&t.coa!=null&&!t.await)||t.await){ex.noInv+=v;ex.noInvN++;continue}
  eb+=v;ne++}
 const out=r2(part(ib)),inp=r2(part(eb)),due=r2(out-inp);
 return{from,to,patur:false,rate:r,incBase:r2(ib),expBase:r2(eb),nInc:ni,nExp:ne,out,inp,due,ex:{nvInc:r2(ex.nvInc),nvExp:r2(ex.nvExp),noInv:r2(ex.noInv),noInvN:ex.noInvN,lc:r2(ex.lc),lcN:ex.lcN}}}

/* שורות לקבצים (מערכים של תאים) */
function incRows(d,o){const C=catMap(d),S=subMap(d);return live(d).filter(t=>t.t==='inc'&&!ownOut(d,t)&&inR(t.date.slice(0,7),o.from,o.to)).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)
 .map(t=>[t.date,catName(C,t.cat),subNm(S,t),typeof t.inv==='string'?t.inv:'',r2(num(t.amt)),typeof t.note==='string'?t.note.slice(0,200):''])}
function salRows(d,o){const C=catMap(d),S=subMap(d);return live(d).filter(t=>t.t==='exp'&&behOf(C,t)==='emp'&&inR(t.date.slice(0,7),o.from,o.to)).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)
 .map(t=>[t.date,subNm(S,t),typeof t.plan==='string'?t.plan:t.date.slice(0,7),r2(num(t.amt)),typeof t.note==='string'?t.note.slice(0,200):''])}
/* חשבוניות הוצאה (תנועות הוצאה בלי משכורות, עם קובץ) בתקופה – לפי תאריך הרישום */
function invFiles(d,o){const C=catMap(d),S=subMap(d);return live(d).filter(t=>t.t==='exp'&&typeof t.file==='string'&&t.file&&behOf(C,t)!=='emp'&&!ownOut(d,t)&&inR(t.date.slice(0,7),o.from,o.to)).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)
 .map(t=>({id:t.file,date:t.date,name:subNm(S,t),inv:typeof t.inv==='string'?t.inv:'',amt:r2(num(t.amt))}))}
function pslFiles(d,o){return (d&&Array.isArray(d.psl)?d.psl:[]).filter(p=>p&&typeof p.f==='string'&&p.f&&okM(p.mon)&&inR(p.mon,o.from,o.to)).map(p=>({id:p.f,mon:p.mon,name:typeof p.name==='string'?p.name:''}))}
function stmOf(d,o){const L=(d&&Array.isArray(d.stm)?d.stm:[]).filter(m=>m&&(!okD(m.from)||m.from.slice(0,7)<=o.to)&&(!okD(m.to)||m.to.slice(0,7)>=o.from));
 const lines=(d&&Array.isArray(d.stl)?d.stl:[]).filter(l=>l&&okD(l.date)&&inR(l.date.slice(0,7),o.from,o.to)).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0).map(l=>[l.date,typeof l.acc==='string'?l.acc:'',typeof l.desc==='string'?l.desc:'',l.dir==='in'?'זכות':'חובה',r2(num(l.amt))]);
 return{files:L.filter(m=>typeof m.fid==='string'&&m.fid).map(m=>({id:m.fid,from:m.from||'',to:m.to||'',acc:m.acc||''})),lines}}
const KEYS=['inv','inc','pl','vat','pay','bank'];
const KEY_HE={inv:'חשבוניות הוצאה (קבצים)',inc:'רשימת הכנסות',pl:'רווח והפסד',vat:'סיכום מע"מ',pay:'משכורות ושעות',bank:'דפי בנק שהועלו'};
/* CSV עם BOM (נפתח נכון באקסל בעברית). תא שמתחיל ב-= + - @ – מקבל גרש בהתחלה (נגד נוסחאות בקובץ) */
function csv(head,rows){const c=v=>{let s=v==null?'':String(v);if(typeof v!=='number'&&/^[=+\-@\t\r]/.test(s))s="'"+s;return /[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};return '\ufeff'+[head].concat(rows).map(r=>r.map(c).join(',')).join('\r\n')+'\r\n'}
return{VAT0,FREQ,KEYS,KEY_HE,MAX_MONTHS,r2,addM,months,per,shift,lastVat,freqOf,rateOf,okM,okD,pl,vat,fixPend,incRows,salRows,invFiles,pslFiles,stmOf,csv}});
