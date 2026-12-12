/* תחנת הדפסת קבלות (7.12.2026): השולח (pos-devices.js, מדפסת 'remote') והתחנה (pos-rstation.js) מול Firestore REST מדומה (fsx).
   Run: node tools/pos-hw-test/pos-rstation.test.js */
'use strict';
const assert=require('assert'),path=require('path');
const W=path.join(__dirname,'../../app-source/www/');
const factory=require(W+'pos-devices.js');
function store(init){const m=Object.assign({},init||{});return{getItem:k=>k in m?m[k]:null,setItem:(k,v)=>{m[k]=String(v)},removeItem:k=>{delete m[k]},_m:m}}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

/* Firestore REST מדומה: מסמכים לפי נתיב, updateTime / createTime, תנאי currentDocument.updateTime / exists, runQuery על st */
function fake(){let clock=0;const docs={},log=[];
 const ts=()=>new Date(Date.now()+(++clock)).toISOString();
 const err=(c,m)=>{const e=new Error(m||('HTTP '+c));e.code=c;return e};
 const val=v=>'stringValue' in v?v.stringValue:'integerValue' in v?+v.integerValue:v.booleanValue;
 const F={docs,log,hooks:{create:null},down:false,
  async fsx(p,o){o=o||{};const m=(o.method||'GET').toUpperCase();log.push([m,p]);if(F.down)throw Object.assign(new Error('אין חיבור לאינטרנט'),{offline:true});
   const [pth,qs]=p.split('?');const q=new URLSearchParams(qs||'');
   if(pth===':runQuery'){const sq=JSON.parse(o.body).structuredQuery,col=sq.from[0].collectionId,f=sq.where.fieldFilter;
    const want=f.op==='IN'?f.value.arrayValue.values.map(val):[val(f.value)];
    const out=Object.keys(docs).filter(k=>k.startsWith('/'+col+'/')&&want.includes(val(docs[k].fields[f.field.fieldPath]||{stringValue:''}))).map(k=>({document:JSON.parse(JSON.stringify(docs[k]))}));
    return out.length?out:[{readTime:'x'}]}
   if(m==='POST'){const id=q.get('documentId'),k=pth+'/'+id;if(docs[k])throw err(409);const t=ts();docs[k]={name:'projects/x/databases/(default)/documents/b/bz'+k,fields:JSON.parse(o.body).fields,createTime:t,updateTime:t};
    if(F.hooks.create)setTimeout(()=>F.hooks.create(k),0);return docs[k]}
   if(m==='GET'){if(!docs[pth])throw err(404);return JSON.parse(JSON.stringify(docs[pth]))}
   if(m==='DELETE'){delete docs[pth];return{}}
   if(m==='PATCH'){const d=docs[pth],mask=q.getAll('updateMask.fieldPaths'),pre=q.get('currentDocument.updateTime');
    if(q.get('currentDocument.exists')==='true'&&!d)throw err(404);
    if(pre!=null&&(!d||d.updateTime!==pre))throw err(400,'FAILED_PRECONDITION');
    const fl=JSON.parse(o.body).fields,t=ts();
    if(!d||!mask.length){docs[pth]={name:'projects/x/databases/(default)/documents/b/bz'+pth,fields:fl,createTime:d?d.createTime:t,updateTime:t};return docs[pth]}
    for(const k of mask)d.fields[k]=fl[k];d.updateTime=t;return JSON.parse(JSON.stringify(d))}
   throw err(400)},
  set(k,f){const d=docs[k];for(const x in f)d.fields[x]=typeof f[x]==='number'?{integerValue:String(f[x])}:{stringValue:f[x]};d.updateTime=ts()},
  st:k=>docs[k]&&val(docs[k].fields.st)};
 return F}
const q1=F=>Object.keys(F.docs).find(k=>k.startsWith('/posprnq/'));
function sender(F,o){o=o||{};const log=[];
 const H={available:async()=>false,printer:()=>({type:'remote',width:384,name:''}),print:async rc=>{log.push(['print',rc]);return{printed:true}},
  openDrawer:async()=>{log.push('drawer');return{ok:true}},on:()=>()=>{},onScan:()=>()=>{},display:{}};
 const root={LpPosHw:H,localStorage:store({'lp-pos-dev':JSON.stringify({bizId:'bz',dev:'K3'})}),fsx:F.fsx,SY:{uid:'u_cash',bizId:'bz'},LpRstT:Object.assign({wait:600,long:1200,poll:40},o.T||{})};
 return{D:factory(root),H,log}}
