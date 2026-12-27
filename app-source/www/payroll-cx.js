/* שכר חודשי לכל העובדים + שעות מכספית + שליחה להנהלת החשבונות (24.12.2026, בקשת בעל העסק). קובץ עצמאי, נטען אחרי payroll.js, payroll-out.js ו-pay-cx-core.js.
   מנהל בלבד (PayUI.on). בלי הקובץ – שום מסך לא משתנה.
   V.payAll – חודש אחד, כל העובדים: כמה מזומן להביא, העברות, ועובדי תלוש עם סכום משוער (עד שיש תלוש מאושר – אז לפי הנטו שלו).
   קישור לעובד בכספית: על כרטיס העובד (subs[].cxe), בלי משתמש באפליקציה. השעות (cxBotTok op:'hours') נכנסות ל-S.wh לבד – pay-cx-core.js; חריגים מחכים לבדיקה.
     חודשים: הנוכחי והקודם בלבד, ולא לפני "שכר החל מחודש" (pay.from).
   שעון אחד (24.12.2026): גם ההחתמות באפליקציה (posClock: המשתמש של הכרטיס – pay.uid / ext.suid – והקוד האישי 'c_'+כרטיס) נכנסות, מאוחדות עם כספית (PayCx.merge).
     ההתאמות שכבר נשמרו במסך "שעות עובדים" (shfcfg/map: שם בכספית ← משתמש / כרטיס) הופכות לבד לקישור של הכרטיס. הקישורים נשלחים לשרת (posClock op:'cfg'),
     כדי שהחתמה באפליקציה אחרי כניסה בכספית תירשם כיציאה.
   payHr* – עריכה, הוספה ומחיקה של שעות מכל מסך (גם "שעות עובדים" – cx-hours.js).
   הנהלת חשבונות: payAcc בשרת (payroll-acc.js) – הכתובת, היום והסימון "נשלח" נשמרים שם. הקובץ מופק במכשיר (השכר שמור רק בו), ולכן השליחה האוטומטית
     יוצאת כשהאפליקציה נפתחת במכשיר שבו היא הופעלה, מהיום שנבחר בחודש. לא יוצאת כשיש חריגים או שהשעות עוד לא סופיות – ואז מוצגת הסיבה.
   S.payCx = { ign:[מפתח עובד בכספית שלא רלוונטי] }. משתמש ב: PayUI, PayCore, PayCx, PayOut, V, ACT, FRM, S, fnCall ועוד גלובלים של index.html. */
(function(){
'use strict';
if(typeof V==='undefined'||typeof ACT==='undefined'||typeof FRM==='undefined'||!window.PayUI||!window.PayCx||!window.PayCore)return;
const U=window.PayUI,CX=window.PayCx,big='style="min-height:48px"';
const on=()=>U.on(),ag=a=>U.ag(a),AR=k=>U.AR(k);
const cxOn=()=>{try{return on()&&typeof window.oxImpOk==='function'&&window.oxImpOk()}catch(e){return false}};
const call=(n,d)=>{d=Object.assign({},d);if(typeof SY!=='undefined'&&SY&&SY.sa&&SY.bizId)d.bizId=SY.bizId;return window.fnCall?window.fnCall(n,d):fnCall(n,d)};
const isEmp=s=>{try{return!!s&&(cat(s.cat)||{}).beh==='emp'}catch(e){return false}};
const emps=()=>S.subs.filter(s=>isEmp(s)&&!s.off).sort((a,b)=>String(a.name).localeCompare(String(b.name),'he'));
const linksOf=s=>Array.isArray(s&&s.cxe)?s.cxe.filter(x=>x&&x.e):[];
const monOk=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m||'');
const prevM=()=>addMon(U.curMon(),-1);
const X={H:{},A:{},map:null,staff:null,at:0,ld:0,err:'',iss:{},cfg:null,cfgErr:'',mon:'',busy:0,hold:null};
const err=e=>toast(e&&e.message||'הפעולה נכשלה');
let DK='lp-pacc-dev',CK='lp-pacc-cfg';try{DK=LK(DK);CK=LK(CK)}catch(e){}
const dev=()=>{try{let v=localStorage.getItem(DK);if(!v){v='d'+uid()+Date.now().toString(36);localStorage.setItem(DK,v)}return String(v).replace(/[^A-Za-z0-9_-]/g,'').slice(0,40)}catch(e){return''}};
const cfgL=()=>{if(X.cfg)return X.cfg;try{return JSON.parse(localStorage.getItem(CK)||'null')}catch(e){return null}};
const cfgPut=c=>{X.cfg=c;try{localStorage.setItem(CK,JSON.stringify(c))}catch(e){}};
const SC=['payAll','payMon','card','home','cxHrs'];
const redraw=()=>{try{const d=document.getElementById('dlg');if(d&&d.open)return;const a=document.activeElement;if(a&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))return;if(SC.includes(cur().v))rerender()}catch(e){}};

/* ---------- שעות מכספית ---------- */
/* מי הכרטיס הזה בשעון של האפליקציה: המשתמש המקושר, והקוד האישי של הכרטיס */
const uidOf=s=>s.pay&&typeof s.pay.uid==='string'&&s.pay.uid||s.ext&&typeof s.ext.suid==='string'&&s.ext.suid||'';
const whoOf=s=>[uidOf(s),'c_'+s.id].filter(Boolean);
const clkOn=()=>{try{return on()&&bzB()&&bzF('pos')}catch(e){return false}};
async function clock(m){if(!clkOn())return[];const y=+m.slice(0,4),k=+m.slice(5,7)-1;try{const r=await call('posClock',{op:'list',from:Date.UTC(y,k,1)-4*36e5,to:Math.min(Date.UTC(y,k+1,1)+12*36e5,Date.UTC(y,k,1)-4*36e5+62*864e5)});return r&&Array.isArray(r.recs)?r.recs:[]}catch(e){const q=e&&e.details&&e.details.reason;if(q==='feature-off'||q==='legacy')return[];throw e}}
/* התאמות שהמנהל כבר אישר ב"שעות עובדים" → קישור הכרטיס (פעם אחת לכל עובד בכספית; קישור שהוסר ביד לא חוזר – S.payCx.un) */
function fromMap(){if(!X.map)return false;let ch=false;const E=emps(),un=S.payCx&&Array.isArray(S.payCx.un)?S.payCx.un:[],M=new Map(Object.entries(X.map).map(([k,u])=>[CX.nk(k),u]));
 ppl().forEach(p=>{if(p.dup)return;const u=M.get(CX.nk(p.nm));if(!u)return;const c=E.filter(s=>whoOf(s).includes(u)),s=c.find(x=>x.pay)||(c.length===1?c[0]:null);if(!s)return;
  p.ids.forEach(x=>{if(linkedTo(x)||un.includes(CX.lk(x.br,x.e)))return;s.cxe=linksOf(s).concat({br:x.br,e:x.e,nm:x.nm});ch=true})});return ch}
