/* הדפסת דפים רגילים (A4) למדפסת שמחוברת למחשב – 22.12.2026 (בקשת בעל העסק: Samsung M3820ND ליד מדפסת הדף האכיל).
   כל עובד ומנהל, מהטאבלט / הטלפון / המחשב: מבצעים ומחירים למדף, מסמכים ודוחות מהאפליקציה, וכל קובץ מהמכשיר (PDF, תמונות, Word, Excel).
   השולח: הכול הופך ל-PDF → Storage a4_tmp/{id}/doc.pdf → מסמך a4q/{id}: st 'up' → 'new' → 'taken' → 'done' / 'err'.
     by, at, n (עותקים), nm (שם), fit (true = קובץ מהמכשיר: מוקטן מעט כדי שלא ייחתך בשוליים; false = דף של האפליקציה, גודל מדויק).
   התחנה (המחשב עם המדפסת; הגדרה במכשיר lp-a4-prn: on, name, biz): תופסת עבודה (אטומי – updateTime), מורידה, מציירת כל עמוד (pdf.js, 400 DPI)
     ושולחת לעוזר ההדפסה שכבר מותקן במחשב (edb-helper, בלי שינוי בו) – עמוד = עבודה אחת ב-Windows. a4s/main = "דופק" (on, pr, hp, at).
     הלולאה נפרדת מזו של הדף האכיל: חסר נייר במדפסת אחת לא עוצר את השנייה.
   מי יכול: שליחה – כל עובד פעיל ומנהל. תחנה (תפיסה והורדה) – מנהל או עובד עם ההרשאה edb, כמו תחנת הדף האכיל (firestore.rules / storage.rules).
   23.12.2026 (בקשת בעל העסק): לפני כל הדפסה – חלון "כמה עותקים" (askN: הקלדה או חצים); שיתוף מאפליקציה אחרת – גם "הדפסה" (shareIn);
     ליד כל "שיתוף" של קובץ – כפתור הדפסה (pb): מריץ את אותה פעולת שיתוף, והקובץ שהיא מכינה הולך להדפסה במקום לחלון השיתוף (take / file).
   27.12.2026 (בקשת בעל העסק): חלון ההדפסה של הטלפון לא נפתח לבד. אין תחנה / אין אינטרנט – go() מסביר למה, ורק לחיצה על "הדפסה דרך המכשיר הזה" פותחת אותו (NOP).
     גם מיילים, שיחות וואטסאפ וקבצים שלהם (mbx.js) הולכים למדפסת החנות: htmlPdf. */
(function(root){
'use strict';
/* ---------- החלק הטהור (גם ל-Node: firebase/tests/a4-print.unit.test.js) ---------- */
const MM=25.4,PW=210,PH=297,SAFE=6; // SAFE – שוליים (מ"מ) לקבצים מהמכשיר: מדפסת לייזר לא מדפיסה כ-4 מ"מ מהקצה
// איך להניח עמוד (w×h, כל יחידה) על A4 לאורך. rot – עמוד לרוחב מסתובב. fit – בתוך השוליים; אחרת A4 מדויק (עמוד שאינו A4 – נכנס כולו). מחזיר מ"מ
function place(w,h,fit){const rot=w>h*1.02,a=rot?h:w,b=rot?w:h,isA4=Math.abs(a/b-PW/PH)<.012,m=fit||!isA4?SAFE:0,k=Math.min((PW-2*m)/a,(PH-2*m)/b);
 return{rot,w:a*k,h:b*k,x:(PW-a*k)/2,y:(PH-b*k)/2}}
// סוג הקובץ לפי השם והסוג: pdf | img | docx | xls | doc (Word ישן – לא נתמך) | ''
function kind(name,type){const n=String(name||'').toLowerCase(),t=String(type||'').toLowerCase();
 if(t==='application/pdf'||/\.pdf$/.test(n))return'pdf';if(/\.docx$/.test(n)||/wordprocessingml/.test(t))return'docx';if(/\.(xlsx|xlsm|xls|csv)$/.test(n)||/spreadsheetml|ms-excel|text\/csv/.test(t))return'xls';
 if(/\.doc$/.test(n)||t==='application/msword')return'doc';if(/^image\//.test(t)||/\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/.test(n))return'img';return''}
// חלוקת גובה ארוך לעמודים בלי לחתוך שורה: blank(y) = שורת פיקסלים ריקה. מחפש עד רבע עמוד אחורה. מחזיר [[y0,y1],…]
function cuts(H,page,blank){const out=[];let y=0;while(y<H-1){let e=Math.min(H,y+page);if(e<H){let k=e;const lo=y+Math.floor(page*.75);while(k>lo&&!blank(k))k--;if(k>lo)e=k}out.push([y,e]);y=e}return out.length?out:[[0,H]]}
// עמודי אקסל: חלוקת שורות לפי גובה. hs – גובה כל שורה
function rowsPages(hs,max){const P=[];let c=[],s=0;hs.forEach((h,i)=>{if(c.length&&s+h>max){P.push(c);c=[];s=0}c.push(i);s+=h});if(c.length)P.push(c);return P}
const ALIVE=6*60000,HV=4;/* HV – הגרסה הנוכחית של תוכנת ההדפסה במחשב ($HelperVer ב-tools/edb-helper/edb-helper.ps1) */const stnLive=(v,now)=>!!(v&&v.on===true&&v.hp!==false&&(now||Date.now())-(+v.at||0)<ALIVE);
const A4Q={HV,place,kind,cuts,rowsPages,stnLive};
if(typeof module!=='undefined'&&module.exports)module.exports=A4Q;
if(typeof window==='undefined'||typeof ACT==='undefined')return;

const E=()=>root.EdbSt,T='הדפסת קבצים ודפים',CK='lp-a4-prn',MAXB=30*1024*1024,DAY=864e5,DEF='M382',DPI=400,MAXP=100;
const nat=()=>!!(typeof shNat==='function'&&shNat());
const inBiz=()=>!!SY&&!!SY.refresh&&!SY.mg&&((typeof isA==='function'&&isA())||(typeof isW==='function'&&isW()));
const stOk=()=>!!(E()&&E().ok()); // מי שרשאי להפעיל תחנה
const cfg=()=>{let o={};try{o=JSON.parse(localStorage.getItem(CK)||'null')||{}}catch(e){}return{on:o.on===true&&o.biz===String(SY&&SY.bizId||''),name:String(o.name||DEF).slice(0,80),port:'17891'}};
const pre=()=>(typeof bzB==='function'&&bzB()?'b/'+SY.bizId+'/':'');
const fp=id=>pre()+'a4_tmp/'+id+'/doc.pdf';
const dec=d=>Object.assign({id:idOf(d)},Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,fvj(v)])));
const fld=o=>{const f={};for(const k in o){const v=o[k];f[k]=typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?{integerValue:String(Math.round(v))}:{stringValue:String(v)}}return f};
const patch=(id,f,x)=>fsx('/a4q/'+id+'?'+Object.keys(f).map(k=>'updateMask.fieldPaths='+k).join('&')+(x||'&currentDocument.exists=true'),{method:'PATCH',body:JSON.stringify({fields:fld(f)})});
const rid=()=>{const a='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',b=new Uint8Array(20);crypto.getRandomValues(b);return Array.from(b,x=>a[x%62]).join('')};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const em=e=>String(e&&e.message||e).slice(0,120);
const stUrl=id=>STB()+'/'+encodeURIComponent(fp(id));
const stDel=async id=>{try{await fetch(stUrl(id),{method:'DELETE',headers:{Authorization:'Firebase '+await tok()}})}catch(e){}};
const script=src=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>{s.remove();no(new Error('רכיב לא נטען'))};document.head.append(s)});
const redraw=()=>{try{if(cur().v==='a4')rerender()}catch(e){}};

/* ---------- התחנה בעסק (a4s/main), נשמר לדקה ---------- */
let SN={t:0,v:null,b:''},SE='';// SE – למה אין תחנה: '' – לא הוגדרה, 'net' – לא נבדק (תקשורת), 'perm' – אין הרשאה
async function stn(force){if(!inBiz())return null;const b=String(SY.bizId||'');if(!force&&SN.b===b&&Date.now()-SN.t<60000)return SN.v;let v=null;SE='';
 try{const d=await fsx('/a4s/main');v=d&&d.fields?dec(d):null}catch(e){if(!e||(e.code!==404&&e.code!==403)){SE='net';return SN.b===b?SN.v:null}if(e.code===403)SE='perm'}SN={t:Date.now(),v,b};return v}

/* ---------- יצירת PDF ---------- */
const cvJ=(c,q)=>c.toDataURL('image/jpeg',q||.92);
const page=(px)=>{const c=document.createElement('canvas');c.width=Math.round(PW*px);c.height=Math.round(PH*px);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);return{c,g}};
const mk=(J,px)=>shMkPdf(J,Math.round(PW*px),Math.round(PH*px));
// תמונות → עמוד לכל תמונה, בתוך השוליים; תמונה לרוחב מסתובבת
async function imgsPdf(L){const px=8,out=[];
 for(const u of L){const im=new Image();await new Promise((ok,no)=>{im.onload=ok;im.onerror=()=>no(new Error('התמונה לא נפתחת במכשיר הזה'));im.src=u});
  const {c,g}=page(px),p=place(im.naturalWidth,im.naturalHeight,true);g.imageSmoothingQuality='high';g.save();g.translate((p.x+p.w/2)*px,(p.y+p.h/2)*px);if(p.rot)g.rotate(-Math.PI/2);
  const w=(p.rot?p.h:p.w)*px,h=(p.rot?p.w:p.h)*px;g.drawImage(im,-w/2,-h/2,w,h);g.restore();out.push(cvJ(c,.88));c.width=c.height=0}
 return mk(out,px)}
