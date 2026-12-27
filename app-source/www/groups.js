/* קבוצות התכתבות (17.11.2026, סבב 3, חבילה ב'). נטען אחרי index.html. הכול מאחורי bzF('groups'); בלי הקובץ הזה האפליקציה נשארת כמו קודם.
   נתונים (חוזה): grp/{gid} {name,mem[],ao,md,by,t,last{txt,byN,t,k}}, grp/{gid}/m/{mid} {by,byN,t,k:t|img|vid,txt,vp,vs,vb},
   תמונה grp/{gid}/m/{mid}/p/1 {img,t,uid} (אותה דחיסה ואותו דפוס כמו תמונות בבקשות), מצב קריאה grp/{gid}/r/{uid} {t,d,u,n,mu}: t=נקרא עד, d=התקבל עד, u=זמן כתיבה, n=תחילית מייל, mu רק false (השתקה בוטלה). נוכחות pres/{uid} {on,t,n,e}.
   סרטון: Storage grpv/{gid}/{mid} (בעסק b: b/{bizId}/grpv/...), עד 60 שניות ו-30MB; נמחק בשרת אחרי 90 יום (ההודעה נשארת).
   ה-last וההתראות נכתבים בשרת (עובד לא יכול לכתוב ל-grp/{gid}). 403 ברשימה = שרת ישן ← "הקבוצות יופעלו בקרוב".
   תוספת 19.11: הודעה יכולה לכלול re {mid,txt,byN,k} (תשובה) ו-fw (הועברה). סימונים (אימוג'י): grp/{gid}/x/{mid}_{uid} {mid,uid,byN,e,t}, e='' = בוטל.
   תפריט ⋯ לכל הודעה (לכולם): סימון, תשובה, שיתוף מחוץ לאפליקציה, העברה לקבוצה אחרת, שמירה בגלריה; למנהל גם הצמדה ומחיקה.
   וי (23.11): ✓ נשמר, ✓✓ אפור כולם d>=t ההודעה, ✓✓ כחול כולם t>=t ההודעה; 403 בכתיבה/קריאה של r = חוזרים ל-t בלבד / ✓ בלבד.
   מסכים: V.gr (רשימה), V.grc (שיחה), V.grs (הגדרות מנהל).
   קובץ והודעה קולית (26.11.2026): k:'file' {fp,fn,fs,fm,txt?}, k:'aud' {fp,fs,fm(audio/*),dur,tr?}; fp = Storage grpf/{gid}/{mid} (בעסק b/{bizId}/grpf/...), עד 25MB,
   נמחק בשרת אחרי 90 יום. tr (תמלול) נכתב רק בשרת (grpTr – grTr({gid,mid})). שיתוף מאנדרואיד: GRP.shareIn (חלון "לסריקה" / "לקבוצה").
   שמירה במכשיר (24.11.2026): הקבוצות, עד 150 ההודעות האחרונות בכל קבוצה, התמונות (עד 150) והודעות שממתינות לשליחה נשמרות ב-IndexedDB (lp-grp),
   לפי עסק ומשתמש. כניסה מציגה מיד את מה שבמכשיר ומתעדכנת מהשרת ברקע; בלי רשת רואים את מה שנשמר, והודעת טקסט נשלחת כשהרשת חוזרת (🕓).
   מהירות: בשיחה פתוחה בודקים כל 3 שניות, ומיד כשמגיעה התראה, כשחוזרים לאפליקציה וכשהרשת חוזרת. יציאה מהחשבון מוחקת את השמירה (GRP.out). */