/* הקישורים לשרת: משתמש + קוד אישי + כספית = אדם אחד */
const GK=(()=>{try{return LK('lp-clk-g')}catch(e){return'lp-clk-g'}})();
async function pushG(){if(!clkOn())return;const g=emps().map(s=>({w:whoOf(s),c:linksOf(s).map(l=>CX.lk(l.br,l.e))})).filter(x=>x.w.length>1||x.c.length).slice(0,300),j=JSON.stringify(g);if(!g.length&&!localStorage.getItem(GK))return;if(localStorage.getItem(GK)===j)return;try{await call('posClock',{op:'cfg',g});localStorage.setItem(GK,j)}catch(e){}}
const okMon=(s,m)=>!(s.pay&&monOk(s.pay.from)&&m<s.pay.from);
function applyAll(){let ch=false;X.iss={};
 [prevM(),U.curMon()].forEach(m=>{const list=X.H[m]||[],app=X.A[m]||[];if(!list.length&&!app.length)return;
  emps().forEach(s=>{const L=linksOf(s),W=whoOf(s);if(!okMon(s,m)||!(L.length||app.some(r=>r&&W.includes(r.who))))return;
   const p=CX.plan({sub:s.id,links:L,who:W,app,skip:s.cxx,wh:AR('wh'),list,mon:m,today:today(),uid});if(CX.apply(AR('wh'),p))ch=true;X.iss[s.id+'|'+m]={L:p.issues,man:p.man}})});
 if(ch)save();return ch}
async function load(force){if(!(cxOn()||clkOn())||X.ld||(!force&&Date.now()-X.at<30*60e3))return;X.ld=1;X.err='';
 try{const ms=[prevM(),U.curMon()],[R,A,G]=await Promise.all([Promise.all(ms.map(m=>cxOn()?call('cxBotTok',{op:'hours',m}):null)),Promise.all(ms.map(clock)),call('shApi',{op:'cfg'}).catch(()=>null)]);
  ms.forEach((m,i)=>{X.H[m]=(R[i]&&Array.isArray(R[i].list)?R[i].list:[]);X.A[m]=A[i]});if(G){X.map=G.map||{};X.staff=Array.isArray(G.staff)?G.staff:null}X.at=Date.now();if(fromMap())save();applyAll();pushG()}
 catch(e){X.err=e&&e.message||'השעות מכספית לא נטענו';X.at=Date.now()-28*60e3}
 X.ld=0;redraw()}
const issOf=(id,m)=>(X.iss[id+'|'+m]||{L:[]}).L;
const allIss=()=>{const o=[];Object.keys(X.iss).forEach(k=>{const i=k.lastIndexOf('|'),s=subById(k.slice(0,i));if(s)X.iss[k].L.forEach(x=>o.push({s,m:k.slice(i+1),x}))});return o};
const ppl=()=>CX.people([].concat(X.H[prevM()]||[],X.H[U.curMon()]||[]));
const pk=p=>p.ids.map(x=>CX.lk(x.br,x.e)).sort().join(',');
const ign=()=>S.payCx&&Array.isArray(S.payCx.ign)?S.payCx.ign:[];
const linkedTo=x=>S.subs.find(s=>linksOf(s).some(l=>l.br===x.br&&l.e===x.e));
function free(){const G=ign();return ppl().map(p=>Object.assign({},p,{ids:p.ids.filter(x=>!linkedTo(x))})).filter(p=>p.ids.length&&!G.includes(pk(p)))}
function setLinks(s,ids){/* עובד בכספית שייך לכרטיס אחד בלבד */
 S.subs.forEach(o=>{if(o!==s&&linksOf(o).some(l=>ids.some(x=>x.br===l.br&&x.e===l.e)))o.cxe=linksOf(o).filter(l=>!ids.some(x=>x.br===l.br&&x.e===l.e))});
 const un=linksOf(s).filter(l=>!ids.some(x=>x.br===l.br&&x.e===l.e)).map(l=>CX.lk(l.br,l.e)),now=ids.map(x=>CX.lk(x.br,x.e));S.payCx=Object.assign({},S.payCx,{un:(S.payCx&&Array.isArray(S.payCx.un)?S.payCx.un:[]).concat(un).filter((k,i,a)=>!now.includes(k)&&a.indexOf(k)===i).slice(-200)});
 s.cxe=ids.map(x=>({br:x.br,e:x.e,nm:x.nm}));
 /* קישור שהוסר / עבר: השעות שהגיעו ממנו בחודש הנוכחי והקודם יורדות מהכרטיס (לא שורה שנערכה ביד), כדי שלא ייספרו פעמיים */
 const fr=prevM()+'-01',W=AR('wh');for(let i=W.length-1;i>=0;i--){const w=W[i];if(!w||w.src!=='cx'||!w.ck||w.cx||String(w.d)<fr)continue;const o=subById(w.sub),k=w.ck.split('|').slice(0,2).join('|');if(o&&!linksOf(o).some(l=>CX.lk(l.br,l.e)===k)&&!whoOf(o).some(u=>'app|'+u===k))W.splice(i,1)}
 save();applyAll();pushG();if(X.map)saveMap()}
/* אותה התאמה גם בטבלה של "שעות עובדים" (התראות איחור, גיטי לעובד) – רק הוספה */
async function saveMap(){const M=Object.assign({},X.map),H=new Set(Object.keys(M).map(CX.nk));let ch=0;emps().forEach(s=>{const u=uidOf(s)||('c_'+s.id);if(!linksOf(s).length)return;linksOf(s).forEach(l=>{if(l.nm&&l.nm.length<=60&&!H.has(CX.nk(l.nm))&&(!uidOf(s)||!X.staff||X.staff.some(z=>z.uid===u))){M[l.nm]=u;H.add(CX.nk(l.nm));ch=1}})});if(!ch||Object.keys(M).length>100)return;try{const r=await call('shApi',{op:'setCfg',map:M});X.map=r&&r.map||M}catch(e){}}
const brs=p=>[...new Set(p.ids.map(x=>x.br).filter(Boolean))].join(', ');

