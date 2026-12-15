/* הדפסת דף אכיל (26.11.2026) – אריח "הדפסת דף אכיל": דף A4 אכיל במדפסת הזרקת דיו, חיתוך במספריים.
   אשף 3 צעדים (סבב 2): 1 תמונה (גלריה, מצלמה, PDF – pdf.js המקומי) · 2 עריכה ופריסה במסך אחד (A4 מלא, A5×2, עיגולים / ריבועים
   6/12/24/36 עם הגודל בס"מ, גודל חופשי; העורך edb-edit.js; תצוגה חיה של הדף האמיתי) · 3 הדפסה: כל משבצת ב-300 DPI עם גלישה (bleed) של 1.5 מ"מ מעבר לקו החיתוך, קווי חיתוך אפורים דקים,
   PDF עם MediaBox בדיוק 595.28×841.89 נקודות (A4), כיול (קנה מידה והזזה) שנשמר במכשיר (lp-edb-cal) ומוחל על כל הדפסה.
   העבודה עצמה נשארת במכשיר. מפתחות חדשים במכשיר בלבד: lp-edb-cal, lp-edb-prn (הגדרת תחנת ההדפסה – edb-station.js).
   סבב 2: שליחה לתחנת הדפסה במחשב (תור בענן edbq + תמונות זמניות ב-Storage) – edb-station.js. 36 עיגולים / ריבועים – רשת 6×6 (בחירת בעל העסק).
   הרשאה: מנהל / מנהל־על, או עובד עם המתג edb ("הדפסת דף אכיל", כבוי כברירת מחדל).
   מבנה הנתונים מוכן לסבב 2 (תמונה שונה לכל משבצת): imgs[] · ds[] (עיצוב: תמונה, מיקום, זום, סיבוב, התאמות, כיתובים) · slots[] = {d: אינדקס עיצוב}.
   כל ההדפסה עוברת דרך פונקציה אחת: EdbPrint.send – עוזר ההדפסה המקומי (בתחנה) / שליחה לתחנה / טלפון (PdfPrint) / דפדפן (iframe A4 בלי שוליים).
   החלק הטהור (EdbCore) מיוצא גם ל-Node – firebase/tests/edb-print.unit.test.js.
   סבב 5 (27.11.2026, אחרי הבדיקה בטלפון): כניסה למסך תמיד מצעד 1; אם העבודה האחרונה במכשיר לא הודפסה (pr ברשומת הפרויקט) – פס למטה
     10 שניות "להמשיך את העבודה הקודמת?". אלבום דפים מוכנים בענן (edba + edb_album/{id}/page.png, thumb.jpg) – משותף לכל המכשירים בעסק:
     "שמור לאלבום" בצעד 3 (רק בלחיצה – תמונות מהגלריה לא עולות לענן), "אלבום" בצעד 1: הדפסה מיד (לתחנה – הפניה alb, בלי העלאה) או פתיחה לעריכה.
   28.11.2026 (חדות, בקשת בעל העסק): עמוד ה-PNG ב-600 DPI כשאפשר (נסיגה ל-450 / 300 בכישלון ציור / קידוד, בזיכרון נמוך, או כשהקובץ חורג מ-30MB
     בשליחה לענן) – dpiPlan / dpiTry. קווי חיתוך בעובי שלם של פיקסלים. תמונות המקור לא מוקטנות מתחת לצורך של 600 DPI (imgCap, capG). PDF לטלפון – 300 DPI.
   30.11.2026 (טיוטה לפי הוראות המייל, בקשת בעל העסק): פריסה משולבת k:'mx' – כמה צורות ומידות בדף אחד וכמה דפים (pack – אריזת מדפים), עיצוב אחד לכל
     צירוף תמונה+מידה+צורה, ממורכז על הדמות (focus). S.mx = {pages:[{slots:[{x,y,w,h,sh}]}], sd (עיצוב לכל משבצת), warn}. נפתחת מהמייל (fromPlan, edb-mail.js).
     ברשומת הפרויקט במכשיר – שדות אופציונליים mx ו-src (גרסה ישנה פותחת 12 עיגולים). "הדפסה" – כל הדפים במשלוח אחד. */