(function(){'use strict';
if(typeof V==='undefined'||typeof fsx!=='function'||typeof bzF!=='function')return;
const DAY=864e5,VMAX=30*1024*1024,VSEC=60,PAGE=50,CNTMAX=100,FMAXB=25*1024*1024,AMAX=600;
const GR={L:null,at:0,busy:0,off:0,err:'',n:0,c:null,s:null,staff:null,img:{},vu:'',q:[],ix:null,cb:0};
const on=()=>{try{return !!(fbRole()&&bzF('groups'))}catch(e){return false}};
const bv=v=>({booleanValue:!!v});
const TZ='Asia/Jerusalem';
const hm=ms=>new Date(ms).toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit',timeZone:TZ,hour12:false});
const dk=ms=>new Date(ms).toLocaleDateString('en-CA',{timeZone:TZ});
const dLbl=ms=>{const k=dk(ms),n=Date.now();if(k===dk(n))return'היום';if(k===dk(n-DAY))return'אתמול';return new Date(ms).toLocaleDateString('he-IL',{day:'2-digit',month:'2-digit',year:'2-digit',timeZone:TZ})};
const lTime=ms=>{if(!ms)return'';const k=dk(ms),n=Date.now();if(k===dk(n))return hm(ms);if(k===dk(n-DAY))return'אתמול';return new Date(ms).toLocaleDateString('he-IL',{day:'2-digit',month:'2-digit',timeZone:TZ})};
const dur=s=>{s=Math.max(0,Math.round(s||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
const qrun=async(parent,sq)=>{const r=await fsx((parent||'')+':runQuery',{method:'POST',body:JSON.stringify({structuredQuery:sq})});return(r||[]).filter(x=>x.document).map(x=>x.document)};
const tF=(op,v)=>({fieldFilter:{field:{fieldPath:'t'},op,value:iv(v)}});
const pOf=p=>p&&typeof p==='object'&&idOk(String(p.mid||''))?{mid:String(p.mid),txt:String(p.txt||'').slice(0,120),byN:String(p.byN||''),t:+p.t||0,k:String(p.k||'t')}:null;
const gOf=d=>{const f=fvj({mapValue:d})||{},l=f.last&&typeof f.last==='object'?f.last:null;return{id:idOf(d),name:String(f.name||'').slice(0,60),mem:Array.isArray(f.mem)?f.mem.map(String):[],ao:f.ao===true,md:f.md===true,t:+f.t||0,last:l?{txt:String(l.txt||''),byN:String(l.byN||''),t:+l.t||0,k:String(l.k||'t')}:null,rt:0,rd:0,muw:false,n:0,np:false,pin:pOf(f.pin),dm:f.dm===true}};
const reOf=r=>r&&typeof r==='object'&&idOk(String(r.mid||''))?{mid:String(r.mid),txt:String(r.txt||'').slice(0,120),byN:String(r.byN||'').slice(0,100),k:r.k==='img'||r.k==='vid'?r.k:'t'}:null;
const KS=['img','vid','file','aud','poll'];
const mOf=d=>{const f=fvj({mapValue:d})||{},m={id:idOf(d),by:String(f.by||''),byN:String(f.byN||''),t:+f.t||0,k:KS.includes(f.k)?f.k:'t',txt:String(f.txt||''),vp:String(f.vp||''),vs:+f.vs||0,vb:+f.vb||0,re:reOf(f.re),fw:f.fw===true};mxOf(m,f);return fxOf(m,f)};
/* 30.11.2026: ed (נערכה), del (נמחקה לכולם), mn (תיוג), rq (אישור חובה), op/pm (סקר) */
function mxOf(m,f){m.ed=+f.ed||0;m.del=f.del===true;m.mn=Array.isArray(f.mn)?f.mn.map(String).slice(0,20):[];m.rq=f.rq===true;if(m.k==='poll'){m.op=Array.isArray(f.op)?f.op.map(x=>String(x).slice(0,80)).slice(0,10):[];m.pm=f.pm===true}return m}
/* שדות של קובץ / הודעה קולית (26.11). שם הקובץ – תווית בלבד */
const fnOk=n=>String(n==null?'':n).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').replace(/[\\/]/g,'_').trim().slice(0,120);
function fxOf(m,f){if(m.k!=='file'&&m.k!=='aud')return m;m.fp=String(f.fp||'');m.fs=+f.fs||0;m.fm=String(f.fm||'').slice(0,100);if(m.k==='file')m.fn=fnOk(f.fn)||'קובץ';else{m.dur=+f.dur||0;m.tr=String(f.tr||'').slice(0,4000)}return m}
const kLbl=m=>m.k==='poll'?'📊 '+String(m.txt||''):m.k==='img'?'📷 תמונה':m.k==='vid'?'🎬 סרטון':m.k==='file'?'📎 '+(m.fn||'קובץ'):m.k==='aud'?'🎤 הודעה קולית':String(m.txt||'');
/* סימונים: רשימה קבועה (זהה לכללי השרת) */
const EMO=['👍','❤️','😂','😮','😢','🙏'];
const mSum=m=>m.k==='t'?String(m.txt||''):kLbl(m)+(m.txt?' '+m.txt:'');
const cut120=t=>String(t||'').replace(/\s+/g,' ').trim().slice(0,120);
const canSend=g=>!!g&&(fbAdmin()||!g.ao);
const gGet=id=>(GR.L||[]).find(g=>g.id===id)||(GR.c&&GR.c.g&&GR.c.g.id===id?GR.c.g:null);
const lastTx=g=>{const l=g.last;if(!l)return'אין הודעות עדיין';const t=l.k==='img'?'📷 תמונה':l.k==='vid'?'🎬 סרטון':l.k==='aud'?'🎤 הודעה קולית':l.k==='file'?(/^📎/.test(l.txt||'')?l.txt:'📎 '+(l.txt||'קובץ')):l.txt;return(l.byN?nmP(l.byN)+': ':'')+t};
const recount=()=>{GR.n=(GR.L||[]).reduce((a,g)=>a+g.n,0)};
/* שם אמיתי לתצוגה בלבד (NM מ-act-log.js); בלי NM – הערך השמור */
const nm=(uid,byN)=>{try{return (window.NM&&(NM.byUid(uid)||NM.byPfx(byN)))||byN||''}catch(e){return byN||''}};
const nmP=byN=>nm('',byN);

/* ---- שמירה במכשיר: IndexedDB אחד (lp-grp), מפתח = עסק|משתמש|שם. כל תקלה = כאילו אין שמירה (האפליקציה עובדת כמו קודם) ---- */
const KEEP=150,IMAX=150,POLL=3000;
let CDBP=null,CDBD=null;
const cdb=()=>CDBP||(CDBP=new Promise((res,rej)=>{const r=indexedDB.open('lp-grp',1);r.onupgradeneeded=()=>r.result.createObjectStore('k');r.onsuccess=()=>{CDBD=r.result;res(r.result)};r.onerror=()=>rej(r.error)}).catch(e=>{CDBP=null;throw e}));
const ck=k=>(SY.bizId||'-')+'|'+SY.uid+'|'+k;
async function cGet(k){try{if(!SY.uid)return null;const key=ck(k),d=await cdb();return await new Promise(res=>{const r=d.transaction('k').objectStore('k').get(key);r.onsuccess=()=>res(r.result===undefined?null:r.result);r.onerror=()=>res(null)})}catch(e){return null}}
async function cPut(k,v){try{if(!SY.uid)return;const key=ck(k),d=await cdb();await new Promise(res=>{const t=d.transaction('k','readwrite'),o=t.objectStore('k');if(v===null)o.delete(key);else o.put(v,key);t.oncomplete=res;t.onerror=res;t.onabort=res})}catch(e){}}
/* תמונות: עד IMAX במכשיר, הישנה ביותר נמחקת */
async function imPut(k,du){try{if(!GR.ix){const x=await cGet('ix');GR.ix=Array.isArray(x)?x:[]}if(GR.ix.includes(k))return;GR.ix.push(k);while(GR.ix.length>IMAX)cPut('i:'+GR.ix.shift(),null);cPut('ix',GR.ix.slice());cPut('i:'+k,du)}catch(e){}}
const gLite=g=>({id:g.id,name:g.name,mem:(g.mem||[]).slice(),ao:!!g.ao,md:!!g.md,t:g.t||0,last:g.last||null,rt:g.rt||0,rd:g.rd||0,muw:false,n:g.n||0,np:!!g.np,pin:g.pin||null});
const mLite=m=>{const o={id:m.id,by:m.by,byN:m.byN,t:m.t,k:m.k,txt:m.txt,vp:m.vp||'',vs:m.vs||0,vb:m.vb||0,re:m.re||null,fw:!!m.fw,ed:m.ed||0,del:!!m.del,mn:m.mn||[],rq:!!m.rq};if(m.k==='poll'){o.op=m.op||[];o.pm=!!m.pm}if(m.k==='file'||m.k==='aud'){o.fp=m.fp||'';o.fs=m.fs||0;o.fm=m.fm||'';if(m.k==='file')o.fn=m.fn||'';else{o.dur=m.dur||0;o.tr=m.tr||''}}return o};
/* פעם אחת אחרי הכניסה: רשימת הקבוצות והתור מהמכשיר (רק אם עוד לא נטען מהשרת) */
function cBoot(){if(GR.cb||!on()||!SY.uid)return;GR.cb=SY.uid;const u=SY.uid;
 cGet('L').then(L=>{if(SY.uid!==u||GR.L!==null||!Array.isArray(L))return;GR.L=L.filter(g=>g&&idOk(String(g.id||'')));recount();const v=cur().v;if(v==='gr'||['home','wk'].includes(v))rerender();else try{wbUp()}catch(e){}});
 cGet('q').then(q=>{if(SY.uid!==u||!Array.isArray(q))return;q.forEach(x=>{if(x&&idOk(String(x.gid||''))&&idOk(String(x.mid||''))&&!GR.q.some(y=>y.mid===x.mid))GR.q.push({gid:x.gid,mid:x.mid,txt:String(x.txt||'').slice(0,2000),re:x.re||null,t:+x.t||Date.now()})});qFlush()})}
function cSaveC(c){clearTimeout(c.sv);c.sv=setTimeout(()=>{if(!c.ready||!c.msgs.length)return;const ms=c.msgs.filter(m=>!m.pend);
 cPut('c:'+c.gid,{msgs:ms.slice(-KEEP).map(mLite),rt:c.rtSaved||0,rd:[...c.rd],rx:[...c.rx].map(([k,v])=>[k,[...v]]),g:gLite(c.g)})},600)}
/* יציאה מהחשבון: מוחקים את כל מה שנשמר */
function grOut(){GR.L=null;GR.c=null;GR.img={};GR.n=0;GR.cb=0;GR.q=[];GR.ix=null;GR.at=0;try{if(CDBD)CDBD.close()}catch(e){}CDBD=null;CDBP=null;try{indexedDB.deleteDatabase('lp-grp')}catch(e){}}

/* ---- עיצוב: רק משתני ערכת הנושא ---- */
const st=document.createElement('style');st.textContent=`
.gr-av{width:44px;height:44px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:1.1rem;background:var(--acc2);color:var(--acc);flex:none}
.gr-cnt{display:inline-flex;min-width:20px;height:20px;border-radius:10px;background:var(--acc);color:var(--onacc);font-size:.72rem;font-weight:800;align-items:center;justify-content:center;padding:0 6px}
.gr-cnt.mu{background:var(--mut)}
.gr-row .t{flex:1;min-width:0}.gr-row .t b{display:block}.gr-row .t span{display:block;font-size:.84rem;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gr-row .m{display:flex;flex-direction:column;align-items:flex-end;gap:4px;font-size:.76rem;color:var(--mut);flex:none}
#grmsgs{display:flex;flex-direction:column;gap:6px;padding-bottom:8px}
.gr-b{max-width:82%;border-radius:14px;padding:7px 10px;background:var(--card);border:1px solid var(--line);align-self:flex-start;overflow-wrap:anywhere;position:relative}
.gr-b.me{background:var(--acc2);color:var(--ink);align-self:flex-end;border-color:var(--acc2)}
.gr-b .who{font-size:.76rem;font-weight:800;color:var(--acc);margin-bottom:2px}
.gr-b .tm{font-size:.7rem;color:var(--mut);text-align:end;margin-top:2px}
.gr-b .tx{white-space:pre-wrap}
.gr-b{padding-inline-end:30px}
.gr-b .dl{position:absolute;top:2px;inset-inline-end:2px;min-height:0;min-width:28px;height:24px;padding:0;border:0;background:none;color:var(--mut);font-size:1.1rem;cursor:pointer}
.gr-pic{display:block;width:200px;max-width:100%;min-height:90px;border-radius:10px;overflow:hidden;margin-bottom:4px;background:var(--line);position:relative;cursor:pointer;border:0;padding:0;color:var(--mut)}
.gr-pic img{display:block;width:100%;max-height:240px;object-fit:cover}
.gr-pic .ph{display:flex;align-items:center;justify-content:center;min-height:90px;font-size:.8rem;padding:6px;text-align:center}
.gr-pic .play{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:2rem;color:var(--ink)}
.gr-pic .dr{position:absolute;bottom:4px;inset-inline-end:6px;font-size:.74rem;background:var(--card);color:var(--ink);padding:0 6px;border-radius:8px}
.gr-pin{position:sticky;top:calc(72px + env(safe-area-inset-top));z-index:5;box-shadow:var(--elev-1,0 2px 6px rgba(0,0,0,.3));display:block;width:100%;text-align:start;background:var(--card);color:var(--ink);border:1px solid var(--line);border-inline-start:4px solid var(--acc);border-radius:10px;padding:8px 12px;margin-bottom:8px;font-size:.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;min-height:40px}
.gr-b.hl{outline:2px solid var(--acc);outline-offset:2px}
.gr-dsep{align-self:center;font-size:.76rem;color:var(--mut);background:var(--card);border:1px solid var(--line);border-radius:20px;padding:2px 12px}
.gr-unr{align-self:stretch;text-align:center;font-size:.8rem;font-weight:800;color:var(--onacc);background:var(--acc);border-radius:20px;padding:3px 0;scroll-margin-top:70px}
#grcomp{position:sticky;bottom:0;background:var(--bg);padding:8px 0 calc(8px + env(safe-area-inset-bottom));border-top:1px solid var(--line)}
.gr-comp{display:flex;gap:8px;align-items:flex-end}
.gr-comp textarea{flex:1;min-height:44px;max-height:40vh;border-radius:22px;padding:10px 14px;resize:none;overflow-y:auto;line-height:1.45;field-sizing:content}
.gr-circ{width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex:none;background:var(--card);border:1px solid var(--line);cursor:pointer;padding:0;color:var(--ink)}
.gr-circ.go{background:var(--acc);color:var(--onacc);border:0;font-weight:800}
.gr-circ[disabled]{opacity:.5}
.gr-lock{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:11px;text-align:center;font-size:.86rem;color:var(--mut)}
body.grc .bar,body.grc .wbar{display:none!important}body.grc main{padding-bottom:0!important}
.gr-mem{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)}.gr-mem:last-child{border:0}
.gr-q{display:block;width:100%;text-align:start;background:var(--bg);color:var(--ink);border:0;border-inline-start:3px solid var(--acc);border-radius:8px;padding:4px 8px;margin:2px 0 4px;font-size:.8rem;min-height:0;cursor:pointer;overflow:hidden}
.gr-q b{display:block;color:var(--acc);font-size:.74rem}.gr-q span{display:block;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gr-fw{font-size:.72rem;color:var(--mut);font-style:italic;margin-bottom:2px}
.gr-rx{display:inline-flex;gap:4px;align-items:center;margin-top:4px;background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:1px 8px;font-size:.84rem;min-height:26px;color:var(--ink);cursor:pointer}
.gr-rx.me{border-color:var(--acc)}
.gr-emo{display:flex;justify-content:space-between;gap:4px;margin-bottom:12px}
.gr-emo button{flex:1;min-height:48px;font-size:1.5rem;border-radius:12px;background:var(--card);border:1px solid var(--line);cursor:pointer;padding:0}
.gr-emo button.on{border:2px solid var(--acc);background:var(--acc2)}
.gr-srbar{display:flex;gap:8px;align-items:center;position:sticky;top:calc(64px + env(safe-area-inset-top));z-index:5;background:var(--bg);padding:4px 0}.gr-srbar input{flex:1;min-height:44px;border-radius:22px;padding:8px 14px}
.gr-sr .t{flex:1;min-width:0}.gr-sr .t b{display:block}.gr-sr .t span{display:block;font-size:.84rem;color:var(--mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.gr-sr .m{display:flex;flex-direction:column;align-items:flex-end;font-size:.74rem;color:var(--mut);flex:none}
.gr-sr mark{background:var(--acc2);color:var(--ink);border-radius:3px}
.gr-sth{width:44px;height:44px;border-radius:8px;object-fit:cover;flex:none;display:inline-flex;align-items:center;justify-content:center;background:var(--line);font-size:1.2rem}
.gr-circ.rec{background:var(--neg,#c0392b);color:#fff;border:0;animation:grpls 1.2s infinite}@keyframes grpls{50%{opacity:.6}}
.gr-b{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;transition:transform .15s}
.gr-tk{display:inline-block;min-height:0;min-width:0;height:auto;padding:0 0 0 4px;margin-inline-start:4px;border:0;background:none;color:var(--mut);font-size:.78rem;font-weight:800;cursor:pointer;vertical-align:baseline}.gr-tk.s3{color:#3aa8ff}
.gr-pr{display:flex;gap:8px;overflow-x:auto;margin-bottom:8px;padding-bottom:2px;-webkit-overflow-scrolling:touch}.gr-pr:empty{display:none}
.gr-pc{flex:none;display:inline-flex;align-items:center;gap:5px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:3px 10px;font-size:.78rem;white-space:nowrap;color:var(--ink)}.gr-pc small{color:var(--mut);font-size:.7rem}
.gr-pc i{width:9px;height:9px;border-radius:50%;background:var(--line);flex:none}.gr-pc i.on{background:#2ecc71}
.gr-emp{position:fixed;z-index:60;display:flex;flex-direction:column;gap:4px;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:3px 6px;box-shadow:0 4px 14px rgba(0,0,0,.45)}
.gr-emp .er,.gr-emp .ec{display:flex;gap:2px;justify-content:center}.gr-emp .ec{gap:6px;padding-bottom:2px}.gr-emp .ec button{width:auto;height:36px;font-size:.9rem;font-weight:700;padding:0 10px;border-radius:18px;background:var(--bg);border:1px solid var(--line);color:var(--ink)}
.gr-emp .er button{min-height:0;min-width:0;width:38px;height:38px;font-size:1.4rem;background:none;border:0;padding:0;cursor:pointer;border-radius:50%}
.gr-b.pk{outline:3px solid var(--acc);outline-offset:2px}.gr-b.pk::after{content:'✓';position:absolute;top:-8px;inset-inline-start:-8px;width:24px;height:24px;border-radius:50%;background:var(--acc);color:var(--onacc);font-weight:800;display:flex;align-items:center;justify-content:center;font-size:.85rem}
.gr-b.no{opacity:.45}
.gr-selbar{display:flex;align-items:center;gap:6px;position:sticky;top:calc(64px + env(safe-area-inset-top));z-index:6;background:var(--bg);padding:6px 0;margin-bottom:8px;border-bottom:1px solid var(--line)}.gr-selbar b{flex:1}
.gr-ct{display:flex;align-items:center;gap:10px;min-width:180px}.gr-ct .t b{display:block}.gr-ct .t span{display:block;color:var(--mut);font-size:.86rem}
.gr-cta{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.gr-cta button{flex:1;min-height:38px;font-size:.82rem;padding:0 8px;border-radius:10px;background:var(--bg);color:var(--ink);border:1px solid var(--line);cursor:pointer;white-space:nowrap}
.gr-rebar{display:flex;align-items:center;gap:8px;margin-bottom:6px}.gr-rebar .gr-q{flex:1;margin:0;cursor:default}
.gr-file{display:flex;align-items:center;gap:8px;min-width:0;max-width:240px}.gr-file .ic{font-size:1.7rem;flex:none}.gr-file .t{display:flex;flex-direction:column;min-width:0}.gr-file b{font-size:.86rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.gr-file span{font-size:.74rem;color:var(--mut)}
.gr-aud{display:flex;align-items:center;gap:8px;min-width:180px;min-height:44px;width:100%;border:0;background:none;color:var(--ink);padding:0;cursor:pointer;font:inherit}.gr-aud .pb{width:40px;height:40px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;background:var(--acc);color:var(--onacc);font-size:1rem}.gr-aud .ad{font-size:.8rem;color:var(--mut)}
.gr-tr{font-size:.84rem;white-space:pre-wrap;margin-top:4px;padding-top:4px;border-top:1px dashed var(--line)}.gr-tr.w{color:var(--mut);font-style:italic}
.gr-recbar{align-items:center}.gr-rect{flex:1;min-height:44px;display:flex;align-items:center;gap:8px;padding:0 14px;border-radius:22px;background:var(--card);border:1px solid var(--line);font-size:.9rem}.gr-rect .dot{width:10px;height:10px;border-radius:50%;background:var(--neg,#c0392b);animation:grpls 1.2s infinite;flex:none}
.gr-comp:has(textarea:not(:placeholder-shown)) .gr-recb{display:none}
`;document.head.appendChild(st);

/* ---- רשימה: קבוצות, מצב קריאה ומונה לא-נקרא (שאילתה מוגבלת, רק לקבוצה שההודעה האחרונה שלה חדשה מהקריאה) ---- */
/* 30.11.2026 זמני קריאה כמו בוואטסאפ: h = היסטוריה קצרה של "מתי" בכל מסמך r – "זמן.נקרא.התקבל" (base36), עד 50 אחרונים.
   זמן הקריאה של הודעה = הזמן הראשון שבו "נקרא עד" עבר אותה (וכך גם התקבל). מסמך ישן בלי h – בלי שעה. 403 על h (חוקים ישנים) = ממשיכים בלי h (GR.hOff) */
const H36=n=>Math.max(0,Math.floor(+n||0)).toString(36);
function hAdd(h,t,d){const L=String(h||'').split(',').filter(Boolean),z=L.length?L[L.length-1].split('.'):[];if(z[1]===H36(t)&&z[2]===H36(d))return String(h||'');L.push(H36(Date.now())+'.'+H36(t)+'.'+H36(d));return L.slice(-50).join(',')}
function hAt(h,mt,rd){let b=0;String(h||'').split(',').forEach(e=>{const z=e.split('.');if(z.length!==3)return;const a=parseInt(z[0],36),t=parseInt(z[1],36),d=Math.max(t,parseInt(z[2],36));if((rd?t:d)>=mt&&a&&(!b||a<b))b=a});return b}
const hFl=(fl,h)=>{if(!GR.hOff)fl.h=sv(h)};
/* התקבל עד: כותבים d,u,n (ו-mu:false אם היה true) בלי GET נוסף; 403 = שרת ישן, ממשיכים בלי */
function rdPut(g,uid,re){const dv=Math.max(g.rd||0,g.rt||0,g.last?g.last.t:0),fl={d:iv(dv),u:iv(Date.now()),n:sv(fbBy().slice(0,100))};if(g.muw)fl.mu=bv(false);const nh=hAdd(g.h,g.rt||0,dv);hFl(fl,nh);
 fsx('/grp/'+g.id+'/r/'+uid+'?'+Object.keys(fl).map(k=>'updateMask.fieldPaths='+k).join('&'),{method:'PATCH',body:JSON.stringify({fields:fl})}).then(()=>{g.rd=+fl.d.integerValue;g.muw=false;if(fl.h)g.h=nh}).catch(e=>{if(e&&e.code===403){if(fl.h&&!re){GR.hOff=1;return rdPut(g,uid,1)}GR.rdOff=1}})}
async function grLoad(){
 if(GR.busy||!on())return;cBoot();GR.busy=1;GR.err='';const uid=SY.uid;let ch=0;
 try{
  let docs;
  if(fbAdmin())docs=(await fsx('/grp?pageSize=200')||{}).documents||[];
  else docs=await qrun('',{from:[{collectionId:'grp'}],where:{fieldFilter:{field:{fieldPath:'mem'},op:'ARRAY_CONTAINS',value:sv(uid)}},limit:100});
  const L=docs.map(gOf).filter(g=>idOk(g.id));
  await Promise.all(L.map(async g=>{
   try{const r=await fsx('/grp/'+g.id+'/r/'+uid),f=fvj({mapValue:r})||{};g.rt=+f.t||0;g.rd=+f.d||0;g.muw=f.mu===true;g.h=String(f.h||'')}catch(e){if(e.code===403)throw e}
   if(!GR.rdOff&&g.mem.includes(uid)&&((g.last&&g.last.t>g.rd)||g.muw))rdPut(g,uid);
   const lt=g.last?g.last.t:g.t;
   if(g.last&&lt>g.rt){try{const q=await qrun('/grp/'+g.id,{from:[{collectionId:'m'}],select:{fields:[{fieldPath:'by'}]},where:tF('GREATER_THAN',g.rt),limit:CNTMAX});g.n=q.filter(d=>gv(d,'by')!==uid).length;g.np=q.length>=CNTMAX}catch(e){if(e.code===403)throw e}}}));
  L.sort((a,b)=>((b.last?b.last.t:b.t)-(a.last?a.last.t:a.t)));
  const sig=x=>(x||[]).map(g=>g.id+':'+g.n+':'+(g.last?g.last.t:0)+':'+g.name).join();ch=sig(L)!==sig(GR.L);GR.L=L;GR.off=0;recount();cPut('L',L.map(gLite))}
 catch(e){if(e&&e.code===403)GR.off=1;else GR.err=tkErr(e);ch=1}
 finally{GR.busy=0;GR.at=Date.now()}
 if(cur().v==='gr'||(ch&&['home','wk'].includes(cur().v)))rerender();else try{wbUp()}catch(e){}}
function grTick(){if(!on())return;cBoot();if(!GR.busy&&Date.now()-GR.at>60000)grLoad()}
/* רענון מיידי: התראה שהגיעה כשהאפליקציה פתוחה, חזרה לאפליקציה, חזרת הרשת. id = הקבוצה של ההתראה ('' = כל אחת) */
function grKick(id){if(!on()||document.hidden)return;cBoot();qFlush();const c=GR.c,v=cur();
 if(c&&v.v==='grc'&&v.a===c.gid&&(!id||id===c.gid))grPoll(c,0);
 if(!GR.busy&&Date.now()-GR.at>2000)grLoad()}
const grAvatar=n=>`<span class="gr-av" aria-hidden="true">${esc((String(n||'?').trim()[0]||'?'))}</span>`;
function rowH(g){const n=g.n,lt=g.last?g.last.t:0;
 return `<button class="li gr-row" data-a="grOpen" data-id="${esc(g.id)}">${grAvatar(gName(g))}<div class="t"><b>${g.dm?'💬 ':''}${esc(gName(g))}</b><span>${esc(lastTx(g))}</span></div><div class="m"><span>${esc(lTime(lt))}</span>${n?`<span class="gr-cnt">${g.np?(CNTMAX-1)+'+':n>99?'99+':n}</span>`:''}</div></button>`}
V.gr=()=>{
 if(!on())return{t:'קבוצות',s:'',h:'<div class="card"><p class="note">המסך הזה לא זמין.</p></div>'};
 cBoot();if(!GR.busy&&(GR.L===null||Date.now()-GR.at>3000))grLoad();
 const adm=fbAdmin(),top=`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px"><span class="note" style="margin:0">${GR.L&&GR.L.length?GR.L.length+' קבוצות':''}</span><span style="display:flex;gap:6px"><button class="chip" data-a="grDm">💬 שיחה פרטית</button>${adm?'<button class="chip on" data-a="grNew">＋ קבוצה חדשה</button>':''}</span></div>`;
 if(GR.off)return{t:'קבוצות',s:'',h:`${top}<div class="card"><p class="note" style="margin:0">הקבוצות יופעלו בקרוב.</p></div>`};
 if(GR.L===null)return{t:'קבוצות',s:'',h:`${top}<p class="note">${GR.err?esc(GR.err):'טוען…'}</p>`};
 return{t:'קבוצות',s:GR.n?GR.n+' הודעות שלא נקראו':'',h:`${top}${GR.L.length?GR.L.map(rowH).join(''):`<p class="note">${adm?'עוד אין קבוצות. אפשר ליצור קבוצה חדשה.':'אתה עוד לא חבר באף קבוצה.'}</p>`}${GR.err?`<p class="note">${esc(GR.err)}${GR.L.length?' – מוצג המידע השמור במכשיר':''}</p>`:''}<button class="btn g w" data-a="grRefresh" style="margin-top:8px">רענן</button>`}};
ACT.grRefresh=()=>{GR.at=0;grLoad();toast('מרענן...')};
const newC=(id,g)=>({gid:id,g,msgs:[],more:false,rt:0,rtSaved:0,dS:0,muw:0,rd:new Map(),rdOk:0,rdOff:0,ru:0,unr:'',ready:0,loading:1,started:0,draft:'',sending:'',gone:0,tm:0,rx:new Map(),xt:0,xoff:0,re:null,stale:0,fc:0,pt:0});
ACT.grOpen=el=>{const id=el.dataset.id;if(!idOk(id))return;const g=gGet(id);if(!g)return;GR.c=newC(id,g);go('grc',id)};
/* לחיצה על התראה (data.k='grp', data.id=gid): פותח את שיחת הקבוצה.
   24.11.2026: אם האפליקציה עוד עולה (אין משתמש / העסק לא נטען) – מחכים עד 30 שניות במקום לוותר בשקט;
   הקבוצה נפתחת מיד ממה שנשמר במכשיר (גם בלי רשת), והפרטים שלה מתעדכנים מהשרת ברקע */
async function grOpenId(id){id=String(id||'');if(!idOk(id))return;
 if(!on()){const t0=Date.now(),w=()=>{if(on())grOpenId(id);else if(Date.now()-t0<30000)setTimeout(w,500)};setTimeout(w,500);return}
 cBoot();const v=cur();if(v.v==='grc'&&v.a===id&&GR.c&&GR.c.gid===id){grKick(id);return}
 let g=gGet(id);
 if(!g){const cc=await cGet('c:'+id);if(cc&&cc.g&&cc.g.id===id)g=cc.g}
 if(!g){const L=await cGet('L');g=(Array.isArray(L)&&L.find(x=>x&&x.id===id))||null}
 if(g){const c=newC(id,g);GR.c=c;go('grc',id);
  fsx('/grp/'+id).then(d=>{const n=gOf(d);if(!n.id||GR.c!==c)return;const ch=n.name!==c.g.name||n.ao!==c.g.ao||n.md!==c.g.md;['name','mem','ao','md','last'].forEach(k=>{c.g[k]=n[k]});if(ch&&cur().v==='grc'&&cur().a===id)rerender()}).catch(e=>{if(e&&(e.code===403||e.code===404)&&GR.c===c){c.err='הקבוצה לא זמינה';c.msgs=[];c.ready=0;c.stale=0;clearTimeout(c.tm);grPaint()}});return}
 try{const g2=gOf(await fsx('/grp/'+id));if(!g2.id)throw 0;GR.c=newC(id,g2);go('grc',id)}
 catch(e){toast(e&&e.offline?'אין חיבור לאינטרנט':'הקבוצה לא זמינה')}}
/* 29.11.2026: כיתוב על משבצת הקבוצות – "1 הודעה חדשה" / "N הודעות חדשות", ומתחת "ב-N קבוצות" כשההודעות בכמה קבוצות. ריק כשאין הודעות */const grLbl=()=>{if(!on()||!GR.n)return'';const k=(GR.L||[]).filter(g=>g.n>0).length,m=GR.n===1?'1 הודעה חדשה':GR.n+' הודעות חדשות';return`<small style="display:block;color:var(--bad);font-weight:800">${m}</small>${k>1?`<small style="display:block;color:var(--bad);font-weight:700">ב-${k} קבוצות</small>`:''}`};
window.GRP={n:()=>on()?GR.n:0,lbl:grLbl,tick:grTick,off:()=>GR.off,open:grOpenId,kick:grKick,out:grOut};

/* ---- שיחה ---- */
const mineId=m=>m.by===SY.uid;
/* איש קשר: הודעת טקסט בתבנית קבועה (גרסאות ישנות רואות אותה כטקסט רגיל) */
const CTRX=/^👤 איש קשר: ([^\n]{1,60})\n📞 (\+?[\d\- ()]{5,25})$/;
const ctOf=m=>{if(m.k!=='t')return null;const x=CTRX.exec(String(m.txt||''));return x?{name:x[1].trim(),phone:x[2].trim()}:null};
const ctP=()=>{const C=window.Capacitor,P=C&&C.Plugins&&C.Plugins.LpContact;if(!P||!isNat()||(C.isPluginAvailable&&!C.isPluginAvailable('LpContact')))return null;return P};
const selOk=m=>!m.pend&&(m.k==='img'||(m.k==='vid'&&!m.gone&&Date.now()-m.t<=90*DAY));
function msgH(m,c){
 const me=mineId(m),ct=ctOf(m);let b='';
 if(ct){const I=`data-id="${esc(m.id)}"`;b=`<div class="gr-ct"><span class="gr-av">👤</span><div class="t"><b>${esc(ct.name)}</b><span dir="ltr">${esc(ct.phone)}</span></div></div><div class="gr-cta"><button data-a="grCall" ${I}>📞 התקשר</button><button data-a="grWa" ${I}>💬 וואטסאפ</button>${ctP()?`<button data-a="grCtSave" ${I}>➕ שמור</button>`:''}</div>`}
 if(m.k==='img'){const du=GR.img[c.gid+'/'+m.id];b=`<button class="gr-pic" data-a="grImg" data-id="${esc(m.id)}" aria-label="תמונה">${du?`<img src="${esc(du)}" alt="תמונה">`:`<span class="ph" data-gimg="${esc(m.id)}">${GR.img['x'+c.gid+'/'+m.id]?'התמונה לא נטענה. לחץ לנסות שוב':'טוען תמונה…'}</span>`}</button>`}
 else if(m.k==='file'||m.k==='aud')b=fxH(m);
 else if(m.k==='vid'){const old=Date.now()-m.t>90*DAY;b=old||m.gone?`<div class="gr-pic" style="cursor:default"><span class="ph">🎬 הסרטון נמחק אחרי 90 יום</span></div>`:`<button class="gr-pic" data-a="grVid" data-id="${esc(m.id)}" aria-label="סרטון"><span class="ph" style="min-height:110px;background:var(--bg)"></span><span class="play">▶</span><span class="dr">${dur(m.vs)}</span></button>`}
 const q=m.re?`<button class="gr-q" data-a="grJump" data-id="${esc(m.re.mid)}"><b>${esc(nmP(m.re.byN))}</b><span>${esc(m.re.k==='img'?'📷 '+(m.re.txt||'תמונה'):m.re.k==='vid'?'🎬 '+(m.re.txt||'סרטון'):m.re.txt)}</span></button>`:'';
 const tr=m.k==='aud'?trH(m):'';
 const sc=c.sel?(c.sel.has(m.id)?' pk':selOk(m)?'':' no'):'';
 const sk=stOf(m);if(sk)b=stH(sk);if(m.k==='poll'&&!m.del)b=pollH(m,c);const adm0=fbAdmin();if(m.del&&!adm0)b='';
 const dl=m.del?`<div class="gr-del">🚫 ההודעה נמחקה${adm0?` <button class="gr-ed" data-a="grOrig" data-id="${esc(m.id)}">(מנהל: מה היה כתוב)</button>`:''}</div>`:'',edH=m.ed&&!m.del?(adm0?`<button class="gr-ed" data-a="grOrig" data-id="${esc(m.id)}">נערכה</button>`:'<span class="gr-ed">נערכה</span>'):'';
 return `<div class="gr-b${me?' me':''}${sc}${sk?' stk':''}" data-mid="${esc(m.id)}"><button class="dl" data-a="grMenu" data-id="${esc(m.id)}" aria-label="אפשרויות הודעה">⋯</button>${me?'':`<div class="who">${esc(nm(m.by,m.byN))}</div>`}${m.rq?'<div class="gr-rqb">📢 נדרש אישור קריאה</div>':''}${m.fw?'<div class="gr-fw">↪ הועברה</div>':''}${q}${dl}${b}${m.txt&&!ct&&!sk&&m.k!=='poll'&&!m.del?`<div class="tx">${mnHi(esc(m.txt))}</div>`:''}${tr}${rxH(m,c)}<div class="tm">${edH}${isStar(c.gid,m.id)?'<span class="gr-star" aria-label="מסומנת בכוכב">⭐</span>':''}${hm(m.t)}${m.k==='aud'&&!fGone(m)?spdH(m):''}${tkH(c,m)}</div></div>`}
/* קובץ: אייקון, שם, גודל, פתיחה/שיתוף ושמירה. הודעה קולית: ▶ (נגן אחד לכל האפליקציה, מחוץ לרשימה – רענון ההודעות לא עוצר אותו) ותמלול מתחת */
const fGone=m=>!!m.gone||Date.now()-m.t>90*DAY||!m.fp;
const fsz=n=>{n=+n||0;return n<1024?n+' B':n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB'};
const fIco=t=>{t=String(t||'');return t==='application/pdf'?'📄':/^image\//.test(t)?'🖼':/^video\//.test(t)?'🎬':/^audio\//.test(t)?'🎵':/sheet|excel|csv/.test(t)?'📊':/word|text\/|rtf|document/.test(t)?'📝':/presentation|powerpoint/.test(t)?'📽':/zip|rar|7z|tar|gzip/.test(t)?'🗜':'📎'};
function fxH(m){const I=`data-id="${esc(m.id)}"`;
 if(m.k==='aud'){if(fGone(m))return '<div class="gr-file"><span class="ic">🎤</span><div class="t"><span>ההודעה הקולית נמחקה אחרי 90 יום</span></div></div>';return `<button class="gr-aud" data-a="grAud" ${I} aria-label="השמעת הודעה קולית">${audIn(m)}</button>`}
 const f=`<div class="gr-file"><span class="ic">${fIco(m.fm)}</span><div class="t"><b dir="auto">${esc(m.fn)}</b><span>${fGone(m)?'הקובץ נמחק אחרי 90 יום':esc(fsz(m.fs))}</span></div></div>`;
 return fGone(m)?f:f+`<div class="gr-cta">${m.k==='file'?`<button data-a="grFView" ${I}>📂 פתיחה</button>`:''}<button data-a="grFOpen" ${I}>📤 שיתוף</button>${m.k==='file'&&window.A4P&&A4P.canP(m.fn,m.fm)?`<button data-a="a4As" data-x="grFOpen" ${I}>🖨️ הדפסה</button>`:''}<button data-a="grFSave" ${I}>⬇ שמירה</button></div>`}
const AP={a:null,id:'',u:'',busy:''};
function audIn(m){const on=AP.id===m.id&&AP.a,pl=on&&!AP.a.paused,t=on?dur(AP.a.currentTime)+' / ':'';return `<span class="pb">${AP.busy===m.id?'…':pl?'⏸':'▶'}</span><span>🎤 הודעה קולית</span><span class="ad" data-apt="${esc(m.id)}">${t}${dur(m.dur)}</span>`}
/* "מתמלל…" – רק בדקות הראשונות אחרי השליחה (או כל עוד הבקשה שלי לשרת פתוחה); אחר כך בלי תמלול */
const TRW={};
function trH(m){if(m.tr)return `<div class="gr-tr" dir="auto">${esc(m.tr)}</div>`;const k=m.id;if(TRW[k]===1||(TRW[k]!==2&&!fGone(m)&&Date.now()-m.t<5*60000))return '<div class="gr-tr w">מתמלל…</div>';return ''}
function rxH(m,c){const r=c.rx&&c.rx.get(m.id);if(!r)return '';const cnt={};let mine='';r.forEach((x,u)=>{if(!x.e)return;cnt[x.e]=(cnt[x.e]||0)+1;if(u===SY.uid)mine=x.e});
 const ks=EMO.filter(e=>cnt[e]);if(!ks.length)return '';return `<button class="gr-rx${mine?' me':''}" data-a="grRxWho" data-id="${esc(m.id)}" aria-label="מי סימן">${ks.map(e=>e+(cnt[e]>1?' '+cnt[e]:'')).join(' ')}</button>`}
function msgsH(c){
 if(!c.ready)return `<p class="note">${c.err?esc(c.err):'טוען…'}</p>`;
 if(!c.msgs.length)return '<p class="note">אין הודעות עדיין.</p>';
 let h=c.more?'<button class="btn g w" data-a="grMore" style="margin-bottom:6px">טען עוד</button>':'',last='',un=0;
 const ui=c.unr?c.msgs.findIndex(m=>m.id===c.unr):-1;if(ui>=0)un=c.msgs.slice(ui).filter(m=>!mineId(m)).length;
 c.msgs.forEach((m,i)=>{const k=dk(m.t);if(k!==last){h+=`<div class="gr-dsep">${esc(dLbl(m.t))}</div>`;last=k}
  if(i===ui)h+=`<div class="gr-unr" id="grunr">${un}${c.more&&ui===0?'+':''} ${un===1?'הודעה שלא נקראה':'הודעות שלא נקראו'}${un>=5?' · <button class="gr-ed" data-a="grSum" style="color:var(--acc);font-weight:800">✨ סכם לי</button>':''}</div>`;h+=msgH(m,c)});
 return h}
function pinH(c){const p=c.g.pin;return p?`<button class="gr-pin" data-a="grPinGo" aria-label="הודעה מוצמדת">📌 ${esc(p.txt)}</button>`:''}
function grPinPaint(){const c=GR.c;if(!c||cur().v!=='grc'||cur().a!==c.gid)return;const e=$('#grpin');if(e)e.innerHTML=pinH(c)}
function compH(c){const g=c.g;
 if(!fbAdmin()&&g.ao)return '<div class="gr-lock">🔒 רק המנהל יכול לשלוח הודעות בקבוצה הזו</div>';
 if(REC.on&&REC.gid===c.gid)return `<div class="gr-comp gr-recbar"><button class="gr-circ" data-a="grRecX" aria-label="בטל הקלטה">✕</button><div class="gr-rect"><span class="dot"></span><span>מקליט</span><b id="grrecT" dir="ltr">${dur((Date.now()-REC.t0)/1000)}</b><span class="note" style="margin:0">/ ${AMAX/60}:00</span></div><button class="gr-circ go" data-a="grRecGo" aria-label="שלח הודעה קולית">➤</button></div><p class="note" style="margin:6px 0 0">🎙 מקליט הודעה קולית (עד ${AMAX/60} דקות). ➤ שולח, ✕ מבטל.</p>`;
 const dis=c.sending?' disabled':'',re=c.re?`<div class="gr-rebar"><div class="gr-q"><b>↩ תשובה ל${esc(nmP(c.re.byN))}</b><span>${esc(c.re.k==='img'?'📷 '+(c.re.txt||'תמונה'):c.re.k==='vid'?'🎬 '+(c.re.txt||'סרטון'):c.re.txt)}</span></div><button class="gr-circ" data-a="grReX" aria-label="בטל תשובה" style="width:36px;height:36px">✕</button></div>`:'';
 return `<div id="grty">${esc(c.tyH||'')}</div><div id="grmn"></div>${c.rqN?'<div class="gr-rebar"><div class="gr-q"><b>📢 ההודעה הבאה תדרוש אישור קריאה</b></div><button class="gr-circ" data-a="grRqOn" aria-label="בטל" style="width:36px;height:36px">✕</button></div>':''}${re}<div class="gr-comp"><button class="gr-circ" data-a="grAtt" aria-label="צרף"${dis}>📎</button><textarea id="grtx" data-i="grDraft" rows="1" maxlength="2000" placeholder="${DT.on?'מדברים… המילים נכתבות כאן':'כתוב הודעה…'}" aria-label="הודעה"${dis}${DT.on?' readonly':''}>${esc(c.draft)}</textarea>${isNat()?`<button class="gr-circ${DT.on?' rec':''}" data-a="grMic" aria-label="${DT.on?'עצור הקלטה':'הקלט והקלד'}"${dis}>${DT.on?'⏹':'🎤'}</button>`:''}${recOk()&&g.md&&!DT.on?`<button class="gr-circ gr-recb" data-a="grRec" aria-label="הקלט הודעה קולית"${dis}>🎙</button>`:''}<button class="gr-circ go" data-a="grSend" aria-label="שלח"${dis}>➤</button></div>${c.sending?`<p class="note" style="margin:6px 0 0">${esc(c.sending)}</p>`:DT.on?'<p class="note" style="margin:6px 0 0">🎤 מקליט – המילים נכתבות בתיבה. לחצו ⏹ לסיום, ואז אפשר לערוך ולשלוח.</p>':''}`}
function topH(c){const g=c.g;
 if(c.sel){const n=c.sel.size,d=n?'':' disabled';return `<div class="gr-selbar"><button class="gr-circ" data-a="grSelX" aria-label="סיום בחירה" style="width:38px;height:38px">✕</button><b>${n?'נבחרו '+n:'לחצו על תמונות וסרטונים לבחירה'}</b><button class="chip" data-a="grSelShare"${d}>📤 שיתוף</button><button class="chip" data-a="a4As" data-x="grSelShare"${d}>🖨️ הדפסה</button><button class="chip" data-a="grSelGal"${d}>⬇ שמירה</button></div>`}
 const sb='<button class="chip" data-a="grSr" aria-label="חיפוש בקבוצה">🔍 חיפוש</button><button class="chip" data-a="grMoreTop" aria-label="עוד">⋯</button>';
 if(fbAdmin())return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:8px"><span class="note" style="margin:0">${g.mem.length} חברים${g.ao?' · רק המנהל שולח':''}</span><span style="display:flex;gap:6px">${sb}${g.dm?'':`<button class="chip" data-a="grSet" data-id="${esc(g.id)}">⚙ הגדרות</button>`}</span></div><div id="grpr" class="gr-pr">${prH(c)}</div>`;
 return `<div style="display:flex;justify-content:flex-end;margin-bottom:8px">${sb}</div><div id="grpr" class="gr-pr">${prH(c)}</div>`}
V.grc=gid=>{
 const c=GR.c;if(!on()||!c||c.gid!==gid)return{t:'קבוצה',s:'',h:'<div class="card"><p class="note">הקבוצה לא זמינה.</p></div>'};
 if(!c.started){c.started=1;grEnter(c)}try{uiApply()}catch(e){}
 if(c.sr)return{t:c.g.name,s:'חיפוש',h:srH(c)};
 return{t:gName(c.g),s:c.g.dm?'שיחה פרטית':'קבוצה',h:`<div id="grtop">${topH(c)}</div><div id="grnet"></div><div id="grpin">${pinH(c)}</div><div id="grmsgs">${msgsH(c)}</div><div id="grcomp">${compH(c)}</div>`}};
const atBottom=()=>window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-160;
function grPaint(opt){const c=GR.c;if(!c||cur().v!=='grc'||cur().a!==c.gid)return;try{celeb(c)}catch(e){}const m=$('#grmsgs');if(!m)return;
 const bot=atBottom(),h0=document.documentElement.scrollHeight;m.innerHTML=msgsH(c);
 if(opt==='keep')window.scrollBy(0,document.documentElement.scrollHeight-h0);else if(opt==='bottom'||bot)window.scrollTo(0,document.documentElement.scrollHeight);
 grImgs();cSaveC(c)}
function grFit(t){t=t||$('#grtx');if(!t)return;try{t.style.height='auto';t.style.height=(t.scrollHeight+(t.offsetHeight-t.clientHeight))+'px'}catch(e){}}
function grComp(){const c=GR.c;if(!c||cur().v!=='grc')return;const e=$('#grcomp');if(e){e.innerHTML=compH(c);grFit()}}
function grScrollInit(){grFit();const u=document.getElementById('grunr');if(u)u.scrollIntoView({block:'start'});else window.scrollTo(0,document.documentElement.scrollHeight)}
/* כניסה: קודם מה שנשמר במכשיר (מיד, גם בלי רשת), ואז מהשרת (grFresh). הודעות שממתינות לשליחה מוצגות עם 🕓 */
async function grEnter(c){
 const cc=await cGet('c:'+c.gid);if(GR.c!==c)return;
 if(cc&&Array.isArray(cc.msgs)&&cc.msgs.length&&!c.ready){
  c.msgs=cc.msgs.filter(m=>m&&idOk(String(m.id||''))).map(m=>{const o=Object.assign(mLite(m),{re:reOf(m.re)});o.k=o.k==='t'||KS.includes(o.k)?o.k:'t';return fxOf(o,m)});c.more=true;c.fc=1;
  c.rt=c.rtSaved=Math.max(+cc.rt||0,0);
  try{(cc.rd||[]).forEach(([u,x])=>{if(idOk(String(u))&&x)c.rd.set(u,{t:+x.t||0,d:+x.d||0,u:+x.u||0,n:String(x.n||'').slice(0,100)})});if(c.rd.size)c.rdOk=1}catch(e){}
  try{(cc.rx||[]).forEach(([mid,L])=>{const r=new Map();(L||[]).forEach(([u,x])=>{if(x)r.set(u,{e:EMO.includes(x.e)?x.e:'',byN:String(x.byN||'').slice(0,100),t:+x.t||0})});c.rx.set(mid,r)})}catch(e){}
  qMine(c);c.ready=1;c.loading=0;
  if(cur().v==='grc'&&cur().a===c.gid){const m=$('#grmsgs');if(m){m.innerHTML=msgsH(c);grScrollInit();grImgs()}}}
 grFresh(c)}
async function grFresh(c){
 let rt=0,dS=0,muw=false,d;
 try{
  try{const r=await fsx('/grp/'+c.gid+'/r/'+SY.uid),f=fvj({mapValue:r})||{};rt=+f.t||0;dS=+f.d||0;muw=f.mu===true;c.h=String(f.h||'')}catch(e){if(e.code!==404)throw e}
  d=await qrun('/grp/'+c.gid,{from:[{collectionId:'m'}],orderBy:[{field:{fieldPath:'t'},direction:'DESCENDING'}],limit:PAGE})}
 catch(e){if(GR.c!==c)return;
  if(e&&e.code===403){c.err='אין הרשאה לקבוצה הזו';c.ready=0;c.msgs=[];c.stale=0;c.loading=0;if(cur().v==='grc')grPaint();return}
  /* בלי רשת / תקלה זמנית: נשארים עם מה שבמכשיר ומנסים שוב בעוד כמה שניות */
  c.stale=1;c.loading=0;if(!c.ready)c.err=tkErr(e);if(cur().v==='grc'){grPaint();grNet()}grPoll(c,6000);return}
 if(GR.c!==c)return;
 const was=c.ready,seen=new Set(c.msgs.map(m=>m.id));
 c.rt=rt;c.dS=dS;c.muw=muw;c.rtSaved=rt;c.stale=0;c.err='';grPinGet(c);
 const fr=d.map(mOf).filter(m=>idOk(m.id)).reverse();let ms=fr,more=d.length>=PAGE;
 /* מה שבמכשיר נשאר רק כשאין "חור" בינו לבין מה שהגיע עכשיו; קבוצה קטנה (פחות מ-PAGE) – השרת קובע הכול (גם הודעות שנמחקו) */
 if(more&&fr.length&&c.fc){const o=fr[0].t,ids=new Set(fr.map(m=>m.id));if(c.msgs.some(m=>!m.pend&&m.t>=o))ms=c.msgs.filter(m=>!m.pend&&m.t<o&&!ids.has(m.id)).concat(fr)}
 const pd=c.msgs.filter(m=>m.pend&&!ms.some(x=>x.id===m.id));c.msgs=ms.concat(pd);c.more=more;qMine(c);
 const f=c.msgs.find(m=>m.t>c.rt&&!mineId(m)&&!m.pend);c.unr=f?f.id:'';
 await grRxLoad(c,true);if(GR.c!==c)return;c.ready=1;c.loading=0;
 if(cur().v!=='grc'||cur().a!==c.gid)return;
 const m=$('#grmsgs');if(m){
  if(!was){m.innerHTML=msgsH(c);grScrollInit();grImgs()}
  else{const nw=c.unr&&!seen.has(c.unr);grPaint(nw?'':undefined);if(nw){const u=document.getElementById('grunr');if(u)u.scrollIntoView({block:'start'})}}}
 const t=$('#grtop');if(t)t.innerHTML=topH(c);grNet();
 grMark();grPoll(c);grRdLoad(c,true);grPres(c);grSact()}
/* שורת "אין חיבור" מעל ההודעות */
function grNet(){const c=GR.c;if(!c||cur().v!=='grc')return;const e=$('#grnet');if(e)e.innerHTML=c.stale&&c.ready?'<p class="note" style="margin:0 0 8px">📴 אין חיבור לשרת – מוצגות ההודעות השמורות במכשיר. מתעדכן אוטומטית כשהחיבור חוזר.</p>':''}
async function grPinGet(c){try{const d=await fsx('/grp/'+c.gid),p=pOf((fvj({mapValue:d})||{}).pin);if(GR.c!==c)return;if(JSON.stringify(p)!==JSON.stringify(c.g.pin||null)){c.g.pin=p;grPinPaint()}}catch(e){}}
/* סימון "נקרא עד" – הודעה אחרונה שנטענה (לא קודם ממה שכבר נשמר) */
function grMark(){const c=GR.c;if(!c||!c.ready||c.stale)return;const nt=c.msgs.reduce((a,m)=>m.pend?a:Math.max(a,m.t),c.rtSaved);if(nt<=c.rtSaved)return;c.rtSaved=nt;
 rWr(c,nt);
 const g=gGet(c.gid);if(g&&g!==c.g){g.rt=nt}c.g.rt=nt;c.g.n=0;c.g.np=false;recount();try{wbUp()}catch(e){}}
/* כותב t,d=max(d,t),u,n (ו-mu:false אם היה true) בבקשה אחת; 403 = שרת ישן ← t בלבד */
async function rWr(c,t){const p='/grp/'+c.gid+'/r/'+SY.uid,q=o=>'?'+Object.keys(o).map(k=>'updateMask.fieldPaths='+k).join('&');
 if(!GR.rdOff){const d=Math.max(c.dS||0,t),fl={t:iv(t),d:iv(d),u:iv(Date.now()),n:sv(fbBy().slice(0,100))};if(c.muw)fl.mu=bv(false);const nh=hAdd(c.h,t,d);hFl(fl,nh);
  try{await fsx(p+q(fl),{method:'PATCH',body:JSON.stringify({fields:fl})});c.dS=d;c.muw=0;if(fl.h)c.h=nh;return}catch(e){if(!e||e.code!==403)return;if(fl.h&&!GR.hOff){GR.hOff=1;return rWr(c,t)}GR.rdOff=1}}
 try{await fsx(p+'?updateMask.fieldPaths=t',{method:'PATCH',body:JSON.stringify({fields:{t:iv(t)}})})}catch(e){}}
/* ---- וי: רשימת r של הקבוצה (בכניסה), רענון בשאילתה u>maxU-130000 ---- */
const memOf=(c,m)=>{const sa=GR.sact;return(c.g.mem||[]).filter(u=>u!==m.by&&!(fbAdmin()&&sa&&sa[u]===false))};
function tkS(c,m){if(c.rdOff||!c.rdOk)return 1;const M=memOf(c,m);if(!M.length)return 1;let r=1,d=1;
 M.forEach(u=>{const x=c.rd.get(u),t=x?x.t:0,dd=x?Math.max(x.d,x.t):0;if(t<m.t)r=0;if(dd<m.t)d=0});return r?3:d?2:1}
function tkH(c,m){if(m.pend)return '<span class="gr-tk" aria-label="ממתין לשליחה" title="ממתין לשליחה">🕓</span>';if(!(mineId(m)||fbAdmin()))return '';const s=tkS(c,m);return `<button class="gr-tk s${s}" data-a="grInfo" data-id="${esc(m.id)}" aria-label="פרטי הודעה">${s>1?'✓✓':'✓'}</button>`}
const tkPend=c=>!c.rdOff&&c.msgs.some(m=>!m.pend&&(mineId(m)||fbAdmin())&&tkS(c,m)<3);
async function grRdLoad(c,full){if(c.rdOff)return;
 try{let d;
  if(full)d=((await fsx('/grp/'+c.gid+'/r?pageSize=300')||{}).documents)||[];
  else d=await qrun('/grp/'+c.gid,{from:[{collectionId:'r'}],where:{fieldFilter:{field:{fieldPath:'u'},op:'GREATER_THAN',value:iv(Math.max(0,c.ru-130000))}},limit:300});
  let ch=false;
  d.forEach(doc=>{const f=fvj({mapValue:doc})||{},id=idOf(doc);if(!idOk(id))return;const t=+f.t||0,dd=+f.d||0,u=+f.u||0,n=String(f.n||'').slice(0,100),h=String(f.h||'').slice(0,2000);if(u>c.ru)c.ru=u;
   const o=c.rd.get(id);if(o&&o.t===t&&o.d===dd&&o.h===h)return;c.rd.set(id,{t,d:dd,u,n,h});ch=true});
  const first=!c.rdOk;c.rdOk=1;if((ch||first)&&GR.c===c&&cur().v==='grc'&&!c.sr)grPaint()}
 catch(e){if(e&&e.code===403){c.rdOff=1;if(GR.c===c&&cur().v==='grc'&&!c.sr)grPaint()}}}
/* רשימת עובדים פעילים (מנהל בלבד): עובד לא פעיל לא נספר בחישוב הוי */
async function grSact(){if(!fbAdmin()||GR.sact!==undefined)return;GR.sact=null;
 try{const j=await fsx('/staff?pageSize=300'),o={};((j&&j.documents)||[]).forEach(d=>{const f=fvj({mapValue:d})||{};o[idOf(d)]=f.active===true});GR.sact=o;const c=GR.c;if(c&&cur().v==='grc'&&!c.sr)grPaint()}catch(e){GR.sact=undefined}}
/* 29.11.2026 וי מהיר אחרי שליחה: 60 שניות בודקים אישורי קבלה כל 1.5 שניות – רק כשהשיחה פתוחה ועל המסך, ועד שכולם קראו.
   שליחה נוספת מאריכה את החלון ולא פותחת בדיקה שנייה במקביל. הבדיקה הרגילה (כל 6 שניות ב-grPoll) נשארת כמו שהיא. */
const FAST=60000,FSTEP=1500;
function grFast(c){if(!c||c.rdOff)return;c.fu=Date.now()+FAST;if(c.ft)return;
 const step=()=>{c.ft=0;if(GR.c!==c||cur().v!=='grc'||cur().a!==c.gid||Date.now()>c.fu||c.rdOff)return;
  c.ft=setTimeout(async()=>{if(!tkPend(c)){c.ft=0;return}if(!document.hidden&&!c.rb){c.rb=1;try{await grRdLoad(c,false)}catch(e){}finally{c.rb=0}}step()},FSTEP)};
 step()}
/* "פרטי הודעה": קראו / קיבלו / עוד לא */
ACT.grInfo=el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m||!(mineId(m)||fbAdmin()))return;closeDlg();
 if(c.rdOff||!c.rdOk)return dlg('<h3>פרטי הודעה</h3><p class="note">'+(c.rdOff?'פרטי הקריאה יהיו זמינים בקרוב.':'טוען…')+'</p><button class="btn g w" data-a="closeDlg">סגור</button>');
 const R=[],D=[],N=[],wh=a=>a?dLbl(a)+' '+hm(a):'';memOf(c,m).forEach(u=>{const x=c.rd.get(u),t=x?x.t:0,d=x?Math.max(x.d,x.t):0,n=nm(u,x&&x.n)||'חבר',h=x&&x.h;
  if(t>=m.t)R.push({n,a:hAt(h,m.t,1)});else if(d>=m.t)D.push({n,a:hAt(h,m.t,0)});else N.push({n,a:0})});
 /* 30.11.2026: ליד כל שם – מתי קרא / קיבל (כמו בוואטסאפ). מסודר לפי הזמן, ומי שאין לו זמן בסוף לפי שם */
 const sec=(h,L)=>L.length?`<b>${h} (${L.length})</b><div class="card" style="padding:2px 12px;margin:4px 0 10px">${L.sort((a,b)=>(a.a&&b.a)?a.a-b.a:a.a?-1:b.a?1:a.n.localeCompare(b.n,'he')).map(o=>`<div class="gr-mem" style="display:flex;justify-content:space-between;gap:8px"><span>${esc(o.n)}</span>${o.a?`<span class="note" style="margin:0;white-space:nowrap">${esc(wh(o.a))}</span>`:''}</div>`).join('')}</div>`:'';
 const AK=m.rq&&c.v&&c.v.get(m.id)?[...c.v.get(m.id)].filter(([u,x])=>x.ak).map(([u,x])=>({n:nm(u,x.n)||'חבר',a:x.t})):[],akH=m.rq?`<b>📢 אישרו קריאה (${AK.length})</b><div class="card" style="padding:2px 12px;margin:4px 0 10px">${AK.length?AK.map(o=>`<div class="gr-mem" style="display:flex;justify-content:space-between"><span>${esc(o.n)}</span><span class="note" style="margin:0">${esc(wh(o.a))}</span></div>`).join(''):'<p class="note">עוד אף אחד</p>'}</div>`:'';
 dlg(`<h3>פרטי הודעה</h3>${akH}${sec('<span style="color:#3aa8ff">✓✓</span> קראו',R)}${sec('✓✓ קיבלו',D)}${sec('עוד לא',N)}${R.length+D.length+N.length?'':'<p class="note">אין חברים נוספים בקבוצה.</p>'}<button class="btn g w" data-a="closeDlg">סגור</button>`)};
/* ---- נוכחות בראש השיחה: pres/{uid}; 403 = מוסתרת ---- */
function prH(c){if(c.prOff||!c.pr)return '';const now=Date.now();
 return(c.g.mem||[]).filter(u=>u!==SY.uid).map(u=>{const x=c.pr[u],n=nm(u,x&&x.e)||(x&&x.n)||'חבר';
  const on=!!(x&&x.on&&now-x.t<300000),sub=on?'':x&&x.t?'נראה '+(dk(x.t)===dk(now)?'ב-'+hm(x.t):dk(x.t)===dk(now-DAY)?'אתמול':dLbl(x.t)):'';
  return `<span class="gr-pc"><i class="${on?'on':''}"></i>${esc(n)}${sub?`<small>${esc(sub)}</small>`:''}</span>`}).join('')}
async function grPres(c){if(c.prOff)return;
 try{const j=await fsx('/pres?pageSize=300'),o={};((j&&j.documents)||[]).forEach(d=>{const f=fvj({mapValue:d})||{};o[idOf(d)]={on:f.on===true,t:+f.t||0,n:String(f.n||'').slice(0,100),e:String(f.e||'').slice(0,100)}});c.pr=o}
 catch(e){if(e&&e.code===403)c.prOff=1;else return}
 if(GR.c===c&&cur().v==='grc'&&!c.sr){const e=$('#grpr');if(e)e.innerHTML=prH(c)}}
/* בשיחה פתוחה: הודעות חדשות כל POLL (3 שניות) כשהאפליקציה על המסך; ✓✓ כל 6 שניות (רק כשיש הודעה שעוד לא נקראה על ידי כולם),
   סימונים כל 12, הצמדה כל 30, נוכחות כל 60. ms=0 = עכשיו (התראה / חזרה לאפליקציה). השאילתה חוזרת 15 שניות אחורה (שעונים שונים בטלפונים) ומסננת כפולים */
function grPoll(c,ms){clearTimeout(c.tm);c.tm=setTimeout(async()=>{
 if(GR.c!==c||cur().v!=='grc'||cur().a!==c.gid)return;
 if(document.hidden||c.pb){grPoll(c);return}
 if(c.stale){c.pb=1;try{await grFresh(c)}finally{c.pb=0}return}
 c.pb=1;
 try{c.pt=(c.pt||0)+1;if(c.pt%10===0)grPinGet(c);if(c.pt%2===0&&tkPend(c))grRdLoad(c,false);if(c.pt%20===0)grPres(c);if(c.pt%4===0&&await grRxLoad(c,false)&&GR.c===c)grPaint();if(c.pt%4===2&&await trPoll(c)&&GR.c===c)grPaint();if(c.pt%4===1&&await edPoll(c)&&GR.c===c)grPaint('keep');if(c.pt%2===1)tyLoad(c);if(c.pt%4===3){if(await vLoad(c)&&GR.c===c)grPaint('keep');rqGate(c)}
  qFlush();
  const nw=c.msgs.reduce((a,m)=>m.pend?a:Math.max(a,m.t),0),d=await qrun('/grp/'+c.gid,{from:[{collectionId:'m'}],where:tF('GREATER_THAN',Math.max(0,nw-15000)),orderBy:[{field:{fieldPath:'t'},direction:'ASCENDING'}],limit:PAGE});
  if(GR.c===c){let ch=false;
   d.map(mOf).filter(m=>idOk(m.id)).forEach(m=>{const o=c.msgs.find(x=>x.id===m.id);if(!o){c.msgs.push(m);ch=true}else if(o.pend){Object.assign(o,m,{pend:0});ch=true}else if(m.tr&&o.tr!==m.tr){o.tr=m.tr;ch=true}});
   if(ch){c.msgs.sort((x,y)=>(x.pend?1:0)-(y.pend?1:0)||x.t-y.t);grPaint();grMark()}}}
 catch(e){}finally{c.pb=0}
 grPoll(c)},ms===undefined?POLL:ms)}
/* תמלול שהגיע אחרי ההודעה (נכתב בשרת): בודקים עד 3 הודעות קוליות בלי תמלול מ-5 הדקות האחרונות */
async function trPoll(c){const L=c.msgs.filter(m=>m.k==='aud'&&!m.tr&&!m.pend&&Date.now()-m.t<5*60000&&TRW[m.id]!==1).slice(-3);let ch=false;
 for(const m of L){try{const n=mOf(await fsx('/grp/'+c.gid+'/m/'+m.id));if(n.tr){m.tr=n.tr;ch=true}}catch(e){}}return ch}
/* ---- תור שליחה (טקסט): ההודעה מופיעה מיד עם 🕓, נשלחת ברקע; בלי רשת – נשארת בתור (גם במכשיר) ונשלחת כשהרשת חוזרת.
   אותו מזהה הודעה בכל ניסיון (documentId), ולכן "כבר קיים" (409) = נשלחה. t נקבע בכל ניסיון מחדש (החוקים דורשים זמן אמת ±2 דקות) ---- */
const qSave=()=>cPut('q',GR.q.map(x=>({gid:x.gid,mid:x.mid,txt:x.txt,re:x.re||null,t:x.t,mn:x.mn||[],rq:!!x.rq})));
function qMine(c){GR.q.filter(x=>x.gid===c.gid&&!c.msgs.some(m=>m.id===x.mid)).forEach(x=>c.msgs.push({id:x.mid,by:SY.uid,byN:fbBy(),t:x.t,k:'t',txt:x.txt,vp:'',vs:0,vb:0,re:reOf(x.re),fw:false,pend:1}))}
const netErr=e=>!e||e.offline||!e.code||e.code===429||e.code>=500;
function qFlush(){if(!on()||!GR.q.length)return;GR.q.forEach(x=>{if(!x.busy)qSend(x)})}
async function qSend(x){x.busy=1;let ok=false,bad=null;const t=Date.now();
 try{const f={by:sv(SY.uid),byN:sv(fbBy().slice(0,100)),t:iv(t),k:sv('t'),txt:sv(x.txt)},re=reOf(x.re);
  if(re)f.re={mapValue:{fields:{mid:sv(re.mid),txt:sv(cut120(re.txt)),byN:sv(String(re.byN||'').slice(0,100)),k:sv(re.k)}}};
  if(Array.isArray(x.mn)&&x.mn.length&&!GR.mnOff)f.mn={arrayValue:{values:x.mn.slice(0,20).map(sv)}};if(x.rq&&!GR.mnOff)f.rq=bv(true);
  try{await fsx('/grp/'+x.gid+'/m?documentId='+encodeURIComponent(x.mid),{method:'POST',body:JSON.stringify({fields:f})});ok=true}catch(e){if(!(e&&e.code===403&&(f.mn||f.rq)))throw e;GR.mnOff=1;delete f.mn;delete f.rq}
  if(!ok){await fsx('/grp/'+x.gid+'/m?documentId='+encodeURIComponent(x.mid),{method:'POST',body:JSON.stringify({fields:f})});ok=true}}
 catch(e){if(e&&e.code===409)ok=true;else if(!netErr(e))bad=e}
 x.busy=0;if(!ok&&!bad)return;
 GR.q=GR.q.filter(y=>y!==x);qSave();
 const c=GR.c;if(!c||c.gid!==x.gid)return;const m=c.msgs.find(y=>y.id===x.mid);if(!m)return;
 if(ok){if(m.pend){m.pend=0;m.t=Math.max(t,m.t)}grPaint();grMark();grFast(c);return}
 /* נדחה בשרת (למשל אין הרשאה): ההודעה יורדת מהמסך והטקסט חוזר לתיבה */
 c.msgs=c.msgs.filter(y=>y!==m);if(!String(c.draft||'').trim()){c.draft=x.txt;grComp()}grPaint();toast('ההודעה לא נשלחה: '+tkErr(bad))}
ACT.grMore=async()=>{const c=GR.c;if(!c||!c.msgs.length||c.loading)return;c.loading=1;
 try{const d=await qrun('/grp/'+c.gid,{from:[{collectionId:'m'}],where:tF('LESS_THAN',c.msgs[0].t),orderBy:[{field:{fieldPath:'t'},direction:'DESCENDING'}],limit:PAGE});
  const old=d.map(mOf).filter(m=>idOk(m.id)&&!c.msgs.some(x=>x.id===m.id)).reverse();c.msgs=old.concat(c.msgs);c.more=d.length>=PAGE}catch(e){toast(tkErr(e))}
 c.loading=0;grPaint('keep')};
/* תמונות: נטענות רק כשהן מתקרבות למסך (IntersectionObserver), ונשמרות בזיכרון */
let IO=null;
function grImgs(){const c=GR.c;if(!c)return;const els=[...document.querySelectorAll('#grmsgs [data-gimg]')];if(!els.length)return;
 if(typeof IntersectionObserver==='undefined'){els.forEach(e=>grImgGet(c.gid,e.dataset.gimg));return}
 if(IO)IO.disconnect();IO=new IntersectionObserver(es=>es.forEach(x=>{if(x.isIntersecting){IO.unobserve(x.target);grImgGet(c.gid,x.target.dataset.gimg)}}),{rootMargin:'300px'});els.forEach(e=>IO.observe(e))}
const imgBusy={};
async function grImgGet(gid,mid){const k=gid+'/'+mid;if(GR.img[k]||imgBusy[k]||!idOk(mid))return;imgBusy[k]=1;
 try{let du=await cGet('i:'+k);if(!imgOk(du)){const d=await fsx('/grp/'+gid+'/m/'+mid+'/p/1');du=gv(d,'img');if(!imgOk(du))throw 0;imPut(k,du)}GR.img[k]=du;delete GR.img['x'+k]}catch(e){GR.img['x'+k]=1}
 finally{delete imgBusy[k]}
 if(GR.c&&GR.c.gid===gid){grPaint();srPaint()}}
ACT.grImg=el=>{const c=GR.c;if(!c)return;const k=c.gid+'/'+el.dataset.id;if(GR.img[k])return viewImg(null,'LargePami_group',GR.img[k]);delete GR.img['x'+k];grImgGet(c.gid,el.dataset.id)};
/* סרטון: Storage דורש כותרת הרשאה, ולכן מורידים ל-blob ומנגנים ב-<video> (עד 30MB, רק בלחיצה) */
ACT.grVid=async el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m||!m.vp)return;
 if(Date.now()-m.t>90*DAY){m.gone=1;return grPaint()}
 toast('טוען את הסרטון…');
 try{const r=await stGet(m.vp,'video/mp4');
  if(r.status===404){m.gone=1;grPaint();return}if(!r.blob)throw new Error('HTTP '+r.status);
  const bl=r.blob;if(GR.vu)URL.revokeObjectURL(GR.vu);GR.vu=URL.createObjectURL(bl);
  const o=document.getElementById('viewer');if(o)o.remove();const v=document.createElement('div');v.id='viewer';
  v.innerHTML=`<div class="vbar"><button class="btn" data-a="grVidX">חזרה</button></div><div class="vimg"><video controls autoplay playsinline src="${esc(GR.vu)}" style="max-width:100%;max-height:80vh"></video></div>`;document.body.append(v)}
 catch(e){toast(e&&e.offline?e.message:'לא הצלחנו לפתוח את הסרטון')}};
ACT.grVidX=()=>{const v=document.getElementById('viewer');if(v){const e=v.querySelector('video');if(e){try{e.pause();e.removeAttribute('src');e.load()}catch(x){}}v.remove()}if(GR.vu){URL.revokeObjectURL(GR.vu);GR.vu=''}};
INP.grDraft=el=>{const c=GR.c;if(c)c.draft=el.value;grFit(el);if(c){try{mnBar(c,el);if(el.value)tyPing(c)}catch(e){}}};
/* שליחה */
const newMid=()=>{const m=uid();return idOk(m)?m:'m'+Date.now().toString(36)};
async function grPost(c,k,txt,x){
 const mid=x&&x.mid||newMid(),f={by:sv(SY.uid),byN:sv(fbBy().slice(0,100)),t:iv(Date.now()),k:sv(k),txt:sv(txt)};
 if(x&&x.vp){f.vp=sv(x.vp);f.vs=iv(x.vs);f.vb=iv(x.vb)}
 if(x&&x.fp){f.fp=sv(x.fp);f.fs=iv(x.fs);f.fm=sv(x.fm);if(k==='file')f.fn=sv(x.fn);if(k==='aud'){f.dur=iv(x.dur);delete f.txt}}/* הודעה קולית – בלי txt (חוזה) */
 const re=x&&x.re||null;if(re)f.re={mapValue:{fields:{mid:sv(re.mid),txt:sv(cut120(re.txt)),byN:sv(String(re.byN||'').slice(0,100)),k:sv(re.k)}}};if(x&&x.fw)f.fw=bv(true);
 await fsx('/grp/'+c.gid+'/m?documentId='+encodeURIComponent(mid),{method:'POST',body:JSON.stringify({fields:f})});
 const m={id:mid,by:SY.uid,byN:fbBy(),t:+f.t.integerValue,k,txt,vp:x&&x.vp||'',vs:x&&x.vs||0,vb:x&&x.vb||0,re:re?reOf(re):null,fw:!!(x&&x.fw)};
 if(x&&x.fp)fxOf(m,{fp:x.fp,fs:x.fs,fm:x.fm,fn:x.fn,dur:x.dur});
 c.msgs.push(m);return m}
const sendDone=c=>{c.sending='';c.re=null;grComp();grPaint('bottom');grMark();grFast(c)};
const reX=c=>c.re?{re:c.re}:null;
const sendErr=(c,e)=>{c.sending='';grComp();toast(tkErr(e))};
ACT.grSend=async()=>{const c=GR.c;if(!c||c.sending||!c.ready)return;dtFlush();const tx=$('#grtx'),txt=String((tx?tx.value:c.draft)||'').trim().slice(0,2000);if(!txt)return;
 if(!fbAdmin()&&c.g.ao)return toast('רק המנהל יכול לשלוח הודעות בקבוצה הזו');
 const re=c.re?{mid:c.re.mid,txt:cut120(c.re.txt),byN:String(c.re.byN||'').slice(0,100),k:c.re.k}:null,x={gid:c.gid,mid:newMid(),txt,re,t:Date.now(),mn:mnOf(c,txt),rq:!!(fbAdmin()&&c.rqN)};c.rqN=0;TYW=0;
 GR.q.push(x);qSave();c.msgs.push({id:x.mid,by:SY.uid,byN:fbBy(),t:x.t,k:'t',txt,vp:'',vs:0,vb:0,re:reOf(re),fw:false,pend:1,mn:x.mn,rq:x.rq});
 c.draft='';if(tx)tx.value='';c.re=null;grComp();grPaint('bottom');qSend(x)};
/* 📎: תמונות וסרטונים (כמה בבת אחת, עד FMAX) – רק כשמדיה מותרת בקבוצה; איש קשר – תמיד (נשלח כטקסט) */
const FMAX=30;
ACT.grAtt=()=>{const c=GR.c;if(!c||c.sending||!canSend(c.g))return;dtFlush();const tx=$('#grtx');if(tx)c.draft=tx.value;
 dlg(`<h3>צירוף</h3>${c.g.md?`<label class="btn g w" style="margin-bottom:8px">🖼 תמונות וסרטונים<input type="file" accept="image/*,video/*" multiple data-c="grFile" hidden></label><p class="note" style="margin:-2px 0 10px">אפשר לבחור כמה ביחד (עד ${FMAX}). כל אחת נשלחת כהודעה נפרדת.</p><label class="btn g w" style="margin-bottom:8px">📄 קובץ (כל סוג, עד 25MB)<input type="file" multiple data-c="grAny" hidden></label>`:''}<button class="btn g w" data-a="grCt" style="margin-bottom:8px">👤 איש קשר</button><button class="btn g w" data-a="grQr" style="margin-bottom:8px">⚡ תשובה מהירה</button><button class="btn g w" data-a="grPoll" style="margin-bottom:8px">📊 סקר</button><button class="btn g w" data-a="grSch" style="margin-bottom:8px">⏰ הודעה מתוזמנת</button>${fbAdmin()?`<button class="btn g w" data-a="grRqTg" style="margin-bottom:8px">📢 ${c.rqN?'בטל אישור קריאה חובה':'ההודעה הבאה: אישור קריאה חובה'}</button>`:''}<button class="btn g w" data-a="grSt" style="margin-bottom:8px">🏷 סמלים</button><button class="btn g w" data-a="closeDlg">ביטול</button>`)};
const isVid=f=>/^video\//.test(f.type||'')||/\.(mp4|webm|3gp|mov)$/i.test(f.name||'');
/* תמונה אחת: מכווצים, שולחים את ההודעה ואז את התמונה. מחזיר '' או אזהרה (ההודעה נשלחה אבל התמונה לא עלתה) */
async function grImgUp(c,f,cap,x,st){
 if(f.type&&!/^image\//.test(f.type))throw Object.assign(new Error('אפשר לשלוח תמונה או סרטון בלבד'),{bad:1});
 st('מכין את התמונה…');let du;try{du=await fbShrink(await rdU(f));if(du.length>880000||!imgOk(du))throw 0}catch(e){throw Object.assign(new Error('תמונה לא תקינה או גדולה מדי'),{bad:1})}
 st('שולח…');let m;try{m=await grPost(c,'img',cap,x)}catch(e){throw new Error(tkErr(e))}GR.img[c.gid+'/'+m.id]=du;imPut(c.gid+'/'+m.id,du);
 try{await fsx('/grp/'+c.gid+'/m/'+m.id+'/p/1',{method:'PATCH',body:JSON.stringify({fields:{img:sv(du),t:iv(Date.now()),uid:sv(SY.uid)}})});return ''}catch(e2){return 'ההודעה נשלחה, אבל התמונה לא עלתה. '+tkErr(e2)}}
CHG.grFile=async el=>{let fs=[...(el.files||[])];el.value='';closeDlg();const c=GR.c;if(!fs.length||!c||c.sending||!c.g.md)return;dtFlush();
 const tx=$('#grtx');if(tx)c.draft=tx.value;
 if(fs.length>FMAX){toast('אפשר עד '+FMAX+' בבת אחת. נשלחות '+FMAX+' הראשונות.');fs=fs.slice(0,FMAX)}
 const n=fs.length;let ok=0,cap=String(c.draft||'').trim().slice(0,2000),re=c.re;const bad=[],warn=[];
 for(let i=0;i<n;i++){const f=fs[i],st=t=>{c.sending=n>1?'('+(i+1)+' מתוך '+n+') '+t:t;grComp()};
  /* הכיתוב והתשובה הולכים עם ההודעה הראשונה שנשלחת בהצלחה */
  const x=re?{re}:null;
  try{if(isVid(f))await grVidUp(c,f,cap,x,st);else{const w=await grImgUp(c,f,cap,x,st);if(w)warn.push(w)}
   ok++;if(cap||re){cap='';re=null;c.draft='';c.re=null}if(n>1)grPaint('bottom')}
  catch(e){bad.push((e&&e.message)||'השליחה נכשלה')}}
 sendDone(c);
 if(n===1){if(bad.length)toast(bad[0]);else if(warn.length)toast(warn[0]);return}
 if(!bad.length&&!warn.length)toast('✓ נשלחו '+n);
 else toast('נשלחו '+ok+' מתוך '+n+'.'+(bad.length?' '+bad.length+' לא נשלחו: '+bad[0]:' '+warn[0]))};
/* משך הסרטון נמדד ב-<video> מקומי לפני ההעלאה */
async function vidProbe(f){const url=URL.createObjectURL(f),v=document.createElement('video');v.preload='metadata';v.muted=true;v.playsInline=true;
 try{const d0=await new Promise((ok,no)=>{const bad=()=>no(new Error('לא הצלחנו לקרוא את הסרטון. נסו סרטון אחר.')),t=setTimeout(bad,10000);v.onloadedmetadata=()=>{clearTimeout(t);ok(v.duration)};v.onerror=()=>{clearTimeout(t);bad()};v.src=url});
  let d=d0;if(d===Infinity){await new Promise(ok=>{const t=setTimeout(ok,4000);v.ondurationchange=()=>{if(Number.isFinite(v.duration)){clearTimeout(t);ok()}};v.currentTime=1e101});d=v.duration}
  if(!Number.isFinite(d)||d<=0)throw new Error('לא הצלחנו לקרוא את אורך הסרטון. נסו סרטון אחר.');return d}
 finally{URL.revokeObjectURL(url);try{v.removeAttribute('src');v.load()}catch(e){}}}
async function grVidUp(c,f,cap,x,st){
 const EXT={'video/mp4':1,'video/webm':1,'video/3gpp':1};let type=String(f.type||'').split(';')[0];
 if(!type){const e=(/\.(\w+)$/.exec(f.name||'')||[])[1];type=e==='mp4'?'video/mp4':e==='webm'?'video/webm':e==='3gp'?'video/3gpp':''}
 const B=t=>Object.assign(new Error(t),{bad:1});/* bad = הסרטון לא מתאים (לא תקלה): בשיתוף נשלח במקום זה כקובץ */
 if(!EXT[type])throw B('פורמט הסרטון לא נתמך. אפשר MP4, WebM או 3GP.');
 if(f.size>VMAX)throw B('הסרטון גדול מדי (מעל 30MB). אפשר סרטון עד דקה ועד 30MB.');
 st('בודק את הסרטון…');let d;try{d=await vidProbe(f)}catch(e){throw B((e&&e.message)||'לא הצלחנו לקרוא את הסרטון')}
 if(d>VSEC+0.5)throw B('הסרטון ארוך מדי ('+Math.round(d)+' שניות). אפשר עד דקה.');
 st('מעלה את הסרטון…');
 const mid=newMid(),name=(bzB()?'b/'+SY.bizId+'/':'')+'grpv/'+c.gid+'/'+mid;
 try{const t=await tok();let r;
  try{r=await fetch(STB()+'?uploadType=media&name='+encodeURIComponent(name),{method:'POST',headers:{Authorization:'Firebase '+t,'Content-Type':type},body:f})}catch(e){throw Object.assign(new Error('אין חיבור לאינטרנט'),{offline:true})}
  if(!r.ok)throw Object.assign(new Error(r.status===403?'אין הרשאה להעלות סרטון בקבוצה הזו':'העלאת הסרטון נכשלה ('+r.status+')'),{code:r.status});
  st('שולח…');
  await grPost(c,'vid',cap,Object.assign({mid,vp:name,vs:Math.min(VSEC,Math.max(1,Math.ceil(d))),vb:f.size},x||{}))}
 catch(e){throw new Error(e&&e.code===403&&e.message?e.message:e&&e.offline?e.message:e&&e.code?tkErr(e):(e&&e.message)||'השליחה נכשלה')}}
/* ---- קובץ / הודעה קולית (26.11): קודם ההעלאה ל-Storage grpf (בלי דריסה), ורק אחר כך ההודעה – כמו בסרטון ---- */
const fType=t=>{t=String(t||'').split(';')[0].trim().toLowerCase();return t.length<=100&&/^[a-z0-9][a-z0-9.+_-]*\/[a-z0-9][a-z0-9.+_-]*$/.test(t)?t:'application/octet-stream'};
async function upF(gid,mid,b,type){const name=(bzB()?'b/'+SY.bizId+'/':'')+'grpf/'+gid+'/'+mid,t=await tok();let r;
 try{r=await fetch(STB()+'?uploadType=media&name='+encodeURIComponent(name),{method:'POST',headers:{Authorization:'Firebase '+t,'Content-Type':type},body:b})}catch(e){throw Object.assign(new Error('אין חיבור לאינטרנט'),{offline:true})}
 if(!r.ok)throw Object.assign(new Error(r.status===403?'אין הרשאה לשלוח קבצים בקבוצה הזו (ייתכן שהשרת עוד לא עודכן)':'העלאת הקובץ נכשלה ('+r.status+')'),{code:r.status});return name}
async function grFileUp(c,f,name,mime,cap,x,st){
 if(!f||!f.size)throw new Error('הקובץ ריק');if(f.size>FMAXB)throw new Error('הקובץ גדול מדי (מעל 25MB)');
 const type=fType(mime||f.type),fn=fnOk(name||f.name)||'קובץ',mid=newMid();
 st('מעלה את הקובץ…');const fp=await upF(c.gid,mid,f,type);
 st('שולח…');try{return await grPost(c,'file',cap,Object.assign({mid,fp,fn,fs:f.size,fm:type},x||{}))}catch(e){throw new Error(tkErr(e))}}
async function grAudUp(c,b,mime,d,cap,x,st){
 const type=fType(mime||b.type);if(!/^audio\//.test(type))throw Object.assign(new Error('זו לא הקלטה'),{bad:1});
 if(!b.size)throw new Error('ההקלטה ריקה');if(b.size>FMAXB)throw Object.assign(new Error('ההקלטה גדולה מדי (מעל 25MB)'),{bad:1});
 if(!(d>0)||d>AMAX+0.5)throw Object.assign(new Error('הודעה קולית עד '+AMAX/60+' דקות'),{bad:1});
 const mid=newMid();st('מעלה את ההודעה הקולית…');const fp=await upF(c.gid,mid,b,type);
 st('שולח…');let m;try{m=await grPost(c,'aud',cap,Object.assign({mid,fp,fs:b.size,fm:type,dur:Math.min(AMAX,Math.max(1,Math.ceil(d)))},x||{}))}catch(e){throw new Error(tkErr(e))}
 trGo(c.gid,m.id);return m}
/* תמלול: פונקציית השרת grTr. כישלון (גם שרת שעוד לא קיים) – בשקט, ההודעה נשארת בלי תמלול */
function trGo(gid,mid){TRW[mid]=1;const d={gid,mid};try{if(SY.sa&&SY.bizId&&bzB())d.bizId=SY.bizId}catch(e){}
 const done=tr=>{TRW[mid]=tr?0:2;const c=GR.c;if(c&&c.gid===gid){const m=c.msgs.find(x=>x.id===mid);if(m&&tr)m.tr=tr;grPaint()}};
 Promise.resolve().then(()=>window.fnCall('grpTr',d)).then(r=>done(String(r&&r.tr||'').slice(0,4000))).catch(()=>done(''))}
/* 📎 → קובץ: כל סוג, עד 25MB, נשלח כקובץ (באיכות המקורית) */
CHG.grAny=async el=>{let fs=[...(el.files||[])];el.value='';closeDlg();const c=GR.c;if(!fs.length||!c||c.sending||!c.g.md||!canSend(c.g))return;dtFlush();
 const tx=$('#grtx');if(tx)c.draft=tx.value;
 if(fs.length>FMAX){toast('אפשר עד '+FMAX+' בבת אחת. נשלחים '+FMAX+' הראשונים.');fs=fs.slice(0,FMAX)}
 const n=fs.length;let ok=0,cap=String(c.draft||'').trim().slice(0,2000),re=c.re;const bad=[];
 for(let i=0;i<n;i++){const f=fs[i],st=t=>{c.sending=n>1?'('+(i+1)+' מתוך '+n+') '+t:t;grComp()};
  try{await grFileUp(c,f,f.name,f.type,cap,re?{re}:null,st);ok++;if(cap||re){cap='';re=null;c.draft='';c.re=null}if(n>1)grPaint('bottom')}
  catch(e){bad.push((e&&e.message)||'השליחה נכשלה')}}
 sendDone(c);
 if(n===1){if(bad.length)toast(bad[0]);return}
 toast(bad.length?'נשלחו '+ok+' מתוך '+n+'. '+bad.length+' לא נשלחו: '+bad[0]:'✓ נשלחו '+n)};
/* ⋯ של הודעה (כולם): סימון, תשובה, שיתוף, העברה, שמירה בגלריה; מנהל: גם הצמדה ומחיקה */
ACT.grMenu=el=>{const c=GR.c;if(!c)return;const id=el.dataset.id,m=c.msgs.find(x=>x.id===id);if(!m)return;if(m.pend)return toast('🕓 ההודעה עוד לא נשלחה. היא תישלח מיד כשיהיה חיבור');const adm=fbAdmin(),pd=c.g.pin&&c.g.pin.mid===id;
 const r=c.rx&&c.rx.get(id),mine=r&&r.get(SY.uid)?r.get(SY.uid).e:'',I=`data-id="${esc(id)}"`,B=(a,t,cl)=>`<button class="btn ${cl||'g'} w" data-a="${a}" ${I} style="margin-bottom:8px">${t}</button>`;
 const media=m.k==='img'||(m.k==='vid'&&!m.gone&&Date.now()-m.t<=90*DAY);
 dlg(`<h3>אפשרויות הודעה</h3>${c.xoff?'':`<div class="gr-emo">${EMO.map(e=>`<button class="${e===mine?'on':''}" data-a="grReact" ${I} data-e="${e}" aria-label="סמן ${e}">${e}</button>`).join('')}</div>`}`
  +(canSend(c.g)?B('grRe','↩ השב'):'')+(mineId(m)||adm?B('grInfo','ℹ פרטי הודעה'):'')+(mTxt(m)?B('grCopy','📋 העתקת טקסט'):'')+(canEd(m)&&(m.k==='t'||m.k==='poll')&&!stOf(m)?B('grEdit','✏ עריכה'):'')+(canEd(m)?B('grDelAll','🗑 מחק לכולם','r'):'')+B('grTask','✅ הפוך למשימה')+B('grRem','⏰ תזכיר לי')+B('grStar',isStar(c.gid,id)?'☆ הסר כוכב':'⭐ סמן בכוכב')+B('grShare','📤 שיתוף')+(window.A4P&&!m.gone&&(m.k==='img'||(m.k==='file'&&!fGone(m)&&A4P.canP(m.fn,m.fm)))?B('grPr','🖨️ הדפסה'):'')+(media?B('grSelOn','☑ בחירת כמה תמונות וסרטונים'):'')+B('grFwd','↪ העבר לקבוצה אחרת')+(media?B('grGal',m.k==='img'?'⬇ שמור תמונה בגלריה':'⬇ שמור סרטון בגלריה'):(m.k==='file'||m.k==='aud')&&!fGone(m)?B('grGal','⬇ שמור במכשיר'):'')
  +(adm?B('grPin',pd?'בטל הצמדה':'📌 הצמד')+B('grDel','🗑 מחק הודעה','r'):'')+'<button class="btn g w" data-a="closeDlg">ביטול</button>')};
/* העתקת טקסט: חלון עם הטקסט שאפשר לסמן בו חלק (לחיצה ארוכה), וכפתור "העתק הכל" */
const mTxt=m=>String(m.k==='aud'?(m.tr||''):(m.txt||''));
async function cpTxt(t){try{if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(t);return true}}catch(e){}
 const a=document.createElement('textarea');a.value=t;a.setAttribute('readonly','');a.style.cssText='position:fixed;top:0;left:0;opacity:0';(document.getElementById('dlg')||document.body).append(a);a.select();let ok=false;try{ok=document.execCommand('copy')}catch(e){}a.remove();return ok}
ACT.grCopy=el=>{const c=GR.c;if(!c)return;const id=el.dataset.id,m=c.msgs.find(x=>x.id===id),t=m?mTxt(m):'';if(!t)return toast('אין טקסט להעתקה');
 dlg(`<h3>העתקת טקסט</h3><p style="color:var(--mut);font-size:.85rem;margin:0 0 6px">להעתקת חלק: לחיצה ארוכה על מילה, גוררים את הסימון ובוחרים "העתק". להעתקת הכל: הכפתור למטה.</p><div dir="auto" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:50vh;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:10px;margin-bottom:10px;background:var(--bg);-webkit-user-select:text;user-select:text;-webkit-touch-callout:default">${esc(t)}</div><button class="btn w" data-a="grCopyAll" data-id="${esc(id)}" style="margin-bottom:8px">📋 העתק הכל</button><button class="btn g w" data-a="closeDlg">סגירה</button>`)};
ACT.grCopyAll=async el=>{const c=GR.c,m=c&&c.msgs.find(x=>x.id===el.dataset.id),t=m?mTxt(m):'';if(!t)return;
 if(await cpTxt(t)){closeDlg();toast('הטקסט הועתק')}else toast('ההעתקה לא הצליחה. סמנו את הטקסט בלחיצה ארוכה ובחרו "העתק"')};
/* הצמדה: עדכון חלקי של השדה pin בלבד; שרת ישן (403) = הודעה ברורה */
ACT.grPin=async el=>{const c=GR.c;if(!c||!fbAdmin())return;closeDlg();const id=el.dataset.id,m=c.msgs.find(x=>x.id===id);if(!m)return;
 const un=c.g.pin&&c.g.pin.mid===id,q='/grp/'+c.gid+'?updateMask.fieldPaths=pin';
 try{if(un){await fsx(q,{method:'PATCH',body:JSON.stringify({fields:{}})});c.g.pin=null;toast('ההצמדה בוטלה')}
  else{const txt=m.k==='img'?'📷 תמונה':m.k==='vid'?'🎬 סרטון':m.k==='file'||m.k==='aud'?kLbl(m).slice(0,120):String(m.txt||'').replace(/\s+/g,' ').trim().slice(0,120),byN=fbBy().slice(0,100),t=Date.now(),pk=m.k==='file'||m.k==='aud'?'t':m.k;/* קובץ / הודעה קולית: ההצמדה נשמרת כטקסט (תווית) – מתאים לכללי השרת הקיימים */
   await fsx(q,{method:'PATCH',body:JSON.stringify({fields:{pin:{mapValue:{fields:{mid:sv(id),txt:sv(txt),byN:sv(byN),t:iv(t),k:sv(pk)}}}}})});c.g.pin={mid:id,txt,byN,t,k:pk};toast('ההודעה הוצמדה')}
  grPinPaint()}
 catch(e){toast(e&&e.code===403?'ההצמדה תופעל בקרוב (השרת עוד לא מוכן)':tkErr(e))}};
/* לחיצה על הפס: גלילה להודעה (טוען עמודים קודמים עד גבול סביר) והדגשה */
ACT.grPinGo=()=>{const c=GR.c;if(c&&c.g.pin)return grJump(c.g.pin.mid,'ההודעה המוצמדת לא נמצאה (ייתכן שנמחקה)')};
ACT.grJump=el=>grJump(el.dataset.id,'ההודעה המקורית לא נמצאה (ייתכן שנמחקה)');
async function grJump(id,miss){const c=GR.c;if(!c||!c.ready||!idOk(String(id||'')))return;let n=0;
 while(!c.msgs.some(x=>x.id===id)&&c.more&&n<10){if(c.loading){await new Promise(r=>setTimeout(r,100));continue}n++;await ACT.grMore()}
 if(GR.c!==c)return;const e=document.querySelector('#grmsgs [data-mid="'+id+'"]');
 if(!e)return toast(miss);
 e.scrollIntoView({block:'center',behavior:'smooth'});e.classList.add('hl');setTimeout(()=>e.classList.remove('hl'),1800)}
/* מחיקת הודעה – מנהל בלבד */
ACT.grDel=el=>{const c=GR.c;if(!c||!fbAdmin())return;const id=el.dataset.id,m=c.msgs.find(x=>x.id===id);if(!m)return;closeDlg();
 ask('למחוק את ההודעה? אי אפשר לשחזר.',async()=>{
  try{if(m.k==='img'){try{await fsx('/grp/'+c.gid+'/m/'+id+'/p/1',{method:'DELETE'})}catch(e){if(e.code!==404)throw e}}
   await fsx('/grp/'+c.gid+'/m/'+id,{method:'DELETE'});c.msgs=c.msgs.filter(x=>x.id!==id);c.rx.delete(id);grRxDel(c.gid,id);if(c.g&&c.g.pin&&c.g.pin.mid===id){delete c.g.pin;grPinPaint()}/* ההצמדה מתבטלת בשרת; מסירים מיד גם במסך */grPaint();toast('ההודעה נמחקה')}
  catch(e){toast(tkErr(e))}},'מחק')};

/* ---- סימונים (אימוג'י) – grp/{gid}/x/{mid}_{uid}. כניסה: 500 האחרונים; סקירה: לפי t עם חפיפה של 130 שניות (שעונים של מכשירים שונים) ---- */
async function grRxLoad(c,full){if(c.xoff)return false;
 try{const sq=full?{from:[{collectionId:'x'}],orderBy:[{field:{fieldPath:'t'},direction:'DESCENDING'}],limit:500}
   :{from:[{collectionId:'x'}],where:tF('GREATER_THAN',Math.max(0,c.xt-130000)),orderBy:[{field:{fieldPath:'t'},direction:'ASCENDING'}],limit:200};
  const d=await qrun('/grp/'+c.gid,sq);let ch=false;
  d.forEach(doc=>{const f=fvj({mapValue:doc})||{},mid=String(f.mid||''),u=String(f.uid||''),e=EMO.includes(f.e)?f.e:'',t=+f.t||0;if(!idOk(mid)||!idOk(u))return;
   if(t>c.xt)c.xt=t;let r=c.rx.get(mid);if(!r){r=new Map();c.rx.set(mid,r)}const o=r.get(u);if(o&&o.t>=t)return;r.set(u,{e,byN:String(f.byN||'').slice(0,100),t});ch=true});
  return ch}
 catch(e){if(e&&e.code===403)c.xoff=1;return false}}
async function grRxDel(gid,mid){try{const d=await qrun('/grp/'+gid,{from:[{collectionId:'x'}],where:{fieldFilter:{field:{fieldPath:'mid'},op:'EQUAL',value:sv(mid)}},limit:300});
 await Promise.all(d.map(x=>fsx('/grp/'+gid+'/x/'+idOf(x),{method:'DELETE'}).catch(()=>{})))}catch(e){}}
/* סימון: לחיצה על אותו אימוג'י שוב = ביטול (e=''). עדכון מיידי במסך, וחזרה אחורה אם השמירה נכשלה */
ACT.grReact=async el=>{const c=GR.c;if(!c)return;closeDlg();if(c.xoff)return toast('הסימונים יופעלו בקרוב');
 const mid=el.dataset.id,e0=el.dataset.e;if(!idOk(String(mid||''))||!EMO.includes(e0)||!c.msgs.some(x=>x.id===mid))return;
 let r=c.rx.get(mid);if(!r){r=new Map();c.rx.set(mid,r)}const old=r.get(SY.uid),e=old&&old.e===e0?'':e0,t=Date.now(),byN=fbBy().slice(0,100);
 r.set(SY.uid,{e,byN,t});grPaint();
 try{await fsx('/grp/'+c.gid+'/x/'+mid+'_'+SY.uid,{method:'PATCH',body:JSON.stringify({fields:{mid:sv(mid),uid:sv(SY.uid),byN:sv(byN),e:sv(e),t:iv(t)}})})}
 catch(x){if(old)r.set(SY.uid,old);else r.delete(SY.uid);grPaint();toast(x&&x.code===403?'לא הצלחנו לשמור את הסימון (ייתכן שהשרת עוד לא עודכן)':tkErr(x))}};
ACT.grRxWho=el=>{const c=GR.c;if(!c)return;const id=el.dataset.id,r=c.rx.get(id);if(!r)return;
 const L=[...r.entries()].filter(x=>x[1].e).sort((a,b)=>a[1].t-b[1].t);if(!L.length)return;const mine=r.get(SY.uid);
 dlg(`<h3>סימונים</h3><div class="card" style="padding:2px 12px;margin-bottom:10px">${L.map(([u,x])=>`<div class="gr-mem"><span style="font-size:1.3rem">${esc(x.e)}</span><span>${u===SY.uid?'אני':esc(nm(u,x.byN))}</span></div>`).join('')}</div>${mine&&mine.e?`<button class="btn g w" data-a="grReact" data-id="${esc(id)}" data-e="${esc(mine.e)}" style="margin-bottom:8px">הסר את הסימון שלי</button>`:''}<button class="btn g w" data-a="closeDlg">סגור</button>`)};

/* ---- תשובה להודעה: ציטוט קצר נשמר בהודעה החדשה (re) ---- */
ACT.grRe=el=>{const c=GR.c;if(!c)return;closeDlg();const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m||!canSend(c.g))return;
 const t0=$('#grtx');if(t0)c.draft=t0.value;
 const fx=m.k==='file'||m.k==='aud';/* תשובה לקובץ / הודעה קולית: הציטוט נשמר כטקסט (תווית) */
 c.re={mid:m.id,txt:cut120(fx?kLbl(m):m.txt),byN:mineId(m)?fbBy().slice(0,100):m.byN,k:fx?'t':m.k};grComp();const t=$('#grtx');if(t)t.focus()};
ACT.grReX=()=>{const c=GR.c;if(!c)return;const t=$('#grtx');if(t)c.draft=t.value;c.re=null;grComp()};

/* ---- קבצים של הודעה: תמונה מהזיכרון (או מהשרת), סרטון מהשרת (עד 30MB, רק בלחיצה) ---- */
async function imgDu(c,m){const k=c.gid+'/'+m.id;if(GR.img[k])return GR.img[k];
 const d=await fsx('/grp/'+c.gid+'/m/'+m.id+'/p/1'),du=gv(d,'img');if(!imgOk(du))throw new Error('התמונה לא נטענה');GR.img[k]=du;return du}
/* הורדה מ-Storage. 27.11.2026: באנדרואיד ה-WebView חוסם לפעמים את התשובה (Failed to fetch) למרות שיש אינטרנט –
   ניסיון שני דרך הרכיב המובנה של Capacitor (CapacitorHttp), כמו ב-store3d-view.js. פרטי הכניסה נשלחים רק לכתובת שרת הקבצים (STB).
   מחזיר {status,blob}; זורק offline רק אם גם הניסיון השני נכשל ברשת */
async function stGet(p,mime){const u=STB()+'/'+encodeURIComponent(p)+'?alt=media',t=await tok();
 try{const r=await fetch(u,{headers:{Authorization:'Firebase '+t}});return{status:r.status,blob:r.ok?await r.blob():null}}catch(e){}
 const C=window.Capacitor,H=isNat()&&C.Plugins&&C.Plugins.CapacitorHttp;if(!H)throw Object.assign(new Error('אין חיבור לאינטרנט'),{offline:true});
 let r;try{r=await H.request({url:u,method:'GET',headers:{Authorization:'Firebase '+t},responseType:'blob'})}catch(e){throw Object.assign(new Error('אין חיבור לאינטרנט'),{offline:true})}
 if(!r||r.status!==200)return{status:r&&r.status||0,blob:null};
 const h=r.headers||{},ct=String(h['Content-Type']||h['content-type']||mime||'application/octet-stream').split(';')[0];
 const bin=atob(String(r.data||'').replace(/^data:[^,]*,/,'')),a=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)a[i]=bin.charCodeAt(i);
 return{status:200,blob:new Blob([a],{type:ct})}}
async function vidBlob(m){if(!m.vp||m.gone||Date.now()-m.t>90*DAY)throw new Error('הסרטון נמחק אחרי 90 יום');const r=await stGet(m.vp,'video/mp4');
 if(r.status===404){m.gone=1;throw new Error('הסרטון כבר לא קיים')}if(!r.blob)throw new Error('הסרטון לא נטען ('+r.status+')');return r.blob}
const vType=b=>{const t=String(b&&b.type||'').split(';')[0];return /^video\/(mp4|webm|3gpp)$/.test(t)?t:'video/mp4'};
const vExt=t=>t==='video/webm'?'.webm':t==='video/3gpp'?'.3gp':'.mp4';
const fnm=()=>'LargePami_'+new Date().toISOString().slice(0,19).replace(/[-:T]/g,'');
async function fBlob(m){if(fGone(m))throw new Error(m.k==='aud'?'ההודעה הקולית נמחקה אחרי 90 יום':'הקובץ נמחק אחרי 90 יום');const r=await stGet(m.fp,m.fm);
 if(r.status===404){m.gone=1;throw new Error('הקובץ כבר לא קיים')}if(!r.blob)throw new Error('הקובץ לא נטען ('+r.status+')');return r.blob}
const AEXT={'audio/webm':'.webm','audio/mp4':'.m4a','audio/ogg':'.ogg','audio/mpeg':'.mp3','audio/aac':'.aac','audio/wav':'.wav','audio/x-wav':'.wav','audio/3gpp':'.3gp','audio/amr':'.amr'};
/* שם לשמירה / שיתוף: בלי תווים שאסורים בשם קובץ */
const safeFn=n=>String(n||'').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'_').trim().slice(0,120)||fnm();
async function mFile(c,m){if(m.k==='file'||m.k==='aud'){const b=await fBlob(m),mime=m.fm||b.type||'application/octet-stream';return{b,name:m.k==='file'?safeFn(m.fn):fnm()+(AEXT[mime]||'.webm'),mime}}
 if(m.k==='img'){const b=du2b(await imgDu(c,m));return{b,name:fnm()+(MEXT[b.type]||'.jpg'),mime:b.type||'image/jpeg'}}
 const b=await vidBlob(m),mime=vType(b);return{b,name:fnm()+vExt(mime),mime}}

/* ---- שיתוף מחוץ לאפליקציה: חלון השיתוף של הטלפון (וואטסאפ, מייל…) ---- */
async function shareTxt(txt){const C=window.Capacitor;
 if(isNat()&&C.Plugins.Share){try{await C.Plugins.Share.share({text:txt,dialogTitle:'שיתוף ההודעה'})}catch(e){if(!/cancel/i.test(String(e&&e.message)))toast('השיתוף נכשל')}return}
 if(navigator.share){try{await navigator.share({text:txt})}catch(e){}return}
 try{await navigator.clipboard.writeText(txt);toast('ההודעה הועתקה')}catch(e){toast('השיתוף לא נתמך במכשיר הזה')}}
async function shareFile(o,txt){const C=window.Capacitor;if(window.A4P&&A4P.take())return A4P.file(o.name,o.b,o.mime);
 if(isNat()&&C.Plugins.Filesystem&&C.Plugins.Share){const r=await C.Plugins.Filesystem.writeFile({path:o.name,data:u8b64(new Uint8Array(await o.b.arrayBuffer())),directory:'CACHE'});
  const a={title:o.name,url:r.uri,dialogTitle:'שיתוף'};if(txt)a.text=txt;try{await C.Plugins.Share.share(a)}catch(e){if(!/cancel/i.test(String(e&&e.message)))throw e}return}
 if(typeof File==='function'&&navigator.canShare&&navigator.share){const f=new File([o.b],o.name,{type:o.mime});if(navigator.canShare({files:[f]})){try{await navigator.share(txt?{files:[f],text:txt}:{files:[f]})}catch(e){if(!e||e.name!=='AbortError')throw e}return}}
 await saveFile(o.name,o.b,o.mime)}
ACT.grPr=el=>{el.dataset.x='grShare';return ACT.a4As(el)}; // 23.12.2026: הדפסה (a4-print.js)
ACT.grShare=async el=>{const c=GR.c;if(!c)return;closeDlg();const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m)return;
 try{if(m.k==='t')return await shareTxt(m.txt);toast(m.k==='vid'?'מכין את הסרטון לשיתוף…':m.k==='img'?'מכין את התמונה לשיתוף…':'מכין את הקובץ לשיתוף…');await shareFile(await mFile(c,m),m.txt)}
 catch(e){if(m.gone)grPaint();toast(e&&e.message?e.message:'השיתוף נכשל')}};