/* שורת הקישור במסך "שכר חודשי" ובהגדרות השכר */
const linkTxt=s=>{const L=linksOf(s);return L.length?[...new Set(L.map(x=>x.nm||('עובד '+x.e)))].join(', ')+' · '+[...new Set(L.map(x=>x.br).filter(Boolean))].join(', '):'לא מקושר'};
window.payCxRowH=s=>{if(!(cxOn()||clkOn())||!s)return'';return `<button type="button" class="li" data-a="payCxLink" data-id="${esc(s.id)}"><div class="m"><b>עובד בכספית ומשתמש באפליקציה</b><small>כספית: ${esc(linkTxt(s))}<br>משתמש: ${esc(uTxt(s))}</small></div>${typeof ico==='function'?ico('chev','chev'):''}</button>`};
/* המשתמש באפליקציה (רשות) – על אותו כרטיס */
const staffL=()=>X.staff||(typeof ADM!=='undefined'&&Array.isArray(ADM.staff)?ADM.staff.map(u=>({uid:u.uid,name:u.name||String(u.email||'').split('@')[0]})):[]);
const uTxt=s=>{const u=uidOf(s);if(!u)return'בלי משתמש';const x=staffL().find(z=>z.uid===u);return x?x.name:'מקושר'};
function setUser(s,u){if(uidOf(s)===u)return[];const L=[];S.subs.forEach(o=>{if(o===s||!u||uidOf(o)!==u)return;if(o.pay&&o.pay.uid===u)o.pay.uid='';if(o.ext&&o.ext.suid===u)delete o.ext.suid;L.push(o)});
 if(s.pay)s.pay.uid=u;s.ext=Object.assign({},s.ext);if(u)s.ext.suid=u;else delete s.ext.suid;if(U.PD.p&&U.PD.sub===s.id)U.PD.p.uid=u;return L}
/* כרטיס ריק שנפתח לבד לאותו משתמש (emp-autocard.js) – מוסתר אחרי שהקישור עבר, כדי שלא יהיו שני כרטיסים לאותו עובד */
function hideEmpty(L){const H=L.filter(o=>isEmp(o)&&!o.off&&!o.pay&&!linksOf(o).length&&!S.tx.some(t=>t.sub===o.id)&&!['wh','bon','psl','enotes'].some(k=>(S[k]||[]).some(z=>z&&z.sub===o.id)));H.forEach(o=>{o.off=true});if(H.length)save();return H.map(o=>o.name).join(', ')}
ACT.payCxLink=el=>{if(!(cxOn()||clkOn()))return;const s=subById(el.dataset.id);if(!isEmp(s))return;if(!X.at||X.ld){toast('טוען את העובדים מכספית…');load(true).then(()=>{if(X.at)linkDlg(s)});return}linkDlg(s)};
function linkDlg(s){const P=ppl(),mine=linksOf(s);
 dlg(`<h3>${esc(s.name)} – קישורים</h3><p class="note">כל הקישורים על כרטיס אחד. השעות מכספית ומהשעון באפליקציה מתחברות ונכנסות לשכר לבד.</p><h4 style="margin:8px 0 4px">עובד בכספית</h4>${P.length?'':`<p class="note">${esc(X.err||'עוד לא הגיעו עובדים עם שעות מכספית בחודשיים האחרונים.')}</p>`}<form data-f="payCxLinkF"><input type="hidden" name="id" value="${esc(s.id)}">
 ${P.map((p,i)=>{const o=p.ids.map(linkedTo).find(z=>z&&z!==s),c=p.ids.some(x=>mine.some(l=>l.br===x.br&&l.e===x.e));return `<label class="cb" style="min-height:48px"><input type="checkbox" name="p" value="${i}"${c?' checked':''}> <span>${esc(p.nm)} <small class="note">${esc(brs(p))}${o?' · מקושר ל'+esc(o.name):''}</small></span></label>`}).join('')}
 <label class="f" style="margin-top:12px"><span>משתמש באפליקציה (לא חובה)</span><select name="u" style="min-height:48px"><option value="">בלי משתמש</option>${(()=>{const u=uidOf(s),L=staffL();return L.map(z=>`<option value="${esc(z.uid)}"${z.uid===u?' selected':''}>${esc(z.name)}</option>`).join('')+(u&&!L.some(z=>z.uid===u)?`<option value="${esc(u)}" selected>משתמש שמור</option>`:'')})()}</select></label>
 <div class="row" style="margin-top:12px"><button type="submit" class="btn grow" ${big}>שמירה</button><button type="button" class="btn g grow" ${big} data-a="closeDlg">ביטול</button></div></form>`)}
FRM.payCxLinkF=f=>{if(!(cxOn()||clkOn()))return;const s=subById(f.elements.id.value);if(!isEmp(s))return;const P=ppl(),ids=[];f.querySelectorAll('input[name=p]:checked').forEach(i=>{const p=P[+i.value];if(p)ids.push(...p.ids)});
 /* קישור ישן שלא מופיע ברשימה (לא עבד בחודשיים האחרונים) – נשאר */const seen=new Set(P.flatMap(p=>p.ids.map(x=>CX.lk(x.br,x.e))));linksOf(s).forEach(l=>{if(!seen.has(CX.lk(l.br,l.e)))ids.push(l)});
 const L0=setUser(s,f.elements.u.value);setLinks(s,ids);const h=hideEmpty(L0);closeDlg();toast('הקישורים נשמרו'+(h?'. הכרטיס הריק הכפול "'+h+'" הוסתר':''));rerender()};
/* עובדים בכספית שעוד לא קושרו */
const eCats=()=>(S.cats||[]).filter(c=>c&&c.beh==='emp'&&!c.off&&!c.hid);
function freeH(){const F=free();if(!F.length)return'';const E=emps();
 return `<div class="sec"><h3>עובדים בכספית שעוד לא קושרו (${F.length})</h3></div><div class="card"><p class="note" style="margin-top:0">בוחרים לכל אחד את הכרטיס שלו באפליקציה. לא צריך לפתוח משתמש.</p>${F.map((p,i)=>{const sg=p.dup?[]:E.filter(s=>CX.nk(s.name)===CX.nk(p.nm)),g=sg.length===1?sg[0].id:'';
  return `<div style="padding:8px 0;border-bottom:1px solid var(--line)"><b>${esc(p.nm)}</b> <small class="note">${esc(brs(p))}</small><label class="f" style="margin:6px 0"><span>${g?'הצעה לפי השם':'הכרטיס באפליקציה'}</span><select id="pcx${i}" aria-label="כרטיס עבור ${esc(p.nm)}" style="min-height:48px"><option value="">— בחירה —</option>${eCats().map(c=>`<optgroup label="${esc(c.name)}">${E.filter(s=>s.cat===c.id).map(s=>`<option value="${esc(s.id)}"${s.id===g?' selected':''}>${esc(s.name)}</option>`).join('')}<option value="+${esc(c.id)}">＋ כרטיס חדש ב${esc(c.name)}</option></optgroup>`).join('')}</select></label>
  <div class="row"><button type="button" class="btn s grow" ${big} data-a="payCxPick" data-k="${esc(pk(p))}" data-i="${i}">קישור</button><button type="button" class="btn g s grow" ${big} data-a="payCxIgn" data-k="${esc(pk(p))}">לא רלוונטי</button></div></div>`}).join('')}</div>`}