/* Word (docx): docx-preview בונה את העמודים ב-HTML, וכל עמוד מצויר בדפדפן עצמו (SVG foreignObject – העברית יוצאת כמו במסך) */
async function docxPdf(blob){if(!root.JSZip)await script('vendor/docx/jszip.min.js');if(!root.docx)await script('vendor/docx/docx-preview.min.js');
 const fr=document.createElement('div');fr.style.cssText='position:absolute;left:-20000px;top:0;width:1200px;background:#fff;color:#000;all:initial;position:absolute;left:-20000px;top:0';document.body.append(fr);
 const px=8,css=MM/96,out=[]; // css – מ"מ לפיקסל CSS
 try{await root.docx.renderAsync(blob,fr,fr,{className:'dx',inWrapper:false,breakPages:true,ignoreLastRenderedPageBreak:false,useBase64URL:true,renderChanges:false,renderComments:false,experimental:true});
  // טבלה מימין לשמאל (bidiVisual) – docx-preview לא מכיר: לפי הסדר במסמך, רק כשמספר הטבלאות זהה
  try{const z=await root.JSZip.loadAsync(blob),d=new DOMParser().parseFromString(await z.file('word/document.xml').async('string'),'application/xml'),A=[...d.getElementsByTagName('w:tbl')],H=[...fr.querySelectorAll('article table')];
   if(A.length===H.length)A.forEach((t,i)=>{const p=[...t.children].find(x=>x.nodeName==='w:tblPr'),b=p&&[...p.children].find(x=>x.nodeName==='w:bidiVisual');if(b&&!/^(0|false|off)$/.test(b.getAttribute('w:val')||'')){H[i].style.direction='rtl';for(const r of H[i].rows)for(const c of r.cells)c.style.direction='ltr'}})}catch(e){}
  try{await document.fonts.ready}catch(e){}await sleep(150);
  const sty=[...fr.querySelectorAll('style')].map(s=>s.textContent).join('\n'),S=[...fr.querySelectorAll('section')];if(!S.length)throw new Error('הקובץ ריק');
  for(const s of S){if(out.length>=MAXP)break;const cs=getComputedStyle(s),W=Math.ceil(s.offsetWidth),H=Math.ceil(s.scrollHeight),mt=parseFloat(cs.paddingTop)||0,mb=parseFloat(cs.paddingBottom)||0;
   const land=parseFloat(cs.width)>(parseFloat(s.style.minHeight)?parseFloat(s.style.minHeight)*96/72:1e9),pageH=Math.round(land?W*PW/PH:W*PH/PW),k=Math.min(2.5,16000/H);
   const n=s.cloneNode(true);n.style.margin='0';n.style.boxShadow='none';n.style.width=W+'px';n.style.boxSizing='border-box';
   const x=new XMLSerializer().serializeToString(n),svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${W*k}" height="${H*k}" viewBox="0 0 ${W} ${H}"><foreignObject x="0" y="0" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml" style="background:#fff;color:#000"><style>${sty.replace(/&/g,'&amp;').replace(/</g,'&lt;')}</style>${x}</div></foreignObject></svg>`;
   const im=new Image();await new Promise((ok,no)=>{im.onload=ok;im.onerror=()=>no(new Error('העמוד לא נבנה'));im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)});
   const c=document.createElement('canvas');c.width=Math.round(W*k);c.height=Math.round(H*k);const g=c.getContext('2d',{willReadFrequently:true});g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0);
   // עמוד אחד – כמו שהוא; ארוך יותר (אין בקובץ סימון עמודים) – נחתך בין השורות, עם השוליים של המסמך בכל עמוד
   const P=H<=pageH*1.03?[[0,c.height]]:cuts(Math.max(1,H-mt-mb)*k|0,(pageH-mt-mb)*k|0,y=>{const d=g.getImageData(0,Math.round(mt*k)+y,c.width,1).data;for(let i=0;i<d.length;i+=16)if(d[i]<235)return false;return true}).map(([a,b])=>[a+Math.round(mt*k),b+Math.round(mt*k)]);
   for(const [a,b] of P){const q=page(px),lr=land,pw=lr?PH:PW;const z=pw*px/c.width;q.g.imageSmoothingQuality='high';q.g.save();if(lr){q.g.translate(0,PH*px);q.g.rotate(-Math.PI/2)}
    q.g.drawImage(c,0,a,c.width,b-a,0,P.length>1?mt*k*z:0,pw*px,(b-a)*z);q.g.restore();out.push(cvJ(q.c));q.c.width=q.c.height=0}
   c.width=c.height=0}
  return mk(out,px)}
 finally{fr.remove()}}
/* Excel / CSV: כל גיליון גלוי – טבלה. רוחב העמודות מהקובץ, הדף נבחר לאורך או לרוחב, והשורות עוברות לעמוד הבא בשלמותן. בלי צבעים (המדפסת שחור-לבן) */
async function xlsPdf(blob,name){if(typeof XLSX==='undefined')throw new Error('רכיב ה-Excel לא נטען');
 const buf=new Uint8Array(await blob.arrayBuffer());let wb;
 if(/\.csv$/i.test(name||'')){let t=new TextDecoder('utf-8').decode(buf);if(/\uFFFD/.test(t))t=new TextDecoder('windows-1255').decode(buf);wb=XLSX.read(t.replace(/^\uFEFF/,''),{type:'string',raw:true})}else wb=XLSX.read(buf,{type:'array',cellStyles:true,cellDates:false});
 const px=8,out=[],info=wb.Workbook||{},heb=/[\u0590-\u05FF]/;
 const m=document.createElement('canvas').getContext('2d'),FS=3.6,font=(z,b)=>(b?'bold ':'')+z*px+'px Arial, "Noto Sans Hebrew", sans-serif'; // FS – גובה האות במ"מ
 for(let si=0;si<wb.SheetNames.length;si++){if(((info.Sheets||[])[si]||{}).Hidden)continue;const ws=wb.Sheets[wb.SheetNames[si]];if(!ws||!ws['!ref'])continue;
  const R=XLSX.utils.decode_range(ws['!ref']),cell=(r,c)=>{const x=ws[XLSX.utils.encode_cell({r,c})];return x?String(x.w!=null?x.w:x.v==null?'':x.v).trim():''};
  let r1=-1,c1=-1;for(let r=R.s.r;r<=Math.min(R.e.r,20000);r++)for(let c=R.s.c;c<=Math.min(R.e.c,200);c++)if(cell(r,c)){r1=Math.max(r1,r);c1=Math.max(c1,c)}if(r1<0)continue;
  const hid=(a,i)=>!!((ws[a]||[])[i]||{}).hidden,C=[],Rw=[];for(let c=R.s.c;c<=c1;c++)if(!hid('!cols',c))C.push(c);for(let r=R.s.r;r<=r1;r++)if(!hid('!rows',r))Rw.push(r);if(!C.length||!Rw.length)continue;
  const rtl=((info.Views||[])[0]||{}).RTL===true||(/\.csv$/i.test(name||'')&&Rw.slice(0,20).some(r=>C.some(c=>heb.test(cell(r,c)))));
  const cw=C.map(c=>{const o=(ws['!cols']||[])[c];m.font=font(FS);if(o&&(o.wpx||o.width))return Math.max(6,(o.wpx||o.width*7)*MM/96);let w=8;for(const r of Rw.slice(0,300)){const t=cell(r,c);if(t)w=Math.max(w,m.measureText(t).width/px+3)}return Math.min(70,w)});
  const tot=cw.reduce((a,b)=>a+b,0),land=tot>(PW-2*SAFE)*1.15,W=(land?PH:PW)-2*SAFE-2,Hh=(land?PW:PH)-2*SAFE-2,k=Math.min(1,W/tot),fs=Math.max(1.5,FS*k),pad=.9*k,lh=fs*1.3;const X=[];cw.reduce((a,b,i)=>{X[i]=a;return a+b*k},0);
  const mg={},cov=new Set();for(const z of ws['!merges']||[]){mg[z.s.r+'|'+z.s.c]=z;for(let r=z.s.r;r<=z.e.r;r++)for(let c=z.s.c;c<=z.e.c;c++)if(r!==z.s.r||c!==z.s.c)cov.add(r+'|'+c)}
  const wid=(r,c)=>{const z=mg[r+'|'+c],e=z?z.e.c:c;return C.reduce((a,x,i)=>x>=c&&x<=e?a+cw[i]*k:a,0)};
  const wrap=(t,w)=>{m.font=font(fs);const L=[];for(const ln of t.split(/\r?\n/)){let q='';for(const wd of ln.split(' ')){const n=q?q+' '+wd:wd;if(q&&m.measureText(n).width>w*px){L.push(q);q=wd}else q=n}L.push(q)}return L.slice(0,40)};
  const TX={},hs=Rw.map(r=>{let n=1;for(const c of C){if(cov.has(r+'|'+c))continue;const t=cell(r,c);if(!t)continue;const x=ws[XLSX.utils.encode_cell({r,c})],L=x.t==='n'?[t]:wrap(t,wid(r,c)-2*pad);TX[r+'|'+c]={L,num:x.t==='n'};n=Math.max(n,L.length)}return n*lh+2*pad});
  const P=rowsPages(hs,Hh);if(out.length+P.length>MAXP)throw new Error('הקובץ ארוך מדי (יותר מ-'+MAXP+' עמודים)');
  for(const rows of P){const q=page(px),g=q.g;if(land){g.translate(0,PH*px);g.rotate(-Math.PI/2)}g.translate((SAFE+1)*px,(SAFE+1)*px);const TW=tot*k,x0=rtl?W-TW:0;let y=0;g.strokeStyle='#555';g.lineWidth=.15*px;g.fillStyle='#000';g.textBaseline='middle';
   for(const i of rows){const r=Rw[i];C.forEach((c,j)=>{if(cov.has(r+'|'+c))return;const w=wid(r,c),z=mg[r+'|'+c];let h=hs[i];if(z)for(const i2 of rows)if(i2>i&&Rw[i2]<=z.e.r)h+=hs[i2];
     const x=x0+(rtl?TW-X[j]-w:X[j]);g.strokeRect(x*px,y*px,w*px,h*px);const o=TX[r+'|'+c];if(!o)return;
     g.save();g.beginPath();g.rect(x*px,y*px,w*px,h*px);g.clip();const right=o.num||heb.test(o.L.join(''))||rtl;g.direction=heb.test(o.L.join(''))?'rtl':'ltr';g.textAlign=z?'center':right?'right':'left';
     g.font=font(fs);if(o.num){const mw=m.font=g.font,tw=g.measureText(o.L[0]).width/px;if(mw&&tw>w-2*pad)g.font=font(fs*(w-2*pad)/tw)}
     const ty=y+(h-o.L.length*lh)/2+lh/2;o.L.forEach((t,n)=>g.fillText(t,(z?x+w/2:right?x+w-pad:x+pad)*px,(ty+n*lh)*px));g.restore()});y+=hs[i]}
   out.push(cvJ(q.c));q.c.width=q.c.height=0}}
 if(!out.length)throw new Error('אין בקובץ נתונים להדפסה');return mk(out,px)}
/* HTML (מייל, שיחת וואטסאפ, קובץ טקסט) → עמודי A4. התוכן לא מהימן: נמדד ב-iframe בלי סקריפטים ועם CSP, ומצויר כתמונת SVG (שם אין סקריפטים ואין רשת) */
async function htmlPdf(h,css){const px=8,MG=12,W0=Math.round((PW-2*MG)*96/MM),CSP="default-src 'none'; style-src 'unsafe-inline'; img-src data:",XH='http://www.w3.org/1999/xhtml';
 const f=document.createElement('iframe');f.setAttribute('sandbox','allow-same-origin');f.style.cssText='position:absolute;left:-20000px;top:0;border:0;width:'+W0+'px;height:600px';
 try{await new Promise((ok,no)=>{f.onload=ok;setTimeout(()=>no(new Error('התוכן לא נטען')),20000);f.srcdoc=`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><style>${css||''}</style></head><body dir="rtl">${h}</body></html>`;document.body.append(f)});
  const D=f.contentDocument,B=D.body,add=D.createElement('style');add.textContent='body{margin:0!important;background:#fff;display:flow-root!important;height:auto!important}';D.head.append(add);
  B.querySelectorAll('script,link,meta,base,title,iframe,object,embed,video,audio,noscript').forEach(e=>e.remove());
  B.querySelectorAll('img').forEach(e=>{if(!/^data:image\//i.test(e.getAttribute('src')||''))e.remove();else e.removeAttribute('srcset')});
  // שמות שלא תקינים ב-XML (למשל o:p של Outlook) – אחרת העמוד לא מצויר
  for(const e of [...B.querySelectorAll('*')])if(e.namespaceURI===XH&&!/^[a-z][\w.-]*$/i.test(e.localName)){const n=D.createElement('span');n.append(...e.childNodes);e.replaceWith(n)}
  for(const e of [B,...B.querySelectorAll('*')])for(const a of [...e.attributes])if(!/^[a-z_][\w.-]*$/i.test(a.name)||/^(on|xmlns)/i.test(a.name))e.removeAttribute(a.name);
  const W=Math.min(2000,Math.max(W0,D.documentElement.scrollWidth));f.style.width=W+'px';await sleep(60);
  const H=Math.max(1,Math.ceil(Math.max(B.scrollHeight,B.getBoundingClientRect().height))),pg=Math.floor(W*(PH-2*MG)/(PW-2*MG)),k=(PW-2*MG)*px/W;if(H/pg>MAXP)throw new Error('ארוך מדי להדפסה (יותר מ-'+MAXP+' עמודים)');
  const st=D.createElement('style');st.textContent=[...D.head.querySelectorAll('style')].map(x=>x.textContent).join('\n');B.prepend(st);B.style.width=W+'px';
  const x=new XMLSerializer().serializeToString(B).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,''),out=[];
  for(let y=0;y<H;){const hh=Math.min(pg,H-y),cw=Math.round(W*k),ch=Math.max(1,Math.round(hh*k));
   const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}" viewBox="0 ${y} ${W} ${hh}"><foreignObject x="0" y="0" width="${W}" height="${H}">${x}</foreignObject></svg>`,im=new Image();
   await new Promise((ok,no)=>{im.onload=ok;im.onerror=()=>no(new Error('העמוד לא נבנה'));im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)});
   const c=document.createElement('canvas');c.width=cw;c.height=ch;const g=c.getContext('2d',{willReadFrequently:true});g.fillStyle='#fff';g.fillRect(0,0,cw,ch);g.drawImage(im,0,0,cw,ch);
   let e=ch;if(y+hh<H)e=cuts(ch+Math.ceil(ch*.5),ch-1,r=>{const d=g.getImageData(0,Math.min(r,ch-1),cw,1).data;for(let i=0;i<d.length;i+=16)if(d[i]<235)return false;return true})[0][1]; // לא חותכים באמצע שורה
   const q=page(px);q.g.drawImage(c,0,0,cw,e,MG*px,MG*px,cw,e);out.push(cvJ(q.c));q.c.width=q.c.height=c.width=c.height=0;y=e>=ch?y+hh:y+e/k;if(out.length>MAXP)throw new Error('ארוך מדי להדפסה (יותר מ-'+MAXP+' עמודים)')}
  return mk(out,px)}
 finally{f.remove()}}