/* ---- שמירה בגלריה: SaveFile.gallery (אנדרואיד 10 ומעלה, תיקיית LargePami בתמונות/בסרטונים).
   APK ישן בלי gallery, או אנדרואיד ישן – חלון "שמירה בשם" (SaveFile.save). בדפדפן – הורדה ---- */
async function galSave(o,q){const C=window.Capacitor,T=t=>{if(!q)toast(t)};if(!isNat()){await saveFile(o.name,o.b,o.mime);return ''}
 const data=u8b64(new Uint8Array(await o.b.arrayBuffer())),P=C.Plugins.SaveFile;
 if(P&&typeof P.gallery==='function'){try{await P.gallery({filename:o.name,mime:o.mime,data});T('✓ נשמר בגלריה');return ''}
  catch(e){const s=String(e&&(e.message||e));if(!/not implemented|unimplemented|old_android/i.test(s)){T('השמירה נכשלה: '+s);return 'השמירה נכשלה: '+s}}}
 if(P){try{await P.save({filename:o.name,mime:o.mime,data});T('✓ נשמר במכשיר');return ''}catch(e){const s=String(e&&(e.message||e)),t=/cancel/i.test(s)?'השמירה בוטלה':'השמירה נכשלה: '+s;T(t);return t}}
 await saveFile(o.name,o.b,o.mime);return ''}
