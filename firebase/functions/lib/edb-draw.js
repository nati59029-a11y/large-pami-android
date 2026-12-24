'use strict';
// דף אכיל (שלב ג', 7.12.2026): ציור משבצת בשרת עם כל מה שהעורך באפליקציה תומך בו – זום, סיבוב חופשי, היפוך, בהירות / ניגודיות / רוויה, שיפור אוטומטי,
// הסרת רקע לפי צבע, כיתובים. הקוד בין BEGIN ל-END הוא עותק זהה של app-source/www/edb-edit.js (cov, shapePath, keyed, freeKey, draw) – בדיקה ב-tests/edbm-fix.unit.test.js.
// הקנבס – Skia (@napi-rs/canvas, כמו הכיתובים ב-edb-mail.js). document – רק createElement('canvas') ל-keyed (עותק התמונה עם השקיפות).
const C = require('./edb-core');
const X = require('./edb-text');
const { DEG } = X;
const document = { createElement: () => require('@napi-rs/canvas').createCanvas(1, 1) };
// ---- BEGIN COPY ----
function cov(I,d,wp,hp,bp){const q=Math.round((+d.rot||0)/90)%2!==0,a=q?I.h:I.w,b=q?I.w:I.h,an=(+d.rot||0)*DEG,co=Math.cos(an),si=Math.sin(an),A=wp/2+(bp||0),B=hp/2+(bp||0);
 const need=(tx,ty)=>{let m=0;for(const sx of [-1,1])for(const sy of [-1,1]){const x=sx*A-tx,y=sy*B-ty,u=x*co+y*si,v=-x*si+y*co;m=Math.max(m,2*Math.abs(u)/I.w,2*Math.abs(v)/I.h)}return m};
 const sc=Math.max(Math.max(wp/a,hp/b)*(+d.z||1),need(0,0)),X=(+d.x||0)*wp,Y=(+d.y||0)*hp;let t=1;
 if(need(X,Y)>sc*(1+1e-9)){let lo=0,hi=1;for(let i=0;i<30;i++){const m=(lo+hi)/2;if(need(X*m,Y*m)<=sc*(1+1e-9))lo=m;else hi=m}t=lo}
 return{sc,tx:X*t,ty:Y*t}}
function shapePath(g,shape,x,y,w,h,grow){g.beginPath();if(shape==='c')g.arc(x+w/2,y+h/2,w/2+grow,0,Math.PI*2);else g.rect(x-grow,y-grow,w+2*grow,h+2*grow)}
// הסרת רקע לפי צבע (d.kc, רגישות d.kt): עותק של התמונה עם שקיפות; מטמון קטן (עד 6 עותקים / 6 מיליון פיקסלים) – התמונה עצמה לא משתנה
const KCH=[];
function keyed(src,kc,kt){const rgb=C.hexRgb(kc);if(!rgb||!src||!src.width)return src;for(let i=0;i<KCH.length;i++){const e=KCH[i];if(e.src===src&&e.kc===kc&&e.kt===kt){KCH.splice(i,1);KCH.push(e);return e.cv}}
 const cv=document.createElement('canvas');cv.width=src.width;cv.height=src.height;const g=cv.getContext('2d');g.drawImage(src,0,0);
 for(let y=0;y<cv.height;y+=256){const h=Math.min(256,cv.height-y),id=g.getImageData(0,y,cv.width,h);C.keyColor(id.data,rgb[0],rgb[1],rgb[2],kt);g.putImageData(id,0,y)}
 KCH.push({src,kc,kt,cv});let tot=0;KCH.forEach(e=>{tot+=e.cv.width*e.cv.height});while(KCH.length>1&&(tot>6e6||KCH.length>6)){const e=KCH.shift();tot-=e.cv.width*e.cv.height;e.cv.width=e.cv.height=0}return cv}
