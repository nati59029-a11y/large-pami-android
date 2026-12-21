/* 21.12.2026 – אליאקספרס, סבב 1 שלב A: מסך התשלום של אליאקספרס בתוך האפליקציה (תוסף ShopBrowser, android-plugin/ShopBrowserPlugin.java).
   כל העבודה (חיפוש, בחירה, סל, בקשה) – במסכי האפליקציה. המסך הזה משמש רק לתשלום: נפתח תמיד בכתובת שהאפליקציה מעבירה (דף מוצר / סל / תשלום).
   אין תוסף (דפדפן במחשב / גרסה ישנה) – הודעה בעברית, בלי פתיחה בכרום.
   AexBrowser.open(url,{onOrder}) → {closed,order,seen} או null כשלא נפתח. AexBrowser.logout() – מחיקת עוגיות אליאקספרס ("התנתק").
   כתובות "ההזמנה בוצעה" (ORDER) – נבדקות מול הנתיב בלבד, עזר בלבד, (לא מאומת) – לאמת בטלפון.
   nav/arrive – עותק של כללי הניווט שב-Java (ShopBrowserPlugin.nav/arrive), לבדיקה מול טבלת המקרים firebase/tests/aex-nav-cases.json. */
(function(){
 const HOSTS=['aliexpress.com','aliexpress.us','aliexpress.ru','alipay.com','alipayplus.com']; // כמו ALLOWED ב-Java (הדומיין או תת-דומיין)
 const EXACT=['login.alibaba.com','passport.alibaba.com']; // כמו ALLOWED_EXACT ב-Java (רק הכתובת עצמה)
 const PAY_RE='/(checkout|payment|pay|cashier|confirm)(?=[/._?-]|$)'; // כמו PAY_RE ב-Java: מקטע נתיב שלם (לא /payload, /confirmation)
 const FLOW_MAX_PAGES=8,FLOW_MAX_MS=15*60*1000; // כמו ב-Java: רצף תשלום – עד 8 דפים מחוץ לאליאקספרס ועד 15 דקות
 const ORDER=['pay[-_]?result','pay[-_]?success','payment[-_]?success','order[-_]?detail','trade/order/success'];
 const say=t=>{try{if(typeof toast==='function')toast(t);else alert(t)}catch(e){}};
 const plug=()=>{try{const C=window.Capacitor;if(!C||!(C.isNativePlatform&&C.isNativePlatform()))return null;if(C.isPluginAvailable&&!C.isPluginAvailable('ShopBrowser'))return null;return(C.Plugins&&C.Plugins.ShopBrowser)||null}catch(e){return null}};
 const allowed=h=>{if(!h)return false;h=String(h).toLowerCase();return HOSTS.some(a=>h===a||h.endsWith('.'+a))||EXACT.includes(h)};
 const urlOk=u=>{let x;try{x=new URL(String(u||'').trim())}catch(e){return false}return x.protocol==='https:'&&allowed(x.hostname)};
 const BLOCK=0,KEEP=1,FLOW=2,HOME=3;
 const payPage=(h,p)=>{if(!allowed(h))return false;h=String(h).toLowerCase();if(h==='alipay.com'||h.endsWith('.alipay.com')||h==='alipayplus.com'||h.endsWith('.alipayplus.com'))return true;return p!=null&&new RegExp(PAY_RE,'i').test(p)};
 const nav=(scheme,host,main,gesture,redirect,curHost,curPath,flow)=>{if(String(scheme||'').toLowerCase()!=='https'||!host)return BLOCK;if(!main)return KEEP;if(allowed(host))return HOME;if(payPage(curHost,curPath))return FLOW;if(flow&&curHost!=null&&!allowed(curHost)&&(redirect||!gesture))return FLOW;return BLOCK};
 const flowLive=(flow,pages,started,now)=>!!flow&&pages<=FLOW_MAX_PAGES&&now-started>=0&&now-started<=FLOW_MAX_MS;
 const arrive=(host,prevHost,prevPath,flow)=>{if(!host)return BLOCK;if(allowed(host))return HOME;if(flow||payPage(prevHost,prevPath))return FLOW;return BLOCK};
 let busy=false;
 async function open(url,o){o=o||{};
  if(!urlOk(url)){say('כתובת אליאקספרס לא תקינה');return null}
  const P=plug();if(!P){say('מסך התשלום של אליאקספרס זמין רק באפליקציה המעודכנת בטלפון');return null}
  if(busy)return null;busy=true;let h=null;
  try{if(typeof o.onOrder==='function'&&P.addListener){try{h=await P.addListener('order',ev=>{try{o.onOrder(ev&&ev.url||'')}catch(e){}})}catch(e){h=null}}
   const r=await P.open({url:String(url).trim(),watch:ORDER});return r||{closed:true,order:false,seen:[]}}
  catch(e){const m=String(e&&e.message||e);say(m.includes('busy')?'מסך אליאקספרס כבר פתוח':'פתיחת מסך אליאקספרס נכשלה');return null}
  finally{busy=false;try{if(h&&h.remove)await h.remove()}catch(e){}}}
 async function close(){const P=plug();if(P&&P.close)try{await P.close()}catch(e){}}
 /* ההודעה לפי מה שנמחק בפועל: n – פריטי התחברות שנמצאו, left – מה שנשאר אחרי המחיקה */
 const outMsg=r=>{const n=+(r&&r.n)||0,l=+(r&&r.left)||0;if(l<0)return 'ההתנתקות בוצעה, אבל אי אפשר לוודא שהכול נמחק. פתחו את מסך התשלום ובדקו שאליאקספרס מבקש להתחבר';
  if(l>0)return 'ייתכן שחלק מנתוני ההתחברות לאליאקספרס לא נמחקו ('+l+'). פתחו את מסך התשלום: אם עדיין מחובר – נסו "התנתק" שוב';
  if(n>0)return 'התנתקת מאליאקספרס במכשיר הזה (נמחקו '+n+' פריטי התחברות)';return 'לא נמצאה במכשיר הזה התחברות שמורה לאליאקספרס'};
 async function logout(){const P=plug();if(!P||!P.logout){say('זמין רק באפליקציה המעודכנת בטלפון');return null}
  try{const r=await P.logout();say(outMsg(r));return r||null}catch(e){say('ההתנתקות נכשלה. נסו שוב');return null}}
 window.AexBrowser={open,close,logout,avail:()=>!!plug(),urlOk,allowed,nav,arrive,payPage,flowLive,outMsg,ORDER,HOSTS,EXACT,PAY_RE,R:{BLOCK,KEEP,FLOW,HOME}};
 window.aexOpen=(u,o)=>open(u,o);

 /* כניסה זמנית לבדיקה בטלפון (עד שלב C/H): כרטיס בהגדרות – למנהל בלבד. יוסר כשיחוברו המסכים האמיתיים */
 if(typeof V==='undefined'||typeof V.settings!=='function'||typeof ACT==='undefined')return;
 const T0='https://www.aliexpress.com/p/shoppingcart/index.html'; // סל הקניות (לא מאומת)
 const r0=V.settings;
 V.settings=function(){const r=r0.apply(this,arguments);try{if(r&&typeof r.h==='string'&&typeof isA==='function'&&isA()){
  r.h+=`<div class="sec"><h3>אליאקספרס – בדיקה זמנית</h3></div><div class="card"><label class="f"><span>כתובת לפתיחה (דף מוצר / סל / תשלום)</span><input id="aexTryU" dir="ltr" autocomplete="off" value="${T0}"></label>
  <div class="row" style="gap:8px"><button class="btn grow" data-a="aexTry">פתיחת מסך התשלום</button><button class="btn g grow" data-a="aexOut">התנתק מאליאקספרס</button></div><p class="note">זמני לבדיקה. ההתחברות לאליאקספרס נשמרת בטלפון עד "התנתק".</p></div>`}}catch(e){}return r};
 ACT.aexTry=async el=>{const i=document.getElementById('aexTryU');el.disabled=true;
  try{const r=await open(i?i.value:'',{onOrder:()=>say('זוהה דף "ההזמנה בוצעה"')});if(r&&r.order)say('ההזמנה זוהתה ('+(r.seen||[]).length+' כתובות)')}finally{el.disabled=false}};
 ACT.aexOut=async el=>{el.disabled=true;try{await logout()}finally{el.disabled=false}};
})();