ACT.grGal=async el=>{const c=GR.c;if(!c)return;closeDlg();const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m||m.k==='t')return;
 try{if(m.k==='file'||m.k==='aud'){toast('מוריד…');const o=await mFile(c,m);await saveFile(o.name,o.b,o.mime);return}
  toast(m.k==='vid'?'מוריד את הסרטון…':'שומר…');await galSave(await mFile(c,m))}
 catch(e){if(m.gone)grPaint();toast(e&&e.message?e.message:'השמירה נכשלה')}};

/* ---- בחירה של כמה תמונות וסרטונים: שיתוף ביחד / שמירה ביחד בגלריה (עד FMAX) ---- */
const selPaint=()=>{const c=GR.c;if(!c||cur().v!=='grc')return;const t=$('#grtop');if(t)t.innerHTML=topH(c)};
ACT.grSelOn=el=>{const c=GR.c;if(!c)return;closeDlg();const m=c.msgs.find(x=>x.id===el.dataset.id);c.sel=new Set(m&&selOk(m)?[m.id]:[]);selPaint();grPaint('keep')};
ACT.grSelX=()=>{const c=GR.c;if(!c)return;c.sel=null;selPaint();grPaint('keep')};
function selTap(b){const c=GR.c,id=b.dataset.mid,m=c&&c.msgs.find(x=>x.id===id);if(!m)return;
 if(!selOk(m))return toast('אפשר לבחור רק תמונות וסרטונים');
 if(c.sel.has(id))c.sel.delete(id);else{if(c.sel.size>=FMAX)return toast('אפשר לבחור עד '+FMAX);c.sel.add(id)}
 b.classList.toggle('pk',c.sel.has(id));selPaint()}
