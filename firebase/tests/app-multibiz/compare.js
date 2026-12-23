'use strict';
// השוואה: main מול הענף במצב legacy, ובדיקת גבולות במצב b.
// node compare.js legacy <main.json> <branch.json>   |   node compare.js b <branch-b.json>
const fs = require('fs');
const [mode, a, b] = process.argv.slice(2);
const load = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const DOCS = '/databases/(default)/documents';
const ident = (r) => r.method === 'GET' && /\/documents\/(users|superadmins|b)\/[^/?]+$/.test(new URL(r.url).pathname);
const key = (r) => [r.who, r.step, r.method, r.url, r.body].join(' | ');
/* שדרוג משימות (feature/tasks-upgrade): שאילתת tasks בענף בוחרת שדות נוספים (to, ow, np, rd...). חריג צר ומכוון:
   ב-runQuery על tasks בלבד – הענף חייב לבחור את כל שדות main (ועוד), וכל שאר הגוף זהה. אחרי ההשוואה הגוף מנורמל לשדות של main */
const tkSel = (r) => { try { const q = JSON.parse(r.body).structuredQuery; return q && q.from && q.from[0] && q.from[0].collectionId === 'tasks' && q.select ? q : null; } catch (e) { return null; } };
const tkNorm = (am, br) => { if (!am || !br || am.url !== br.url || am.method !== br.method) return; const qa = tkSel(am), qb = tkSel(br); if (!qa || !qb) return;
  const fa = qa.select.fields.map((f) => f.fieldPath), fb = qb.select.fields.map((f) => f.fieldPath);
  if (!fa.every((f) => fb.includes(f))) return; const o = JSON.parse(br.body); o.structuredQuery.select.fields = qa.select.fields; const nb = JSON.stringify(o);
  if (nb === am.body) br.body = nb; };
