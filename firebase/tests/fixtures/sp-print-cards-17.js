'use strict';
// ספיישל פרינט (1.12.2026): קוד החישוב וההגירה של הקובץ החדש print-cards_17.html, מועתק מילה במילה (שורות 111, 117–128, 133–141, 149, 164–170, 270–275).
// ref(S, PK) מריץ את השורות כמו בטעינת הדף (mig27 בטעינה; normTypes – mig25/26 – כשקוראים לה) ומחזיר את הפונקציות, סגורות על S (items, mig*) ו-PK.
// PORTAL=false; uid ו-localStorage מדומים. לבדיקות בלבד (sp-calc17.unit.test.js).
module.exports = function ref(S, PK) {
const PORTAL = false; let _n = 0; const uid = () => 'u' + (++_n); const localStorage = { setItem() {} };
const m=n=>'₪'+Number(n).toFixed(2);
const INST_PAPERS=[{k:'reg',n:'נייר לבן 80 גרם',p:0},{k:'rec',n:'ממוחזר',p:0},{k:'thin',n:'כרומו 115–130 גרם',p:0.2},{k:'g170',n:'170–200 גרם',p:0.3,a3:0.5},{k:'g300',n:'300 גרם',p:0.3,a3:1,h:1},{k:'cr200',n:'200 קרם',p:0.35},{k:'thick',n:'כרומו עבה 250–300 גרם',p:0.5,h:1},{k:'lam300',n:'כרומו 300 דמוי למינציה',p:0,h:1},{k:'met',n:'מטאלי',p:2.3},{k:'stw',n:'מדבקה לבנה',p:1.8},{k:'stc',n:'מדבקה שקופה',p:2.8}];
const INST_ITEMS=[['ספירלה מתכת/פלסטיק',0,0,'unit'],['הידוק לחוברת',0.35,0.35,'unit'],['הידוק צד',0.15,0.15,'unit'],['פריט כללי 0.85',0.85,0,'unit'],['פריט כללי 1',1,0,'unit'],['ביגים',30,25,'unit'],['חיתוך',30,30,'unit'],['למינציה – ציפוי בגלילים',1,2,'page'],['למינציה – קפסולציה',1.5,3,'page'],['משלוח פנימי עד ארגז אחד',30,30,'unit'],['משלוח רחבי הארץ עד ארגז',50,50,'unit']];
const BASIC_PAPERS=[{k:'reg',n:'נייר רגיל',p:0},{k:'wf',n:'נטול עץ',p:0},{k:'col',n:'נייר צבעוני',p:0.15},{k:'thin',n:'כרומו עד 130 גרם',p:0.2},{k:'thick',n:'כרומו 250–300 גרם',p:0.5,h:1},{k:'bri',n:'בריסטול נטול עץ עד 200 גרם',p:0.85,a3:1.6},{k:'met',n:'נייר מטאלי',p:2},{k:'stw',n:'מדבקה לבנה',p:1.8},{k:'stc',n:'מדבקה שקופה',p:3}];
const BASIC_ITEMS=[['פריט כללי',1,1,'unit'],['חיתוך לפי בקשת לקוח',32,32,'batch'],['כריכת דבק חם',23,23,'unit'],['ספירלה',20,20,'unit'],['הידוק צד בודד',0.15,0.5,'unit'],['הידוק צד כפול',0.35,1,'unit'],['למינציה – קפסולציה',2,4,'page']];
function normTypes(){Object.values(PK).forEach(P=>{if(!Array.isArray(P.papers))P.papers=[{k:'reg',n:'נייר רגיל',p:0}].concat(P.thin>0||(P.thin===0&&P.c!=null&&P.b==null)?[{k:'thin',n:'כרומו דק',p:P.thin||0}]:[],P.thick>0?[{k:'thick',n:'כרומו עבה',p:P.thick,h:1}]:[])});
if(!PORTAL&&!S.mig25){if(PK.basic){PK.basic.papers=JSON.parse(JSON.stringify(BASIC_PAPERS));PK.basic.c=0.8;PK.basic.b=0.18;PK.basic.a3c=null;BASIC_ITEMS.forEach(([n,pr,a3,mode])=>{if(!S.items.some(i=>i.pk==='basic'&&i.name===n))S.items.push({id:uid(),name:n,price:pr,a3,mode,pk:'basic'})})}S.mig25=1;try{localStorage.setItem('sp_data',JSON.stringify(S))}catch(e){}}
if(!PORTAL&&!S.mig26){
 if(PK.ads){PK.ads.c=0.65;PK.ads.a3c=0.9}
 if(PK.inst){const I=PK.inst;I.c=0.48;I.b=0.15;I.a3c=null;I.papers=JSON.parse(JSON.stringify(INST_PAPERS));
  INST_ITEMS.forEach(([n,pr,a3,mode])=>{if(!S.items.some(i=>i.pk==='inst'&&i.name===n))S.items.push({id:uid(),name:n,price:pr,a3,mode,pk:'inst'})})}
 S.mig26=1;try{localStorage.setItem('sp_data',JSON.stringify(S))}catch(e){}}}
if(!PORTAL&&!S.mig27){if(PK.basic&&!S.items.some(i=>i.pk==='basic'&&i.name==='ביגים'))S.items.push({id:uid(),name:'ביגים',price:35,a3:35,mode:'unit',pk:'basic',ic:'📑'});S.mig27=1;try{localStorage.setItem('sp_data',JSON.stringify(S))}catch(e){}}
const papA3=pp=>pp.a3!=null&&pp.a3!==''?+pp.a3:pp.p*2;
function paperAdd(P,k,size){const pp=(P.papers||[]).find(x=>x.k===k);if(!pp)return 0;return size==='A3'?papA3(pp):+pp.p||0}
const papOpts=(t,cur)=>(PK[t]?.papers||[{k:'reg',n:'נייר רגיל',p:0}]).map(x=>`<option value="${esc(x.k)}" ${x.k===cur?'selected':''}>${esc(x.n)}${x.p>0?` (+${m(x.p)} / A3 +${m(papA3(x))})`:''}</option>`).join('');
const hasA3=i=>i.a3!=null&&i.a3!=='';
function itPrice(i,size){if(size==='A3')return hasA3(i)?+i.a3:(i.mode==='page'?i.price*2:i.price);return +i.price}
function itStr(i,d=0){const f=v=>m(v*(1-d));
 if(i.mode==='unit')return `${f(i.price)} ליחידה`+(hasA3(i)&&+i.a3!==+i.price?` · A3: ${f(i.a3)}`:'');
 if(i.mode==='batch')return `${f(i.price)} לכל 250 דף (150 דף בכרומו 250 גרם ומעלה)`+(hasA3(i)&&+i.a3!==+i.price?` · A3: ${f(i.a3)}`:'');
 return `${f(i.price)} לדף A4 · ${f(itPrice(i,'A3'))} לדף A3`}
function actCost(x,it){const pr=itPrice(it,x.size);if(it.mode==='batch')return pr*Math.ceil(x.qty/250);return pr*x.qty}
function cost(pk,size,mode,paper,qty,pq){
 const P=PK[pk.type],f=size==='A3'?2:1,r=mode==='c'?P.c:P.b;
 if(r==null)return null;
 const add=paperAdd(P,paper,size);
 const base=size==='A3'?(mode==='c'&&P.a3c!=null?P.a3c:r*2):r;
 const pn=pq>0?Math.min(qty,pq):qty;return Math.round((qty*base+pn*add)*100)/100;
}
function itemCost(x){return (x.items||[]).reduce((a,y)=>{const it=S.items.find(i=>i.id===y.id);if(!it)return a;const pr=itPrice(it,x.size);
 if(it.mode==='unit')return a+pr*(y.iq||1);
 if(it.mode==='batch'){const pp=(PK[x.p.type]?.papers||[]).find(z=>z.k===x.paper);return a+pr*Math.ceil(x.qty/(pp&&pp.h?150:250))}
 return a+pr*x.qty},0)}
function tot(x){if(x.act){const it=S.items.find(i=>i.id===x.act);return it?Math.round(actCost(x,it)*100)/100:null}const c=cost(x.p,x.size,x.mode,x.paper,x.qty,x.pq);return c==null?null:Math.round((c+itemCost(x))*100)/100}
return { normTypes, papA3, paperAdd, hasA3, itPrice, itStr, actCost, cost, itemCost, tot };
};
