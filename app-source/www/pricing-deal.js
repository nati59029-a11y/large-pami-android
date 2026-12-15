/* מבצעים בקנייה בתמחור חשבונית (15.12.2026, משימה 2026-12-15_מבצעים-בחשבונית). נטען אחרי pricing.js.
   החלטות המשתמש: במלאי נשמרת העלות הרגילה; רווח המבצע נספר לפי כמות היחידות שנקנו במבצע (השרת: prod/{id}/p/deal, ובהזמנה dq/du);
   הנחת ספק באחוזים – ברירת מחדל מבצע, ואפשר לסמן "הנחה קבועה"; בונוס על מוצרים אחרים – נפרס על כל המוצרים בקבוצה.
   החישוב עצמו – PricingCalc.dealPlan (אותו קובץ בשרת). בשורה: rc = עלות רגילה ליחידה לפני מע"מ, dk = pct / man / bon / fix,
   dt = הערה, bg = קבוצת בונוס 1–9. פעיל רק מול שרת שמכיר את השדות (piClaim מחזיר dl: 1 → e.dl). */
(function(){
'use strict';
const PI=window.PI,PC=window.PricingCalc;
if(!PI||!PC||typeof PC.dealPlan!=='function'||typeof V==='undefined'||typeof ACT==='undefined'||typeof INP==='undefined'||typeof CHG==='undefined')return;
const e_=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const m_=v=>{const n=Math.round((+v||0)*100)/100;return(Number.isInteger(n)?String(n):n.toFixed(2))+' ₪'};
const r2=x=>Math.round(x*100)/100;
const OPEN=new Set();
const plan=e=>{try{return PC.dealPlan(e.L)}catch(x){return{L:[],G:{}}}};
const PCT_RE=/הנחה ([\d.]+)%/;
/* בכניסה: שורה שבחשבונית רשומה עליה הנחה באחוזים (raw מהזיהוי) ועוד לא נבחר לה סוג – מבצע (ברירת המחדל), העלות הרגילה = לפני ההנחה */
PI.dealInit=e=>{for(const l of e.L||[]){if(!l||l.dk||l.rc!=null||l.cost==null)continue;const m=PCT_RE.exec(String(l.raw||''));const p=m?Number(m[1]):0;
 if(p>0&&p<100){l.rc=r2(l.cost/(1-p/100));l.dk='pct'}}};
const WHY={dup:'אותו מוצר במחיר אחר בחשבונית',pct:'הנחת ספק',man:'מבצע',bon:'בונוס'};
PI.dealH=(e,l,i)=>{if(!e||!e.dl||l.skip)return'';const P=plan(e).L[i],dis=e.lost?' disabled':'',o=OPEN.has(e.id+':'+i);
 let h='';
 if(P&&P.g>0){const pc=l.dk==='pct'&&l.rc>0&&l.cost!=null?Math.round((1-l.cost/l.rc)*1000)/10:0;
  h+=`<small class="sm"><span class="tag t3">מבצע</span> ${e_(WHY[P.why]||'מבצע')}${pc?' '+pc+'%':''}${l.bg?' · קבוצת בונוס '+l.bg:''} · מחיר רגיל ${m_(P.reg)} ליחידה · רווח מבצע ${m_(P.g)} (לפני מע"מ)${l.dt?' · '+e_(l.dt):''}</small>`}
 else if(l.dk==='fix'&&l.rc!=null)h+=`<small class="sm">הנחה קבועה של הספק – לא נרשמת כמבצע</small>`;
 else if(l.cost===0)h+=`<small class="sm">שורה בחינם – הזינו "עלות רגילה" כדי שהמערכת תרשום את המבצע</small>`;
 h+=`<button type="button" class="lkb" data-a="piDlO" data-x="${i}"${dis}>${o?'סגירת מבצע / הנחה':'מבצע / הנחה'}</button>`;
 if(o){const isPct=l.dk==='pct'||(l.dk==='fix'&&l.rc!=null);
  h+=`<div class="card" style="margin:6px 0;padding:8px">
  <label class="pf"><span>עלות רגילה ליחידה, לפני מע"מ (בלי המבצע)</span><input data-i="piDl" data-x="${i}" data-k="rc" value="${l.rc!=null?e_(String(l.rc)):''}" inputmode="decimal" autocomplete="off"${dis}></label>
  ${isPct?`<label class="cb"><input type="checkbox" data-c="piDlFix" data-x="${i}"${l.dk==='fix'?' checked':''}${dis}>הנחה קבועה של הספק (לא מבצע)</label>`:''}
  <label class="pf"><span>קבוצת בונוס (קנינו מוצרים וקיבלנו הנחה על אחר – אותו מספר לכל השורות של הבונוס)</span><select data-c="piDlBg" data-x="${i}"${dis}><option value="">בלי</option>${[1,2,3,4,5,6,7,8,9].map(n=>`<option value="${n}"${l.bg===n?' selected':''}>${n}</option>`).join('')}</select></label>
  <label class="pf"><span>הערה (למשל: בזכות קניית כפיות ומזלגות)</span><input data-i="piDl" data-x="${i}" data-k="dt" value="${e_(l.dt||'')}" maxlength="60" autocomplete="off"${dis}></label>
  <small class="sm">אותו מוצר בשתי שורות במחירים שונים (או אחת בחינם) – מזוהה לבד. במלאי נשמרת העלות הרגילה, והחיסכון נספר כ"רווח ממבצעים" כשהיחידות האלה נמכרות.</small></div>`}
 return h};
/* רענון התיבות של כל השורות (שורה אחת משפיעה על אחרות: אותו מוצר / קבוצת בונוס) – בלי לגעת בשדה שבו מקלידים */
PI.dealRf=()=>{const e=PI.ed();if(!e||!e.dl||!e.L)return;const a=document.activeElement;
 e.L.forEach((l,i)=>{const b=document.getElementById('pid'+i);if(!b||(a&&b.contains(a)&&a.tagName==='INPUT'))return;b.innerHTML=PI.dealH(e,l,i)});
 const s=document.getElementById('piDlSum');if(s)s.outerHTML=sumH(e)};
const sumH=e=>{const G=plan(e).G;let g=0,n=0;for(const k in G)if(G[k].g>0){g+=G[k].g;n++}
 return g>0?`<div class="card" id="piDlSum"><b>מבצעים בחשבונית: ${n===1?'מוצר אחד':n+' מוצרים'} · רווח ממבצע ${m_(g)} (לפני מע"מ)</b><small style="display:block;color:var(--mut)">במלאי תישמר העלות הרגילה. הרווח מהמבצע ייספר בדוחות הרווחיות כשהיחידות האלה יימכרו.</small></div>`:'<div id="piDlSum"></div>'};
const ch=i=>{const e=PI.ed();if(!e||!e.L[i])return;try{PI.autoWp&&PI.autoWp(e,e.L[i])}catch(x){}PI.dirty();PI.upd(i)};
ACT.piDlO=el=>{const i=+el.dataset.x,e=PI.ed();if(!e)return;const k=e.id+':'+i;if(OPEN.has(k))OPEN.delete(k);else OPEN.add(k);const b=document.getElementById('pid'+i);if(e&&b&&e.L[i])b.innerHTML=PI.dealH(e,e.L[i],i)};
INP.piDl=el=>{const e=PI.ed();if(!e||!e.L||e.lost)return;const i=+el.dataset.x,k=el.dataset.k,l=e.L[i];if(!l)return;const t=String(el.value||'').trim();
 if(k==='dt'){if(t)l.dt=t.slice(0,60);else delete l.dt;PI.dirty();return}
 const n=PC.num(t),ok=!t||(n!=null&&n<=1000000);el.classList.toggle('bad',!ok);if(!ok)return;
 if(t){l.rc=r2(n);if(l.dk!=='pct'&&l.dk!=='fix')l.dk=l.bg?'bon':'man'}else{delete l.rc;if(l.dk==='pct'||l.dk==='fix')l.dk='fix';else delete l.dk}/* הנחת ספק שנמחקה – נשארת "לא מבצע" גם בכניסה הבאה */
 ch(i)};
CHG.piDlFix=el=>{const e=PI.ed();if(!e||!e.L||e.lost)return;const i=+el.dataset.x,l=e.L[i];if(!l)return;l.dk=el.checked?'fix':'pct';ch(i)};
CHG.piDlBg=el=>{const e=PI.ed();if(!e||!e.L||e.lost)return;const i=+el.dataset.x,l=e.L[i];if(!l)return;const n=+el.value;
 if(n>=1&&n<=9){l.bg=n;if(l.rc!=null&&l.dk==='man')l.dk='bon'}else{delete l.bg;if(l.dk==='bon')l.dk='man'}ch(i)};
/* סיכום המבצעים מעל "סיום ושמירה" */
const v0=V.piEd;if(typeof v0==='function')V.piEd=function(){const r=v0.apply(this,arguments);try{const e=PI.ed();if(r&&typeof r.h==='string'&&e&&e.dl&&e.L&&!e.lost){const k=r.h.lastIndexOf('<button type="button" class="btn w pi-fin"');if(k>=0)r.h=r.h.slice(0,k)+sumH(e)+r.h.slice(k)}}catch(x){}return r};
})();