/* הקבצים לפי סדר ההודעות; שם ייחודי לכל קובץ */
async function selFiles(c,what){const L=c.msgs.filter(m=>c.sel.has(m.id)),out=[],bad=[];let sz=0;
 for(let i=0;i<L.length;i++){toast(what+' '+(i+1)+' מתוך '+L.length+'…');
  try{const o=await mFile(c,L[i]);o.name=o.name.replace(/(\.\w+)$/,'_'+(i+1)+'$1');sz+=o.b.size;if(sz>150*1024*1024){bad.push('גדול מדי ביחד – בחרו פחות סרטונים');break}out.push(o)}
  catch(e){bad.push((e&&e.message)||'לא נטען')}}
 if(L.some(m=>m.gone))grPaint('keep');return{out,bad,n:L.length}}
ACT.grSelShare=async()=>{const c=GR.c;if(!c||!c.sel||!c.sel.size||c.selBusy)return;c.selBusy=1;
 try{const{out,bad,n}=await selFiles(c,'מכין את הקבצים');if(!out.length)return toast(bad[0]||'השיתוף נכשל');
  if(window.A4P&&A4P.take()){c.sel=null;selPaint();grPaint('keep');return A4P.files(out)}
  const C=window.Capacitor;
  if(isNat()&&C.Plugins.Filesystem&&C.Plugins.Share){const uris=[];for(const o of out){const r=await C.Plugins.Filesystem.writeFile({path:o.name,data:u8b64(new Uint8Array(await o.b.arrayBuffer())),directory:'CACHE'});uris.push(r.uri)}
   try{await C.Plugins.Share.share({files:uris,dialogTitle:'שיתוף'})}catch(e){if(/cancel/i.test(String(e&&e.message)))return;throw e}}
  else{const fs=typeof File==='function'?out.map(o=>new File([o.b],o.name,{type:o.mime})):[];
   if(fs.length&&navigator.canShare&&navigator.share&&navigator.canShare({files:fs})){try{await navigator.share({files:fs})}catch(e){if(e&&e.name==='AbortError')return;throw e}}
   else for(const o of out)await saveFile(o.name,o.b,o.mime)}
  if(bad.length)toast('שותפו '+out.length+' מתוך '+n+'. '+bad[0]);c.sel=null;selPaint();grPaint('keep')}
 catch(e){toast(e&&e.message?'השיתוף נכשל: '+e.message:'השיתוף נכשל')}
 finally{c.selBusy=0}};
ACT.grSelGal=async()=>{const c=GR.c;if(!c||!c.sel||!c.sel.size||c.selBusy)return;c.selBusy=1;
 try{const{out,bad,n}=await selFiles(c,'מוריד');let ok=0;
  for(const o of out){const e=await galSave(o,1);if(e)bad.push(e);else ok++}
  toast(ok===n?'✓ נשמרו '+n+' בגלריה':'נשמרו '+ok+' מתוך '+n+(bad.length?'. '+bad[0]:''));if(ok){c.sel=null;selPaint();grPaint('keep')}}
 catch(e){toast(e&&e.message?e.message:'השמירה נכשלה')}
 finally{c.selBusy=0}};

/* ---- איש קשר: בחירה מאנשי הקשר בטלפון (תוסף LpContact, בלי הרשאה), או הקלדה ידנית (APK ישן / דפדפן) ---- */
const ctNum=p=>{p=String(p||'').trim();const plus=p[0]==='+',d=p.replace(/\D/g,'');return d.length>=5&&d.length<=15?(plus?'+':'')+d:''};
function ctForm(name,phone,note){dlg(`<h3>👤 שליחת איש קשר</h3>${note?`<p class="note">${esc(note)}</p>`:''}<label class="f"><span>שם</span><input id="grctn" maxlength="60" value="${esc(name||'')}" autocomplete="off"></label><label class="f"><span>מספר טלפון</span><input id="grctp" type="tel" dir="ltr" maxlength="25" value="${esc(phone||'')}" autocomplete="off"></label><button class="btn w" data-a="grCtSend" style="margin:10px 0 8px">שלח</button><button class="btn g w" data-a="closeDlg">ביטול</button>`)}
ACT.grCt=async()=>{const c=GR.c;if(!c||c.sending||!canSend(c.g))return;closeDlg();const P=ctP();
 if(!P)return ctForm('','',isNat()?'בחירה מאנשי הקשר תעבוד אחרי עדכון האפליקציה. בינתיים אפשר להקליד.':'');
 try{const r=await P.pick();ctForm(String(r&&r.name||'').slice(0,60),String(r&&r.phone||'').slice(0,25))}
 catch(e){if(!/cancel/i.test(String(e&&(e.message||e))))ctForm('','','לא הצלחנו לפתוח את אנשי הקשר. אפשר להקליד.')}};
ACT.grCtSend=async()=>{const c=GR.c;if(!c||c.sending||!canSend(c.g))return;
 const ph=String(($('#grctp')||{}).value||'').trim(),num=ctNum(ph);if(!num)return toast('מספר הטלפון לא תקין');
 const name=(String(($('#grctn')||{}).value||'').replace(/\s+/g,' ').trim()||num).slice(0,60),txt='👤 איש קשר: '+name+'\n📞 '+ph.replace(/[^\d+\- ()]/g,'').slice(0,25);
 if(!CTRX.test(txt))return toast('מספר הטלפון לא תקין');closeDlg();c.sending='שולח…';grComp();
 try{await grPost(c,'t',txt,reX(c));sendDone(c)}catch(e){sendErr(c,e)}};
const ctMsg=el=>{const c=GR.c,m=c&&c.msgs.find(x=>x.id===el.dataset.id);return m?ctOf(m):null};
ACT.grCall=el=>{const ct=ctMsg(el),n=ct&&ctNum(ct.phone);if(n)window.open('tel:'+n,'_system')};
/* וואטסאפ: מספר שמתחיל ב-0 נחשב ישראלי (972) */
ACT.grWa=el=>{const ct=ctMsg(el);let n=ct&&ctNum(ct.phone);if(!n)return;n=n[0]==='+'?n.slice(1):n[0]==='0'?'972'+n.slice(1):n;window.open('https://wa.me/'+n,'_system')};
ACT.grCtSave=async el=>{const ct=ctMsg(el),P=ctP();if(!ct||!P)return;try{await P.save({name:ct.name,phone:ctNum(ct.phone)})}catch(e){toast('לא נמצאה אפליקציית אנשי קשר')}};

/* ---- העברה לקבוצה אחרת: רק לקבוצה שמותר לי לשלוח בה (ולמדיה – רק כשמדיה מותרת שם). ההודעה החדשה מסומנת fw ---- */
ACT.grFwd=async el=>{const c=GR.c;if(!c)return;closeDlg();const id=el.dataset.id,m=c.msgs.find(x=>x.id===id);if(!m)return;
 if(GR.L===null){if(GR.busy)return toast('טוען קבוצות, נסו שוב בעוד רגע');toast('טוען קבוצות…');await grLoad()}
 const L=(GR.L||[]).filter(g=>g.id!==c.gid&&canSend(g)&&(m.k==='t'||g.md));
 if(!L.length)return toast(m.k==='t'?'אין קבוצה אחרת שאפשר להעביר אליה':'אין קבוצה אחרת שאפשר לשלוח אליה תמונות וסרטונים');
 dlg(`<h3>העברה לקבוצה</h3>${L.map(g=>`<button class="li gr-row" data-a="grFwdGo" data-id="${esc(id)}" data-g="${esc(g.id)}">${grAvatar(g.name)}<div class="t"><b>${esc(g.name)}</b></div></button>`).join('')}<button class="btn g w" data-a="closeDlg" style="margin-top:8px">ביטול</button>`)};
ACT.grFwdGo=async el=>{const c=GR.c;if(!c||c.fwd)return;const m=c.msgs.find(x=>x.id===el.dataset.id),g=(GR.L||[]).find(x=>x.id===el.dataset.g);closeDlg();
 if(!m||!g||!canSend(g)||(m.k!=='t'&&!g.md))return;c.fwd=1;const tc={gid:g.id,msgs:[]};
 try{if(m.k==='t')await grPost(tc,'t',m.txt,{fw:1});
  else if(m.k==='img'){toast('מעביר את התמונה…');const du=await imgDu(c,m),nm=await grPost(tc,'img',m.txt,{fw:1});
   await fsx('/grp/'+g.id+'/m/'+nm.id+'/p/1',{method:'PATCH',body:JSON.stringify({fields:{img:sv(du),t:iv(Date.now()),uid:sv(SY.uid)}})})}
  else if(m.k==='file'||m.k==='aud'){toast('מעביר…');const b=await fBlob(m),type=fType(m.fm||b.type),mid=newMid(),fp=await upF(g.id,mid,b,type);
   await grPost(tc,m.k,m.txt,{mid,fp,fs:b.size,fm:type,fn:m.fn,dur:m.dur,fw:1})}
  else{toast('מעביר את הסרטון…');const b=await vidBlob(m),type=vType(b);if(b.size>VMAX)throw new Error('הסרטון גדול מדי');
   const mid=newMid(),name=(bzB()?'b/'+SY.bizId+'/':'')+'grpv/'+g.id+'/'+mid,t=await tok();let r;
   try{r=await fetch(STB()+'?uploadType=media&name='+encodeURIComponent(name),{method:'POST',headers:{Authorization:'Firebase '+t,'Content-Type':type},body:b})}catch(e){throw new Error('אין חיבור לאינטרנט')}
   if(!r.ok)throw new Error(r.status===403?'אין הרשאה לשלוח סרטון בקבוצה הזו':'העלאת הסרטון נכשלה ('+r.status+')');
   await grPost(tc,'vid',m.txt,{mid,vp:name,vs:Math.min(VSEC,Math.max(1,m.vs||1)),vb:b.size,fw:1})}
  GR.at=0;toast('הועבר לקבוצה '+g.name)}
 catch(e){if(m.gone)grPaint();toast(e&&e.code===403?'אין הרשאה להעביר לקבוצה הזו (ייתכן שהשרת עוד לא עודכן)':e&&e.code?tkErr(e):(e&&e.message)||'ההעברה נכשלה')}
 finally{c.fwd=0}};

/* ---- הכתבה קולית (19.11): זיהוי הדיבור של הטלפון (תוסף LpSpeech, כמו במזכירה – בלי שרת ובלי עלות).
   המילים נכתבות בתיבה תוך כדי דיבור; בזמן ההקלטה התיבה לקריאה בלבד. אחרי "עצור" עורכים ושולחים בלחיצה (לא נשלח לבד).
   לא נשמרת הקלטה – רק הטקסט. עד 3 דקות להקלטה אחת. ---- */
const DT={on:0,P:null,hs:[],base:'',fin:'',par:'',tm:0,st:0,t0:0,gid:'',stp:0};
const DTE={perm:'אין הרשאה למיקרופון. אפשרו לאפליקציה גישה למיקרופון בהגדרות הטלפון ונסו שוב.',net:'זיהוי הדיבור צריך חיבור לאינטרנט. בדקו את החיבור ונסו שוב, או הקלידו.',lang:'זיהוי דיבור בעברית לא זמין בטלפון הזה. אפשר להקליד.',audio:'המיקרופון תפוס או לא זמין.',silence:'לא שמעתי דיבור. נסו שוב.',fail:'זיהוי הדיבור נעצר. אפשר להמשיך להקליד או להקליט שוב.'};
/* 28.11.2026: בטלפונים מסוימים משפט מסתיים בלי "final" (או שהטקסט החלקי מתאפס באמצע הדיבור), והמילים נמחקו – נשארו רק השניות האחרונות.
   עכשיו: כשמתחיל משפט חדש, או כשהטקסט החלקי החדש קצר בהרבה ולא ממשיך את הקודם – הקודם נשמר לפני שמחליפים. */
const gpPar=(S,t)=>{const o=String(S.par||'').trim(),n=String(t||'').trim();if(o&&n&&n.length<o.length*0.6&&o.split(/\s+/)[0]!==n.split(/\s+/)[0])S.fin=(S.fin?S.fin+' ':'')+o;S.par=n};
const gpKeep=S=>{const o=String(S.par||'').trim();if(o)S.fin=(S.fin?S.fin+' ':'')+o;S.par=''};
async function spP(){const C=window.Capacitor,P=C&&C.Plugins&&C.Plugins.LpSpeech;if(!P||!isNat()||(C.isPluginAvailable&&!C.isPluginAvailable('LpSpeech')))return null;
 try{const r=await P.available();return r&&r.ok?P:null}catch(e){return null}}
const dtTxt=()=>[DT.base,DT.fin,DT.par].map(x=>String(x||'').trim()).filter(Boolean).join(' ').slice(0,2000);
function dtShow(){const c=GR.c;if(!DT.on||!c||c.gid!==DT.gid)return;const v=dtTxt();c.draft=v;const t=$('#grtx');if(t){t.readOnly=true;if(t.value!==v)t.value=v;grFit(t);try{t.scrollTop=t.scrollHeight}catch(e){}}}
function dtOff(){clearInterval(DT.tm);clearTimeout(DT.st);const hs=DT.hs||[];DT.hs=[];hs.forEach(h=>{try{h&&h.remove&&h.remove()}catch(e){}});Object.assign(DT,{on:0,P:null,stp:0})}
function dtEnd(code){if(!DT.on)return;const v=dtTxt(),got=v.trim()!==String(DT.base||'').trim(),gid=DT.gid;dtOff();const c=GR.c;
 if(c&&c.gid===gid){c.draft=v;grComp();const t=$('#grtx');if(t){t.focus();try{t.setSelectionRange(v.length,v.length)}catch(e){}}}
 if(code&&code!=='pause'&&(code!=='silence'||!got))toast(DTE[code]||DTE.fail);else if(got)toast('אפשר לערוך את הטקסט ואז לשלוח')}
function dtStop(){if(!DT.on||DT.stp)return;DT.stp=1;const P=DT.P;try{P.stop().catch(()=>dtEnd(''))}catch(e){dtEnd('')}DT.st=setTimeout(()=>dtEnd(''),4000)}
/* שליחה או יציאה באמצע הקלטה: עוצרים מיד ושומרים את מה שנכתב */
function dtFlush(){if(!DT.on)return;const v=dtTxt(),gid=DT.gid;try{DT.P&&DT.P.cancel().catch(()=>{})}catch(e){}dtOff();const c=GR.c;if(c&&c.gid===gid){c.draft=v;const t=$('#grtx');if(t){t.readOnly=false;t.value=v;grFit(t)}}}
ACT.grMic=async()=>{const c=GR.c;if(!c||c.sending)return;if(DT.on)return dtStop();
 const P=await spP();if(!P)return toast('הקלטה עם הקלדה אוטומטית זמינה בטלפון עם הגרסה המעודכנת של האפליקציה. אפשר להקליד.');
 if(GR.c!==c||DT.on)return;const t=$('#grtx');
 Object.assign(DT,{on:1,P,base:t?t.value:c.draft,fin:'',par:'',stp:0,gid:c.gid,t0:Date.now()});
 const on=(n,fn)=>P.addListener(n,e=>{if(DT.on&&DT.P===P)fn(e||{})});
 try{DT.hs=await Promise.all([on('partial',e=>{gpPar(DT,e.text);dtShow()}),on('level',e=>{if(e.on){gpKeep(DT);dtShow()}}),on('final',e=>{const x=String(e.text||'').trim();if(x)DT.fin=(DT.fin?DT.fin+' ':'')+x;DT.par='';dtShow()}),on('end',e=>dtEnd(String(e.code||'')))]);
  grComp();dtShow();await P.start({lang:'he-IL'})}
 catch(e){const code=e&&e.code;dtOff();grComp();return toast(code==='perm'?DTE.perm:code==='na'?'אין זיהוי דיבור בטלפון הזה. אפשר להקליד.':DTE.fail)}
 DT.tm=setInterval(()=>{if(!DT.on)return;if(!GR.c||GR.c.gid!==DT.gid||cur().v!=='grc'||GR.c.sr){dtFlush();return}if(!DT.stp&&Date.now()-DT.t0>180000){toast('ההקלטה נעצרה אחרי 3 דקות');dtStop()}},500)};

