/* הדפסת דף אכיל (26.11.2026) – העורך (סבב 2: חלק מצעד 2 "עריכה ופריסה"), וציור משבצת (גם להדפסה ב-300 DPI, edb-print.js).
   תצוגה חיה בצורה המדויקת (עיגול / ריבוע / מלבן) עם החשכה מחוץ לקו החיתוך; גרירה, זום בשתי אצבעות, סיבוב (±90 ומחוון), היפוך;
   "שיפור אוטומטי" (רמות) + בהירות / ניגודיות / רוויה; כיתובים (גופנים מקומיים, גודל, צבע, מסגרת, צל, גרירה, קשת עליונה / תחתונה בעיגול);
   מד איכות לפי DPI אפקטיבי בגודל ההדפסה. התצוגה מציירת מעותק קטן של התמונה (עד 1024) – מהיר בטלפון חלש.
   2.12.2026 (בקשת בעל העסק): התמונה תמיד ממלאת את כל הצורה (cov) – זום מינימלי 1, הזזה מוגבלת, בלי "כל התמונה". */
(function(root){
'use strict';
if(typeof window==='undefined'||typeof ACT==='undefined'||!root.EdbCore||!root.EdbText)return;
const C=root.EdbCore,FONTS=[['Rubik','רוביק'],['IBM Plex Sans Hebrew','IBM Plex'],['Assistant','אסיסטנט']];
const X=root.EdbText,{DEG,tStyle,rim,arcGeo}=X; // ציור הכיתובים – edb-text.js (משותף עם השרת)
const sec=(k,t,b)=>P().sec(k,t,b),P=()=>root.EdbPrint,S=()=>P().S,D=()=>P().cd(); // D = העיצוב של המשבצת הנבחרת (בלי בחירה – של הראשונה, המשותף)
const newT=()=>({s:'מזל טוב',f:'Rubik',b:true,sz:10,col:'#ffffff',ol:'#000000',ow:3,sh:true,x:0.5,y:0.5,arc:''});
/* ---------- ציור משבצת ----------
   o: {d (עיצוב), img ({w,h,lv}), src (קנבס מקור), ox,oy (פיקסלים – פינת קו החיתוך), ppm (פיקסלים למ"מ), wMm,hMm, shape, bl (מ"מ, הדפסה), prev (תצוגה)} */
// 2.12.2026 (בקשת בעל העסק): התמונה תמיד ממלאת את כל הצורה (כולל הגלישה bp) – בלי שטח ריק / צד ישר לבן. זום קטן מדי מוגדל, והזזה רחוקה מדי מוגבלת.
// מחזיר sc (פיקסלים לפיקסל מקור) ו-tx,ty (מרכז התמונה ביחס למרכז הצורה, פיקסלים). עובד גם בסיבוב חופשי (כל 4 פינות התיבה בתוך המלבן המסובב)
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
function quality(d){const L=P().szD?P().szD(d):P().lay(),I=P().imgOfD(d); // 30.11: בטיוטה משולבת – המידה של המשבצות של העיצוב הזה
if(!I||!d)return null;
 if(C.cgOn(P().lay().k,d)){const G=C.cgCells(d.cg.length,L.w,L.h,C.CG_GAP);let v=0;d.cg.forEach((i,j)=>{const M=P().S.imgs[i];if(M&&G[j]){const x=C.dpi(M.w,M.h,G[j].w,G[j].h,1,0);if(x>0&&(!v||x<v))v=x}});if(v)return Object.assign({d:v},C.grade(v))} // 11.12.2026: קולאז' – התמונה החלשה ביותר בגודל התא שלה
 const v=C.dpi(I.w,I.h,L.w,L.h,Math.max(1,+d.z||1),d.rot);return Object.assign({d:v},C.grade(v))}

/* ---------- המסך ---------- */
const E={cv:null,pad:0,ppm:1,raf:0,ptr:new Map(),drag:null,pin:null,ro:null};
const rng=(k,t,min,max,st,v)=>`<label class="f"><span>${t}: <b data-edb-v="${k}">${v}</b></span><input type="range" min="${min}" max="${max}" step="${st}" value="${v}" data-i="edbV" data-k="${k}" style="width:100%;min-height:36px"></label>`;
function html(s){const d=D(),L=P().lay(),sel=s.sel,t=d.tx[sel];
 let h=`<div style="display:flex;justify-content:center"><canvas id="edbCv" style="width:100%;max-width:340px;touch-action:none;border-radius:10px;background:#111;display:block"></canvas></div>
<div style="text-align:center;margin:8px 0" id="edbQ"></div>
${t?`<div class="edR" id="edbTQ" style="margin:0 0 6px;align-items:center;flex-wrap:wrap"><b style="flex:none">שורה ${sel+1}:</b><button class="btn g s" data-a="edbCol" data-v="col"><span style="display:inline-block;width:16px;height:16px;border-radius:4px;border:1px solid #888;vertical-align:middle;background:${esc(t.col)}"></span> צבע</button><button class="btn g s" data-a="edbTSz" data-v="-1" aria-label="הקטנת השורה">A−</button><button class="btn g s" data-a="edbTSz" data-v="1" aria-label="הגדלת השורה">A+</button><button class="btn g s" data-a="edbTEd">✎ עריכה</button></div>`:''}
<p class="note" style="text-align:center;margin:0 0 6px">גוררים עם אצבע, מגדילים בשתי אצבעות. ${d.tx.length?'על כיתוב: לחיצה – בחירה ועריכה, גרירה – הזזה, שתי אצבעות (הראשונה על הכיתוב) – הגדלה, הקטנה וסיבוב של השורה. ':''}${L.n>1&&!(S().selS>=0)?'התמונה תחזור על כל '+L.n+' החלקים.':''}</p>
${!t?`<div class="edR" style="margin:0 0 6px"><button class="btn g s" data-a="edbTAdd">+ כיתוב חדש</button></div>`:''}
${sec('rot','סיבוב, זום והיפוך',`<div class="edR"><button class="btn g s" data-a="edbRot" data-v="-90">⟲ 90°</button><button class="btn g s" data-a="edbRot" data-v="90">⟳ 90°</button><button class="btn g s" data-a="edbFl">היפוך</button></div>
${rng('rot','סיבוב',-180,180,1,d.rot)}${rng('z','זום',1,6,0.01,Math.max(1,+d.z||1).toFixed(2))}
<div class="edR"><button class="btn g s" data-a="edbFit" data-v="cover">מילוי</button><button class="btn g s" data-a="edbFit" data-v="reset">איפוס</button></div>`)}
${sec('adj','בהירות ושיפור'+(d.auto||d.br||d.ct||d.sat?' (פעיל)':''),`<button class="btn ${d.auto?'':'g '}w" data-a="edbAuto">✨ שיפור אוטומטי${d.auto?' – פעיל':''}</button>
${rng('br','בהירות',-100,100,1,d.br)}${rng('ct','ניגודיות',-100,100,1,d.ct)}${rng('sat','רוויה',-100,100,1,d.sat)}`)}
${sec('key','הסרת רקע לפי צבע'+(d.kc?' (פעיל)':''),`<p class="note" style="margin:4px 0 8px">לוחצים על צבע בתמונה, וצבעים דומים הופכים לשקופים (בהדפסה: בלי דיו, כלומר לבן).</p>
<div class="edR"><button class="btn ${E.pick?'':'g '}s" data-a="edbPick">${E.pick?'לחצו על הצבע בתמונה…':'🎯 בחירת צבע בתמונה'}</button>${d.kc?`<span style="flex:none;width:36px;height:36px;border-radius:8px;border:2px solid var(--line);background:${esc(d.kc)}" aria-label="הצבע שנבחר"></span><button class="btn g s" data-a="edbKcOff">ביטול ההסרה</button>`:''}</div>
${d.kc?`<div class="edR" style="align-items:center"><label class="f" style="flex:1"><span>צבע במקום הרקע${d.bg?'':' (עכשיו: בלי דיו – לבן)'}</span><input type="color" data-c="edbBg" value="${esc(d.bg||'#ffffff')}" style="width:100%;min-height:44px"></label>${d.bg?'<button class="btn g s" data-a="edbBgOff">בלי צבע</button>':''}</div>`:''}
${d.kc?rng('kt','רגישות (כמה צבעים דומים יוסרו)',1,80,1,d.kt||25):''}`)}
${sec('fr','מסגרת'+(d.fr?' (פעילה)':''),`<p class="note" style="margin:4px 0 8px">קו צבעוני בתוך קצה הצורה, לפי המידה האמיתית בדף.</p>
<div class="edR" style="align-items:center"><label class="f" style="flex:1"><span>צבע המסגרת${d.fr?'':' (עכשיו: בלי מסגרת)'}</span><input type="color" data-c="edbFr" value="${esc(d.fr||'#d4af37')}" style="width:100%;min-height:44px"></label>${d.fr?'<button class="btn g s" data-a="edbFrOff" style="min-height:44px">בלי מסגרת</button>':''}</div>
${d.fr?rng('fw','עובי המסגרת (מ"מ)',0.5,10,0.5,d.fw||2):''}`)}
${sec('cg','קולאז\' – כמה תמונות בדף'+(Array.isArray(d.cg)&&d.cg.length>1&&L.k==='full'?' (פעיל)':''),cgHtml(d,L))}
${sec('txt','כיתוב'+(d.tx.length?' ('+d.tx.length+(d.tx.length===1?' שורה)':' שורות)'):''),txtHtml(d,L,sel,t))}`;
 return h}
// 11.12.2026 (בעל העסק): קולאז' – כמה תמונות על דף A4 מלא, ברשת שווה (d.cg). הכפתור עובר לבד ל-A4 מלא
function cgHtml(d,L){const n=S().imgs.filter(Boolean).length,on=Array.isArray(d.cg)&&d.cg.length>1,act=on&&L.k==='full',b='min-height:44px;flex:1';
 return `<p class="note" style="margin:4px 0 8px">כמה תמונות על דף A4 מלא אחד, ברשת שווה. כל תמונה ממלאת את המשבצת שלה. עד ${C.CG_MAX} תמונות.</p>
${on&&!act?'<div class="edWarn">הקולאז\' פעיל רק בפריסה "A4 מלא".</div>':''}<div class="edR" style="flex-wrap:wrap">
<label class="btn ${act?'g ':''}s" style="${b};display:flex;align-items:center;justify-content:center">${act?'+ עוד תמונות':'🧩 בחירת תמונות לקולאז\''}<input type="file" accept="image/*" multiple data-c="edbCgAdd" hidden></label>
${on&&!act?`<button class="btn s" data-a="edbCg" style="${b}">חזרה לקולאז' (A4 מלא)</button>`:!on&&n>=2?`<button class="btn g s" data-a="edbCg" style="${b}">קולאז' מ-${n} התמונות שבעבודה</button>`:''}
${on?`<button class="btn g s" data-a="edbCgOff" style="${b}">ביטול הקולאז'</button>`:''}</div>${act?`<p class="note" style="margin:6px 0 0">בקולאז': ${d.cg.length} תמונות</p>`:''}`}
function txtHtml(d,L,sel,t){let h=`<div class="edR"><span></span><button class="btn g s" data-a="edbTAdd" style="flex:none">+ שורה חדשה</button></div>
${d.tx.length?`<div class="edR" style="flex-wrap:wrap;margin-top:8px">${d.tx.map((x,i)=>`<button class="btn s ${i===sel?'':'g'}" data-a="edbTSel" data-v="${i}" style="flex:none;max-width:48%;overflow:hidden">${esc(String(x.s||'').slice(0,14)||'(ריק)')}</button>`).join('')}</div>`:''}`;
 if(t)h+=`<label class="f"><span>הטקסט</span><input id="edbTIn" data-i="edbT" data-k="s" value="${esc(t.s)}" maxlength="60" dir="rtl" enterkeyhint="enter"></label>
<small class="note" style="display:block;margin:-4px 0 6px">Enter – שורה חדשה (כל שורה זזה בנפרד). לצבוע חלק מהטקסט: מסמנים אותו כאן ולוחצים "צבע".</small>
<div class="edR"><label class="f"><span>גופן</span><select data-c="edbTC" data-k="f">${FONTS.map(([v,n])=>`<option value="${esc(v)}"${t.f===v?' selected':''}>${n}</option>`).join('')}</select></label>
<label class="f"><span>עובי</span><select data-c="edbTC" data-k="b"><option value="1"${t.b?' selected':''}>מודגש</option><option value=""${t.b?'':' selected'}>רגיל</option></select></label></div>
${rng('t:sz','גודל (מ"מ)',3,60,0.5,t.sz)}
${rim(t,L.shape)?'':`<div class="edR" style="align-items:flex-end">${rng('t:r','סיבוב (מעלות)',-180,180,1,+t.r||0)}<button class="btn g s" data-a="edbTR0" style="flex:none">ישר</button></div>`}
<div class="edR"><label class="f"><span>צבע</span><button type="button" data-a="edbCol" data-v="col" aria-label="בחירת צבע הטקסט" style="width:100%;min-height:44px;border-radius:10px;border:2px solid var(--line);background:${esc(t.col)}"></button></label><label class="f"><span>צבע מסגרת</span><button type="button" data-a="edbCol" data-v="ol" aria-label="בחירת צבע המסגרת" style="width:100%;min-height:44px;border-radius:10px;border:2px solid var(--line);background:${esc(t.ol)}"></button></label></div>
${t.rs&&t.rs.length?'<button class="btn g s w" data-a="edbRsOff" style="margin-bottom:6px">ביטול הצבעים של החלקים (צבע אחד לכל השורה)</button>':''}
${rng('t:ow','עובי מסגרת',0,10,0.5,t.ow)}
<div class="edR"><label class="row" style="gap:8px;align-items:center;min-height:44px"><input type="checkbox" data-c="edbTC" data-k="sh"${t.sh?' checked':''} style="width:24px;height:24px"> צל</label>
<label class="f"><span>צורה</span><select data-c="edbTC" data-k="arc"><option value="">ישר</option><option value="ft"${t.arc==='ft'?' selected':''}>קשת למעלה ∩</option><option value="fb"${t.arc==='fb'?' selected':''}>קשת למטה ∪</option>${L.shape==='c'?`<option value="top"${t.arc==='top'?' selected':''}>לאורך שפת העיגול – למעלה</option><option value="bot"${t.arc==='bot'?' selected':''}>לאורך שפת העיגול – למטה</option>`:''}</select></label></div>
${t.arc==='ft'||t.arc==='fb'?rng('t:k','כמה עגול',10,100,1,+t.k||50):''}
<button class="btn r s w" data-a="edbTDel">מחיקת הכיתוב</button>`;
 return h}
function mount(){const c=document.getElementById('edbCv');if(!c)return;E.cv=c;const L=P().lay();E.pad=Math.max(L.w,L.h)*0.08;
 const cw=Math.max(200,Math.min(340,c.clientWidth||320)),dpr=Math.min(2,window.devicePixelRatio||1),wMm=L.w+2*E.pad,hMm=L.h+2*E.pad,ch=cw*hMm/wMm;
 c.style.height=ch+'px';c.width=Math.round(cw*dpr);c.height=Math.round(ch*dpr);E.ppm=c.width/wMm;
 if(!c.dataset.on){c.dataset.on='1';c.addEventListener('pointerdown',pd);c.addEventListener('pointermove',pm);['pointerup','pointercancel','pointerleave'].forEach(n=>c.addEventListener(n,pu))}
 paintNow();try{if(document.fonts&&document.fonts.ready)document.fonts.ready.then(soon)}catch(e){}}
function unmount(){E.pick=false;E.cv=null;E.ptr.clear();E.drag=null;E.pin=null}
function paintNow(){const c=E.cv;if(!c||!c.isConnected)return;const L=P().lay(),d=D(),I=P().imgOfD(d);
 draw(c.getContext('2d'),c.width,c.height,{d,img:I,src:I&&I.p,ox:E.pad*E.ppm,oy:E.pad*E.ppm,ppm:E.ppm,wMm:L.w,hMm:L.h,shape:L.shape,prev:1,cg:P().cgOf?P().cgOf(L,d):null});
 const q=quality(d),e=document.getElementById('edbQ');if(e&&q)e.innerHTML=`<span class="edQ ${q.c}"><i></i>איכות הדפסה: ${q.d} DPI – ${q.t}</span>`;
 try{if(P().pvSoon)P().pvSoon()}catch(x){}} // סבב 2: תצוגת הדף מתעדכנת (לכל היותר פעם ב-300ms)
const soon=()=>{try{P().mark()}catch(e){}if(E.raf)return;E.raf=requestAnimationFrame(()=>{E.raf=0;paintNow()})};
// נקודה במסך → פיקסלים של הקנבס
const cp=e=>{const r=E.cv.getBoundingClientRect(),k=E.cv.width/r.width;return{x:(e.clientX-r.left)*k,y:(e.clientY-r.top)*k}};
function hit(p){const d=D(),L=P().lay(),g=E.cv.getContext('2d'),wp=L.w*E.ppm,hp=L.h*E.ppm,o=E.pad*E.ppm;
 for(let i=d.tx.length-1;i>=0;i--){const t=d.tx[i];if(rim(t,L.shape))continue;const px=t.sz*E.ppm;tStyle(g,t,px);const an=-(+t.r||0)*DEG,dx=p.x-(o+t.x*wp),dy=p.y-(o+t.y*hp),x=dx*Math.cos(an)-dy*Math.sin(an),y=dx*Math.sin(an)+dy*Math.cos(an);
  let w=g.measureText(String(t.s||'')).width/2+px*0.3,y0=-px*0.7,y1=px*0.7;
  if(t.arc==='ft'||t.arc==='fb'){const A=arcGeo(g,t,px),sg=A.R*(1-Math.cos(Math.min(A.sw/2,Math.PI)));w=(A.sw/2>=Math.PI/2?A.R:A.R*Math.sin(A.sw/2))+px*0.3;if(t.arc==='ft')y1+=sg;else y0-=sg}
  if(Math.abs(x)<=w&&y>=y0&&y<=y1)return i}return -1}
// דגימת צבע: נקודה בקנבס → נקודה בתמונת המקור (הפוך מהציור: הזזה, סיבוב, היפוך, זום) → ממוצע 5×5 מהעותק הקטן
function sample(p){const d=D(),I=P().imgOfD(d),L=P().lay();if(!I||!I.p||!I.p.width)return null;const wp=L.w*E.ppm,hp=L.h*E.ppm,o=E.pad*E.ppm,f=cov(I,d,wp,hp,0),sc=f.sc,
 dx=p.x-(o+wp/2+f.tx),dy=p.y-(o+hp/2+f.ty),an=-(+d.rot||0)*DEG;let ux=dx*Math.cos(an)-dy*Math.sin(an);const uy=dx*Math.sin(an)+dy*Math.cos(an);if(d.fl)ux=-ux;
 const ix=ux/sc+I.w/2,iy=uy/sc+I.h/2;if(ix<0||iy<0||ix>=I.w||iy>=I.h)return null;const pc=I.p,x=Math.floor(ix*pc.width/I.w),y=Math.floor(iy*pc.height/I.h),x0=Math.max(0,x-2),y0=Math.max(0,y-2),w=Math.min(pc.width-x0,5),h=Math.min(pc.height-y0,5);
 const v=pc.getContext('2d').getImageData(x0,y0,w,h).data;let r=0,g=0,bl=0,n=0;for(let i=0;i<v.length;i+=4){r+=v[i];g+=v[i+1];bl+=v[i+2];n++}if(!n)return null;const h2=c=>('0'+Math.round(c/n).toString(16)).slice(-2);return '#'+h2(r)+h2(g)+h2(bl)}
function pd(e){if(!E.cv)return;
 if(E.pick){E.pick=false;const c=sample(cp(e)),d=D();if(c){d.kc=c;d.kt=+d.kt||25;toast('הצבע נבחר – אפשר לשנות רגישות')}else toast('לחצו על נקודה בתוך התמונה');P().redraw();return}try{E.cv.setPointerCapture(e.pointerId)}catch(x){}E.ptr.set(e.pointerId,cp(e));
 if(E.ptr.size===1){const p=cp(e),i=hit(p);E.drag={p,t:i};if(i>=0&&S().sel!==i){S().sel=i;E.sr=null;E.re=1}}
 else if(E.ptr.size===2){const [a,b]=[...E.ptr.values()],ti=E.drag&&E.drag.t>=0&&D().tx[E.drag.t]?E.drag.t:-1;E.pin={d0:Math.hypot(a.x-b.x,a.y-b.y)||1,z0:Math.max(1,+D().z||1),t:ti,s0:ti>=0?+D().tx[ti].sz||10:0,a0:Math.atan2(b.y-a.y,b.x-a.x),r0:ti>=0?+D().tx[ti].r||0:0};E.drag=null}}
function pm(e){if(!E.cv||!E.ptr.has(e.pointerId))return;const p=cp(e);E.ptr.set(e.pointerId,p);const d=D(),L=P().lay(),wp=L.w*E.ppm,hp=L.h*E.ppm;
 if(E.pin&&E.ptr.size>=2&&E.pin.t>=0){const [a,b]=[...E.ptr.values()],t=d.tx[E.pin.t];if(t){t.sz=Math.round(Math.min(60,Math.max(3,E.pin.s0*Math.hypot(a.x-b.x,a.y-b.y)/E.pin.d0))*2)/2;
  let r=E.pin.r0+(Math.atan2(b.y-a.y,b.x-a.x)-E.pin.a0)/DEG;r=((r+180)%360+360)%360-180;const sn=Math.round(r/45)*45;if(Math.abs(r-sn)<4)r=sn;r=Math.round(r);if(r===-180)r=180;t.r=r;szSync(t)}soon();return}
 if(E.pin&&E.ptr.size>=2){const [a,b]=[...E.ptr.values()];d.z=Math.min(6,Math.max(1,E.pin.z0*Math.hypot(a.x-b.x,a.y-b.y)/E.pin.d0));sync();soon();return}
 if(!E.drag)return;const dx=p.x-E.drag.p.x,dy=p.y-E.drag.p.y;E.drag.p=p;
 if(E.drag.t>=0){const t=d.tx[E.drag.t];if(t){t.x=Math.min(1.1,Math.max(-0.1,t.x+dx/wp));t.y=Math.min(1.1,Math.max(-0.1,t.y+dy/hp))}}else{d.x+=dx/wp;d.y+=dy/hp;const I=P().imgOfD(d);if(I&&I.w&&I.h){const f=cov(I,d,wp,hp,0);d.x=f.tx/wp;d.y=f.ty/hp}}soon()}
function pu(e){E.ptr.delete(e.pointerId);if(E.ptr.size<2)E.pin=null;if(!E.ptr.size){E.drag=null;if(E.re){E.re=0;P().redraw()}}}
// עדכון ערכי המחוונים בלי לבנות את המסך מחדש
function sync(){const d=D();document.querySelectorAll('#edbW [data-k="z"]').forEach(i=>{i.value=d.z});const b=document.querySelector('[data-edb-v="z"]');if(b)b.textContent=(+d.z).toFixed(2);
 const r=document.querySelector('#edbW [data-k="rot"]');if(r)r.value=d.rot;const rb=document.querySelector('[data-edb-v="rot"]');if(rb)rb.textContent=d.rot}
INP.edbV=el=>{const k=el.dataset.k,v=+el.value,d=D();if(k.startsWith('t:')){const t=d.tx[S().sel];if(t)t[k.slice(2)]=v}else d[k]=v;const b=document.querySelector(`[data-edb-v="${k}"]`);if(b)b.textContent=k==='z'?v.toFixed(2):v;soon()};
INP.edbT=el=>{const t=D().tx[S().sel];if(!t)return;const v=String(el.value).slice(0,60);if(el.dataset.k==='s'){t.rs=rsEdit(t.rs,String(t.s||''),v);E.sr=null}t[el.dataset.k]=v;soon()};
// טווחי הצבע אחרי עריכה: קידומת וסיומת משותפות נשארות במקום, מה שנמחק יוצא מהטווח, מה שנוסף בתוך טווח – באותו צבע
function rsEdit(rs,a,b){if(!rs||!rs.length)return rs||[];let p=0;while(p<a.length&&p<b.length&&a[p]===b[p])p++;let q=0;while(q<a.length-p&&q<b.length-p&&a[a.length-1-q]===b[b.length-1-q])q++;
 const e=a.length-q,dl=b.length-a.length,mv=i=>i<=p?i:i>=e?i+dl:p;return rs.map(r=>({a:mv(r.a),b:r.b>p&&r.b>=e?r.b+dl:r.b>p&&r.a<p?b.length-q:mv(r.b),c:r.c})).filter(r=>r.a<r.b)}
const szSync=t=>{for(const k of ['sz','r']){const v=k==='r'?(+t.r||0):t.sz,i=document.querySelector('#edbW [data-k="t:'+k+'"]');if(i)i.value=v;const b=document.querySelector('[data-edb-v="t:'+k+'"]');if(b)b.textContent=v}};
CHG.edbTC=el=>{const t=D().tx[S().sel];if(!t)return;const k=el.dataset.k;t[k]=k==='sh'?!!el.checked:k==='b'?!!el.value:el.value;if(k==='arc'){if((t.arc==='ft'||t.arc==='fb')&&!t.k)t.k=50;P().redraw()}else soon()};
ACT.edbTR0=()=>{const t=D().tx[S().sel];if(!t)return;t.r=0;szSync(t);soon()};
ACT.edbRot=el=>{const d=D();let r=Math.round((+d.rot||0)+(+el.dataset.v));r=((r+180)%360+360)%360-180;d.rot=r;sync();soon()};
ACT.edbPick=()=>{E.pick=!E.pick;P().redraw()};
ACT.edbKcOff=()=>{const d=D();delete d.kc;delete d.kt;delete d.bg;E.pick=false;P().redraw()};
// 11.12.2026: צבע במקום הרקע שהוסר (d.bg; רק עם הסרת רקע). בלי – לבן (בלי דיו), כמו קודם
CHG.edbBg=el=>{const d=D(),v=String(el.value||'').toLowerCase();if(!d.kc||!/^#[0-9a-f]{6}$/.test(v))return;d.bg=v;P().redraw()};
ACT.edbBgOff=()=>{const d=D();delete d.bg;P().redraw()};
// 11.12.2026: מסגרת סביב הצורה (d.fr צבע, d.fw עובי במ"מ); בלי d.fr – אין מסגרת
CHG.edbFr=el=>{const d=D(),v=String(el.value||'').toLowerCase();if(!/^#[0-9a-f]{6}$/.test(v))return;d.fr=v;if(!d.fw)d.fw=2;P().redraw()};
ACT.edbFrOff=()=>{const d=D();delete d.fr;delete d.fw;P().redraw()};
// 11.12.2026: קולאז' (d.cg) – מכל התמונות שבעבודה / מתמונות חדשות מהמכשיר; ביטול – חזרה לתמונה אחת (הראשונה בקולאז')
ACT.edbCg=()=>{const d=D(),sv=S(),all=[sv.gi].concat(sv.imgs.map((m,i)=>m?i:-1)).filter(i=>i>=0&&sv.imgs[i]);P().cgSet(Array.isArray(d.cg)&&d.cg.length>1?d.cg:all)};
CHG.edbCgAdd=el=>{const f=el.files?Array.from(el.files):[];el.value='';if(f.length)P().cgAdd(f)};
ACT.edbCgOff=()=>{const d=D();delete d.cg;P().redraw()};
ACT.edbFl=()=>{const d=D();d.fl=!d.fl;soon()};
ACT.edbFit=el=>{const d=D(),v=el.dataset.v,I=P().imgOfD(d),L=P().lay();if(v==='reset'){Object.assign(d,{x:0,y:0,z:1,rot:0,fl:false})}else{d.x=0;d.y=0;
 if(v==='cover')d.z=1;else if(I){const q=Math.round(d.rot/90)%2!==0,a=q?I.h:I.w,b=q?I.w:I.h;d.z=Math.max(0.3,Math.min(L.w/a,L.h/b)/Math.max(L.w/a,L.h/b))}}sync();soon()};
ACT.edbAuto=()=>{const d=D();d.auto=!d.auto;P().redraw()};
ACT.edbTAdd=()=>{const d=D(),L=P().lay();if(d.tx.length>=C.TXMAX){toast('עד '+C.TXMAX+' שורות');return}const t=newT();t.sz=Math.max(4,Math.min(30,Math.round(L.h*0.12)));t.y=d.tx.length?Math.min(0.85,0.3+d.tx.length*0.2):0.5;d.tx.push(t);S().sel=d.tx.length-1;S().op.txt=true;P().redraw()};
ACT.edbTSel=el=>{S().sel=+el.dataset.v;E.sr=null;P().redraw()};
ACT.edbTSz=el=>{const t=D().tx[S().sel];if(!t)return;t.sz=Math.round(Math.min(60,Math.max(3,(+t.sz||10)*(+el.dataset.v>0?1.12:1/1.12)))*2)/2;szSync(t);soon()};
ACT.edbTEd=()=>{if(!S().op.txt){S().op.txt=true;P().redraw();setTimeout(ACT.edbTEd,60);return}const i=document.getElementById('edbTIn');if(!i)return;i.scrollIntoView({block:'center',behavior:'smooth'});try{i.focus({preventScroll:true})}catch(e){i.focus()}};
ACT.edbRsOff=()=>{const t=D().tx[S().sel];if(!t)return;t.rs=[];E.sr=null;P().redraw()};
// Enter בשדה הטקסט: מה שאחרי הסמן עובר לשורה חדשה מתחת (שורה נפרדת שזזה לבד)
if(!E.kd){E.kd=1;document.addEventListener('keydown',e=>{const el=e.target;if(e.key!=='Enter'||!el||el.id!=='edbTIn')return;e.preventDefault();const d=D(),i=S().sel,t=d.tx[i];if(!t)return;
 if(d.tx.length>=C.TXMAX){toast('עד '+C.TXMAX+' שורות');return}const v=String(el.value),c=el.selectionStart==null?v.length:el.selectionStart,a=v.slice(0,c),b=v.slice(c).trim()||'',L=P().lay();
 const n=Object.assign(JSON.parse(JSON.stringify(t)),{s:b,rs:(t.rs||[]).map(r=>({a:r.a-c,b:r.b-c,c:r.c})).map(r=>({a:Math.max(0,r.a),b:Math.min(b.length,r.b),c:r.c})).filter(r=>r.a<r.b)});
 t.rs=(t.rs||[]).map(r=>({a:r.a,b:Math.min(r.b,a.length),c:r.c})).filter(r=>r.a<r.b);t.s=a;n.y=Math.min(1.05,(+t.y||0.5)+(+t.sz||10)*1.25/(L.h||100));d.tx.splice(i+1,0,n);S().sel=i+1;E.sr=null;P().redraw();
 setTimeout(()=>{const x=document.getElementById('edbTIn');if(x){try{x.focus({preventScroll:true});x.setSelectionRange(0,0)}catch(err){}}},50)});
 // הסימון בשדה הטקסט (לצביעת חלק) – נשמר גם אחרי שהשדה מאבד את המיקוד בלחיצה על "צבע"
 document.addEventListener('selectionchange',()=>{const el=document.activeElement;if(el&&el.id==='edbTIn')E.sr={i:S().sel,a:el.selectionStart|0,b:el.selectionEnd|0}})}
/* ---------- בחירת צבע (7.12.2026): חלון משלנו במקום חלון הצבע של אנדרואיד, שהצבע שהציג לא התאים לצבע שנבחר בפועל ---------- */
const PAL=['#ffffff','#000000','#7f7f7f','#c0c0c0','#e0483e','#b31b1b','#ff7a00','#ffd400','#d4af37','#b8860b','#2fae5b','#0b6e2e','#20b2aa','#1e90ff','#0b3d91','#8a2be2','#ff69b4','#ff1493','#8b4513','#f5deb3','#ffe4e1','#e6f7ff','#fff8dc','#4b0082'];
const hsl2hex=(h,s,l)=>{s/=100;l/=100;const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l),f=n=>l-a*Math.max(-1,Math.min(k(n)-3,9-k(n),1));return '#'+[f(0),f(8),f(4)].map(x=>('0'+Math.round(x*255).toString(16)).slice(-2)).join('')};
function hex2hsl(hx){const v=C.hexRgb(hx)||[0,0,0],[r,g,b]=v.map(x=>x/255),mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2,dd=mx-mn;let h=0,s=0;
 if(dd){s=dd/(1-Math.abs(2*l-1));h=mx===r?((g-b)/dd)%6:mx===g?(b-r)/dd+2:(r-g)/dd+4;h=(h*60+360)%360}return[Math.round(h),Math.round(s*100),Math.round(l*100)]}
const colPart=()=>{const t=D().tx[S().sel],r=E.sr;if(!t||!r||r.i!==S().sel)return null;const a=Math.min(r.a,r.b),b=Math.max(r.a,r.b),n=String(t.s||'').length;return b>a&&!(a===0&&b>=n)?{a,b:Math.min(b,n)}:null};
function colHtml(){const c=E.cd.c,[h,sa,l]=hex2hsl(c),pt=E.cd.k==='col'?colPart():null,t=D().tx[S().sel],sl=(k,t2,mx,v,bg)=>`<label class="f"><span>${t2}</span><input type="range" dir="ltr" min="0" max="${mx}" value="${v}" data-i="edbColS" data-k="${k}" style="width:100%;height:30px;-webkit-appearance:none;appearance:none;background:${bg};border-radius:15px;border:1px solid #888;margin:4px 0"></label>`;
 return `<h3>${E.cd.k==='ol'?'צבע המסגרת':'צבע הטקסט'}</h3>${pt?`<p class="note">הצבע יחול על החלק המסומן: <b>"${esc(String(t.s).slice(pt.a,pt.b))}"</b></p>`:''}
<div style="display:grid;grid-template-columns:repeat(6,1fr);gap:8px">${PAL.map(x=>`<button type="button" data-a="edbColP" data-v="${x}" aria-label="${x}" style="aspect-ratio:1;min-height:40px;border-radius:10px;border:${x===c?'4px solid var(--acc)':'2px solid #888'};background:${x}"></button>`).join('')}</div>
<div id="edbColSl" style="margin-top:10px">${sl('h','גוון',360,h,'linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)')}${sl('s','רוויה',100,sa,`linear-gradient(to right,${hsl2hex(h,0,l)},${hsl2hex(h,100,l)})`)}${sl('l','בהירות',100,l,`linear-gradient(to right,#000,${hsl2hex(h,sa,50)},#fff)`)}</div>
<div style="display:flex;align-items:center;gap:10px;margin:10px 0"><span id="edbColPv" style="width:56px;height:56px;border-radius:12px;border:2px solid #888;background:${c};flex:none"></span><b>הצבע שנבחר</b></div>
<div style="display:flex;flex-direction:column;gap:8px">${pt?`<button class="btn w" data-a="edbColOk" data-v="part">החלה על החלק המסומן</button><button class="btn g w" data-a="edbColOk" data-v="all">החלה על כל השורה</button>`:`<button class="btn w" data-a="edbColOk" data-v="all">החלה</button>`}<button class="btn g w" data-a="closeDlg">ביטול</button></div>`}
ACT.edbCol=el=>{const t=D().tx[S().sel];if(!t)return;const k=el.dataset.v==='ol'?'ol':'col',pt=k==='col'?colPart():null,r0=pt&&(t.rs||[]).filter(r=>r.a<=pt.a&&r.b>=pt.b).pop();E.cd={k,c:k==='ol'?t.ol:r0?r0.c:t.col};dlg(`<div id="edbColD">${colHtml()}</div>`)};
const colRe=()=>{const e=document.getElementById('edbColD');if(e)e.innerHTML=colHtml()};
ACT.edbColP=el=>{if(!E.cd)return;E.cd.c=el.dataset.v;colRe()};
INP.edbColS=el=>{if(!E.cd)return;const q=k=>{const i=document.querySelector('#edbColSl [data-k="'+k+'"]');return i?+i.value:0};E.cd.c=hsl2hex(q('h'),q('s'),q('l'));const pv=document.getElementById('edbColPv');if(pv)pv.style.background=E.cd.c};
CHG.edbColS=()=>colRe(); // בסוף הגרירה – עדכון הרקע של המחוונים
ACT.edbColOk=el=>{const t=D().tx[S().sel],cd=E.cd;if(!t||!cd)return;const c=cd.c;
 if(cd.k==='ol')t.ol=c;else if(el.dataset.v==='part'&&colPart()){const p=colPart(),o=[];(t.rs||[]).forEach(r=>{if(r.b<=p.a||r.a>=p.b)o.push(r);else{if(r.a<p.a)o.push({a:r.a,b:p.a,c:r.c});if(r.b>p.b)o.push({a:p.b,b:r.b,c:r.c})}});o.push({a:p.a,b:p.b,c});t.rs=o.slice(-40)}
 else{t.col=c;t.rs=[]}E.cd=null;closeDlg();P().redraw()};
ACT.edbTDel=()=>{const d=D(),i=S().sel;if(i>=0&&i<d.tx.length){d.tx.splice(i,1);S().sel=d.tx.length?d.tx.length-1:-1;P().redraw()}};
root.EdbEdit={draw,html,mount,unmount,quality,newT,E,freeKey,keyed};
})(window);