(function(root){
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
function projPack(st){st=st||{};const o={v:1,name:String(st.name||'').slice(0,60),k:st.k,cu:st.cu,cut:st.cut===true,ds:st.ds||[],slots:st.slots||[],gi:st.gi==null?-1:st.gi,
 imgs:(st.imgs||[]).map(m=>m?{id:String(m.id),name:String(m.name||'').slice(0,60),w:m.w|0,h:m.h|0,cap:m.cap|0}:null)};if(st.mx)o.mx=st.mx;if(st.src)o.src=String(st.src).slice(0,40);return JSON.parse(JSON.stringify(o))}
function projUnpack(rec){if(!rec||typeof rec!=='object'||!Array.isArray(rec.imgs))return null;
 const imgs=rec.imgs.map(m=>m&&m.id&&m.w>0&&m.h>0?{id:String(m.id),name:String(m.name||'תמונה').slice(0,60),w:m.w|0,h:m.h|0,cap:m.cap>0?m.cap|0:CAP}:null),ok=i=>Number.isInteger(i)&&i>=0&&i<imgs.length&&!!imgs[i];
 let ds=(Array.isArray(rec.ds)?rec.ds:[]).slice(0,64).map(normD);if(!ds.length)ds=[newD(0)];ds.forEach(d=>{if(d.im!=null&&!ok(d.im))delete d.im;if(d.cg){d.cg=d.cg.filter(ok);if(d.cg.length<2)delete d.cg}});
 const mx=mxNorm(rec.mx,ds.length),cu0=rec.cu||{},cu={sh:cu0.sh==='s'||cu0.sh==='r'?cu0.sh:'c',w:nm(cu0.w,10,200,50),h:nm(cu0.h,10,287,50)},k=rec.k==='mx'&&mx?'mx':rec.k==='cu'||LAYS.some(x=>x[0]===rec.k)?rec.k:'c12';
 const n=k==='mx'?mx.sd.length:layout(k,cu).n,slots=(Array.isArray(rec.slots)?rec.slots:[]).slice(0,n).map(s=>({d:s&&Number.isInteger(+s.d)&&+s.d>=0&&+s.d<ds.length?+s.d:0}));
 let gi=ok(rec.gi)?rec.gi:imgs.findIndex(Boolean);
 const o={name:String(rec.name||'').slice(0,60),k,cu,cut:rec.cut===true,ds,slots,gi,imgs};if(mx)o.mx=mx;const src=/^edbm:m[0-9a-f]{32}$/.test(String(rec.src||''))?rec.src:'';if(mx||src)o.src=src;return o} // 30.11 סבב 2: המקור (פריט מהמייל) נשמר גם בלי טיוטה משולבת – "שלח ללקוחה לאישור"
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
root.EdbCore=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;
if(typeof window==='undefined'||typeof ACT==='undefined'||typeof V==='undefined')return;

/* =================== המסך =================== */
const CALK='lp-edb-cal',T='הדפסת דף אכיל';
const S={mb:null,mx:null,mxp:0,src:'',pr:0,alb:null,st:1,k:'c12',cu:{sh:'c',w:50,h:50},L:null,img:null,imgs:[],gi:-1,ds:[newD(0)],slots:[],selS:-1,mode:'all',pvBig:false,cut:false,cp:1,op:{},pdf:null,ptg:-1,busy:0,sel:-1,pid:null,pname:'',saveErr:'',rst:0};
const mgr=()=>(typeof isA==='function'&&isA())||!!(SY&&SY.sa);
const ok=()=>!!SY&&!SY.mg&&!(typeof bzOff==='function'&&bzOff('showEdb'))&&(mgr()||(typeof isW==='function'&&isW()&&!!(SY.perms&&SY.perms.edb===true)));
// 30.11: טיוטה משולבת (k:'mx') – הפריסה של הדף המוצג (S.mxp); משבצות כל הדפים ב-S.slots, והעיצוב של כל משבצת קבוע (S.mx.sd)
const lay=()=>{if(S.k==='mx'){if(S.mx){const L=S.L=mxLay(S.mx,S.mxp,S.selS),sd=S.mx.sd;if(S.slots.length!==sd.length||S.slots.some((x,i)=>!x||x.d!==sd[i]))S.slots=sd.map(d=>({d}));if(S.selS>=sd.length)S.selS=-1;return L}S.k='c12'}
 if(!S.L||S.L.k!==S.k||S.k==='cu')S.L=layout(S.k,S.cu);if(S.slots.length!==S.L.n){S.slots=S.L.slots.map((_,i)=>S.slots[i]||{d:0});if(S.selS>=S.slots.length)S.selS=-1}return S.L};
const calGet=()=>{try{return calNorm(JSON.parse(localStorage.getItem(CALK)||'null'))}catch(e){return calNorm()}};
const calSet=c=>{try{localStorage.setItem(CALK,JSON.stringify(calNorm(c)))}catch(e){}};
const fnH=s=>root.EdbQ?root.EdbQ.fnH(s):esc(s); // 9.12.2026: שם קובץ – מבודד, הסיומת משמאל לימין (edb-station.js)
const St=()=>root.EdbSt||null,isNatv=()=>!!(typeof shNat==='function'&&shNat());
const devMem=()=>{try{return +navigator.deviceMemory||0}catch(e){return 0}}; // 28.11: זיכרון המכשיר ב-GB (Chrome / WebView), 0 = לא ידוע
const redraw=()=>{try{mark();if(cur().v==='edb')rerender()}catch(e){}};
const freeCv=c=>{if(c){c.width=0;c.height=0}};
const freeImg=m=>{if(m){freeCv(m.c);freeCv(m.p)}};
// סבב 2ב: כל התמונות של העבודה (imgs; האינדקס יציב, מקום ריק = null). S.img = התמונה הכללית (imgs[gi]); לכל עיצוב (ds[i]) אפשר im = תמונה פרטית
const imgOfD=d=>d&&d.im!=null&&S.imgs[d.im]?S.imgs[d.im]:S.img;
// 11.12.2026: קולאז' (d.cg, רק ב-A4 מלא) – התמונות לציור (EdbEdit.draw o.cg). full – העותק המלא (הדפסה), אחרת – העותק הקטן (תצוגה)
const cgOf=(L,d,full)=>L&&cgOn(L.k,d)?i=>{const m=S.imgs[i];return m?{img:m,src:full?m.c:m.p}:null}:null;
const curD=()=>{const L=lay(),i=S.selS>=0&&S.selS<S.slots.length?S.selS:(L.j0||0);return S.ds[S.slots[i]?S.slots[i].d:0]||S.ds[0]};
// גודל המשבצת של עיצוב (טיוטה משולבת: לכל עיצוב מידה משלו) – לעורך / למד האיכות
const szD=d=>{const L=lay();if(L.k!=='mx')return L;const di=S.ds.indexOf(d),j=di<0?-1:S.slots.findIndex(x=>x.d===di);if(j<0)return L;let p=0,k=j;while(p<S.mx.pages.length&&k>=S.mx.pages[p].slots.length){k-=S.mx.pages[p].slots.length;p++}const q=S.mx.pages[p]&&S.mx.pages[p].slots[k];return q?{w:q.w,h:q.h,shape:q.sh}:L};
const freeAll=()=>{S.imgs.forEach(freeImg);S.imgs=[];S.gi=-1;S.img=null;try{if(root.EdbEdit)root.EdbEdit.freeKey()}catch(e){}H=mkHist(30)};
let H=mkHist(30);
const relPdf=()=>{if(S.pdf&&S.pdf.doc){try{S.pdf.doc.destroy()}catch(e){}}S.pdf=null};
const css=`<style>#edbW .edSt{display:flex;gap:6px;margin-bottom:10px}#edbW .edSt button{flex:1;min-height:44px;border-radius:12px;border:2px solid var(--line);background:var(--card);color:var(--mut);font-weight:700;font-size:.85rem;padding:0 2px}
#edbW .edSt button.on{border-color:var(--acc);color:var(--acc)}#edbW .edSt button.dn{color:var(--acc)}
#edbW .edG{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}#edbW .edO{min-height:52px;border-radius:12px;border:2px solid var(--line);background:var(--card);color:inherit;font-weight:700;font-size:1.05rem;display:flex;align-items:center;justify-content:center;gap:6px}
#edbW .edL{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:8px;margin-bottom:10px}#edbW .edL .edG{gap:6px}#edbW .edLh{font-size:.8rem;color:var(--mut);margin:4px 0 3px}#edbW .edL .edO{min-height:44px;font-size:.95rem}
#edbW .edPg{text-align:center}#edbW .edPg canvas{display:block;margin:8px auto;width:100%;max-width:240px;background:#fff;border-radius:4px;box-shadow:0 1px 6px #0008}#edbW .edPg small{display:block}
#edbW .edO2{flex-direction:column;gap:2px;padding:4px 2px;line-height:1.1}#edbW .edO2 small{font-size:.72rem;font-weight:400;color:var(--mut)}#edbW .edO2.on small{color:var(--acc)}
#edbW .edO.on{border-color:var(--acc);color:var(--acc);box-shadow:0 0 0 2px color-mix(in srgb,var(--acc) 30%,transparent)}#edbW .edO.w2{grid-column:span 2}
#edbW .edH{margin:14px 0 6px;font-weight:700}#edbW .edNav{display:flex;gap:8px;margin-top:14px}#edbW .edNav .btn{flex:1}
#edbW .edBig{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}#edbW .edBig label{min-height:84px;flex-direction:column;font-size:1rem;cursor:pointer}
#edbW .edAlb{grid-column:1/-1;min-height:64px;border-color:var(--acc);color:var(--acc);gap:10px;cursor:pointer}#edbW .edAlb span{display:flex;flex-direction:column;align-items:flex-start;gap:2px}#edbW .edAlb small{font-size:.75rem;font-weight:400;color:var(--mut)}
#edbW .edTh{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px}#edbW .edTh button{border:2px solid var(--line);border-radius:8px;background:#fff;padding:3px;min-height:60px}#edbW .edTh button.on{border-color:var(--acc)}
#edbW .edTh img{width:100%;display:block}#edbW .edTh small{display:block;color:#333}
#edbW .edQ{display:inline-flex;align-items:center;gap:6px;font-weight:700}#edbW .edQ i{width:12px;height:12px;border-radius:50%;display:inline-block}
#edbW .edQ.g i{background:#2fae5b}#edbW .edQ.y i{background:#e6b422}#edbW .edQ.r i{background:#e0483e}#edbW .edQ.r{color:#e0483e}
#edbW .edCp{display:flex;align-items:center;gap:10px;margin-top:8px}#edbW .edCp span{flex:1;font-weight:700}#edbW .edCp .btn{width:48px;min-height:44px;padding:0;font-size:1.4rem}#edbW .edCp b{min-width:2ch;text-align:center;font-size:1.2rem}
#edbW .edSec{padding:0;overflow:hidden}#edbW .edSecH{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:52px;padding:10px 14px;background:none;border:0;color:inherit;font:inherit;font-weight:700;text-align:start;cursor:pointer}#edbW .edSecH span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#edbW .edSecH i{font-style:normal;flex:none;width:34px;height:34px;border-radius:50%;border:2px solid var(--acc);color:var(--acc);display:flex;align-items:center;justify-content:center;font-size:1.4rem;line-height:1}#edbW .edSecB{padding:0 14px 14px}#edbW .edSecB .edL{border:0;padding:0;margin:0;background:none}
#edbW .edWarn{border:2px solid var(--acc);border-radius:12px;padding:10px;font-weight:700;color:var(--acc);margin:10px 0}
#edbW label.f{display:block;margin:6px 0}#edbW label.f input,#edbW label.f select{width:100%;min-height:44px}
#edbW .edPv{display:flex;gap:10px;align-items:flex-start}#edbW .edPv .edPg{flex:none;width:136px;padding:0}#edbW .edPv.big{flex-direction:column;align-items:stretch}#edbW .edPv.big .edPg{width:100%}#edbW .edPv.big canvas{max-width:300px}
#edbW .edPv canvas{margin:0 auto;max-width:136px}#edbW .edTb{display:flex;flex-direction:column;gap:6px;flex:1;min-width:0}#edbW .edPv.big .edTb{flex-direction:row;flex-wrap:wrap}#edbW .edTb .btn{min-height:40px;padding:4px 6px;font-size:.85rem}#edbW .edPv.big .edTb .btn{flex:1}
#edbW .edR{display:flex;gap:8px;align-items:center}#edbW .edR>*{flex:1}#edbW details{margin-top:10px}#edbW input[type=range]{accent-color:var(--acc)}#edbW .edBig svg{width:30px;height:30px}#edbW summary{min-height:44px;display:flex;align-items:center;font-weight:700;cursor:pointer}</style>`;
// סבב 2 (בקשת בעל העסק): 3 צעדים – 1 תמונה · 2 עריכה ופריסה (מסך אחד, עם תצוגת הדף האמיתי) · 3 הדפסה
const steps=()=>{const n=['תמונה','עריכה ופריסה','הדפסה'];return `<div class="edSt">${n.map((t,i)=>`<button data-a="edbSt" data-v="${i+1}" class="${S.st===i+1?'on':S.st>i+1?'dn':''}">${i+1} ${t}</button>`).join('')}</div>`};
const nav=(back,next,nextT,dis)=>`<div class="edNav">${back?`<button class="btn g" data-a="edbSt" data-v="${S.st-1}">חזרה</button>`:''}${next?`<button class="btn" data-a="edbSt" data-v="${S.st+1}"${dis?' disabled':''}>${nextT||'הבא'}</button>`:''}</div>`;
// שורת הפריסה (בראש צעד 2): כפתורים קטנים עם הגודל המודפס בס"מ
function layBar(){const L=lay(),o=(k,t,c)=>`<button class="edO edO2${c?' '+c:''}${S.k===k?' on':''}" data-a="edbLay" data-v="${k}"><span>${t}</span>${k==='cu'?'':`<small>${esc(laySz(layout(k)))}</small>`}</button>`;
 let h=`<div class="edL"><div class="edLh">עיגולים</div><div class="edG">${[6,12,24,36,48].map(n=>o('c'+n,n)).join('')}</div>
<div class="edLh">ריבועים</div><div class="edG">${[6,12,24,36,48].map(n=>o('s'+n,n)).join('')}</div>
<div class="edLh">דף שלם / אחר</div><div class="edG">${o(S.k==='fullL'?'fullL':'full','A4 מלא')}${o(S.k==='a5L'?'a5L':'a5','A5 ×2')}${o('cu','גודל חופשי','w2')}${S.mx?`<button class="edO edO2${S.k==='mx'?' on':''}" data-a="edbLay" data-v="mx" style="grid-column:1/-1"><span>טיוטה מהמייל</span><small>${S.mx.pages.length===1?'דף אחד':S.mx.pages.length+' דפים'}</small></button>`:''}</div>`;
 // 7.12.2026: כיוון העיצוב – לאורך / לרוחב (A4 מלא, A5 ×2). המקום בדף לא משתנה; העיצוב מסתובב ב-90°
 const OR={full:'fullL',fullL:'full',a5:'a5L',a5L:'a5'};if(OR[S.k]){const ls=L.w>L.h,b=(v,t)=>`<button class="edO edO2${ls===v?' on':''}" data-a="edbLay" data-v="${ls===v?S.k:OR[S.k]}"><span>${t}</span></button>`;h+=`<div class="edLh">כיוון</div><div class="edG">${b(false,'לאורך')}${b(true,'לרוחב')}</div>`}
 if(S.k==='cu')h+=`<div style="margin-top:6px"><label class="f"><span>צורה</span><select data-c="edbCu" name="sh">${[['c','עיגול'],['s','ריבוע'],['r','מלבן']].map(([v,t])=>`<option value="${v}"${S.cu.sh===v?' selected':''}>${t}</option>`).join('')}</select></label>
<div class="edR"><label class="f"><span>${S.cu.sh==='c'?'קוטר':'רוחב'} (מ"מ) – ${cm(S.cu.w)} ס"מ</span><input type="number" inputmode="decimal" min="10" max="200" data-c="edbCu" name="w" value="${S.cu.w}"></label>${S.cu.sh==='r'?`<label class="f"><span>גובה (מ"מ) – ${cm(S.cu.h)} ס"מ</span><input type="number" inputmode="decimal" min="10" max="287" data-c="edbCu" name="h" value="${S.cu.h}"></label>`:''}</div>`;
 return h+`<div style="margin-top:6px;font-weight:700">${esc(layTxt(L))}</div></div>`}
// צעד 2: פריסה + עורך הצורה + "איך זה ייראה בדף" (הדף האמיתי, ברזולוציה נמוכה)
const SW=L=>L.shape==='c'?['עיגול','עיגולים']:L.shape==='s'?['ריבוע','ריבועים']:['חלק','החלקים'];
// 30.11: טיוטה משולבת – מעבר בין הדפים, אזהרות ("לבדוק" / "לא נכנס"), והסבר. אין "תמונה שונה למשבצת" – עריכה חלה על כל הצורות של אותו פריט
const mxWarn=()=>S.k==='mx'&&S.mx&&S.mx.warn.length?`<div class="edWarn">${S.mx.warn.map(t=>'⚠ '+esc(t)).join('<br>')}<div style="font-weight:400;font-size:.85rem;margin-top:4px">${S.mx.warn.length>1?'הפריטים האלה לא נכנסו':'הפריט הזה לא נכנס'} לטיוטה ולא יודפס.</div></div>`:'';
function mxPanel(L){return mxWarn()+`<div class="card">${L.np>1?`<div class="edR" style="align-items:center"><button class="btn g s" data-a="edbMxP" data-v="-1"${L.p>0?'':' disabled'}>הדף הקודם</button><b style="text-align:center">דף ${L.p+1} מתוך ${L.np}</b><button class="btn g s" data-a="edbMxP" data-v="1"${L.p<L.np-1?'':' disabled'}>הדף הבא</button></div>`:''}
<p class="note" style="margin:${L.np>1?'6px':'0'} 0 0">טיוטה מוכנה לפי הוראות המייל. לחצו על צורה בתצוגת הדף כדי לערוך אותה – העריכה חלה על כל הצורות של אותה תמונה באותה מידה.${L.np>1?' "הדפסה" מדפיסה את כל '+L.np+' הדפים.':''}</p></div>`}
ACT.edbMxP=el=>{if(S.k!=='mx'||!S.mx)return;S.mxp=clamp(S.mxp+(+el.dataset.v||0),0,S.mx.pages.length-1);S.selS=-1;S.sel=-1;S.L=null;if(root.EdbEdit)root.EdbEdit.unmount();rerender()};
function slotPanel(L){if(L.k==='mx')return mxPanel(L);if(L.n<2)return '';const w=SW(L),i=S.selS,own=i>=0&&S.slots[i]&&S.slots[i].d!==0,pk=(t,ic,acc,cap)=>`<label class="edO" style="min-height:44px;font-size:.9rem"><span>${t}</span><input type="file" accept="${acc}"${cap?' capture="environment"':''} data-c="${ic}" data-t="s" hidden></label>`;
 if(i<0)return `<div class="card"><b>תמונה שונה לכל ${w[0]}</b><p class="note" style="margin:6px 0 0">לחצו על ${w[0]} בתצוגת הדף כדי לבחור אותו: אפשר לתת לו תמונה משלו, עריכה משלו וכיתוב משלו. בלי בחירה – העריכה חלה על כולם.</p></div>`;
 return `<div class="card"><b>${w[0]} ${i+1} נבחר (מסומן בזהב)</b><p class="note" style="margin:4px 0 8px">${own?'העריכה למטה חלה על '+w[0]+' הזה בלבד.':'העריכה למטה חלה על כל ה'+w[1]+' שאין להם עריכה נפרדת.'}</p>
<div class="edR"><button class="btn ${own?'g ':''}s" data-a="edbMode" data-v="all">תמונה לכל ה${w[1]}</button><button class="btn ${own?'':'g '}s" data-a="edbMode" data-v="one">תמונה שונה ל${w[0]} הזה</button></div>
<div class="edLh" style="margin-top:8px">בחירת תמונה ${own?'ל'+w[0]+' הזה':'לכל ה'+w[1]} (בחרו אחת מהאפשרויות)</div><div class="edG" style="grid-template-columns:repeat(3,1fr)">${pk('מצלמה','edbImg','image/*',1)}${pk('גלריה','edbImg','image/*',0)}${pk('PDF','edbPdf','application/pdf,.pdf',0)}</div>
${own?`<div class="edR" style="margin-top:8px"><button class="btn g s" data-a="edbCopyAll">העתק לכולם</button><button class="btn g s" data-a="edbMode" data-v="all">ביטול העריכה הנפרדת</button></div>`:''}</div>`}
const urBtns=()=>`<button class="btn g s" id="edbUn" data-a="edbUndo" aria-label="ביטול פעולה"${H.canUndo()?'':' disabled'}>↶ ביטול</button><button class="btn g s" id="edbRe" data-a="edbRedo" aria-label="חזרה על פעולה"${H.canRedo()?'':' disabled'}>↷ חזרה</button>`;
// צעד 2: פריסה + תצוגת הדף (קטנה, מיד מתחת לפריסה) + בחירת משבצת + עורך הצורה
// 7.12.2026 (בקשת בעל העסק): כל ההגדרות סגורות – כותרת עם +, לחיצה פותחת / סוגרת (S.op – במכשיר, לכל הפתיחה של המסך)
const sec=(k,t,body,top)=>{const o=!!S.op[k];return `<div class="card edSec"${top?' style="margin-top:0"':''}><button class="edSecH" data-a="edbSec" data-v="${k}" aria-expanded="${o}"><span>${t}</span><i aria-hidden="true">${o?'−':'+'}</i></button>${o?`<div class="edSecB">${body}</div>`:''}</div>`};
ACT.edbSec=el=>{const k=el.dataset.v;if(!/^[a-z]{2,8}$/.test(k||''))return;S.op[k]=!S.op[k];if(root.EdbEdit)root.EdbEdit.unmount();rerender()};
function stepEdit(){const L=lay(),E=root.EdbEdit;
 return sec('lay',esc(L.k==='mx'||L.n?'פריסה: '+layTxt(L):'פריסה וגודל'),layBar(),1)+(S.saveErr?`<div class="edWarn">${esc(S.saveErr)}</div>`:'')+`<div class="card"><div class="edPv${S.pvBig?' big':''}"><div class="edPg"><canvas id="edbPg" width="360" height="509" aria-label="תצוגת דף A4"></canvas>${S.pvBig?`<small class="note">איך זה ייראה בדף. שוליים 0.5 ס"מ (מקווקו), רווח 0.3 ס"מ${S.cut?', קווי חיתוך אפורים':''}</small>`:''}</div>
<div class="edTb"><b style="font-size:.85rem">איך זה ייראה בדף</b>${urBtns()}<button class="btn g s" data-a="edbBig">${S.pvBig?'הקטנה':'🔍 הגדלה'}</button><button class="btn g s" data-a="edbProjs">📁 פרויקטים</button></div></div></div>`+slotPanel(L)+(L.n&&E?E.html(S):'')+nav(1,1,'הבא – הדפסה',!L.n)}
// תצוגת הדף: משבצת אחת מצוירת פעם אחת בגודל קטן ומשוכפלת לכל המשבצות. לכל היותר פעם ב-300ms
let PVT=0;const pvSoon=()=>{if(PVT)return;PVT=setTimeout(()=>{PVT=0;pvDraw()},300)};
// תצוגת הדף מצוירת על קנבס c (גם לתמונה הממוזערת של הפרויקט). כל עיצוב בשימוש מצויר פעם אחת בגודל קטן ומשוכפל. hl – סימון המשבצת הנבחרת
function pgPaint(c,hl){const E=root.EdbEdit,L=lay(),W=c.width,H=c.height,k=W/PG.w,g=c.getContext('2d');
 g.setTransform(1,0,0,1,0,0);g.fillStyle='#fff';g.fillRect(0,0,W,H);if(!L.n||!E)return;const tiles={};
 try{L.slots.forEach((q,i)=>{const j=q.j!=null?q.j:i,di=S.slots[j]?S.slots[j].d:0,d=S.ds[di]||S.ds[0],I=imgOfD(d);if(!I)return;
  const qw=qW(q),qh=qH(q);let tc=tiles[di];if(!tc){const sw=Math.max(8,Math.round(qw*k*1.5)),sh=Math.max(8,Math.round(qh*k*1.5));tc=tiles[di]=document.createElement('canvas');tc.width=sw;tc.height=sh;
   E.draw(tc.getContext('2d'),sw,sh,{d,img:I,src:I.p,ox:0,oy:0,ppm:sw/qw,wMm:qw,hMm:qh,shape:q.sh||L.shape,bl:0,cg:cgOf(L,d)})}
  g.imageSmoothingQuality='high';const cc=(q.sh||L.shape)==='c';if(cc){g.save();g.beginPath();g.arc((q.x+q.w/2)*k,(q.y+q.h/2)*k,q.w/2*k,0,Math.PI*2);g.clip()}if(q.rt){g.save();g.translate((q.x+q.w)*k,q.y*k);g.rotate(Math.PI/2);g.drawImage(tc,0,0,q.h*k,q.w*k);g.restore()}else g.drawImage(tc,q.x*k,q.y*k,q.w*k,q.h*k);if(cc)g.restore()})}finally{Object.values(tiles).forEach(freeCv)}
 if(S.cut){g.strokeStyle='#999';g.lineWidth=1;L.slots.forEach(q=>{g.beginPath();if((q.sh||L.shape)==='c')g.arc((q.x+q.w/2)*k,(q.y+q.h/2)*k,q.w/2*k,0,Math.PI*2);else g.rect(q.x*k,q.y*k,q.w*k,q.h*k);g.stroke()})}
 g.setLineDash([4,3]);g.strokeStyle='#bbb';g.lineWidth=1;g.strokeRect(PG.m*k,PG.m*k,(PG.w-2*PG.m)*k,(PG.h-2*PG.m)*k);g.setLineDash([]);
 const q=hl&&(L.N||L.n)>1&&S.selS>=0?L.slots.find((x,i)=>(x.j!=null?x.j:i)===S.selS):null;if(q){g.strokeStyle='#e7b84d';g.lineWidth=4;g.beginPath();if((q.sh||L.shape)==='c')g.arc((q.x+q.w/2)*k,(q.y+q.h/2)*k,q.w/2*k+2,0,Math.PI*2);else g.rect(q.x*k-2,q.y*k-2,q.w*k+4,q.h*k+4);g.stroke()}}
function pvDraw(){const c=document.getElementById('edbPg');if(!c||!S.img)return;pgPaint(c,true)}
// לחיצה על התצוגה: על משבצת = בחירתה (שוב = ביטול הבחירה); מחוץ למשבצות (או בפריסה של משבצת אחת) = הגדלה / הקטנה
function pgTap(e){const L=lay(),r=e.currentTarget.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*PG.w,y=(e.clientY-r.top)/r.height*PG.h;let hit=-1;
 if((L.N||L.n)>1)L.slots.forEach((q,i)=>{if((q.sh||L.shape)==='c'?Math.hypot(x-q.x-q.w/2,y-q.y-q.h/2)<=q.w/2:x>=q.x&&x<=q.x+q.w&&y>=q.y&&y<=q.y+q.h)hit=q.j!=null?q.j:i});
 if(hit<0){S.pvBig=!S.pvBig}else{S.selS=S.selS===hit?-1:hit;S.mode=L.k!=='mx'&&S.selS>=0&&S.slots[hit].d!==0?'one':'all';S.sel=-1}
 if(root.EdbEdit)root.EdbEdit.unmount();rerender()}
function stepImg(){const I=S.img,P=S.pdf;
 let h=`<div class="edBig"><label class="edO"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><span>מצלמה</span><input type="file" accept="image/*" capture="environment" data-c="edbImg" hidden></label>
<label class="edO"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg><span>גלריה</span><input type="file" accept="image/*" multiple data-c="edbImg" hidden></label>
<label class="edO"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l4 4v14H7zM14 3v4h4"/><path d="M9.5 13h5M9.5 17h5"/></svg><span>PDF</span><input type="file" accept="application/pdf,.pdf" multiple data-c="edbPdf" hidden></label>
<button class="edO edAlb" data-a="edbAlb"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="9" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg><span>אלבום דפים מוכנים<small>הדפסה מיד, משותף לכל המכשירים בעסק</small></span></button>${root.EdbMail&&root.EdbMail.ok()?root.EdbMail.srcBtn():''}</div>`;
 if(S.busy)h+=`<p class="note" style="margin-top:12px">טוען…</p>`;
 if(P&&P.th&&S.ptg<0)h+=`<div class="edH">בחרו עמוד מתוך הקובץ (${P.n} עמודים${P.n>P.th.length?', מוצגים '+P.th.length+' ראשונים':''})</div>${P.blob?`<button class="btn g w" data-a="edbPgAll" style="margin-bottom:8px">הדפסת כל ${Math.min(P.n,MBMAX)} העמודים – כל עמוד דף נפרד</button>`:''}<div class="edTh">${P.th.map((u,i)=>`<button data-a="edbPg" data-v="${i+1}" class="${P.sel===i+1?'on':''}"><img src="${u}" alt=""><small>עמוד ${i+1}</small></button>`).join('')}</div>`;
 if(I)h+=`<div class="card" style="margin-top:12px;display:flex;gap:10px;align-items:center"><canvas id="edbTh" width="96" height="96" style="width:72px;height:72px;border-radius:8px;background:#fff;flex:none"></canvas><div><b>${fnH(I.name)}</b><small class="note" style="display:block"><span dir="ltr">${I.w}×${I.h}</span> פיקסלים</small></div></div>`;
 else if(!P)h+=`<p class="note" style="margin-top:12px">בחרו תמונה מהגלריה, צלמו, או טענו קובץ PDF. בצעד הבא בוחרים פריסה (עיגולים, ריבועים, דף שלם) ועורכים.</p>`;
 h+=`<div class="edR" style="margin-top:12px"><button class="btn g s" data-a="edbProjs">📁 הפרויקטים שלי</button>${S.pid?'<button class="btn g s" data-a="edbNew">פרויקט חדש</button>':''}</div>${S.saveErr?`<div class="edWarn">${esc(S.saveErr)}</div>`:''}`;
 return h+nav(0,1,'הבא – עריכה ופריסה',!I)}
const worstQ=E=>{let w=null;new Set(S.slots.map(s=>s.d)).forEach(di=>{const v=S.ds[di]?E.quality(S.ds[di]):null;if(v&&(!w||v.d<w.d))w=v});return w};
// סבב 5: דף מהאלבום בצעד ההדפסה (S.alb) – תמונה ממוזערת, שם, הדפסה ופתיחה לעריכה
const cpBox=()=>`<div class="edCp"><span>כמות עותקים</span><button class="btn g" data-a="edbCp" data-v="1" aria-label="עוד עותק">+</button><b id="edbCpV" aria-live="polite">${S.cp}</b><button class="btn g" data-a="edbCp" data-v="-1" aria-label="עותק אחד פחות">−</button></div>`;
const prTxt=()=>S.cp>1?`הדפסה (${S.cp} עותקים)`:'הדפסה';
const albCard=a=>`<div class="card"><div style="display:flex;gap:10px;align-items:center"><img data-th="${esc(a.id)}" alt="" style="width:84px;height:119px;object-fit:contain;background:#fff;border-radius:4px;flex:none"><div style="min-width:0"><b style="display:block;overflow-wrap:anywhere">${fnH(a.nm)}</b><small class="note" style="display:block">דף מוכן מהאלבום · ${esc(albLay(a))}</small></div></div>
${cpBox()}<button class="btn w edPr" data-a="edbAlbPrint" style="margin-top:10px">${prTxt()}</button><button class="btn g w" data-a="edbAlbEdit" data-v="${esc(a.id)}" style="margin-top:8px">פתח לעריכה</button></div>`;
function step4(){const L=lay(),c=calGet(),X=St(),p=X?X.cfg():{on:false,name:'',port:''},E=root.EdbEdit,q=S.img&&E?worstQ(E):null,nat=isNatv(),sOn=X&&X.stnOn(S.stn);
 stnLoad();
 let h=p.on?`<div class="edWarn">המחשב הזה הוא תחנת ההדפסה: ההדפסה נשלחת ישר למדפסת "${esc(p.name)}" דרך עוזר ההדפסה</div>`
  :`${sOn?`<div class="card" style="font-weight:700">יש תחנת הדפסה במחשב – בלחיצה על "הדפסה" אפשר לבחור: שליחה למחשב או ${nat?'הדפסה מהטלפון':'הדפסה מהמכשיר הזה'}</div>`:''}<div class="edWarn">${sOn?'בהדפסה מהמכשיר הזה: ':''}בחלון ההדפסה בחרו גודל 100% (לא 'התאם לדף')</div>`;
 h+=S.alb?albCard(S.alb):`
${mxWarn()}<div class="card"><b>${esc(layTxt(L))}</b>${q?`<div style="margin-top:6px"><span class="edQ ${q.c}"><i></i>איכות: ${q.d} DPI – ${q.t}</span></div>`:''}
<label class="row" style="gap:8px;align-items:center;margin-top:10px;min-height:44px"><input type="checkbox" data-c="edbCut"${S.cut?' checked':''} style="width:24px;height:24px"> קווי חיתוך אפורים</label>
${cpBox()}<button class="btn w edPr" data-a="edbPrint" style="margin-top:8px"${S.img?'':' disabled'}>${prTxt()}</button>
<button class="btn g w" data-a="edbAlbSave" style="margin-top:8px"${S.img?'':' disabled'}>שמור לאלבום</button><small class="note" style="display:block;margin-top:4px">שומר את הדף כמו שהוא בענן של העסק, להדפסה מיד מכל טלפון ומחשב בעסק.</small></div>${pvBox()}`;
 h+=`
<details class="card"${c.sx!==1||c.sy!==1||c.ox||c.oy?'':''}><summary>כיול מדפסת</summary>
<p class="note">מדפיסים דף כיול על נייר רגיל, מודדים בסרגל ומקלידים. הכיול נשמר במכשיר ומוחל על כל ההדפסות.</p>
<button class="btn g w" data-a="edbCal">הדפסת דף כיול</button>
<form data-f="edbCal"><div class="edR"><label class="f"><span>אורך הקו האופקי (מ"מ)</span><input name="h" type="number" step="0.1" inputmode="decimal" placeholder="100"></label><label class="f"><span>אורך הקו האנכי (מ"מ)</span><input name="v" type="number" step="0.1" inputmode="decimal" placeholder="100"></label></div>
<div class="edR"><label class="f"><span>הצלב – מרחק מהקצה השמאלי</span><input name="dl" type="number" step="0.1" inputmode="decimal" placeholder="20"></label><label class="f"><span>הצלב – מרחק מהקצה העליון</span><input name="dt" type="number" step="0.1" inputmode="decimal" placeholder="20"></label></div>
<small class="note" style="display:block">כיול נוכחי: רוחב ×${c.sx.toFixed(3)}, גובה ×${c.sy.toFixed(3)}, הזזה ${c.ox.toFixed(1)} / ${c.oy.toFixed(1)} מ"מ</small>
<div class="edNav"><button class="btn" type="submit">שמירת כיול</button><button class="btn g" type="button" data-a="edbCal0">איפוס</button></div></form></details>
${X?`<details class="card"${p.on?' open':''}><summary>תחנת הדפסה (המחשב עם מדפסת הדף האכיל)</summary>
${S.stn?`<p class="note">${esc(X.stnTxt(S.stn)||'אין תחנה פעילה בעסק')}</p>`:'<p class="note">אין עדיין תחנת הדפסה בעסק.</p>'}
${nat?'<p class="note">ההגדרה נעשית במחשב שמחוברת אליו מדפסת הדף האכיל, לא בטלפון.</p>':`<p class="note">מסמנים רק במחשב שמחוברת אליו מדפסת הדף האכיל ושעוזר ההדפסה (edb-helper) פועל בו. הדפסות מהטלפונים יודפסו בו לבד, גם כשמסך אחר פתוח (למשל מדבקות). גם מדבקות שמדפיסים מטלפונים וממחשבים אחרים יודפסו בו, במדפסת המדבקות. נקודה קטנה בפינה השמאלית התחתונה: ירוק – פעילה, צהוב – מדפיסה, אדום – תקלה.</p>
<form data-f="edbPrn"><label class="row" style="gap:8px;align-items:center;min-height:44px"><input type="checkbox" name="on"${p.on?' checked':''} style="width:24px;height:24px"> המחשב הזה = תחנת הדפסה לדף אכיל</label>
<div class="edR"><label class="f"><span>שם המדפסת (או חלק ממנו)</span><input name="name" maxlength="80" dir="ltr" value="${esc(p.name)}"></label><label class="f"><span>פורט (קבוע)</span><input name="port" dir="ltr" value="${esc(X.DEF.port)}" readonly disabled></label></div>
<label class="f"><span>מדפסת המדבקות (שם או חלק ממנו)</span><input name="ln" maxlength="80" dir="ltr" value="${esc(p.ln)}" placeholder="CL-E321"></label>
<small class="note" style="display:block">המדבקות יודפסו רק במדפסת הזו, דרך עוזר ההדפסה – גם אם מדפסת ברירת המחדל של המחשב היא מדפסת אחרת. השדה ריק – המדבקות יודפסו דרך Chrome במדפסת ברירת המחדל (כמו קודם). גודל המדבקה – לפי התבנית במסך המדבקות.</small>
<label class="f"><span>מדפסת רגילה (כל הדפים)</span><input name="dn" maxlength="80" dir="ltr" value="${esc(p.dn||'')}" placeholder="למשל HP LaserJet"></label>
<small class="note" style="display:block">דפים רגילים מהאפליקציה (למשל מחירים ומבצעים למדף) שנשלחים ב"הדפס במדפסת בחנות" יודפסו במדפסת הזו – שם או חלק ממנו (חובה; אין שימוש במדפסת ברירת המחדל של Windows). שדה ריק – הכפתור לא מוצג בטלפונים. מדפסת Wi-Fi צריכה להיות מותקנת ב-Windows במחשב הזה. אף פעם לא במדפסת הדף האכיל ולא במדפסת המדבקות.</small>
<small class="note" style="display:block">הפורט קבוע: 17891. הגדרות האבטחה של האתר מתירות פנייה רק אליו – פורט אחר דורש שינוי גם בקובץ firebase.json (CSP) ופרסום מחדש של האתר.</small>
<button class="btn g w" type="submit">שמירה</button></form>
<button class="btn g w" data-a="edbHlp" style="margin-top:8px">בדיקת עוזר ההדפסה</button><div id="edbHlpR" class="note" style="margin-top:6px"></div>`}</details>`:''}`;
 return h+(S.alb?`<div class="edNav"><button class="btn g" data-a="edbAlb">חזרה לאלבום</button></div>`:nav(1,0))}
// מצב התחנה בעסק (edbs/main) – נטען פעם בדקה כשמסך ההדפסה פתוח
let stnB=0;const stnLoad=()=>{const X=St();if(!X||stnB)return;stnB=1;const f=S.stnF;S.stnF=0;X.stn(f).then(v=>{stnB=0;const a=JSON.stringify(S.stn||null),b=JSON.stringify(v||null);S.stn=v;if(a!==b&&S.st===3)redraw()},()=>{stnB=0})};
V.edb=()=>{if(!ok())return{t:T,h:'<div class="empty">אין לך הרשאה להדפסת דף אכיל</div>'};
 // סבב 5: מתחילים תמיד מצעד 1. העבודה האחרונה לא הודפסה – פס "להמשיך את העבודה הקודמת?" ל-10 שניות (resumeAsk)
 if(!S.img&&!S.busy&&!S.rst&&!S.alb){S.rst=1;const id=lsCur();if(id)setTimeout(()=>resumeAsk(id),0)}
 if(S.alb&&S.st!==3)S.alb=null;if(!S.img&&!S.alb&&S.st>1)S.st=1;lay();const E=root.EdbEdit;
 if(S.mb)return{t:T,h:css+`<div id="edbW">${stepMulti()}</div>`}; // 9.12.2026: כמה קבצים בבת אחת
 const body=S.st===1?stepImg():S.st===2?stepEdit():step4();
 setTimeout(()=>{try{if(cur().v!=='edb')return;if(S.st===2){if(E&&lay().n)E.mount(S);pvDraw();const pc=document.getElementById('edbPg');if(pc&&!pc.dataset.on){pc.dataset.on='1';pc.addEventListener('click',pgTap)}}if(S.st===1&&S.img)thumb();if(S.st===3&&S.alb)albThAll()}catch(e){}},0);
 return{t:T,h:css+`<div id="edbW">${steps()}${body}</div>`}};
const thumb=()=>{const c=document.getElementById('edbTh');if(!c||!S.img)return;const g=c.getContext('2d'),s=S.img.p,k=Math.min(96/s.width,96/s.height);g.fillStyle='#fff';g.fillRect(0,0,96,96);g.drawImage(s,(96-s.width*k)/2,(96-s.height*k)/2,s.width*k,s.height*k)};
window.edbTile=k=>ok()?(k==='add'?`<button class="tile" data-a="addGo" data-v="edb" style="font-size:1rem">${ico('doc')}הדפסת דף אכיל</button>`:`<button class="tile" data-a="go" data-v="edb" style="font-size:1.15rem;text-align:center;border-color:var(--acc);color:var(--acc)">${ico('doc')}הדפסת דף אכיל${root.EdbMail?root.EdbMail.tileBdg():''}</button>`):'';

ACT.edbSt=el=>{const v=+el.dataset.v;if(!(v>=1&&v<=3))return;if(S.alb){S.alb=null;if(!S.img){S.st=1;rerender();return}}if(v>=2&&!S.img){toast('קודם בוחרים תמונה');return}if(v>=3&&!lay().n)return;if(S.st===2&&root.EdbEdit)root.EdbEdit.unmount();S.st=v;if(v===3)S.stnF=1;rerender()};
// החלפת פריסה שומרת את התמונה והעריכה: מיקום וזום יחסיים למשבצת (מתאימים לבד); גודל הכיתוב (מ"מ) – לפי היחס בין הגדלים
function relay(fn){const a=S.L&&S.L.n?Math.min(S.L.w,S.L.h):0;fn();S.L=null;const L=lay(),b=L.n?Math.min(L.w,L.h):0;
 if(a&&b&&a!==b)S.ds.forEach(d=>(d.tx||[]).forEach(x=>{x.sz=Math.round(clamp(x.sz*b/a,3,60)*2)/2}));mark();if(root.EdbEdit)root.EdbEdit.unmount();rerender()}
ACT.edbLay=el=>relay(()=>{S.k=el.dataset.v});
CHG.edbCu=el=>{const n=el.name;relay(()=>{S.cu[n]=n==='sh'?el.value:clamp(+el.value||10,10,n==='h'?287:200)})};
CHG.edbCut=el=>{S.cut=!!el.checked};
ACT.edbCp=el=>{const v=cpN(S.cp+(+el.dataset.v||0));if(v===S.cp){if(S.cp>=CPMAX)toast('עד '+CPMAX+' עותקים בכל הדפסה');return}S.cp=v;
 const b=document.getElementById('edbCpV');if(b)b.textContent=v;document.querySelectorAll('#edbW .edPr').forEach(x=>{x.textContent=prTxt()})};
// תמונה: מוקטנת למה שצריך ל-300 DPI (עד cap בצד הארוך; לכללית – 4000, לפרטית של משבצת – לפי גודלה) + עותק קטן לתצוגה (עד 1024). כתובת ה-blob משוחררת מיד
const loadImg=f=>new Promise((res,rej)=>{const u=URL.createObjectURL(f),im=new Image();im.onload=()=>{URL.revokeObjectURL(u);res(im)};im.onerror=()=>{URL.revokeObjectURL(u);rej(new Error('התמונה לא נפתחה'))};im.src=u});
function mkImg(src,w,h,name,cap,blob){const F=fitCap(w,h,cap),c=document.createElement('canvas');c.width=F.w;c.height=F.h;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,F.w,F.h);g.imageSmoothingQuality='high';g.drawImage(src,0,0,F.w,F.h);
 const P=fitCap(F.w,F.h,1024),p=document.createElement('canvas');p.width=P.w;p.height=P.h;const q=p.getContext('2d');q.imageSmoothingQuality='high';q.drawImage(c,0,0,P.w,P.h);
 let lv=null;try{lv=levels(q.getImageData(0,0,P.w,P.h).data)}catch(e){}
 return{id:'i'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),c,p,w:F.w,h:F.h,name:String(name||'תמונה').slice(0,60),lv,cap:cap||CAP,blob:blob||null,stored:false}}
const addImg=m=>{S.imgs.push(m);return S.imgs.length-1};
function setImg(src,w,h,name,blob){const m=mkImg(src,w,h,name,capG(devMem()),blob);S.gi=addImg(m);S.img=m;const d=S.ds[0];S.ds[0]=Object.assign(newD(0),{tx:d?d.tx:[]});initProj()}
// עיצוב נפרד למשבצת (עותק של העיצוב המשותף; אותה תמונה עד שבוחרים אחרת)
const cloneD=d=>JSON.parse(JSON.stringify(d));
function fork(i){if(!S.slots[i]||S.slots[i].d!==0)return;S.ds.push(cloneD(S.ds[0]));S.slots[i].d=S.ds.length-1}
function slotImg(src,w,h,name,blob){const i=S.selS;lay();if(i<0||!S.slots[i])return;const k=addImg(mkImg(src,w,h,name,imgCap(lay()),blob));fork(i);
 const d=S.ds[S.slots[i].d];Object.assign(d,{x:0,y:0,z:1,rot:0,fl:false,im:k});delete d.kc;delete d.kt;S.mode='one';mark()}
// 11.12.2026 (בעל העסק): קולאז' – התמונות L (אינדקסים ב-S.imgs) על דף A4 מלא אחד, ברשת שווה. עיצוב אחד: הכיתובים והמסגרת של העיצוב הנוכחי נשמרים
function cgSet(L){L=(Array.isArray(L)?L:[]).filter((i,j,a)=>S.imgs[i]&&a.indexOf(i)===j).slice(0,CG_MAX);if(L.length<2){toast('לקולאז\' צריך לפחות 2 תמונות');return false}
 relay(()=>{const d=Object.assign(cloneD(curD()),{x:0,y:0,z:1,rot:0,fl:false,im:L[0],cg:L});delete d.kc;delete d.kt;delete d.bg;S.ds=[d];S.mx=null;S.mxp=0;S.k='full';S.slots=[{d:0}];S.selS=-1;S.sel=-1;S.mode='all'});return true}
// הוספת תמונות מהמכשיר לקולאז' (עותק עד CG_CAP בצד הארוך – מספיק לתא ב-A4, וחוסך זיכרון בטלפון)
const CG_CAP=2400;
async function cgAdd(files){if(S.busy||!files||!files.length)return;const d=curD(),cur=lay().k==='full'&&cgOn('full',d)?d.cg.slice():(S.gi>=0&&S.imgs[S.gi]?[S.gi]:[]),L=[];S.busy=1;redraw();
 try{for(const f of files){if(cur.length+L.length>=CG_MAX){toast('עד '+CG_MAX+' תמונות בקולאז\'');break}const im=await loadImg(f);try{L.push(addImg(mkImg(im,im.naturalWidth,im.naturalHeight,f.name,CG_CAP,f.size<=25e6?f:null)))}finally{im.src=''}}
  S.busy=0;if(!cgSet(cur.concat(L)))redraw()}catch(e){S.busy=0;toast(e.message||'התמונה לא נפתחה');redraw()}}
const tgtSlot=el=>!!(el&&el.dataset&&el.dataset.t==='s'&&S.mode==='one'&&S.selS>=0);
CHG.edbImg=async el=>{const f=el.files&&el.files[0],sl=tgtSlot(el),all=el.files?Array.from(el.files):[];el.value='';if(!f)return;
 if(all.length>1&&!sl){await mbOpen(all.map(x=>({blob:x,name:x.name})));return} // 9.12.2026: כמה קבצים – הדפסה אחתS.busy=1;redraw();
 try{const im=await loadImg(f),bl=f.size<=25e6?f:null;if(sl)slotImg(im,im.naturalWidth,im.naturalHeight,f.name,bl);else{setImg(im,im.naturalWidth,im.naturalHeight,f.name,bl);S.st=2}im.src='';if(!sl)relPdf();S.busy=0;redraw()}catch(e){S.busy=0;toast(e.message||'התמונה לא נפתחה');redraw()}};
CHG.edbPdf=async el=>{const f=el.files&&el.files[0],sl=tgtSlot(el),all=el.files?Array.from(el.files):[];el.value='';if(!f)return;
 if(all.length>1&&!sl){await mbOpen(all.map(x=>({blob:x,name:x.name})));return}await pdfOpen(f,String(f.name||'PDF'),sl)};
// 28.11.2026 (דף אכיל מהמייל): פתיחת PDF – מקובץ שנבחר במכשיר או מקובץ שהגיע במייל (Blob). sl – לתמונה של המשבצת הנבחרת
async function pdfOpen(f,name,sl){if(typeof pdfLoad!=='function'){toast('PDF לא נתמך כאן');return}
 relPdf();S.ptg=sl?S.selS:-1;S.busy=1;redraw();
 try{const lib=await pdfLoad(),doc=await lib.getDocument({data:new Uint8Array(await f.arrayBuffer())}).promise,n=doc.numPages,th=[];
  for(let i=1;i<=Math.min(n,24);i++){const pg=await doc.getPage(i),v0=pg.getViewport({scale:1}),vp=pg.getViewport({scale:120/v0.width}),c=document.createElement('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
   await pg.render({canvasContext:g,viewport:vp}).promise;th.push(c.toDataURL('image/jpeg',0.7));freeCv(c);try{pg.cleanup()}catch(e){}}
  S.pdf={doc,n,th,sel:0,name:String(name||'PDF'),blob:sl?null:f};S.busy=0;
  if(n===1)await pickPg(1);
  else if(sl){redraw();dlg(`<h3>בחרו עמוד</h3><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-height:60vh;overflow:auto">${th.map((u,i)=>`<button data-a="edbPg" data-v="${i+1}" style="border:2px solid var(--line);border-radius:8px;background:#fff;padding:3px;color:#333;min-height:60px"><img src="${u}" alt="" style="width:100%;display:block"><small>עמוד ${i+1}</small></button>`).join('')}</div><button class="btn g w" data-a="edbPgX" style="margin-top:8px">ביטול</button>`)}
  else redraw()}
 catch(e){S.busy=0;relPdf();toast('קובץ ה-PDF לא נפתח');redraw()}};
async function pickPg(i){const P=S.pdf;if(!P||!P.doc)return;S.busy=1;P.sel=i;redraw();const sl=S.ptg>=0;
 try{const L=lay(),pg=await P.doc.getPage(i),v0=pg.getViewport({scale:1}),vp=pg.getViewport({scale:sl?pdfScale(v0.width,v0.height,L.w,L.h,imgCap(L)):pdfScale(v0.width,v0.height,PG.w-2*PG.m,PG.h-2*PG.m,capG(devMem()))}),c=document.createElement('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);
  const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:g,viewport:vp}).promise;
  if(sl){slotImg(c,c.width,c.height,P.name+' – עמוד '+i,null);S.ptg=-1;relPdf();closeDlg()}else{setImg(c,c.width,c.height,P.name+' – עמוד '+i,null);S.st=2}
  freeCv(c);try{pg.cleanup()}catch(e){}S.busy=0;redraw()}
 catch(e){S.busy=0;toast('העמוד לא נטען');redraw()}}
ACT.edbPg=el=>pickPg(+el.dataset.v);
// 28.11.2026 (דף אכיל מהמייל, edb-mail.js): קובץ מהתיבה (תמונה / PDF) נפתח כפרויקט חדש במכשיר – כמו בחירה מהגלריה. העבודה הפתוחה נשמרת קודם
// 30.11 סבב 2: mid – הפריט מהמייל (edbm), ל"שלח ללקוחה לאישור"
async function fromBlob(b,name,type,mid){if(S.busy)return;closeDlg();if(root.EdbEdit)root.EdbEdit.unmount();
 try{if(S.pid&&S.img){commit();await save()}}catch(e){}resetWork();rbOff();S.pname=String(name||'').slice(0,60);const src=/^m[0-9a-f]{32}$/.test(String(mid||''))?'edbm:'+mid:'';
 if(type==='application/pdf'){await pdfOpen(b,name,false);if(S.img){S.pname=String(name||'').slice(0,60);S.src=src}return}
 S.busy=1;redraw();
 try{const im=await loadImg(b);setImg(im,im.naturalWidth,im.naturalHeight,name,b.size<=25e6?b:null);S.pname=String(name||'').slice(0,60);S.src=src;S.st=2;im.src='';S.busy=0;redraw()}
 catch(e){S.busy=0;toast(e&&e.message||'הקובץ לא נפתח');redraw()}}
/* 30.11.2026 (טיוטה לפי הוראות המייל, edb-mail.js): o = {name, mid, files:[{blob,type,name,box}|null], items (plan.items)} → עבודה חדשה בפריסה המשולבת, צעד 2.
   העבודה הפתוחה נשמרת קודם. אין מה לארוז (הכול "לבדוק" / "לא נכנס") – התמונה הראשונה נפתחת רגיל, עם האזהרה */
async function fromPlan(o){if(S.busy||!o)return false;closeDlg();if(root.EdbEdit)root.EdbEdit.unmount();
 try{if(S.pid&&S.img){commit();await save()}}catch(e){}resetWork();rbOff();S.busy=1;redraw();
 try{const ims=[];
  for(const f of Array.isArray(o.files)?o.files:[]){if(!f||!f.blob||f.type==='application/pdf'){ims.push(null);continue}
   try{const im=await loadImg(f.blob);try{ims.push(mkImg(im,im.naturalWidth,im.naturalHeight,f.name,capG(devMem()),f.blob.size<=25e6?f.blob:null))}finally{im.src=''}}catch(e){ims.push(null)}}
  if(!ims.some(Boolean))throw new Error('התמונות לא נפתחו');
  const D=draft(o.items,ims.map((m,i)=>m?{w:m.w,h:m.h,box:o.files[i]&&o.files[i].box}:null));
  S.imgs=ims;
  if(D.mx.pages.length){S.ds=D.ds.map(x=>Object.assign(newD(0),{im:x.f,x:x.x,y:x.y,rot:x.rot}));S.gi=D.ds[0].f;S.img=ims[S.gi];S.mx=D.mx;S.k='mx';S.mxp=0;S.slots=D.mx.sd.map(d=>({d}));S.L=null;initProj()}
  else{const gi=ims.findIndex(Boolean);S.gi=gi;S.img=ims[gi];S.ds=[newD(0)];initProj();toast(D.mx.warn[0]||'אין בטיוטה מה להדפיס')}
  S.src=/^m[0-9a-f]{32}$/.test(String(o.mid||''))?'edbm:'+o.mid:'';S.pname=String(o.name||'').slice(0,60)||S.pname;S.cut=false;S.st=2;S.busy=0;
  pvRep(true); // השרת אולי כבר שלח ללקוחה את הטיוטה הזו – זו הגרסה שנשלחה; כל שינוי ממנה יסומן בשרת "שונתה"
  redraw();return true}
 catch(e){S.busy=0;toast(e&&e.message||'הטיוטה לא נפתחה');redraw();return false}}
ACT.edbPgX=()=>{S.ptg=-1;relPdf();closeDlg();redraw()};
/* =================== 9.12.2026: כמה קבצים בבת אחת ===================
   גלריה / PDF עם בחירה מרובה, שיתוף של כמה קבצים לאפליקציה, "הדפס הכל" מהמייל (EdbPrint.fromBlobs). כל תמונה = דף, כל עמוד PDF = דף.
   מסך אחד: תצוגה של כל הדפים, הגדרה אחת לכולם (A4 מלא – ברירת המחדל / כל התמונה, קווי חיתוך, עותקים) ו"שלח להדפסה" – הדפסה אחת (קבוצה).
   S.mb = {items:[{kind:'img'|'pdf', blob, fi (הקובץ), p (עמוד), name, th (תמונה ממוזערת)}], fit, cut, title, docs (PDF פתוחים)}.
   הדפים נוצרים אחד-אחד רק בזמן השליחה (mbPage) – לא כולם בזיכרון. הקבצים המקוריים נשארים בזיכרון עד "אישור" (להדפסה חוזרת) */
const isPdfF=(b,nm)=>String(b&&b.type||'')==='application/pdf'||/\.pdf$/i.test(String(nm||''));
// גם בלי סוג ובלי סיומת (למשל קובץ מהמייל ששמו בלי ".pdf") – לפי תחילת הקובץ: %PDF-
const isPdfB=async(b,nm)=>{if(isPdfF(b,nm))return true;try{const u=new Uint8Array(await b.slice(0,5).arrayBuffer());return String.fromCharCode(...u)==='%PDF-'}catch(e){return false}};
// תמונה ממוזערת לתצוגה – מסובבת כמו בדף (תמונה לרוחב), JPEG קטן
function thOf(src,w,h){const r=w>h*1.05,k=200/Math.max(w,h),tw=Math.max(1,Math.round((r?h:w)*k)),th=Math.max(1,Math.round((r?w:h)*k)),c=document.createElement('canvas');c.width=tw;c.height=th;
 try{const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,tw,th);g.imageSmoothingQuality='high';if(r){g.translate(tw,0);g.rotate(Math.PI/2);g.drawImage(src,0,0,th,tw)}else g.drawImage(src,0,0,tw,th);return c.toDataURL('image/jpeg',0.7)}finally{freeCv(c)}}