const rdU=b=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(new Error('הקובץ לא נקרא'));r.readAsDataURL(b)});
async function toPdf(f){const k=kind(f.name,f.type);
 if(k==='pdf'){const u=new Uint8Array(await f.arrayBuffer());if(String.fromCharCode(...u.slice(0,1024)).indexOf('%PDF')<0)throw new Error('הקובץ אינו PDF תקין');return u}
 if(k==='img')return imgsPdf([await rdU(f)]);if(k==='docx')return docxPdf(f);if(k==='xls')return xlsPdf(f,f.name);
 throw new Error(k==='doc'?'קובץ Word ישן (doc). פתחו ב-Word ושמרו כ-docx או כ-PDF':'סוג קובץ שלא ניתן להדפיס (אפשר: PDF, תמונה, Word, Excel)')}
const openPdf=async u=>{const L=await root.LP_PDF.load();try{return await L.getDocument({data:u.slice()}).promise}catch(e){throw new Error(e&&e.name==='PasswordException'?'הקובץ נעול בסיסמה':'הקובץ לא נפתח')}};

/* ---------- העבודות ששלחתי ---------- */
const mk1=()=>'lp-a4-mine|'+String(SY&&SY.bizId||'')+'|'+String(SY&&SY.uid||'');
const mine=()=>{try{const L=JSON.parse(localStorage.getItem(mk1())||'[]');return Array.isArray(L)?L.filter(x=>x&&x.id):[]}catch(e){return[]}};
const mineW=L=>{try{localStorage.setItem(mk1(),JSON.stringify(L.slice(-20)))}catch(e){}};
const mineUp=(id,o)=>{const L=mine(),x=L.find(y=>y.id===id);if(x)Object.assign(x,o);else L.push(Object.assign({id,t:Date.now()},o));mineW(L);bn()};
const OTH=new Map(); // id → הדפסה במדפסת אחרת (הדרך הרגילה), כל עוד הקובץ בזיכרון
const fin=s=>s==='done'||s==='err';
const HOW={'paper-out':'להכניס נייר A4 למגש. אם ההדפסה לא ממשיכה לבד – ללחוץ "מילאתי נייר".',jam:'לפתוח את המדפסת, להוציא את הדף התקוע ולסגור. ההדפסה תמשיך לבד.',door:'לסגור את המכסה. ההדפסה תמשיך לבד.',ink:'להחליף טונר.',offline:'להדליק את המדפסת ולבדוק את כבל ה-USB.',paused:'בתור ההדפסה של Windows ללחוץ "המשך".',error:'לבדוק מה כתוב במסך של המדפסת.'};
const TT={'paper-out':'חסר נייר במדפסת','jam':'נייר תקוע במדפסת',door:'מכסה המדפסת פתוח',ink:'נגמר הטונר במדפסת',offline:'המדפסת כבויה או מנותקת',paused:'ההדפסה מושהית במחשב',error:'תקלה במדפסת'};
/* 23.12.2026: Windows נתקע על "חסר נייר" גם אחרי שמילאו. "מילאתי נייר – המשך": העוזר במחשב מאפס את החיבור למדפסת (edb-helper v3, /reset).
   מהטאבלט: מסמך a4q קטן בשם KICK (בלי קובץ, בלי שינוי בחוקים) שהתחנה קולטת בזמן שהיא ממתינה. התחנה גם מנסה פעם אחת לבד אחרי 3 דקות */
