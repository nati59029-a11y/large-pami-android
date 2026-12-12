'use strict';
// דף אכיל (שלב ג', 7.12.2026): החלק הטהור של מסך ההדפסה (EdbCore) – עותק זהה של app-source/www/edb-print.js, מהשורה שאחרי "(function(root){"
// ועד לפני "root.EdbCore=API;". השרת משתמש בו לפריסות הקבועות (layout), לאריזה (pack), לנרמול העיצובים (normD / projUnpack) ולהתאמות הצבע (luts / adjust / keyColor),
// כך שהדפים שהשרת מצייר יוצאים כמו באפליקציה. tests/edbm-fix.unit.test.js בודק שהעותק זהה (משנים שם – מעתיקים לכאן מחדש).
module.exports = (function(root){
// ---- BEGIN COPY ----
'use strict';
/* =================== החלק הטהור =================== */
const PG={w:210,h:297,m:5,g:3,bl:1.5},K=72/25.4,PT={w:595.28,h:841.89},DPI=300,CAP=4000,HDPI=600,CAPH=6000;
const r2=x=>Math.round(x*100)/100,clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
// 7.12.2026: fullL / a5L – אותו מקום בדף, העיצוב מסובב ב-90° (לרוחב / לאורך). L.w / L.h – המידה של העיצוב (מסובבת), q.rt=1 במשבצות (המקום בדף – כמו קודם)
const LAYS=[['full','A4 מלא','r',1],['a5','A5 ×2','r',2],['fullL','A4 מלא לרוחב','r',1],['a5L','A5 ×2 לאורך','r',2],['c6','6','c',6],['c12','12','c',12],['c24','24','c',24],['c36','36','c',36],['c48','48','c',48],['s6','6','s',6],['s12','12','s',12],['s24','24','s',24],['s36','36','s',36],['s48','48','s',48]];
// N פריטים ריבועיים / עגולים: הרשת cols×rows (cols*rows ≥ N) שנותנת את הפריט הגדול ביותר. בשוויון – פחות משבצות ריקות.
// full: רק רשת מלאה ומסודרת (cols*rows == N, בלי שורה חלקית) – כך בפריסות הקבועות (36 = 6×6, בחירת בעל העסק); אין כזו – הרגילה
function fitGrid(n,W,H,g,full){W=W||PG.w-2*PG.m;H=H||PG.h-2*PG.m;g=g==null?PG.g:g;let b=null;
 for(let c=1;c<=n;c++){const r=Math.ceil(n/c),s=Math.min((W-(c-1)*g)/c,(H-(r-1)*g)/r);if(full&&c*r!==n)continue;if(s>0&&(!b||s>b.s+1e-9||(Math.abs(s-b.s)<1e-9&&c*r<b.cols*b.rows)))b={cols:c,rows:r,s}}return b||(full?fitGrid(n,W,H,g):b)}
// מילוי הדף (28.11): n פריטים בקוטר/צלע d שממלאים את כל השטח המותר (שוליים 5 מ"מ, רווח מינימלי 3 מ"מ בין פריטים).
// אפשרויות: רשת מלאה c×r (c*r==n), ובעיגולים גם שורות מוסטות (חלת דבש): שורות מתחלפות a/(a-1) או a/a עם הסטה של חצי צעד.
// לכל אפשרות – חיפוש בינארי על ה-d הגדול ביותר כשהשורות והעמודות מפוזרות בשווה על כל הדף. מחזיר {d,cols,rows,st,slots}
function fitFill(n,stag){const W=PG.w-2*PG.m,H=PG.h-2*PG.m,g=PG.g,cand=[];
 for(let c=1;c<=n;c++)if(n%c===0)cand.push({cnt:Array(n/c).fill(c),sh:0,cols:c,rows:n/c});
 if(stag)for(let R=2;R<=n;R++)for(let a=2;a<=n;a++)for(const t of [0,1]){const cnt=[];let sum=0;for(let i=0;i<R;i++){const v=t?(i%2?a:a-1):(i%2?a-1:a);cnt.push(v);sum+=v}
  if(sum===n&&Math.min(...cnt)>=1)cand.push({cnt,sh:1,cols:Math.max(...cnt),rows:R});
  if(!t&&a*R===n)cand.push({cnt:Array(R).fill(a),sh:1,cols:a,rows:R})}
 const geo=(q,d)=>{const mx=Math.max(...q.cnt),full=q.cnt.every(v=>v===mx),wide=q.sh&&full?mx+.5:mx;return{mx,full,px:wide>1?(W-d)/(wide-1):1e9,py:q.rows>1?(H-d)/(q.rows-1):1e9}};
 const ok=(q,d)=>{if(d<=0||d>W||d>H)return false;const D=d+g,o=geo(q,d),e=1e-9;
  if(o.mx>1&&o.px<D-e)return false;if(q.rows>1&&o.py<D-e&&!q.sh)return false;
  if(q.sh&&q.rows>1&&Math.hypot(o.px/2,o.py)<D-e)return false;if(q.sh&&q.rows>2&&o.py*2<D-e)return false;return true};
 let bg=null,bs=null;
 for(const q of cand){if(!ok(q,1e-3))continue;let lo=0,hi=Math.min(W,H);for(let i=0;i<60;i++){const m=(lo+hi)/2;if(ok(q,m))lo=m;else hi=m}
  if(q.sh){if(!bs||lo>bs.d+1e-9)bs={d:lo,q}}else if(!bg||lo>bg.d+1e-9)bg={d:lo,q}}
 const best=bs&&(!bg||bs.d>bg.d+2)?bs:bg,d=best.d,q=best.q,o=geo(q,d),out=[],px=o.px>1e8?0:o.px,py=o.py>1e8?0:o.py;
 q.cnt.forEach((k,i)=>{const x0=PG.m+(q.sh&&o.full?(i%2?px/2:0):(W-d-(k-1)*px)/2),y=q.rows>1?PG.m+i*py:PG.m+(H-d)/2;
  for(let j=0;j<k;j++)out.push({x:x0+j*px,y,w:d,h:d})});
 return{d,cols:q.cols,rows:q.rows,st:q.sh,slots:out}}
// מיקום n פריטים w×h ברשת, ממורכזת בדף; שורה אחרונה חלקית – ממורכזת. x,y – הפינה השמאלית העליונה במ"מ
function place(cols,rows,w,h,n,g){g=g==null?PG.g:g;const out=[],tw=cols*w+(cols-1)*g,th=rows*h+(rows-1)*g,x0=(PG.w-tw)/2,y0=(PG.h-th)/2;
 for(let i=0;i<n;i++){const r=Math.floor(i/cols),c=i%cols,inRow=r===rows-1?n-r*cols:cols,dx=(cols-inRow)*(w+g)/2;out.push({x:x0+dx+c*(w+g),y:y0+r*(h+g),w,h})}return out}
// cu (גודל חופשי): {sh:'c'|'s'|'r', w, h} במ"מ – הכמות מחושבת לבד
function layout(k,cu){const W=PG.w-2*PG.m,H=PG.h-2*PG.m,g=PG.g;
 if(k==='full')return fin({k,shape:'r',cols:1,rows:1,w:W,h:H,n:1});
 if(k==='a5'){const h=(H-g)/2;return fin({k,shape:'r',cols:1,rows:2,w:W,h,n:2})}
 if(k==='fullL'||k==='a5L'){const n=k==='a5L'?2:1,h=n===2?(H-g)/2:H;return fin({k,shape:'r',cols:1,rows:n,w:h,h:W,n,rt:1,slots:place(1,n,W,h,n).map(q=>Object.assign(q,{rt:1}))})}
 const L=LAYS.find(x=>x[0]===k);
 if(L&&L[3]>2){const f=fitFill(L[3],L[2]==='c');return fin({k,shape:L[2],cols:f.cols,rows:f.rows,w:f.d,h:f.d,n:L[3],st:f.st,slots:f.slots})}
 if(L){const f=fitGrid(L[3],0,0,null,true);return fin({k,shape:L[2],cols:f.cols,rows:f.rows,w:f.s,h:f.s,n:L[3]})}
 cu=cu||{};const sh=cu.sh==='s'||cu.sh==='r'?cu.sh:'c',w=clamp(+cu.w||50,10,W),h=sh==='r'?clamp(+cu.h||w,10,H):w,
  cols=Math.floor((W+g)/(w+g)),rows=Math.floor((H+g)/(h+g));
 return fin({k:'cu',shape:sh,cols,rows,w,h,n:cols*rows})}
const qW=q=>q.rt?q.h:q.w,qH=q=>q.rt?q.w:q.h; // המידה של העיצוב במשבצת (מסובבת כש-rt)
function fin(L){if(!L.slots)L.slots=L.n>0?place(L.cols,L.rows,L.w,L.h,L.n):[];return L}
// גדלים לבעל העסק – בס"מ, ספרה אחת אחרי הנקודה (בקשת בעל העסק, סבב 2)
const cm=mm=>(Math.round(mm)/10).toFixed(1);
const laySz=L=>!L||!L.n?'':L.shape==='c'?`קוטר ${cm(L.w)} ס"מ`:L.shape==='s'?`צלע ${cm(L.w)} ס"מ`:`${cm(L.w)}×${cm(L.h)} ס"מ`;
const layTxt=L=>L&&L.k==='mx'?`טיוטה משולבת מהמייל – ${L.np===1?'דף אחד':L.np+' דפים'}, ${L.N} צורות`:!L||!L.n?'הגודל לא נכנס בדף':L.shape==='c'?`${L.n} עיגולים בקוטר ${cm(L.w)} ס"מ`:L.shape==='s'?`${L.n} ריבועים בצלע ${cm(L.w)} ס"מ`:`${L.n===1?'דף אחד':L.n+' חלקים'} של ${cm(L.w)}×${cm(L.h)} ס"מ`;
// DPI אפקטיבי: תמונה iw×ih שממלאת (cover) משבצת wMm×hMm, בזום z, בסיבוב rot (90/270 – רוחב וגובה מתחלפים)
function dpi(iw,ih,wMm,hMm,z,rot){if(!(iw>0&&ih>0&&wMm>0&&hMm>0))return 0;const q=Math.round((+rot||0)/90)%2!==0,a=q?ih:iw,b=q?iw:ih,mmPx=Math.max(wMm/a,hMm/b)*(+z||1);return Math.round(25.4/mmPx)}
const grade=d=>d>=250?{c:'g',t:'מצוין'}:d>=150?{c:'y',t:'סביר'}:{c:'r',t:'תצא מטושטשת'};
// כיול: הקו של 100 מ"מ נמדד h (אופקי) ו-v (אנכי); הצלב אמור להיות 20 מ"מ מהקצה השמאלי (dl) והעליון (dt)
const CAL0={sx:1,sy:1,ox:0,oy:0};
function calNorm(c){c=c||{};const n=(v,a,b,d)=>{v=+v;return isFinite(v)?clamp(v,a,b):d};return{sx:n(c.sx,0.8,1.25,1),sy:n(c.sy,0.8,1.25,1),ox:n(c.ox,-15,15,0),oy:n(c.oy,-15,15,0)}}
function calFrom(h,v,dl,dt){const s=x=>(+x>0?100/+x:1),o=x=>(x===''||x==null||!isFinite(+x)?0:20-(+x));return calNorm({sx:s(h),sy:s(v),ox:o(dl),oy:o(dt)})}
// מיפוי במ"מ (פינה עליונה שמאלית): x' = e + a·x, y' = f + d·y – קנה מידה סביב מרכז הדף ואז הזזה
function calMap(c){c=calNorm(c);const cx=PG.w/2,cy=PG.h/2;return{a:c.sx,d:c.sy,e:cx*(1-c.sx)+c.ox,f:cy*(1-c.sy)+c.oy}}
// אותו מיפוי כמטריצת PDF (נקודות, ציר y למעלה)
function calXf(c){const m=calMap(c);return[m.a,0,0,m.d,m.e*K,PT.h*(1-m.d)-m.f*K]}
// פי כמה לרנדר עמוד PDF (viewport בגודל vw×vh ב-scale 1) כדי לקבל 600 פיקסלים לאינץ' במשבצת wMm×hMm (28.11: הדפסה ב-600 DPI), עד cap בצד הארוך
function pdfScale(vw,vh,wMm,hMm,cap){cap=cap||CAP;const need=HDPI/25.4,s=Math.max(wMm*need/vw,hMm*need/vh);return Math.min(s,cap/Math.max(vw,vh))}
const fitCap=(w,h,cap)=>{cap=cap||CAP;const k=Math.min(1,cap/Math.max(w,h));return{w:Math.max(1,Math.round(w*k)),h:Math.max(1,Math.round(h*k))}};
/* ---------- התאמות צבע (אחרי ציור התמונה, על הפיקסלים) ---------- */
// רמות אוטומטיות: אחוזון 0.5% ו-99.5% לכל ערוץ
function levels(data){const H=[new Uint32Array(256),new Uint32Array(256),new Uint32Array(256)];let n=0;
 for(let i=0;i<data.length;i+=4){if(data[i+3]<8)continue;H[0][data[i]]++;H[1][data[i+1]]++;H[2][data[i+2]]++;n++}
 const lo=[0,0,0],hi=[255,255,255];if(!n)return{lo,hi};const t=n*0.005;
 for(let c=0;c<3;c++){let s=0,k=0;while(k<255&&(s+=H[c][k])<=t)k++;lo[c]=k;s=0;k=255;while(k>0&&(s+=H[c][k])<=t)k--;hi[c]=k;if(hi[c]-lo[c]<16){lo[c]=0;hi[c]=255}}return{lo,hi}}
function luts(lv,auto,br,ct){const L=[0,1,2].map(c=>{const u=new Uint8ClampedArray(256),lo=auto&&lv?lv.lo[c]:0,hi=auto&&lv?lv.hi[c]:255,k=(+ct||0)/100+1,b=(+br||0)*1.28;
 for(let v=0;v<256;v++){let x=(v-lo)*255/(hi-lo);x=(x-128)*k+128+b;u[v]=x}return u});return L}
const adjNeeded=d=>!!(d&&(d.auto||+d.br||+d.ct||+d.sat));
function adjust(data,L,sat){const s=(+sat||0)/100+1,R=L[0],G=L[1],B=L[2];
 for(let i=0;i<data.length;i+=4){let r=R[data[i]],g=G[data[i+1]],b=B[data[i+2]];if(s!==1){const l=0.299*r+0.587*g+0.114*b;r=l+(r-l)*s;g=l+(g-l)*s;b=l+(b-l)*s}data[i]=r;data[i+1]=g;data[i+2]=b}return data}
// סדר תצוגה לכיתוב על קשת (אות אחרי אות, משמאל לימין): עברית הפוכה, רצפים של ספרות / אותיות לטיניות נשארים בסדרם
// 7.12.2026: הקוד עבר ל-edb-text.js (משותף עם השרת); כאן – אותה פונקציה, לתאימות (נטען רק כשקוראים לה)
function visual(s){const T=root.EdbText||(typeof require==='function'?require('./edb-text.js'):null);return T.visual(s)}
/* ---------- PDF: עמוד A4 אחד ---------- */
// pg: {imgs:[{w,h,flate|jpg:Uint8Array}], draws:[{i,x,y,w,h,c?}] (מ"מ, פינה עליונה שמאלית), cuts:[{c (עיגול),x,y,w,h}], lines:[[x1,y1,x2,y2,עובי מ"מ]], cal}
const n3=x=>String(Math.round(x*1000)/1000);
function circ(cx,cy,r){const k=0.5523*r;return `${n3(cx+r)} ${n3(cy)} m ${n3(cx+r)} ${n3(cy+k)} ${n3(cx+k)} ${n3(cy+r)} ${n3(cx)} ${n3(cy+r)} c ${n3(cx-k)} ${n3(cy+r)} ${n3(cx-r)} ${n3(cy+k)} ${n3(cx-r)} ${n3(cy)} c ${n3(cx-r)} ${n3(cy-k)} ${n3(cx-k)} ${n3(cy-r)} ${n3(cx)} ${n3(cy-r)} c ${n3(cx+k)} ${n3(cy-r)} ${n3(cx+r)} ${n3(cy-k)} ${n3(cx+r)} ${n3(cy)} c h`}
function content(pg){const X=x=>x*K,Y=(y,h)=>PT.h-(y+(h||0))*K,xf=calXf(pg.cal);let c=`q ${xf.map(n3).join(' ')} cm\n`;
 // 2.12.2026: משבצת עגולה (d.c) – חיתוך לעיגול (כולל הגלישה) לפני הציור, כדי שהפינות הלבנות של הריבוע לא יכסו עיגול שכן (פריסה משולבת / 36)
 (pg.draws||[]).forEach(d=>{if(d.r){c+=`q 0 ${n3(-d.h*K)} ${n3(d.w*K)} 0 ${n3(X(d.x))} ${n3(Y(d.y))} cm /Im${d.i} Do Q\n`;return} // d.r – מסובב 90° (ראש התמונה לצד ימין של הדף)
 c+=`q ${d.c?circ(X(d.x+d.w/2),Y(d.y+d.h/2),d.w/2*K)+' W n ':''}${n3(d.w*K)} 0 0 ${n3(d.h*K)} ${n3(X(d.x))} ${n3(Y(d.y,d.h))} cm /Im${d.i} Do Q\n`});
 const C=pg.cuts||[];if(C.length){c+='0.6 G 0.4 w\n';C.forEach(q=>{c+=(q.c?circ(X(q.x+q.w/2),Y(q.y+q.h/2),q.w/2*K):`${n3(X(q.x))} ${n3(Y(q.y,q.h))} ${n3(q.w*K)} ${n3(q.h*K)} re`)+' S\n'})}
 (pg.lines||[]).forEach(l=>{c+=`0 G ${n3((l[4]||0.3)*K)} w ${n3(X(l[0]))} ${n3(Y(l[1]))} m ${n3(X(l[2]))} ${n3(Y(l[3]))} l S\n`});
 return c+'Q\n'}
// 30.11: pg יכול להיות גם מערך של עמודים (טיוטה משולבת) – עמוד אחד = בדיוק כמו קודם
function mkPdf(pg){if(Array.isArray(pg))return pg.length===1?mkPdf(pg[0]):mkPdfN(pg);const parts=[],offs=[];let len=0;const I=pg.imgs||[];
 const enc=s=>{const u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i)&255;return u};
 const push=b=>{if(typeof b==='string')b=enc(b);parts.push(b);len+=b.length};
 const obj=(n,f)=>{offs[n]=len;push(n+' 0 obj\n');f();push('\nendobj\n')};
 const box=`[0 0 ${PT.w} ${PT.h}]`,cs=content(pg),N=4+I.length;
 push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
 obj(1,()=>push('<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>'));
 obj(2,()=>push('<< /Type /Pages /Count 1 /Kids [3 0 R] >>'));
 obj(3,()=>push(`<< /Type /Page /Parent 2 0 R /MediaBox ${box} /CropBox ${box} /Resources << /XObject << ${I.map((_,i)=>`/Im${i} ${5+i} 0 R`).join(' ')} >> >> /Contents 4 0 R >>`));
 obj(4,()=>{push(`<< /Length ${cs.length} >>\nstream\n`);push(cs);push('endstream')});
 // im.flate – RGB גולמי דחוס zlib (בלי איבוד איכות, ברירת המחדל); im.jpg – JPEG (רק כשאין CompressionStream במכשיר)
 I.forEach((im,i)=>obj(5+i,()=>{const b=im.flate||im.jpg;push(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${im.flate?'FlateDecode':'DCTDecode'} /Length ${b.length} >>\nstream\n`);push(b);push('\nendstream')}));
 const xr=len;let x=`xref\n0 ${N+1}\n0000000000 65535 f \n`;for(let i=1;i<=N;i++)x+=String(offs[i]).padStart(10,'0')+' 00000 n \n';
 push(x+`trailer\n<< /Size ${N+1} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF\n`);
 const out=new Uint8Array(len);let o=0;for(const p of parts){out.set(p,o);o+=p.length}return out}
function mkPdfN(pgs){const parts=[],offs=[];let len=0;
 const enc=s=>{const u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i)&255;return u};
 const push=b=>{if(typeof b==='string')b=enc(b);parts.push(b);len+=b.length};
 const obj=(n,f)=>{offs[n]=len;push(n+' 0 obj\n');f();push('\nendobj\n')};
 const box=`[0 0 ${PT.w} ${PT.h}]`,P=[],seen=new Map();let n=3;pgs.forEach(pg=>{const f=seen.get(pg);if(f){P.push({pg,I:f.I,o:n,r:f});n+=1;return}const I=pg.imgs||[],q={pg,I,o:n};seen.set(pg,q);P.push(q);n+=2+I.length});const N=n-1;
 push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
 obj(1,()=>push('<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>'));
 obj(2,()=>push(`<< /Type /Pages /Count ${P.length} /Kids [${P.map(q=>q.o+' 0 R').join(' ')}] >>`));
 P.forEach(({pg,I,o,r})=>{if(r){obj(o,()=>push(`<< /Type /Page /Parent 2 0 R /MediaBox ${box} /CropBox ${box} /Resources << /XObject << ${I.map((_,i)=>`/Im${i} ${r.o+2+i} 0 R`).join(' ')} >> >> /Contents ${r.o+1} 0 R >>`));return}const cs=content(pg);
  obj(o,()=>push(`<< /Type /Page /Parent 2 0 R /MediaBox ${box} /CropBox ${box} /Resources << /XObject << ${I.map((_,i)=>`/Im${i} ${o+2+i} 0 R`).join(' ')} >> >> /Contents ${o+1} 0 R >>`));
  obj(o+1,()=>{push(`<< /Length ${cs.length} >>\nstream\n`);push(cs);push('endstream')});
  I.forEach((im,i)=>obj(o+2+i,()=>{const b=im.flate||im.jpg;push(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${im.flate?'FlateDecode':'DCTDecode'} /Length ${b.length} >>\nstream\n`);push(b);push('\nendstream')}))});
 const xr=len;let x=`xref\n0 ${N+1}\n0000000000 65535 f \n`;for(let i=1;i<=N;i++)x+=String(offs[i]).padStart(10,'0')+' 00000 n \n';
 push(x+`trailer\n<< /Size ${N+1} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF\n`);
 const out=new Uint8Array(len);let o=0;for(const p of parts){out.set(p,o);o+=p.length}return out}