function mbDoc(M,fi,b){if(!M.docs.has(fi)){const p=(async()=>{if(typeof pdfLoad!=='function')throw new Error('PDF לא נתמך כאן');const lib=await pdfLoad();return lib.getDocument({data:new Uint8Array(await b.arrayBuffer())}).promise})();p.catch(()=>M.docs.delete(fi));M.docs.set(fi,p)}return M.docs.get(fi)}
function mbRel(M){if(!M)return;M.docs.forEach(p=>p.then(d=>{try{d.destroy()}catch(e){}},()=>{}));M.docs.clear()}
function mbFree(){const M=S.mb;S.mb=null;mbRel(M)} // הקבצים עצמם (blob) נשארים אצל מי שעוד מחזיק אותם (הדפסה חוזרת)
async function pgCanvas(doc,p,cap){const pg=await doc.getPage(p),v0=pg.getViewport({scale:1}),W=PG.w-2*PG.m,H=PG.h-2*PG.m,l=v0.width>v0.height,vp=pg.getViewport({scale:cap?pdfScale(v0.width,v0.height,l?H:W,l?W:H,cap):120*1.7/Math.max(v0.width,v0.height)}),c=document.createElement('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);
 const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);try{await pg.render({canvasContext:g,viewport:vp}).promise}finally{try{pg.cleanup()}catch(e){}}return c}