function freeKey(){while(KCH.length){const e=KCH.pop();e.cv.width=e.cv.height=0}}
function draw(g,W,H,o){const d=o.d,I=o.img,wp=o.wMm*o.ppm,hp=o.hMm*o.ppm,SRC=d.kc&&o.src?keyed(o.src,d.kc,+d.kt||25):o.src;
 g.save();g.setTransform(1,0,0,1,0,0);g.fillStyle=d.kc&&d.bg?d.bg:'#fff';g.fillRect(0,0,W,H);
 const CG=o.cg&&Array.isArray(d.cg)&&d.cg.length>1?d.cg:null; // 11.12.2026: קולאז' – o.cg(i) → {img,src} של תמונה i (רק כשהפריסה A4 מלא); בלי – כמו קודם
 if(CG){const B=(o.bl||0)*o.ppm,G=C.cgCells(CG.length,wp+2*B,hp+2*B,C.CG_GAP*o.ppm);g.imageSmoothingQuality='high';
  G.forEach((c,i)=>{const m=o.cg(CG[i]);if(!m||!m.img||!m.src||!(m.img.w>0&&m.img.h>0))return;const x=o.ox-B+c.x,y=o.oy-B+c.y,k=Math.max(c.w/m.img.w,c.h/m.img.h),iw=m.img.w*k,ih=m.img.h*k;
   g.save();g.beginPath();g.rect(x,y,c.w,c.h);g.clip();g.drawImage(m.src,x+(c.w-iw)/2,y+(c.h-ih)/2,iw,ih);g.restore()})}
 else if(I&&SRC){const B=(o.bl||0)*o.ppm,f=cov(I,d,wp,hp,0),sc=f.sc,cx=o.ox+wp/2,cy=o.oy+hp/2;g.imageSmoothingQuality='high';
  // 24.12.2026 (בעל העסק: עיגולים חתוכים בימין): עד קו החיתוך – בדיוק כמו בתצוגה (cov בלי הגלישה). הגלישה – המשך של שפת הצורה עצמה (טבעות, כל אחת מתוחה מהמרכז),
  // ולא מה שיש בתמונה מעבר לקו: שוליים לבנים שהוצאו מהצורה לא חוזרים בהדפסה, והתמונה לא מוקטנת / מוגדלת / זזה
  const put=(kx,ky)=>{g.translate(cx,cy);g.scale(kx,ky);g.translate(f.tx,f.ty);g.rotate((+d.rot||0)*DEG);g.scale(d.fl?-1:1,1);g.drawImage(SRC,-I.w*sc/2,-I.h*sc/2,I.w*sc,I.h*sc);g.setTransform(1,0,0,1,0,0)};
  if(B>0){const n=Math.max(1,Math.min(6,Math.ceil(B/2)));for(let i=n;i>0;i--){const b=B*i/n+(i===n?2:0),b0=B*(i-1)/n-2;g.save();shapePath(g,o.shape,o.ox,o.oy,wp,hp,b);
    if(o.shape==='c'){g.moveTo(cx+wp/2+b0,cy);g.arc(cx,cy,wp/2+b0,0,Math.PI*2)}else g.rect(o.ox-b0,o.oy-b0,wp+2*b0,hp+2*b0);
    g.clip('evenodd');put((wp/2+b)/(wp/2-1),(hp/2+b)/(hp/2-1));g.restore()}
   g.save();shapePath(g,o.shape,o.ox,o.oy,wp,hp,0);g.clip();put(1,1);g.restore()}
  else put(1,1)}
 if(C.adjNeeded(d)){const L=C.luts(I&&I.lv,d.auto,d.br,d.ct);for(let y=0;y<H;y+=256){const h=Math.min(256,H-y),id=g.getImageData(0,y,W,h);C.adjust(id.data,L,d.sat);g.putImageData(id,0,y)}}
 X.all(g,d.tx,o,wp,hp);
 if(d.fr&&C.hexRgb(d.fr)){const lw=Math.max(1,(+d.fw||2)*o.ppm),h2=lw/2;g.lineWidth=lw;g.strokeStyle=d.fr;g.setLineDash([]); // 11.12.2026: מסגרת בתוך קו המתאר של הצורה
  g.beginPath();if(o.shape==='c')g.arc(o.ox+wp/2,o.oy+hp/2,Math.max(0.5,wp/2-h2),0,Math.PI*2);else g.rect(o.ox+h2,o.oy+h2,Math.max(1,wp-lw),Math.max(1,hp-lw));g.stroke()}
 if(o.prev){g.fillStyle='rgba(0,0,0,.62)';g.beginPath();g.rect(0,0,W,H);if(o.shape==='c')g.arc(o.ox+wp/2,o.oy+hp/2,wp/2,0,Math.PI*2,true);else{g.moveTo(o.ox,o.oy);g.lineTo(o.ox,o.oy+hp);g.lineTo(o.ox+wp,o.oy+hp);g.lineTo(o.ox+wp,o.oy);g.closePath()}g.fill('evenodd');
  g.setLineDash([6,4]);g.lineWidth=2;g.strokeStyle='#e7b84d';shapePath(g,o.shape,o.ox,o.oy,wp,hp,0);g.stroke();g.setLineDash([])}
 else if(o.shape==='c'){g.globalCompositeOperation='destination-in';shapePath(g,'c',o.ox,o.oy,wp,hp,(o.bl||0)*o.ppm);g.fill();g.globalCompositeOperation='destination-over';g.fillStyle='#fff';g.fillRect(0,0,W,H);g.globalCompositeOperation='source-over'}
 g.restore()}
// ---- END COPY ----
// רמות לשיפור האוטומטי (lv) – כמו mkImg באפליקציה: מעותק קטן של התמונה (צד ארוך עד 1024). rgba – פיקסלים RGBA של העותק הקטן
const levels = (rgba) => C.levels(rgba);
module.exports = { cov, shapePath, keyed, freeKey, draw, levels };
