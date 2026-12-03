/* גיטי כסוכנת כללית – שלב 5 (זיכרון, 2.12.2026). נטען מ-secretary.js (שורת טעינה בסוף הקובץ), אחרי ש-window.__sec קיים.
   1. כרטיס "לזכור?" בשיחה (k:'mem', מהכלי proposeMemory): אשר → secPrefs op:'memAdd' (השרת לוקח את הטקסט מהכרטיס השמור בהודעה, לא מהמכשיר);
      בטל → op:'memNo'. המצב נשמר בכרטיס בשרת (mst), כך שגם אחרי טעינה מחדש מוצג "נשמר" / "לא נשמר" בלי כפתורים.
   2. הגדרות המזכירה ← "מה גיטי זוכרת": רשימה (העדפות וסיכומים, עם תאריך), מחיקת פריט, "מחקי הכול" עם חלון אישור.
      מוצג רק כש-memList מחזיר on:true (הדגל agent דלוק למשתמש). הנתונים תמיד של המשתמש המחובר בלבד (השרת לפי uid). שום דבר לא נשמר במכשיר.
   נקודת הכניסה במסך ההגדרות – בשרשור ל-window.__secPermSetH (sec-perm.js), כדי לא להוסיף שורה ב-secretary.js. עיצוב: רק מחלקות קיימות. */