// קנבס המקור של דף (עד capG בצד הארוך – כמו תמונה רגילה)
async function mbSrc(M,it){if(it.kind==='pdf')return pgCanvas(await mbDoc(M,it.fi,it.blob),it.p,capG(devMem()));
 const im=await loadImg(it.blob);try{const F=fitCap(im.naturalWidth,im.naturalHeight,capG(devMem())),c=document.createElement('canvas');c.width=F.w;c.height=F.h;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,F.w,F.h);g.imageSmoothingQuality='high';g.drawImage(im,0,0,F.w,F.h);return c}finally{im.src=''}}
const jpgOf=c=>new Promise((res,rej)=>c.toBlob(b=>b?b.arrayBuffer().then(a=>res({w:c.width,h:c.height,jpg:new Uint8Array(a)}),rej):rej(new Error('התמונה לא נוצרה')),'image/jpeg',0.92));
// דף i: pdf=false – PNG (לתחנה / לעוזר / לדפדפן, 600 DPI כשאפשר); pdf=true – תיאור עמוד ל-PDF (טלפון): JPEG ב-300 DPI, כדי שקובץ של הרבה דפים לא יהיה ענק
async function mbPage(M,i,pdf){const it=M.items[i];if(!it)throw new Error('הדף לא נמצא');const src=await mbSrc(M,it),f=mbFit(src.width,src.height,M.fit);let cc=null,sc=null;
 try{const need=!(f.sx<0.5&&f.sy<0.5&&Math.abs(f.sw-src.width)<1&&Math.abs(f.sh-src.height)<1);
  if(need){cc=document.createElement('canvas');cc.width=Math.max(1,Math.round(f.sw));cc.height=Math.max(1,Math.round(f.sh));const g=cc.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,cc.width,cc.height);g.drawImage(src,f.sx,f.sy,f.sw,f.sh,0,0,cc.width,cc.height)}
  const im=cc||src,pg={imgs:[],draws:[Object.assign({i:0,x:f.x,y:f.y,w:f.w,h:f.h},f.r?{r:1}:{})],cuts:M.cut?[Object.assign({c:false},f.cut)]:[],cal:calGet()};
  if(pdf){blankChk(pg,[im]);const F=fitCap(im.width,im.height,pxD(Math.max(f.w,f.h),DPI));sc=document.createElement('canvas');sc.width=F.w;sc.height=F.h;const g=sc.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(im,0,0,F.w,F.h);pg.imgs=[await jpgOf(sc)];return pg}
  return (await dpiTry(dpiPlan(devMem()),d=>pageBlob(pg,[im],true,d),upLim())).b}
 finally{freeCv(sc);freeCv(cc);freeCv(src);if(i===M.items.length-1&&M!==S.mb)mbRel(M)}}
// פתיחה: files = [{blob, name}] → מסך "כמה קבצים". העבודה הפתוחה נשמרת קודם (כמו fromBlob)
async function mbOpen(files,opts){if(S.busy||!ok())return false;try{if(typeof closeDlg==='function')closeDlg()}catch(e){}if(root.EdbEdit)root.EdbEdit.unmount();
 try{if(S.pid&&S.img){commit();await save()}}catch(e){}resetWork();rbOff();S.rst=1;if(cur().v!=='edb'&&typeof root.go==='function')root.go('edb');
 const M={items:[],fit:'full',cut:false,title:String(opts&&opts.title||'').slice(0,60),docs:new Map()};S.mb=M;S.busy=1;redraw();let bad=0,over=0;
 try{for(let fi=0;fi<files.length;fi++){const f=files[fi]||{},b=f.blob,nm=String(f.name||b&&b.name||'קובץ').slice(0,80);if(!b){bad++;continue}
   try{if(await isPdfB(b,nm)){const doc=await mbDoc(M,fi,b);for(let p=1;p<=doc.numPages;p++){if(M.items.length>=MBMAX){over++;continue}const c=await pgCanvas(doc,p,0);try{M.items.push({kind:'pdf',blob:b,fi,p,name:nm+(doc.numPages>1?' – עמוד '+p:''),th:thOf(c,c.width,c.height)})}finally{freeCv(c)}}}
    else{if(M.items.length>=MBMAX){over++;continue}const im=await loadImg(b);try{M.items.push({kind:'img',blob:b,fi,name:nm,th:thOf(im,im.naturalWidth,im.naturalHeight)})}finally{im.src=''}}}
   catch(e){bad++}
   if(S.mb!==M)return false; // יצאו / נפתחה עבודה אחרת באמצע
   redraw()}}
 finally{if(S.mb===M)S.busy=0;mbRel(M)}
 if(!M.items.length){S.mb=null;toast('הקבצים לא נפתחו');redraw();return false}
 if(bad||over)toast([bad?bad+' קבצים לא נפתחו':'',over?'עד '+MBMAX+' דפים בבת אחת – '+over+' דפים לא נכנסו':''].filter(Boolean).join(' · '));
 redraw();return true}
// API ציבורי (גם לחלון המייל – "הדפס הכל"): files = [{blob, name}], opts = {title}. קובץ אחד – בדיוק כמו קודם (עריכה, גודל, צורה)
async function fromBlobs(files,opts){const F=(Array.isArray(files)?files:[]).filter(f=>f&&f.blob);if(!F.length||!ok())return false;
 if(F.length===1){const f=F[0];if(S.busy)return false;if(cur().v!=='edb'&&typeof root.go==='function')root.go('edb');S.rst=1;await fromBlob(f.blob,String(f.name||f.blob.name||'').slice(0,80),await isPdfB(f.blob,f.name)?'application/pdf':'');return true}
 return mbOpen(F,opts)}
ACT.edbPgAll=()=>{const P=S.pdf;if(P&&P.blob)mbOpen([{blob:P.blob,name:P.name}],{title:P.name})};
function stepMulti(){const M=S.mb,n=M.items.length,X=St(),p=X?X.cfg():{on:false,name:''},sOn=X&&X.stnOn(S.stn);stnLoad();
 let h=`<div class="edH">${M.title?fnH(M.title)+' – ':''}${n===1?'דף אחד':n+' דפים'}${S.busy?' · טוען…':''}</div>`;
 h+=p.on?`<div class="edWarn">המחשב הזה הוא תחנת ההדפסה: ההדפסה נשלחת ישר למדפסת "${esc(p.name)}" דרך עוזר ההדפסה</div>`:sOn?`<div class="card" style="font-weight:700">יש תחנת הדפסה במחשב – בלחיצה על "שלח להדפסה" אפשר לבחור: שליחה למחשב או ${isNatv()?'הדפסה מהטלפון':'הדפסה מהמכשיר הזה'}</div>`:`<div class="edWarn">בחלון ההדפסה בחרו גודל 100% (לא 'התאם לדף')</div>`;
 h+=`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;margin:10px 0">${M.items.map((it,i)=>`<div style="border:1px solid var(--line);border-radius:10px;padding:4px;min-width:0;position:relative"><div style="aspect-ratio:210/297;background:#fff;border-radius:4px;overflow:hidden;padding:${M.fit==='fit'?'2.4%':'0'}"><img src="${esc(it.th)}" alt="" style="width:100%;height:100%;object-fit:${M.fit==='fit'?'contain':'cover'};display:block"></div><small style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:3px">${i+1}. ${fnH(it.name)}</small><button class="btn g s" data-a="edbMbDel" data-v="${i}" aria-label="הסרת דף ${i+1}" style="position:absolute;top:6px;inset-inline-start:6px;min-height:32px;min-width:32px;padding:0">✕</button></div>`).join('')}</div>`;
 h+=`<div class="card"><b>הגדרה לכל הדפים</b><div class="edR" style="margin-top:8px"><button class="btn${M.fit==='full'?'':' g'}" data-a="edbMbFit" data-v="full" aria-pressed="${M.fit==='full'}">A4 מלא</button><button class="btn${M.fit==='fit'?'':' g'}" data-a="edbMbFit" data-v="fit" aria-pressed="${M.fit==='fit'}">כל התמונה</button></div>
<small class="note" style="display:block;margin-top:4px">${M.fit==='fit'?'כל התמונה נכנסת לדף, בלי חיתוך (עם שוליים לבנים).':'התמונה ממלאת את הדף – קצוות עודפים נחתכים.'} תמונה לרוחב מסובבת לבד.</small>
<label class="row" style="gap:8px;align-items:center;margin-top:10px;min-height:44px"><input type="checkbox" data-c="edbMbCut"${M.cut?' checked':''} style="width:24px;height:24px"> קווי חיתוך אפורים</label>
${cpBox()}<button class="btn w" data-a="edbMbGo" style="margin-top:8px"${S.busy||!n?' disabled':''}>שלח להדפסה</button></div>
<div class="edNav"><button class="btn g" data-a="edbMbX">ביטול</button></div>`;
 return h}
ACT.edbMbFit=el=>{if(!S.mb)return;S.mb.fit=el.dataset.v==='fit'?'fit':'full';rerender()};
CHG.edbMbCut=el=>{if(S.mb)S.mb.cut=!!el.checked};
ACT.edbMbDel=el=>{const M=S.mb,i=+el.dataset.v;if(!M||S.busy||!(i>=0&&i<M.items.length))return;M.items.splice(i,1);if(!M.items.length){mbFree();S.st=1}rerender()};
ACT.edbMbX=()=>{if(S.busy)return;mbFree();S.st=1;S.rst=1;rerender()};
ACT.edbMbGo=async el=>{const M=S.mb;if(pBusy||S.busy||!M||!M.items.length)return;pBusy=1;if(el)el.disabled=true;toast('מכין להדפסה…');
 try{const n=M.items.length;
  doneMsg(await go({cp:S.cp,name:'edible',title:M.title||(n===1?'דף אכיל':'דף אכיל – '+n+' דפים'),pages:{n,get:i=>mbPage(M,i,false)},
   pdfF:async k=>{const P=[];for(let i=0;i<n;i++)P.push(await mbPage(M,i,true));const R=rep(P,k);return mkPdf(R.length===1?R[0]:R)},onSent:()=>cpReset()}))}
 catch(e){toast('ההדפסה נכשלה: '+(e&&e.message||e))}finally{pBusy=0;if(el)el.disabled=false}};

/* =================== סבב 2ב: היסטוריה (ביטול / חזרה) =================== */
// מצב העבודה כפרמטרים בלבד (בלי תמונות). כל שינוי מסמן mark(); 400ms בלי שינוי נוספים = צעד אחד בהיסטוריה (עד 30)
const snap=()=>{lay();return JSON.stringify({k:S.k,cu:S.cu,ds:S.ds,slots:S.slots,gi:S.gi})};
let MT=0,AT=0;
function prune(){if(!S.slots.length||S.mx)return; // 30.11: יש טיוטה משולבת – העיצובים שלה נשמרים גם כשעוברים לפריסה אחרת (אפשר לחזור אליה)
const used=new Set([0]);S.slots.forEach(s=>used.add(s.d));if(used.size===S.ds.length)return;const map={},nd=[];S.ds.forEach((d,i)=>{if(used.has(i)){map[i]=nd.length;nd.push(d)}});S.ds=nd;S.slots.forEach(s=>{s.d=map[s.d]})}
function gc(){const ref=new Set(),add=o=>{ref.add(o.gi);(o.ds||[]).forEach(d=>{if(d&&d.im!=null)ref.add(d.im);if(d&&Array.isArray(d.cg))d.cg.forEach(i=>ref.add(i))})};/* 11.12.2026: גם התמונות של הקולאז' (d.cg) */add({ds:S.ds,gi:S.gi});H.all().forEach(x=>{try{add(JSON.parse(x))}catch(e){}});S.imgs.forEach((m,i)=>{if(m&&!ref.has(i)){freeImg(m);S.imgs[i]=null}})}
const updUR=()=>{const a=document.getElementById('edbUn'),b=document.getElementById('edbRe');if(a)a.disabled=!H.canUndo();if(b)b.disabled=!H.canRedo()};
function commit(){if(MT){clearTimeout(MT);MT=0}if(!S.pid||!S.img)return;prune();if(H.commit(snap())){S.pr=0;gc();updUR();asv();pvChk()}} // סבב 5: שינוי אחרי הדפסה – שוב "לא הודפס"
function mark(){if(!S.pid)return;clearTimeout(MT);MT=setTimeout(()=>{MT=0;commit()},400)}
function hstep(dir){commit();const s=dir<0?H.undo():H.redo();if(!s)return;let o;try{o=JSON.parse(s)}catch(e){return}
 S.k=o.k;S.cu=o.cu;S.ds=o.ds;S.slots=o.slots;S.gi=o.gi;S.img=S.imgs[S.gi]||S.img;S.L=null;S.sel=-1;lay();S.mode=S.selS>=0&&S.slots[S.selS]&&S.slots[S.selS].d!==0?'one':'all';
 if(root.EdbEdit)root.EdbEdit.unmount();rerender();asv()}
ACT.edbUndo=()=>{if(!S.busy)hstep(-1)};ACT.edbRedo=()=>{if(!S.busy)hstep(1)};
ACT.edbBig=()=>{S.pvBig=!S.pvBig;if(root.EdbEdit)root.EdbEdit.unmount();rerender()};
// בחירת מצב למשבצת הנבחרת: תמונה לכולם (חוזרת לעיצוב המשותף) / תמונה שונה (עיצוב נפרד, אותה תמונה עד שבוחרים אחרת)
ACT.edbMode=el=>{const i=S.selS;lay();if(i<0||!S.slots[i])return;if(el.dataset.v==='all'){S.slots[i].d=0;S.mode='all'}else{fork(i);S.mode='one'}S.sel=-1;mark();if(root.EdbEdit)root.EdbEdit.unmount();rerender()};
// "העתק לכולם": העיצוב (והתמונה) של המשבצת הנבחרת הופכים לעיצוב המשותף של כל המשבצות
ACT.edbCopyAll=()=>{const i=S.selS;lay();if(i<0||!S.slots[i]||S.slots[i].d===0)return;const c=cloneD(S.ds[S.slots[i].d]);if(c.im!=null){S.gi=c.im;S.img=S.imgs[S.gi]||S.img;delete c.im}
 S.ds=[c];S.slots=S.slots.map(()=>({d:0}));S.mode='all';S.sel=-1;mark();if(root.EdbEdit)root.EdbEdit.unmount();rerender();toast('הועתק לכולם (אפשר לבטל ב-↶)')};

/* =================== סבב 2ב: פרויקטים במכשיר (IndexedDB) ===================
   מסד lp-edb: proj = רשומה לכל פרויקט (שם, פריסה, משבצות עם פרמטרים, רשימת תמונות, תמונה ממוזערת), img = קובצי התמונות (Blob) לפי מפתח "<פרויקט>|<תמונה>".
   העבודה הנוכחית נשמרת לבד (1.5 שניות אחרי שינוי, ביציאה מהמסך ובמעבר לרקע) ונפתחת מחדש בכניסה. הכול בתוך try/catch; חריגת מכסה – הודעה בעברית
   סבב 3: הפרדה לפי עסק + משתמש באותו מכשיר – לכל פרויקט שדה ow = "<עסק>|<משתמש>"; רואים ופותחים רק את שלכם. פרויקטים ישנים (בלי ow, מסבב 2ב שלא פורסם)
   לא נמחקים ולא משתנים – פשוט לא מוצגים. תמונות שנוצרו בקנבס (עמוד PDF, תמונה מוקטנת למשבצת) נשמרות PNG – בלי איבוד איכות */
const own=()=>String(SY&&SY.bizId||'')+'|'+String(SY&&SY.uid||'');
const LSK=()=>'lp-edb-cur|'+own(),lsCur=()=>{try{return localStorage.getItem(LSK())||''}catch(e){return ''}},lsSet=v=>{try{if(v)localStorage.setItem(LSK(),v);else localStorage.removeItem(LSK())}catch(e){}};
const mineP=r=>!!r&&r.ow===own()&&!!SY&&!!SY.uid;
let DBP=null;const db=()=>DBP||(DBP=new Promise((res,rej)=>{try{const r=indexedDB.open('lp-edb',1);r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('proj',{keyPath:'id'});d.createObjectStore('img')};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error||new Error('idb'));r.onblocked=()=>rej(new Error('idb'))}catch(e){rej(e)}}).catch(e=>{DBP=null;throw e}));
const dbTx=(stores,mode,fn)=>db().then(d=>new Promise((res,rej)=>{let out;const t=d.transaction(stores,mode);t.oncomplete=()=>res(out&&out.result!==undefined?out.result:out);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('abort'));try{out=fn(t)}catch(e){try{t.abort()}catch(x){}rej(e)}}));
const dbGet=(st,k)=>dbTx(st,'readonly',t=>t.objectStore(st).get(k)),dbAll=st=>dbTx(st,'readonly',t=>t.objectStore(st).getAll()),keysOf=pid=>dbTx('img','readonly',t=>t.objectStore('img').getAllKeys(IDBKeyRange.bound(pid+'|',pid+'|￿')));
const quotaErr=e=>!!e&&(e.name==='QuotaExceededError'||/quota/i.test(String(e.message||'')));
const tb=c=>new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('התמונה לא נשמרה')),'image/png')); // PNG – איכות מלאה (בעל העסק, סבב 3)
const autoName=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return `דף אכיל ${p(d.getDate())}.${p(d.getMonth()+1)} ${p(d.getHours())}:${p(d.getMinutes())}`};
function thumbURL(){let c=null;try{c=document.createElement('canvas');c.width=120;c.height=170;pgPaint(c,false);return c.toDataURL('image/jpeg',0.6)}catch(e){return ''}finally{freeCv(c)}}
function initProj(){if(!S.pid){S.ow=own();S.pid='p'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);S.pname=autoName();lsSet(S.pid);H=mkHist(30);H.init(snap());asv()}else mark()}
const asv=()=>{clearTimeout(AT);AT=setTimeout(()=>{save()},1500)};
let SQ=Promise.resolve();
// החלק הסינכרוני (הקלטת הפרמטרים, התחלת קידוד התמונות והתמונה הממוזערת) קורה מיד – אפשר לשחרר את הקנבסים מיד אחרי הקריאה
function save(){if(!S.pid||!S.img)return SQ;const pid=S.pid,ims=S.imgs.slice(),need=ims.filter(m=>m&&!m.stored&&m.c&&m.c.width>0);
 let bl,rec;try{bl=need.map(m=>m.blob?Promise.resolve(m.blob):tb(m.c));rec=root.EdbCore.projPack({name:S.pname||autoName(),k:S.k,cu:S.cu,cut:S.cut,ds:S.ds,slots:S.slots,gi:S.gi,imgs:ims,mx:S.mx,src:S.src});rec.id=pid;rec.ow=S.ow||own();rec.at=Date.now();rec.th=thumbURL();if(S.pr)rec.pr=1}catch(e){return SQ}
 const job=async()=>{try{const bs=await Promise.all(bl);
   await dbTx(['proj','img'],'readwrite',t=>{need.forEach((m,i)=>t.objectStore('img').put(bs[i],pid+'|'+m.id));t.objectStore('proj').put(rec)});
   need.forEach(m=>{m.stored=true;m.blob=null});
   const live=new Set(ims.filter(Boolean).map(m=>pid+'|'+m.id)),old=(await keysOf(pid)).filter(k=>!live.has(k));
   if(old.length)await dbTx('img','readwrite',t=>old.forEach(k=>t.objectStore('img').delete(k)));
   S.saveErr=''}
  catch(e){const m=quotaErr(e)?'אין מספיק מקום פנוי במכשיר לשמירת הפרויקט. מוחקים פרויקטים ישנים (📁 פרויקטים) או מפנים מקום. העבודה הנוכחית עדיין פתוחה, אבל לא נשמרת.':'שמירת הפרויקט במכשיר נכשלה. העבודה הנוכחית עדיין פתוחה.';if(S.saveErr!==m){S.saveErr=m;try{toast(m)}catch(x){}}}};
 return SQ=SQ.then(job,job)}