let fail = 0;
if (mode === 'legacy') {
  const A0 = load(a).requests; const B = load(b).requests;
  /* main כבר כולל את קריאות הזיהוי (אחרי המיזוג של ריבוי עסקים), לכן מסננים אותן משני הצדדים */
  /* cfg/zc (סף פער מזומן, #117–#118): אחרי שנכנס ל-main גם main קורא אותו – מסננים משני הצדדים (17.11.2026) */
  const zcT = (r) => r.method === 'GET' && /\/documents\/cfg\/zc$/.test(new URL(r.url).pathname);
  /* סבב 4 (18.11.2026): תבניות משימה בענן – המנהל קורא את רשימת tkt בכניסה לטופס "משימה חדשה" (GET של האוסף, עד 5 דקות). אחרי שנכנס ל-main גם main קורא אותו – מסננים משני הצדדים */
  const tkT = (r) => r.method === 'GET' && /\/documents\/(b\/[^/]+\/)?tkt$/.test(new URL(r.url).pathname);
  /* סבב 3 (קבוצות, #122): אחרי שנכנס ל-main גם main שולח את שאילתת grp של העובד – מסננים משני הצדדים (18.11.2026); בענף נבדקת בחריג הצר למטה */
  const grT = (r) => r.method === 'POST' && /:runQuery$/.test(new URL(r.url).pathname) && /"collectionId":"grp"/.test(r.body || '');
  /* יומן פעילות ונוכחות (act-log.js) וקבוצות (groups.js), 23.11.2026: בקשות חדשות ומכוונות, מסוננות משני הצדדים בדיוק כמו קריאות הזיהוי:
     GET של pres/{uid} ו-pres (רשימה), act/{uid}_{day}, cfg/act, staff/{uid} (שם עצמי) ו-staff (רשימת NM אצל מנהל); וכל שיטה על grp/{gid}/r (קריאה/כתיבה).
     כתיבת :commit מסוננת רק אם כל המסמכים בגוף הם pres/act/cfg/act/grp/.../r. נתיבים אחרים (למשל staff אחר, grp עצמו) לא מסוננים */
  const NMP = '(b/[^/]+/)?';
  const nmGet = new RegExp('/documents/' + NMP + '(pres(/[^/]+)?|act/[^/]+|cfg/act|staff(/[^/]+)?)$');
  const nmAny = new RegExp('/documents/' + NMP + 'grp/[^/]+/r(/[^/]+)?$');
  const nmDoc = new RegExp('/documents/' + NMP + '(pres/[^/]+|act/[^/]+|cfg/act|grp/[^/]+/r/[^/]+)$');
  const nmT = (r) => { const p = new URL(r.url).pathname;
    if (r.method === 'GET') return nmGet.test(p) || nmAny.test(p);
    if (r.method === 'POST' && /:commit$/.test(p)) { try { const names = JSON.stringify(JSON.parse(r.body)).match(/projects\/[^"]*?\/documents\/[^"]*/g) || []; return names.length > 0 && names.every((x) => nmDoc.test(x)); } catch (e) { return false; } }
    return nmAny.test(p) || (['PATCH', 'PUT', 'DELETE'].includes(r.method) && nmDoc.test(p)); };
  const nmA = A0.filter(nmT).length, nmB = B.filter(nmT).length;
  console.log(`יומן פעילות/נוכחות/קבוצות (מסוננות משני הצדדים): main ${nmA}, ענף ${nmB}`);
  const A = A0.filter((r) => !ident(r) && !zcT(r) && !tkT(r) && !grT(r) && !nmT(r));
  const idn = B.filter(ident); let B2 = B.filter((r) => !ident(r) && !nmT(r));
  /* סבב 2 (17.11.2026): סף פער מזומן משותף – המנהל קורא את cfg/zc (GET בלבד). חריג צר: רק GET של המסמך הזה, לכל היותר פעם אחת למשתמש, ורק אצל מנהל */
  const zcR = B2.filter(zcT); B2 = B2.filter((r) => !zcT(r));
  if (zcR.some((r) => r.who !== 'm@x.co') || new Set(zcR.map((r) => r.who + '|' + r.step)).size !== zcR.length) { console.log('נכשל: קריאת cfg/zc לא צפויה', zcR.map((r) => r.who + '|' + r.step)); fail++; }
  /* סבב 4: חריג צר – רק GET של רשימת tkt (בלי מסמך מסוים), רק אצל מנהל, לכל היותר פעם אחת למשתמש בכל שלב */
  const tkR = B2.filter(tkT); B2 = B2.filter((r) => !tkT(r));
  if (tkR.some((r) => r.who !== 'm@x.co') || new Set(tkR.map((r) => r.who + '|' + r.step)).size !== tkR.length) { console.log('נכשל: קריאת רשימת tkt לא צפויה', tkR.map((r) => r.who + '|' + r.step)); fail++; }
  /* סבב 3 (17.11.2026): קבוצות התכתבות – העובד מושך את רשימת הקבוצות שהוא חבר בהן (runQuery על grp, mem ARRAY_CONTAINS ה-uid שלו). חריג צר: רק השאילתה הזו, רק עם ה-uid של המשתמש עצמו, לכל היותר פעם אחת לשלב */
  const grR = B2.filter(grT); B2 = B2.filter((r) => !grT(r));
  const grOk = (r) => { try { const q = JSON.parse(r.body).structuredQuery; const f = q.where.fieldFilter; return f.field.fieldPath === 'mem' && f.op === 'ARRAY_CONTAINS' && f.value.stringValue === r.who.split('@')[0]; } catch (e) { return false; } };
  if (grR.some((r) => !grOk(r)) || new Set(grR.map((r) => r.who + '|' + r.step)).size !== grR.length) { console.log('נכשל: שאילתת grp לא צפויה', grR.map((r) => r.who + '|' + r.step + '|' + r.body)); fail++; }
  /* חוסרים (18.11.2026, שלב 1): משבצת "חוסרים" (במסך ה-+ ובבית של העובד) סופרת את הפריטים הפתוחים – runQuery על hsr, where st == 'open'.
     חריג צר: רק השאילתה הזו בדיוק, לכל היותר פעם אחת למשתמש בכל שלב לכל סטטוס (open, ואחרי אישור חוסרים 27.11.2026 גם pend, limit 500). אם תיכנס ל-main – מסננים גם שם */
  const hsT = (r) => { try { return r.method === 'POST' && /:runQuery$/.test(new URL(r.url).pathname) && JSON.parse(r.body).structuredQuery.from[0].collectionId === 'hsr'; } catch (e) { return false; } };
  for (let i = A.length - 1; i >= 0; i--) if (hsT(A[i])) A.splice(i, 1);
  const hsR = B2.filter(hsT); B2 = B2.filter((r) => !hsT(r));
  const hsOk = (r) => { try { const q = JSON.parse(r.body).structuredQuery, f = q.where.fieldFilter; return f.field.fieldPath === 'st' && f.op === 'EQUAL' && ((f.value.stringValue === 'open' && q.limit <= 1500) || (f.value.stringValue === 'pend' && q.limit <= 500)) && !q.select; } catch (e) { return false; } };
  if (hsR.some((r) => !hsOk(r)) || new Set(hsR.map((r) => r.who + '|' + r.step + '|' + JSON.parse(r.body).structuredQuery.where.fieldFilter.value.stringValue)).size !== hsR.length) { console.log('נכשל: שאילתת hsr לא צפויה', hsR.map((r) => r.who + '|' + r.step + '|' + r.body)); fail++; }
  console.log(`חוסרים – שאילתות hsr (מונה המשבצת): ענף ${hsR.length}`);
  /* דף אכיל מהמייל (28.11.2026, edb-mail.js): מנהל ועובד עם edb מושכים ברקע את "תיבת דף אכיל" (מונה על האריח, חלון בתחנה) – runQuery על edbm, where st == 'new', limit 50.
     חריג צר: רק השאילתה הזו בדיוק, לכל היותר 3 פעמים למשתמש בכל שלב (רענון כל 90 שניות). אם תיכנס ל-main – מסננים גם שם */
  const emT = (r) => { try { return r.method === 'POST' && /:runQuery$/.test(new URL(r.url).pathname) && JSON.parse(r.body).structuredQuery.from[0].collectionId === 'edbm'; } catch (e) { return false; } };
  for (let i = A.length - 1; i >= 0; i--) if (emT(A[i])) A.splice(i, 1);
  const emR = B2.filter(emT); B2 = B2.filter((r) => !emT(r));
  const emOk = (r) => { try { const q = JSON.parse(r.body).structuredQuery, f = q.where.fieldFilter; return f.field.fieldPath === 'st' && f.op === 'EQUAL' && f.value.stringValue === 'new' && q.limit <= 50 && !q.select; } catch (e) { return false; } };
  const emN = {}; emR.forEach((r) => { const k = r.who + '|' + r.step; emN[k] = (emN[k] || 0) + 1; });
  if (emR.some((r) => !emOk(r)) || Object.values(emN).some((v) => v > 3)) { console.log('נכשל: שאילתת edbm לא צפויה', emR.map((r) => r.who + '|' + r.step + '|' + r.body)); fail++; }
  console.log(`דף אכיל מהמייל – שאילתות edbm (מונה ותחנה): ענף ${emR.length}`);
  console.log(`main: ${A0.length} בקשות (${A.length} בלי זיהוי); ענף: ${B.length} (מתוכן ${idn.length} קריאות זיהוי חדשות: ${[...new Set(idn.map((r) => new URL(r.url).pathname.split('/documents/')[1].replace(/\/[^/]+$/, '/{x}')))].join(', ')})`);
  if (idn.some((r) => r.method !== 'GET')) { console.log('נכשל: קריאת זיהוי שאינה GET'); fail++; }
  /* הגעה מיידית (feature/inbox-live, 11.11.2026): אצל מנהל, inbox (status==new) ו-mq (st==new) נמשכים גם 3 שניות אחרי הפתיחה, כל 20 שניות ובחזרה לאפליקציה,
     כך שמספרן ומיקומן ברצף תלויים בזמן. חריג צר ומכוון: רק שתי השאילתות האלה (runQuery, POST, אותו גוף בדיוק) מוצאות משני הצדדים לפני ההשוואה,
     והענף חייב לכלול לפחות כמה שיש ב-main מכל אחת. כל שאר הבקשות – אותו סדר ואותו גוף כמו קודם */
  const lvQ = { inb: '{"structuredQuery":{"from":[{"collectionId":"inbox"}],"where":{"fieldFilter":{"field":{"fieldPath":"status"},"op":"EQUAL","value":{"stringValue":"new"}}},"limit":300}}',
    mq: '{"structuredQuery":{"from":[{"collectionId":"mq"}],"select":{"fields":[{"fieldPath":"uid"},{"fieldPath":"by"},{"fieldPath":"t"},{"fieldPath":"st"},{"fieldPath":"k"},{"fieldPath":"np"},{"fieldPath":"stAt"}]},"where":{"fieldFilter":{"field":{"fieldPath":"st"},"op":"EQUAL","value":{"stringValue":"new"}}},"limit":200}}' };
  const lvK = (r) => (r.method === 'POST' && /:runQuery$/.test(new URL(r.url).pathname) ? Object.keys(lvQ).find((k) => lvQ[k] === r.body) : undefined);
  for (const k of Object.keys(lvQ)) { const na = A.filter((r) => lvK(r) === k).length, nb = B2.filter((r) => lvK(r) === k).length; console.log(`הגעה מיידית – שאילתת ${k}: main ${na}, ענף ${nb}`); if (nb < na) { console.log('נכשל: בענף פחות שאילתות ' + k + ' מאשר ב-main'); fail++; } }
  for (const L of [A, B2]) for (let i = L.length - 1; i >= 0; i--) if (lvK(L[i])) L.splice(i, 1);
  /* משימות פרטיות, בקשות למנהל (feature/recurring-private-requests, 12.11.2026): שאילתות runQuery חדשות על האוספים rq ו-ptk (בקשות עובד/מנהל, משימות פרטיות, נמשכות עם tkLoad ו-inbTick).
     חריג צר ומכוון: רק POST :runQuery שהאוסף שלו rq או ptk, רק בענף (ב-main אין אוספים כאלה). כל שאר הבקשות – אותו סדר ואותו גוף */
  const rpQ = (r) => { try { return r.method === 'POST' && /:runQuery$/.test(new URL(r.url).pathname) && ['rq', 'ptk'].includes(JSON.parse(r.body).structuredQuery.from[0].collectionId); } catch (e) { return false; } };
  /* 12.11 (אחרי המיזוג של #37 ל-main): השאילתות האלה קיימות עכשיו גם ב-main – מוציאים אותן משני הצדדים (מספרן תלוי בזמן) */
  let rpN = 0, rpA = 0; for (let i = B2.length - 1; i >= 0; i--) if (rpQ(B2[i])) { rpN++; B2.splice(i, 1); }
  for (let i = A.length - 1; i >= 0; i--) if (rpQ(A[i])) { rpA++; A.splice(i, 1); }
  console.log(`בקשות/פרטיות – שאילתות על rq ו-ptk: main ${rpA}, ענף ${rpN}`);
  /* תלוי בזמן (14.11.2026, נקודת שמירה 1 של store3d): שאילתת site_income_daily (נשלחת רק אם המנהל כבר מזוהה ברגע הקריאה) ושאילתת fb (מיקומה ברצף משתנה
     לפי תזמון המשיכות ברקע) מופיעות או חסרות, ובסדר שונה, גם בין שתי ריצות של main מול main (הוכח בהרצה כפולה). חריג צר: רק POST :runQuery על שני האוספים האלה,
     מוצאים משני הצדדים (הספירה מודפסת). כל שאר הבקשות – אותו סדר ואותו גוף כמו קודם */
  const tdQ = (r) => { try { return r.method === 'POST' && /:runQuery$/.test(new URL(r.url).pathname) && ['site_income_daily', 'fb'].includes(JSON.parse(r.body).structuredQuery.from[0].collectionId); } catch (e) { return false; } };
  let tdA = 0, tdB = 0; for (let i = B2.length - 1; i >= 0; i--) if (tdQ(B2[i])) { tdB++; B2.splice(i, 1); }
  for (let i = A.length - 1; i >= 0; i--) if (tdQ(A[i])) { tdA++; A.splice(i, 1); }
  console.log(`תלוי בזמן – שאילתות על site_income_daily ו-fb: main ${tdA}, ענף ${tdB}`);
  /* מכשיר אחד (16.11.2026): קריאות devClaim (בכניסה, בפתיחה, בחזרה לאפליקציה) – רק בענף, ומיקומן תלוי בזמן. חריג צר: רק POST לפונקציה devClaim, מוצאות משני הצדדים (הספירה מודפסת) */
  const dcQ = (r) => r.method === 'POST' && /\/devClaim$/.test(new URL(r.url).pathname);
  let dcA = 0, dcB = 0; for (let i = B2.length - 1; i >= 0; i--) if (dcQ(B2[i])) { dcB++; B2.splice(i, 1); }
  for (let i = A.length - 1; i >= 0; i--) if (dcQ(A[i])) { dcA++; A.splice(i, 1); }
  console.log(`מכשיר אחד – קריאות devClaim: main ${dcA}, ענף ${dcB}`);
  /* מטמון מכשיר (B2b, 24.11.2026): לפני שאילתת "הפקדות שלא אושרו" (dpLoad – runQuery על cashout עם dep == '1' ו-dp == '') האפליקציה מחכה לקריאה מהמכשיר (DC.swait),
     ולכן השאילתה זזה מאוחר יותר ברצף של שלב הכניסה – אותה בקשה בדיוק, רק בסדר אחר. חריג צר: רק השאילתה הזו (גוף זהה ל-main), מוצאת משני הצדדים,
     ולכל משתמש ושלב – אותו מספר בדיוק בענף וב-main. כל שאר הבקשות – אותו סדר ואותו גוף כמו קודם */
  const dpQ = (r) => { try { const q = JSON.parse(r.body).structuredQuery; return r.method === 'POST' && /:runQuery$/.test(new URL(r.url).pathname) && q.from[0].collectionId === 'cashout' && !!(q.where && q.where.compositeFilter); } catch (e) { return false; } };
  const dpK = (L) => L.filter(dpQ).map((r) => key(r)).sort().join('\n');
  if (dpK(A) !== dpK(B2)) { console.log('נכשל: שאילתות הפקדות (cashout, dep/dp) שונות בין main לענף'); fail++; }
  const dpN = A.filter(dpQ).length; for (const L of [A, B2]) for (let i = L.length - 1; i >= 0; i--) if (dpQ(L[i])) L.splice(i, 1);
  console.log(`הפקדות שלא אושרו – שאילתות cashout (dep/dp): ${dpN} בכל צד`);
  /* סנכרון כספית A1 (17.11.2026): המוצרים נטענים בעמודים (orderBy __name__, startAt בעמוד הבא). חריג צר: רק runQuery על prod –
     עמוד ראשון (בלי startAt) שאחרי הסרת orderBy זהה בדיוק לגוף של main מנורמל לגוף של main; עמודי המשך (startAt) – רק בענף, מוצאים */
  const pdQ = (r) => { try { const q = JSON.parse(r.body).structuredQuery; return r.method === 'POST' && /:runQuery$/.test(new URL(r.url).pathname) && q.from[0].collectionId === 'prod' ? q : null; } catch (e) { return null; } };
  let pdN = 0; for (let i = B2.length - 1; i >= 0; i--) { const q = pdQ(B2[i]); if (q && q.startAt) { pdN++; B2.splice(i, 1); } }
  A.forEach((r, i) => { const b = B2[i], qb = b && pdQ(b); if (!qb || !pdQ(r) || r.url !== b.url) return; const o = JSON.parse(b.body); delete o.structuredQuery.orderBy;
    const nb = JSON.stringify({ structuredQuery: { from: o.structuredQuery.from, limit: o.structuredQuery.limit } }); if (nb === r.body) b.body = nb; });
  console.log(`כספית – עמודי המשך של prod: ענף ${pdN}`);
  /* כרטיס "דורש טיפול" בבית המנהל (שדרוג משימות, 22.11.2026): בכניסה המנהל טוען את המשימות (tkLoad → runQuery על tasks), לכל היותר פעם ב-3 דקות.
     חריג צר: שאילתות tasks (runQuery עם select) מוצאות משני הצדדים; לכל משתמש ושלב – בענף לכל היותר אחת יותר מ-main, והתוספת רק אצל מנהל;
     כל שאילתה בענף זהה לשאילתה של main אחרי נרמול השדות (tkNorm), אם יש ל-main שאילתה כזו */
  const tqT = (r) => r.method === 'POST' && /:runQuery$/.test(new URL(r.url).pathname) && !!tkSel(r);
  const tqA = A.filter(tqT), tqB = B2.filter(tqT);
  for (const L of [A, B2]) for (let i = L.length - 1; i >= 0; i--) if (tqT(L[i])) L.splice(i, 1);
  const tqC = {}; for (const r of tqA) tqC[r.who + '|' + r.step] = (tqC[r.who + '|' + r.step] || 0) - 1; for (const r of tqB) tqC[r.who + '|' + r.step] = (tqC[r.who + '|' + r.step] || 0) + 1;
  const tqBad = Object.entries(tqC).filter(([k, d]) => d < 0 || d > 1 || (d === 1 && !k.startsWith('m@x.co|')));
  if (tqBad.length) { console.log('נכשל: מספר שאילתות tasks לא צפוי (ענף פחות main)', tqBad); fail++; }
  /* מנהל ב-main לא שולח שאילתת tasks בתרחיש (רק העובד, עם where) – לכן משווים גם בלי where: אותם שדות (ועוד), אותה כתובת ואותו limit */
  const noW = (r) => { const o = JSON.parse(r.body); delete o.structuredQuery.where; return Object.assign({}, r, { body: JSON.stringify(o) }); };
  const tqEq = (a, b) => { const x = Object.assign({}, b); tkNorm(a, x); return x.url === a.url && x.body === a.body; };
  if (tqA.length) for (const b of tqB) { if (!tqA.some((a) => tqEq(a, b) || tqEq(noW(a), noW(b)))) { console.log('נכשל: שאילתת tasks בענף שאין כמוה ב-main', b.who, b.step, b.body.slice(0, 300)); fail++; break; } }
  console.log(`משימות – שאילתות tasks: main ${tqA.length}, ענף ${tqB.length}`);
  A.forEach((r, i) => tkNorm(r, B2[i]));
  const seqEq = A.length === B2.length && A.every((r, i) => key(r) === key(B2[i]));
  console.log('אותו סדר, אותה שיטה, אותה כתובת ואותו גוף (בלי קריאות הזיהוי):', seqEq ? 'כן' : 'לא');
  if (!seqEq) { fail++; const n = Math.max(A.length, B2.length); for (let i = 0; i < n; i++) if (!A[i] || !B2[i] || key(A[i]) !== key(B2[i])) { console.log('הבדל ראשון', i, '\n main  :', A[i] && key(A[i]).slice(0, 400), '\n branch:', B2[i] && key(B2[i]).slice(0, 400)); break; } }
} else {
  const D = load(a); const R = D.requests;
  const bizOf = (who) => (/acme|^.a@/.test(who) ? 'acme' : 'beta');
  let n = 0;
  for (const r of R) {
    const u = new URL(r.url); const biz = bizOf(r.who); let ok = true; let why = '';
    if (u.port === '8080') {
      n++;
      const p = decodeURIComponent(u.pathname); const i = p.indexOf(DOCS); const rest = p.slice(i + DOCS.length);
      if (rest === ':commit' || rest === ':batchGet') {
        const names = JSON.stringify(JSON.parse(r.body)).match(/projects\/[^"]*?\/documents\/[^"]*/g) || [];
        ok = names.length > 0 && names.every((x) => x.includes(`/documents/b/${biz}/`)); why = 'שם מסמך בגוף מחוץ לעסק';
      } else if (ident(r)) {
        ok = rest === `/b/${biz}` || /^\/(users|superadmins)\/[^/]+$/.test(rest); why = 'קריאת זיהוי לא צפויה';
      } else { ok = rest.startsWith(`/b/${biz}/`) || rest === `/b/${biz}:runQuery`; why = 'נתיב מחוץ ל-b/' + biz; }
    } else if (u.port === '9199') {
      const pre = u.searchParams.get('prefix') || decodeURIComponent(u.pathname.split('/o/')[1] || '');
      ok = pre.startsWith(`b/${biz}/`) || pre.startsWith('app_releases/'); why = 'Storage מחוץ לעסק';
    }
    if (!ok) { fail++; console.log('נכשל:', why, '|', r.who, r.step, r.method, r.url, r.body.slice(0, 200)); }
  }
  console.log(`מצב b: נבדקו ${n} בקשות Firestore ו-${R.filter((r) => new URL(r.url).port === '9199').length} בקשות Storage, בשני עסקים. חריגות: ${fail}`);
  console.log('נתיב הגיבוי:', JSON.stringify(D.abkDir));
}
console.log(fail ? 'תוצאה: נכשל' : 'תוצאה: עבר'); process.exit(fail ? 1 : 0);