/* ---- חיפוש בקבוצה (19.11): מילים, לפי שולח, לפי סוג (טקסט / תמונות / סרטונים). החיפוש רץ על ההודעות שנטענו במכשיר
   (בלי עלות שרת); "חפש גם בהודעות ישנות" טוען עוד עמודים (עד 250 בכל לחיצה). ---- */
const nrm=s=>String(s||'').toLowerCase().replace(/[֑-ׇ]/g,'');
function srRes(c){const s=c.sr,q=nrm(s.q).trim();
 return c.msgs.filter(m=>(!s.by||m.by===s.by)&&(!s.k||m.k===s.k)&&(!q||nrm(m.txt+' '+(m.fn||'')+' '+(m.tr||'')).includes(q))).slice().reverse()}
function hlTx(t,q){t=String(t||'');q=String(q||'').trim();const n=nrm(t),k=nrm(q);
 /* nrm שומר על האורך רק כשאין ניקוד; עם ניקוד – בלי הדגשה, רק קטע מההתחלה */
 if(!k||n.length!==t.length){return esc(t.slice(0,140))}
 const i=n.indexOf(k);if(i<0)return esc(t.slice(0,140));const a=Math.max(0,i-40);
 return (a?'…':'')+esc(t.slice(a,i))+'<mark>'+esc(t.slice(i,i+k.length))+'</mark>'+esc(t.slice(i+k.length,i+k.length+80))}
function srRowH(m,c){const s=c.sr,du=m.k==='img'?GR.img[c.gid+'/'+m.id]:'';
 const ic=m.k==='img'?(du?`<img src="${esc(du)}" alt="" class="gr-sth">`:`<span class="gr-sth" data-simg="${esc(m.id)}">📷</span>`):m.k==='vid'?'<span class="gr-sth">🎬</span>':m.k==='file'?'<span class="gr-sth">📎</span>':m.k==='aud'?'<span class="gr-sth">🎤</span>':'';
 const tx=m.txt?hlTx(m.txt,s.q):m.k==='file'?hlTx(m.fn,s.q):m.k==='aud'?(m.tr?hlTx(m.tr.slice(0,200),s.q):'הודעה קולית ('+dur(m.dur)+')'):(m.k==='img'?'תמונה':m.k==='vid'?'סרטון ('+dur(m.vs)+')':'');
 return `<button class="li gr-sr" data-a="grSrGo" data-id="${esc(m.id)}">${ic}<div class="t"><b>${mineId(m)?'אני':esc(nm(m.by,m.byN))}</b><span>${tx}</span></div><div class="m"><span>${esc(dLbl(m.t))}</span><span>${hm(m.t)}</span></div></button>`}
function srListH(c){const L=srRes(c),s=c.sr,any=s.q.trim()||s.by||s.k;
 const more=c.more?`<button class="btn g w" data-a="grSrMore" style="margin-top:8px"${c.loading?' disabled':''}>${c.loading?'טוען…':'חפש גם בהודעות ישנות יותר'}</button>`:'';
 if(!any)return `<p class="note">כתבו מילה לחיפוש, או בחרו שולח או סוג.</p>`;
 return `<p class="note" style="margin:0 0 6px">${L.length?L.length+' תוצאות':'לא נמצאו הודעות'}${c.more?' (בהודעות שנטענו)':''}</p>${L.slice(0,200).map(m=>srRowH(m,c)).join('')}${L.length>200?'<p class="note">מוצגות 200 התוצאות החדשות. אפשר לצמצם את החיפוש.</p>':''}${more}`}
function srH(c){const s=c.sr,who=new Map();c.msgs.forEach(m=>{if(!who.has(m.by))who.set(m.by,mineId(m)?'אני':(nm(m.by,m.byN)||'ללא שם'))});
 const ws=[...who.entries()].sort((a,b)=>a[1].localeCompare(b[1],'he')),K=[['','הכול'],['t','טקסט'],['img','📷 תמונות'],['vid','🎬 סרטונים'],['file','📎 קבצים'],['aud','🎤 קוליות']];
 return `<div class="gr-srbar"><input id="grsq" data-i="grSq" type="search" maxlength="60" placeholder="חיפוש בקבוצה…" aria-label="חיפוש" value="${esc(s.q)}" autocomplete="off" enterkeyhint="search"><button class="chip" data-a="grSrX">סגור</button></div>
 <label class="f" style="margin:8px 0"><span>שולח</span><select data-c="grSby"><option value="">כל השולחים</option>${ws.map(([u,n])=>`<option value="${esc(u)}"${u===s.by?' selected':''}>${esc(n)}</option>`).join('')}</select></label>
 <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${K.map(([k,l])=>`<button class="chip${s.k===k?' on':''}" data-a="grSk" data-k="${k}">${l}</button>`).join('')}</div><div id="grsr">${srListH(c)}</div>`}
function srPaint(){const c=GR.c;if(!c||!c.sr||cur().v!=='grc')return;const e=$('#grsr');if(e)e.innerHTML=srListH(c);srImgs()}
function srImgs(){const c=GR.c;if(!c)return;[...document.querySelectorAll('#grsr [data-simg]')].filter(e=>!GR.img['x'+c.gid+'/'+e.dataset.simg]).slice(0,40).forEach(e=>grImgGet(c.gid,e.dataset.simg))}
ACT.grSr=()=>{const c=GR.c;if(!c||!c.ready)return;dtFlush();c.sr={q:'',by:'',k:''};rerender();window.scrollTo(0,0);const i=$('#grsq');if(i)i.focus()};
ACT.grSrX=()=>{const c=GR.c;if(!c)return;c.sr=null;rerender();grImgs();window.scrollTo(0,document.documentElement.scrollHeight)};
INP.grSq=el=>{const c=GR.c;if(!c||!c.sr)return;c.sr.q=el.value;clearTimeout(c.sr.tm);c.sr.tm=setTimeout(srPaint,200)};
CHG.grSby=el=>{const c=GR.c;if(!c||!c.sr)return;c.sr.by=el.value;srPaint()};
ACT.grSk=el=>{const c=GR.c;if(!c||!c.sr)return;c.sr.k=el.dataset.k||'';document.querySelectorAll('[data-a="grSk"]').forEach(b=>b.classList.toggle('on',b===el));srPaint()};
ACT.grSrMore=async()=>{const c=GR.c;if(!c||!c.sr||c.loading)return;let n=0;
 while(c.more&&n<5&&GR.c===c&&c.sr){n++;await ACT.grMore()}
 srPaint()};
ACT.grSrGo=el=>{const c=GR.c;if(!c)return;const id=el.dataset.id;c.sr=null;rerender();grImgs();grJump(id,'ההודעה לא נמצאה')};

/* ---- קובץ והודעה קולית בשיחה (26.11) ---- */
function apPaint(){const id=AP.id||AP.busy;if(!id)return;const c=GR.c,m=c&&c.msgs.find(x=>x.id===id),e=document.querySelector('#grmsgs [data-a="grAud"][data-id="'+id+'"]');if(m&&e)e.innerHTML=audIn(m)}
function apStop(){const id=AP.id;if(AP.a){try{AP.a.pause();AP.a.removeAttribute('src');AP.a.load()}catch(e){}}if(AP.u)URL.revokeObjectURL(AP.u);Object.assign(AP,{a:null,id:'',u:''});if(id){const c=GR.c,m=c&&c.msgs.find(x=>x.id===id),e=document.querySelector('#grmsgs [data-a="grAud"][data-id="'+id+'"]');if(m&&e)e.innerHTML=audIn(m)}}
ACT.grAud=async el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m||m.k!=='aud'||AP.busy)return;
 if(AP.id===m.id&&AP.a){try{if(AP.a.paused)await AP.a.play();else AP.a.pause()}catch(e){}return apPaint()}
 apStop();if(fGone(m)){m.gone=1;return grPaint()}AP.busy=m.id;apPaint();
 try{const b=await fBlob(m);if(GR.c!==c)return;AP.u=URL.createObjectURL(b);const a=new Audio(AP.u);try{a.playbackRate=uiG().sp||1}catch(e){}Object.assign(AP,{a,id:m.id});
  a.onplay=a.onpause=apPaint;a.onended=()=>{try{a.currentTime=0}catch(e){}apPaint()};
  a.ontimeupdate=()=>{if(cur().v!=='grc'||GR.c!==c){apStop();return}const e=document.querySelector('[data-apt="'+m.id+'"]');if(e)e.textContent=dur(a.currentTime)+' / '+dur(m.dur)};
  await a.play()}
 catch(e){if(m.gone)grPaint();toast(e&&e.message&&!/play\(\)|NotAllowed|NotSupported/.test(e.message)?e.message:'לא הצלחנו להשמיע את ההודעה')}
 finally{AP.busy='';apPaint()}};
ACT.grFOpen=async el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m||m.k!=='file')return;
 try{toast('מכין את הקובץ לשיתוף…');await shareFile(await mFile(c,m),'')}catch(e){if(m.gone)grPaint();toast(e&&e.message?e.message:'הפתיחה נכשלה')}};
/* 27.11.2026: פתיחה = הקובץ נפתח באפליקציה שמתאימה לו (אקסל, קורא PDF…) דרך SaveFile.open.
   APK ישן בלי open (עדכון חי של הקוד בלי APK חדש) – חוזרים לחלון השיתוף, שגם בו אפשר לבחור אפליקציה לפתיחה */
ACT.grFView=async el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m||m.k!=='file')return;const C=window.Capacitor;
 try{toast('פותח את הקובץ…');const o=await mFile(c,m),P=isNat()&&C.Plugins.SaveFile&&C.Plugins.Filesystem?C.Plugins.SaveFile:null;
  if(P&&typeof P.open==='function'){const w=await C.Plugins.Filesystem.writeFile({path:o.name,data:u8b64(new Uint8Array(await o.b.arrayBuffer())),directory:'CACHE'});
   try{await P.open({uri:w.uri,mime:o.mime});return}catch(e){const s=String(e&&(e.message||e));if(/no_app/.test(s))return toast('אין בטלפון אפליקציה שפותחת קובץ כזה. אפשר לשתף אותו או לשמור');if(!/not implemented|unimplemented/i.test(s))throw e}}
  if(!isNat()){const u=URL.createObjectURL(o.b);window.open(u,'_blank');setTimeout(()=>URL.revokeObjectURL(u),60000);return}
  await shareFile(o,'')}catch(e){if(m.gone)grPaint();toast(e&&e.message?e.message:'הפתיחה נכשלה')}};
ACT.grFSave=async el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m||m.k!=='file')return;
 try{toast('מוריד את הקובץ…');const o=await mFile(c,m);await saveFile(o.name,o.b,o.mime)}catch(e){if(m.gone)grPaint();toast(e&&e.message?e.message:'השמירה נכשלה')}};

/* ---- 🎙 הודעה קולית (26.11): MediaRecorder (כמו בסיכום היום), עד 10 דקות. ➤ שולח (קובץ ההקלטה המקורי, audio/*), ✕ מבטל.
   יציאה מהשיחה באמצע = ביטול. אחרי השליחה – בקשת תמלול מהשרת (grTr); התמלול מוצג מתחת להודעה כשהוא מגיע ---- */
const REC={on:0,mr:null,st:null,t0:0,gid:'',x:0,tm:0,mime:''};
const recOk=()=>!!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia&&typeof MediaRecorder!=='undefined');
const recErr=e=>{const n=e&&e.name;if(n==='NotAllowedError'||n==='SecurityError')return'אין הרשאה למיקרופון. אפשר לאשר בהגדרות המכשיר.';if(n==='NotFoundError'||n==='DevicesNotFoundError')return'לא נמצא מיקרופון במכשיר.';if(n==='NotReadableError')return'המיקרופון תפוס על ידי אפליקציה אחרת.';return'לא הצלחנו להפעיל את המיקרופון.'};
function recDown(){clearInterval(REC.tm);try{REC.st&&REC.st.getTracks().forEach(t=>t.stop())}catch(e){}Object.assign(REC,{on:0,mr:null,st:null})}
function recStop(cancel){if(!REC.on)return;if(cancel)REC.x=1;clearInterval(REC.tm);const mr=REC.mr;try{if(mr&&mr.state!=='inactive')mr.stop();else{recDown();grComp()}}catch(e){recDown();grComp()}}
ACT.grRec=async()=>{const c=GR.c;if(!c||c.sending||REC.on||!c.ready||!canSend(c.g)||!c.g.md)return;if(!recOk())return toast('הקלטה לא נתמכת במכשיר הזה');dtFlush();apStop();
 const tx=$('#grtx');if(tx)c.draft=tx.value;REC.on=1;REC.gid=c.gid;REC.x=0;let st;
 try{st=await navigator.mediaDevices.getUserMedia({audio:true})}catch(e){REC.on=0;return toast(recErr(e))}
 if(GR.c!==c||cur().v!=='grc'){st.getTracks().forEach(t=>t.stop());REC.on=0;return}
 const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus','audio/ogg'].find(m=>MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(m))||'';
 let mr;try{mr=new MediaRecorder(st,mime?{mimeType:mime}:undefined)}catch(e){st.getTracks().forEach(t=>t.stop());REC.on=0;return toast('הקלטה לא נתמכת במכשיר הזה')}
 const ch=[];Object.assign(REC,{mr,st,t0:Date.now(),mime});
 mr.ondataavailable=e=>{if(e.data&&e.data.size)ch.push(e.data)};
 mr.onstop=()=>{const x=REC.x,sec=(Date.now()-REC.t0)/1000,type=String(mr.mimeType||mime||'audio/webm').split(';')[0];recDown();grComp();if(x)return;
  if(sec<1)return toast('ההקלטה קצרה מדי');if(GR.c!==c)return;
  const b=new Blob(ch,{type:/^audio\//.test(type)?type:'audio/webm'});c.sending='שולח הודעה קולית…';grComp();
  grAudUp(c,b,b.type,Math.min(AMAX,sec),'',reX(c),t=>{c.sending=t;grComp()}).then(()=>sendDone(c)).catch(e=>{c.sending='';grComp();toast((e&&e.message)||'השליחה נכשלה')})};
 st.getTracks().forEach(t=>{t.onended=()=>recStop(0)});
 try{mr.start(1000)}catch(e){recDown();return toast('לא הצלחנו להתחיל את ההקלטה')}
 REC.tm=setInterval(()=>{if(!REC.on)return;if(!GR.c||GR.c.gid!==REC.gid||cur().v!=='grc'||GR.c.sr){recStop(1);return}
  const s=(Date.now()-REC.t0)/1000;if(s>=AMAX){toast('ההקלטה הגיעה ל-10 דקות ונשלחת');recStop(0);return}const e=document.getElementById('grrecT');if(e)e.textContent=dur(s)},250);
 grComp()};
ACT.grRecGo=()=>recStop(0);
ACT.grRecX=()=>recStop(1);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&REC.on)recStop(1)});/* יציאה מהאפליקציה באמצע הקלטה = ביטול */

/* ---- שיתוף מאנדרואיד (26.11): חלון "לסריקה" / "לקבוצה" (index.html → siPull → GRP.shareIn).
   מחזיר false (ואז הכול ממשיך כמו קודם) כשהקבוצות כבויות, אין משתמש, או אין קבוצה שאפשר לשלוח אליה.
   "לסריקה" רק כשכל הפריטים תמונה או PDF (kind 'doc'); אחרת – רק לקבוצה. בקבוצה: תמונה → img, סרטון → vid (בתוך המגבלות),
   קול → aud, טקסט → הודעת טקסט, כל השאר (או מה שלא עומד במגבלות) → file ---- */
let SH=null;
const shK=x=>x.kind==='text'?'text':!x.kind||x.kind==='doc'?'doc':'file';
function shDrop(){const s=SH;SH=null;if(!s)return;s.all.forEach(x=>{if(shK(x)!=='text')try{s.P.discard({id:x.id})}catch(e){}})}
async function shGroups(media){if(GR.L===null){if(!GR.busy)await grLoad();for(let i=0;i<60&&GR.busy;i++)await new Promise(r=>setTimeout(r,250))}
 let L=GR.L;if(L===null){const x=await cGet('L');L=Array.isArray(x)?x.filter(g=>g&&idOk(String(g.id||''))):[]}
 return(L||[]).filter(g=>canSend(g)&&(fbAdmin()||(g.mem||[]).includes(SY.uid))&&(!media||g.md))}
async function grShareIn(r,P,scan){if(!on()||!SY.uid)return false;cBoot();
 const all=(Array.isArray(r&&r.items)?r.items:[]).slice(0,20).filter(x=>x&&x.id);if(!all.length)return false;
 const media=all.some(x=>shK(x)!=='text'),L=await shGroups(media);if(!L.length||!on())return false;
 for(let i=0;i<240&&$('#dlg').open;i++)await new Promise(ok=>setTimeout(ok,500));/* לא דורסים חלון פתוח */
 shDrop();const items=Array.isArray(r.items)?r.items:[];items.slice(20).forEach(x=>{if(x&&shK(x)!=='text')try{P.discard({id:x.id})}catch(e){}});
 SH={all,P,scan,L,over:(+r.over||0)+Math.max(0,items.length-20),bad:(r.rejected||[]).length,docs:all.every(x=>shK(x)==='doc')};SH.ar=SH.docs&&typeof arShOk==='function'&&arShOk(all);SH.pr=!!(window.A4P&&A4P.shOk(all));SH.pi=!!(window.ProdImg&&ProdImg.shOk(all));SH.edb=SH.docs&&typeof siEdbOk==='function'&&siEdbOk(all);/* 29.11.2026: תמונה / PDF אחד – גם "לדף אכיל". 9.12.2026: גם כמה (הדפסה אחת – siEdbOk בודק) */
 const d=$('#dlg');if(!shDrop.on){shDrop.on=1;d.addEventListener('close',()=>{if(SH&&!SH.go)shDrop()})}
 if(SH.docs)shAsk();else shPick();return true}
