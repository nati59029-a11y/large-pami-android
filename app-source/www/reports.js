/* REP – דוחות ניהוליים (3.12.2026, פרק 15 באפיון). קובץ עצמאי, נטען אחרי comm.js.
   V.rep: בחירת דוח, טווח (יום / שבוע / חודש / שנה / טווח מותאם) וסניף; טבלה; ייצוא ל-Excel (XLSX שכבר בפרויקט), CSV, PDF (html2pdf מ-vendor) והדפסה.
   החישוב בשרת (functions/reports.js, repRun) עם הגבלת טווח וכמות. עמודות כספיות (עלות, רווח) ודוחות רווחיות – מגיעים רק למנהל.
   כניסה: כפתור ברשימת ההזמנות (V.ox). */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const mgr=()=>isA()||!!(SY&&SY.sa);
const on=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders')&&(mgr()||wp('ord'));
const err=e=>toast(e&&e.message||'הפעולה נכשלה');
const day=t=>new Date(t).toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'});
const dHe=d=>{const p=String(d||'').split('-');return p.length===3?`${+p[2]}.${+p[1]}.${p[0]}`:''};
const REPS=[['sum','סיכום הזמנות'],['cust','מכירות לפי לקוח'],['emp','מכירות לפי עובד'],['oprof','רווחיות לפי הזמנה',1],['pprof','רווחיות לפי מוצר',1],['open','הזמנות פתוחות'],['late','הזמנות באיחור'],['unpaid','הזמנות שלא שולמו'],['cx','ביטולים וזיכויים'],['dlv','משלוחים'],['comm','עמלות'],['po','הזמנות רכש'],['short','חוסרים (זמין מתחת למינימום)'],['pop','מוצרים פופולריים'],['dead','מוצרים ללא תנועה']];
const PER=[['d','יום'],['w','שבוע'],['m','חודש'],['y','שנה'],['c','טווח מותאם']];
const Q={r:'sum',p:'m',from:'',to:'',br:'',d:null,busy:0,err:''};
function range(){const t=Date.now(),d=day(t);if(Q.p==='d')return[d,d];if(Q.p==='w')return[day(t-6*864e5),d];if(Q.p==='m')return[d.slice(0,8)+'01',d];if(Q.p==='y')return[d.slice(0,5)+'01-01',d];return[Q.from||d,Q.to||d]}
const repN=k=>(REPS.find(x=>x[0]===k)||[,''])[1];
const fmt=(v,f)=>v==null?'':f==='m'?'₪'+(+v).toLocaleString('he-IL',{maximumFractionDigits:2}):f==='d'?(v?new Date(v).toLocaleDateString('he-IL'):''):f==='n'?(+v).toLocaleString('he-IL',{maximumFractionDigits:3}):String(v);
const brN=id=>{const b=(brAll()||[]).find(x=>x.id===id);return b?b.name:id==='_'?'':id};
const cell=(c,x)=>c.k==='br'?brN(x[c.k]):fmt(x[c.k],c.f);
async function run(){const[from,to]=range();Q.busy=1;Q.err='';Q.d=null;rerender();
 try{Q.d=await fnCall('repRun',Object.assign({r:Q.r,from,to},Q.br?{br:Q.br}:{}))}catch(e){Q.err=e&&e.message||'הדוח נכשל'}finally{Q.busy=0;if(cur().v==='orep')rerender()}}