const KICK='__paper',KC=['paper-out','offline','error','jam','door'];
const kickB=(c,a)=>KC.includes(c)?`<button class="btn grow" data-a="${a}">${c==='paper-out'?'מילאתי נייר – המשך':'טיפלתי – המשך'}</button>`:'';
let KT=0;
ACT.a4Kick=async el=>{if(Date.now()-KT<15000)return toast('כבר נשלח למחשב. ממתינים…');KT=Date.now();const id=rid();
 try{await fsx('/a4q?documentId='+id,{method:'POST',body:JSON.stringify({fields:fld({by:SY.uid,at:Date.now(),st:'up',n:1,nm:KICK,fit:false})})});await patch(id,{st:'new'});toast('נשלח למחשב. ההדפסה אמורה להמשיך תוך כדקה')}catch(e){KT=0;return toast('לא נשלח: '+em(e))}
 const del=async n=>{try{await fsx('/a4q/'+id,{method:'DELETE'})}catch(e){if(n)setTimeout(()=>del(n-1),60000)}};setTimeout(()=>del(5),60000)};
function view(x){const c=String(x.code||'');if(x.st==='done')return['#2fae5b','הודפס בהצלחה',''];if(x.st==='err')return['#e0483e',c==='canceled'?'ההדפסה בוטלה':'ההדפסה נכשלה',c==='canceled'?'':x.msg||''];
 if(x.st==='taken'&&TT[c])return['#e6a21a',TT[c],x.msg&&x.msg!==TT[c]?x.msg:HOW[c]];return['var(--acc)',x.st==='up'?'שולח למדפסת…':x.st==='new'?'ממתין למחשב של המדפסת':'מדפיס…',x.st==='taken'?x.msg||'':'']}
let ARM='';
/* 28.12.2026 (בקשת בעל העסק): מזעור וגרירה של חלון ההדפסה. MIN – ממוזער לכפתור קטן, עד שאין עוד הדפסות ברשימה.
   POS – המקום במסך כחלק (0–1) מהשטח הפנוי, נשמר במכשיר: כך החלון תמיד כולו בתוך המסך, גם בסיבוב וגם כשהגודל משתנה. null – המקום הרגיל */
let MIN=0,DR=null;const PK='lp-a4-pos',c01=v=>Math.max(0,Math.min(1,v));
let POS=(()=>{try{const p=JSON.parse(localStorage.getItem(PK));return p&&Number.isFinite(p.x)&&Number.isFinite(p.y)?{x:c01(p.x),y:c01(p.y)}:null}catch(e){return null}})();
const sT='env(safe-area-inset-top,0px)',sB='env(safe-area-inset-bottom,0px)';
const posCss=p=>`left:calc(8px + ${p.x}*(100% - 16px));top:calc(${sT} + 8px + ${p.y}*(100% - 16px - ${sT} - ${sB}));bottom:auto;transform:translate(${-p.x*100}%,${-p.y*100}%);`;
function drag(e){if(!e||e._dr)return;e._dr=1;let sup=0;
 e.addEventListener('pointerdown',v=>{sup=0;if(DR||v.button||!v.target.closest('[data-dr]'))return;const r=e.getBoundingClientRect(),c=getComputedStyle(e),t=parseFloat(c.scrollMarginTop)||0,b=parseFloat(c.scrollMarginBottom)||0;
  DR={id:v.pointerId,x:v.clientX,y:v.clientY,l:r.left-8,t:r.top-8-t,w:innerWidth-16-r.width,h:innerHeight-16-t-b-r.height,on:0}});
 // מאזינים ל-window: גם אם האצבע יוצאת מהחלון לפני שהגרירה התחילה
 const mv=v=>{const d=DR;if(!d||v.pointerId!==d.id)return;const dx=v.clientX-d.x,dy=v.clientY-d.y;if(!d.on){if(Math.hypot(dx,dy)<8)return;d.on=1;try{e.setPointerCapture(d.id)}catch(x){}}
  POS={x:d.w>1?c01((d.l+dx)/d.w):.5,y:d.h>1?c01((d.t+dy)/d.h):0};e.style.cssText+=posCss(POS)};
 const up=v=>{const d=DR;if(!d||v.pointerId!==d.id)return;DR=null;if(d.on){sup=1;setTimeout(()=>{sup=0},300);try{localStorage.setItem(PK,JSON.stringify(POS))}catch(x){}}setTimeout(bn,0)};
 const off=v=>{if(!e.isConnected){for(const [k,f] of L)removeEventListener(k,f);return true}return false},L=[['pointermove',v=>off(v)||mv(v)],['pointerup',v=>off(v)||up(v)],['pointercancel',v=>off(v)||up(v)]];for(const [k,f] of L)addEventListener(k,f);
 e.addEventListener('click',v=>{if(sup){sup=0;v.preventDefault();v.stopPropagation()}},true)} // סוף גרירה אינו לחיצה
ACT.a4Min=()=>{MIN=1;bn()};ACT.a4Max=()=>{MIN=0;bn()};
function bn(){if(DR){if(document.getElementById('a4Bn'))return;DR=null} // באמצע גרירה לא מציירים מחדש; מציירים כשמרימים את האצבע
 const L=mine().sort((a,b)=>b.t-a.t),x=L.find(y=>!fin(y.st))||L[0],B=E()&&E().box;if(!B)return;if(!x||!inBiz()){MIN=0;B('a4Bn','');return}
 const [c,t,d]=view(x),n=L.length-1,sm=`scroll-margin:${sT} 0 ${sB};`;
 if(MIN){drag(B('a4Bn',`<button class="btn g" data-dr data-a="a4Max" aria-label="${esc(t)} – הגדלת חלון ההדפסה" style="touch-action:none;user-select:none;-webkit-user-select:none;min-height:44px;margin:0;padding:0 14px;font-weight:700;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;border-color:${c};color:${c}">🖨 ${esc(t)}${n>0?` (+${n})`:''}</button>`,
  `top:auto;bottom:calc(${sB} + 84px);width:max-content;max-width:80vw;padding:3px;border-radius:999px;box-shadow:0 4px 14px #0006;`+sm+(POS?posCss(POS):'')));return}
 drag(B('a4Bn',`<div style="border-inline-start:6px solid ${c};padding-inline-start:12px"><div data-dr style="touch-action:none;user-select:none;-webkit-user-select:none;cursor:move"><div style="display:flex;gap:8px;align-items:center"><span aria-hidden="true" title="גוררים כדי להזיז" style="opacity:.55;font-size:1.3rem;line-height:1">⠿</span><div class="note" style="flex:1;min-width:0;margin:0;overflow-wrap:anywhere">הדפסה · <bdi>${esc(x.nm||'')}</bdi></div><button class="btn g" data-a="a4Min" aria-label="מזעור חלון ההדפסה" style="flex:none;width:auto;min-height:44px;margin:0;padding:0 14px">מזעור</button></div><div style="font-size:1.2rem;font-weight:800;color:${c}">${esc(t)}</div>${d?`<div>${esc(d)}</div>`:''}</div><div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">${x.st==='taken'?kickB(String(x.code||''),'a4Kick'):''}${fin(x.st)?`<button class="btn grow" data-a="a4Ack" data-v="${esc(x.id)}">אישור</button>`:`<button class="btn r grow" data-a="a4Cx" data-v="${esc(x.id)}">${ARM===x.id?'לחצו שוב לביטול':'ביטול הדפסה'}</button>`}${OTH.has(x.id)&&x.st!=='done'&&x.st!=='taken'?`<button class="btn g" data-a="a4Oth" data-v="${esc(x.id)}">הדפסה דרך המכשיר הזה</button>`:''}${n>0?`<span class="note" style="align-self:center">ועוד ${n}</span>`:''}</div></div>`,
  'top:auto;bottom:calc(env(safe-area-inset-bottom,0px) + 12px);width:min(520px,94vw);'+sm+(POS?posCss(POS):'')))}
const drop=id=>{OTH.delete(id);mineW(mine().filter(y=>y.id!==id));bn()};
ACT.a4Ack=async el=>{const id=el.dataset.v,x=mine().find(y=>y.id===id);drop(id);try{if(x&&x.up1)await patch(id,{st:'err',msg:'השליחה נקטעה'});await fsx('/a4q/'+id,{method:'DELETE'})}catch(e){}};
async function cancel(id){const x=mine().find(y=>y.id===id);if(!x||fin(x.st))return;mineUp(id,{st:'err',code:'canceled',msg:''});try{await patch(id,{st:'err',code:'canceled',msg:'ההדפסה בוטלה',ts:Date.now()});if(x.st!=='taken')stDel(id)}catch(e){mineUp(id,{st:x.st==='up'?'err':x.st,code:x.code||''});toast(e&&e.offline?'אין חיבור לאינטרנט – הביטול לא נשלח':'לא בוטל – ייתכן שהדף כבר הודפס')}}
ACT.a4Cx=el=>{const id=el.dataset.v;if(ARM!==id){ARM=id;bn();setTimeout(()=>{if(ARM===id){ARM='';bn()}},4000);return}ARM='';cancel(id)};
ACT.a4Oth=async el=>{const id=el.dataset.v,f=OTH.get(id);if(!f)return;await cancel(id);drop(id);try{await f()}catch(e){toast('ההדפסה נכשלה: '+em(e))}};
let MT=0;
async function tickM(){clearTimeout(MT);let w=20000;try{if(!inBiz())return;const A=mine().filter(x=>!fin(x.st)&&x.st!=='up'&&Date.now()-x.t<3*DAY);
  // "הודפס בהצלחה" נעלם לבד אחרי חצי דקה
  for(const x of mine())if(x.st==='done'&&Date.now()-(x.dt||0)>30000)ACT.a4Ack({dataset:{v:x.id}});
  if(!A.length){if(mine().some(x=>x.st==='done'))w=5000;return}w=document.hidden?15000:4000;
  for(const x of A.slice(0,6)){try{const j=dec(await fsx('/a4q/'+x.id));if((mine().find(y=>y.id===x.id)||{}).code==='canceled')continue;mineUp(x.id,Object.assign({st:j.st,code:j.code||'',msg:j.msg||''},j.st==='done'?{dt:Date.now()}:{}))}catch(e){if(e&&e.code===404)drop(x.id)}}}
 catch(e){}finally{MT=setTimeout(tickM,w)}}