const shWhat=s=>{const n=s.all.length,t=s.all.filter(x=>shK(x)==='text').length;return n===1?(t?'טקסט אחד':'קובץ אחד ('+esc(s.all[0].kind==='text'?'':fnOk(s.all[0].name))+')'):n+' פריטים'};
const shMore=s=>(s.over?`<p class="note neg">${s.over} פריטים מעבר למגבלה (עד 20 בבת אחת) לא התקבלו.</p>`:'')+(s.bad?`<p class="note neg">${s.bad} פריטים לא התקבלו (גדולים מ-25MB או לא נקראו).</p>`:'');
function shAsk(){const s=SH;if(!s)return;dlg(`<h3>מה לעשות עם מה ששותף?</h3><p>${shWhat(s)}</p>${shMore(s)}<button class="btn w" data-a="grShScan" style="margin-bottom:8px">🧾 לסריקה</button>${s.pr?'<button class="btn g w" data-a="grShPr" style="margin-bottom:8px">🖨️ להדפסה</button>':''}${s.edb?'<button class="btn g w" data-a="grShEdb" style="margin-bottom:8px">🍰 לדף אכיל</button>':''}${s.pi?'<button class="btn g w" data-a="grShPi" style="margin-bottom:8px">📷 תמונות למוצרים</button>':''}${s.ar?'<button class="btn g w" data-a="grShAr" style="margin-bottom:8px">🛠️ לתקלה / עדכון באפליקציה</button>':''}<button class="btn g w" data-a="grShGrp" style="margin-bottom:8px">👥 לקבוצה</button><button class="btn g w" data-a="grShX">ביטול</button>`)}
function shPick(){const s=SH;if(!s)return;dlg(`<h3>שליחה לקבוצה</h3><p>${shWhat(s)}</p>${s.docs?'':'<p class="note">לסריקה אפשר לשלוח רק תמונה או PDF – לכן אפשר לשלוח את זה '+(s.pr?'לקבוצה או להדפסה':'רק לקבוצה')+'.</p>'}${shMore(s)}${s.pr&&!s.docs?'<button class="btn g w" data-a="grShPr" style="margin-bottom:8px">🖨️ להדפסה</button>':''}<p class="note" style="margin:6px 0">בחרו קבוצה:</p>${s.L.map(g=>`<button class="li gr-row" data-a="grShGo" data-g="${esc(g.id)}">${grAvatar(g.name)}<div class="t"><b>${esc(g.name)}</b></div></button>`).join('')}<button class="btn g w" data-a="grShX" style="margin-top:8px">ביטול</button>`)}
ACT.grShScan=()=>{const s=SH;if(!s||!s.docs)return;s.go=1;SH=null;closeDlg();try{s.scan()}catch(e){}};
ACT.grShGrp=()=>{if(SH)shPick()};
ACT.grShPr=()=>{const s=SH;if(!s||!s.pr)return;s.go=1;SH=null;closeDlg();A4P.shareIn(s.all,s.P)};
ACT.grShEdb=()=>{const s=SH;if(!s||!s.edb||typeof siEdbGo!=='function')return;s.go=1;SH=null;closeDlg();siEdbGo(s.all.length===1?s.all[0]:s.all,s.P)};
ACT.grShPi=()=>{const s=SH;if(!s||!s.pi)return;s.go=1;SH=null;closeDlg();ProdImg.shareIn(s.all,s.P)};
ACT.grShAr=()=>{const s=SH;if(!s||!s.ar)return;s.go=1;SH=null;closeDlg();arShGo(s.all,s.P)};
ACT.grShX=()=>{shDrop();closeDlg()};
ACT.grShGo=el=>{const s=SH,g=s&&s.L.find(x=>x.id===el.dataset.g);if(!g)return;s.go=1;SH=null;closeDlg();shSend(s,g)};
async function shBlob(du){try{return await(await fetch(du)).blob()}catch(e){return du2b(du)}}
async function shOne(tc,x,P,st){if(shK(x)==='text'){const t=String(x.text||'').trim().slice(0,2000);if(!t)throw new Error('טקסט ריק');await grPost(tc,'t',t,null);return}
 const d=await P.read({id:x.id});if(!d||typeof d.dataURL!=='string')throw new Error('הקובץ לא נקרא');
 const mime=fType(d.mime||x.mime),b=await shBlob(d.dataURL),name=fnOk(x.name)||'קובץ',f=typeof File==='function'?new File([b],name,{type:mime}):Object.assign(b,{name});
 const asFile=()=>grFileUp(tc,f,name,mime,'',null,st);
 try{if(shK(x)==='doc'&&/^image\//.test(mime)){const w=await grImgUp(tc,f,'',null,st);if(w)throw new Error(w);return}
  if(/^video\//.test(mime)){await grVidUp(tc,f,'',null,st);return}
  if(/^audio\//.test(mime)){let dd=0;try{dd=await vidProbe(f)}catch(e){throw Object.assign(e||{},{bad:1})}await grAudUp(tc,b,mime,dd,'',null,st);return}}
 catch(e){if(!(e&&e.bad))throw e}/* לא מתאים כתמונה / סרטון / הודעה קולית – נשלח כקובץ */
 await asFile()}
async function shSend(s,g){const tc={gid:g.id,msgs:[]},n=s.all.length,bad=[];let ok=0,last=0;
 const st=t=>{if(Date.now()-last>2500){last=Date.now();toast(t)}};
 toast('שולח לקבוצה '+g.name+'…');
 for(let i=0;i<n;i++){try{await shOne(tc,s.all[i],s.P,t=>st((n>1?'('+(i+1)+' מתוך '+n+') ':'')+t));ok++}catch(e){bad.push((e&&e.message)||'השליחה נכשלה')}}
 GR.at=0;if(ok){try{grLoad()}catch(e){}}
 toast(!bad.length?(n>1?'✓ נשלחו '+n+' לקבוצה '+g.name:'✓ נשלח לקבוצה '+g.name):'נשלחו '+ok+' מתוך '+n+'. '+bad[0]);
 if(ok){const c=GR.c,v=cur();if(c&&c.gid===g.id&&v.v==='grc'&&v.a===g.id)grPoll(c,0);else if(!A&&!US&&!$('#dlg').open)grOpenId(g.id)}}
window.GRP.shareIn=grShareIn;
/* 16.12.2026: img-zoom.js (מסך הצפייה) משתמש בשתי הפונקציות האלה. בלי החשיפה הזו "שיתוף" ו"שמירה בגלריה" נפלו לחלון "שמירה בשם" */
window.shareFile=shareFile;window.galSave=galSave;

/* ---- הגדרות קבוצה (מנהל) ---- */
async function grStaff(){if(GR.staff)return;try{const j=await fsx('/staff?pageSize=300');GR.staff=((j&&j.documents)||[]).map(d=>{const f=fvj({mapValue:d}),id=idOf(d);return{uid:id,name:String(f.name||'').trim()||String(f.email||'').split('@')[0]||id,active:f.active===true}}).filter(x=>x.active&&idOk(x.uid)).sort((a,b)=>a.name.localeCompare(b.name,'he'))}catch(e){GR.staff=null;GR.s.err=tkErr(e)}
 if(cur().v==='grs')rerender()}
ACT.grNew=()=>{if(!fbAdmin())return;GR.s={gid:'',name:'',mem:new Set(),ao:false,md:true,err:'',busy:0};go('grs','')};
ACT.grSet=el=>{if(!fbAdmin())return;const g=gGet(el.dataset.id);if(!g)return;GR.s={gid:g.id,name:g.name,mem:new Set(g.mem),ao:g.ao,md:g.md,err:'',busy:0};go('grs',g.id)};
V.grs=()=>{const s=GR.s;if(!on()||!fbAdmin()||!s)return{t:'הגדרות קבוצה',s:'',h:'<div class="card"><p class="note">המסך הזה למנהל בלבד.</p></div>'};
 if(GR.staff===null&&!s.err)grStaff();
 const L=GR.staff||[],all=L.length&&L.every(x=>s.mem.has(x.uid));
 const mem=GR.staff===null?`<p class="note">${s.err?esc(s.err):'טוען עובדים…'}</p>`:L.length?L.map(x=>`<label class="gr-mem"><input type="checkbox" data-c="grMem" data-u="${esc(x.uid)}"${s.mem.has(x.uid)?' checked':''}>${grAvatar(x.name).replace('gr-av','gr-av" style="width:30px;height:30px;font-size:.9rem')}<span>${esc(x.name)}</span></label>`).join(''):'<p class="note">אין עובדים פעילים.</p>';
 return{t:s.gid?'הגדרות קבוצה':'קבוצה חדשה',s:'',h:`<form class="card" data-f="grSave"><label class="f"><span>שם הקבוצה</span><input data-i="grName" maxlength="60" value="${esc(s.name)}" required autocomplete="off"></label>
 <div style="display:flex;justify-content:space-between;align-items:center;margin:10px 0 4px"><b>חברי הקבוצה</b><button type="button" class="chip" data-a="grAll" style="min-height:36px">${all?'בטל הכול':'בחר הכול'}</button></div><div class="card" style="padding:2px 12px;margin:0 0 10px">${mem}</div>
 <label class="opt" style="margin-bottom:8px"><span>רק המנהל יכול לשלוח<small style="display:block;font-weight:400;color:var(--mut)">עובדים רק קוראים</small></span><input type="checkbox" data-c="grAo"${s.ao?' checked':''}></label>
 <div class="card" style="margin:0 0 10px"><label class="opt" style="margin:0"><span>מותר לשלוח תמונות וסרטונים<small style="display:block;font-weight:400;color:var(--mut)">כבוי = רק טקסט</small></span><input type="checkbox" data-c="grMd"${s.md?' checked':''}></label><p class="note" style="margin:8px 0 0">סרטון עד דקה · נמחק אחרי 90 יום (ההודעה נשארת)</p></div>
 <button class="btn w"${s.busy?' disabled':''}>שמור</button></form>${s.gid?'<button class="btn r w" data-a="grDelG" style="margin-top:10px">מחק קבוצה</button>':''}`}};
INP.grName=el=>{if(GR.s)GR.s.name=el.value};
CHG.grMem=el=>{const s=GR.s;if(!s)return;if(el.checked)s.mem.add(el.dataset.u);else s.mem.delete(el.dataset.u);rerender()};
CHG.grAo=el=>{if(GR.s)GR.s.ao=el.checked};CHG.grMd=el=>{if(GR.s)GR.s.md=el.checked};
ACT.grAll=()=>{const s=GR.s,L=GR.staff||[];if(!s||!L.length)return;if(L.every(x=>s.mem.has(x.uid)))s.mem.clear();else L.forEach(x=>s.mem.add(x.uid));rerender()};
FRM.grSave=async f=>{const s=GR.s;if(!s||!fbAdmin()||s.busy)return;const nm=String(s.name||'').trim().slice(0,60);
 if(!nm)return toast('כתוב שם לקבוצה');if(!s.mem.size)return toast('בחר לפחות עובד אחד');
 s.busy=1;const mem={arrayValue:{values:[...s.mem].map(sv)}};
 try{if(s.gid){await fsx('/grp/'+s.gid+'?'+['name','mem','ao','md'].map(k=>'updateMask.fieldPaths='+k).join('&'),{method:'PATCH',body:JSON.stringify({fields:{name:sv(nm),mem,ao:bv(s.ao),md:bv(s.md)}})})}
  else{const id=newMid();await fsx('/grp?documentId='+encodeURIComponent(id),{method:'POST',body:JSON.stringify({fields:{name:sv(nm),mem,ao:bv(s.ao),md:bv(s.md),by:sv(SY.uid),t:iv(Date.now())}})})}
  GR.at=0;GR.L=null;GR.s=null;if(GR.c&&GR.c.g&&s.gid===GR.c.gid){Object.assign(GR.c.g,{name:nm,mem:[...s.mem],ao:s.ao,md:s.md})}toast('נשמר');goBack()}
 catch(e){s.busy=0;toast(tkErr(e))}};
ACT.grDelG=()=>{const s=GR.s;if(!s||!s.gid||!fbAdmin())return;
 ask('למחוק את הקבוצה "'+s.name+'" עם כל ההודעות? אי אפשר לשחזר.',async()=>{
  try{await fsx('/grp/'+s.gid,{method:'DELETE'});GR.at=0;GR.L=null;GR.c=null;GR.s=null;toast('הקבוצה נמחקה');NAV=NAV.filter(x=>x.v!=='grc'&&x.v!=='grs');if(!NAV.length)NAV=[{v:'home'}];render(-1)}
  catch(e){toast(tkErr(e))}},'מחק קבוצה')};
/* ---- רענון מיידי: התראה על הודעה בקבוצה כשהאפליקציה פתוחה, חזרה לאפליקציה, חזרת הרשת ----
   ההתראה (grp-notify.js בשרת) נושאת data {k:'grp', id:gid}. מאזין נוסף ל-PushNotifications (לא מחליף את זה של secretary.js); רק כש-PushGate מוכן */
document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(()=>grKick(''),300)});
window.addEventListener('online',()=>setTimeout(()=>grKick(''),300));
try{const C=window.Capacitor,P=C&&C.Plugins&&C.Plugins.PushNotifications,G=C&&C.Plugins&&C.Plugins.PushGate;
 if(P&&G&&isNat())G.state().then(g=>{if(g&&g.ready===true)P.addListener('pushNotificationReceived',n=>{const d=(n&&n.data)||{};if(d.k==='grp')grKick(String(d.id||''))})}).catch(()=>{})}catch(e){}
/* ---- החלקה ימינה = תשובה; לחיצה ארוכה = שורת אימוג'י. החלקה שמאלה (חזרה, index.html) לא מושפעת ---- */
(function(){let g=null,sup=0,pop=null;
 const emoOff=()=>{if(pop){pop.remove();pop=null}};
 const emoOn=(b,mid)=>{emoOff();const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===mid),tx=m&&!m.pend&&mTxt(m);if(c.xoff&&!tx)return;/* 27.11.2026: בלחיצה ארוכה – גם העתקה (כשיש טקסט) */
  const r=b.getBoundingClientRect(),w=Math.max(c.xoff?0:EMO.length*40+16,tx?236:0),I=`data-id="${esc(mid)}"`;
  pop=document.createElement('div');pop.className='gr-emp';pop.innerHTML=(c.xoff?'':`<div class="er">${EMO.map(e=>`<button data-a="grReact" ${I} data-e="${e}" aria-label="סמן ${e}">${e}</button>`).join('')}</div>`)
   +(tx?`<div class="ec"><button data-a="grCopyAll" ${I}>📋 העתק הכל</button><button data-a="grCopy" ${I}>✂ בחירת חלק</button></div>`:'');
  pop.style.top=Math.max(70,r.top-(c.xoff||!tx?48:94))+'px';pop.style.left=Math.max(4,Math.min(innerWidth-w-4,r.left+r.width/2-w/2))+'px';document.body.append(pop)};
 const ok=e=>{const b=e.target.closest&&e.target.closest('#grmsgs .gr-b');return b&&!e.target.closest('.gr-emp')?b:null};
 document.addEventListener('touchstart',e=>{if(!e.target.closest||!e.target.closest('.gr-emp'))emoOff();
  const on1=GR.c&&!GR.c.sel&&cur().v==='grc'&&e.touches.length===1;let b=on1?ok(e):null,row=0;
  /* 30.11.2026 כמו בוואטסאפ: החלקה לתשובה גם מהשטח הריק שבשורה של ההודעה (לא רק על הבועה). לחיצה ארוכה – רק על הבועה */
  if(on1&&!b&&e.target.closest&&e.target.closest('#grmsgs')&&!e.target.closest('button,a,input,textarea,.gr-emp')){const y=e.touches[0].clientY;b=[...document.querySelectorAll('#grmsgs .gr-b')].find(x=>{const r=x.getBoundingClientRect();return y>=r.top&&y<=r.bottom})||null;row=1}
  if(g){clearTimeout(g.tm);if(g.b)g.b.style.transform=''}g=null;if(!b)return;const t=e.touches[0];
  g={b,x:t.clientX,y:t.clientY,mid:b.dataset.mid,lp:0,mv:0,tm:row?0:setTimeout(()=>{if(g&&!g.mv){g.lp=1;emoOn(g.b,g.mid)}},500)}},{passive:true});
 document.addEventListener('touchmove',e=>{if(!g)return;const t=e.touches[0],dx=t.clientX-g.x,dy=t.clientY-g.y;
  if(Math.abs(dx)>10||Math.abs(dy)>10){g.mv=1;clearTimeout(g.tm)}
  if(dx>10&&Math.abs(dy)<dx/2&&!g.lp){g.b.style.transition='none';g.b.style.transform='translateX('+Math.min(dx,80)+'px)'}},{passive:true});
 document.addEventListener('touchend',e=>{if(!g)return;const t=e.changedTouches[0],dx=t.clientX-g.x,dy=t.clientY-g.y,o=g;g=null;clearTimeout(o.tm);o.b.style.transition='';o.b.style.transform='';
  if(o.lp)sup=Date.now()+500;
  else if(dx>60&&Math.abs(dy)<Math.abs(dx)/2&&Math.abs(dy)<40){sup=Date.now()+500;if(GR.c)ACT.grRe({dataset:{id:o.mid}})}},{passive:true});
 document.addEventListener('touchcancel',()=>{if(g){clearTimeout(g.tm);g.b.style.transform='';g=null}},{passive:true});
 window.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('.gr-emp')){setTimeout(emoOff,0);return}
  const sb=GR.c&&GR.c.sel&&cur().v==='grc'&&e.target.closest&&e.target.closest('#grmsgs .gr-b');if(sb){e.stopPropagation();e.preventDefault();selTap(sb);return}
  if(Date.now()<sup&&e.target.closest&&e.target.closest('#grmsgs')){e.stopPropagation();e.preventDefault();return}emoOff()},true);
 document.addEventListener('contextmenu',e=>{if(e.target.closest&&e.target.closest('#grmsgs .gr-b'))e.preventDefault()},true);
 window.addEventListener('scroll',emoOff,{passive:true})})();
/* ===== 30.11.2026 צ'אט פלוס (חבילה א'): כוכב, תשובות מהירות, סמלי העסק עם הלוגו, מהירות הקלטה, רקע וגודל טקסט, אנימציה. הכול במכשיר בלבד ===== */
const UK=()=>'lp-grui:'+(SY.uid||''),uiG=()=>{try{return JSON.parse(localStorage.getItem(UK()))||{}}catch(e){return{}}},uiS=o=>{try{localStorage.setItem(UK(),JSON.stringify(o))}catch(e){toast('אין מקום לשמור במכשיר')}};
/* סמלים: טקסט רגיל + סימון נסתר (U+2063). גרסה ישנה רואה רק את הטקסט */
const STM='⁣',STK={ok:['✅','בוצע'],car:['🚗','בדרך'],thx:['🙏','תודה'],wait:['⏳','רגע'],yes:['👍','מאשר'],no:['✋','לא יכול'],gj:['👏','כל הכבוד'],mz:['🎉','מזל טוב']};
const stOf=m=>{if(m.k!=='t')return'';const x=/^⁣st:([a-z]+)⁣/.exec(m.txt||'');return x&&STK[x[1]]?x[1]:''};
const lgUrl=()=>{try{const b=(document.getElementById('lglogo')||{}).style;const u=b&&b.backgroundImage||'';return/^url\(/.test(u)?u:''}catch(e){return''}};
const stH=k=>{const s=STK[k],u=lgUrl();return `<div class="gr-st">${u?`<span class="lg" style="background-image:${esc(u).replace(/&quot;/g,'"')}"></span>`:''}<span class="e">${s[0]}</span><b>${esc(s[1])}</b></div>`};
const QR0=['קיבלתי','בטיפול','סיימתי','אחזור אליך','מגיע בעוד 10 דקות'];
const qrL=()=>{const u=uiG();return Array.isArray(u.qr)&&u.qr.length?u.qr.slice(0,12):QR0};
function sendTxt(txt){const c=GR.c;if(!c||!c.ready||!canSend(c.g))return;const t=$('#grtx');if(t)t.value=txt;c.draft=txt;closeDlg();ACT.grSend()}
ACT.grQr=()=>{const L=qrL();dlg(`<h3>תשובה מהירה</h3>${L.map((q,i)=>`<button class="btn g w" data-a="grQrGo" data-i="${i}" style="margin-bottom:6px">${esc(q)}</button>`).join('')}<button class="btn g w" data-a="grQrEd" style="margin-bottom:6px">✏ עריכת הרשימה</button><button class="btn g w" data-a="closeDlg">ביטול</button>`)};
ACT.grQrGo=el=>{const q=qrL()[+el.dataset.i];if(q)sendTxt(q)};
ACT.grQrEd=()=>{dlg(`<h3>עריכת תשובות מהירות</h3><p class="note">שורה לכל תשובה (עד 12).</p><textarea id="grqre" rows="8" style="width:100%">${esc(qrL().join('\n'))}</textarea><div class="row"><button class="btn grow" data-a="grQrSv">שמור</button><button class="btn g grow" data-a="closeDlg">ביטול</button></div>`)};
ACT.grQrSv=()=>{const v=String(($('#grqre')||{}).value||'').split('\n').map(s=>s.trim().slice(0,200)).filter(Boolean).slice(0,12);const u=uiG();u.qr=v;uiS(u);closeDlg();toast('נשמר')};
ACT.grSt=()=>{dlg(`<h3>סמלים</h3><div class="gr-stp">${Object.keys(STK).map(k=>`<button data-a="grStGo" data-k="${k}" aria-label="${esc(STK[k][1])}">${stH(k)}</button>`).join('')}</div><button class="btn g w" data-a="closeDlg">ביטול</button>`)};
ACT.grStGo=el=>{const k=el.dataset.k;if(STK[k])sendTxt(STM+'st:'+k+STM+STK[k][0]+' '+STK[k][1])};
/* כוכב: נשמר במכשיר (עד 300), עם תקציר ההודעה */
const stars=()=>{const u=uiG();return Array.isArray(u.star)?u.star:[]};
const isStar=(gid,mid)=>stars().some(s=>s.g===gid&&s.m===mid);
ACT.grStar=el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m)return;closeDlg();const u=uiG();let L=Array.isArray(u.star)?u.star:[];
 if(isStar(c.gid,m.id)){L=L.filter(s=>!(s.g===c.gid&&s.m===m.id));toast('הכוכב הוסר')}else{L.push({g:c.gid,gn:c.g.name,m:m.id,t:m.t,n:nm(m.by,m.byN),x:cut120(mSum(m).replace(/^⁣st:[a-z]+⁣/,''))});L=L.slice(-300);toast('⭐ סומן בכוכב')}
 u.star=L;uiS(u);grPaint('keep')};
ACT.grStars=()=>{const L=stars().slice().reverse();dlg(`<h3>⭐ הודעות מסומנות</h3>${L.length?L.map(s=>`<button class="card w" data-a="grStarGo" data-g="${esc(s.g)}" data-m="${esc(s.m)}" style="display:block;text-align:start;margin-bottom:6px;padding:8px 10px"><b>${esc(s.n)}</b> <span class="note" style="margin:0">· ${esc(s.gn||'')} · ${esc(dLbl(s.t)+' '+hm(s.t))}</span><div>${esc(s.x)}</div></button>`).join(''):'<p class="note">אין עדיין הודעות מסומנות. בלחיצה על ⋯ ליד הודעה בוחרים "סמן בכוכב".</p>'}<button class="btn g w" data-a="closeDlg">סגור</button>`)};
ACT.grStarGo=async el=>{const g=el.dataset.g,m=el.dataset.m;closeDlg();if(!GR.c||GR.c.gid!==g){await grOpenId(g);await new Promise(r=>setTimeout(r,900))}try{grJump(m,1)}catch(e){}};
/* רקע וגודל טקסט */
const BGS={'':'רגיל',d:'נקודות',w:'גלים',s:'רך'};
function uiApply(){const u=uiG(),e=document.body;e.dataset.grbg=u.bg||'';e.style.setProperty('--grfs',(u.fs||100)+'%');const lg=lgUrl();e.classList.toggle('grlg',!!lg);if(lg)e.style.setProperty('--grlg',lg)}
ACT.grLook=()=>{const u=uiG();dlg(`<h3>מראה השיחה</h3><b>רקע</b><div class="row" style="flex-wrap:wrap;margin:6px 0 12px">${Object.keys(BGS).map(k=>`<button class="chip${(u.bg||'')===k?' on':''}" data-a="grBg" data-k="${k}">${BGS[k]}</button>`).join('')}</div><b>גודל טקסט</b><div class="row" style="margin:6px 0 12px">${[90,100,115,130].map(n=>`<button class="chip${(u.fs||100)===n?' on':''}" data-a="grFs" data-n="${n}">${n===90?'קטן':n===100?'רגיל':n===115?'גדול':'גדול מאוד'}</button>`).join('')}</div><button class="btn g w" data-a="closeDlg">סגור</button>`)};
ACT.grBg=el=>{const u=uiG();u.bg=BGS[el.dataset.k]!==undefined?el.dataset.k:'';uiS(u);uiApply();ACT.grLook()};
ACT.grFs=el=>{const u=uiG();u.fs=+el.dataset.n||100;uiS(u);uiApply();ACT.grLook()};
ACT.grMoreTop=()=>dlg(`<h3>עוד</h3><button class="btn g w" data-a="grSum" style="margin-bottom:8px">✨ מה פספסתי? (סיכום)</button><button class="btn g w" data-a="grSchL" style="margin-bottom:8px">⏰ הודעות מתוזמנות</button><button class="btn g w" data-a="grStars" style="margin-bottom:8px">⭐ הודעות מסומנות</button><button class="btn g w" data-a="grLook" style="margin-bottom:8px">🎨 רקע וגודל טקסט</button><button class="btn g w" data-a="grQrEd" style="margin-bottom:8px">⚡ עריכת תשובות מהירות</button><button class="btn g w" data-a="closeDlg">סגור</button>`);
/* מהירות הקלטה: 1 → 1.5 → 2 */
ACT.grSpd=()=>{const u=uiG(),v=u.sp===1.5?2:u.sp===2?1:1.5;u.sp=v;uiS(u);if(AP.a)try{AP.a.playbackRate=v}catch(e){}grPaint('keep')};
const spdH=m=>`<button class="gr-spd" data-a="grSpd" aria-label="מהירות השמעה">×${uiG().sp||1}</button>`;
/* אנימציה: "מזל טוב" / "כל הכבוד" (פעם אחת להודעה חדשה) */
const CEL_RE=/מזל טוב|כל הכבוד|יום הולדת שמח|🎉/;const CELD={};
function celeb(c){const last=c.msgs[c.msgs.length-1];if(!last||last.pend&&!mineId(last))return;if(CELD[last.id]||Date.now()-last.t>60000||!CEL_RE.test(last.txt||''))return;CELD[last.id]=1;
 const w=document.createElement('div');w.className='gr-cel';w.setAttribute('aria-hidden','true');const E=['🎉','🎊','✨','👏','🥳'];for(let i=0;i<28;i++){const s=document.createElement('span');s.textContent=E[i%E.length];s.style.left=Math.random()*100+'vw';s.style.animationDelay=Math.random()*.6+'s';s.style.fontSize=(18+Math.random()*18)+'px';w.append(s)}document.body.append(w);setTimeout(()=>w.remove(),3200)}
(function(){const st=document.createElement('style');st.textContent=`
.gr-st{display:flex;align-items:center;gap:8px;padding:6px 4px}.gr-st .lg{width:36px;height:36px;border-radius:50%;background:center/cover no-repeat;flex:none;box-shadow:0 0 0 2px var(--acc)}.gr-st .e{font-size:2rem;line-height:1}.gr-st b{font-size:1.1rem}
.gr-b.stk{background:transparent;border:2px dashed var(--acc)}
.gr-stp{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px}.gr-stp button{background:var(--card);border:1px solid var(--line);border-radius:14px;color:var(--ink);cursor:pointer}
.gr-spd{min-height:0;height:24px;padding:0 8px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font-size:.75rem;font-weight:800;margin-inline-start:6px;cursor:pointer}
.gr-b .tx,.gr-b .gr-tr{font-size:var(--grfs,100%)}
body[data-grbg="d"] #grmsgs{background-image:radial-gradient(var(--line) 1.2px,transparent 1.3px);background-size:18px 18px}
body[data-grbg="w"] #grmsgs{background-image:repeating-linear-gradient(135deg,transparent 0 22px,color-mix(in srgb,var(--acc) 8%,transparent) 22px 24px)}
body[data-grbg="s"] #grmsgs{background:linear-gradient(180deg,color-mix(in srgb,var(--acc) 10%,var(--bg)),var(--bg))}
.gr-star{font-size:.75rem;margin-inline-end:4px}
.gr-cel{position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden}.gr-cel span{position:absolute;top:-40px;animation:grfall 2.6s ease-in forwards}
@keyframes grfall{to{transform:translateY(110vh) rotate(540deg);opacity:.3}}
@media (prefers-reduced-motion:reduce){.gr-cel{display:none}}`;document.head.append(st);uiApply()})();
/* 16.12.2026: (1) כשהמקלדת נפתחת – המסך "נגמר" מעליה וההודעות האחרונות עולות לבד (לא צריך לגלול). עובד גם כשהמסך מתכווץ וגם כשהמקלדת מכסה אותו.
   (2) לוגו העסק חלש ברקע של כל השיחות (רק כשיש לוגו) */
(function(){const st=document.createElement('style');st.textContent=`
#grmsgs{position:relative;isolation:isolate}
body.grlg #grmsgs::before{content:'';position:fixed;top:50%;left:50%;width:min(62vw,320px);height:min(62vw,320px);transform:translate(-50%,-50%);border-radius:50%;background:var(--grlg) center/cover no-repeat;opacity:.08;pointer-events:none;z-index:-1}
#grcomp{bottom:var(--grkb,0px)}
body.grkb{padding-bottom:var(--grkb,0px)}`;document.head.append(st);
 const VV=window.visualViewport,vh=()=>VV?VV.height:innerHeight,inC=()=>{try{return cur().v==='grc'&&!!document.getElementById('grmsgs')}catch(e){return false}};
 let H=vh(),K=0,bot=true,raf=0;
 const setK=k=>{if(k===K)return;K=k;const b=document.body;b.style.setProperty('--grkb',k+'px');b.classList.toggle('grkb',k>0)};
 addEventListener('scroll',()=>{if(inC()&&Math.abs(vh()-H)<2)bot=atBottom()},{passive:true});
 function fit(){raf=0;const h=vh();if(!inC()){H=h;setK(0);return}
  /* מקלדת שמכסה את המסך בלי שהוא מתכווץ: מרימים את שורת הכתיבה ומוסיפים מקום בתחתית */
  const k=VV?Math.max(0,Math.round(innerHeight-VV.height-VV.offsetTop)):0;setK(k>80?k:0);
  const d=Math.round(H-h);H=h;
  if(d>0){if(bot)window.scrollTo(0,document.documentElement.scrollHeight);else window.scrollBy(0,d)}else bot=atBottom()}
 const on=()=>{if(!raf)raf=requestAnimationFrame(fit)};
 addEventListener('resize',on);if(VV)VV.addEventListener('resize',on);
 /* לחיצה על תיבת הכתיבה כשרואים את סוף השיחה: נשארים בסוף גם אחרי שהמקלדת סיימה להיפתח */
 document.addEventListener('focusin',e=>{if(!e.target||e.target.id!=='grtx'||!inC())return;bot=atBottom();if(bot)[120,320,600].forEach(t=>setTimeout(()=>{if(inC()&&document.activeElement&&document.activeElement.id==='grtx')window.scrollTo(0,document.documentElement.scrollHeight)},t))});
})();
/* ===== 30.11.2026 צ'אט פלוס (חבילה ב'): עריכה ומחיקה לכולם (עד שעה, המנהל רואה את המקור), תיוג @, סקר, "מקליד…", אישור קריאה חובה (מנהל), שיחה פרטית ===== */
const EDW=3600000,canEd=m=>!m.pend&&!m.del&&mineId(m)&&Date.now()-m.t<=EDW;
const gName=g=>{if(!g||!g.dm)return g?g.name:'';const o=(g.mem||[]).find(u=>u!==SY.uid);return(o&&nm(o,''))||(fbAdmin()&&!g.mem.includes(SY.uid)?(g.mem.map(u=>nm(u,'')).filter(Boolean).join(' ↔ ')||g.name):g.name)||'שיחה פרטית'};
const mPath=(c,m)=>'/grp/'+c.gid+'/m/'+m.id;
async function oPut(c,m,k){const t=Date.now();await fsx(mPath(c,m)+'/o?documentId='+k+t,{method:'POST',body:JSON.stringify({fields:{txt:sv(mSum(m).slice(0,2000)),t:iv(t),k:sv(k)}})})}
async function mPatch(c,m,o){const f={},mask=[];for(const k in o){mask.push('updateMask.fieldPaths='+k);f[k]=typeof o[k]==='boolean'?bv(o[k]):typeof o[k]==='number'?iv(o[k]):sv(o[k])}await fsx(mPath(c,m)+'?'+mask.join('&')+'&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:f})})}
ACT.grEdit=el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m||!canEd(m)||!(m.k==='t'||m.k==='poll'))return toast('אפשר לערוך רק עד שעה אחרי השליחה');
 dlg(`<h3>עריכת הודעה</h3><textarea id="gredt" rows="5" maxlength="2000" style="width:100%">${esc(m.txt)}</textarea><div class="row"><button class="btn grow" data-a="grEditGo" data-id="${esc(m.id)}">שמור</button><button class="btn g grow" data-a="closeDlg">ביטול</button></div>`)};