/* 16.12.2026: שם המסך orep (היה rep ודרס את מסך הדוחות הכספי V.rep של index.html – "דוח / PDF" בכרטיס ספק פתח את המסך הזה) */
V.orep=()=>{const T='דוחות';if(!on())return{t:T,h:'<div class="empty">אין לך הרשאה לדוחות</div>'};
 const reps=REPS.filter(x=>!x[2]||mgr()),brs=(brAll()||[]).filter(b=>b.on);const[from,to]=range();
 const sel=`<select class="f w" data-c="repR" style="min-height:44px">${reps.map(([k,l])=>`<option value="${k}"${Q.r===k?' selected':''}>${esc(l)}</option>`).join('')}</select>`;
 const per=`<div class="chips scroll-x nw" role="group" aria-label="טווח" style="margin-top:6px">${PER.map(([k,l])=>`<button type="button" class="chip${Q.p===k?' on':''}" data-a="repP" data-k="${k}">${l}</button>`).join('')}</div>`;
 const cus=Q.p==='c'?`<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><label class="note grow">מ-<input type="date" class="f w" data-c="repFrom" value="${esc(from)}"></label><label class="note grow">עד<input type="date" class="f w" data-c="repTo" value="${esc(to)}"></label></div>`:`<p class="note">${esc(dHe(from))}${from!==to?' – '+esc(dHe(to)):''}</p>`;
 const bsel=brs.length?`<select class="f w" data-c="repBr" style="margin-top:6px;min-height:44px"><option value="">כל הסניפים</option>${brs.map(b=>`<option value="${esc(b.id)}"${Q.br===b.id?' selected':''}>${esc(b.name)}</option>`).join('')}</select>`:'';
 let body='';
 if(Q.busy)body='<div class="empty">מחשב…</div>';else if(Q.err)body=`<div class="card"><p class="note">${esc(Q.err)}</p></div>`;
 else if(Q.d){const d=Q.d;
  body=`<div class="card"><b>${esc(repN(d.r))}</b><p class="note">${esc(dHe(d.from))}${d.from!==d.to?' – '+esc(dHe(d.to)):''}${d.br?' · '+esc(brN(d.br)):''} · ${d.n} שורות${d.more?' (מוצגות 500 הראשונות – צמצמו את הטווח)':''}${d.fin?'':' · בלי נתונים כספיים (למנהל בלבד)'}</p>
   <div class="row" style="gap:6px;flex-wrap:wrap"><button type="button" class="btn g s grow" data-a="repX" data-k="xlsx">${shLb('אקסל')}</button><button type="button" class="btn g s grow" data-a="repX" data-k="csv">${shLb('CSV')}</button><button type="button" class="btn g s grow" data-a="repX" data-k="pdf">${shLb('PDF')}</button><button type="button" class="btn g s grow" data-a="repX" data-k="print">הדפסה</button></div></div>
   ${d.rows.length?`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px"><tr>${d.cols.map(c=>`<th style="text-align:start;padding:4px;border-bottom:1px solid var(--line,#ccc)">${esc(c.l)}</th>`).join('')}</tr>${d.rows.map(x=>`<tr>${d.cols.map(c=>`<td style="padding:4px;border-bottom:1px solid var(--line,#eee)"${c.f==='m'||c.f==='n'?' dir="ltr"':''}>${esc(cell(c,x))}</td>`).join('')}</tr>`).join('')}</table></div>`:'<div class="empty">אין נתונים בטווח</div>'}`}
 return{t:T,h:`<div class="card">${sel}${per}${cus}${bsel}<button type="button" class="btn w" style="margin-top:8px" data-a="repGo">הצגת הדוח</button></div>`+body}};
CHG.repR=el=>{Q.r=el.value;Q.d=null;rerender()};
CHG.repBr=el=>{Q.br=el.value;Q.d=null};
CHG.repFrom=el=>{Q.from=el.value};
CHG.repTo=el=>{Q.to=el.value};
ACT.repP=el=>{if(el.dataset.k==='c'&&Q.p!=='c'){const[f,t]=range();Q.from=f;Q.to=t}Q.p=el.dataset.k;Q.d=null;rerender()};
ACT.repGo=()=>{if(!Q.busy)run()};
/* 4.12.2026: פתיחת דוח מהעוזר הניהולי (ai-assist.js) – אותו דוח ואותו טווח שהשרת חישב */
window.repOpen=(r,from,to)=>{if(!REPS.some(x=>x[0]===r))return go('orep');Q.r=r;Q.p='c';Q.from=from;Q.to=to;Q.d=null;go('orep');run()};

/* ---------- ייצוא ---------- */
const fname=ext=>`דוח-${repN(Q.d.r)}-${Q.d.from}${Q.d.from!==Q.d.to?'_'+Q.d.to:''}.${ext}`.replace(/[\\/:*?"<>|]/g,'-');
const aoa=()=>{const d=Q.d;return[d.cols.map(c=>c.l)].concat(d.rows.map(x=>d.cols.map(c=>c.k==='br'?brN(x[c.k]):c.f==='d'?(x[c.k]?new Date(x[c.k]).toLocaleDateString('he-IL'):''):x[c.k]==null?'':x[c.k])))};
let H2P=null;
function loadH2P(){if(window.html2pdf)return Promise.resolve();if(H2P)return H2P;
 H2P=new Promise((ok,no)=>{const s=document.createElement('script');s.src='vendor/html2pdf/html2pdf.bundle.min.js';s.onload=()=>ok();s.onerror=()=>{H2P=null;s.remove();no(new Error('טעינת רכיב ה-PDF נכשלה'))};document.head.appendChild(s)});return H2P}
async function pdfBuf(){await loadH2P();const d=Q.d,w=document.createElement('div');w.dir='rtl';w.style.cssText='font-family:sans-serif;color:#000;background:#fff;padding:6px;font-size:11px';
 const td='border:1px solid #999;padding:3px';
 w.innerHTML=`<h2 style="margin:0 0 4px">${esc(repN(d.r))}</h2><p style="margin:0 0 6px">${esc(dHe(d.from))}${d.from!==d.to?' – '+esc(dHe(d.to)):''}${d.br?' · '+esc(brN(d.br)):''}</p><table style="width:100%;border-collapse:collapse"><tr>${d.cols.map(c=>`<th style="${td};background:#eee">${esc(c.l)}</th>`).join('')}</tr>${d.rows.map(x=>`<tr>${d.cols.map(c=>`<td style="${td}">${esc(cell(c,x))}</td>`).join('')}</tr>`).join('')}</table>`;
 document.body.appendChild(w);
 try{return await window.html2pdf().set({margin:8,html2canvas:{scale:2},jsPDF:{unit:'mm',format:'a4',orientation:d.cols.length>5?'landscape':'portrait'},pagebreak:{mode:['css','legacy']}}).from(w).outputPdf('arraybuffer')}finally{w.remove()}}
const b64=buf=>{const u=new Uint8Array(buf);let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s)};
ACT.repX=async el=>{if(!Q.d||Q.x)return;const k=el.dataset.k;Q.x=1;el.disabled=true;
 try{
  if(k==='xlsx'){if(typeof XLSX==='undefined')throw new Error('רכיב ה-Excel לא נטען');const wb=XLSX.utils.book_new();wb.Workbook={Views:[{RTL:true}]};XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(aoa()),'דוח');await shareOut(fname('xlsx'),XLSX.write(wb,{bookType:'xlsx',type:'array'}),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}
  else if(k==='csv'){const q=v=>{const s=String(v==null?'':v);return /[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};await shareOut(fname('csv'),'﻿'+aoa().map(r=>r.map(q).join(',')).join('\r\n'),'text/csv;charset=utf-8')}
  else if(k==='pdf'){toast('מכין PDF…');await shareOut(fname('pdf'),new Uint8Array(await pdfBuf()),'application/pdf')}
  else{toast('מכין להדפסה…');const C=window.Capacitor,P=C&&C.isNativePlatform&&C.isNativePlatform()&&C.Plugins&&C.Plugins.PdfPrint;const buf=await pdfBuf();
   const oth=async()=>{if(P)await P.print({name:fname('pdf').replace(/\.pdf$/,''),data:b64(buf)});
   else{const u=URL.createObjectURL(new Blob([buf],{type:'application/pdf'}));const f=document.createElement('iframe');f.style.cssText='position:fixed;width:0;height:0;border:0';f.src=u;document.body.appendChild(f);f.onload=()=>{try{f.contentWindow.print()}catch(e){window.open(u)}setTimeout(()=>{f.remove();URL.revokeObjectURL(u)},60000)}}};
   if(!(window.A4P&&await A4P.go({name:repN(Q.d.r),pdf:async()=>new Uint8Array(buf),other:oth})))await oth()}}
 catch(e){err(e)}finally{Q.x=0;try{el.disabled=false}catch(e){}}};

/* ---------- כניסה ---------- */
{const f=V.ox;if(f)V.ox=()=>{const r=f();try{if(r&&r.h&&on()&&!r.h.includes('data-v="orep"')){const e='<button type="button" class="btn g s w" style="margin-top:6px" data-a="go" data-v="orep">דוחות</button>';const k='<div class="chips scroll-x nw" role="group" aria-label="סינון לפי סטטוס"';r.h=r.h.includes(k)?r.h.replace(k,e+k):r.h}}catch(e){}return r}}
})();