ACT.payCxPick=el=>{if(!cxOn())return;const p=free().find(x=>pk(x)===el.dataset.k),e=document.getElementById('pcx'+el.dataset.i),v=e?e.value:'';if(!p)return rerender();if(!v)return toast('בחרו כרטיס');
 let s;if(v[0]==='+'){const c=eCats().find(z=>z.id===v.slice(1));if(!c)return;s={id:uid(),cat:c.id,name:p.nm.slice(0,60)};S.subs.push(s)}else s=subById(v);if(!isEmp(s))return;
 setLinks(s,linksOf(s).concat(p.ids));toast('קושר ל'+s.name);rerender()};
ACT.payCxIgn=el=>{if(!cxOn())return;const k=el.dataset.k;ask('להסתיר את העובד מהרשימה? אפשר תמיד לקשר אותו מתוך כרטיס העובד.',()=>{S.payCx=Object.assign({},S.payCx,{ign:ign().filter(x=>x!==k).concat(k).slice(-200)});save();rerender()},'הסתרה')};

/* ---------- חריגים ---------- */
const KT={noin:'יציאה בלי כניסה – לא נספר בשכר',diff:'הפרש של יותר מחצי שעה בין כספית לאפליקציה',noout:'לא הוחתמה יציאה – לא נספר בשכר',long:'משמרת ארוכה מ-14 שעות',zero:'משמרת של 0 שעות',over:'חופף למשמרת אחרת',chg:'השתנה בכספית אחרי שערכת'};
const issH=(o,nm)=>`<div style="padding:8px 0;border-bottom:1px solid var(--line)" data-iss="${o.x.k}"><b>${nm?esc(o.s.name)+' · ':''}${esc(dfmt(o.x.d))} · <bdi dir="ltr">${esc(o.x.in||'?')}–${esc(o.x.out||'?')}</bdi></b><div class="note">${KT[o.x.k]||''}${o.x.br?' · '+esc(o.x.br):''}</div><div class="row" style="margin-top:6px"><button type="button" class="btn s grow" ${big} data-a="payCxFix" data-id="${esc(o.s.id)}" data-m="${o.m}" data-k="${esc(o.x.ck||'')}" data-w="${esc(o.x.id||'')}">תיקון</button>${o.x.k==='noout'||o.x.k==='noin'?'':`<button type="button" class="btn g s grow" ${big} data-a="payCxOk" data-w="${esc(o.x.id)}">תקין</button>`}<button type="button" class="btn g s grow" ${big} data-a="payCxSkip" data-id="${esc(o.s.id)}" data-k="${esc(o.x.ck||'')}" data-w="${esc(o.x.id||'')}">לא לספור</button></div></div>`;
const whBy=id=>AR('wh').find(w=>w&&w.id===id);
ACT.payCxFix=el=>{if(!on())return;const d=el.dataset,s=subById(d.id);if(!isEmp(s))return;const w=d.w?whBy(d.w):null,o=d.nw?{d:d.d||today(),in:'',out:'',brk:0,nw:1}:issOf(s.id,d.m).find(x=>d.w?x.id===d.w:x.ck===d.k)||(w&&{id:w.id,ck:w.ck||'',d:w.d,in:w.in,out:w.out,brk:+w.brk||0});if(!o)return rerender();
 dlg(`<h3>${esc(s.name)} · ${esc(dfmt(o.d))}</h3><form data-f="payCxFixF" novalidate><input type="hidden" name="id" value="${esc(s.id)}"><input type="hidden" name="w" value="${esc(o.id||'')}"><input type="hidden" name="k" value="${esc(o.ck||'')}">${o.nw?fld('תאריך','d',o.d,'date','required'):`<input type="hidden" name="d" value="${esc(o.d)}">`}<input type="hidden" name="i0" value="${esc(o.in)}"><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${fld('כניסה','in',o.in,'time')}${fld('יציאה','out',o.out,'time')}</div>${fld('הפסקה (דקות)','brk',o.brk?String(o.brk):'','text','inputmode="numeric" autocomplete="off" placeholder="0"')}<p class="note">יציאה מוקדמת מהכניסה = עד אחרי חצות. התיקון נשמר באפליקציה ונספר בשכר. בכספית השעות לא משתנות.</p><div class="row"><button type="submit" class="btn grow" ${big}>שמירה</button>${o.nw?'':`<button type="button" class="btn r grow" ${big} data-a="payCxSkip" data-id="${esc(s.id)}" data-k="${esc(o.ck||'')}" data-w="${esc(o.id||'')}">מחיקה</button>`}<button type="button" class="btn g grow" ${big} data-a="closeDlg">ביטול</button></div></form>`)};
FRM.payCxFixF=f=>{if(!on())return;const g=n=>String((f.elements[n]||{}).value||'').trim(),s=subById(g('id'));if(!isEmp(s))return;const a=g('in'),b=g('out'),k=g('brk'),d=g('d'),re=/^([01]\d|2[0-3]):[0-5]\d$/;
 if(!re.test(a)||!re.test(b))return toast('שעת כניסה ויציאה בפורמט HH:MM');if(a===b)return toast('שעת הכניסה והיציאה זהות');if(!PayCore.ymdOk(d)||d>today())return toast('תאריך לא תקין');if(!/^\d{0,4}$/.test(k))return toast('הפסקה: מספר דקות שלם');const brk=+k||0;
 if(brk>=PayCore.shiftMin({d,in:a,out:b,brk:0}).gross)return toast('ההפסקה ארוכה מהמשמרת');
 let w=whBy(g('w'));if(w){if(w.src!=='cx')Object.assign(w,{src:'man'});else if(!(w.cx&&typeof w.cx==='object'))w.cx={d:w.d,in:w.in,out:w.out,brk:w.brk};Object.assign(w,{in:a,out:b,brk,okv:1});delete w.chg}
 else if(!g('k')){const z=CX.span({d,in:a,out:b});if(AR('wh').some(x=>{const y=x&&x.sub===s.id&&CX.span(x);return y&&y[0]<z[1]&&z[0]<y[1]}))return toast('כבר יש שעות באותו זמן. אפשר לערוך אותן');AR('wh').push({id:uid(),sub:s.id,d,in:a,out:b,brk,src:'man',n:''})}
 else{AR('wh').push({id:uid(),sub:s.id,d,in:a,out:b,brk,src:'cx',n:'',ck:g('k'),cx:{d,in:g('i0'),out:'',brk:0},okv:1})}
 save();applyAll();closeDlg();toast('השעות נשמרו');rerender();later()};