function resetWork(){if(root.EdbEdit)root.EdbEdit.unmount();clearTimeout(MT);MT=0;clearTimeout(AT);freeAll();relPdf();mbFree();S.pr=0;S.alb=null;S.pid=null;S.ow="";S.pname='';S.st=1;S.ds=[newD(0)];S.slots=[];S.selS=-1;S.sel=-1;S.mode='all';S.L=null;S.ptg=-1;PEND=null;S.mx=null;S.mxp=0;S.src='';if(S.k==='mx')S.k='c12'}
async function openProj(id,silent){if(S.busy)return;S.busy=1;redraw();
 try{if(S.pid&&S.img&&S.pid!==id){commit();await save()}
  const rec=await dbGet('proj',id);if(!mineP(rec))throw new Error('missing');const st=root.EdbCore.projUnpack(rec);if(!st)throw new Error('missing');
  resetWork();const L=[];
  for(const m of st.imgs){if(!m){L.push(null);continue}const b=await dbGet('img',id+'|'+m.id);if(!b){L.push(null);continue}
   const im=await loadImg(b);try{const o=mkImg(im,im.naturalWidth,im.naturalHeight,m.name,m.cap,null);o.id=m.id;o.stored=true;L.push(o)}finally{im.src=''}}
  st.ds.forEach(d=>{if(d.im!=null&&!L[d.im])delete d.im;if(d.cg){d.cg=d.cg.filter(i=>L[i]);if(d.cg.length<2)delete d.cg}});if(!L[st.gi])st.gi=L.findIndex(Boolean);if(st.gi<0)throw new Error('noimg');
  S.imgs=L;S.gi=st.gi;S.img=L[st.gi];S.k=st.k;S.cu=st.cu;S.cut=st.cut;S.ds=st.ds;S.slots=st.slots;S.mx=st.mx||null;S.mxp=0;S.src=st.src||'';S.L=null;S.pid=id;S.ow=rec.ow;S.pr=rec.pr===1?1:0;S.pname=st.name||autoName();lsSet(id);
  lay();H=mkHist(30);H.init(snap());S.st=2;S.saveErr='';if(!silent)closeDlg();toast(silent?'ממשיכים מהעבודה האחרונה (פרויקט חדש: בצעד 1)':'הפרויקט נפתח')}
 catch(e){resetWork();if(silent)lsSet('');else toast('הפרויקט לא נפתח')}
 finally{S.busy=0;redraw()}}
async function projDlg(){try{if(S.pid&&S.img){commit();await save()}const R=(await dbAll('proj')).filter(mineP).sort((a,b)=>(b.at||0)-(a.at||0)),dt=t=>{try{return new Date(t).toLocaleString('he-IL',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}catch(e){return ''}};
 dlg(`<h3>הפרויקטים שלי</h3><p class="note">הפרויקטים נשמרים במכשיר הזה בלבד (לא בענן). העבודה הנוכחית נשמרת לבד.</p><div style="max-height:55vh;overflow:auto">${R.length?R.map(r=>{let lt='';try{lt=layTxt(layout(r.k,r.cu))}catch(e){}
  return `<div style="display:flex;gap:6px;align-items:center;border:1px solid var(--line);border-radius:12px;padding:6px;margin-bottom:6px${r.id===S.pid?';border-color:var(--acc)':''}"><button data-a="edbPOpen" data-v="${esc(r.id)}" style="flex:1;min-width:0;display:flex;gap:8px;align-items:center;background:none;border:0;color:inherit;text-align:start;min-height:64px;font:inherit"><img src="${esc(r.th||'')}" alt="" style="width:42px;height:60px;object-fit:contain;background:#fff;border-radius:4px;flex:none"><span style="min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis">${fnH(r.name||'פרויקט')}${r.id===S.pid?' (פתוח)':''}</b><small class="note" style="display:block">${esc(dt(r.at))} · ${esc(lt)}</small></span></button><button class="btn g s" data-a="edbPRen" data-v="${esc(r.id)}" style="flex:none">שם</button><button class="btn r s" data-a="edbPDel" data-v="${esc(r.id)}" style="flex:none">מחיקה</button></div>`}).join(''):'<p class="note">אין עדיין פרויקטים שמורים.</p>'}</div>
<div style="display:flex;gap:8px;margin-top:8px"><button class="btn w" data-a="edbNew">פרויקט חדש</button><button class="btn g w" data-a="closeDlg">סגירה</button></div>`)}
 catch(e){toast('אין גישה לפרויקטים השמורים במכשיר הזה')}}
ACT.edbProjs=()=>{projDlg()};
ACT.edbPOpen=el=>{openProj(el.dataset.v)};
ACT.edbNew=async()=>{if(S.busy)return;try{if(S.pid&&S.img){commit();await save()}}catch(e){}resetWork();lsSet('');closeDlg();rerender()};
ACT.edbPRen=async el=>{try{const r=await dbGet('proj',el.dataset.v);if(!mineP(r))return;dlg(`<h3>שינוי שם</h3><form data-f="edbPRen"><input type="hidden" name="id" value="${esc(r.id)}"><label class="f"><span>שם הפרויקט</span><input name="n" maxlength="60" value="${esc(r.name||'')}" required></label><div style="display:flex;gap:8px;margin-top:8px"><button class="btn w" type="submit">שמירה</button><button class="btn g w" type="button" data-a="edbProjs">ביטול</button></div></form>`)}catch(e){toast('לא ניתן לפתוח את הפרויקט')}};
FRM.edbPRen=async f=>{const id=(f.querySelector('[name=id]')||{}).value,n=String((f.querySelector('[name=n]')||{}).value||'').trim().slice(0,60);if(!id||!n){toast('הקלידו שם');return}
 try{const r=await dbGet('proj',id);if(!mineP(r))return;if(id===S.pid)S.pname=n;r.name=n;await dbTx('proj','readwrite',t=>t.objectStore('proj').put(r));projDlg()}catch(e){toast(quotaErr(e)?'אין מספיק מקום פנוי במכשיר':'שינוי השם נכשל')}};
ACT.edbPDel=async el=>{try{const r=await dbGet('proj',el.dataset.v);if(!mineP(r))return;dlg(`<h3>מחיקת פרויקט</h3><p>למחוק את "${esc(r.name||'פרויקט')}"? אי אפשר לשחזר אותו.</p><div style="display:flex;gap:8px"><button class="btn r w" data-a="edbPDel2" data-v="${esc(r.id)}">מחיקה</button><button class="btn g w" data-a="edbProjs">ביטול</button></div>`)}catch(e){toast('לא ניתן לפתוח את הפרויקט')}};
ACT.edbPDel2=async el=>{const id=el.dataset.v;try{if(!mineP(await dbGet('proj',id)))return;const ks=await keysOf(id);await dbTx(['proj','img'],'readwrite',t=>{ks.forEach(k=>t.objectStore('img').delete(k));t.objectStore('proj').delete(id)});
  if(id===S.pid){resetWork();lsSet('');rerender()}projDlg()}catch(e){toast('המחיקה נכשלה')}};

/* =================== הדפסה =================== */
// איכות לפני מהירות: תמונת המשבצת נכנסת ל-PDF בלי איבוד – RGB גולמי דחוס Flate (CompressionStream, ברצועות של 256 שורות כדי לא להחזיק עוד עותק מלא).
// מכשיר ישן בלי CompressionStream – JPEG באיכות 0.95 (המוצא היחיד)
async function imgOf(c){const W=c.width,H=c.height;
 if(typeof CompressionStream!=='function')return{w:W,h:H,jpg:await new Promise((res,rej)=>c.toBlob(b=>b?b.arrayBuffer().then(a=>res(new Uint8Array(a)),rej):rej(new Error('התמונה לא נוצרה')),'image/jpeg',0.95))};
 const cs=new CompressionStream('deflate'),w=cs.writable.getWriter(),out=new Response(cs.readable).arrayBuffer(),g=c.getContext('2d');
 for(let y=0;y<H;y+=256){const h=Math.min(256,H-y),d=g.getImageData(0,y,W,h).data,rgb=new Uint8Array(W*h*3);for(let i=0,j=0;i<d.length;i+=4,j+=3){rgb[j]=d[i];rgb[j+1]=d[i+1];rgb[j+2]=d[i+2]}await w.write(rgb)}
 await w.close();return{w:W,h:H,flate:new Uint8Array(await out)}}
const px=mm=>Math.round(mm/25.4*DPI);
// בדיקת דף ריק: ציור מוקטן (1 פיקסל למ"מ) של מה שכבר צויר / של משבצות הדף, בלי קווי חיתוך. זורק BLANK_MSG אם כמעט לבן
function inkOf(fn){let c=null;try{c=document.createElement('canvas');c.width=PG.w;c.height=PG.h;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,PG.w,PG.h);g.imageSmoothingQuality='high';fn(g);return inkFrac(g.getImageData(0,0,PG.w,PG.h).data)}finally{freeCv(c)}}
function blankChk(pg,srcs){const D=(pg.draws||[]).filter(d=>srcs[d.i]);if(!D.length)return;
 if(inkOf(g=>D.forEach(d=>g.drawImage(srcs[d.i],d.x,d.y,d.w,d.h)))<BLANK_MIN)throw Object.assign(new Error(BLANK_MSG),{blank:true})}
// עמוד A4 כתמונת PNG (300 DPI, בלי איבוד) – לדפדפן, לתחנת ההדפסה ולעוזר המקומי. אותו תיאור עמוד של ה-PDF, עם אותו כיול. קנבס עמוד אחד בכל רגע, משוחרר מיד
// 28.11.2026 (חדות): dpi – 300 / 450 / 600 (ברירת מחדל 300). קנבס שלא הוקצה (חוסר זיכרון) – שגיאה, כדי לעבור לרזולוציה נמוכה יותר
function cvNew(W,H){const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d');
 if(!g||c.width!==W||c.height!==H){freeCv(c);throw new Error('אין מספיק זיכרון לציור הדף')}
 g.fillStyle='#fff';g.fillRect(0,0,W,H);let a=0;try{a=g.getImageData(W-1,H-1,1,1).data[3]}catch(e){}
 if(a!==255){freeCv(c);throw new Error('אין מספיק זיכרון לציור הדף')}return{c,g}}
async function pageBlob(pg,srcs,chk,dpi){const W=pxD(PG.w,dpi),H=pxD(PG.h,dpi),k=W/PG.w,{c,g}=cvNew(W,H),m=calMap(pg.cal);
 g.setTransform(m.a*k,0,0,m.d*k,m.e*k,m.f*k);g.imageSmoothingQuality='high';
 (pg.draws||[]).forEach(d=>{const s=srcs[d.i];if(!s)return;if(d.r){g.save();g.translate(d.x+d.w,d.y);g.rotate(Math.PI/2);g.drawImage(s,0,0,d.h,d.w);g.restore();return}if(d.c){g.save();g.beginPath();g.arc(d.x+d.w/2,d.y+d.h/2,d.w/2,0,Math.PI*2);g.clip()}g.drawImage(s,d.x,d.y,d.w,d.h);if(d.c)g.restore()}); // d.c – חיתוך לעיגול (ראו content)
 if(chk&&(pg.draws||[]).some(d=>srcs[d.i])&&inkOf(q=>q.drawImage(c,0,0,PG.w,PG.h))<BLANK_MIN){freeCv(c);throw Object.assign(new Error(BLANK_MSG),{blank:true})} // גם עמוד ה-PNG עצמו (לתחנה / לעוזר / לאלבום)
 // קווי החיתוך (28.11): בפיקסלים של הדף – עובי שלם (כ-0.14 מ"מ: 3 פיקסלים ב-600 DPI), ומלבנים מיושרים לרשת הפיקסלים – קו חד, בלי מריחה
 const lw=Math.max(1,Math.round(0.14*k)),o=lw%2?0.5:0,X=x=>(m.e+m.a*x)*k,Y=y=>(m.f+m.d*y)*k;
 g.setTransform(1,0,0,1,0,0);g.strokeStyle='#999';g.lineWidth=lw;(pg.cuts||[]).forEach(q=>{g.beginPath();
  if(q.c)g.arc(X(q.x+q.w/2),Y(q.y+q.h/2),q.w/2*m.a*k,0,Math.PI*2);else{const x0=Math.round(X(q.x))+o,y0=Math.round(Y(q.y))+o;g.rect(x0,y0,Math.round(X(q.x+q.w))+o-x0,Math.round(Y(q.y+q.h))+o-y0)}g.stroke()});
 g.setTransform(m.a*k,0,0,m.d*k,m.e*k,m.f*k);g.strokeStyle='#000';(pg.lines||[]).forEach(l=>{g.lineWidth=l[4]||0.3;g.beginPath();g.moveTo(l[0],l[1]);g.lineTo(l[2],l[3]);g.stroke()});
 let b=null;try{b=await new Promise(res=>{try{c.toBlob(res,'image/png')}catch(e){res(null)}})}finally{freeCv(c)}
 if(!b||!b.size)throw new Error('התמונה לא נוצרה');return b} // PNG – בלי איבוד
const pageImg=async(pg,srcs)=>URL.createObjectURL(await pageBlob(pg,srcs));
/* ---------- הדפסה – פונקציה אחת לכל הדרכים ----------
   EdbPrint.send({pdf (Uint8Array), pdfB64?, pages (Blob[] של PNG, או פונקציה async שמחזירה אותם), name, title, how?})
   1. המחשב הזה = תחנת הדפסה (EdbSt.cfg().on): ישר לעוזר ההדפסה המקומי (http://127.0.0.1:<port>), למדפסת לפי שם. לא עונה – שגיאה,
      בלי חלון הדפסה (ב-Chrome --kiosk-printing חלון ההדפסה היה מדפיס בשקט למדפסת המדבקות).
   2. how === 'station': שליחה לתחנה (EdbSt.send – תור בענן, חלון מצב). go() מציע אותה כברירת מחדל כשיש תחנה פעילה בעסק.
   3. טלפון: התוסף PdfPrint (חלון ההדפסה של אנדרואיד, A4).
   4. דפדפן: iframe נסתר, @page A4 בלי שוליים, כל עמוד <img> של 210×297 מ"מ, ואז print(). */
const pagesOf=async o=>typeof o.pages==='function'?await o.pages():(o.pages||[]);
// 9.12.2026: pages יכול להיות גם {n, get: async i => Blob} (כמה קבצים – כל דף נוצר רק כשצריך). pgArr – כל הדפים כמערך (מחשב / דפדפן)
const pgArr=async P=>{if(Array.isArray(P))return P;const o=[];for(let i=0;i<(P&&P.n||0);i++)o.push(await P.get(i));return o};
async function viaWeb(o){const U=(await pgArr(await pagesOf(o))).map(b=>URL.createObjectURL(b));
 const old=document.getElementById('edbPf');if(old)old.remove();
 const f=document.createElement('iframe');f.id='edbPf';f.setAttribute('aria-hidden','true');f.tabIndex=-1;f.style.cssText='position:fixed;left:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
 document.body.appendChild(f);const D=f.contentDocument;
 D.open();D.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(o.name||'edible')}</title><style>@page{size:A4;margin:0}html,body{margin:0;padding:0;background:#fff}img{display:block;width:210mm;height:297mm;break-after:page}img:last-child{break-after:auto}</style></head><body>${U.map(u=>`<img src="${u}" alt="">`).join('')}</body></html>`);D.close();
 await Promise.all(Array.from(D.images).map(im=>im.complete?0:new Promise(r=>{im.onload=im.onerror=r})));
 f.contentWindow.focus();f.contentWindow.print();
 setTimeout(()=>{if(document.getElementById('edbPf')===f)f.remove();U.forEach(u=>{try{URL.revokeObjectURL(u)}catch(e){}})},120000);return true}
// סבב 5: o.alb – דף מהאלבום (לתחנה: הפניה בלי העלאה); o.pdfF – יצירת ה-PDF רק כשצריך (טלפון); o.onSent – אחרי שליחה מוצלחת (סימון "הודפס")
// 7.12.2026: o.cp – כמות עותקים. טלפון: PDF אחד עם העמודים חוזרים (o.pdfF(cp)); דפדפן: העמודים חוזרים
// 9.12.2026 (הדפסה מקובצת): כל מה שנשלח בפעולה אחת – כל הדפים וכל העותקים – הוא הדפסה אחת: שליחה למחשב – קבוצה אחת בענן (פס אחד, אישור אחד);
//   המחשב הזה = תחנה – עבודות באותה קבוצה בחלון של התחנה (עד 10 דפים לעבודה – המגבלה של עוזר ההדפסה)
async function send(o){const how=await send0(o);if(o.onSent&&['helper','queued','station','native','web'].includes(how)){try{o.onSent(how)}catch(e){}}return how}
async function send0(o){const X=St(),c=X?X.cfg():null;
 const cp=cpN(o.cp),ttl=cp>1?(o.title||'דף אכיל')+' ('+cp+' עותקים)':o.title;
 if(c&&c.on){const pg=await pgArr(await pagesOf(o)),g=cp>1?'L'+Math.random().toString(36).slice(2,12):'';let r0=null;for(let i=0;i<cp;i++){const r=await X.local(pg,o.name,{g,gn:g?pg.length*cp:0});if(!i)r0=r}return r0&&r0.queued?'queued':'helper'} // המצב (חסר נייר / הודפס) – בחלון ההודעות של התחנה
 if(o.how==='station'&&X){let r;if(o.alb)r=await X.sendAlb(o.alb,ttl,cp);else{const P=await pagesOf(o),A=Array.isArray(P),n=A?P.length:P.n;r=await X.send(cp>1?{n:n*cp,get:i=>A?P[i%n]:P.get(i%n)}:P,ttl)}return r===false?'station-fail':'station'}
 const C=typeof shNat==='function'?shNat():null;
 if(C&&C.Plugins&&C.Plugins.PdfPrint){await C.Plugins.PdfPrint.print({name:o.name||'edible',data:o.pdfB64||shB64(o.pdf||await o.pdfF(cp))});return 'native'}
 await viaWeb(cp>1?Object.assign({},o,{pages:rep(await pgArr(await pagesOf(o)),cp)}):o);return 'web'}
// לפני שליחה: יש תחנה פעילה בעסק והמכשיר הזה אינו התחנה – חלון בחירה (ברירת המחדל, הכפתור הראשון: שליחה למחשב).
// תמונות העמוד נוצרות לפני החלון (הקנבסים משתחררים מיד), ונשמרות ב-PEND עד הבחירה
let PEND=null;
async function go(o){const X=St(),c=X?X.cfg():null;
 if(X&&!(c&&c.on)&&X.ok()){const s=await X.stn(true);if(X.stnOn(s)){if(!o.alb)o.pages=await pagesOf(o);PEND=o;
  dlg(`<h3>לאן להדפיס?</h3><p class="note">${esc(X.stnTxt(s))}</p><div style="display:flex;flex-direction:column;gap:8px"><button class="btn w" data-a="edbHow" data-v="station">שליחה למחשב (מדפסת דף אכיל)</button><button class="btn g w" data-a="edbHow" data-v="here">${isNatv()?'הדפסה מהטלפון':'הדפסה מהמכשיר הזה'}</button><button class="btn g w" data-a="closeDlg">ביטול</button></div>`);return 'ask'}}
 return send(o)}
const doneMsg=how=>{if(how==='helper')toast('נשלח למדפסת הדף האכיל');else if(how==='queued')toast('נכנס לתור ההדפסה – יודפס מיד אחרי ההדפסות שלפניו');else if(how==='native'||how==='web')toast('נשלח להדפסה')};
ACT.edbHow=async el=>{const o=PEND;PEND=null;if(!o)return;closeDlg();o.how=el.dataset.v==='station'?'station':'here';
 try{doneMsg(await send(o))}catch(e){toast('ההדפסה נכשלה: '+(e&&e.message||e))}};
// הדף: כל עיצוב (ds) מרונדר פעם אחת ב-300 DPI עם גלישה של 1.5 מ"מ; משבצות עם אותו עיצוב חולקות תמונה
// 28.11.2026: dpi (ברירת מחדל 300); pdf – גם תמונות ל-PDF (imgOf, יקר) – רק להדפסה מהטלפון. קנבס שלא הוקצה – שגיאה (רזולוציה נמוכה יותר)
// 30.11: p – דף בטיוטה המשולבת (ברירת מחדל: הדף המוצג); לכל עיצוב – המידה והצורה של המשבצות שלו
async function build(dpi,pdf,p){const L0=lay(),L=p!=null&&L0.k==='mx'?mxLay(S.mx,p,-1):L0,E=root.EdbEdit,bl=PG.bl,jOf=(q,i)=>q.j!=null?q.j:i,used=[...new Set(L.slots.map((q,i)=>S.slots[jOf(q,i)].d))],imgs=[],cvs=[],ix={};
 try{for(const di of used){const d=S.ds[di],I=imgOfD(d);if(!d||!I)continue;const q0=L.slots.find((q,i)=>S.slots[jOf(q,i)].d===di),w=qW(q0),h=qH(q0),W=pxD(w+2*bl,dpi),H=pxD(h+2*bl,dpi),{c,g}=cvNew(W,H);cvs.push(c);
  E.draw(g,W,H,{d,img:I,src:I.c,ox:bl*W/(w+2*bl),oy:bl*H/(h+2*bl),ppm:W/(w+2*bl),wMm:w,hMm:h,shape:q0.sh||L.shape,bl,cg:cgOf(L,d,1)});
  ix[di]=cvs.length-1;if(pdf)imgs.push(await imgOf(c))}}catch(e){cvs.forEach(freeCv);E.freeKey();throw e}
 const pg={imgs,draws:L.slots.map((q,i)=>Object.assign({i:ix[S.slots[jOf(q,i)].d],x:q.x-bl,y:q.y-bl,w:q.w+2*bl,h:q.h+2*bl},(q.sh||L.shape)==='c'?{c:1}:{},q.rt?{r:1}:{})).filter(d=>d.i!=null),cuts:S.cut?L.slots.map(q=>({c:(q.sh||L.shape)==='c',x:q.x,y:q.y,w:q.w,h:q.h})):[],cal:calGet()};
 E.freeKey();return{pg,cvs}}
