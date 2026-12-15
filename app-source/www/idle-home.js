/* 29.11.2026 (בקשת בעל העסק): אחרי חצי שעה בלי שימוש – חזרה למסך הבית.
   חל בטלפון ובמחשב: גם כשהאפליקציה פתוחה ולא נוגעים בה, וגם כשחוזרים אליה (מהרקע או בפתיחה מחדש) אחרי חצי שעה ומעלה.
   "שימוש" = נגיעה, לחיצה, הקלדה, גלילה או תזוזת עכבר. זמן השימוש האחרון נשמר במכשיר (lp-last-act) כדי לזכור אותו גם אחרי סגירה.
   החזרה סוגרת חלון פתוח, טופס פתוח ומסך הסריקה. משתמש לא מחובר – אין שינוי.
   לא חוזרים לבית (החלטת בעל העסק 29.11.2026): במסך הקופה, וכשיש טופס פתוח שהוקלד בו משהו שעוד לא נשמר.
   16.12.2026: וגם לא במחשב קופה נעול (pos-lock.js – שם מותרים רק הקופה, השעון והמשמרת). */
(function(){
const K='lp-last-act',MS=30*60*1000;let last=Date.now(),wr=0;
const rd=()=>{try{const v=+localStorage.getItem(K);return isFinite(v)&&v>0?v:0}catch(e){return 0}};
const wrt=n=>{wr=n;try{localStorage.setItem(K,String(n))}catch(e){}};
const mark=()=>{const n=Date.now();last=n;if(n-wr>15000)wrt(n)};
const inApp=()=>{try{return(typeof isA==='function'&&isA())||(typeof isW==='function'&&isW())}catch(e){return false}};
const atHome=()=>{try{const v=cur().v;return NAV.length===1&&(v==='home'||(v==='wk'&&WS==='home'))&&!A&&!US&&!$('#dlg').open&&$('#sheet').hidden}catch(e){return false}};
/* שדות שהוקלד בהם בתוך טופס, חלון, גיליון או מסך הסריקה. שדה שנעלם מהמסך (נשמר / נסגר) או שהתרוקן – לא נחשב */
let TY=[];
const inForm=el=>!!(el&&el.closest&&el.closest('form,#sheet,#dlg,#uspane'));
const typed=el=>{if(!el||!el.isConnected)return false;if(el.isContentEditable)return!!String(el.textContent||'').trim();const t=String(el.type||'').toLowerCase();if(/^(checkbox|radio|button|submit|hidden|file|range|color)$/.test(t))return false;return!!String(el.value||'').trim()};
document.addEventListener('input',e=>{const el=e.target;if(inForm(el)&&!TY.includes(el))TY.push(el)},true);
const dirty=()=>{TY=TY.filter(el=>el.isConnected);return TY.some(el=>inForm(el)&&typed(el))};
const onPos=()=>{try{return cur().v==='pos'||document.body.classList.contains('pos-on')}catch(e){return false}};
/* 16.12.2026: מחשב קופה נעול (pos-lock.js) – אין חזרה לבית בכלל */
const locked=()=>{try{return!!(window.PosLock&&PosLock.on())}catch(e){return false}};
function home(){if(!inApp()||onPos()||locked()||atHome()||dirty())return;
 try{closeDlg()}catch(e){}
 try{if(US)usReset()}catch(e){}
 try{if(A||!$('#sheet').hidden)sheetClose()}catch(e){}
 try{if(isW()){WS='home';NAV=[{v:'wk'}]}else NAV=[{v:'home'}];P.open=false;render(0)}catch(e){}}
function check(){const n=Date.now(),l=Math.max(last,rd());if(n-l>=MS){home();last=n;wrt(n)}}
['pointerdown','keydown','wheel','touchstart','mousemove'].forEach(t=>document.addEventListener(t,mark,{capture:true,passive:true}));
document.addEventListener('scroll',mark,{capture:true,passive:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden)wrt(last);else check()});
window.addEventListener('pageshow',check);
/* פתיחה מחדש: בודקים מול הזמן השמור, אחרי שהכניסה למערכת הסתיימה */
{const l0=rd();if(l0&&Date.now()-l0>=MS){let i=0;const t=setInterval(()=>{if(inApp()||++i>30){clearInterval(t);home();mark()}},1000)}else mark()}
setInterval(check,30000);
})();