const RC={lines:[{t:'text',text:'קבלה'}],cut:true,drawer:true,width:384};
const beat=(F,ageMs,on)=>{const t=new Date(Date.now()-(ageMs||0)).toISOString();F.docs['/posprns/main']={name:'x/posprns/main',fields:{on:{booleanValue:on!==false},by:{stringValue:'u_st'},at:{integerValue:'1'},name:{stringValue:'מחשב'}},createTime:t,updateTime:t}};

(async()=>{
 // --- 1. הצלחה: התחנה מסמנת done → ok via remote; המגירה לא נשלחת (drawer:false), המסמך נמחק, אין תור מקומי
 let F=fake();beat(F);let {D,log}=sender(F);
 F.hooks.create=k=>{const d=F.docs[k];assert.strictEqual(F.st(k),'new');F.set(k,{st:'taken',tk:'u_st'});setTimeout(()=>F.set(k,{st:'done'}),30)};
 let r=await D.print({id:'K3-000001',receipt:RC});
 assert.deepStrictEqual(r,{ok:true,via:'remote'});assert.strictEqual(D.queue().length,0);
 const created=F.log.find(x=>x[0]==='POST');assert.ok(/^\/posprnq\?documentId=[A-Za-z0-9]{20}$/.test(created[1]));
 await sleep(5);assert.strictEqual(q1(F),undefined,'השולח מחק את המסמך אחרי done');
 assert.strictEqual(log.length,0,'השולח לא מדפיס ולא פותח מגירה בעצמו');
 // התוכן שנשלח: drawer:false תמיד, by, from, w
 F=fake();beat(F);({D}=sender(F));let sent=null;
 F.hooks.create=k=>{sent=JSON.parse(JSON.stringify(F.docs[k].fields));F.set(k,{st:'done'})};
 await D.print({id:'x1',receipt:Object.assign({},RC,{drawer:true})});
 const rc=JSON.parse(sent.rc.stringValue);assert.strictEqual(rc.drawer,false,'drawer נשלח false');assert.deepStrictEqual(rc.lines,RC.lines);
 assert.strictEqual(sent.st.stringValue,'new');assert.strictEqual(sent.by.stringValue,'u_cash');assert.strictEqual(sent.from.stringValue,'K3');assert.strictEqual(sent.w.integerValue,'384');
 assert.ok(+sent.at.integerValue>0);assert.deepStrictEqual(Object.keys(sent).sort(),['at','by','from','rc','st','w']);
 // מגירה עם מדפסת remote → NO_DRAWER, בלי קריאה לתוסף
 ({D,log}=sender(F));r=await D.openDrawer('cash');assert.strictEqual(r.code,'NO_DRAWER');assert.strictEqual(log.length,0);

 // --- 2. אין תחנה פעילה: אין מסמך / ישן מ-90 שניות / on:false → OFFLINE מיד, בלי לשלוח, הקבלה בתור המקומי
 for(const mk of [F=>{},F=>beat(F,95000),F=>beat(F,0,false)]){
  F=fake();mk(F);({D}=sender(F));const t0=Date.now();
  r=await D.print({id:'K3-000002',receipt:RC});
  assert.strictEqual(r.ok,false);assert.strictEqual(r.code,'OFFLINE');assert.strictEqual(r.queued,true);
  assert.ok(/תחנת ההדפסה לא פעילה/.test(r.msg),r.msg);assert.ok(Date.now()-t0<300,'נכשל מהר');
  assert.ok(!F.log.some(x=>x[0]==='POST'),'לא נשלח');assert.deepStrictEqual(D.queue().map(x=>x.id),['K3-000002'])}
 // אין רשת → OFFLINE ובתור
 F=fake();beat(F);F.down=true;({D}=sender(F));r=await D.print({id:'n1',receipt:RC});assert.strictEqual(r.code,'OFFLINE');assert.strictEqual(r.queued,true);assert.ok(/אינטרנט/.test(r.msg));

 // --- 3. אף אחד לא תפס תוך הזמן → ביטול (new → err canceled, עם תנאי updateTime) → OFFLINE ובתור; המסמך נמחק
 F=fake();beat(F);({D}=sender(F));
 r=await D.print({id:'K3-000003',receipt:RC});
 assert.strictEqual(r.ok,false);assert.strictEqual(r.code,'OFFLINE');assert.strictEqual(r.queued,true);assert.ok(/לא ענתה/.test(r.msg));
 const pt=F.log.find(x=>x[0]==='PATCH');assert.ok(pt&&/currentDocument\.updateTime=/.test(pt[1])&&/updateMask\.fieldPaths=st/.test(pt[1]),'ביטול עם תנאי');
 await sleep(5);assert.strictEqual(q1(F),undefined);
 // הביטול נכשל כי התחנה תפסה בדיוק אז → ממשיכים לחכות; התחנה מסיימת done → ok (פעם אחת, בלי כפילות)
 const T2={wait:200,long:700,poll:40};
 F=fake();beat(F);
 let p0=F.fsx;F.fsx=async(p,o)=>{if(o&&o.method==='PATCH'){const k=q1(F);F.set(k,{st:'taken',tk:'u_st'});setTimeout(()=>F.set(k,{st:'done'}),150)}return p0(p,o)};
 ({D}=sender(F,{T:T2}));
 r=await D.print({id:'K3-000004',receipt:RC});assert.deepStrictEqual(r,{ok:true,via:'remote'});assert.strictEqual(D.queue().length,0);
 // נתפסה ואחר כך נכשלה בתחנה (נגמר הנייר אחרי 20 השניות) → PAPER_OUT ובתור – לא "הודפס" בשקט
 F=fake();beat(F);({D}=sender(F,{T:T2}));F.hooks.create=k=>{F.set(k,{st:'taken',tk:'u_st'});setTimeout(()=>F.set(k,{st:'err',code:'PAPER_OUT'}),350)};
 r=await D.print({id:'K3-000014',receipt:RC});assert.strictEqual(r.code,'PAPER_OUT');assert.strictEqual(r.queued,true);
 // עדיין 'taken' גם אחרי ההמתנה הארוכה → UNSURE (לא ok), בתור עם הודעה "בדקו שהקבלה יצאה"; הדפסה חוזרת אפשרית
 F=fake();beat(F);({D}=sender(F,{T:T2}));F.hooks.create=k=>F.set(k,{st:'taken',tk:'u_st'});
 let t1=Date.now();r=await D.print({id:'K3-000005',receipt:RC});
 assert.strictEqual(r.ok,false);assert.strictEqual(r.code,'UNSURE');assert.strictEqual(r.queued,true);assert.ok(/לא התקבל אישור/.test(r.msg)&&/מכירה אחרונה/.test(r.msg),r.msg);
 assert.ok(Date.now()-t1>=650,'חיכה עד הסוף');
 assert.deepStrictEqual(D.queue().map(x=>[x.id,x.code]),[['K3-000005','UNSURE']]);assert.ok(/לא התקבל אישור/.test(D.queue()[0].msg));
 assert.ok(!F.log.some(x=>x[0]==='PATCH'),'לא מנסים לבטל עבודה שנתפסה');
 F.hooks.create=k=>F.set(k,{st:'done'});r=await D.reprint('K3-000005');assert.strictEqual(r.ok,true);assert.strictEqual(D.queue().length,0);
 // המסמך נמחק באמצע ההמתנה בלי שראינו done → UNSURE
 F=fake();beat(F);({D}=sender(F,{T:T2}));F.hooks.create=k=>{F.set(k,{st:'taken',tk:'u_st'});setTimeout(()=>{delete F.docs[k]},100)};
 r=await D.print({id:'K3-000015',receipt:RC});assert.strictEqual(r.code,'UNSURE');assert.strictEqual(r.queued,true);
 // ההמתנה לתחנה לא חוסמת: שתי קבלות במקביל – השנייה לא מחכה לראשונה
 F=fake();beat(F);({D}=sender(F,{T:T2}));let nC=0;F.hooks.create=k=>{if(++nC===1)F.set(k,{st:'taken',tk:'u_st'});else F.set(k,{st:'done'})};
 t1=Date.now();const pa=D.print({id:'par1',receipt:RC});await sleep(20);const rb=await D.print({id:'par2',receipt:RC});
 assert.deepStrictEqual(rb,{ok:true,via:'remote'});assert.ok(Date.now()-t1<500,'השנייה לא חיכתה');await pa;
 // POST נדחה בחוקים (403, למשל שעון המכשיר לא נכון) → OFFLINE עם הסבר
 F=fake();beat(F);p0=F.fsx;F.fsx=async(p,o)=>{if(o&&o.method==='POST'&&p.startsWith('/posprnq')){const e=new Error('x');e.code=403;throw e}return p0(p,o)};
 ({D}=sender(F));r=await D.print({id:'K3-000016',receipt:RC});assert.strictEqual(r.code,'OFFLINE');assert.ok(/השעה והתאריך/.test(r.msg));

 // --- 4. תקלה בתחנה: err PAPER_OUT → קוד מהתחנה, הודעה "בתחנת ההדפסה", בתור; expired → OFFLINE
 F=fake();beat(F);({D}=sender(F));F.hooks.create=k=>{F.set(k,{st:'taken',tk:'u_st'});F.set(k,{st:'err',code:'PAPER_OUT'})};
 r=await D.print({id:'K3-000006',receipt:RC});assert.strictEqual(r.code,'PAPER_OUT');assert.strictEqual(r.queued,true);assert.ok(/^בתחנת ההדפסה: נגמר הנייר/.test(r.msg),r.msg);
 F=fake();beat(F);({D}=sender(F));F.hooks.create=k=>F.set(k,{st:'err',code:'expired'});
 r=await D.print({id:'K3-000007',receipt:RC});assert.strictEqual(r.code,'OFFLINE');
 // הדפסה חוזרת מהתור (reprint) עוברת שוב דרך התחנה ושומרת את ההודעה שלה
 F=fake();beat(F);({D}=sender(F));F.hooks.create=k=>F.set(k,{st:'err',code:'ERROR'});
 await D.print({id:'K3-000008',receipt:RC});r=await D.reprint('K3-000008');assert.strictEqual(r.ok,false);assert.ok(/^בתחנת ההדפסה/.test(r.msg));
 F.hooks.create=k=>F.set(k,{st:'done'});r=await D.reprint('K3-000008');assert.strictEqual(r.ok,true);assert.strictEqual(D.queue().length,0);

 // --- 5. קבלה גדולה מ-300KB → ERROR בלי לשלוח
 F=fake();beat(F);({D}=sender(F));
 r=await D.print({id:'big',receipt:{lines:[{t:'image',data:'data:image/png;base64,'+'A'.repeat(310000),w:1}]}});
 assert.strictEqual(r.code,'ERROR');assert.ok(/גדולה מדי/.test(r.msg));assert.ok(!F.log.some(x=>x[0]==='POST'));

 // --- 6. התחנה (pos-rstation.js) מול אותו ענן מדומה: דופק, תפיסה, הדפסה דרך התור של Devices, done, drawer:false, עבודה ישנה → expired
 F=fake();
 const els={};const doc={visibilityState:'visible',body:{appendChild:e=>{els[e.id]=e}},getElementById:id=>els[id]||null,addEventListener:()=>{},
  createElement:()=>({style:{},setAttribute(){},appendChild(){},remove(){delete els[this.id]}})};
 const prints=[];let failNext=null;
 Object.assign(globalThis,{window:globalThis,document:doc,localStorage:store(),addEventListener:()=>{},
  SY:{uid:'u_st',bizId:'bz',refresh:'r'},bzF:k=>k==='pos',bzB:()=>true,isW:()=>true,isA:()=>false,wp:k=>k==='pos',fsx:F.fsx,
  LpPosHw:{available:async()=>true,web:()=>true,printer:()=>({type:'win',width:576}),print:async rc=>{prints.push(rc);if(failNext){const e=new Error('x');e.code=failNext;failNext=null;throw e}return{printed:true,via:'win'}}}});
 Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true,writable:true});
 let ser=0;globalThis.Devices={serial:fn=>{ser++;return fn()},msg:c=>'msg:'+c,_t:{codeOf:e=>e&&e.code||'ERROR'},station:async()=>null};
 globalThis.LpRstT={retry:20};
 require(W+'pos-rstation.js');const R=globalThis.PosRst;assert.ok(R);
 assert.strictEqual(R.why(),'');assert.ok(/שולח קבלות לתחנה אחרת/.test(R.why({type:'remote'})));assert.ok(/בחרו קודם מדפסת/.test(R.why(null)));
 R.setCfg({on:true});assert.strictEqual(R.cfg().on,true);
 await sleep(600);
 assert.strictEqual(F.docs['/posprns/main'].fields.on.booleanValue,true,'דופק');assert.strictEqual(F.docs['/posprns/main'].fields.by.stringValue,'u_st');
 assert.ok(els.rstDot,'נקודת מצב');
 // שולח אמיתי (pos-devices) ↔ תחנה אמיתית
 ({D}=sender(F,{T:{wait:6000,long:9000,poll:100}}));
 r=await D.print({id:'K3-000010',receipt:RC});
 assert.deepStrictEqual(r,{ok:true,via:'remote'});assert.strictEqual(prints.length,1);assert.strictEqual(prints[0].drawer,false);assert.strictEqual(prints[0].width,undefined);
 assert.deepStrictEqual(prints[0].lines,RC.lines);assert.strictEqual(ser,1,'דרך התור של Devices');
 // נייר נגמר בתחנה → PAPER_OUT אצל השולח
 failNext='PAPER_OUT';r=await D.print({id:'K3-000011',receipt:RC});assert.strictEqual(r.code,'PAPER_OUT');assert.strictEqual(r.queued,true);
 // עבודה ישנה מ-10 דקות (createTime) – לא מודפסת, expired
 const old=new Date(Date.now()-11*60000).toISOString();
 F.docs['/posprnq/oldjob_00001']={name:'x/posprnq/oldjob_00001',fields:{st:{stringValue:'new'},rc:{stringValue:JSON.stringify(RC)},by:{stringValue:'u_cash'},at:{integerValue:'1'},w:{integerValue:'576'}},createTime:old,updateTime:old};
 const n0=prints.length;await sleep(3600);
 assert.strictEqual(F.st('/posprnq/oldjob_00001'),'err');assert.strictEqual(F.docs['/posprnq/oldjob_00001'].fields.code.stringValue,'expired');assert.strictEqual(prints.length,n0,'ישנה לא הודפסה');
 // סימון done נכשל פעמיים (ניתוק) → ניסיון נוסף מצליח; השולח מקבל ok
 let pf=2;const p1=F.fsx;F.fsx=async(p,o)=>{if(o&&o.method==='PATCH'&&/exists=true/.test(p)&&pf>0){pf--;throw Object.assign(new Error('אין חיבור'),{offline:true})}return p1(p,o)};globalThis.fsx=F.fsx;
 ({D}=sender(F,{T:{wait:6000,long:9000,poll:100}}));
 r=await D.print({id:'K3-000012',receipt:RC});assert.deepStrictEqual(r,{ok:true,via:'remote'});assert.strictEqual(pf,0);
 // כל 3 הניסיונות נכשלו → נשמר ב-W.pf ונשלח בסבב הבא (לא נבלע)
 pf=3;r=await D.print({id:'K3-000013',receipt:RC});assert.deepStrictEqual(r,{ok:true,via:'remote'});assert.strictEqual(R.W.pf.length,0);
 globalThis.fsx=p1;
 // ניקוי: new / taken תקועות מעל 15 דקות נמחקות; צעירות – לא; done ישנה מ-2 דקות – נמחקת
 const ago=m=>new Date(Date.now()-m*60000).toISOString();
 const mkd=(id,st,m,at)=>{F.docs['/posprnq/'+id]={name:'x/posprnq/'+id,fields:{st:{stringValue:st},rc:{stringValue:'{}'},by:{stringValue:'u_cash'},at:{integerValue:String(at==null?Date.now()-m*60000:at)},w:{integerValue:'576'}},createTime:ago(m),updateTime:ago(m)}};
 mkd('stuck_tkn_01','taken',16);mkd('stuck_tkn_02','taken',5);mkd('done_old_001','done',3);mkd('done_new_001','done',0.5);
 R.W.cl=0;await sleep(3600);
 assert.strictEqual(F.docs['/posprnq/stuck_tkn_01'],undefined,'taken תקועה נמחקה');assert.ok(F.docs['/posprnq/stuck_tkn_02'],'taken צעירה נשארה');
 assert.strictEqual(F.docs['/posprnq/done_old_001'],undefined);assert.ok(F.docs['/posprnq/done_new_001']);
 // כיבוי → דופק on:false
 R.setCfg({on:false});await sleep(50);assert.strictEqual(F.docs['/posprns/main'].fields.on.booleanValue,false);
 console.log('pos-rstation (remote print station): all tests passed');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
