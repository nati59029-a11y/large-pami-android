/* AIA – עוזר ניהולי (4.12.2026, פרק 12 באפיון). קובץ עצמאי, נטען אחרי reports.js.
   V.aia: שאלה בשפה פשוטה (aiAsk – המודל רק בוחר כלי, השרת מחשב), המלצות מלאי ורווחיות (aiRecs – בקוד, בלי מודל), והתראות אוטומטיות (aiCfg – מנהל).
   כרטיסי המלצה: בהזמנה חדשה (V.oxNew – מה הלקוח מזמין בדרך כלל, ואזהרה על הזמנה חריגה) ובמסך "מה להזמין" (V.poSug – כניסה להמלצות לפי קצב מכירה).
   הכול המלצה בלבד: אין כאן שום כתיבה מלבד מתגי ההתראות. כל פעולה (מחיר, רכש, ביטול, מלאי, הודעה ללקוח) – במסכים הרגילים, בלחיצה של המשתמש.
   כניסה: כפתור "עוזר ניהולי" ברשימת ההזמנות (V.ox), ליד "דוחות". */
(function(){
'use strict';
if(typeof ACT==='undefined'||typeof V==='undefined')return;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return window.fnCall(n,d)};
const mgr=()=>isA()||!!(SY&&SY.sa);
const on=()=>(isA()||isW()||!!(SY&&SY.sa))&&bzF('orders')&&(mgr()||wp('ord'));
const ils=x=>'₪'+(Math.round((+x||0)*100)/100).toLocaleString('he-IL',{maximumFractionDigits:2});
const num=x=>(+x||0).toLocaleString('he-IL',{maximumFractionDigits:3});
const REC='<p class="note" style="margin:6px 0 0">💡 המלצה בלבד – שום דבר לא מתבצע אוטומטית.</p>';
const EX=['כמה מכרנו השבוע?','איזה עובד קיבל הכי הרבה הזמנות?','מה לא סופק?','מי חייב כסף?','מה צריך להזמין?','מה הרווח החודש?'];
const AU=[['promo','מבצע חדש התחיל (לעובדים עם הרשאת הזמנות)'],['late','הזמנה שהתעכבה במשלוח'],['unpaid','לקוח שלא שילם (מעל 7 ימים)'],['short','חוסרים – מוצרים מתחת למינימום'],['again','לקוח שכדאי לחזור אליו (הזמנה חוזרת)']];
const Q={t:'ask',busy:0,a:null,err:'',st:null,pf:null,pm:null,cfg:null,br:''};
const brs=()=>(brAll()||[]).filter(b=>b.on);
const fmt=(v,f)=>v==null?'':f==='m'?ils(v):f==='n'?num(v):String(v);
async function ask(q){Q.busy=1;Q.err='';Q.a=null;rerender();
 try{Q.a=await fnCall('aiAsk',{q})}catch(e){Q.err=e&&e.message||'העוזר לא זמין כרגע'}finally{Q.busy=0;if(cur().v==='aia')rerender()}}
async function recs(k){Q.busy=1;Q.err='';rerender();
 try{const d=await fnCall('aiRecs',Object.assign({k},k==='stock'&&Q.br?{br:Q.br}:{}));if(k==='stock')Q.st=d;else if(k==='promo')Q.pm=d;else Q.pf=d}catch(e){Q.err=e&&e.message||'החישוב נכשל'}finally{Q.busy=0;if(cur().v==='aia')rerender()}}
async function cfg(set){Q.busy=1;rerender();
 try{Q.cfg=await fnCall('aiCfg',set||{})}catch(e){Q.err=e&&e.message||'הפעולה נכשלה'}finally{Q.busy=0;if(cur().v==='aia')rerender()}}
const tbl=(cols,rows)=>rows&&rows.length?`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px"><tr>${cols.map(c=>`<th style="text-align:start;padding:4px;border-bottom:1px solid var(--line,#ccc)">${esc(c.l)}</th>`).join('')}</tr>${rows.map(x=>`<tr>${cols.map(c=>`<td style="padding:4px;border-bottom:1px solid var(--line,#eee)"${c.f==='m'||c.f==='n'?' dir="ltr"':''}>${esc(fmt(x[c.k],c.f))}</td>`).join('')}</tr>`).join('')}</table></div>`:'';

function askV(){const a=Q.a;
 let h=`<div class="card"><textarea id="aiaQ" class="f w" rows="2" maxlength="300" placeholder="שאלו בשפה פשוטה, למשל: כמה מכרנו השבוע?" style="min-height:60px"></textarea>
  <button type="button" class="btn w" style="margin-top:6px" data-a="aiaAsk"${Q.busy?' disabled':''}>שאל</button>
  <div class="chips scroll-x nw" role="group" aria-label="שאלות לדוגמה" style="margin-top:6px">${EX.filter(x=>mgr()||!/רווח/.test(x)).map(x=>`<button type="button" class="chip" data-a="aiaEx" data-q="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`;
 if(a){h+=`<div class="card"><p style="margin:0;white-space:pre-wrap">${esc(a.text||'')}</p>`;
  if(a.facts&&a.facts.length)h+=`<div style="margin-top:6px">${a.facts.map(f=>`<div class="row" style="justify-content:space-between"><span class="note">${esc(f.l)}</span><b dir="ltr">${esc(fmt(f.v,f.f))}</b></div>`).join('')}</div>`;
  if(a.rows&&a.cols)h+=tbl(a.cols,a.rows);
  if(a.link)h+=`<button type="button" class="btn g s w" style="margin-top:6px" data-a="aiaLink">${a.link.v==='poSug'?'למסך "מה להזמין"':'לדוח המלא'}</button>`;
  h+=REC+(a.quota?`<p class="note">שאלות היום: ${a.quota.used} מתוך ${a.quota.limit}</p>`:'')+'</div>'}
 return h}
function stockV(){const b=brs();if(b.length&&!Q.br)Q.br=b[0].id;
 let h=b.length>1?`<div class="chips scroll-x nw" role="group" aria-label="סניף" style="margin:6px 0">${b.map(x=>`<button type="button" class="chip${Q.br===x.id?' on':''}" data-a="aiaBr" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>`:'';
 h+=`<button type="button" class="btn w" data-a="aiaRec" data-k="stock"${Q.busy?' disabled':''}>חשב המלצות מלאי</button>`;
 const d=Q.st;if(!d)return h;
 h+=`<div class="card"><b>עומדים להיגמר (פחות מ-${d.soonDays} ימים לפי קצב המכירה ב-30 הימים האחרונים)</b>${d.soon.length?tbl([{k:'n',l:'מוצר'},{k:'free',l:'זמין',f:'n'},{k:'perDay',l:'ליום',f:'n'},{k:'days',l:'ימים',f:'n'},{k:'onOrd',l:'כבר בהזמנת רכש',f:'n'},{k:'rec',l:`להזמין (ל-${d.cover} יום)`,f:'n'}],d.soon):'<p class="note">אין</p>'}
  <button type="button" class="btn g s w" style="margin-top:6px" data-a="go" data-v="poSug">למסך "מה להזמין" (רכש)</button>${REC}</div>`;
 h+=`<div class="card"><b>לא נמכרו ב-${d.deadDays} הימים האחרונים (${d.nDead})</b>${d.dead.length?tbl([{k:'n',l:'מוצר'},{k:'free',l:'במלאי',f:'n'}],d.dead):'<p class="note">אין</p>'}</div>`;
 return h}
function promoV(){let h=`<button type="button" class="btn w" data-a="aiaRec" data-k="promo"${Q.busy?' disabled':''}>לקוחות שקונים מוצר שבמבצע</button>`;const d=Q.pm;if(!d)return h;
 return h+`<div class="card"><b>לקוחות פרטיים שקנו ב-90 הימים האחרונים מוצר שבמבצע עכשיו</b>${d.L.length?tbl([{k:'name',l:'לקוח'},{k:'pn',l:'מוצר'},{k:'promo',l:'מבצע'},{k:'c',l:'הזמנות',f:'n'}],d.L):'<p class="note">אין</p>'}${REC}<p class="note">לא נשלחת הודעה ללקוחות – אפשר לפנות אליהם בעצמכם.</p></div>`}
function profV(){let h=`<button type="button" class="btn w" data-a="aiaRec" data-k="prof"${Q.busy?' disabled':''}>חשב המלצות רווחיות (30 יום)</button>`;const d=Q.pf;if(!d)return h;
 h+=`<div class="card"><b>הזמנות עם רווח נמוך (מתחת ל-${d.lowPct}%)</b>${d.low.length?tbl([{k:'no',l:'הזמנה',f:'n'},{k:'name',l:'לקוח'},{k:'total',l:'סכום',f:'m'},{k:'profit',l:'רווח',f:'m'},{k:'pct',l:'%',f:'n'}],d.low):'<p class="note">אין</p>'}</div>`;
 h+=`<div class="card"><b>הנחות חריגות (${d.discLim}% ומעלה)</b>${d.disc.length?tbl([{k:'no',l:'הזמנה',f:'n'},{k:'name',l:'לקוח'},{k:'disc',l:'הנחה %',f:'n'},{k:'by',l:'עובד'}],d.disc):'<p class="note">אין</p>'}</div>`;
 h+=`<div class="card"><b>מחיר קנייה שעלה (${d.upPct}% ומעלה)</b>${d.up.length?tbl([{k:'n',l:'מוצר'},{k:'sup',l:'ספק'},{k:'prev',l:'קודם',f:'m'},{k:'last',l:'אחרון',f:'m'},{k:'pct',l:'%',f:'n'}],d.up):'<p class="note">אין</p>'}${REC}<p class="note">שינוי מחיר – רק במסך המלאי / המחירון, בלחיצה שלכם.</p></div>`;
 return h}
function autoV(){const c=Q.cfg;if(!c){if(!Q.busy)setTimeout(()=>{if(!Q.cfg&&!Q.busy)cfg()},0);return'<div class="empty">טוען…</div>'}
 let h=`<div class="card"><b>התראות יומיות למנהל (08:30)</b><p class="note">ההתראה נשלחת לטלפון של המנהלים. לא נשלחת הודעה ללקוח.</p>${AU.map(([k,l])=>`<label class="row" style="gap:8px;min-height:44px;align-items:center"><input type="checkbox" data-c="aiaCfg" data-k="${k}"${c.cfg[k]?' checked':''}${c.mgr?'':' disabled'} style="width:22px;height:22px"><span>${esc(l)}</span></label>`).join('')}
  <p class="note">תזכורות תשלום ללקוחות עצמם – בהגדרות התזכורות של המסמכים (כרטסת), כמו קודם.</p></div>`;
 const L=c.last&&c.last.res;
 if(L){const part=(k,t,f)=>L[k]?`<div class="card"><b>${t}: ${L[k].n}</b>${(L[k].L||[]).slice(0,10).map(x=>`<div class="note">${esc(f(x))}</div>`).join('')}</div>`:'';
  h+=`<p class="note">ריצה אחרונה: ${esc(new Date(c.last.at).toLocaleString('he-IL'))}</p>`+part('late','באיחור במשלוח',x=>`הזמנה ${x.no} · ${x.name} · ${x.d}`)+part('unpaid','לא שולמו',x=>`הזמנה ${x.no} · ${x.name} · ${ils(x.amt)}`)+part('short','חוסרים',x=>`${x.name} · חסר ${num(x.gap)}`)+part('again','לחזור ללקוח',x=>`${x.name} · ${x.days} ימים מההזמנה האחרונה (בדרך כלל כל ${x.every})`)}
 return h+REC}

V.aia=()=>{const T='עוזר ניהולי';if(!on())return{t:T,h:'<div class="empty">אין לך הרשאה</div>'};
 const tabs=[['ask','שאלה'],['stock','מלאי'],['promo','מבצעים']].concat(mgr()?[['prof','רווחיות'],['auto','התראות']]:[]);
 const tb=`<div class="chips scroll-x nw" role="tablist" style="margin-bottom:8px">${tabs.map(([k,l])=>`<button type="button" class="chip${Q.t===k?' on':''}" data-a="aiaT" data-k="${k}">${l}</button>`).join('')}</div>`;
 const body=Q.t==='stock'?stockV():Q.t==='promo'?promoV():Q.t==='prof'&&mgr()?profV():Q.t==='auto'&&mgr()?autoV():askV();
 return{t:T,h:tb+(Q.busy?'<div class="empty">מחשב…</div>':'')+(Q.err?`<div class="card"><p class="note">${esc(Q.err)}</p></div>`:'')+body}};
ACT.aiaT=el=>{Q.t=el.dataset.k;Q.err='';rerender()};
ACT.aiaAsk=()=>{const e=document.getElementById('aiaQ');const q=e?e.value.trim():'';if(!q)return toast('כתבו שאלה');if(!Q.busy)ask(q)};
ACT.aiaEx=el=>{if(!Q.busy)ask(el.dataset.q)};
ACT.aiaLink=()=>{const l=Q.a&&Q.a.link;if(!l)return;if(l.v==='rep'&&typeof window.repOpen==='function')window.repOpen(l.r,l.from,l.to);else go(l.v==='poSug'?'poSug':'orep')};
ACT.aiaRec=el=>{if(!Q.busy)recs(el.dataset.k)};
ACT.aiaBr=el=>{Q.br=el.dataset.id;Q.st=null;rerender()};
CHG.aiaCfg=el=>{if(!Q.cfg||!Q.cfg.mgr)return;cfg({[el.dataset.k]:!!el.checked})};
window.aiaOpen=t=>{Q.t=t||'ask';go('aia')};

/* ---------- כרטיס בהזמנה חדשה: מה הלקוח מזמין בדרך כלל + אזהרה ---------- */
const CR={k:'',d:null,ld:0};window.__aiaCR=()=>CR.d; /* 5.12.2026: ord-promo.js – "במבצע עכשיו" למוצר שהלקוח קונה בדרך כלל */
function custCard(){const O=window.__ox,D=O&&O.draft;if(!D||!D.custId)return'';
 const items=(D.items||[]).filter(it=>it&&it.pid&&+it.qty>0).map(it=>({pid:it.pid,qty:+it.qty}));
 const k=D.custId+'|'+items.map(x=>x.pid+':'+x.qty).join(',');
 if(CR.k!==k&&!CR.ld){CR.ld=1;const kk=k;fnCall('aiRecs',{k:'cust',custId:D.custId,items}).then(d=>{CR.d=d}).catch(()=>{CR.d=null}).finally(()=>{CR.k=kk;CR.ld=0;if(cur().v==='oxNew')rerender()})}
 const d=CR.d;if(!d||(!d.L.length&&!d.warn.length))return'';
 return`<div class="card" style="border-inline-start:4px solid var(--acc,#2a7)"><b>💡 לפי ההזמנות הקודמות של הלקוח (${d.n})</b>${d.L.length?`<div class="note">בדרך כלל מזמין: ${d.L.map(x=>`${esc(x.n)} ×${num(x.qty)}`).join(' · ')}</div>`:''}${d.warn.map(w=>`<div class="note" style="color:var(--bad,#b00)">⚠ חריג: ${esc(w.t)}</div>`).join('')}<p class="note" style="margin:4px 0 0">המלצה בלבד – ההזמנה לא משתנה.</p></div>`}
{const f=V.oxNew;if(f)V.oxNew=()=>{const r=f();try{if(r&&r.h&&on()){const c=custCard();if(c)r.h=c+r.h}}catch(e){}return r}}
/* ---------- כרטיס במסך "מה להזמין": כניסה להמלצות לפי קצב מכירה ---------- */
{const f=V.poSug;if(f)V.poSug=()=>{const r=f();try{if(r&&r.h&&on()&&!r.h.includes('data-a="aiaStk"'))r.h=`<div class="card"><b>💡 לפי קצב המכירה</b><p class="note">מוצרים שעומדים להיגמר וכמות מומלצת – המלצה בלבד.</p><button type="button" class="btn g s w" data-a="aiaStk">הצג המלצות</button></div>`+r.h}catch(e){}return r}}
ACT.aiaStk=()=>{Q.t='stock';go('aia')};
/* ---------- כניסה ---------- */
{const f=V.ox;if(f)V.ox=()=>{const r=f();try{if(r&&r.h&&on()&&!r.h.includes('data-v="aia"')){const e='<button type="button" class="btn g s w" style="margin-top:6px" data-a="go" data-v="aia">עוזר ניהולי</button>';const k='<div class="chips scroll-x nw" role="group" aria-label="סינון לפי סטטוס"';r.h=r.h.includes(k)?r.h.replace(k,e+k):r.h}}catch(e){}return r}}
})();