// עיצוב חדש (ds[i]) – סבב 2 ייתן עיצוב לכל משבצת
const newD=img=>({img:img||0,x:0,y:0,z:1,rot:0,fl:false,auto:false,br:0,ct:0,sat:0,tx:[]});
/* ---------- סבב 2ב: היסטוריה (ביטול / חזרה), הסרת רקע לפי צבע, שמירת פרויקטים ---------- */
// היסטוריה: מחרוזות JSON של פרמטרים בלבד (בלי תמונות). cap צעדי ביטול. commit זהה למצב הנוכחי – לא נרשם
function mkHist(cap){cap=cap||30;let u=[],r=[],cur=null;
 return{init(s){u=[];r=[];cur=s},commit(s){if(s===cur)return false;if(cur!=null)u.push(cur);while(u.length>cap)u.shift();r=[];cur=s;return true},
  undo(){if(!u.length)return null;r.push(cur);cur=u.pop();return cur},redo(){if(!r.length)return null;u.push(cur);cur=r.pop();return cur},
  canUndo:()=>u.length>0,canRedo:()=>r.length>0,cur:()=>cur,all:()=>u.concat(cur!=null?[cur]:[],r)}}
const hexRgb=h=>{const m=/^#([0-9a-f]{6})$/i.exec(String(h||''));if(!m)return null;const v=parseInt(m[1],16);return[v>>16&255,v>>8&255,v&255]};
// הסרת רקע לפי צבע: פיקסל קרוב לצבע (מרחק RGB עד tol% מהמרחק המקסימלי) הופך שקוף; ברבע החיצוני של הטווח – שקיפות הדרגתית (קצה חלק)
function keyColor(data,r,g,b,tol){const T=clamp(+tol||0,0,100)/100*441.6729,lo=T*0.75;if(!(T>0))return data;
 for(let i=0;i<data.length;i+=4){const a=data[i]-r,c=data[i+1]-g,e=data[i+2]-b,d=Math.sqrt(a*a+c*c+e*e);if(d<=lo)data[i+3]=0;else if(d<T)data[i+3]=Math.round(data[i+3]*(d-lo)/(T-lo))}return data}
const TXMAX=12; // 7.12.2026: עד 12 שורות כיתוב (היה 8)
const nm=(v,a,b,df)=>{v=+v;return isFinite(v)?clamp(v,a,b):df},hx=(v,df)=>hexRgb(v)?String(v).toLowerCase():df;
function normT(t){t=t||{};return{s:String(t.s==null?'':t.s).slice(0,60),f:String(t.f||'Rubik').slice(0,40),b:!!t.b,sz:nm(t.sz,1,200,10),col:hx(t.col,'#ffffff'),ol:hx(t.ol,'#000000'),ow:nm(t.ow,0,20,3),sh:!!t.sh,x:nm(t.x,-0.5,1.5,0.5),y:nm(t.y,-0.5,1.5,0.5),arc:['top','bot','ft','fb'].includes(t.arc)?t.arc:'',...rsOf(t),...(nm(t.r,-180,180,0)?{r:nm(t.r,-180,180,0)}:{}),...(t.arc==='ft'||t.arc==='fb'?{k:nm(t.k,10,100,50)}:{})}}
// 7.12.2026: r – סיבוב השורה (מעלות); ft / fb – קשת חופשית (למעלה ∩ / למטה ∪) בכל צורה, k – כמה עגולה (10–100)
const rsOf=t=>{const rs=rsNorm(t.rs,String(t.s==null?'':t.s).slice(0,60).length);return rs.length?{rs}:{}}; // בלי צבעי חלקים – בלי השדה (כמו קודם)
// 7.12.2026: צבע לחלק מהטקסט – rs: [{a,b,c}] (מאינדקס a עד b, לא כולל, בצבע c). חופפים – האחרון גובר
function rsNorm(rs,n){return(Array.isArray(rs)?rs:[]).slice(0,40).map(r=>r&&{a:Math.floor(nm(r.a,0,n,0)),b:Math.floor(nm(r.b,0,n,0)),c:hx(r.c,'')}).filter(r=>r&&r.c&&r.a<r.b)}
// עיצוב משבצת (נקרא מהמכשיר): ערכים בטווח, שדות חסרים – ברירת מחדל. im = אינדקס תמונה פרטית של המשבצת (אין = התמונה הכללית); kc/kt = צבע להסרה ורגישות
function normD(d){d=d||{};const o={img:0,x:nm(d.x,-5,5,0),y:nm(d.y,-5,5,0),z:nm(d.z,0.3,6,1),rot:nm(d.rot,-360,360,0),fl:!!d.fl,auto:!!d.auto,br:nm(d.br,-100,100,0),ct:nm(d.ct,-100,100,0),sat:nm(d.sat,-100,100,0),tx:(Array.isArray(d.tx)?d.tx:[]).slice(0,TXMAX).map(normT)};
 if(d.im!=null&&Number.isInteger(+d.im)&&+d.im>=0)o.im=+d.im;const kc=hx(d.kc,'');if(kc){o.kc=kc;o.kt=nm(d.kt,1,100,25);const bg=hx(d.bg,'');if(bg)o.bg=bg}const fr=hx(d.fr,'');if(fr){o.fr=fr;o.fw=nm(d.fw,0.5,10,2)}const cg=cgNorm(d.cg);if(cg)o.cg=cg;return o}
// גודל מקסימלי (בצד הארוך) לתמונה פרטית של משבצת: הצורך ב-600 DPI (28.11, חדות) כפול 1.5 (מרווח לזום), לפחות 600, עד CAP
const imgCap=L=>!L||!L.n?600:Math.round(clamp(Math.max(L.w,L.h)*1.5/25.4*HDPI,600,CAP));
/* ---------- 28.11.2026 (חדות): רזולוציית עמוד ההדפסה ----------
   600 DPI (A4 = 4961×7016) כשאפשר. מכשיר עם זיכרון נמוך (navigator.deviceMemory, ב-GB; 0 = לא ידוע) מתחיל נמוך יותר.
   כישלון בציור / בקידוד (קנבס שלא הוקצה, toBlob שמחזיר null, חריגה, קובץ ריק) או קובץ גדול מהמגבלה (lim) – הרזולוציה הבאה ברשימה */
const DPIS=[600,450,300];
const dpiPlan=mem=>{mem=+mem||0;return mem>0&&mem<=1?[300]:mem>0&&mem<=2?[450,300]:DPIS.slice()};
// התמונה הכללית: עד 6000 בצד הארוך (513 DPI בדף מלא) כשיש 4GB ומעלה; אחרת / לא ידוע – 4000
const capG=mem=>(+mem||0)>=4?CAPH:CAP;
const pxD=(mm,d)=>Math.round(mm/25.4*(d||DPI));
// אחרי ניסיון ב-plan[i] שיצא size בתים (מעל lim): האינדקס הבא. הגודל של PNG גדל בערך כריבוע ה-DPI – מדלגים על רזולוציה שצפויה לחרוג גם היא. אין – -1
function dpiNext(plan,i,size,lim){for(let j=i+1;j<plan.length;j++){if(!(size>0)||!(lim>0)||j===plan.length-1||size*Math.pow(plan[j]/plan[i],2)<=lim*1.05)return j}return -1}
// tryFn(dpi) → Blob. מחזיר {b, dpi} של הרזולוציה הגבוהה ביותר שהצליחה ועומדת במגבלה. שגיאת "דף ריק" (blank) – עוצרת מיד, בלי ניסיון נוסף
async function dpiTry(plan,tryFn,lim){let last=null,i=0;const P=plan&&plan.length?plan:[DPI];
 while(i>=0&&i<P.length){let b=null;try{b=await tryFn(P[i])}catch(e){if(e&&e.blank)throw e;last=e;b=null}
  const sz=b&&+b.size||0;if(sz>0&&!(lim>0&&sz>lim))return{b,dpi:P[i]};
  if(sz>0){last=Object.assign(new Error('תמונת העמוד גדולה מדי ('+Math.round(sz/1048576)+'MB)'),{big:true});i=dpiNext(P,i,sz,lim)}else{if(!last)last=new Error('התמונה לא נוצרה');i++}}
 throw last}
// DPI של עמוד A4 לפי רוחב התמונה בפיקסלים (דף מהאלבום): הקרוב ביותר מבין 300 / 450 / 600
const dpiOfW=w=>{const d=(+w||0)*25.4/PG.w;return DPIS.reduce((a,b)=>Math.abs(b-d)<Math.abs(a-d)?b:a,DPI)};
// st: {name,k,cu,cut,ds,slots,gi,imgs:[{id,name,w,h,cap}|null]} ← → רשומה לשמירה (בלי תמונות; הקבצים נשמרים בנפרד)
// 30.11: mx (טיוטה משולבת) ו-src ('edbm:<מזהה>') – שדות אופציונליים; בלי טיוטה – הרשומה בדיוק כמו קודם
function projPack(st){st=st||{};const o={v:1,name:String(st.name||'').slice(0,60),k:st.k,cu:st.cu,cut:st.cut!==false,ds:st.ds||[],slots:st.slots||[],gi:st.gi==null?-1:st.gi,
 imgs:(st.imgs||[]).map(m=>m?{id:String(m.id),name:String(m.name||'').slice(0,60),w:m.w|0,h:m.h|0,cap:m.cap|0}:null)};if(st.mx)o.mx=st.mx;if(st.src)o.src=String(st.src).slice(0,40);return JSON.parse(JSON.stringify(o))}
function projUnpack(rec){if(!rec||typeof rec!=='object'||!Array.isArray(rec.imgs))return null;
 const imgs=rec.imgs.map(m=>m&&m.id&&m.w>0&&m.h>0?{id:String(m.id),name:String(m.name||'תמונה').slice(0,60),w:m.w|0,h:m.h|0,cap:m.cap>0?m.cap|0:CAP}:null),ok=i=>Number.isInteger(i)&&i>=0&&i<imgs.length&&!!imgs[i];
 let ds=(Array.isArray(rec.ds)?rec.ds:[]).slice(0,64).map(normD);if(!ds.length)ds=[newD(0)];ds.forEach(d=>{if(d.im!=null&&!ok(d.im))delete d.im;if(d.cg){d.cg=d.cg.filter(ok);if(d.cg.length<2)delete d.cg}});
 const mx=mxNorm(rec.mx,ds.length),cu0=rec.cu||{},cu={sh:cu0.sh==='s'||cu0.sh==='r'?cu0.sh:'c',w:nm(cu0.w,10,200,50),h:nm(cu0.h,10,287,50)},k=rec.k==='mx'&&mx?'mx':rec.k==='cu'||LAYS.some(x=>x[0]===rec.k)?rec.k:'c12';
 const n=k==='mx'?mx.sd.length:layout(k,cu).n,slots=(Array.isArray(rec.slots)?rec.slots:[]).slice(0,n).map(s=>({d:s&&Number.isInteger(+s.d)&&+s.d>=0&&+s.d<ds.length?+s.d:0}));
 let gi=ok(rec.gi)?rec.gi:imgs.findIndex(Boolean);
 const o={name:String(rec.name||'').slice(0,60),k,cu,cut:rec.cut!==false,ds,slots,gi,imgs};if(mx)o.mx=mx;const src=/^edbm:m[0-9a-f]{32}$/.test(String(rec.src||''))?rec.src:'';if(mx||src)o.src=src;return o} // 30.11 סבב 2: המקור (פריט מהמייל) נשמר גם בלי טיוטה משולבת – "שלח ללקוחה לאישור"
/* ---------- סבב 5: אלבום דפים מוכנים ---------- */
// מסמך edba מהענן (אחרי פענוח) → אובייקט נקי, או null. שם עד 60 תווים, פריסה מוכרת (אחרת 'cu'), מידות בטווח, st: ok | up
function albNorm(o){if(!o||typeof o!=='object')return null;const id=String(o.id||'');if(!/^[A-Za-z0-9_-]{8,40}$/.test(id))return null;
 const w=Math.trunc(+o.w)||0,h=Math.trunc(+o.h)||0;
 return{id,nm:String(o.nm==null?'':o.nm).slice(0,60)||'דף',k:o.k==='cu'||LAYS.some(x=>x[0]===o.k)?o.k:'cu',by:String(o.by||''),at:+o.at>0?+o.at:0,w:w>0&&w<=8000?w:0,h:h>0&&h<=8000?h:0,st:o.st==='ok'?'ok':'up'}}
// חיפוש לפי שם: בלי הבדל בין אותיות גדולות / קטנות ובלי רווחים כפולים; ריק = הכול
const albQ=q=>String(q||'').trim().toLowerCase().replace(/\s+/g,' ');
const albFind=(L,q)=>{q=albQ(q);return(L||[]).filter(a=>a&&(!q||albQ(a.nm).includes(q)))};
const albLay=a=>a&&a.k&&a.k!=='cu'?layTxt(layout(a.k)):'גודל חופשי';
// כיול ברירת מחדל = מדפיסים את תמונת הדף כמו שהיא (בלי ציור מחדש, ולתחנה – הפניה לאלבום בלי העלאה)
// 28.11.2026 (תקלה בשטח: דף ריק): החלק של הפיקסלים שאינם לבנים (סטייה של יותר מ-thr מלבן באחד הערוצים). data – RGBA של קנבס אטום
function inkFrac(data,thr){thr=thr==null?16:thr;const n=Math.floor((data&&data.length||0)/4);if(!n)return 0;let k=0;
 for(let i=0;i<n*4;i+=4)if(255-Math.min(data[i],data[i+1],data[i+2])>thr)k++;return k/n}
const BLANK_MIN=0.002,BLANK_MSG='הדף יצא ריק – התמונות לא צוירו עליו, ולכן הוא לא נשלח ולא נשמר (כדי לא לבזבז דף אכיל). פתחו את התמונה מחדש ונסו שוב.';
const calId=c=>{c=calNorm(c);return c.sx===1&&c.sy===1&&c.ox===0&&c.oy===0};
// "פתח לעריכה": החלק של הדף שבתוך השוליים (5 מ"מ מכל צד) – בפריסת "A4 מלא" הוא חוזר לאותו מקום ובאותו גודל
function albCrop(w,h){const x=Math.round(w*PG.m/PG.w),y=Math.round(h*PG.m/PG.h);return{x,y,w:Math.max(1,w-2*x),h:Math.max(1,h-2*y)}}
/* ---------- 30.11.2026: טיוטה לפי הוראות המייל ---------- */
const SHS=['c','s','r'],MXP=20,MXS=300; // תקרת הטיוטה: עד 20 דפים, עד 300 צורות בדף (כמו mxNorm – אחרת הטיוטה לא תיפתח מחדש)
// אריזת מדפים: items [{sh,w,h,n}] (מ"מ; עיגול / ריבוע – h=w). החתיכות ממוינות לפי גובה יורד, שורה אחרי שורה בתוך השטח המותר (200×287) עם רווח PG.g
// (מכסה את הגלישה 1.5 מ"מ מכל צד); מלבן שלא נכנס – מסובב 90° אם כך הוא נכנס (rot); דף חדש כשאין מקום. כל שורה ממורכזת לרוחב.
// מחזיר {pages:[{slots:[{x,y,w,h,sh,item,rot?}]}], over:[אינדקסים של פריטים שלא נכנסים / לא תקינים], lb (מספר הדפים המינימלי לפי שטח)}
function pack(items){const W=PG.w-2*PG.m,H=PG.h-2*PG.m,g=PG.g,e=1e-9,P=[],over=[],pcs=[];let area=0;
 (Array.isArray(items)?items:[]).forEach((it,i)=>{const sh=it&&SHS.includes(it.sh)?it.sh:'',w=+(it&&it.w),h=sh==='r'?+it.h:w,n=Math.min(500,Math.trunc(+(it&&it.n)));
  if(!sh||!(w>0)||!(h>0)||!(n>=1)){over.push(i);return}
  let pw=w,ph=h,rot=false;if(!(pw<=W+e&&ph<=H+e)){if(sh==='r'&&h<=W+e&&w<=H+e){pw=h;ph=w;rot=true}else{over.push(i);return}}
  for(let k=0;k<n;k++)pcs.push({w:pw,h:ph,sh,item:i,rot});area+=n*(pw+g)*(ph+g)});
 pcs.sort((a,b)=>b.h-a.h||b.w-a.w||a.item-b.item);
 for(const q of pcs){let done=false;
  for(const p of P){if(p.n>=MXS)continue;for(const r of p.rows)if(q.h<=r.h+e&&r.x+q.w<=W+e){r.list.push({q,x:r.x});r.x+=q.w+g;done=true;break}
   if(!done&&p.y+q.h<=H+e){p.rows.push({y:p.y,h:q.h,x:q.w+g,list:[{q,x:0}]});p.y+=q.h+g;done=true}if(done){p.n++;break}}
  if(!done)P.push({n:1,rows:[{y:0,h:q.h,x:q.w+g,list:[{q,x:0}]}],y:q.h+g})}
 const pages=P.map(p=>({slots:p.rows.flatMap(r=>{const dx=(W-(r.x-g))/2;return r.list.map(o=>Object.assign({x:PG.m+dx+o.x,y:PG.m+r.y+(r.h-o.q.h)/2,w:o.q.w,h:o.q.h,sh:o.q.sh,item:o.q.item},o.q.rot?{rot:1}:{}))})}));
 return{pages,over,lb:pcs.length?Math.ceil(area/((W+g)*(H+g))-1e-6):0}}
// מרכוז על הדמות: box [ymin,xmin,ymax,xmax] (0–1000) בתמונה iw×ih שממלאת (cover, זום 1) משבצת sw×sh → {x,y} (ההזזה של העיצוב, ביחס למשבצת).
// מוגבל כך שהתמונה עדיין מכסה את כל המשבצת (בלי שוליים לבנים). בלי box תקין – 0,0 (מרכז התמונה)
function focus(box,iw,ih,sw,sh){if(!Array.isArray(box)||box.length!==4||!(iw>0&&ih>0&&sw>0&&sh>0))return{x:0,y:0};const b=box.map(Number);if(!b.every(v=>isFinite(v)))return{x:0,y:0};
 const cx=clamp((b[1]+b[3])/2000,0,1),cy=clamp((b[0]+b[2])/2000,0,1),sc=Math.max(sw/iw,sh/ih),mx=Math.max(0,(iw*sc-sw)/(2*sw)),my=Math.max(0,(ih*sc-sh)/(2*sh)),r4=v=>Math.round(v*1e4)/1e4+0;
 return{x:r4(clamp(-(cx-0.5)*iw*sc/sw,-mx,mx)),y:r4(clamp(-(cy-0.5)*ih*sc/sh,-my,my))}}
// הטיוטה: items (plan.items מהשרת, מ"מ) + imgs[f] = {w,h,box} (null – אין תמונה / PDF) → {mx:{pages,sd,warn}, ds:[{f,x,y,rot}]}.
// פריט חסר / בלי תמונה / שלא נכנס – לא נארז, ומופיע ב-warn ("לבדוק" / "לא נכנס"). אין ניחוש של מידות
const cmT=(sh,w,h)=>sh==='c'?`עיגול ${cm(w)} ס"מ`:sh==='s'?`ריבוע ${cm(w)} ס"מ`:`מלבן ${cm(w)}×${cm(h)} ס"מ`;
function draft(items,imgs){const ok=[],ref=[],warn=[],L=Array.isArray(items)?items.slice(0,20):[],I=Array.isArray(imgs)?imgs:[];
 L.forEach((it,i)=>{const sh=it&&SHS.includes(it.sh)?it.sh:'',w=+(it&&it.w),h=sh==='r'?+(it&&it.h):w,n=Math.trunc(+(it&&it.n)),q=it&&typeof it.q==='string'&&it.q.trim()?'"'+it.q.trim().slice(0,80)+'"':'פריט '+(i+1);
  if(!sh||!(w>0)||!(h>0)||!(n>=1&&n<=200)){warn.push(q+' – חסר פרט (צורה / מידה / כמות) – לבדוק');return}
  const im=Number.isInteger(it.f)?I[it.f]:null;if(!im||!(im.w>0&&im.h>0)){warn.push(q+' – לא ברור לאיזו תמונה (או שזה קובץ PDF) – לבדוק');return}
  if(it.many){warn.push(q+' – כמות גדולה – לבדוק');return}
  ok.push({sh,w,h,n});ref.push(i)});
 // תקרה: פריט שמעביר את הטיוטה מעל 20 דפים – לא נארז ("כמות גדולה – לבדוק")
 let P=pack(ok);if(P.pages.length>MXP){const keep=[];for(let k=0;k<ok.length;k++){keep.push(k);if(pack(keep.map(x=>ok[x])).pages.length>MXP){keep.pop();const it=L[ref[k]];warn.push((it&&typeof it.q==='string'&&it.q.trim()?'"'+it.q.trim().slice(0,80)+'"':cmT(ok[k].sh,ok[k].w,ok[k].h))+' – כמות גדולה (יותר מ-'+MXP+' דפים) – לבדוק')}}
  const ok2=keep.map(x=>ok[x]),ref2=keep.map(x=>ref[x]);ok.length=0;ref.length=0;ok.push(...ok2);ref.push(...ref2);P=pack(ok)}
 P.over.forEach(k=>{const it=ok[k];warn.push(cmT(it.sh,it.w,it.h)+' – לא נכנס בדף A4 (עד 20×28.7 ס"מ) – לברר עם הלקוחה')});
 const ds=[],map={},sd=[];
 const pages=P.pages.map(p=>({slots:p.slots.map(q=>{if(map[q.item]==null){map[q.item]=ds.length;const f=L[ref[q.item]].f,im=I[f],c=q.rot?{x:0,y:0}:focus(im.box,im.w,im.h,q.w,q.h);ds.push({f,x:c.x,y:c.y,rot:q.rot?90:0})}
  sd.push(map[q.item]);return{x:q.x,y:q.y,w:q.w,h:q.h,sh:q.sh}})}));
 return{mx:{pages,sd,warn:warn.slice(0,10)},ds}}
// mx מהמכשיר (רשומת פרויקט) → נקי, או null: עד 20 דפים, עד 300 משבצות בדף, כל משבצת בתוך הדף, sd – עיצוב תקין לכל משבצת
function mxNorm(mx,nds){if(!mx||typeof mx!=='object'||!Array.isArray(mx.pages)||!mx.pages.length||mx.pages.length>MXP)return null;const out=[];
 for(const p of mx.pages){const S0=p&&Array.isArray(p.slots)?p.slots:null;if(!S0||!S0.length||S0.length>MXS)return null;const sl=[];
  for(const q of S0){const x=+(q&&q.x),y=+(q&&q.y),w=+(q&&q.w),h=+(q&&q.h),sh=q&&SHS.includes(q.sh)?q.sh:'';
   if(!sh||![x,y,w,h].every(isFinite)||w<5||h<5||x<0||y<0||x+w>PG.w+1e-6||y+h>PG.h+1e-6)return null;sl.push({x,y,w,h,sh})}out.push({slots:sl})}
 const N=out.reduce((a,p)=>a+p.slots.length,0),sd=Array.isArray(mx.sd)?mx.sd.slice(0,N):[];if(sd.length!==N||!sd.every(d=>Number.isInteger(d)&&d>=0&&(nds==null||d<nds)))return null;
 return{pages:out,sd,warn:(Array.isArray(mx.warn)?mx.warn:[]).slice(0,10).map(t=>String(t||'').slice(0,200)).filter(Boolean)}}
// הפריסה של דף p בטיוטה המשולבת. j – אינדקס המשבצת בכל העבודה; shape / w / h – של המשבצת sel (אם היא בדף הזה), אחרת של הראשונה בדף (לעורך)
function mxLay(mx,p,sel){const P=mx&&Array.isArray(mx.pages)?mx.pages:[],pi=clamp(Math.trunc(+p)||0,0,Math.max(0,P.length-1));let j0=0;for(let i=0;i<pi;i++)j0+=P[i].slots.length;
 const slots=(P[pi]?P[pi].slots:[]).map((q,i)=>({x:q.x,y:q.y,w:q.w,h:q.h,sh:q.sh,j:j0+i})),s=slots.find(q=>q.j===sel)||slots[0]||{w:0,h:0,sh:'c'};
 return{k:'mx',p:pi,np:P.length,N:P.reduce((a,q)=>a+q.slots.length,0),j0,n:slots.length,slots,shape:s.sh,w:s.w,h:s.h}}
// 7.12.2026: כמות עותקים (1–10, בקשת בעל העסק). cpN – מספר תקין; rep – הרשימה חוזרת n פעמים (אותם אובייקטים – ב-PDF בלי שכפול תמונות)
const CPMAX=10,cpN=v=>Math.max(1,Math.min(CPMAX,Math.floor(+v)||1)),rep=(a,n)=>{const o=[];for(let i=0;i<cpN(n);i++)o.push(...a);return o};
/* 9.12.2026: כמה קבצים בבת אחת – הדף של כל תמונה / עמוד PDF (iw×ih פיקסלים). mode 'full' (ברירת מחדל, כמו "A4 מלא" בעריכה): ממלא את המשבצת
   עם הגלישה (cover, ממורכז – הקצוות העודפים נחתכים); 'fit': כל התמונה בתוך השוליים, בלי חיתוך. תמונה לרוחב – מסובבת ב-90° (r, כמו fullL).
   מחזיר {r, x,y,w,h (המשבצת לציור במ"מ), sx,sy,sw,sh (החלק מהמקור בפיקסלים), cut (קו החיתוך)} */
function mbFit(iw,ih,mode){const bl=PG.bl,W=PG.w-2*PG.m,H=PG.h-2*PG.m,r=iw>ih*1.05?1:0,a=r?ih:iw,b=r?iw:ih;
 if(mode==='fit'){const k=Math.min(W/a,H/b),w=a*k,h=b*k,x=PG.m+(W-w)/2,y=PG.m+(H-h)/2;return{r,x,y,w,h,sx:0,sy:0,sw:iw,sh:ih,cut:{x,y,w,h}}}
 const BW=W+2*bl,BH=H+2*bl,k=Math.max(BW/a,BH/b),cw=BW/k,ch=BH/k,sw=r?ch:cw,sh=r?cw:ch;
 return{r,x:PG.m-bl,y:PG.m-bl,w:BW,h:BH,sx:(iw-sw)/2,sy:(ih-sh)/2,sw,sh,cut:{x:PG.m,y:PG.m,w:W,h:H}}}
const MBMAX=50; // כמה קבצים בבת אחת: עד 50 דפים
/* 11.12.2026 (בעל העסק): קולאז' – כמה תמונות על דף A4 מלא, ברשת אוטומטית ושווה; כל תמונה ממלאת את התא שלה (cover).
   d.cg – אינדקסים של תמונות (2–CG_MAX, בלי כפילויות). פעיל רק בפריסה 'full' (cgOn); עיצוב בלי השדה – בדיוק כמו קודם */
const CG_MAX=8,CG_GAP=2;
function cgNorm(v){if(!Array.isArray(v))return null;const o=[];for(const x of v){const i=+x;if(Number.isInteger(i)&&i>=0&&i<64&&!o.includes(i))o.push(i);if(o.length>=CG_MAX)break}return o.length>=2?o:null}
const cgOn=(k,d)=>k==='full'&&!!d&&Array.isArray(d.cg)&&d.cg.length>=2;
// n תאים שווים במלבן W×H (רווח g): הרשת שנותנת את התא הגדול ביותר (לפי הצלע הקצרה), בשוויון – פחות תאים ריקים. שורה אחרונה חלקית – ממורכזת. x,y – ביחס לפינה
function cgCells(n,W,H,g){let b=null;g=g==null?CG_GAP:g;for(let c=1;c<=n;c++){const r=Math.ceil(n/c),w=(W-(c-1)*g)/c,h=(H-(r-1)*g)/r,s=Math.min(w,h);if(w>0&&h>0&&(!b||s>b.s+1e-9||(Math.abs(s-b.s)<1e-9&&c*r<b.c*b.r)))b={c,r,w,h,s}}
 const out=[];if(!b)return out;for(let i=0;i<n;i++){const y=Math.floor(i/b.c),x=i%b.c,inRow=y===b.r-1?n-y*b.c:b.c,dx=(b.c-inRow)*(b.w+g)/2;out.push({x:dx+x*(b.w+g),y:y*(b.h+g),w:b.w,h:b.h})}return out}
const API={TXMAX,rsNorm,normT,CPMAX,cpN,rep,mbFit,MBMAX,PG,K,PT,DPI,CAP,HDPI,CAPH,DPIS,dpiPlan,capG,pxD,dpiNext,dpiTry,dpiOfW,LAYS,inkFrac,BLANK_MIN,BLANK_MSG,albNorm,albQ,albFind,albLay,calId,albCrop,MXP,MXS,pack,focus,draft,mxNorm,mxLay,fitGrid,fitFill,place,layout,layTxt,laySz,cm,dpi,grade,CAL0,calNorm,calFrom,calMap,calXf,pdfScale,fitCap,levels,luts,adjust,adjNeeded,visual,mkPdf,newD,mkHist,hexRgb,keyColor,normD,imgCap,projPack,projUnpack,CG_MAX,CG_GAP,cgNorm,cgOn,cgCells};
// ---- END COPY ----
return API;
})({});
