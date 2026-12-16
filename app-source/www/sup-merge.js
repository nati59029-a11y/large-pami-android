/* מיזוג שני כרטיסי ספק לכרטיס אחד (16.12.2026, בקשת בעל העסק: ייבוא יצר את אותו ספק פעמיים).
   כניסה: כרטיס ספק ← "הגדרות כרטיס" ← "מיזוג עם כרטיס ספק אחר". מנהל בלבד, רק בין שני כרטיסים באותה קטגוריית ספקים.
   מה קורה: כל הפניה לכרטיס שנמחק (חשבוניות, זיכויים, קיזוז, ממתינים לאישור, לימוד מהבנק וכו') עוברת לכרטיס שנשאר; שום תנועה לא נמחקת.
   שם הכרטיס שנמחק נשמר כשם נוסף (al) – כדי שסריקה וסנכרון ספקים לא ייצרו אותו שוב. פרטים שחסרים בכרטיס שנשאר (ח.פ, טלפון, תנאי תשלום) מושלמים.
   s.mrg = מזהי כרטיסים שמוזגו לתוך הכרטיס (שדה רשות, בלי הגירה): מסמך שמגיע אחר כך עם המזהה הישן (עובד שהרשימה שלו עוד לא התעדכנה) עובר לכרטיס הנכון ב-save, ו-subById מוצא לפיו. */