setTimeout(()=>{for(const x of mine())if(x.st==='up')mineUp(x.id,{st:'err',msg:'השליחה נקטעה – שלחו שוב',up1:1});tickM()},6000);

/* ---------- שליחה ---------- */
async function send(u8,o){if(!inBiz())throw new Error('לא מחובר');if(!u8||!u8.length)throw new Error('אין מה להדפיס');if(u8.length>MAXB)throw new Error('הקובץ גדול מדי (עד 30MB)');
 const id=rid(),nm=String(o.name||'מסמך').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,80)||'מסמך',n=Math.max(1,Math.min(20,Math.floor(+o.copies)||1));
 if(o.other)OTH.set(id,o.other);mineUp(id,{nm,st:'up'});
 try{await fsx('/a4q?documentId='+id,{method:'POST',body:JSON.stringify({fields:fld({by:SY.uid,at:Date.now(),st:'up',n,nm,fit:!!o.fit})})});
  const r=await fetch(STB()+'?uploadType=media&name='+encodeURIComponent(fp(id)),{method:'POST',headers:{Authorization:'Firebase '+await tok(),'Content-Type':'application/pdf'},body:new Blob([u8],{type:'application/pdf'})});if(!r.ok)throw new Error('ההעלאה נכשלה ('+r.status+')');
  if((mine().find(y=>y.id===id)||{}).code==='canceled'){stDel(id);return true}
  await patch(id,{st:'new'});mineUp(id,{st:'new'});clearTimeout(MT);MT=setTimeout(tickM,2500);if(cfg().on)kick(0);return true}
 catch(e){if((mine().find(y=>y.id===id)||{}).code==='canceled')return true;const m=e&&e.offline||e instanceof TypeError?'אין חיבור לאינטרנט':em(e);mineUp(id,{st:'err',code:'',msg:m,up1:1});patch(id,{st:'err',msg:m.slice(0,200)}).catch(()=>{});throw new Error(m)}}
// שאלה כשהמחשב של המדפסת לא מגיב: 'q' – לשלוח ולהמתין, 'o' – מדפסת אחרת, '' – ביטול
const ask=(v,oth)=>new Promise(f=>{const d=nBox();if(d.open)nEnd(NR?NR.v:null);NR={f,v:''};d.innerHTML=`<h3>המחשב של המדפסת לא מגיב כרגע</h3><p>${v&&v.hp===false?'עוזר ההדפסה במחשב לא פועל, או שהמדפסת לא נמצאה.':'ייתכן שהמחשב כבוי או שהאפליקציה סגורה בו.'}</p><div style="display:grid;gap:8px"><button type="button" class="btn" data-a="a4Ask" data-v="q">לשלוח בכל זאת – יודפס כשהמחשב יחזור (עד 24 שעות)</button>${oth?'<button type="button" class="btn g" data-a="a4Ask" data-v="o">הדפסה דרך המכשיר הזה</button>':''}<button type="button" class="btn g" data-a="a4Ask" data-v="">ביטול</button></div>`;d.showModal()});
/* אין לאן לשלוח: מסבירים למה, ולא פותחים לבד את חלון ההדפסה של המכשיר. מחזיר 'o' – הדפסה דרך המכשיר, '' – ביטול */
const NOP={off:['אין חיבור לאינטרנט','כדי להדפיס במדפסת של החנות צריך אינטרנט. אפשר לנסות שוב כשהחיבור חוזר.'],net:['לא הצלחנו להתחבר למדפסת של החנות','כנראה תקלה רגעית בחיבור. אפשר לסגור ולנסות שוב.'],perm:['אין הרשאה למדפסת של החנות','צריך לפנות למנהל.'],
 none:['המדפסת של החנות עוד לא מחוברת לאפליקציה','מחברים פעם אחת, במחשב שהמדפסת מחוברת אליו: נכנסים לאפליקציה כמנהל, "הוספה" ← "הדפסת קבצים ודפים" ← "הגדרת המחשב שמחובר למדפסת", מסמנים "המחשב הזה מחובר למדפסת הדפים" ושומרים.']};
const askNo=w=>new Promise(f=>{const d=nBox();if(d.open)nEnd(NR?NR.v:null);NR={f,v:''};const [t,x]=NOP[w]||NOP.none;d.innerHTML=`<h3>${t}</h3><p>${x}</p><div style="display:grid;gap:8px"><button type="button" class="btn" data-a="a4Ask" data-v="">סגירה</button><button type="button" class="btn g" data-a="a4Ask" data-v="o">הדפסה דרך המכשיר הזה</button></div>`;d.showModal()});
ACT.a4Ask=el=>nEnd(el.dataset.v);
/* חלון "כמה עותקים" – <dialog> משלו, מעל כל חלון פתוח (גם מעל חלון של חשבונית, בלי לסגור אותו). מחזיר {n} | {o:1} – מדפסת אחרת | null – ביטול.
   מעל 20 עותקים (המגבלה לעבודה אחת בחוקים) – נשלח בכמה עבודות (many) */
const MAXC=100;let NR=null;
const nBox=()=>{let d=document.getElementById('a4N');if(!d){d=document.createElement('dialog');d.id='a4N';d.setAttribute('aria-label','כמה עותקים להדפיס');document.body.append(d);d.addEventListener('cancel',e=>{e.preventDefault();nEnd(NR?NR.v:null)});
  d.addEventListener('keydown',e=>{e.stopPropagation();if(e.target&&e.target.id==='a4Nn'&&e.key==='Enter'){e.preventDefault();nOk()}})}return d};
const nVal=()=>{const e=document.getElementById('a4Nn');return Math.max(1,Math.min(MAXC,Math.floor(+(e&&e.value))||1))};
const nEnd=v=>{const r=NR,d=document.getElementById('a4N');NR=null;if(d&&d.open)d.close();if(r)r.f(v)};
const nOk=()=>nEnd({n:nVal()});
const askN=(name,oth)=>new Promise(f=>{const d=nBox();if(d.open)nEnd(NR?NR.v:null);NR={f,v:null};const b='min-width:64px;min-height:56px;font-size:1.5rem';
 d.innerHTML=`<h3>כמה עותקים להדפיס?</h3><p class="note" style="overflow-wrap:anywhere"><bdi>${esc(name||'')}</bdi></p><div style="display:flex;gap:10px;align-items:center;justify-content:center;margin:14px 0"><button type="button" class="btn g" data-a="a4Nd" data-d="1" aria-label="עוד עותק" style="${b}">▲</button><input id="a4Nn" type="number" min="1" max="${MAXC}" step="1" inputmode="numeric" value="1" aria-label="מספר עותקים" style="width:110px;min-height:56px;text-align:center;font-size:1.6rem;font-weight:800"><button type="button" class="btn g" data-a="a4Nd" data-d="-1" aria-label="פחות עותק" style="${b}">▼</button></div><div style="display:grid;gap:8px"><button type="button" class="btn w" data-a="a4Nok">הדפס</button>${oth?'<button type="button" class="btn g w" data-a="a4Noth">הדפסה דרך המכשיר הזה</button>':''}<button type="button" class="btn g w" data-a="a4Nx">ביטול</button></div>`;
 d.showModal();const i=document.getElementById('a4Nn');i.onfocus=()=>{try{i.select()}catch(e){}};d.querySelector('[data-a=a4Nok]').focus()});
ACT.a4Nd=el=>{const i=document.getElementById('a4Nn');if(i)i.value=Math.max(1,Math.min(MAXC,nVal()+(+el.dataset.d||0)))};
ACT.a4Nok=nOk;ACT.a4Noth=()=>nEnd({o:1});ACT.a4Nx=()=>nEnd(null);
if(typeof root.goBack==='function'){const g0=root.goBack;root.goBack=function(){const d=document.getElementById('a4N');if(d&&d.open){nEnd(null);return true}return g0.apply(this,arguments)}}
// שליחה של n עותקים: עד 20 בעבודה אחת
async function many(u8,o,n){const k=Math.ceil(n/20);for(let i=0;i<k;i++)await send(u8,Object.assign({},o,{copies:Math.min(20,n-i*20),name:k>1?String(o.name||'מסמך').slice(0,60)+' ('+(i+1)+' מתוך '+k+')':o.name,other:k>1?null:o.other}));return true}
/* הכניסה מכל כפתורי ההדפסה: o = {name, pdf: async()=>Uint8Array | base64, other: async()=> ההדפסה הרגילה}.
   copies – הדפסה בלי לשאול (למשל אוטומטית בסוף מכירה בקופה).
   true – טופל (נשלח / המשתמש ביטל). false – המשתמש בחר להדפיס דרך המכשיר (ובהדפסה אוטומטית, copies – גם כשאין תחנה או אינטרנט, בלי לשאול) */