ACT.payCxOk=el=>{const w=whBy(el.dataset.w);if(!on()||!w)return;w.okv=1;delete w.chg;save();applyAll();rerender();later()};
/* מחיקת שורה מכספית – נרשמת, כדי שלא תחזור בעדכון הבא (נקרא גם מ-payroll.js) */
window.payCxDel=w=>{try{if(!w||w.src!=='cx'||!w.ck)return;const s=subById(w.sub);if(s)s.cxx=(Array.isArray(s.cxx)?s.cxx:[]).filter(k=>k!==w.ck).concat(w.ck).slice(-400)}catch(e){}};
ACT.payCxSkip=el=>{if(!on())return;const d=el.dataset;ask('לא לספור את המשמרת הזו בשכר? היא לא תחזור בעדכון הבא.',()=>{const w=whBy(d.w);if(w){window.payCxDel(w);const L=AR('wh'),i=L.indexOf(w);if(i>=0)L.splice(i,1)}else if(d.k)window.payCxDel({src:'cx',ck:d.k,sub:d.id});save();applyAll();rerender();later()},'לא לספור')};
/* במסך "שכר חודשי" של עובד אחד (payroll.js) */
window.payCxMonH=(s,m)=>{try{if(!(cxOn()||clkOn()))return'';const L=issOf(s.id,m),man=(X.iss[s.id+'|'+m]||{}).man||0;return window.payCxRowH(s)+(L.length?`<div class="card"><span class="tag t1">לבדיקה</span>${L.map(x=>issH({s,m,x})).join('')}</div>`:'')+(man?`<p class="note">${man} משמרות מכספית לא נוספו, כי כבר הוקלדו ידנית שעות באותו זמן.</p>`:'')}catch(e){return''}};

/* ---------- המסך: כל העובדים בחודש ---------- */
const kindOf=s=>s.pay.slip?'slip':s.pay.m==='העברה'?'tr':'cash';
const est=r=>r.slip?r.slip.net:r.calc+r.bonus;/* תלוש: משוער = לפי החישוב + בונוסים שעוברים להנהלת החשבונות; אחרי תלוש מאושר – הנטו */
function model(m){const o={cash:[],tr:[],slip:[],no:[]};emps().forEach(s=>{if(!s.pay){o.no.push(s);return}if(!okMon(s,m))return;const r=U.monSum(s,m);if(r)o[kindOf(s)].push({s,r})});return o}
const hmm=n=>Math.floor((n||0)/60)+':'+String(Math.round(n||0)%60).padStart(2,'0');
function rowH({s,r},k,m){const p=[];if(r.mode==='mo')p.push('בסיס '+ag(r.base));else p.push(hmm(r.minutes)+' שעות · '+ag(r.base));r.adds.forEach(a=>{if(a.amt)p.push((a.n||'תוספת')+' '+ag(a.amt))});r.bons.forEach(b=>{if(b.a)p.push((b.n||'בונוס')+' '+ag(b.a))});if(r.paid)p.push('שולם '+ag(r.paid));
 const n=issOf(s.id,m).length,v=k==='slip'?est(r):Math.max(0,r.left),c=k!=='slip'&&r.left<=0;
 return `<div class="card" style="padding:10px;margin-bottom:8px" data-emp="${esc(s.id)}"><button type="button" class="li" style="margin:0;border:0;width:100%;min-height:48px" data-a="payAllGo" data-id="${esc(s.id)}"><div class="m"><b>${esc(s.name)}</b>${n?` <span class="tag t1">${n} לבדיקה</span>`:''}<small>${esc(p.join(' · '))}</small></div><div class="a">${c?(r.due||r.paid?(r.left<0?'שולם ביתר '+ag(-r.left):'שולם ✓'):'—'):ag(v)}${k==='slip'?`<small>${r.slip?'נטו לפי התלוש':'ברוטו משוער'}</small>`:''}</div></button><button type="button" class="btn g s w" ${big} data-a="payAllBon" data-id="${esc(s.id)}">＋ בונוס או תוספת חד-פעמית</button></div>`}
const defM=()=>+today().slice(8)<=15?prevM():U.curMon();
V.payAll=()=>{const T='שכר חודשי – כל העובדים';if(!on())return{t:T,h:'<div class="empty">המסך זמין למנהל בלבד</div>'};if(!monOk(X.mon))X.mon=defM();const m=X.mon,M=model(m);
 load();loadCfg();loadSelf();
 let h=`<div class="row" style="margin-bottom:8px"><button type="button" class="btn g grow" ${big} data-a="payAllM" data-v="-1">› הקודם</button><b class="grow" style="text-align:center;align-self:center">${esc(mfmt(m))}</b><button type="button" class="btn g grow" ${big} data-a="payAllM" data-v="1"${m>=U.curMon()?' disabled':''}>הבא ‹</button></div>`;
 const cs=M.cash.reduce((a,x)=>a+Math.max(0,x.r.left),0),cn=M.cash.filter(x=>x.r.left>0).length;
 h+=`<div class="hero" id="payCash"><small>מזומן להביא · ${esc(mfmt(m))}</small><div class="big">${ag(cs)}</div><small>${cn?'ל-'+cn+' עובדים':'אין מזומן לתשלום'}${m===U.curMon()?' · עד היום, החודש עוד לא נגמר':''}</small></div>`;
 if(m===prevM()||m===U.curMon()){const I=allIss().filter(o=>o.m===m);if(I.length)h+=`<div class="card" id="payIss"><span class="tag t1">לבדיקה</span> <b>${I.length} משמרות</b>${I.map(o=>issH(o,1)).join('')}</div>`}
 if(cxOn()||clkOn())h+=`<p class="note">${X.ld?'טוען שעות…':X.err?esc(X.err):X.at?hrsAt():''} <button type="button" class="btn g s" style="min-height:44px" data-a="payCxRe">רענון שעות</button></p>`;
 h+=freeH();
 const sec=(t,L,k)=>L.length?`<div class="sec"><h3>${t}</h3></div>`+L.map(x=>rowH(x,k,m)).join(''):'';
 h+=sec('מזומן',M.cash,'cash')+sec('העברה בנקאית',M.tr,'tr')+sec('תלוש',M.slip,'slip');
 if(M.slip.some(x=>!x.r.slip))h+='<p class="note">הסכום המשוער הוא ברוטו, לפני ניכויים. כשתלוש נקלט ומאושר, מוצג הנטו שלו.</p>';
 if(M.no.length)h+=`<div class="sec"><h3>בלי הגדרות שכר (${M.no.length})</h3></div>`+M.no.map(s=>`<button type="button" class="li" data-a="payOpen" data-id="${esc(s.id)}"><div class="m"><b>${esc(s.name)}</b><small>${esc((cat(s.cat)||{}).name||'')} · לחיצה להגדרת שכר, מזומן או תלוש</small></div>${typeof ico==='function'?ico('chev','chev'):''}</button>`).join('');
 if(!M.cash.length&&!M.tr.length&&!M.slip.length&&!M.no.length)h+='<div class="empty">אין עובדים. מוסיפים עובד בקטגוריית המשכורות, בלי לפתוח לו משתמש.</div>';
 if(clkOn())h+=`<div class="sec"><h3>שעון נוכחות באפליקציה</h3></div><div class="card" id="payClk"><p style="margin:0 0 6px">עובד יכול להיכנס בכספית ולצאת באפליקציה, או להפך. זו נספרת משמרת אחת.</p><button type="button" class="btn g w" ${big} role="switch" aria-checked="${X.self===true}" data-a="payClkSelf"${X.self===undefined?' disabled':''}>החתמה מהטלפון של העובד: ${X.self===undefined?'טוען…':X.self?'פעילה':'כבויה'}</button><p class="note">כשהיא פעילה, כל עובד עם משתמש יכול להחתים מכל מקום, גם מחוץ לחנות. החתמה בקוד אישי במחשב הקופה עובדת תמיד.</p><button type="button" class="btn g w" ${big} role="switch" aria-checked="${X.kp===true}" data-a="payClkKp"${X.kp===undefined?' disabled':''}>שעון עם 4 ספרות לכל עובד ומנהל: ${X.kp===undefined?'טוען…':X.kp?'פעיל':'כבוי'}</button><p class="note">מופיע בבית של כל מי שנכנס לאפליקציה. מקלידים 4 ספרות ובוחרים כניסה או יציאה.</p></div>`;
 h+=accH(m,M);return{t:T,s:mfmt(m),h}};