let pBusy=0;
// אחרי הדפסה שנשלחה – חוזרים לעותק אחד (דף אכיל יקר: לא להדפיס שוב כמה עותקים בטעות)
const cpReset=()=>{S.cp=1;const b=document.getElementById('edbCpV');if(b)b.textContent=1;document.querySelectorAll('#edbW .edPr').forEach(x=>{x.textContent=prTxt()})};
/* 28.11.2026 (חדות): עמוד ה-PNG (לתחנה, לעוזר, לדפדפן ולאלבום) ב-600 DPI כשאפשר, עם נסיגה ל-450 / 300 (dpiPlan, dpiTry).
   מגבלת גודל: לענן (שליחה לתחנה / אלבום) – 30MB, כמו בחוקי Storage; בתחנה עצמה (עוזר ההדפסה, עד 120MB לבקשה) – 110MB.
   PDF להדפסה מהטלפון (חלון ההדפסה של אנדרואיד) – נשאר 300 DPI: קובץ של 600 DPI גדול פי 4 ועובר כ-base64 – סכנת קריסה בטלפון */
const ULIM=30*1024*1024,HLIM=110*1024*1024;
const upLim=()=>{const X=St(),c=X?X.cfg():null;return c&&c.on?HLIM:ULIM};
async function hiPage(lim,plan,p){return dpiTry(plan||dpiPlan(devMem()),async d=>{const r=await build(d,false,p);try{blankChk(r.pg,r.cvs);return await pageBlob(r.pg,r.cvs,true,d)}finally{r.cvs.forEach(freeCv)}},lim)}
ACT.edbPrint=async el=>{if(pBusy||!S.img)return;pBusy=1;if(el)el.disabled=true;toast('מכין להדפסה…');
 try{const pid=S.pid;
  // 30.11: טיוטה משולבת – כל הדפים, במשלוח אחד (PDF אחד / כמה תמונות עמוד)
  const np=S.k==='mx'&&S.mx?S.mx.pages.length:0,pgs=np?[...Array(np).keys()]:[null];
  const cp=S.cp,pdfF=async n=>{const P=[];for(const p of pgs){const r=await build(DPI,true,p);try{blankChk(r.pg,r.cvs);P.push(r.pg)}finally{r.cvs.forEach(freeCv)}}const R=rep(P,n),pdf=mkPdf(R.length===1?R[0]:R);API.last={pg:P[0],size:pdf.length,n:R.length};return pdf};
  doneMsg(await go({cp,pdfF,name:'edible',title:np>1?'דף אכיל ('+np+' דפים)':'דף אכיל',pages:async()=>{const out=[];for(const p of pgs){const r=await hiPage(upLim(),null,p);API.lastDpi=r.dpi;out.push(r.b)}return out},onSent:()=>{cpReset();if(S.pid===pid&&S.img){S.pr=1;save()}}}))}
 catch(e){toast('ההדפסה נכשלה: '+(e&&e.message||e))}finally{pBusy=0;if(el)el.disabled=false}};
// דף כיול: קו אופקי וקו אנכי של 100 מ"מ עם שנתות כל 10 מ"מ, וצלב 20 מ"מ מהקצה השמאלי והעליון. בלי כיול (גולמי)
function calPage(){const lines=[],H=[55,60],Vx=30,V0=80;lines.push([H[0],H[1],H[0]+100,H[1],0.3]);for(let i=0;i<=10;i++)lines.push([H[0]+i*10,H[1]-(i%5?2:4),H[0]+i*10,H[1],0.2]);
 lines.push([Vx,V0,Vx,V0+100,0.3]);for(let i=0;i<=10;i++)lines.push([Vx,V0+i*10,Vx+(i%5?2:4),V0+i*10,0.2]);
 lines.push([15,20,25,20,0.2],[20,15,20,25,0.2]);return{lines,cal:CAL0}}
function calTxt(){const W=px(120),Hh=px(70),c=document.createElement('canvas');c.width=W;c.height=Hh;const g=c.getContext('2d'),k=W/120;g.fillStyle='#fff';g.fillRect(0,0,W,Hh);g.fillStyle='#000';g.direction='rtl';g.textAlign='right';
 const F='Rubik,"IBM Plex Sans Hebrew",Assistant,Arial,sans-serif';g.font=`700 ${5*k}px ${F}`;g.fillText('דף כיול – הדפסת דף אכיל',W-2*k,8*k);g.font=`${3.6*k}px ${F}`;
 ['1. מדדו בסרגל את הקו האופקי ואת הקו האנכי (אמורים להיות 100 מ"מ).','2. מדדו את מרכז הצלב: מהקצה השמאלי ומהקצה העליון של הדף (20 מ"מ).','3. הקלידו את המידות באפליקציה ושמרו.','בחלון ההדפסה בחרו גודל 100%.'].forEach((t,i)=>g.fillText(t,W-2*k,(18+i*9)*k));return c}
ACT.edbCal=async el=>{if(pBusy)return;pBusy=1;if(el)el.disabled=true;let c=null;
 try{c=calTxt();const pg=Object.assign(calPage(),{imgs:[await imgOf(c)],draws:[{i:0,x:80,y:80,w:120,h:70}]});
  const how=await go({pdf:mkPdf(pg),name:'edible-calibration',title:'דף כיול',pages:async()=>[(await dpiTry(dpiPlan(devMem()),d=>pageBlob(pg,[c],false,d),upLim())).b]});if(how==='helper'||how==='queued'||how==='native'||how==='web')toast(how==='queued'?'דף הכיול נכנס לתור ההדפסה':'דף הכיול נשלח להדפסה')}
 catch(e){toast('ההדפסה נכשלה: '+(e&&e.message||e))}finally{freeCv(c);pBusy=0;if(el)el.disabled=false}};
FRM.edbCal=f=>{const v=n=>{const x=f.querySelector('[name='+n+']');return x?x.value.trim():''},o=calGet(),h=v('h'),vv=v('v'),dl=v('dl'),dt=v('dt');
 if(!h&&!vv&&!dl&&!dt){toast('לא הוקלדו מידות');return}const n=calFrom(h||100,vv||100,dl,dt);
 calSet({sx:h?n.sx:o.sx,sy:vv?n.sy:o.sy,ox:dl?n.ox:o.ox,oy:dt?n.oy:o.oy});toast('הכיול נשמר');redraw()};
ACT.edbCal0=()=>{calSet(CAL0);toast('הכיול אופס');redraw()};
// הגדרת התחנה (רק במכשיר הזה). שם ריק = L130; פורט – מספר בלבד
FRM.edbPrn=f=>{const X=St();if(!X)return;const q=n=>f.querySelector('[name='+n+']')||{},on=!!q('on').checked,n=String(q('name').value||'').trim().slice(0,80)||X.DEF.name,p=X.DEF.port; // פורט קבוע (CSP)
 const ln=q('ln').value==null?X.cfg().ln:String(q('ln').value).trim().slice(0,80); // מדפסת המדבקות; ריק = דרך Chrome
 const dn=q('dn').value==null?X.cfg().dn:String(q('dn').value).trim().slice(0,80); // 15.12.2026: המדפסת הרגילה (חובה לדפים רגילים; ריק – אין הדפסה ישירה של דפים רגילים)
 X.setCfg({on,name:n,port:p,ln,dn});toast(on?'נשמר – המחשב הזה הוא תחנת ההדפסה':'נשמר – המחשב הזה אינו תחנת הדפסה');redraw()};
ACT.edbHlp=async()=>{const X=St(),o=document.getElementById('edbHlpR');if(!X||!o)return;o.textContent='בודק…';const c=X.cfg(),r=await X.hStatus(c),e=document.getElementById('edbHlpR');if(!e)return;
 if(!r.ok){e.textContent='עוזר ההדפסה לא עונה בכתובת http://127.0.0.1:'+c.port+' – בודקים שהוא הופעל במחשב הזה (edb-helper.bat).';return}
 const P=Array.isArray(r.j.printers)?r.j.printers:[],dp=X.docPr?await X.docPr(c):null; // 15.12.2026: לאן ילכו דפים רגילים
 e.innerHTML=`<b>העוזר עונה.</b> ${r.j.chosen?'מדפסת: <span dir="ltr">'+esc(r.j.chosen)+'</span>':'<b style="color:#e0483e">לא נמצאה מדפסת שמכילה "'+esc(c.name)+'"</b>'} · הגדרות איכות שמורות: ${r.j.saved?'כן':'לא (להריץ edb-helper-setup.bat)'}${!c.ln?'<br>מדבקות: דרך Chrome (מדפסת ברירת המחדל)':!(+r.j.v>=2)?'<br><b style="color:#e0483e">מדבקות: עוזר ההדפסה ישן – צריך להעתיק את הגרסה החדשה של edb-helper.ps1</b>':P.some(x=>String(x).toLowerCase().includes(c.ln.toLowerCase()))?'<br>מדפסת מדבקות: <span dir="ltr">'+esc(P.find(x=>String(x).toLowerCase().includes(c.ln.toLowerCase())))+'</span>':'<br><b style="color:#e0483e">לא נמצאה מדפסת מדבקות שמכילה "'+esc(c.ln)+'"</b>'}${dp?(dp.ok?'<br>מדפסת רגילה: <span dir="ltr">'+esc(dp.pr)+'</span>'+(/pdf|fax|onenote|xps/i.test(dp.pr)?' <b style="color:#e6a21a">– נראית כמו מדפסת וירטואלית (קובץ), לא המדפסת בחנות</b>':''):'<br><b style="color:#e0483e">מדפסת רגילה: '+esc(dp.msg)+'</b>'):''}${P.length?'<br>מדפסות במחשב: <span dir="ltr">'+P.map(esc).join(' · ')+'</span>':''}`};

/* =================== סבב 5: "להמשיך את העבודה הקודמת?" =================== */
// בכניסה למסך: אם הפרויקט האחרון במכשיר (של המשתמש הזה) לא הודפס – פס למטה ל-10 שניות. לחיצה = פתיחה בצעד 2. אחרי 10 שניות הפס נעלם (הפרויקט נשאר ב"פרויקטים")
let RB=null;
const rbOff=()=>{if(RB){clearInterval(RB.t);try{RB.e.remove()}catch(e){}RB=null}};
const onEdb=()=>{try{return cur().v==='edb'}catch(e){return false}};
async function resumeAsk(id){let r=null;try{r=await dbGet('proj',id)}catch(e){return}
 if(!mineP(r)){lsSet('');return}if(r.pr===1||S.img||S.alb||S.busy||!onEdb())return;
 rbOff();const e=document.createElement('div');e.id='edbRb';e.setAttribute('role','status');e.dir='rtl';
 e.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom,0px) + 12px);z-index:2147482000;width:min(560px,94vw);box-sizing:border-box;background:var(--card,#222);color:var(--ink,#fff);border:2px solid var(--acc,#e7b84d);border-radius:14px;box-shadow:0 6px 24px #000a;padding:10px 12px;display:flex;gap:8px;align-items:center';
 let n=10;const paint=()=>{e.innerHTML=`<div style="flex:1;min-width:0"><b style="display:block">להמשיך את העבודה הקודמת?</b><small class="note" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.name||'פרויקט')}</small></div><button class="btn" data-a="edbResume" data-v="${esc(id)}" style="flex:none;min-height:44px;width:auto;padding:0 14px">המשך <small style="opacity:.8">(${n})</small></button><button class="btn g" data-a="edbRbX" aria-label="סגירה" style="flex:none;min-height:44px;min-width:44px;width:auto;padding:0 10px">✕</button>`};
 paint();document.body.appendChild(e);RB={e,t:setInterval(()=>{n--;if(n<=0||!onEdb()||S.img||S.alb){rbOff();return}paint()},1000)}}
ACT.edbResume=el=>{const id=el&&el.dataset.v;rbOff();if(id)openProj(id)};
ACT.edbRbX=()=>rbOff();

/* =================== סבב 5: אלבום דפים מוכנים (בענן, משותף לכל המכשירים בעסק) ===================
   Firestore edba/{id}: nm, k, by, at, w, h, st ('up' → 'ok'). Storage: edb_album/{id}/page.png (העמוד המוכן, PNG – 600 / 450 / 300 DPI לפי מה שנכנס ב-30MB (28.11), בלי כיול) + thumb.jpg (עד 300KB).
   בעסק b – תחת b/{bizId}/. ברשימה נטענות רק התמונות הממוזערות, ורק כשהן נראות; הדף המלא יורד רק בהדפסה / פתיחה לעריכה.
   יצירה – מנהל ועובד עם edb; שינוי שם – היוצר או מנהל; מחיקה – מנהל בלבד (גם בחוקים) */
const AL={L:null,t:0,q:'',th:new Map(),io:null,qn:0,wait:[]};
const albF=(id,f)=>(typeof bzB==='function'&&bzB()?'b/'+SY.bizId+'/':'')+'edb_album/'+id+'/'+f;
const albRid=()=>{const a='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',b=new Uint8Array(20);crypto.getRandomValues(b);return Array.from(b,x=>a[x%62]).join('')};
const fldA=o=>{const f={};for(const k in o){const v=o[k];f[k]=typeof v==='number'?{integerValue:String(Math.round(v))}:{stringValue:String(v)}}return f};
const albDt=t=>{try{return t?new Date(t).toLocaleDateString('he-IL',{day:'2-digit',month:'2-digit',year:'2-digit'}):''}catch(e){return ''}};
const albOf=id=>(AL.L||[]).find(x=>x.id===id)||(S.alb&&S.alb.id===id?S.alb:null);
async function albLoad(force){if(!force&&AL.L&&Date.now()-AL.t<60000)return AL.L;
 const r=await fsx(':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:{from:[{collectionId:'edba'}],orderBy:[{field:{fieldPath:'at'},direction:'DESCENDING'}],limit:300}})});
 AL.L=(r||[]).filter(x=>x&&x.document).map(x=>albNorm(Object.assign({},Object.fromEntries(Object.entries(x.document.fields||{}).map(([k,v])=>[k,fvj(v)])),{id:idOf(x.document)}))).filter(Boolean);AL.t=Date.now();return AL.L}
// קובץ מהאלבום (Storage, עם ההרשאה של המשתמש). 403/404 – הדף נמחק או שאין הרשאה
// 28.11.2026 (תקלה בטלפון: "פתח לעריכה" – "אין חיבור לאינטרנט", התצוגה המקדימה לבנה): באנדרואיד ה-WebView חוסם לפעמים את התשובה של שרת הקבצים
// (Failed to fetch) למרות שיש אינטרנט – ניסיון שני דרך הרכיב המובנה של Capacitor (CapacitorHttp), כמו stGet ב-groups.js וב-store3d-view.js.
// פרטי הכניסה נשלחים רק לכתובת שרת הקבצים (STB). במחשב / בדפדפן – כמו קודם
const albErr=s=>new Error(s===403||s===404?'הדף לא נמצא באלבום (אולי נמחק)':'ההורדה נכשלה ('+s+')');
async function albGet(id,f){const u=STB()+'/'+encodeURIComponent(albF(id,f))+'?alt=media',t=await tok(),ty=f==='page.png'?'image/png':'image/jpeg';let r;
 try{r=await fetch(u,{headers:{Authorization:'Firebase '+t}})}catch(e){r=null}
 if(r){if(!r.ok)throw albErr(r.status);return r.blob()}
 const C=root.Capacitor,N=C&&C.isNativePlatform&&C.isNativePlatform()&&C.Plugins&&C.Plugins.CapacitorHttp;if(!N)throw new Error('אין חיבור לאינטרנט');
 let x;try{x=await N.request({url:u,method:'GET',headers:{Authorization:'Firebase '+t},responseType:'blob'})}catch(e){throw new Error('אין חיבור לאינטרנט')}
 if(!x||x.status!==200)throw albErr(x&&x.status||0);
 const bin=atob(String(x.data||'').replace(/^data:[^,]*,/,'')),a=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)a[i]=bin.charCodeAt(i);return new Blob([a],{type:ty})}
// תמונה ממוזערת: עד 4 הורדות במקביל, נשמרת בזיכרון עד היציאה מהמסך
function albTh(id){if(AL.th.has(id))return Promise.resolve(AL.th.get(id));
 return new Promise(res=>{const run=async()=>{AL.qn++;let u='';try{u=URL.createObjectURL(await albGet(id,'thumb.jpg'));AL.th.set(id,u)}catch(e){}AL.qn--;const nx=AL.wait.shift();if(nx)nx();res(u)};if(AL.qn<4)run();else AL.wait.push(run)})}
const albThSet=im=>{if(!im||im.dataset.ld)return;const id=im.dataset.th,a=albOf(id);if(!a||a.st!=='ok')return;im.dataset.ld='1';albTh(id).then(u=>{if(u&&im.isConnected)im.src=u})};
const albThAll=()=>document.querySelectorAll('#edbW img[data-th],#dlg img[data-th]').forEach(im=>{if(!im.closest('#edbAlbG'))albThSet(im)});
function albFree(){try{if(AL.io)AL.io.disconnect()}catch(e){}AL.io=null;AL.th.forEach(u=>{try{URL.revokeObjectURL(u)}catch(e){}});AL.th.clear()}
// רשת הדפים: רק הנראים נטענים (IntersectionObserver); חיפוש לפי שם – הסתרה בלי ציור מחדש
const albCell=a=>`<button data-a="edbAlbOpen" data-v="${esc(a.id)}" data-n="${esc(albQ(a.nm))}" style="border:2px solid var(--line);border-radius:10px;background:var(--card);color:inherit;padding:4px;min-height:44px;font:inherit;text-align:center;min-width:0"><img data-th="${esc(a.id)}" alt="" style="width:100%;aspect-ratio:210/297;object-fit:contain;background:#fff;border-radius:4px;display:block"><small style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:3px">${fnH(a.nm)}</small>${a.st!=='ok'?'<small style="display:block;color:#e0483e">השמירה לא הושלמה</small>':''}</button>`;
function albFilter(){const g=document.getElementById('edbAlbG'),q=albQ(AL.q);if(!g)return;let n=0;g.querySelectorAll('[data-n]').forEach(b=>{const v=!q||b.dataset.n.includes(q);b.style.display=v?'':'none';if(v)n++});const e=document.getElementById('edbAlbE');if(e)e.textContent=n?'':q?'לא נמצאו דפים בשם הזה':'אין עדיין דפים באלבום. שומרים דף בצעד 3 (הדפסה) – "שמור לאלבום".'}
async function albDlg(){const H3='<h3>אלבום דפים מוכנים</h3>';dlg(H3+'<p class="note">טוען…</p>');let L;
 try{L=await albLoad(true)}catch(e){dlg(H3+`<p class="note">${e&&e.offline?'אין חיבור לאינטרנט – האלבום נמצא בענן.':'האלבום לא נטען.'}</p><button class="btn g w" data-a="closeDlg">סגירה</button>`);return}
 const V=L.filter(a=>a.st==='ok'||mgr());
 dlg(H3+`<p class="note" style="margin:0 0 6px">משותף לכל הטלפונים והמחשבים בעסק. לחיצה על דף – הדפסה מיד או פתיחה לעריכה.</p>
<input type="search" data-i="edbAlbQ" placeholder="חיפוש לפי שם" aria-label="חיפוש לפי שם" value="${esc(AL.q)}" style="width:100%;min-height:44px;margin-bottom:8px;box-sizing:border-box">
<div id="edbAlbG" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;max-height:56vh;overflow:auto">${V.map(albCell).join('')}</div><p class="note" id="edbAlbE" style="margin:6px 0 0"></p>
<button class="btn g w" data-a="closeDlg" style="margin-top:8px">סגירה</button>`);
 albFilter();const g=document.getElementById('edbAlbG');if(!g)return;try{if(AL.io)AL.io.disconnect()}catch(e){}
 if(typeof IntersectionObserver==='function'){AL.io=new IntersectionObserver(es=>es.forEach(x=>{if(x.isIntersecting){AL.io.unobserve(x.target);albThSet(x.target)}}),{root:g,rootMargin:'200px 0px'});g.querySelectorAll('img[data-th]').forEach(im=>AL.io.observe(im))}
 else g.querySelectorAll('img[data-th]').forEach(albThSet)}