async function go(o){if(!inBiz())return false;const no=async w=>+o.copies||(await askNo(w))==='o'?false:true;let v=await stn(true);
 // 27.12.2026: navigator.onLine לא אמין בטלפון (VPN, מעבר בין רשתות) – קובעת רק הבדיקה עצמה; תקלה רגעית – עוד שני ניסיונות
 for(let i=0;i<2&&SE==='net'&&!(v&&v.on===true);i++){await sleep(1200);v=await stn(true)}
 if(!v||v.on!==true)return no(SE==='net'&&navigator.onLine===false?'off':SE||'none');
 let n=+o.copies||0;if(!n){const r=await askN(o.name,!!o.other);if(!r)return true;if(r.o)return false;n=r.n}
 if(!stnLive(v)){const a=await ask(v,true);if(a==='o')return false;if(a!=='q')return true}
 let d=await o.pdf();if(typeof d==='string')d=Uint8Array.from(atob(d),c=>c.charCodeAt(0));else d=new Uint8Array(d);
 try{await many(d,{name:o.name,other:o.other,fit:!!o.fit},n)}catch(e){toast('ההדפסה לא נשלחה: '+em(e))}return true}
const isOn=()=>!!(SN.v&&SN.v.on===true&&SN.b===String(SY&&SY.bizId||''));

/* ---------- המסך: קבצים מהמכשיר + הגדרת המחשב ---------- */
const S={F:[],busy:0,h:null};
const ACC='.pdf,.docx,.doc,.xlsx,.xls,.xlsm,.csv,application/pdf,image/*,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv';
async function add(L){for(const f of L){const x={k:rid(),name:String(f.name||'קובץ').slice(0,80),st:'load',th:[],n:0};S.F.push(x);redraw();
  try{if(f.size>60*1024*1024)throw new Error('הקובץ גדול מדי');x.u8=await toPdf(f);if(x.u8.length>MAXB)throw new Error('הקובץ גדול מדי (עד 30MB)');const d=await openPdf(x.u8);
   try{x.n=d.numPages;if(x.n>MAXP)throw new Error('יותר מ-'+MAXP+' עמודים בקובץ אחד');for(let i=1;i<=Math.min(4,x.n);i++){const p=await d.getPage(i),v0=p.getViewport({scale:1}),v=p.getViewport({scale:300/v0.width}),c=document.createElement('canvas');c.width=v.width;c.height=v.height;await p.render({canvasContext:c.getContext('2d'),viewport:v}).promise;x.th.push(c.toDataURL('image/jpeg',.8))}}finally{d.destroy()}x.st='ok';x.w=/^(docx|xls)$/.test(kind(f.name,f.type))}
  catch(e){x.st='bad';x.err=em(e);x.u8=null}redraw()}}
CHG.a4F=el=>{const L=[...(el.files||[])];el.value='';if(L.length)add(L)};
ACT.a4X=el=>{S.F=S.F.filter(x=>x.k!==el.dataset.v);redraw()};
// ההדפסה הרגילה (חלון ההדפסה של המכשיר)
const other=(u8,name)=>async()=>{const C=typeof shNat==='function'?shNat():null;if(C&&C.Plugins&&C.Plugins.PdfPrint)await C.Plugins.PdfPrint.print({name,data:shB64(u8)});else if(!root.open(URL.createObjectURL(new Blob([u8],{type:'application/pdf'})),'_blank'))toast('הדפדפן חסם את החלון. אפשרו חלונות קופצים ונסו שוב')};
ACT.a4Go=async()=>{if(S.busy)return;const L=S.F.filter(x=>x.st==='ok');if(!L.length)return;S.busy=1;redraw();
 try{if(navigator.onLine===false)return toast('אין חיבור לאינטרנט');const v=await stn(true);if(!v||v.on!==true)return toast('עוד לא הוגדר מחשב עם מדפסת. אפשר להדפיס ב"הדפסה דרך המכשיר הזה"');
  const r=await askN(L.length===1?L[0].name:L.length+' קבצים (מספר העותקים – מכל קובץ)',false);if(!r)return;
  if(!stnLive(v)&&await ask(v,false)!=='q')return;
  for(const x of L){try{await many(x.u8,{name:x.name,fit:true,other:other(x.u8,x.name)},r.n);S.F=S.F.filter(y=>y!==x)}catch(e){toast(x.name+': '+em(e));break}}}
 finally{S.busy=0;redraw()}};
ACT.a4Go2=async()=>{const x=S.F.find(y=>y.st==='ok');if(!x)return;try{await other(x.u8,x.name)()}catch(e){toast('ההדפסה נכשלה: '+em(e))}};
V.a4=()=>{if(!inBiz())return{t:T,h:'<div class="empty">צריך להתחבר</div>'};if(!SN.t||Date.now()-SN.t>60000)stn(true).then(redraw,()=>{});
 const v=SN.v,on=isOn(),live=stnLive(v),c=cfg(),okN=S.F.filter(x=>x.st==='ok').length,ld=S.F.some(x=>x.st==='load');
 const st=on?`<div class="card" style="font-weight:700;border-color:${live?'#2fae5b':'#e6a21a'}">${live?'המדפסת מחוברת ומוכנה':'המחשב של המדפסת לא מגיב כרגע'}</div>`:'<div class="card">עוד לא הוגדר מחשב שמחובר למדפסת. '+(stOk()?'מגדירים פעם אחת, במחשב עצמו, בתחתית המסך הזה.':'צריך לפנות למנהל.')+'</div>';
 const fl=S.F.map(x=>`<div class="card"><div class="row" style="gap:8px;align-items:center"><div class="grow" style="min-width:0;font-weight:700;overflow-wrap:anywhere"><bdi>${esc(x.name)}</bdi><div class="note">${x.st==='load'?'מכין…':x.st==='bad'?`<span style="color:var(--bad,#e0483e)">${esc(x.err)}</span>`:x.n===1?'עמוד אחד':x.n+' עמודים'}</div></div><button class="btn s g" data-a="a4X" data-v="${x.k}">הסרה</button></div>${x.th.length?`<div style="display:flex;gap:6px;overflow:auto;margin-top:8px">${x.th.map((u,i)=>`<img alt="עמוד ${i+1}" src="${u}" style="width:120px;height:auto;flex:none;border:1px solid var(--line);background:#fff;align-self:flex-start">`).join('')}</div>`:''}${x.w&&x.st==='ok'?'<p class="note">כדאי להציץ בתצוגה: בקובצי Word ו-Excel העיצוב יכול לצאת מעט שונה. לדיוק מלא – לשמור כ-PDF.</p>':''}</div>`).join('');
 const h=S.h,set=nat()||!stOk()?'':`<details class="card"${c.on||!on?' open':''}><summary>הגדרת המחשב שמחובר למדפסת</summary><p class="note">מסמנים רק במחשב שהמדפסת מחוברת אליו בכבל, ושעוזר ההדפסה (edb-helper) פועל בו. האפליקציה צריכה להישאר פתוחה בו.</p>
${pcCard()}<button class="btn g w" data-a="a4H">בדיקה: אילו מדפסות יש במחשב הזה</button>${h?`<p class="note">${h.ok?'העוזר עונה. נמצאו '+h.L.length+' מדפסות.':'תוכנת ההדפסה לא עונה במחשב הזה. לוחצים "התקנה במחשב הזה".'}</p>`:''}
<form data-f="a4Cfg"><label class="row" style="gap:8px;align-items:center;min-height:44px"><input type="checkbox" name="on"${c.on?' checked':''} style="width:24px;height:24px"> המחשב הזה מחובר למדפסת הדפים</label>
<label class="f"><span>המדפסת</span>${h&&h.ok&&h.L.length?`<select name="name" dir="ltr">${(pick=>h.L.map(p=>`<option value="${esc(p)}"${p===pick?' selected':''}>${esc(p)}</option>`).join(''))(h.L.find(p=>p.toLowerCase().includes(c.name.toLowerCase()))||h.L.find(p=>/samsung/i.test(p)))}</select>`:`<input name="name" dir="ltr" maxlength="80" value="${esc(c.name)}">`}</label>
<button class="btn w" type="submit">שמירה</button></form>${c.on?`<button class="btn g w" data-a="a4Test" style="margin-top:8px">הדפסת דף ניסיון</button><p class="note">${esc(W.err||(W.hp?'פעיל: '+W.pr:'בודק…'))}</p>`:''}</details>`;
 return{t:T,h:`${st}<label class="btn w" style="display:flex;align-items:center;justify-content:center;cursor:pointer;margin-bottom:10px">בחירת קבצים מהמכשיר<input type="file" multiple accept="${ACC}" data-c="a4F" hidden></label><p class="note">PDF, תמונות, Word (docx) ו-Excel. ההדפסה בשחור-לבן.</p>${fl}
${okN?`<div class="card"><button class="btn w" data-a="a4Go"${S.busy||ld?' disabled':''}>${S.busy?'שולח…':'הדפסה'}</button>${okN===1?'<button class="btn g w" data-a="a4Go2" style="margin-top:8px">הדפסה דרך המכשיר הזה</button>':''}</div>`:''}${set}`}};
root.a4Tile=k=>{if(!inBiz())return'';if(!SN.t||SN.b!==String(SY.bizId||'')){const b=isOn();stn().then(()=>{if(isOn()!==b)try{rerender()}catch(e){}},()=>{})}if(!isOn()&&!stOk())return'';
 return `<button class="tile" data-a="${k==='add'?'addGo':'go'}" data-v="a4" style="font-size:${k==='add'?'1rem':'1.15rem;text-align:center;border-color:var(--acc);color:var(--acc)'}">${ico('doc')}${T}</button>`};