(function(root){
'use strict';
if(typeof ACT==='undefined')return;
const X=root.__sec;if(!X)return;
const fnCall=(n,d)=>{d=d&&typeof d==='object'?d:{};if(typeof SY!=='undefined'&&SY&&SY.sa&&SY.bizId&&!('bizId'in d))d=Object.assign({bizId:SY.bizId},d);return root.fnCall(n,d)};
const re=()=>{try{if(cur().v==='sec'&&!(typeof typing==='function'&&typing()))rerender()}catch(e){}};
const msg=e=>e&&e.message||'הפעולה נכשלה. נסו שוב.';
const dS=ms=>{try{const p=new Date(ms).toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'}).split('-');return +p[2]+'.'+(+p[1])+'.'+p[0]}catch(e){return ''}};
const M=root.__secMemS={list:null,busy:0,open:0,ld:0};

/* ---------- 1. כרטיס "לזכור?" ---------- */
const allMem=id=>(X.msgs||[]).concat(X.pc&&X.pc.L||[]).flatMap(m=>m.cards||[]).filter(c=>c&&c.k==='mem'&&c.id===id);
const setSt=(id,st)=>{allMem(id).forEach(c=>{c.mst=st;c.busy=0});if(st==='ok')M.list=null;re()};
function cardH(c,mid){const id=esc(c.id||''),m=esc(mid||'');
 if(c.mst==='ok'||c.mst==='no')return `<div class="card secdone" style="margin:6px 0 0;padding:8px" data-card="${id}" data-st="${c.mst}"><b>${c.mst==='ok'?'נשמר ✓':'לא נשמר'}</b> <small class="note">${esc(c.text||'')}</small>${c.mst==='ok'?'<small class="note" style="display:block">אפשר לראות ולמחוק בהגדרות ← "מה גיטי זוכרת".</small>':''}</div>`;
 return `<div class="card" style="margin:6px 0 0;padding:8px" data-card="${id}"><b>לזכור?</b><p style="margin:4px 0">${esc(c.text||'')}</p>${c.full?'<p class="note" style="margin:4px 0">הזיכרון מלא – אפשר למחוק פריטים בהגדרות ← "מה גיטי זוכרת" ואז לאשר.</p>':'<p class="note" style="margin:4px 0">גיטי תזכור את זה גם בשיחות הבאות. לא מוצג למנהלים אחרים בעסק.</p>'}<div class="secrow"><button class="chip" style="min-height:44px" data-a="secMemOk" data-id="${id}" data-mid="${m}"${c.busy?' disabled':''}>אשר</button><button class="chip" style="min-height:44px" data-a="secMemNo" data-id="${id}" data-mid="${m}"${c.busy?' disabled':''}>בטל</button></div></div>`}
root.__secMem={cardH};
async function decide(el,op){const id=el.dataset.id,mid=el.dataset.mid;if(!id||!mid)return;const L=allMem(id);if(L.some(c=>c.busy||c.mst))return;
 L.forEach(c=>c.busy=1);re();
 try{const r=await fnCall('secPrefs',{op,mid,id});setSt(id,r&&r.st==='no'?'no':'ok');if(op==='memAdd')toast(r&&r.already?'✓ כבר נשמר':'✓ נשמר בזיכרון של גיטי')}
 catch(e){L.forEach(c=>c.busy=0);if(e&&e.reason==='not-pending')setSt(id,'no');else{re();toast(msg(e))}}}
ACT.secMemOk=el=>decide(el,'memAdd');
ACT.secMemNo=el=>decide(el,'memNo');

/* ---------- 2. "מה גיטי זוכרת" ---------- */
async function load(){if(M.ld)return;M.ld=1;try{const r=await fnCall('secPrefs',{op:'memList'});M.list=r&&(r.on===true||r.delOnly===true)?{on:r.on===true,del:r.delOnly===true,items:Array.isArray(r.items)?r.items:[],full:!!r.full,max:r.max||60}:{on:false}}catch(e){M.list={err:msg(e)}}finally{M.ld=0;re()}}
function setH(){
 if(!M.list){load();return ''}
 const L=M.list;if(L.on!==true&&!L.del)return '';/* דגל כבוי (בלי פריטים) או שגיאה – המסך מוסתר. כבוי עם פריטים – מחיקה בלבד */
 const it=L.items||[];
 const rows=it.map(i=>`<div class="secli" style="display:block"><p style="margin:0"><span class="sectags${i.k==='pref'?' g':''}">${i.k==='pref'?'העדפה':'סיכום שיחות'}</span> <small class="note">${esc(dS(i.t))}</small></p><p style="margin:4px 0">${esc(i.text)}</p><button class="chip" style="min-height:44px" data-a="secMemDel" data-id="${esc(i.id)}"${M.busy?' disabled':''}>מחיקה</button></div>`).join('');
 return `<div class="card" id="secMemSet" style="margin-top:8px"><b>מה גיטי זוכרת</b>
 <p class="note" style="margin:4px 0">${L.on?`דברים שאישרתם לגיטי לזכור, וסיכום קצר של השיחות מכל יום. לא מוצג למנהלים אחרים בעסק. ${it.length} מתוך ${L.max||60}${L.full?' – הזיכרון מלא':''}.`:'גיטי לא משתמשת כרגע בזיכרון. אפשר למחוק את מה שנשמר.'} מחיקה נמחקת מיד; עותקי הגיבוי היומי נמחקים אוטומטית אחרי 35 יום.</p>
 <button class="chip" style="min-height:44px" data-a="secMemTg">${M.open?'הסתרה':'הצגת הרשימה'}</button>
 ${M.open?(it.length?rows+`<button class="btn r w" data-a="secMemClr" style="margin-top:8px;min-height:44px"${M.busy?' disabled':''}>מחקי הכול</button>`:'<p class="note" style="margin:8px 0 0">גיטי עוד לא זוכרת כלום. אפשר לבקש בשיחה: "תזכרי ש…".</p>'):''}</div>`}
const p0=root.__secPermSetH;
root.__secPermSetH=()=>{let h='';try{h=typeof p0==='function'?p0():''}catch(e){}let m='';try{m=setH()}catch(e){}return h+m};
ACT.secMemTg=()=>{M.open=M.open?0:1;if(M.open&&M.list&&(M.list.on||M.list.del))load();re()};
ACT.secMemDel=async el=>{const id=el.dataset.id;if(!id||M.busy)return;M.busy=1;re();
 try{await fnCall('secPrefs',{op:'memDel',id});if(M.list&&M.list.items)M.list.items=M.list.items.filter(i=>i.id!==id);M.list.full=false;toast('✓ נמחק')}catch(e){toast(msg(e))}finally{M.busy=0;re()}};
ACT.secMemClr=()=>{ask('למחוק את כל מה שגיטי זוכרת עליך? אי אפשר לשחזר',async()=>{M.busy=1;re();
 try{await fnCall('secPrefs',{op:'memClear',sure:true});if(M.list&&(M.list.on||M.list.del))Object.assign(M.list,{items:[],full:false});toast('✓ הזיכרון נמחק')}catch(e){toast(msg(e))}finally{M.busy=0;re()}},'כן, למחוק הכול')};
})(window);