ACT.edbAlb=()=>{albDlg()};
INP.edbAlbQ=el=>{AL.q=String(el.value||'').slice(0,60);albFilter()};
// תצוגה מקדימה: הדפסה מיד / פתיחה לעריכה; שינוי שם – היוצר או מנהל; מחיקה – מנהל
ACT.edbAlbOpen=el=>{const a=albOf(el&&el.dataset.v);if(!a)return;const M=mgr(),me=a.by===(SY&&SY.uid);
 dlg(`<h3 style="overflow-wrap:anywhere">${fnH(a.nm)}</h3><div style="text-align:center"><img data-th="${esc(a.id)}" alt="" style="width:min(62vw,240px);aspect-ratio:210/297;object-fit:contain;background:#fff;border-radius:6px;box-shadow:0 1px 6px #0008"></div><p class="note" style="text-align:center;margin:6px 0 10px">${esc(albLay(a))}${a.at?' · נשמר '+esc(albDt(a.at)):''}</p>
${a.st==='ok'?`<div style="display:flex;flex-direction:column;gap:8px"><button class="btn w" data-a="edbAlbGo" data-v="${esc(a.id)}">הדפס עכשיו</button><button class="btn g w" data-a="edbAlbEdit" data-v="${esc(a.id)}">פתח לעריכה</button></div>`:'<p class="note" style="color:#e0483e">השמירה של הדף הזה לא הושלמה (הקבצים לא עלו). אפשר למחוק אותו.</p>'}
${(M||me)&&a.st==='ok'||M?`<div style="display:flex;gap:8px;margin-top:8px">${(M||me)&&a.st==='ok'?`<button class="btn g w" data-a="edbAlbRen" data-v="${esc(a.id)}">שינוי שם</button>`:''}${M?`<button class="btn r w" data-a="edbAlbDel" data-v="${esc(a.id)}">מחיקה</button>`:''}</div>`:''}<button class="btn g w" data-a="edbAlb" style="margin-top:8px">חזרה לאלבום</button>`);
 albThSet(document.querySelector('#dlg img[data-th]'))};
// "הדפס עכשיו" – צעד ההדפסה עם הדף מהאלבום (העבודה הפתוחה נשמרת קודם)
ACT.edbAlbGo=async el=>{const a=albOf(el&&el.dataset.v);if(!a||a.st!=='ok'||S.busy)return;closeDlg();try{if(S.pid&&S.img){commit();await save()}}catch(e){}
 if(root.EdbEdit)root.EdbEdit.unmount();S.alb=Object.assign({},a);S.st=3;S.stnF=1;rbOff();rerender()};
ACT.edbAlbPrint=async el=>{const a=S.alb;if(pBusy||!a)return;pBusy=1;if(el)el.disabled=true;toast('מכין להדפסה…');
 try{const cal=calGet(),raw=calId(cal),blob=async()=>a.blob||(a.blob=await albGet(a.id,'page.png'));
  // כיול לא ברירת מחדל – הדף מצויר מחדש עם הכיול של המכשיר הזה (ולתחנה – מועלה כמו עבודה רגילה, כי הכיול שייך לשולח)
  // 28.11: הציור מחדש – באותה רזולוציה של הדף באלבום (לפי הרוחב), עם נסיגה; ה-PDF לטלפון – עד 300 DPI
  const pages=async()=>{const b=await blob();if(raw)return[b];const im=await loadImg(b);try{const d0=dpiOfW(im.naturalWidth);return[(await dpiTry(DPIS.filter(d=>d<=d0),d=>pageBlob({draws:[{i:0,x:0,y:0,w:PG.w,h:PG.h}],cal},[im],false,d),upLim())).b]}finally{im.src=''}};
  const pdfF=async n=>{const im=await loadImg(await blob()),c=document.createElement('canvas');try{const F=fitCap(im.naturalWidth,im.naturalHeight,pxD(PG.h,DPI));c.width=F.w;c.height=F.h;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.imageSmoothingQuality='high';g.drawImage(im,0,0,F.w,F.h);return mkPdf(rep([{imgs:[await imgOf(c)],draws:[{i:0,x:0,y:0,w:PG.w,h:PG.h}],cal}],n))}finally{im.src='';freeCv(c)}};
  doneMsg(await go({cp:S.cp,alb:raw?a.id:'',pdfF,pages,name:'edible',title:a.nm,onSent:cpReset}))}
 catch(e){toast('ההדפסה נכשלה: '+(e&&e.message||e))}finally{pBusy=0;if(el)el.disabled=false}};
// "פתח לעריכה": הדף נטען כתמונה אחת בפריסת "A4 מלא" (רק החלק שבתוך השוליים), כפרויקט חדש במכשיר. קווי החיתוך כבויים – הם כבר בתמונה
ACT.edbAlbEdit=async el=>{const a=albOf(el&&el.dataset.v);if(!a||a.st!=='ok'||S.busy)return;closeDlg();S.busy=1;redraw();
 try{const b=a.blob||await albGet(a.id,'page.png'),im=await loadImg(b);let c=null;
  try{if(S.pid&&S.img){commit();await save()}resetWork();const r=albCrop(im.naturalWidth,im.naturalHeight);c=document.createElement('canvas');c.width=r.w;c.height=r.h;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,r.w,r.h);g.drawImage(im,r.x,r.y,r.w,r.h,0,0,r.w,r.h);
   S.k='full';S.L=null;S.cut=false;setImg(c,r.w,r.h,a.nm,null);S.pname=a.nm}finally{im.src='';freeCv(c)}
  S.st=2;S.busy=0;rbOff();redraw();toast('הדף נפתח לעריכה (פרויקט חדש במכשיר)')}
 catch(e){S.busy=0;toast(e&&e.message||'הדף לא נפתח');redraw()}};
ACT.edbAlbRen=el=>{const a=albOf(el&&el.dataset.v);if(!a)return;dlg(`<h3>שינוי שם</h3><form data-f="edbAlbRen"><input type="hidden" name="id" value="${esc(a.id)}"><label class="f" style="display:block"><span>שם הדף</span><input name="n" maxlength="60" required value="${esc(a.nm)}" style="width:100%;min-height:44px;box-sizing:border-box"></label><div style="display:flex;gap:8px;margin-top:8px"><button class="btn w" type="submit">שמירה</button><button class="btn g w" type="button" data-a="edbAlbOpen" data-v="${esc(a.id)}">ביטול</button></div></form>`)};
FRM.edbAlbRen=async f=>{const id=(f.querySelector('[name=id]')||{}).value,n=String((f.querySelector('[name=n]')||{}).value||'').trim().slice(0,60),a=albOf(id);if(!a)return;if(!n){toast('הקלידו שם');return}
 try{await fsx('/edba/'+id+'?updateMask.fieldPaths=nm&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fldA({nm:n})})});a.nm=n;if(S.alb&&S.alb.id===id){S.alb.nm=n;redraw()}toast('השם עודכן');ACT.edbAlbOpen({dataset:{v:id}})}
 catch(e){toast(e&&e.code===403?'אין הרשאה לשנות את השם':'שינוי השם נכשל')}};
ACT.edbAlbDel=el=>{const a=albOf(el&&el.dataset.v);if(!a||!mgr())return;dlg(`<h3>מחיקה מהאלבום</h3><p>למחוק את "${fnH(a.nm)}"? הדף יימחק מהאלבום בכל הטלפונים והמחשבים בעסק, ואי אפשר לשחזר אותו.</p><div style="display:flex;gap:8px"><button class="btn r w" data-a="edbAlbDel2" data-v="${esc(a.id)}">מחיקה</button><button class="btn g w" data-a="edbAlbOpen" data-v="${esc(a.id)}">ביטול</button></div>`)};
ACT.edbAlbDel2=async el=>{const id=el&&el.dataset.v;if(!id||!mgr())return;
 try{const t=await tok();for(const f of ['page.png','thumb.jpg']){const r=await fetch(STB()+'/'+encodeURIComponent(albF(id,f)),{method:'DELETE',headers:{Authorization:'Firebase '+t}});if(!r.ok&&r.status!==404)throw new Error('del '+r.status)}
  await fsx('/edba/'+id,{method:'DELETE'});AL.L=(AL.L||[]).filter(x=>x.id!==id);const u=AL.th.get(id);if(u){URL.revokeObjectURL(u);AL.th.delete(id)}if(S.alb&&S.alb.id===id){S.alb=null;S.st=1;redraw()}toast('נמחק מהאלבום');albDlg()}
 catch(e){toast('המחיקה נכשלה')}};
// "שמור לאלבום" (צעד 3): הדף כמו שהוא עכשיו – PNG בגודל A4 ב-300 DPI, בלי כיול (הכיול מוחל בכל מכשיר בהדפסה), ותמונה ממוזערת
ACT.edbAlbSave=()=>{if(!S.img)return;dlg(`<h3>שמירה לאלבום</h3><p class="note">הדף נשמר בענן של העסק כמו שהוא עכשיו${S.cut?' (עם קווי החיתוך)':''}. כל הטלפונים והמחשבים בעסק יוכלו להדפיס אותו מיד. התמונות המקוריות לא עולות לענן – רק הדף המוכן.</p><form data-f="edbAlbSave"><label class="f" style="display:block"><span>שם הדף</span><input name="n" maxlength="60" required value="${esc(S.pname||'')}" style="width:100%;min-height:44px;box-sizing:border-box"></label><div style="display:flex;gap:8px;margin-top:8px"><button class="btn w" type="submit">שמירה</button><button class="btn g w" type="button" data-a="closeDlg">ביטול</button></div></form>`)};
FRM.edbAlbSave=async f=>{const n=String((f.querySelector('[name=n]')||{}).value||'').trim().slice(0,60);if(!n){toast('הקלידו שם');return}closeDlg();albSave(n)};
const stUp=async(path,b,ct)=>{let r;try{r=await fetch(STB()+'?uploadType=media&name='+encodeURIComponent(path),{method:'POST',headers:{Authorization:'Firebase '+await tok(),'Content-Type':ct},body:b})}catch(e){throw new Error('אין חיבור לאינטרנט')}if(!r.ok)throw new Error(r.status===403?'אין הרשאה לשמור באלבום':'ההעלאה נכשלה ('+r.status+')')};
async function albThumb(page){const im=await loadImg(page),c=document.createElement('canvas');try{c.width=300;c.height=424;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,300,424);g.imageSmoothingQuality='high';g.drawImage(im,0,0,300,424);
 for(const q of [0.85,0.6,0.4]){const b=await new Promise(r=>c.toBlob(r,'image/jpeg',q));if(b&&b.size<=300*1024)return b}throw new Error('התמונה הממוזערת גדולה מדי')}finally{im.src='';freeCv(c)}}
// 28.11.2026 (חדות): הדף נשמר באותה רזולוציה שבה הוא מודפס (600 / 450 / 300 DPI, עד 30MB). ה-DPI לא נשמר במסמך – נגזר מהרוחב (dpiOfW).
//   חוקים ישנים (רוחב / גובה עד 4000) דוחים דף מעל 300 DPI – ניסיון שני ב-300 DPI
const albPage=plan=>dpiTry(plan||dpiPlan(devMem()),async d=>{const r=await build(d);try{blankChk(r.pg,r.cvs);return await pageBlob(Object.assign({},r.pg,{cal:CAL0}),r.cvs,true,d)}finally{r.cvs.forEach(freeCv)}},ULIM);
async function albSave(nm){if(pBusy||!S.img)return;pBusy=1;toast('שומר לאלבום…');
 try{let P=await albPage();const th=await albThumb(P.b),id=albRid();
  const mk=()=>fsx('/edba?documentId='+id,{method:'POST',body:JSON.stringify({fields:fldA({nm,k:S.k==='cu'||S.k==='mx'?'cu':S.k,by:SY.uid,at:Date.now(),w:pxD(PG.w,P.dpi),h:pxD(PG.h,P.dpi),st:'up'})})});
  try{await mk()}catch(e){if(!(e&&e.code===403&&P.dpi>DPI))throw e;P=await albPage([DPI]);await mk()}
  const page=P.b;await stUp(albF(id,'page.png'),page,'image/png');await stUp(albF(id,'thumb.jpg'),th,'image/jpeg');
  await fsx('/edba/'+id+'?updateMask.fieldPaths=st&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fldA({st:'ok'})})});
  AL.t=0;toast('נשמר לאלבום: '+nm)}
 catch(e){toast('השמירה לאלבום נכשלה: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}
 finally{pBusy=0}}
/* ---------- 30.11.2026, סבב 2: "שלח ללקוחה לאישור" (עבודה שנפתחה מפריט במייל – S.src 'edbm:<id>'; מנהל או עובד עם הרשאת דף אכיל) ----------
   כל דף נשמר באלבום ("ממתין לאישור – <שם>", כמו "שמור לאלבום") ואז השרת (secEdbmPv) שולח ללקוחה תמונה של כל דף, באותו שרשור, לכתובת השולח המקורית בלבד.
   הלקוחה עונה "מאשרת" (בלי הערות) → השרת שולח את הדפים לתחנת ההדפסה לבד. שינוי בטיוטה אחרי השליחה → השרת מסמן "שונתה" (op stale), ואישור ישן לא ידפיס.
   תיקון בודק סבב 2: הגרסה נבדקת בשרת – כל שמירה של עבודה מפריט במייל (מכל טלפון) שולחת לשרת את חתימת הטיוטה (op 'ver'); השרת משווה לגרסה שנשלחה
   ומסמן stale. הדיווח נשמר במכשיר עד שהשרת קיבל אותו (בלי אינטרנט – ניסיון חוזר), ורק אז נמחק. מפתח במכשיר: lp-edbm-ver|<פריט> – {h, base, t} */
const pvMid=()=>{const m=/^edbm:(m[0-9a-f]{32})$/.exec(String(S.src||''));return m?m[1]:''};
const pvIt=()=>{const id=pvMid(),X=root.EdbMail;return id&&X&&X.item?X.item(id):null};
const pvK=id=>'lp-edbm-ver|'+id;
const hsh=t=>{let h=5381;for(let i=0;i<t.length;i++)h=(h*33+t.charCodeAt(i))|0;return String(h>>>0)};
const lsG=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch(e){return null}};
let VFT=0;
async function pvFlush(id){const v=lsG(pvK(id));if(!v||typeof fnCall!=='function')return;clearTimeout(VFT);
 try{const r=await fnCall('secEdbmPv',{op:'ver',mid:id,h:v.h,base:v.base===true});const c=lsG(pvK(id));if(c&&c.t===v.t){try{localStorage.removeItem(pvK(id))}catch(e){}}
  const X=root.EdbMail,it=X&&X.item?X.item(id):null;if(it&&it.pv&&r&&r.st)it.pv.st=r.st}
 catch(e){const g=e&&['gone','bad-input','no-perm','not-staff'].includes(e.reason);if(g){try{localStorage.removeItem(pvK(id))}catch(e2){}return}
  VFT=setTimeout(()=>pvFlush(id),20000)}} // בלי אינטרנט / תקלה – שוב בעוד 20 שניות (וגם בכל שמירה הבאה)
// base – פתיחת הטיוטה המוכנה בלי שינוי. בלי פריט ידוע עם תצוגה – לא מדווחים (חוסך קריאות); הרשימה לא נטענה – מדווחים, השרת מחליט
function pvRep(base){const id=pvMid();if(!id||!S.img)return;const X=root.EdbMail,it=pvIt();if(it&&!it.pv&&X&&X.M&&X.M.L.length)return;
 const v={h:hsh(snap()),base:!!base,t:Date.now()},o=lsG(pvK(id));if(o&&o.h===v.h&&!base)return;
 if(o&&o.base===false&&base)return; // דיווח על שינוי שעוד לא נשלח – לא נדרס על ידי "פתיחה"
 try{localStorage.setItem(pvK(id),JSON.stringify(v))}catch(e){}pvFlush(id)}
const pvChk=()=>pvRep(false);
// מכשיר שנסגר לפני שהדיווח הגיע לשרת – שולחים אחרי הפתיחה הבאה
setTimeout(()=>{try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i)||'',m=/^lp-edbm-ver\|(m[0-9a-f]{32})$/.exec(k);if(m)pvFlush(m[1])}}catch(e){}},15000);
/* ---------- 7.12.2026, שלב ב ("אישור לקוח במייל לדף אכיל"): "שלח ללקוח לאישור" לכל עבודה, גם שלא הגיעה במייל ----------
   הכתובת: עבודה מהמייל – כתובת השולח ממולאת לבד; אפשר להקליד כל כתובת אחרת. אותה כתובת של המייל → תשובה בשרשור (op 'send'); אחרת / עבודה בלי מייל →
   מייל חדש מתיבת העסק (op 'mail') והעבודה מקושרת לפריט החדש (S.src), כך שאישור הלקוח מדפיס באותה זרימה. אימות הכתובת – כאן (normTo, כמו בשרת) וגם בשרת.
   זיכרון לקוח (edbc/{sha256('edbc|'+כתובת) – 40 תווים}, רק השרת כותב): לקוח "לבד" – שליחה בלי חלון האישור; אחרת – חלון אישור עם הכתובת, ואחרי שליחה
   ללקוח שעוד לא נשאל – "לשלוח ללקוח הזה לבד בפעם הבאה?" (op 'auto'). מנהל – "בטל שליחה לבד". */
const TO_L=/^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*$/,TO_D=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,TO_T=/^[a-z]{2,24}$/;
function normTo(v){if(typeof v!=='string'||v.length>294||/[^\x20-\x7e]/.test(v))return'';const s=v.trim().toLowerCase();if(!s||s.length>254)return'';const a=s.split('@');if(a.length!==2)return'';
 const l=a[0],d=a[1];if(!l||l.length>64||!TO_L.test(l)||!d||d.length>253||d.lastIndexOf('.')>190)return'';const L=d.split('.');return L.length>=2&&L.every(x=>TO_D.test(x))&&TO_T.test(L[L.length-1])?s:''}
const PV={pid:'',to:null,c:new Map(),tt:0,ask:''}; // הכתובת שהוקלדה לעבודה הנוכחית (null – ברירת המחדל); מצב "לבד" לכל כתובת (מטמון של 2 דקות)
const pvTo=()=>{if(PV.pid!==S.pid){PV.pid=S.pid;PV.to=null}if(PV.to!=null)return PV.to;const it=pvIt();return it&&it.from||''};
async function cliKey(a){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('edbc|'+a));return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('').slice(0,40)}
async function cliOf(a,fresh){const c=PV.c.get(a);if(c&&!fresh&&Date.now()-c.t<120000)return c;const v={auto:false,t:Date.now()};
 const B=await bizOf(fresh);if(B.on){v.auto=true;v.biz=true;PV.c.set(a,v);return v} // שלב ג': הסימון של העסק – כל הלקוחות
 try{const d=await fsx('/edbc/'+await cliKey(a));v.auto=!!(d&&d.fields&&d.fields.auto&&d.fields.auto.booleanValue===true)}catch(e){if(!(e&&e.code===404))return v} // לא ידוע (בלי אינטרנט) – עם חלון אישור
 PV.c.set(a,v);return v}
// שלב ג' (החלטה 7): "שליחה לבד ללקוחות" – סימון אחד לעסק (edbc/_auto, רק השרת כותב). מטמון של 2 דקות
const PB={on:false,t:0};
async function bizOf(fresh){if(!fresh&&Date.now()-PB.t<120000)return PB;try{const d=await fsx('/edbc/_auto');PB.on=!!(d&&d.fields&&d.fields.on&&d.fields.on.booleanValue===true)}catch(e){if(e&&e.code===404)PB.on=false}PB.t=Date.now();return PB}
// שורת המצב מתחת לכתובת: לא תקינה / לקוח "לבד" (+ ביטול למנהל). בלי ציור מחדש של המסך (המקלדת נשארת פתוחה)
async function pvSt(){const el=document.getElementById('edbPvSt'),inp=document.getElementById('edbPvTo');if(!el||!inp)return;const raw=inp.value,a=normTo(raw);
 if(!raw.trim()){el.innerHTML='';return}if(!a){el.innerHTML='<span style="color:#e0483e;font-weight:700">כתובת לא תקינה – כתובת אחת בלבד, למשל name@example.com</span>';return}
 const c=await cliOf(a);if(normTo((document.getElementById('edbPvTo')||{}).value||'')!==a)return;
 el.innerHTML=c.biz?`<span style="color:#3fb950;font-weight:700">✓ שליחה לבד פעילה לכל הלקוחות – נשלח בלי חלון אישור</span>${isA()?' <button class="btn g" data-a="edbBizOff" style="min-height:40px;margin-top:4px">כבה שליחה לבד</button>':''}`:c.auto?`<span style="color:#3fb950;font-weight:700">✓ לקוח מאושר לשליחה לבד – נשלח בלי חלון אישור</span>${isA()?' <button class="btn g" data-a="edbPvOff" style="min-height:40px;margin-top:4px">בטל שליחה לבד</button>':''}`:''}