/* ---------- הדפסה מכל כפתור שיתוף ---------- */
let CAP=0;
// הקובץ ששיתוף הכין הולך להדפסה (פעם אחת). נקרא מ-outSave / shareFile / shareL וכו'
const take=()=>{if(!CAP)return false;CAP=0;return true};
ACT.a4As=async el=>{const f=ACT[el.dataset.x];if(!f||el.dataset.p)return;el.dataset.p='1';const c=CAP=Date.now()+Math.random();try{await f(el)}catch(e){toast('ההדפסה נכשלה: '+em(e))}finally{if(CAP===c)CAP=0;delete el.dataset.p}};
const canP=(name,type)=>/^(pdf|img|docx|xls)$/.test(kind(name,type));
// קובץ אחד: המרה ל-PDF → כמה עותקים → מדפסת הדפים; בלי תחנה – הסבר (askNo)
async function file(name,data,mime){try{const b=new Blob([data],{type:mime||''});b.name=name;const nm=String(name||'מסמך').replace(/\.[a-z0-9]{2,5}$/i,''),k=kind(name,mime);if(k!=='pdf')toast('מכין להדפסה…');const u8=await toPdf(b),oth=other(u8,nm);if(!await go({name:nm,pdf:async()=>u8,other:oth,fit:true}))await oth()}catch(e){toast('ההדפסה נכשלה: '+em(e))}return true}
// כמה קבצים: נפתחים במסך "הדפסת קבצים ודפים" עם תצוגה מקדימה, ומשם "הדפסה"
function files(L){const ok=L.filter(o=>canP(o.name,o.mime));if(!ok.length){toast('אין כאן קבצים שאפשר להדפיס');return true}if(ok.length<L.length)toast(L.length-ok.length+' קבצים לא ניתנים להדפסה');
 if(ok.length===1)return file(ok[0].name,ok[0].data||ok[0].b,ok[0].mime);try{closeDlg()}catch(e){}go2();add(ok.map(o=>{const b=new Blob([o.data||o.b],{type:o.mime||''});b.name=o.name;return b}));return true}
const go2=()=>{if(cur().v!=='a4')root.go('a4')};
/* pb(פעולת השיתוף, מאפיינים, class, תוכן) – כפתור "הדפסה" */
const pb=(act,attrs,cls,txt)=>`<button type="button" class="${cls||'btn g grow'}" data-a="a4As" data-x="${act}" ${attrs||''}${txt?' aria-label="הדפסה"':''}>${txt||'הדפסה'}</button>`;
/* ---------- שיתוף מאפליקציה אחרת ---------- */
const shOk=L=>inBiz()&&L.length>0&&L.every(x=>!!x&&x.kind!=='text'&&canP(x.name,x.mime));
async function shareIn(L,P){toast('פותח להדפסה…');const F=[];let bad=0;for(const x of L){try{const d=await P.read({id:x.id});if(!d||typeof d.dataURL!=='string')throw 0;const b=du2b(d.dataURL);b.name=String(x.name||'קובץ');F.push(b)}catch(e){bad++}}
 if(bad)toast(bad===1&&L.length===1?'הקובץ לא נקרא':bad+' קבצים לא נקראו');if(!F.length)return;S.F=[];go2();await add(F)}

/* ---------- התחנה ---------- */
const W={t:0,lk:0,hp:null,pr:'',err:'',hb:0,sig:''},CUR='lp-a4-cur';
const hc=()=>{const c=cfg();return{port:c.port,name:c.name}};
/* 23.12.2026: תוכנת ההדפסה במחשב – התקנה בלחיצה אחת מהאפליקציה (pc/edb-helper.json, נבנה ב-scripts/build-pc-helper.py), ומשם עדכון אוטומטי */
ACT.a4Dl=async()=>{try{const r=await fetch('pc/edb-helper.json',{cache:'no-store'});if(!r.ok)throw new Error('הקובץ לא נמצא');const j=await r.json(),u=URL.createObjectURL(new Blob([Uint8Array.from(atob(j.setup),c=>c.charCodeAt(0))],{type:'application/octet-stream'})),a=document.createElement('a');a.href=u;a.download='LargePami-Print-Setup.bat';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);S.dl=1;redraw()}catch(e){toast('ההורדה נכשלה: '+em(e))}};
// v – הגרסה שעונה במחשב, rst – האם האיפוס מותקן; null – לא ידוע
const pcCard=()=>{const k=S.h?(S.h.ok?S.h:{v:0}):cfg().on&&W.hp!==null?(W.v?{v:W.v,rst:W.rst}:{v:0}):null;
 if(k&&k.v>=HV&&k.rst)return'<p class="note" style="color:#2fae5b;font-weight:700">תוכנת ההדפסה מותקנת ומעודכנת. מעכשיו היא מתעדכנת לבד.</p>';
 return`<div style="border:2px solid var(--acc);border-radius:14px;padding:12px;margin-bottom:10px"><b>${!k?'תוכנת ההדפסה במחשב':k.v?'צריך לעדכן את תוכנת ההדפסה במחשב':'תוכנת ההדפסה לא פועלת במחשב הזה'}</b><p class="note">מתקינים פעם אחת. אחר כך היא מתעדכנת לבד.</p><button type="button" class="btn w" data-a="a4Dl">התקנה במחשב הזה</button>${S.dl?'<ol class="note" style="margin:10px 0 0;padding-inline-start:20px;line-height:1.7"><li>פותחים את הקובץ שירד: LargePami-Print-Setup.bat. אם הדפדפן שואל – לוחצים "שמור" או "Keep".</li><li>אם מופיע חלון כחול של Windows: "מידע נוסף" ואז "הפעל בכל זאת".</li><li>כש-Windows מבקש אישור – לוחצים "כן".</li><li>כשכתוב OK – סוגרים את החלון, ולוחצים כאן על "בדיקה".</li></ol>':''}</div>`};
// עדכון שקט: רק כשהתחנה פנויה. העוזר מוריד את הקבצים מהאתר של האפליקציה ומפעיל את עצמו מחדש
let UT=0;
async function pcUpd(){if(!(W.v>=4&&W.v<HV)||Date.now()-UT<1800000)return;UT=Date.now();try{await fetch('http://127.0.0.1:'+hc().port+'/update',{method:'POST',mode:'cors',credentials:'omit',cache:'no-store'})}catch(e){}}
ACT.a4H=async()=>{const r=await E().hStatus(hc());S.h={ok:r.ok,v:+r.j.v||0,rst:r.j.rst===true,L:r.ok&&Array.isArray(r.j.printers)?r.j.printers.map(String):[]};redraw()};
if(typeof FRM!=='undefined')FRM.a4Cfg=f=>{if(!stOk())return;const on=f.querySelector('[name=on]').checked,name=String(f.querySelector('[name=name]').value||'').trim().slice(0,80)||DEF,was=cfg().on;
 try{localStorage.setItem(CK,JSON.stringify({on,name,biz:String(SY.bizId||'')}))}catch(e){return toast('לא נשמר במכשיר')}toast(on?'נשמר. המחשב הזה ידפיס את הדפים':'נשמר');if(on||was)beat(true);kick(500);redraw()};
ACT.a4Test=async()=>{const {c,g}=page(8);g.fillStyle='#000';g.textAlign='center';g.direction='rtl';g.font='bold 110px Arial';g.fillText('דף ניסיון',840,400);g.font='56px Arial';g.fillText('ההדפסה מהאפליקציה עובדת',840,520);g.fillText(new Date().toLocaleString('he-IL'),840,620);g.lineWidth=4;g.strokeRect(80,80,c.width-160,c.height-160);try{await send(mk([cvJ(c)],8),{name:'דף ניסיון'})}catch(e){toast(em(e))}};
async function beat(force){if(!stOk())return;const c=cfg(),sig=c.on+'|'+W.hp+'|'+W.pr;if(!force&&sig===W.sig&&Date.now()-W.hb<120000)return;
 const f={by:SY.uid,at:Date.now(),on:c.on,hp:W.hp===true&&!!W.pr,pr:String(W.pr||'').slice(0,80)};try{await fsx('/a4s/main',{method:'PATCH',body:JSON.stringify({fields:fld(f)})});W.sig=sig;W.hb=Date.now();SN={t:Date.now(),v:f,b:String(SY.bizId||'')};redraw()}catch(e){}}
const kick=ms=>{clearTimeout(W.t);W.t=setTimeout(tick,ms||0)};
function ov(nm,code,msg){const B=E()&&E().box;if(!B)return;B('a4Ov',code?`<div style="border-inline-start:6px solid #e6a21a;padding-inline-start:12px"><div>מדפסת הדפים · <bdi>${esc(nm)}</bdi></div><div style="font-size:1.5rem;font-weight:800;color:#e6a21a">${esc(TT[code]||TT.error)}</div><div style="font-size:1.15rem">${esc(msg&&msg!==TT[code]?msg:HOW[code]||HOW.error)}</div>${KC.includes(code)?`<div style="display:flex;margin-top:8px">${kickB(code,'a4KickL')}</div>`:''}</div>`:'','top:auto;bottom:12px;width:min(560px,94vw);border:4px solid #e6a21a;')}
let KL=0;ACT.a4KickL=()=>{KL=1;toast('מאפס את החיבור למדפסת…')};
// בקשות "מילאתי נייר" מהטאבלטים: נתפסות ונסגרות. true – הייתה בקשה חדשה (עד 5 דקות)
async function kicks(){let hit=false;try{const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'a4q'}],where:{fieldFilter:{field:{fieldPath:'st'},op:'EQUAL',value:{stringValue:'new'}}},limit:20}})});
  for(const x of(r||[]).filter(x=>x&&x.document)){const d=dec(x.document);if(d.nm!==KICK)continue;if(await kickEnd(x.document,d)&&Date.now()-(+d.at||0)<300000)hit=true}}catch(e){}return hit}