const hrsAt=()=>{const a=[].concat(X.H[prevM()]||[],X.H[U.curMon()]||[]).reduce((x,y)=>Math.max(x,y.at||0),0);return a?'שעות מכספית עודכנו: '+esc(new Date(a).toLocaleString('he-IL',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'})):'עוד לא הגיעו שעות מכספית'};
ACT.payAllOpen=el=>{if(!on())return;X.mon=monOk(el&&el.dataset.m)?el.dataset.m:defM();go('payAll')};
ACT.payAllM=el=>{const n=addMon(X.mon,+el.dataset.v);if(n>U.curMon())return;X.mon=n;rerender()};
ACT.payAllGo=el=>{const s=subById(el.dataset.id);if(!on()||!s||!s.pay)return;U.PM.sub=s.id;U.PM.mon=X.mon;go('payMon',s.id)};
ACT.payAllBon=el=>{const s=subById(el.dataset.id);if(!on()||!s||!s.pay)return;U.PM.sub=s.id;U.PM.mon=X.mon;ACT.payBonEd({dataset:{}})};
async function loadSelf(){if(!clkOn()||X.self!==undefined||X.selfL)return;X.selfL=1;try{const r=await call('posClock',{op:'cfg'});X.self=!!r.self;if(typeof r.kp==='boolean')X.kp=r.kp;redraw()}catch(e){}}
ACT.payClkKp=async()=>{if(!clkOn()||X.kp===undefined)return;try{const r=await call('posClock',{op:'cfg',kp:!X.kp});X.kp=!!r.kp;toast(X.kp?'השעון עם 4 ספרות פעיל':'השעון עם 4 ספרות כבוי')}catch(e){err(e)}rerender()};
ACT.payClkSelf=()=>{if(!clkOn())return;const v=!X.self,go2=async()=>{try{const r=await call('posClock',{op:'cfg',self:v});X.self=!!r.self;toast(X.self?'העובדים יכולים להחתים מהטלפון':'ההחתמה מהטלפון כבויה')}catch(e){err(e)}rerender()};if(v)ask('להפעיל החתמה מהטלפון לכל העובדים שיש להם משתמש? הם יוכלו להחתים גם מחוץ לחנות.',go2,'הפעלה');else go2()};
ACT.payCxRe=()=>{X.at=0;load(true);rerender()};

/* ---------- הנהלת חשבונות ---------- */
async function loadCfg(force){if(!on()||X.cfgL||(X.cfg&&!force)||(X.cfgErr&&!force&&Date.now()-X.cfgT<60e3))return X.cfg;X.cfgL=1;X.cfgT=Date.now();X.cfgErr='';try{const r=await call('payAcc',{op:'get'});cfgPut({cfg:r.cfg||{},sent:r.sent||{}})}catch(e){X.cfgErr=e&&e.message||'ההגדרות לא נטענו'}X.cfgL=0;redraw();return X.cfg}
const slipL=m=>model(m).slip;
/* למה עוד אי אפשר לשלוח לבד. '' = אפשר */
function why(m){const L=slipL(m);if(!L.length)return'אין עובדים בתלוש';const is=L.filter(x=>issOf(x.s.id,m).length);if(is.length)return'יש שעות לבדיקה אצל '+is.map(x=>x.s.name).join(', ');
 for(const {s,r} of L){if(r.mode==='mo')continue;const K=linksOf(s);if(K.length||r.minutes){const f=K.length?CX.finalOf(K,X.H[m],m):'ok';if(f==='wait')return'השעות של '+s.name+' מכספית עוד לא סופיות לחודש';if(f==='none'&&!r.minutes)return'אין שעות ל'+s.name}else if(!r.minutes)return'אין שעות ל'+s.name}return''}
function accH(m,M){if(!M.slip.length&&!(cfgL()&&cfgL().cfg&&cfgL().cfg.to))return'';const C=cfgL(),c=C&&C.cfg||{},st=C&&C.sent&&C.sent[m];
 let h=`<div class="sec"><h3>הנהלת חשבונות</h3></div><div class="card" id="payAccC">`;
 if(X.cfgErr&&!C)h+=`<p class="note">${esc(X.cfgErr)}</p>`;
 h+=`<p style="margin:0 0 6px">${c.to?'נשלח אל <bdi dir="ltr">'+esc(c.to)+'</bdi>':'עוד לא הוגדרה כתובת מייל'}</p>`;
 if(c.to)h+=`<p class="note" style="margin:0 0 6px">${c.auto?`שליחה אוטומטית: פעילה, מה-${+c.day||1} בחודש`+(c.dev&&c.dev!==dev()?'. היא מופעלת ממכשיר אחר. כדי לשלוח מכאן, שומרים את ההגדרות במכשיר הזה.':', כשהאפליקציה נפתחת במכשיר הזה'):'שליחה אוטומטית: כבויה'}</p>`;
 h+=st?`<p><span class="tag t3">נשלח</span> ${esc(new Date(st.at).toLocaleString('he-IL',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'}))}${st.auto?' · אוטומטית':''}</p>`:c.to&&m<U.curMon()&&M.slip.length?`<p><span class="tag t1">עוד לא נשלח</span>${c.auto&&m>=(c.from||'')&&why(m)?' '+esc(why(m)):''}</p>`:'';
 if(M.slip.length)h+=`<button type="button" class="btn w" ${big} data-a="payAccSend"${X.busy?' disabled':''}>${st?'שליחה חוזרת במייל':'שליחה עכשיו במייל'}</button><button type="button" class="btn g w" style="min-height:48px;margin-top:8px" data-a="payAccShare"${X.busy?' disabled':''}>שיתוף הדוח (וואטסאפ ועוד)</button>`;
 return h+`<button type="button" class="btn g w" style="min-height:48px;margin-top:8px" data-a="payAccCfg">הגדרות שליחה</button></div>`}
ACT.payAccCfg=async()=>{if(!on())return;if(!X.cfg)await loadCfg(true);const c=X.cfg&&X.cfg.cfg||{};if(!X.cfg)return toast(X.cfgErr||'ההגדרות לא נטענו');
 dlg(`<h3>שליחה להנהלת החשבונות</h3><form data-f="payAccCfgF" novalidate>${fld('מייל של הנהלת החשבונות','to',c.to||'','email','autocomplete="off" dir="ltr"')}${fld('מאיזה יום בחודש להכין את החודש הקודם (1–15)','day',String(c.day||1),'number','min="1" max="15" inputmode="numeric"')}<label class="cb"><input type="checkbox" name="auto" value="1"${c.auto===false?'':' checked'}> לשלוח אוטומטית, בלי אישור</label><p class="note">השליחה יוצאת כשפותחים את האפליקציה במכשיר הזה, מהיום שנבחר. אם יש שעות לבדיקה, הדוח מחכה ונשלח אחרי שמתקנים. ביום שנבחר תגיע התראה לטלפון.</p><div class="row"><button type="submit" class="btn grow" ${big}>שמירה</button><button type="button" class="btn g grow" ${big} data-a="closeDlg">ביטול</button></div></form>`)};
FRM.payAccCfgF=async f=>{if(!on())return;const to=String(f.elements.to.value||'').trim(),day=+f.elements.day.value,auto=f.elements.auto.checked;if(!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(to))return toast('כתובת מייל לא תקינה');if(!Number.isInteger(day)||day<1||day>15)return toast('יום בחודש: 1 עד 15');
 try{const r=await call('payAcc',{op:'set',to,day,auto,dev:dev()});cfgPut({cfg:r.cfg,sent:r.sent||{}});closeDlg();toast('ההגדרות נשמרו');rerender()}catch(e){err(e)}};
const b64=async d=>{const a=new Uint8Array(await new Blob([d]).arrayBuffer());let s='';for(let i=0;i<a.length;i+=32768)s+=String.fromCharCode.apply(null,a.subarray(i,i+32768));return btoa(s)};
async function send(m,auto){const F=PayOut.accFile(m);if(!F)throw new Error('אין עובדים בתלוש');const r=await call('payAcc',{op:'send',m,b64:await b64(F.data),n:F.n,auto:!!auto,rid:'r'+uid()+Date.now().toString(36)});if(r&&r.sent)cfgPut({cfg:(X.cfg||{}).cfg||{},sent:r.sent});return r}
ACT.payAccSend=async()=>{if(!on()||X.busy)return;if(!X.cfg)await loadCfg(true);const c=X.cfg&&X.cfg.cfg||{},m=X.mon;if(!c.to)return ACT.payAccCfg();const w=[];if(m>=U.curMon())w.push('החודש עוד לא נגמר.');const y=why(m);if(y)w.push(y+'.');
 ask(`לשלוח את שעות ${mfmt(m)} אל ${c.to}?${w.length?' שימו לב: '+w.join(' '):''}`,async()=>{X.busy=1;rerender();try{await send(m,false);toast('הדוח נשלח')}catch(e){err(e)}X.busy=0;rerender()},'שליחה')};
ACT.payAccShare=async()=>{if(!on()||X.busy)return;X.busy=1;try{const r=await PayOut.accShare(X.mon);if(!r||!r.ok)toast('ההפקה נכשלה')}catch(e){err(e)}X.busy=0;rerender()};
/* אוטומטי: מכשיר אחד, פעם אחת לחודש (הסימון בשרת), רק חודש שנגמר אחרי שההפעלה נשמרה */
let autoT=0;
async function auto(){if(!on()||document.hidden||Date.now()-autoT<10*60e3||!navigator.onLine)return;const c0=cfgL();if(!c0||!c0.cfg||!c0.cfg.auto||c0.cfg.dev!==dev())return;autoT=Date.now();
 await loadCfg(true);const C=X.cfg,c=C&&C.cfg||{},m=prevM();if(X.cfgErr||!c.auto||!c.to||c.dev!==dev()||m<(c.from||'9999')||(C.sent&&C.sent[m])||+today().slice(8)<(+c.day||1))return;
 if(!slipL(m).length)return;if(cxOn()||clkOn()){await load(true);if(X.err)return}
 if(why(m)||X.busy)return redraw();X.busy=1;try{const r=await send(m,true);if(r&&!r.dup)toast('שעות '+mfmt(m)+' נשלחו להנהלת החשבונות')}catch(e){X.hold=e&&e.message||'השליחה נכשלה'}X.busy=0;redraw()}
const start=()=>{try{if(!on())return;if(cxOn()||clkOn())load().then(auto);else auto()}catch(e){}};
setTimeout(start,11000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(start,4000)});

/* ---------- כניסות ---------- */
window.payAllBtn=c=>{try{return on()&&c&&c.beh==='emp'?`<button type="button" class="btn w" style="min-height:48px;margin-bottom:10px" data-a="payAllOpen">שכר חודשי – כל העובדים</button>`:''}catch(e){return''}};
/* מסך הבית: רק אחרי שקושר עובד או נשמרו הגדרות שליחה */
window.payHomeH=()=>{try{if(!on())return'';const C=cfgL(),c=C&&C.cfg||{},E=emps();if(!c.to&&!E.some(s=>linksOf(s).length))return'';let h='';const ban=(t,x,m)=>`<button class="ban" style="margin-top:12px" data-a="payAllOpen" data-m="${m}"><span class="tag t1">${t}</span><span style="flex:1">${x}</span>${ico('chev')}</button>`;
 const I=allIss();if(I.length)h+=ban('שעות עובדים',`<b>${I.length}</b> משמרות לבדיקה`,I[0].m);
 const m=prevM(),day=+today().slice(8);if(day>=(+c.day||1)&&day<=20){const L=model(m).cash.filter(x=>x.r.left>0);if(L.length)h+=ban('שכר '+esc(mfmt(m)),`להביא מזומן <b>${ag(L.reduce((a,x)=>a+x.r.left,0))}</b> ל-${L.length} עובדים`,m);
  if(c.auto&&c.to&&m>=(c.from||'9999')&&!(C.sent&&C.sent[m])){const y=X.at||!E.some(s=>linksOf(s).length)?why(m):'';if((y&&slipL(m).length)||X.hold)h+=ban('הנהלת חשבונות','הדוח עוד לא נשלח: '+esc(y||X.hold),m)}}
 return h}catch(e){return''}};
/* אחרי תיקון חריג: אם זה מה שעיכב את הדוח – הוא יוצא */
let lt=0;const later=()=>{clearTimeout(lt);lt=setTimeout(()=>{autoT=0;auto()},4000)};
/* ---------- למסך "שעות עובדים" (cx-hours.js) ---------- */
window.payCardOf=x=>{try{if(!on())return null;const E=emps(),b=E.filter(s=>linksOf(s).some(l=>(x.el||[]).some(z=>z.br===l.br&&z.e===l.e)));if(b.length)return b[0];const u=x.uid?E.filter(s=>whoOf(s).includes(x.uid)):[];return u.find(s=>s.pay)||u[0]||null}catch(e){return null}};
window.payDay=(s,d)=>({rows:AR('wh').filter(w=>w&&w.sub===s.id&&w.d===d).sort((a,b)=>(a.in<b.in?-1:1)),iss:issOf(s.id,d.slice(0,7)).filter(i=>i.d===d),ok:!!X.at&&(d.slice(0,7)===prevM()||d.slice(0,7)===U.curMon())});
const SR={cx:'כספית',app:'אפליקציה',both:'כספית + אפליקציה'};
window.payDayH=(x,d)=>{const s=window.payCardOf(x);if(!s)return on()?`<p class="note">כדי לערוך שעות ולחשב שכר, מקשרים את העובד לכרטיס שכר.</p><button type="button" class="btn w" ${big} data-a="payPerLink" data-p="${esc(x.k)}">קישור לכרטיס שכר</button>`:'';const D=window.payDay(s,d),I=new Set(D.iss.map(i=>i.id).filter(Boolean));
 return `<h4 style="margin:12px 0 4px">נספר בשכר</h4>${D.rows.length?'':'<p class="note">אין שעות שנספרו ביום הזה.</p>'}${D.rows.map(w=>`<div class="li" style="cursor:default;min-height:48px"><div class="m"><b><bdi dir="ltr">${esc(w.in)}–${esc(w.out)}</bdi> · ${hmm(CX.minOf(w))} שעות</b><small>${w.src==='cx'?SR[w.sr||'cx']+(w.cx?' · תוקן ידנית':''):'הוזן ידנית'}${+w.brk?' · הפסקה '+(+w.brk)+' דק׳':''}</small></div>${I.has(w.id)?'':`<button type="button" class="btn s" ${big} data-a="payCxFix" data-id="${esc(s.id)}" data-m="${d.slice(0,7)}" data-w="${esc(w.id)}">עריכה</button>`}</div>`).join('')}${D.iss.map(i=>issH({s,m:d.slice(0,7),x:i})).join('')}<button type="button" class="btn g w" style="min-height:48px;margin-top:8px" data-a="payCxFix" data-id="${esc(s.id)}" data-m="${d.slice(0,7)}" data-d="${esc(d)}" data-nw="1">＋ הוספת שעות</button>`};
window.payPerH=x=>{if(!on())return'';const s=window.payCardOf(x);return s?`<div class="row" style="margin-top:8px"><button type="button" class="btn g s grow" ${big} data-a="payCxFix" data-id="${esc(s.id)}" data-d="${esc(today())}" data-nw="1">＋ הוספת שעות</button><button type="button" class="btn g s grow" ${big} data-a="payCxLink" data-id="${esc(s.id)}">קישורים</button></div><p class="note" style="margin:6px 0 0">כרטיס שכר: ${esc(s.name)} · ${esc((cat(s.cat)||{}).name||'')}</p>`:`<button type="button" class="btn w" style="min-height:48px;margin-top:8px" data-a="payPerLink" data-p="${esc(x.k)}">קישור לכרטיס שכר</button>`};
/* קישור אדם (משתמש ו/או שם בכספית) לכרטיס שכר */
ACT.payPerLink=el=>{const x=on()&&window.cxhPerson&&window.cxhPerson(el.dataset.p);if(!x)return;const E=emps(),g=E.filter(s=>CX.nk(s.name)===CX.nk(x.nm));dlg(`<h3>${esc(x.nm)} – כרטיס שכר</h3><p class="note">בוחרים את הכרטיס מהמשכורות. השעות מכספית ומהאפליקציה ייכנסו אליו.</p><form data-f="payPerF"><input type="hidden" name="p" value="${esc(x.k)}"><label class="f"><span>הכרטיס</span><select name="s" style="min-height:48px"><option value="">— בחירה —</option>${eCats().map(c=>`<optgroup label="${esc(c.name)}">${E.filter(s=>s.cat===c.id).map(s=>`<option value="${esc(s.id)}"${g.length===1&&g[0]===s?' selected':''}>${esc(s.name)}</option>`).join('')}<option value="+${esc(c.id)}">＋ כרטיס חדש ב${esc(c.name)}</option></optgroup>`).join('')}</select></label><div class="row"><button type="submit" class="btn grow" ${big}>קישור</button><button type="button" class="btn g grow" ${big} data-a="closeDlg">ביטול</button></div></form>`)};
FRM.payPerF=f=>{const x=on()&&window.cxhPerson&&window.cxhPerson(f.elements.p.value),v=f.elements.s.value;if(!x)return;if(!v)return toast('בחרו כרטיס');let s;if(v[0]==='+'){const c=eCats().find(z=>z.id===v.slice(1));if(!c)return;s={id:uid(),cat:c.id,name:String(x.nm).slice(0,60)};S.subs.push(s)}else s=subById(v);if(!isEmp(s))return;
 const L0=x.uid&&!/^c_/.test(x.uid)?setUser(s,x.uid):[];setLinks(s,linksOf(s).concat((x.el||[]).filter(z=>!linksOf(s).some(l=>l.br===z.br&&l.e===z.e))));const h=hideEmpty(L0);closeDlg();toast('קושר ל'+s.name+(h?'. הכרטיס הריק הכפול "'+h+'" הוסתר':''));rerender()};
window.PayAll={X,load,auto,model,why,applyAll,resetAuto:()=>{autoT=0}};
})();