try{document.addEventListener('input',e=>{const t=e.target;if(t&&t.id==='edbPvTo'){PV.pid=S.pid;PV.to=t.value;clearTimeout(PV.tt);PV.tt=setTimeout(pvSt,400)}})}catch(e){}
function pvBox(){if(!S.img)return'';const it=pvIt(),v=it&&it.pv,np=S.k==='mx'&&S.mx?S.mx.pages.length:1;
 if(v&&(v.st==='printed'||v.st==='done'))return'<div class="card"><b style="color:#3fb950">✓ הלקוח אישר – הדף נשלח להדפסה בתחנה</b></div>';
 const st=v&&(v.st==='sent'||v.st==='sending')?'<div class="note" style="color:var(--acc);font-weight:700">✉ הטיוטה כבר נשלחה ללקוח. שליחה נוספת מחליפה אותה.</div>':v&&v.st==='stale'?'<div class="edWarn">השינוי לא נשלח ללקוח – לשלוח שוב?</div>':v&&v.st==='chg'?`<div class="edWarn">הלקוח ענה ולא אישר${v.ans?': "'+esc(v.ans)+'"':''}</div>`:v&&v.st==='draft'?'<div class="note" style="color:var(--acc);font-weight:700">טיוטה שהמערכת הכינה מההוראות במייל – עוד לא נשלחה. בדקו ושלחו ללקוח.</div>':v&&v.st==='fixd'?'<div class="note" style="color:var(--acc);font-weight:700">הלקוח ביקש שינוי והמערכת הכינה תיקון – עוד לא נשלח. שליחה מכאן שולחת את הגרסה שעל המסך.</div>':v&&(v.st==='hum'||v.st==='cap')?`<div class="edWarn">הבקשה של הלקוח הועברה אליכם${v.ans?': "'+esc(v.ans)+'"':''}</div>`:v&&v.st==='img'?'<div class="note">ביקשנו מהלקוח לצרף תמונה – ממתין לתשובה.</div>':v&&v.st==='fix'?'<div class="note">המערכת מתקנת עכשיו את הטיוטה לפי בקשת הלקוח – נסו שוב בעוד דקה.</div>':'';
 const to=pvTo(),thr=!!(it&&it.from&&normTo(to)===it.from&&it.src!=='app');setTimeout(pvSt,0);
 return `<div class="card">${st}<label for="edbPvTo" style="display:block;font-weight:700;margin-top:2px">כתובת המייל של הלקוח</label>
<input id="edbPvTo" type="email" inputmode="email" dir="ltr" maxlength="254" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="name@example.com" value="${esc(to)}" style="width:100%;box-sizing:border-box;min-height:48px;font-size:1.05rem;margin-top:4px">
<div id="edbPvSt" class="note" style="margin-top:4px;min-height:1.2em"></div>
<button class="btn w" data-a="edbPvAsk" style="margin-top:6px;min-height:52px"${pBusy?' disabled':''}>שלח ללקוח לאישור${np>1?' ('+np+' דפים)':''}</button>
<small class="note" style="display:block;margin-top:4px">נשלחת תמונה של הדף${thr?', בתשובה למייל של הלקוח':''}. ${it&&it.ua&&thr?'</small><div class="edWarn" style="margin-top:6px">Gmail לא אישר שהמייל באמת נשלח מהכתובת הזו – אישור ממנה לא ידפיס לבד, רק יסומן לבדיקה.</div>':'כשהלקוח עונה "מאשר/ת" – הדף יודפס לבד בתחנה.</small>'}</div>`}
ACT.edbPvAsk=async()=>{if(!S.img||pBusy)return;const inp=document.getElementById('edbPvTo');if(inp){PV.pid=S.pid;PV.to=inp.value}const a=normTo(pvTo());
 if(!a){toast('כתובת המייל לא תקינה – כתבו כתובת אחת, למשל name@example.com');if(inp)inp.focus();return}
 const c=await cliOf(a,true);if(c.auto){pvSend(a);return} // לקוח "לבד" (החלטה 2א) – בלי חלון האישור
 const it=pvIt(),np=S.k==='mx'&&S.mx?S.mx.pages.length:1,thr=!!(it&&it.from===a&&it.src!=='app');
 dlg(`<h3>לשלוח ללקוח לאישור?</h3><p>${np>1?np+' דפים יישלחו':'הדף יישלח'} כתמונה לכתובת:</p><p dir="ltr" style="font-size:1.15rem;font-weight:800;text-align:center;overflow-wrap:anywhere;margin:6px 0">${esc(a)}</p><p class="note">${thr?'בתשובה למייל "'+esc(it.subj||'')+'".':it&&it.from===a?'בהמשך למייל הקודם שנשלח ללקוח.':'כמייל חדש מתיבת המייל של העסק.'} אחרי שהלקוח ישיב "מאשר/ת" – ההדפסה תצא לבד בתחנה.</p><div style="display:flex;gap:8px"><button class="btn w" data-a="edbPvGo">שליחה</button><button class="btn g w" data-a="closeDlg">ביטול</button></div>`)};
ACT.edbPvGo=el=>{if(el)el.disabled=true;closeDlg();pvSend(normTo(pvTo()))};
async function pvSend(a){const id=pvMid(),it=pvIt();if(!a||pBusy||!S.img)return;commit();pBusy=1;redraw();toast('מכין את הטיוטה ללקוח…');const ids=[];
 try{const np=S.k==='mx'&&S.mx?S.mx.pages.length:1,nm=('ממתין לאישור – '+(S.pname||it&&it.subj||'דף אכיל')).slice(0,60);
  for(let p=0;p<np;p++){const P=await dpiTry(dpiPlan(devMem()),async d=>{const r=await build(d,false,S.k==='mx'?p:null);try{blankChk(r.pg,r.cvs);return await pageBlob(Object.assign({},r.pg,{cal:CAL0}),r.cvs,true,d)}finally{r.cvs.forEach(freeCv)}},ULIM);
   const th=await albThumb(P.b),aid=albRid();
   await fsx('/edba?documentId='+aid,{method:'POST',body:JSON.stringify({fields:fldA({nm,k:'cu',by:SY.uid,at:Date.now(),w:pxD(PG.w,P.dpi),h:pxD(PG.h,P.dpi),st:'up'})})});ids.push(aid);
   await stUp(albF(aid,'page.png'),P.b,'image/png');await stUp(albF(aid,'thumb.jpg'),th,'image/jpeg');
   await fsx('/edba/'+aid+'?updateMask.fieldPaths=st&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:fldA({st:'ok'})})})}
  const h=hsh(snap());if(id){try{localStorage.removeItem(pvK(id))}catch(e){}} // הגרסה שנשלחת עכשיו – דיווחים קודמים כבר לא רלוונטיים
  const job=await pvJob(); // שלב ג': מפרט העבודה (בלי – השליחה ממשיכה, ותשובת הלקוח תעבור לנציג)
  const thr=!!(id&&it&&it.from===a),r=thr?await fnCall('secEdbmPv',Object.assign({op:'send',mid:id,alb:ids,h},job?{job}:{})):await fnCall('secEdbmPv',Object.assign({op:'mail',to:a,alb:ids,h,nm:S.pname||''},job?{job}:{}));
  if(thr)it.pv={st:'sent',n:r&&r.n||1,ans:'',why:'',np:ids.length};
  else if(r&&/^m[0-9a-f]{32}$/.test(String(r.mid||''))){S.src='edbm:'+r.mid;PV.to=a;asv();const X=root.EdbMail;if(X&&X.load)X.load().then(()=>redraw()).catch(()=>{})} // העבודה מקושרת לפריט החדש
  PV.c.set(a,{auto:!!(r&&r.auto),t:Date.now()});AL.t=0;toast(r&&r.auto?'נשלח ללקוח לאישור (לקוח מאושר לשליחה לבד)':'נשלח ללקוח לאישור');
  if(r&&r.bask){PV.ask=a;setTimeout(pvAskBiz,400)}} // שלב ג' (החלטה 7): שאלה אחת לעסק, לא לכל לקוח
 catch(e){toast('השליחה ללקוח נכשלה: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}
 finally{pBusy=0;redraw()}}
// אחרי שליחה ראשונה ללקוח (בלחיצה): "לשלוח ללקוח הזה לבד בפעם הבאה?" – התשובה נשמרת בשרת (רק מי ששלח עכשיו יכול לענות)
function pvAskAuto(){const a=PV.ask;if(!a)return;
 dlg(`<h3>לשלוח ללקוח הזה לבד בפעם הבאה?</h3><p dir="ltr" style="font-weight:800;text-align:center;overflow-wrap:anywhere;margin:6px 0">${esc(a)}</p><p>אם תאשרו, מעכשיו ללקוח הזה:</p><ul style="margin:0 0 8px;padding-inline-start:20px"><li>כאן באפליקציה – "שלח ללקוח לאישור" ישלח מיד, בלי חלון האישור.</li><li>הזמנה במייל מהלקוח הזה עם הוראות ברורות – המערכת תכין את הטיוטה ותשלח לו לבד.</li></ul><p class="note">בלי אישור – המערכת רק מכינה טיוטה ומחכה לבדיקה שלכם. מנהל יכול לבטל בכל זמן.</p><div style="display:flex;gap:8px"><button class="btn w" data-a="edbPvAuto" data-v="1">כן, לבד</button><button class="btn g w" data-a="edbPvAuto" data-v="0">לא, תמיד לבדוק</button></div>`)}
ACT.edbPvAuto=async el=>{const a=PV.ask,on=!!(el&&el.dataset.v==='1');PV.ask='';closeDlg();if(!a)return;
 try{await fnCall('secEdbmPv',{op:'auto',to:a,on});PV.c.set(a,{auto:on,t:Date.now()});if(on)toast('מעכשיו – שליחה לבד ללקוח הזה');pvSt()}
 catch(e){if(on)toast('לא נשמר: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}};
// שלב ג' (החלטה 7): אחרי שליחה ראשונה בלחיצה – "לשלוח לבד לכל הלקוחות מעכשיו?" (פעם אחת לעסק; התשובה נשמרת בשרת ונרשמת ביומן, כולל מי)
function pvAskBiz(){const a=PV.ask;if(!a)return;
 dlg(`<h3>לשלוח לבד לכל הלקוחות מעכשיו?</h3><p>אם תאשרו, מעכשיו לכל הלקוחות:</p><ul style="margin:0 0 8px;padding-inline-start:20px"><li>הזמנה במייל עם הוראות ברורות – המערכת תכין את הטיוטה ותשלח ללקוח לבד.</li><li>כשלקוח מבקש שינוי במייל – המערכת תתקן ותשלח לו את התיקון לבד.</li><li>כאן באפליקציה – "שלח ללקוח לאישור" ישלח מיד, בלי חלון האישור.</li></ul><p class="note">בלי אישור – המערכת רק מכינה טיוטות ותיקונים ומחכה לבדיקה ול"שלח" שלכם. מנהל יכול לכבות בכל זמן.</p><div style="display:flex;gap:8px"><button class="btn w" data-a="edbBizAns" data-v="1">כן, לשלוח לבד</button><button class="btn g w" data-a="edbBizAns" data-v="0">לא, תמיד לבדוק</button></div>`)}
ACT.edbBizAns=async el=>{const a=PV.ask,on=!!(el&&el.dataset.v==='1');PV.ask='';closeDlg();if(!a)return;
 try{await fnCall('secEdbmPv',{op:'auto',biz:true,on,to:a});PB.on=on;PB.t=Date.now();PV.c.clear();if(on)toast('מעכשיו – שליחה לבד לכל הלקוחות');pvSt()}
 catch(e){if(on)toast('לא נשמר: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}};
ACT.edbBizOff=()=>{if(!isA())return;dlg(`<h3>לכבות שליחה לבד?</h3><p>מעכשיו טיוטות ותיקונים לכל הלקוחות יחכו לבדיקה ול"שלח" שלכם, ו"שלח ללקוח לאישור" יציג חלון אישור.</p><div style="display:flex;gap:8px"><button class="btn w" data-a="edbBizOff2">כן, לכבות</button><button class="btn g w" data-a="closeDlg">חזרה</button></div>`)};
ACT.edbBizOff2=async el=>{if(el)el.disabled=true;closeDlg();
 try{await fnCall('secEdbmPv',{op:'auto',biz:true,on:false});PB.on=false;PB.t=Date.now();PV.c.clear();toast('שליחה לבד כובתה');pvSt();const X=root.EdbMail;if(X&&X.paint)X.paint('soft')}
 catch(e){toast('הכיבוי נכשל: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}};
// שלב ג': מפרט העבודה לשרת – edbj/{id} {by, at, n} + edb_job/{id}/i{k}: התמונות שבשימוש (הקובץ המקורי מהמכשיר, או PNG של התמונה). במפרט p = 'u<k>'.
// כל תקלה – null (השליחה עצמה ממשיכה)
const jobF=(id,f)=>(typeof bzB==='function'&&bzB()?'b/'+SY.bizId+'/':'')+'edb_job/'+id+'/'+f;
async function pvJob(){try{lay();const used=[...new Set([S.gi].concat(S.ds.map(d=>d&&d.im!=null?d.im:S.gi),...S.ds.map(d=>d&&Array.isArray(d.cg)?d.cg:[])))].filter(i=>S.imgs[i]);if(!used.length||used.length>16)return null;// עד 16 תמונות (חוקים + שרת)
 const map={};used.forEach((i,k)=>{map[i]=k});
 const rec=root.EdbCore.projPack({k:S.k,cu:S.cu,cut:S.cut,ds:S.ds,slots:S.slots,gi:S.gi,imgs:S.imgs.map((m,i)=>map[i]!=null?m:null),mx:S.mx});
 rec.imgs=rec.imgs.map((m,i)=>m&&map[i]!=null?{p:'u'+map[i],w:m.w,h:m.h,cap:m.cap,name:m.name}:null);
 const bl=[];for(const i of used){const m=S.imgs[i];let b=m.blob||null;if(!b&&m.stored&&S.pid){try{b=await dbGet('img',S.pid+'|'+m.id)}catch(e){b=null}}
  if(!b||b.size>25e6||!/^image\/(jpeg|png|webp)$/.test(b.type||''))b=await tb(m.c);if(b.size>25e6)return null;bl.push(b)}
 const jid=albRid();await fsx('/edbj?documentId='+jid,{method:'POST',body:JSON.stringify({fields:fldA({by:SY.uid,at:Date.now(),n:used.length})})});
 for(let k=0;k<bl.length;k++)await stUp(jobF(jid,'i'+k),bl[k],bl[k].type||'image/png');
 return{id:jid,spec:rec}}catch(e){return null}}
/* שלב ג': "פתח" גרסה מהענן (מהכרטיס במייל – edb-mail.js): o = {name, mid, spec (rev.spec), files:[Blob|null] (לפי spec.imgs)} → עבודה חדשה, צעד 2.
   העובד ממשיך מאיפה שהמערכת עצרה; "שלח ללקוח לאישור" שולח גרסה חדשה */
async function fromSpec(o){if(S.busy||!o||!o.spec)return false;closeDlg();if(root.EdbEdit)root.EdbEdit.unmount();
 try{if(S.pid&&S.img){commit();await save()}}catch(e){}resetWork();rbOff();S.busy=1;redraw();
 try{const sp=o.spec,ims=[];
  for(let i=0;i<(sp.imgs||[]).length;i++){const m=sp.imgs[i],b=o.files&&o.files[i];if(!m||!b){ims.push(null);continue}
   try{const im=await loadImg(b);try{const x=mkImg(im,im.naturalWidth,im.naturalHeight,m.name,m.cap||capG(devMem()),b.size<=25e6?b:null);ims.push(x)}finally{im.src=''}}catch(e){ims.push(null)}}
  const st=projUnpack(Object.assign({},sp,{imgs:ims.map(x=>x?{id:x.id,name:x.name,w:x.w,h:x.h,cap:x.cap}:null)}));if(!st||st.gi<0)throw new Error('התמונות לא נפתחו');
  S.imgs=ims;S.gi=st.gi;S.img=ims[st.gi];S.k=st.k;S.cu=st.cu;S.cut=st.cut;S.ds=st.ds;S.slots=st.slots;S.mx=st.mx||null;S.mxp=0;S.L=null;initProj();
  S.src=/^m[0-9a-f]{32}$/.test(String(o.mid||''))?'edbm:'+o.mid:'';S.pname=String(o.name||'').slice(0,60)||S.pname;S.st=2;S.busy=0;
  pvRep(true);redraw();return true}
 catch(e){S.busy=0;toast(e&&e.message||'הגרסה לא נפתחה');redraw();return false}}
// מנהל: ביטול "לבד" ללקוח (באישור)
ACT.edbPvOff=()=>{const a=normTo(pvTo());if(!a||!isA())return;
 dlg(`<h3>לבטל שליחה לבד?</h3><p dir="ltr" style="font-weight:800;text-align:center;overflow-wrap:anywhere;margin:6px 0">${esc(a)}</p><p>מעכשיו כל שליחה ללקוח הזה תהיה עם חלון אישור, והזמנות ממנו במייל יחכו לבדיקה שלכם (בלי שליחה לבד).</p><div style="display:flex;gap:8px"><button class="btn w" data-a="edbPvOff2">כן, לבטל</button><button class="btn g w" data-a="closeDlg">חזרה</button></div>`)};
ACT.edbPvOff2=async el=>{const a=normTo(pvTo());if(el)el.disabled=true;closeDlg();if(!a)return;
 try{await fnCall('secEdbmPv',{op:'auto',to:a,on:false});PV.c.set(a,{auto:false,t:Date.now()});toast('בוטלה השליחה לבד ללקוח הזה');pvSt()}
 catch(e){toast('הביטול נכשל: '+(e&&e.offline?'אין חיבור לאינטרנט':e&&e.message||e))}};
// ביציאה מהמסך – משחררים את התמונה ואת קובץ ה-PDF (זיכרון). בדיקה כל 2 שניות כשיש תמונה
setInterval(()=>{if(S.img&&S.ow&&S.ow!==own()){resetWork();S.rst=0;return} // משתמש / עסק אחר במכשיר – לא שומרים בשמו ולא משאירים בזיכרון
 if(onEdb())return;if(RB)rbOff();if(AL.th.size)albFree();if(S.mb&&!S.busy)mbFree(); // סבב 5: יציאה מהמסך – הפס נעלם, התמונות הממוזערות של האלבום משתחררות
 if(!S.img&&!S.pdf&&!S.alb){S.rst=0;return} // הכניסה הבאה – שוב מצעד 1, עם השאלה על העבודה הקודמת
 commit();save();resetWork();S.rst=0},2000); // יציאה מהמסך: שמירה אוטומטית (הפרמטרים והתמונות נשמרים במכשיר) ואז שחרור הזיכרון; בכניסה הבאה העבודה נפתחת מחדש
try{document.addEventListener('visibilitychange',()=>{if(document.hidden&&S.pid&&S.img){commit();save()}})}catch(e){}
/* 29.11.2026: תמונה או PDF ששותפו לאפליקציה ("שתף" באנדרואיד → "לדף אכיל"): העבודה הנוכחית נשמרת, ופותחים עבודה חדשה עם הקובץ – כמו בחירה מהגלריה / PDF בצעד 1 */
async function shareIn(f){if(!ok()||!f)return false;try{if(S.pid&&S.img){commit();await save()}}catch(e){}resetWork();S.rst=1;/* בלי השאלה "להמשיך את העבודה הקודמת?" */
 try{if(typeof closeDlg==='function')closeDlg()}catch(e){}if(cur().v!=='edb'&&typeof root.go==='function')root.go('edb');
 const el={files:[f],value:'',dataset:{}};if(String(f.type||'')==='application/pdf')await CHG.edbPdf(el);else await CHG.edbImg(el);return true}
root.EdbPrint={sec,shareIn,fromBlobs,fromPlan,fromSpec,bizOf,askBiz:a=>{PV.ask=a;setTimeout(pvAskBiz,400)},szD,S,AL,fromBlob,pdfOpen,blankChk,albGet,pvSoon,pvDraw,send,go,build,pageImg,pageBlob,calGet,setImg,ok,redraw,lay,mark,imgOfD,cgOf,cgSet,cgAdd,cd:curD,ci:()=>imgOfD(curD()),commit,save,hstep,openProj,albLoad};
})(typeof window!=='undefined'?window:globalThis);