async function kickEnd(doc,d){try{await patch(d.id,{st:'taken',tk:SY.uid},'&currentDocument.updateTime='+encodeURIComponent(doc.updateTime));await patch(d.id,{st:'done',code:'done'});return true}catch(e){return false}}
// איפוס דרך העוזר. מחזיר הודעה להצגה
async function reset(H){const ac=new AbortController(),t=setTimeout(()=>ac.abort(),20000);let j=null;try{const r=await fetch('http://127.0.0.1:'+H.port+'/reset?p='+encodeURIComponent(H.name),{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',signal:ac.signal});j=await r.json()}catch(e){}finally{clearTimeout(t)}
 if(j&&j.ok)return'מאפס את החיבור למדפסת…';const e=j&&j.err;return e==='wait'?'האיפוס כבר בוצע. לחכות דקה':e==='busy'?'מדפסת אחרת במחשב עובדת עכשיו. לנסות שוב בעוד דקה':'האיפוס לא הותקן או לא עבד. צריך להפעיל מחדש את המחשב שמחובר למדפסת'}
async function pagePng(doc,i,fit){const p=await doc.getPage(i),v1=p.getViewport({scale:1}),q=place(v1.width,v1.height,fit),k=DPI/MM,v=p.getViewport({scale:(q.rot?q.h/v1.width:q.w/v1.width)*k,rotation:(p.rotate+(q.rot?270:0))%360});
 const c=document.createElement('canvas');c.width=Math.round(PW*k);c.height=Math.round(PH*k);const g=c.getContext('2d',{alpha:false});g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
 await p.render({canvasContext:g,viewport:v,transform:[1,0,0,1,q.x*k,q.y*k],intent:'print'}).promise;const b=await new Promise(r=>c.toBlob(r,'image/png'));c.width=c.height=0;p.cleanup();if(!b)throw new Error('העמוד לא נוצר');return b}
async function one(d){const j=dec(d.document),id=j.id,X=E(),H=hc();
 if(j.nm===KICK){await kickEnd(d.document,j);return}
 try{await patch(id,{st:'taken',tk:SY.uid,msg:'מכין…'},'&currentDocument.updateTime='+encodeURIComponent(d.document.updateTime))}catch(e){return}
 if(Date.now()-(+j.at||0)>DAY){try{await patch(id,{st:'err',msg:'לא הודפס תוך 24 שעות'})}catch(e){}stDel(id);return} // אחרי התפיסה – כך מותר בחוקים
 try{localStorage.setItem(CUR,id)}catch(e){}
 let doc=null,last='',ck=0,cx=false;const Q=[],bl=new Map();let ok=0;
 const rep=async(code,msg)=>{const s=code+'|'+msg;if(s===last)return;last=s;ov(j.nm,TT[code]?code:'',msg);try{await patch(id,{code,msg:msg.slice(0,200),ts:Date.now()})}catch(e){}};
 const isCx=async()=>{if(cx)return true;if(Date.now()-ck<9000)return false;ck=Date.now();try{const y=dec(await fsx('/a4q/'+id));if(y.st==='err'&&y.code==='canceled')cx=true}catch(e){if(e&&e.code===404)cx=true}return cx};
 const end=async(st,code,msg)=>{for(const h of Q.splice(0))await X.hCancel(H,h);ov('','');if(code!=='canceled'){for(let a=0;a<5;a++){try{await patch(id,{st,code,msg:String(msg).slice(0,200),ts:Date.now()});break}catch(e){if(!e||!e.offline)break;await sleep(4000)}}}stDel(id);try{localStorage.removeItem(CUR)}catch(e){}};
 try{const r=await fetch(stUrl(id)+'?alt=media',{headers:{Authorization:'Firebase '+await tok()},cache:'no-store'});if(!r.ok)throw new Error('הקובץ לא ירד מהענן ('+r.status+')');
  doc=await openPdf(new Uint8Array(await r.arrayBuffer()));const N=doc.numPages,C=Math.max(1,Math.min(20,+j.n||1)),Tt=N*C;if(N>MAXP)throw new Error('יותר מדי עמודים');
  let fails=0,wc='',w0=0,auto=0,note='',nt=0,kt=0;KL=0;
  // עוקב אחרי הדף הראשון בתור; max – כמה דפים יכולים לחכות בתור של Windows
  const drain=async max=>{while(Q.length>max){if(await isCx())return;const s=await X.hJob(H,Q[0]);beat();
    if(!s.ok){if(s.st===404||++fails>=20)throw new Error('עוזר ההדפסה הפסיק לענות (הודפסו '+ok+' מתוך '+Tt+')');await sleep(3000);continue}fails=0;if(s.j.state!=='waiting'){wc='';note=''}
    if(s.j.state==='done'){Q.shift();ok++;await rep('printing','הודפסו '+ok+' מתוך '+Tt);continue}
    if(s.j.state==='err'){Q.shift();throw new Error((s.j.code==='cancelled'?'ההדפסה בוטלה במחשב':s.j.code==='timeout'?'המדפסת לא הדפיסה במשך שעתיים':'המחשב לא הצליח להדפיס')+' (הודפסו '+ok+' מתוך '+Tt+')')}
    if(s.j.state==='waiting'){const c=TT[s.j.code]?s.j.code:'error',now=Date.now();if(c!==wc){wc=c;w0=now}
     let k=KL;KL=0;if(!k&&KC.includes(c)&&now-kt>6000){kt=now;k=await kicks()}if(!k&&c==='paper-out'&&!auto&&now-w0>180000)k=auto=1;
     if(k&&KC.includes(c)){note=await reset(H);nt=Date.now();fails=0}else if(note&&now-nt>45000)note='';await rep(c,note||TT[c])}else if(TT[last.split('|')[0]])await rep('printing','הודפסו '+ok+' מתוך '+Tt);
    await sleep(2000)}};
  for(let c=0;c<C;c++)for(let i=1;i<=N;i++){await drain(4);if(await isCx())return end('err','canceled','');
   let b=bl.get(i);if(!b){b=await pagePng(doc,i,j.fit===true);if(C>1&&N<=20)bl.set(i,b)}
   const s=await X.hPrint(H,[b],'a4-'+id.slice(0,6)+'-'+(c*N+i));if(!s.ok)throw new Error(s.msg);Q.push(s.job)}
  await drain(0);if(cx)return end('err','canceled','');return end('done','done','הודפס')}
 catch(e){return end('err','print-failed',em(e))}finally{try{doc&&doc.destroy()}catch(e){}}}
// לשונית אחת בלבד מדפיסה (שתי לשוניות פתוחות באותו מחשב)
const tick=()=>navigator.locks?navigator.locks.request('lp-a4-stn',{ifAvailable:true},l=>l?tick0():void kick(20000)):tick0();
async function tick0(){let w=8000,lk=0;try{if(!cfg().on||!stOk()){w=20000;return}if(W.lk){w=4000;return}W.lk=lk=1;if(navigator.onLine===false){w=20000;return}
  // דף שנקטע ברענון / כיבוי של המחשב – לא מודפס שוב לבד, כדי שלא ייצאו כפולים
  let cu='';try{cu=localStorage.getItem(CUR)||''}catch(e){}if(cu){try{await patch(cu,{st:'err',code:'print-failed',msg:'המחשב כובה או רוענן באמצע ההדפסה. בדקו מה יצא ושלחו שוב',ts:Date.now()})}catch(e){if(e&&e.offline)return}stDel(cu);try{localStorage.removeItem(CUR)}catch(e){}}
  const h=await E().hStatus(hc()),o=W.hp+W.pr;if(h.ok||W.nf>=2||W.hp===null){W.hp=h.ok;W.pr=h.ok?String(h.j.chosen||''):'';W.v=h.ok?+h.j.v||0:0;W.rst=h.ok&&h.j.rst===true}W.nf=h.ok?0:(W.nf||0)+1; // כישלון בודד – העוזר עסוק בהדפסה אחרת
  W.err=!h.ok?'עוזר ההדפסה לא עונה (edb-helper)':W.pr?'':'המדפסת "'+cfg().name+'" לא נמצאה במחשב';if(o!==W.hp+W.pr)redraw();await beat();if(!h.ok||!W.pr)return;
  const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'a4q'}],where:{fieldFilter:{field:{fieldPath:'st'},op:'EQUAL',value:{stringValue:'new'}}},limit:20}})});
  const L=(r||[]).filter(x=>x&&x.document).sort((a,b)=>(+fvj(a.document.fields.at)||0)-(+fvj(b.document.fields.at)||0));if(L.length){await one(L[0]);w=500}else await pcUpd()}
 catch(e){w=20000}finally{if(lk)W.lk=0;clearTimeout(W.t);W.t=setTimeout(tick,w)}}
setTimeout(tick,9000);

root.A4P={htmlPdf,take,file,files,pb,shOk,shareIn,canP,askN,go,on:isOn,stn,send,add,toPdf,imgsPdf,cfg,W,S,A4Q};
})(typeof window!=='undefined'?window:globalThis);