ACT.grEditGo=async el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id),v=String(($('#gredt')||{}).value||'').trim().slice(0,2000);if(!m||!v||v===m.txt)return closeDlg();if(!canEd(m))return toast('עברה שעה – כבר אי אפשר לערוך');
 el.disabled=true;try{await oPut(c,m,'e');const ed=Date.now();await mPatch(c,m,{txt:v,ed});m.txt=v;m.ed=ed;closeDlg();grPaint('keep');cSaveC(c)}catch(e){el.disabled=false;toast(e&&e.code===403?'אי אפשר לערוך את ההודעה הזו':netErr(e)?'אין חיבור':'העריכה נכשלה')}};
ACT.grDelAll=el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m||!canEd(m))return toast('אפשר למחוק לכולם רק עד שעה אחרי השליחה');closeDlg();
 ask('למחוק את ההודעה אצל כולם?',async()=>{try{await oPut(c,m,'d');const ed=Date.now();await mPatch(c,m,{del:true,txt:'',ed});m.del=true;m.ed=ed;m.txt='';grPaint('keep');cSaveC(c);toast('ההודעה נמחקה לכולם')}catch(e){toast(e&&e.code===403?'אי אפשר למחוק את ההודעה הזו':netErr(e)?'אין חיבור':'המחיקה נכשלה')}},'מחק לכולם')};
/* מנהל: מה היה כתוב לפני העריכה / המחיקה */
ACT.grOrig=async el=>{const c=GR.c;if(!c||!fbAdmin())return;const id=el.dataset.id;dlg('<h3>היסטוריית ההודעה</h3><p class="note">טוען…</p>');
 try{const d=((await fsx('/grp/'+c.gid+'/m/'+id+'/o?pageSize=50')||{}).documents)||[],L=d.map(x=>fvj({mapValue:x})||{}).sort((a,b)=>(+a.t||0)-(+b.t||0));
  dlg(`<h3>היסטוריית ההודעה</h3><p class="note">רק מנהל רואה את זה.</p>${L.length?L.map(o=>`<div class="card" style="padding:8px 10px;margin-bottom:6px"><span class="note" style="margin:0">${o.k==='d'?'🗑 לפני המחיקה':'✏ לפני העריכה'} · ${esc(dLbl(+o.t)+' '+hm(+o.t))}</span><div class="tx" style="white-space:pre-wrap">${esc(String(o.txt||'').replace(/^⁣st:[a-z]+⁣/,''))}</div></div>`).join(''):'<p class="note">לא נמצאה היסטוריה.</p>'}<button class="btn g w" data-a="closeDlg">סגור</button>`)}
 catch(e){dlg('<h3>היסטוריית ההודעה</h3><p class="note">לא הצלחנו לטעון.</p><button class="btn g w" data-a="closeDlg">סגור</button>')}};
/* רענון עריכות: הודעות שנערכו/נמחקו מאז (ed) */
async function edPoll(c){if(c.edOff)return false;const L=c.msgs.filter(m=>!m.pend);if(!L.length)return false;if(!c.edM)c.edM=Math.max(0,Math.min(...L.map(m=>m.t))-1);
 try{const d=await qrun('/grp/'+c.gid,{from:[{collectionId:'m'}],where:{fieldFilter:{field:{fieldPath:'ed'},op:'GREATER_THAN',value:iv(c.edM)}},orderBy:[{field:{fieldPath:'ed'},direction:'ASCENDING'}],limit:50});let ch=false;
  d.map(mOf).forEach(n=>{if(n.ed>c.edM)c.edM=n.ed;const o=c.msgs.find(x=>x.id===n.id);if(o&&(o.ed!==n.ed||o.del!==n.del)){o.txt=n.txt;o.ed=n.ed;o.del=n.del;ch=true}});if(ch)cSaveC(c);return ch}catch(e){if(e&&(e.code===400||e.code===403))c.edOff=1;return false}}
/* תיוג @: הצעות מעל שורת הכתיבה */
function mnCand(c){const s=new Set(c.g.mem||[]);s.delete(SY.uid);return[...s].map(u=>({u,n:nm(u,'')})).filter(x=>x.n)}
function mnBar(c,el){const b=$('#grmn');if(!b)return;const v=el.value.slice(0,el.selectionStart||el.value.length),x=/(^|\s)@([^\s@]{0,20})$/.exec(v);
 if(!x||c.g.dm){b.innerHTML='';return}const q=x[2],L=mnCand(c).filter(o=>o.n.includes(q)).slice(0,6);
 b.innerHTML=L.map(o=>`<button class="chip" data-a="grMnPick" data-n="${esc(o.n)}">@${esc(o.n)}</button>`).join('')}
ACT.grMnPick=el=>{const t=$('#grtx'),c=GR.c;if(!t||!c)return;const p=t.selectionStart||t.value.length,v=t.value.slice(0,p).replace(/@([^\s@]{0,20})$/,'@'+el.dataset.n.replace(/\s+/g,'_')+' ');t.value=v+t.value.slice(p);c.draft=t.value;t.focus();const b=$('#grmn');if(b)b.innerHTML=''};
const mnOf=(c,txt)=>mnCand(c).filter(o=>txt.includes('@'+o.n.replace(/\s+/g,'_'))).map(o=>o.u).slice(0,20);
const mnHi=s=>s.replace(/(^|\s)(@[^\s@<]{1,40})/g,'$1<b class="gr-mn">$2</b>');
/* "מקליד…": pres/{uid}.ty = הקבוצה, tyt = מתי. כותבים לכל היותר כל 4 שניות */
let TYW=0;
function tyPing(c){if(GR.tyOff||!SY.uid||Date.now()-TYW<4000)return;TYW=Date.now();fsx('/pres/'+SY.uid+'?updateMask.fieldPaths=ty&updateMask.fieldPaths=tyt&currentDocument.exists=true',{method:'PATCH',body:JSON.stringify({fields:{ty:sv(c.gid),tyt:iv(Date.now())}})}).catch(e=>{if(e&&e.code===403)GR.tyOff=1})}
async function tyLoad(c){if(GR.tyOff)return;try{const d=await qrun('',{from:[{collectionId:'pres'}],where:{fieldFilter:{field:{fieldPath:'ty'},op:'EQUAL',value:sv(c.gid)}},limit:30}),n=Date.now();
 const L=d.map(x=>({u:idOf(x),f:fvj({mapValue:x})||{}})).filter(o=>o.u!==SY.uid&&n-(+o.f.tyt||0)<7000).map(o=>nm(o.u,o.f.n)||'מישהו');
 const h=L.length?(L.length===1?L[0]+' מקליד…':L.length+' מקלידים…'):'';if(h!==c.tyH){c.tyH=h;const e=$('#grty');if(e)e.textContent=h}}catch(e){if(e&&e.code===400)GR.tyOff=1}}
/* סקר */
ACT.grPoll=()=>{const c=GR.c;if(!c||!canSend(c.g))return;dlg(`<h3>📊 סקר</h3><input id="grpq" maxlength="300" placeholder="השאלה" style="width:100%;margin-bottom:8px">${[0,1,2,3].map(i=>`<input class="grpo" maxlength="80" placeholder="אפשרות ${i+1}${i>1?' (רשות)':''}" style="width:100%;margin-bottom:6px">`).join('')}<label style="display:flex;gap:6px;align-items:center;margin:6px 0 10px"><input type="checkbox" id="grpm"> אפשר לבחור כמה תשובות</label><div class="row"><button class="btn grow" data-a="grPollGo">שלח</button><button class="btn g grow" data-a="closeDlg">ביטול</button></div>`)};
ACT.grPollGo=async el=>{const c=GR.c;if(!c)return;const q=String(($('#grpq')||{}).value||'').trim(),op=[...document.querySelectorAll('.grpo')].map(i=>i.value.trim().slice(0,80)).filter(Boolean),pm=!!($('#grpm')||{}).checked;
 if(!q||op.length<2)return toast('צריך שאלה ולפחות 2 אפשרויות');el.disabled=true;const mid=newMid(),t=Date.now();
 try{await fsx('/grp/'+c.gid+'/m?documentId='+mid,{method:'POST',body:JSON.stringify({fields:{by:sv(SY.uid),byN:sv(fbBy().slice(0,100)),t:iv(t),k:sv('poll'),txt:sv(q),op:{arrayValue:{values:op.map(sv)}},pm:bv(pm)}})});
  closeDlg();c.msgs.push({id:mid,by:SY.uid,byN:fbBy(),t,k:'poll',txt:q,op,pm,vp:'',vs:0,vb:0,re:null,fw:false});grPaint('bottom');grMark()}
 catch(e){el.disabled=false;toast(e&&e.code===403?'הסקר לא נשלח – השרת עוד לא עודכן':netErr(e)?'אין חיבור':'הסקר לא נשלח')}};
/* תגובות (סקר + אישור קריאה): grp/{gid}/v */
async function vLoad(c){if(c.voff||!c.msgs.some(m=>m.k==='poll'||m.rq))return false;try{const d=((await fsx('/grp/'+c.gid+'/v?pageSize=300')||{}).documents)||[];const M=new Map();
 d.forEach(x=>{const f=fvj({mapValue:x})||{};if(!f.mid)return;if(!M.has(f.mid))M.set(f.mid,new Map());M.get(f.mid).set(String(f.uid),{o:Array.isArray(f.o)?f.o.map(Number):[],ak:f.ak===true,n:String(f.byN||''),t:+f.t||0})});
 const ch=JSON.stringify([...M].map(([k,v])=>[k,[...v]]))!==c.vsig;c.vsig=JSON.stringify([...M].map(([k,v])=>[k,[...v]]));c.v=M;return ch}catch(e){if(e&&e.code===403)c.voff=1;return false}}
async function vPut(c,mid,o){const my=(c.v&&c.v.get(mid)&&c.v.get(mid).get(SY.uid))||{o:[],ak:false};const n=Object.assign({},my,o),f={mid:sv(mid),uid:sv(SY.uid),byN:sv(fbBy().slice(0,100)),t:iv(Date.now()),o:{arrayValue:{values:n.o.map(iv)}}};if(n.ak)f.ak=bv(true);
 await fsx('/grp/'+c.gid+'/v/'+mid+'_'+SY.uid,{method:'PATCH',body:JSON.stringify({fields:f})});if(!c.v)c.v=new Map();if(!c.v.has(mid))c.v.set(mid,new Map());c.v.get(mid).set(SY.uid,{o:n.o,ak:n.ak,n:fbBy(),t:Date.now()})}
function pollH(m,c){const V=(c.v&&c.v.get(m.id))||new Map(),my=V.get(SY.uid),tot=[...V.values()].filter(x=>x.o.length).length;
 return `<div class="gr-poll"><b>📊 ${esc(m.txt)}</b>${m.pm?'<span class="note" style="margin:0">אפשר לבחור כמה</span>':''}${(m.op||[]).map((o,i)=>{const n=[...V.values()].filter(x=>x.o.includes(i)).length,on=my&&my.o.includes(i),p=tot?Math.round(n*100/tot):0;
  return `<button class="po${on?' on':''}" data-a="grVote" data-id="${esc(m.id)}" data-i="${i}"><span class="bar" style="width:${p}%"></span><span class="l">${on?'☑':'☐'} ${esc(o)}</span><span class="n">${n}</span></button>`}).join('')}<button class="lnk" data-a="grVotes" data-id="${esc(m.id)}">${tot} הצביעו · מי הצביע</button></div>`}
ACT.grVote=async el=>{const c=GR.c;if(!c||c.voff)return;const m=c.msgs.find(x=>x.id===el.dataset.id),i=+el.dataset.i;if(!m||m.pend)return;const my=(c.v&&c.v.get(m.id)&&c.v.get(m.id).get(SY.uid))||{o:[]};let o=my.o.slice();
 if(o.includes(i))o=o.filter(x=>x!==i);else o=m.pm?o.concat(i):[i];try{await vPut(c,m.id,{o});grPaint('keep')}catch(e){toast(netErr(e)?'אין חיבור':'ההצבעה לא נשמרה')}};
ACT.grVotes=el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m)return;const V=(c.v&&c.v.get(m.id))||new Map();
 dlg(`<h3>📊 ${esc(m.txt)}</h3>${(m.op||[]).map((o,i)=>{const L=[...V].filter(([u,x])=>x.o.includes(i)).map(([u,x])=>nm(u,x.n)||'חבר');return `<b>${esc(o)} (${L.length})</b><p class="note" style="margin:2px 0 10px">${L.length?esc(L.join(', ')):'—'}</p>`}).join('')}<button class="btn g w" data-a="closeDlg">סגור</button>`)};
/* אישור קריאה חובה: מסך שננעל עד "קראתי" */
function rqGate(c){if(fbAdmin()||c.voff||!c.v)return;const m=c.msgs.find(x=>x.rq&&!x.del&&!mineId(x)&&!(c.v.get(x.id)&&c.v.get(x.id).get(SY.uid)&&c.v.get(x.id).get(SY.uid).ak));if(!m||$('#grrq'))return;
 const w=document.createElement('div');w.id='grrq';w.className='gr-rq';w.innerHTML=`<div class="card"><h3>📢 הודעה חשובה – נדרש אישור</h3><p class="note">${esc(nm(m.by,m.byN))} · ${esc(dLbl(m.t)+' '+hm(m.t))}</p><div style="white-space:pre-wrap;margin:8px 0 14px">${m.k==='t'||m.k==='poll'?esc(m.txt):esc(mSum(m))}</div><button class="btn w" data-a="grAck" data-id="${esc(m.id)}">✓ קראתי</button></div>`;document.body.append(w)}
ACT.grAck=async el=>{const c=GR.c;if(!c)return;el.disabled=true;try{await vPut(c,el.dataset.id,{ak:true});const w=$('#grrq');if(w)w.remove();rqGate(c);grPaint('keep')}catch(e){el.disabled=false;toast(netErr(e)?'אין חיבור – נסו שוב':'האישור לא נשמר')}};
ACT.grRqTg=()=>{const c=GR.c;if(!c||!fbAdmin())return;c.rqN=!c.rqN;closeDlg();grComp();toast(c.rqN?'📢 ההודעה הבאה תדרוש אישור קריאה':'בוטל')};
ACT.grRqOn=()=>{const c=GR.c;if(!c)return;c.rqN=!c.rqN;grComp()};
/* שיחה פרטית: בחירת אדם מרשימת הנוכחות (pres – כל הצוות קורא) */
ACT.grDm=async()=>{dlg('<h3>💬 שיחה פרטית</h3><p class="note">טוען…</p>');let L=[];
 try{const d=((await fsx('/pres?pageSize=300')||{}).documents)||[];L=d.map(x=>({u:idOf(x),n:nm(idOf(x),(fvj({mapValue:x})||{}).n)})).filter(o=>o.u!==SY.uid&&o.n&&idOk(o.u))}catch(e){}
 L.sort((a,b)=>a.n.localeCompare(b.n,'he'));dlg(`<h3>💬 שיחה פרטית עם…</h3>${L.length?L.map(o=>`<button class="btn g w" data-a="grDmGo" data-u="${esc(o.u)}" data-n="${esc(o.n)}" style="margin-bottom:6px">${esc(o.n)}</button>`).join(''):'<p class="note">לא נמצאו אנשי צוות.</p>'}<button class="btn g w" data-a="closeDlg">ביטול</button>`)};
ACT.grDmGo=async el=>{const u=el.dataset.u;if(!idOk(u))return;el.disabled=true;const mem=[SY.uid,u].sort(),id='dm_'+mem[0]+'_'+mem[1],t=Date.now();
 try{try{await fsx('/grp?documentId='+id,{method:'POST',body:JSON.stringify({fields:{name:sv('שיחה פרטית'),mem:{arrayValue:{values:mem.map(sv)}},ao:bv(false),md:bv(true),by:sv(SY.uid),t:iv(t),dm:bv(true)}})})}catch(e){if(!e||e.code!==409)throw e}
  closeDlg();await grLoad();grOpenId(id)}catch(e){el.disabled=false;toast(e&&e.code===403?'שיחות פרטיות יופעלו בקרוב':netErr(e)?'אין חיבור':'לא הצלחנו לפתוח שיחה')}};
(function(){const st=document.createElement('style');st.textContent=`
.gr-mn{color:var(--acc)}#grmn{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:4px}#grmn:empty{display:none}
#grty{font-size:.8rem;color:var(--acc);min-height:1em;margin:2px 4px}
.gr-poll{display:flex;flex-direction:column;gap:6px;min-width:220px}.gr-poll .po{position:relative;display:flex;justify-content:space-between;gap:8px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);padding:8px 10px;overflow:hidden;text-align:start;cursor:pointer}
.gr-poll .po .bar{position:absolute;inset-block:0;inset-inline-start:0;background:color-mix(in srgb,var(--acc) 22%,transparent);z-index:0}.gr-poll .po .l,.gr-poll .po .n{position:relative;z-index:1}.gr-poll .po.on{border-color:var(--acc)}
.gr-poll .lnk{background:none;border:0;color:var(--acc);text-align:start;padding:0;min-height:0;cursor:pointer;font-size:.8rem}
.gr-del{font-style:italic;color:var(--mut)}.gr-ed{font-size:.7rem;color:var(--mut);background:none;border:0;padding:0;min-height:0;margin-inline-end:4px;cursor:pointer}
.gr-rqb{font-size:.72rem;font-weight:800;color:var(--acc);margin-bottom:2px}
.gr-rq{position:fixed;inset:0;z-index:9998;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px}.gr-rq .card{max-width:480px;width:100%;max-height:85vh;overflow:auto}`;document.head.append(st)})();
/* ===== 30.11.2026 צ'אט פלוס (חבילה ג'): הודעה מתוזמנת, תזכורת על הודעה, הפיכה למשימה, "מה פספסתי?" (AI) ===== */
const p2=n=>String(n).padStart(2,'0'),dtl=ms=>{const d=new Date(ms);return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())+'T'+p2(d.getHours())+':'+p2(d.getMinutes())};
ACT.grSch=()=>{const c=GR.c;if(!c||!canSend(c.g))return;const t=$('#grtx'),v=String((t?t.value:c.draft)||'');const d=new Date();d.setDate(d.getDate()+1);d.setHours(8,0,0,0);
 dlg(`<h3>⏰ הודעה מתוזמנת</h3><textarea id="grsct" rows="4" maxlength="2000" style="width:100%" placeholder="ההודעה">${esc(v)}</textarea><label class="note" style="display:block;margin:8px 0 4px">מתי לשלוח</label><input type="datetime-local" id="grsca" value="${dtl(d.getTime())}" style="width:100%;margin-bottom:10px"><div class="row"><button class="btn grow" data-a="grSchGo">תזמן</button><button class="btn g grow" data-a="closeDlg">ביטול</button></div>`)};
ACT.grSchGo=async el=>{const c=GR.c;if(!c)return;const txt=String(($('#grsct')||{}).value||'').trim().slice(0,2000),at=new Date(String(($('#grsca')||{}).value||'')).getTime();
 if(!txt)return toast('כתבו הודעה');if(!(at>Date.now()+60000))return toast('בחרו זמן עתידי');if(at>Date.now()+31*DAY)return toast('אפשר לתזמן עד חודש קדימה');el.disabled=true;
 try{await fsx('/grpSch?documentId='+newMid(),{method:'POST',body:JSON.stringify({fields:{gid:sv(c.gid),by:sv(SY.uid),byN:sv(fbBy().slice(0,100)),txt:sv(txt),at:iv(at),t:iv(Date.now())}})});closeDlg();const t=$('#grtx');if(t&&t.value.trim()===txt){t.value='';c.draft=''}toast('⏰ תישלח '+dLbl(at)+' '+hm(at))}
 catch(e){el.disabled=false;toast(e&&e.code===403?'הודעות מתוזמנות יופעלו בקרוב':netErr(e)?'אין חיבור':'התזמון נכשל')}};
ACT.grSchL=async()=>{const c=GR.c;dlg('<h3>⏰ הודעות מתוזמנות</h3><p class="note">טוען…</p>');
 try{const d=await qrun('',{from:[{collectionId:'grpSch'}],where:{fieldFilter:{field:{fieldPath:'by'},op:'EQUAL',value:sv(SY.uid)}},limit:100}),L=d.map(x=>Object.assign({id:idOf(x)},fvj({mapValue:x})||{})).filter(x=>!c||x.gid===c.gid).sort((a,b)=>a.at-b.at);
  dlg(`<h3>⏰ הודעות מתוזמנות</h3>${L.length?L.map(x=>`<div class="card" style="padding:8px 10px;margin-bottom:6px"><span class="note" style="margin:0">${esc(dLbl(+x.at)+' '+hm(+x.at))}</span><div style="white-space:pre-wrap">${esc(x.txt)}</div><button class="btn g" data-a="grSchDel" data-id="${esc(x.id)}" style="margin-top:6px">בטל</button></div>`).join(''):'<p class="note">אין הודעות מתוזמנות בשיחה הזו.</p>'}<button class="btn g w" data-a="closeDlg">סגור</button>`)}
 catch(e){dlg('<h3>⏰ הודעות מתוזמנות</h3><p class="note">לא הצלחנו לטעון.</p><button class="btn g w" data-a="closeDlg">סגור</button>')}};
ACT.grSchDel=async el=>{try{await fsx('/grpSch/'+el.dataset.id,{method:'DELETE'});toast('בוטל');ACT.grSchL()}catch(e){toast('הביטול נכשל')}};
/* תזכורת על הודעה – התראה מקומית בטלפון */
function LNg(){try{const C=window.Capacitor;return C&&C.isPluginAvailable&&C.isPluginAvailable('LocalNotifications')&&C.Plugins.LocalNotifications||null}catch(e){return null}}
ACT.grRem=el=>{const id=el.dataset.id;if(!LNg())return toast('תזכורות עובדות באפליקציה בטלפון');const t8=new Date();t8.setDate(t8.getDate()+1);t8.setHours(8,0,0,0);
 const O=[['בעוד שעה',Date.now()+3600000],['בעוד 3 שעות',Date.now()+3*3600000],['מחר ב-8:00',t8.getTime()]];
 dlg(`<h3>⏰ תזכיר לי</h3>${O.map(o=>`<button class="btn g w" data-a="grRemGo" data-id="${esc(id)}" data-at="${o[1]}" style="margin-bottom:6px">${o[0]}</button>`).join('')}<input type="datetime-local" id="grrma" style="width:100%;margin:4px 0 6px"><button class="btn g w" data-a="grRemGo" data-id="${esc(id)}" data-at="x" style="margin-bottom:6px">בזמן שבחרתי</button><button class="btn g w" data-a="closeDlg">ביטול</button>`)};
ACT.grRemGo=async el=>{const c=GR.c,P=LNg();if(!c||!P)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m)return;const at=el.dataset.at==='x'?new Date(String(($('#grrma')||{}).value||'')).getTime():+el.dataset.at;if(!(at>Date.now()))return toast('בחרו זמן עתידי');
 try{let p=await P.checkPermissions();if(p.display!=='granted')p=await P.requestPermissions();if(p.display!=='granted')return toast('צריך לאשר התראות');
  await P.schedule({notifications:[{id:Math.floor(Math.random()*2e9),title:'⏰ תזכורת · '+gName(c.g),body:(nm(m.by,m.byN)?nm(m.by,m.byN)+': ':'')+cut120(mSum(m).replace(/^⁣st:[a-z]+⁣/,'')),schedule:{at:new Date(at),allowWhileIdle:true},extra:{lp:'grrm',g:c.gid,m:m.id,u:SY.uid}}]});closeDlg();toast('⏰ אזכיר '+dLbl(at)+' '+hm(at))}catch(e){toast('התזכורת לא נקבעה')}};
(function(){const P=LNg();if(!P)return;try{P.addListener('localNotificationActionPerformed',a=>{const ex=a&&a.notification&&a.notification.extra||{};if(ex.lp!=='grrm'||ex.u!==SY.uid||!idOk(String(ex.g||'')))return;setTimeout(async()=>{try{await grOpenId(ex.g);setTimeout(()=>{try{grJump(ex.m,1)}catch(e){}},900)}catch(e){}},400)})}catch(e){}})();
/* הפיכת הודעה למשימה: פותח את מסך המשימות עם הטקסט */
ACT.grTask=el=>{const c=GR.c;if(!c)return;const m=c.msgs.find(x=>x.id===el.dataset.id);if(!m)return;closeDlg();const t=(cut120(mSum(m).replace(/^⁣st:[a-z]+⁣/,''))+' (מ'+(c.g.dm?'שיחה עם ':'קבוצת ')+gName(c.g)+(nm(m.by,m.byN)?', '+nm(m.by,m.byN):'')+')').slice(0,500);
 go('tk');let n=0;const f=()=>{const a=document.querySelector('form[data-f="tkAdd"]');if(a){a.hidden=false;const x=a.querySelector('textarea[name="txt"]');if(x){x.value=t;x.focus();try{x.scrollIntoView({block:'center'})}catch(e){}toast('בדקו את המשימה ולחצו שמור');return}}if(++n<20)setTimeout(f,150)};setTimeout(f,150)};
/* "מה פספסתי?" – סיכום AI של מה שלא נקרא */
ACT.grSum=async()=>{const c=GR.c;if(!c)return;const u=c.msgs.find(m=>m.id===c.unr),since=u?u.t-1:Math.max(0,(c.rt||0));dlg('<h3>✨ מה פספסתי?</h3><p class="note">מסכם…</p>');
 try{const r=await fnCall('grpSum',{gid:c.gid,since});const s=String(r&&r.sum||'').trim();if(!$('#dlg').open)return;dlg(`<h3>✨ מה פספסתי?</h3>${s?`<div style="white-space:pre-wrap;line-height:1.6">${esc(s)}</div><p class="note">סיכום אוטומטי של ${+r.n||0} הודעות – כדאי לעבור גם על ההודעות עצמן.</p>`:'<p class="note">אין הודעות חדשות לסכם.</p>'}<button class="btn g w" data-a="closeDlg">סגור</button>`)}
 catch(e){dlg(`<h3>✨ מה פספסתי?</h3><p class="note">${esc(e&&e.message&&!/internal/i.test(e.message)?e.message:'הסיכום לא זמין כרגע')}</p><button class="btn g w" data-a="closeDlg">סגור</button>`)}};
})();