(function(){'use strict';
if(typeof S==='undefined'||typeof ACT==='undefined'||typeof subById!=='function')return;
const isSup=s=>!!s&&(cat(s.cat)||{}).beh==='sup';
const ok=()=>typeof isA==='function'&&isA();
const K=v=>heKey(v).replace(/\s+/g,' ').toLowerCase();
const real=id=>S.subs.find(s=>s.id===id);
/* החלפת המזהה בכל מקום ב-S. המזהים אקראיים וייחודיים, לכן השוואה מלאה של הערך מספיקה */
function swap(o,a,b){if(!o||typeof o!=='object')return;for(const k of Object.keys(o)){const v=o[k];if(v===a)o[k]=b;else if(v&&typeof v==='object')swap(v,a,b)}}
/* אותה חשבונית בשני הכרטיסים: אותו מספר, או אותו תאריך וסכום (כשאין מספר באחת מהן) */
function dups(a,b){const A=txOfSub(a).filter(t=>!t.x),B=txOfSub(b).filter(t=>!t.x),n=t=>String(NINV(t.inv)||''),R=[];
 B.forEach(t=>{const h=A.find(x=>n(x)&&n(t)?n(x)===n(t):(x.date===t.date&&Math.abs(num(x.amt)-num(t.amt))<0.005));if(h)R.push([h,t])});return R}
function merge(keep,del){const k=real(keep),d=real(del);if(!ok()||!isSup(k)||!isSup(d)||k===d||k.cat!==d.cat)return -1;
 const n=txOfSub(del).length;
 if(!k.hp&&d.hp)k.hp=d.hp;
 if(!k.terms&&(k.pm==null||k.pm==='')){if(d.terms)k.terms=d.terms;else if(d.pm!=null&&d.pm!=='')k.pm=d.pm}
 const e=Object.assign({},k.ext||{});Object.keys(d.ext||{}).forEach(x=>{if((e[x]==null||e[x]==='')&&d.ext[x])e[x]=d.ext[x]});k.ext=e;
 const bk=[...new Set([].concat(Array.isArray(k.bank)?k.bank:[],Array.isArray(d.bank)?d.bank:[]))];if(bk.length)k.bank=bk;
 if(d.offset){k.offset=true;const b=rnd((typeof k.offBal0==='number'?k.offBal0:0)+(typeof d.offBal0==='number'?d.offBal0:0));if(b)k.offBal0=b}
 const seen=new Set([K(k.name)]),al=[];[].concat(Array.isArray(k.al)?k.al:[],[d.name],Array.isArray(d.al)?d.al:[]).forEach(x=>{const q=K(x);if(q&&!seen.has(q)){seen.add(q);al.push(x)}});if(al.length)k.al=al;
 const mrg=[...new Set([].concat(Array.isArray(k.mrg)?k.mrg:[],[del],Array.isArray(d.mrg)?d.mrg:[]))];
 k.off=false;S.subs=S.subs.filter(s=>s!==d);
 /* ביטול הייבוא האחרון לא ימחק את הכרטיס שנשאר ולא יחפש את שנמחק */if(S.imp&&Array.isArray(S.imp.subs))S.imp.subs=S.imp.subs.filter(x=>x!==del&&x!==keep);
 for(const key of Object.keys(S))swap(S[key],del,keep);
 k.mrg=mrg;save();try{pubCfg().catch(()=>{})}catch(x){}return n}
/* מזהה ישן שמגיע אחרי המיזוג */
function late(){const M={};let any=0;S.subs.forEach(s=>{if(s&&Array.isArray(s.mrg))s.mrg.forEach(o=>{if(o!==s.id){M[o]=s.id;any=1}})});if(!any)return;
 S.subs.forEach(s=>{delete M[s.id]});
 const f=o=>{if(o&&o.sub&&Object.prototype.hasOwnProperty.call(M,o.sub))o.sub=M[o.sub]};
 (S.tx||[]).forEach(t=>{f(t);if(t)f(t.off)});(S.inbox||[]).forEach(i=>f(i&&i.d))}
{const o=save;save=function(){try{if(ok())late()}catch(e){}return o.apply(this,arguments)}}
window.SupMerge={merge,dups};

const line=s=>{const n=txOfSub(s.id).length;return (n===1?'תנועה אחת':n+' תנועות')+' · פתוח לתשלום '+ils(bsum(s.id))};
{const o=ACT.subMenu;ACT.subMenu=el=>{o(el);const s=subById(el.dataset.id);if(!ok()||!isSup(s)||!S.subs.some(x=>x!==s&&x.cat===s.cat))return;
 const b=document.querySelector('#dlg [data-a=subHide]'),r=b&&b.parentElement;if(r)r.insertAdjacentHTML('beforebegin',`<button type="button" class="btn g w" style="margin-top:10px" data-a="smPick" data-id="${esc(s.id)}">מיזוג עם כרטיס ספק אחר</button>`)}}
ACT.smPick=el=>{const s=real(el.dataset.id);if(!ok()||!isSup(s))return;const q=K(s.name),L=S.subs.filter(x=>x!==s&&x.cat===s.cat).sort((a,b)=>heCmp(a.name,b.name)),
 w=q.split(' ').filter(x=>x.length>2),sim=x=>{const n=K(x.name);return !!n&&(n.includes(q)||q.includes(n)||w.some(z=>n.split(' ').includes(z)))};
 const op=x=>`<option value="${esc(x.id)}">${esc(x.name)}${x.off?' (מוסתר)':''}</option>`,A=L.filter(sim),B=L.filter(x=>!A.includes(x));
 dlg(`<h3>מיזוג · ${esc(s.name)}</h3><p class="note">בחרו את הכרטיס השני של אותו ספק. במסך הבא תבחרו איזה כרטיס נשאר.</p><form data-f="smGo"><input type="hidden" name="a" value="${esc(s.id)}"><label class="f"><span>הכרטיס השני</span><select name="b" required><option value="">בחר ספק</option>${A.length?`<optgroup label="שמות דומים">${A.map(op).join('')}</optgroup>`:''}${B.length?`<optgroup label="כל הספקים">${B.map(op).join('')}</optgroup>`:''}</select></label><button class="btn w">המשך</button><button type="button" class="btn g w" style="margin-top:8px" data-a="closeDlg">ביטול</button></form>`)};
FRM.smGo=form=>{const f=fd(form),a=real(f.a),b=real(f.b);if(!a||!b||a===b)return toast('בחר ספק');
 const na=txOfSub(a.id).length,nb=txOfSub(b.id).length,k=nb>na?b:a,D=dups(a.id,b.id);
 const opt=s=>`<label class="li" style="cursor:pointer;align-items:center"><input type="radio" name="keep" value="${esc(s.id)}"${s===k?' checked':''} style="width:22px;height:22px;flex:none"><div class="m"><b>${esc(s.name)}</b><small>${line(s)}</small></div></label>`;
 dlg(`<h3>איזה כרטיס נשאר?</h3><form data-f="smDo"><input type="hidden" name="a" value="${esc(a.id)}"><input type="hidden" name="b" value="${esc(b.id)}">${opt(a)}${opt(b)}
 ${D.length?`<div class="card" style="border-color:var(--warn)"><b>${D.length===1?'חשבונית אחת נראית רשומה בשני הכרטיסים':D.length+' חשבוניות נראות רשומות בשני הכרטיסים'}</b>${D.slice(0,8).map(([x])=>`<div class="note">${x.inv?'חשבונית '+esc(x.inv)+' · ':''}${dfmt(x.date)} · ${ils(x.amt)}</div>`).join('')}${D.length>8?`<div class="note">ועוד ${D.length-8}</div>`:''}<p class="note">המיזוג לא מוחק חשבוניות. אחריו בדקו בכרטיס, ומחקו את הכפולות.</p></div>`:''}
 <p class="note">כל החשבוניות, הזיכויים והתשלומים עוברים לכרטיס שנשאר, והכרטיס השני נמחק. אי אפשר לבטל.</p><button class="btn w">מזג ומחק את הכרטיס השני</button><button type="button" class="btn g w" style="margin-top:8px" data-a="closeDlg">ביטול</button></form>`)};
FRM.smDo=form=>{const f=fd(form);if(f.keep!==f.a&&f.keep!==f.b)return toast('בחרו איזה כרטיס נשאר');const n=merge(f.keep,f.keep===f.a?f.b:f.a);if(n<0)return toast('המיזוג לא בוצע');
 closeDlg();NAV.length=1;go('card',f.keep);toast('הכרטיסים מוזגו · '+(n===1?'תנועה אחת עברה':n+' תנועות עברו'))};
})();
