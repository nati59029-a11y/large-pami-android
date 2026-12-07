/* דף אכיל (7.12.2026) – ציור כיתובים על משבצת: קובץ משותף אחד לאפליקציה (edb-edit.js) ולשרת (firebase/functions/lib/edb-text.js – עותק זהה, בדיקה ב-edb-text.unit.test.js).
   טהור: רק API של canvas (CanvasRenderingContext2D בדפדפן, @napi-rs/canvas בשרת), בלי DOM. o: {ox,oy (פינת קו החיתוך, פיקסלים), ppm (פיקסלים למ"מ), shape}.
   שדות הכיתוב – normT ב-edb-print.js. הקוד הועבר כמו שהוא מ-edb-edit.js (בלי שינוי התנהגות). */
(function(root){
'use strict';
const FB=',Arial,sans-serif',DEG=Math.PI/180;
// סדר תצוגה לכיתוב על קשת (אות אחרי אות, משמאל לימין): עברית הפוכה, רצפים של ספרות / אותיות לטיניות נשארים בסדרם
function visual(s){s=String(s||'');if(!/[֐-׿]/.test(s))return[...s];const seg=s.match(/[A-Za-z0-9.,:%₪$+\-/]+|[^A-Za-z0-9.,:%₪$+\-/]/g)||[];return seg.reverse().flatMap(x=>x.length>1?[...x]:[x])}
function tStyle(g,t,px){g.font=`${t.b?700:400} ${px}px "${t.f||'Rubik'}"${FB}`;g.lineJoin='round';g.textBaseline='middle';g.textAlign='center'}
// m: 0 – מסגרת ומילוי (כמו קודם), 1 – רק מסגרת (עם הצל), 2 – רק מילוי. col – צבע המילוי (חלק מהטקסט)
function paint(g,t,s,x,y,px,m,col){g.save();const sh=()=>{if(t.sh){g.shadowColor='rgba(0,0,0,.55)';g.shadowBlur=px*0.15;g.shadowOffsetX=g.shadowOffsetY=px*0.05}};
 if(m!==2)sh();if(m!==2&&+t.ow>0){g.lineWidth=px*0.04*t.ow;g.strokeStyle=t.ol||'#000';g.strokeText(s,x,y);g.shadowColor='transparent'}
 if(m!==1){if(m===2&&!(+t.ow>0))sh();g.fillStyle=col||t.col||'#fff';g.fillText(s,x,y)}g.restore()}
// 7.12.2026: הטקסט מחולק לקטעים לפי הצבע (t.rs), בסדר הכתיבה. עברית – מימין לשמאל; בלי עברית – משמאל לימין
function runs(t){const s=String(t.s||''),cs=[...Array(s.length)].map(()=>'');(t.rs||[]).forEach(r=>{for(let i=Math.max(0,r.a);i<Math.min(s.length,r.b);i++)cs[i]=r.c});
 const o=[];for(let i=0;i<s.length;i++){const l=o[o.length-1];if(l&&l.c===cs[i])l.s+=s[i];else o.push({s:s[i],c:cs[i]})}return o}
function paintRuns(g,t,cx,y,px){const R=runs(t),he=/[\u0590-\u05ff]/.test(String(t.s||'')),ws=R.map(r=>g.measureText(r.s).width),tot=ws.reduce((a,b)=>a+b,0);
 g.textAlign=he?'right':'left';g.direction=he?'rtl':'ltr';for(const m of [1,2]){let x=he?cx+tot/2:cx-tot/2;R.forEach((r,i)=>{paint(g,t,r.s,x,y,px,m,r.c||t.col);x+=he?-ws[i]:ws[i]})}}
function text(g,t,o,wp,hp){if(!t||!String(t.s||'').trim())return;const px=(+t.sz||10)*o.ppm;tStyle(g,t,px);
 if(rim(t,o.shape)){const cx=o.ox+wp/2,cy=o.oy+hp/2,R=wp/2-o.ppm*1.5-px*0.55;if(R<=px*0.5)return;g.direction='ltr';
  const ch=visual(t.s),ws=ch.map(c=>g.measureText(c).width),tot=ws.reduce((a,b)=>a+b,0)/R,top=t.arc!=='bot';let acc=0;
  ch.forEach((c,i)=>{const m=(acc+ws[i]/2)/R;acc+=ws[i];const a=top?-Math.PI/2-tot/2+m:Math.PI/2+tot/2-m;g.save();g.translate(cx+R*Math.cos(a),cy+R*Math.sin(a));g.rotate(top?a+Math.PI/2:a-Math.PI/2);paint(g,t,c,0,0,px);g.restore()});return}
 // 7.12.2026: סיבוב השורה (t.r) סביב המרכז שלה, וקשת חופשית (ft / fb) בכל צורה
 g.save();g.translate(o.ox+t.x*wp,o.oy+t.y*hp);if(+t.r)g.rotate(t.r*DEG);
 try{if(t.arc==='ft'||t.arc==='fb')arcFree(g,t,px);else if(t.rs&&t.rs.length)paintRuns(g,t,0,0,px);else{g.direction='rtl';paint(g,t,String(t.s),0,0,px)}}finally{g.restore()}}
// קשת לאורך שפת העיגול (כמו קודם) – רק בעיגול
const rim=(t,sh)=>(t.arc==='top'||t.arc==='bot')&&sh==='c';
// קשת חופשית: המרכז של הטקסט ב-(0,0) (ראש הקשת); sw – זווית הקשת (k: 10–100 → עד 300°)
const arcGeo=(g,t,px)=>{const ch=visual(t.s),ws=ch.map(c=>g.measureText(c).width),tot=ws.reduce((a,b)=>a+b,0)||1,sw=Math.max(0.15,(+t.k||50)/100*Math.PI*5/3),R=tot/sw;return{ch,ws,tot,sw,R}};
function arcFree(g,t,px){const{ch,ws,sw,R}=arcGeo(g,t,px),top=t.arc!=='fb',cy=top?R:-R;g.direction='ltr';let acc=0;
 ch.forEach((c,i)=>{const m=(acc+ws[i]/2)/R;acc+=ws[i];const a=top?-Math.PI/2-sw/2+m:Math.PI/2+sw/2-m;g.save();g.translate(R*Math.cos(a),cy+R*Math.sin(a));g.rotate(top?a+Math.PI/2:a-Math.PI/2);paint(g,t,c,0,0,px);g.restore()})}
// כל הכיתובים של עיצוב (d.tx), לפי הסדר; כיתוב שנכשל לא עוצר את האחרים (כמו קודם ב-draw)
function all(g,tx,o,wp,hp){(tx||[]).forEach(t=>{try{text(g,t,o,wp,hp)}catch(e){}})}
const API={FB,DEG,visual,tStyle,paint,runs,paintRuns,text,rim,arcGeo,arcFree,all};
root.EdbText=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window!=='undefined'?window:globalThis);
