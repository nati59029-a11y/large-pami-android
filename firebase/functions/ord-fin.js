'use strict';
// 30.11.2026 (משימה 2026-11-30_תהליך-הזמנה-לקוח-עסקי): תהליך הזמנה ללקוח עסקי (cust.wholesale; מ-1.12.2026 גם בתשלום מיידי – חשבונית מס, התשלום נרשם מכרטיס הלקוח).
//   "טופל" בסוף הליקוט: תצוגה מקדימה של חשבונית המס (orderInvPv – בלי מספר ובלי כתיבה), ורק אחרי "אשר והפק" (orderPickFin):
//   חשבונית מס על מה שנשאר בהזמנה אחרי הליקוט (מוצר חסר – כבר הוסר מההזמנה), שליחה ללקוח בערוץ שבכרטיס שלו, והזמנה במצב out ("ממתין למשלוח").
//   "הגיע" (orderArrived): out → done. מנהל, או עובד עם המתג dlv ("שליח – מסמן הגיע", כבוי כברירת מחדל). dlvList – רשימת המשלוחים לשליח.
//
// נתונים (תוספות בלבד, בלי מיגרציה; הזמנה ישנה / לקוח פרטי / לקוח מיידי – בלי שינוי):
//   ord/{id}.pkf = { at, by, miss, w:true } – "טופל": החשבונית הופקה בסוף הליקוט (miss = מספר המוצרים שחסרו). status:'out' + pkf = "ממתין למשלוח" (w – לסינון ב-dlvList). עריכה בתצוגה מעדכנת גם את פריטי ההזמנה, הסכומים והמלאי.
//   ord/{id}.dlv = { at, by } – "הגיע" (orderArrived).
//   ord/{id}.inv – כמו בשלב 4 (lib/ar-doc.js). הזמנה עם inv לא מקבלת חשבונית נוספת (גם לא כשהסטטוס משתנה אחר כך).
// עריכה בתצוגה המקדימה: lines [{ n, q, p, k? } | { pid, q, p? }] (k = מיקום השורה המקורית – שומר את המוצר ואת סניף המקור לזיכוי), disc (אחוז, מנהל).
//   מנהל – הכול; עובד – כמות (גם הגדלה) ומוצר מהקטלוג במחיר שהשרת קובע (החלטה 5, 1.12.2026). הפריטים נבדקים כמו ב-updateOrder (itemsOf):
//   מחיר ללקוח, מינימום ועלות לעובד, קרטונים שלמים, סניף מקור, לקוח חסום.
//   החשבונית שמופקת = בדיוק מה שאושר: התצוגה מחזירה sig (חתימה על כל המסמך וגרסת ההזמנה), וההפקה מחשבת אותה מחדש
//   בתוך הטרנזקציה. שונה (ההזמנה השתנתה, השורות שנשלחו שונות) → pv-stale, בלי הפקה.

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const logger = require('firebase-functions/logger');
const { defineSecret } = require('firebase-functions/params');
const T = require('./lib/tenant');
const { inputObject, requireStaff, hasPerm } = require('./lib/roles');
const AC = require('./lib/ar-calc');
const ARD = require('./lib/ar-doc');
const C = require('./orders')._core;

const AR_SEC = [defineSecret('WA_ACCESS_TOKEN'), require('./lib/wa-tok').WA_TOK_KEY].concat(require('./lib/ar-send').MAIL_SECRETS); // כמו ב-orders.js
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const MAX_LINES = 50;
const DLV_MAX = 200;

// לקוח עסקי (סיטונאי) – בשוטף וגם מיידי (החלטת בעל העסק 1.12.2026) – רק לו התהליך החדש. לקוח פרטי – כמו קודם
const bizTerms = (c) => !!(c && c.wholesale === true);

// מצב הליקוט: חייב להיות סימון לכל מוצר, ופריטי ההזמנה = מה שסומן "יש" (+ מוצר חלופי). מחזיר את המוצרים שחסרו (להודעה ללקוח)
const keyOf = (it) => (it && it.pid ? 'p:' + it.pid : 'n:' + String((it && it.n) || ''));
function pickState(d) {
  const pk = d.pk && typeof d.pk === 'object' ? d.pk : null;
  if (!pk || !Array.isArray(pk.l) || !pk.l.length || !pk.sum || !Array.isArray(pk.sum.it)) throw C.pre('no-pick', 'קודם מסמנים לכל מוצר אם יש במלאי (טיפול בהזמנה)');
  if (pk.st === 'chg' && pk.l.some((x) => x.act === 'rep')) throw C.pre('pick-chg', 'יש מוצר חלופי שהלקוח עוד לא אישר. קודם "הלקוח אישר את השינויים"');
  const exp = [], miss = [];
  for (const x of pk.l) {
    const b = pk.sum.it[x.i] || {};
    if (x.ok) exp.push(keyOf(b));
    else if (x.act === 'rep' && x.rep && x.rep.pid) exp.push('p:' + x.rep.pid);
    else if (x.act === 'part' && isNum(x.have)) { exp.push(keyOf(b)); miss.push({ n: String(b.n || '').slice(0, 80), qty: Math.round(((isNum(b.qty) ? b.qty : 0) - x.have) * 1000) / 1000 }); } // 17.12.2026: יש חלק – השורה נשארת, השאר חסר
    else miss.push({ n: String(b.n || '').slice(0, 80), qty: isNum(b.qty) ? b.qty : 0 });
  }
  const have = (Array.isArray(d.items) ? d.items : []).map(keyOf);
  if (!have.length || JSON.stringify(exp.sort()) !== JSON.stringify(have.sort())) throw C.pre('pick-items', 'פריטי ההזמנה לא תואמים לסימוני המלאי. סמנו מלאי מחדש');
  // 17.12.2026: "יש חלק" – השורה בהזמנה חייבת להיות בכמות שיש (אם העדכון נכשל – לא מפיקים חשבונית על הכמות המקורית)
  for (const x of pk.l) { if (x.act !== 'part' || !isNum(x.have)) continue; const b = pk.sum.it[x.i] || {}; if (!(d.items || []).some((it) => keyOf(it) === keyOf(b) && Math.abs(it.qty - x.have) < 0.0005)) throw C.pre('pick-items', `"${String(b.n || '')}": הכמות בהזמנה לא תואמת ל"יש חלק". תקנו בעריכה או סמנו מלאי מחדש`); }
  return miss;
}

// שורות שנערכו בתצוגה המקדימה. k = מיקום השורה המקורית (ARD.ordLines) – המוצר וסניף המקור עוברים ממנה (לא מהקלט). כמות 0 = השורה יורדת.
// מנהל: הכול (כמות, מחיר, תיאור, שורה חדשה). עובד (החלטות בעל העסק 30.11 ו-1.12.2026): כמות של שורת מוצר מקורית (גם הגדלה), ומוצר חדש מהקטלוג
// ({ pid, q } – השם והמחיר מהשרת, plan → itemsOf, כמו updateOrder). מחיר, תיאור, שורה חופשית והנחה – מנהל בלבד.
// תיקון סבב 1 (ליקוי 1): עובד שולח את כל השורות המקוריות; שורת התאמה/הנחה (מחיר 0 ומטה, או שורה שאינה פריט בהזמנה – k ≥ nIt) נעולה לו (אותה כמות).
// מחיר כל שורה של עובד = המחיר שהשרת קבע: שורה מקורית – המחיר בהזמנה (נקבע בשרת ביצירה); מוצר חדש – מחיר הלקוח מהתמחור הקיים.
function finLines(v, orig, isMgr, nIt) {
  if (!Array.isArray(v) || !v.length || v.length > MAX_LINES) throw C.bad('bad-lines', `שורות: 1 עד ${MAX_LINES}`);
  const used = new Set();
  const out = v.map((x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw C.bad('bad-lines', 'שורה לא תקינה');
    C.onlyKeys(x, ['n', 'q', 'p', 'k', 'pid'], 'שורה');
    if (!isNum(x.q) || x.q < 0 || x.q > 100000 || Math.abs(x.q * 1000 - Math.round(x.q * 1000)) > 1e-6) throw C.bad('bad-lines', 'כמות: מספר לא שלילי, עד 3 ספרות אחרי הנקודה');
    const q = Math.round(x.q * 1000) / 1000;
    const pIn = x.p === undefined || x.p === null ? null : x.p;
    if (pIn !== null && (!isNum(pIn) || Math.abs(pIn) > 1000000 || Math.abs(pIn * 100 - Math.round(pIn * 100)) > 1e-6)) throw C.bad('bad-lines', 'מחיר: עד שתי ספרות אחרי הנקודה, ועד ₪1,000,000');
    const p = pIn === null ? null : Math.round(pIn * 100) / 100;
    // מוצר חדש מהקטלוג (עובד ומנהל): השם והמחיר נקבעים בשרת; מנהל רשאי לשלוח מחיר אחר
    if (x.pid !== undefined) {
      if (x.k !== undefined && x.k !== null) throw C.bad('bad-lines', 'שורה לא תקינה');
      if (x.n !== undefined && !isMgr) throw C.deny('manager-only', 'תיאור – מנהל בלבד');
      return { nw: true, pid: C.idOf(x.pid, 'מוצר'), q, p: isMgr ? p : null, pIn: p, n: '', u: '' };
    }
    if (p === null) throw C.bad('bad-lines', 'מחיר חסר');
    let o = null;
    if (x.k !== undefined && x.k !== null) {
      if (!Number.isInteger(x.k) || x.k < 0 || x.k >= orig.length || used.has(x.k)) throw C.bad('bad-lines', 'שורה מקורית לא תקינה');
      used.add(x.k);
      o = orig[x.k];
    }
    if (!isMgr && (!o || x.n !== o.n || Math.round(p * 100) !== Math.round(Number(o.p) * 100))) throw C.deny('manager-only', 'עובד משנה רק כמות ומוסיף מוצרים מהקטלוג. מחיר, תיאור ושורה חופשית – מנהל בלבד');
    if (!isMgr && (x.k >= nIt || !(Number(o.p) > 0)) && q !== o.q) throw C.deny('manager-only', 'שורת התאמה או הנחה – רק מנהל משנה אותה');
    // תיאור שלא השתנה – כמו בהזמנה (בלי בדיקת הטקסט מחדש); תיאור חדש / שורה חדשה – נבדק (אורך, בלי מספר כרטיס)
    const n = o && x.n === o.n ? o.n : C.txt(x.n, 120, 'bad-lines', 'תיאור השורה', true);
    const l = { n, q, p, u: '' };
    if (o) {
      if (o.pid) l.pid = o.pid;
      if (o.fr) l.fr = o.fr;
      if (o.u && o.q === q) l.u = o.u;
      if (o.dk && Math.round(p * 100) === Math.round(Number(o.p) * 100)) Object.assign(l, ARD.discOf(o)); // 16.12.2026: אותו מחיר – תצוגת ההנחה נשארת
    }
    return l;
  });
  if (!isMgr && used.size !== orig.length) throw C.deny('manager-only', 'עובד שולח את כל שורות החשבונית (כמות 0 = להוריד)');
  out.forEach((l, i) => { l.k = v[i].k; }); // מיפוי לפריטי ההזמנה (orderPickFin) – נמחק לפני ההפקה
  const kept = out.filter((l) => l.q > 0);
  if (!kept.length) throw C.bad('bad-lines', 'לא נשארו שורות בחשבונית. לביטול ההזמנה – "ביטול הזמנה"');
  return kept;
}
// סבב 3 (תיקון בודק): פריטי ההזמנה אחרי העריכה – באותה דרך בדיוק כמו updateOrder (orders.js): resolveItems (שם, סניף מקור לפי ordcfg/main.src),
// priceCtx עם vm ו-vr של ההזמנה, priceRun (מחיר ללקוח למוצר חדש; לעובד – מינימום ועלות, staffOk), snapCosts (עלות ביום ההזמנה), cartons (קרטונים שלמים
// ללקוח סיטונאי; ct מחושב מחדש לפי הכמות). שורת התאמה (k ≥ nIt) – לא פריט. מחזיר את הפריטים ואת שורות החשבונית (באותו סדר של הקלט)
async function itemsOf(tx, db, w, d, raw, nIt) {
  const isMgr = w.role === 'manager';
  const old = Array.isArray(d.items) ? d.items : [];
  const br = d.br || C.NB;
  const R = [], at = [], src0 = []; // src0 = סניף המקור של פריט קיים (נשמר). R = קלט לפריטים (כמו updateOrder), at[i] = מיקום ב-R של השורה i (או -1 לשורת התאמה)
  for (const l of raw) {
    if (Number.isInteger(l.k) && l.k >= nIt) { at.push(-1); continue; }
    const o = Number.isInteger(l.k) ? old[l.k] : null;
    let x;
    if (l.nw) x = Object.assign({ pid: l.pid, qty: l.q }, l.p !== null ? { price: l.p } : {});
    else if (o && o.pid) x = Object.assign({ pid: o.pid, qty: l.q, price: l.p }, o.from ? { from: o.from } : {}, o.nc === true ? { nc: true } : {});
    else x = Object.assign({ n: l.n, qty: l.q, price: l.p }, o && typeof o.c === 'number' ? { c: o.c } : {}, o && o.lb ? { lb: o.lb } : {}, o && o.sup ? { sup: o.sup } : {});
    if (o && o.dk && !l.nw && Math.round(Number(l.p) * 100) === Math.round(Number(o.price) * 100)) Object.assign(x, ARD.discOf(o)); // 16.12.2026: אותו מחיר – תצוגת ההנחה וספק נשמרים
    at.push(R.length); R.push(x); src0.push(o && o.pid ? (o.from || '') : null);
  }
  const pids = R.filter((x) => x.pid).map((x) => x.pid);
  const [cm] = await tx.getAll(db.doc('ordcfg/main'));
  const prods = await C.loadProds(tx, db, pids.concat(old.filter((x) => x && x.pid).map((x) => x.pid)));
  for (const x of R) {
    if (!x.pid) continue;
    const pr = prods.get(x.pid);
    if (!pr) throw new HttpsError('not-found', 'מוצר לא נמצא', { reason: 'no-prod' });
    if (pr.get('on') === false && !old.some((y) => y && y.pid === x.pid)) throw C.pre('prod-off', `המוצר "${String(pr.get('name') || '')}" לא זמין`);
  }
  const pd = C.plain(prods);
  // 21.12.2026 (קרטון כברירת מחדל): מוצר חדש / שורה מלפני השינוי (בלי ct) בכמות שאינה קרטונים שלמים = "ללא קרטון". שורת קרטונים קיימת – נשארת בקרטונים שלמים
  raw.forEach((l, i) => {
    const x = at[i] >= 0 ? R[at[i]] : null, ct = x && x.pid ? C.ctOf(pd.get(x.pid)) : 0;
    if (ct && !Number.isInteger(x.qty / ct) && (l.nw || !(old[l.k] && old[l.k].ct))) x.nc = true;
  });
  const costs = await C.loadCosts(tx, db, pids);
  const deals = await C.loadDeals(tx, db, pids.concat(old.filter((x) => x && x.pid).map((x) => x.pid))); // 15.12.2026: מאגר המבצעים
  const pc = await C.priceCtx(tx, db, typeof d.custId === 'string' && C.ID_RE.test(d.custId) ? d.custId : '', pids, cm);
  if (d.vm === 'ex' || d.vm === 'inc') pc.vm = d.vm; // כמו updateOrder: אופן המחירים ואחוז המע"מ של ההזמנה
  if (isNum(d.vr)) pc.vat = d.vr;
  if (pc.blk && !isMgr) throw C.deny('cust-blocked', 'הלקוח חסום. רק מנהל יכול לשנות לו הזמנה');
  const src = cm.exists && cm.get('src') && typeof cm.get('src') === 'object' ? cm.get('src')[br] : null;
  const { items } = C.resolveItems(w, br, R, pd, src);
  items.forEach((it, i) => { if (src0[i] === null) return; if (src0[i]) it.from = src0[i]; else delete it.from; }); // פריט קיים – אותו סניף מקור (כמו בהזמנה); מוצר חדש – לפי ordcfg/main.src
  C.priceRun(w, items, R, pc, pd, br, costs, new Set(old.filter((x) => x && x.pid).map((x) => x.pid + '|' + x.price + '|' + x.qty)), false, old);
  C.snapCosts(items, costs, old);
  const dlu = C.dealMove(items, old, deals);
  items.forEach((it) => { delete it.ct; });
  C.cartons(items, pd, d.vm !== 'inc', old, d.cell, d.cell); // התהליך – ללקוח סיטונאי בלבד
  C.discFix(items);
  const lines = raw.map((l, i) => {
    if (at[i] < 0) return { n: l.n, q: l.q, p: l.p, u: l.u || '' };
    const it = items[at[i]];
    if (l.nw && !isMgr && l.pIn !== null && Math.round(l.pIn * 100) !== Math.round(it.price * 100)) throw C.deny('manager-only', 'מחיר המוצר נקבע לפי המחירון של הלקוח – שינוי מחיר מנהל בלבד');
    if (it.pid && !l.nw) it.n = l.n; // תיאור השורה (מנהל רשאי לשנות) – זהה בהזמנה ובחשבונית
    const q = Number(it.qty), ct = Number(it.ct);
    return Object.assign({ n: String(it.n || '').slice(0, 120), q, p: Number(it.price), u: ct > 0 && Number.isInteger(q / ct) ? `${q / ct} קרטונים × ${ct}` : '' }, it.pid ? { pid: it.pid } : {}, it.from ? { fr: it.from } : {}, l.dk && Math.round(Number(l.p) * 100) === Math.round(Number(it.price) * 100) ? ARD.discOf(l) : {});
  });
  return { items, lines, dlu };
}
function discOf(v) {
  if (v === undefined) return undefined;
  if (v === null || v === 0) return 0;
  if (!isNum(v) || v < 0 || v > 100 || Math.abs(Math.round(v * 100) - v * 100) > 1e-6) throw C.bad('bad-disc', 'הנחה כללית: אחוז בין 0 ל-100');
  return v;
}
// תיקון סבב 1 (ליקוי 2): החתימה על כל המסמך שיופק (כל השדות של המסמך: לקוח, תנאים, מועד, תאריך, סוג עוסק, הקצאה, סניף, שורות, הנחה, מע"מ, סכומים, הערה) + גרסת ההזמנה.
// כל שינוי (כרטיס הלקוח, תאריך אחרי חצות, סדרת המספור) → pv-stale. stable = מפתחות ממוינים בכל רמה
const stable = (v) => (Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => { o[k] = stable(v[k]); return o; }, {}) : v);
const docOf = (B, body) => Object.assign({ t: 'inv', d: B.d, bt: B.bt, ser: B.ser, draft: B.ser !== 'O' }, body);
const sigOf = (d, B, body) => crypto.createHash('sha256').update(JSON.stringify([d.upd || 0, stable(docOf(B, body))])).digest('hex').slice(0, 20);

// התכנון המשותף לתצוגה ולהפקה – קריאות בלבד (בתוך טרנזקציה). edit = שורות/הנחה מהמנהל (או null)
async function plan(tx, db, w, s, edit) {
  const d = s.data();
  if (d.status === 'cancel') throw C.pre('locked', 'ההזמנה בוטלה');
  C.siteNo(d); // 8.12.2026 (א6): הזמנה מהאתר – החשבונית מהאתר
  if (d.status !== 'work' || d.shp) throw C.pre('bad-status', 'אפשר לסיים טיפול רק בהזמנה במצב "בטיפול"');
  if (!d.vm) throw C.pre('no-vm', 'הזמנה ישנה – בלי חשבונית בסוף הליקוט');
  const B = new ARD.Book(tx, db, w);
  await B.init();
  if (!B.on) throw C.pre('ar-off', 'מסמכים ללקוח כבויים. מנהל מפעיל אותם בהגדרות ההזמנות');
  const cid = typeof d.custId === 'string' && C.ID_RE.test(d.custId) ? d.custId : '';
  const c = cid ? await B.needCust(cid) : null;
  if (!c || !c.data || !bizTerms(c.data)) throw C.pre('not-biz', 'חשבונית בסוף הליקוט – רק ללקוח עסקי');
  const miss = pickState(d);
  await B.needSeq('inv');
  let body;
  if (!edit) {
    const ob = ARD.ordBody(B, d, s.id, c, 'inv');
    if (ob.err) throw C.pre(ob.err, 'סכום ההזמנה לא תואם. פנו למנהל');
    body = ob.body;
  } else {
    const orig = ARD.ordLines(d);
    const isMgr = w.role === 'manager';
    const nIt = Array.isArray(d.items) ? d.items.length : 0;
    const raw = edit.lines ? finLines(edit.lines, orig, isMgr, nIt) : orig.map((l, k) => Object.assign({}, l, { k }));
    const kmap = raw.map((l) => l.k);
    const io = await itemsOf(tx, db, w, d, raw, nIt);
    const lines = io.lines;
    edit.items = io.items; edit.dlu = io.dlu;
    const vm = d.vm === 'ex' ? 'ex' : 'inc';
    const rate = B.rateOf(d.vr);
    const disc0 = isNum(d.disc) && d.disc > 0 ? d.disc : 0;
    const disc = edit.disc !== undefined ? edit.disc : disc0;
    const sm = AC.docSums(lines, vm, rate, disc);
    if (!(sm.gross > 0) || sm.gross > 100000000) throw C.bad('bad-amt', 'סכום החשבונית: גדול מ-0 ועד ₪1,000,000');
    edit.kmap = kmap; edit.nIt = nIt;
    const terms = AC.termsOfCust(c.data);
    body = { cust: c.id, custSnap: ARD.custSnap(c.data, d.cust), lines, vm, rate, net: sm.net, vat: sm.vat, gross: sm.gross, ord: [s.id], br: d.br || C.NB, terms: AC.termsTxt(terms), due: ARD.dueFor(terms, B.d) };
    if (disc) body.disc = disc;
    if (ARD.needAlloc(B, c.data, sm.net)) body.alq = true;
  }
  if (miss.length) body.note = missTxt(miss).slice(0, 500); // מופיע בחשבונית עצמה (וגם בתצוגה המקדימה)
  return { d, B, c, body, miss, sig: sigOf(d, B, body) };
}
// קלט העריכה: הנחה – מנהל בלבד; שורות – מנהל, או עובד שמשנה רק כמויות (נבדק ב-finLines)
function editOf(w, input) {
  if (input.lines === undefined && input.disc === undefined) return null;
  if (input.disc !== undefined && w.role !== 'manager') throw C.deny('manager-only', 'הנחה בחשבונית – מנהל בלבד');
  return { lines: input.lines === undefined ? null : input.lines, disc: discOf(input.disc) };
}
const FV = () => require('firebase-admin/firestore').FieldValue;
// פריטי ההזמנה והסכומים אחרי עריכה בתצוגה: שורה עם k של פריט – אותו פריט (מוצר, סניף מקור, עלות) עם הכמות/המחיר/התיאור מהחשבונית; כמות 0 – הפריט יורד;
// שורה חדשה (מנהל) – פריט בלי מוצר; שורת התאמה (k ≥ מספר הפריטים) – לא פריט, נכנסת לסכום. הסכומים = של החשבונית
function ordFromInv(d, body, edit) {
  const old = Array.isArray(d.items) ? d.items : [];
  const items = edit.items; // מ-itemsOf (אותם כללים כמו updateOrder)
  const sum = body.lines.reduce((a, l) => a + Math.round(l.q * l.p * 100), 0);
  const upd = { items, total: sum / 100, net: body.net / 100, vat: body.vat / 100, gross: body.gross / 100 };
  if (body.disc) upd.disc = body.disc;
  const key = (a) => JSON.stringify(a.map((x) => [x.pid || '', x.n, x.qty, x.price, x.from || '']));
  return { items, upd, stock: key(items) !== key(old) };
}
const missTxt = (miss) => (miss.length ? 'מוצרים שלא סופקו (לא חויבו): ' + miss.map((m) => `${m.n}${m.qty ? ' × ' + m.qty : ''}`).join(', ') : '');

// orderInvPv({ id, lines?, disc? }) → { b64, sig, lines, vm, rate, disc, net, vat, gross, miss, ed, draft } – בלי מספר, בלי שום כתיבה
async function orderInvPv(request) {
  const w = await C.who(request);
  const input = inputObject(request);
  C.onlyKeys(input, ['id', 'lines', 'disc']);
  const id = C.idOf(input.id, 'הזמנה');
  const edit = editOf(w, input);
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  let p = null;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    C.ordAccess(w, s.exists ? s.data() : null);
    if (s.get('inv')) throw C.pre('has-inv', 'להזמנה כבר יש חשבונית');
    p = await plan(tx, db, w, s, edit);
  });
  const AR = require('./ar')._core;
  const cfg = await AR.cfgOf(db);
  const doc = Object.assign({ t: 'inv', no: '', d: p.B.d, draft: p.B.ser !== 'O', bt: p.B.bt }, p.body);
  const buf = await AR.docRender(db, w, doc, cfg, false, true);
  return { b64: Buffer.from(buf).toString('base64'), sig: p.sig, lines: p.body.lines.map((l, i) => Object.assign({ n: l.n, q: l.q, p: l.p, u: l.u || '' }, l.pid ? { pid: l.pid } : {}, edit ? (Number.isInteger(edit.kmap[i]) ? { k: edit.kmap[i] } : {}) : { k: i })), vm: p.body.vm, rate: p.body.rate,
    disc: p.body.disc || 0, net: p.body.net, vat: p.body.vat, gross: p.body.gross, miss: p.miss, ed: !!edit, draft: doc.draft };
}

// orderPickFin({ id, sig, lines?, disc? }) – "אשר והפק": חשבונית מס, שליחה ללקוח, והזמנה ל"ממתין למשלוח". הזמנה שכבר יש לה חשבונית – dup, בלי מסמך נוסף
async function orderPickFin(request) {
  const w = await C.who(request);
  const input = inputObject(request);
  C.onlyKeys(input, ['id', 'sig', 'lines', 'disc']);
  const id = C.idOf(input.id, 'הזמנה');
  if (typeof input.sig !== 'string' || !/^[0-9a-f]{20}$/.test(input.sig)) throw C.bad('bad-sig', 'חסר אישור של התצוגה המקדימה');
  const edit = editOf(w, input);
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  let res = null, miss = [];
  await db.runTransaction(async (tx) => {
    res = null; miss = [];
    const s = await tx.get(ref);
    C.ordAccess(w, s.exists ? s.data() : null);
    const inv = s.get('inv');
    if (inv && inv.id) { res = { ok: true, dup: true, status: s.get('status'), ar: { t: inv.t, id: inv.id, no: inv.no, draft: inv.draft } }; return; }
    const p = await plan(tx, db, w, s, edit);
    if (p.sig !== input.sig) throw C.pre('pv-stale', 'החשבונית השתנתה מאז התצוגה המקדימה. פתחו את התצוגה המקדימה שוב');
    const open = await p.B.openDocs(p.c.id);
    // תיקון סבב 1 (ליקוי 4): עריכה בתצוגה – ההזמנה (פריטים וסכומים) מתעדכנת לפי החשבונית, וההפרש במלאי חוזר (כמו updateOrder), באותה טרנזקציה
    const ch = edit ? ordFromInv(p.d, p.body, edit) : null;
    // 2.12.2026 (מלאי שמור): הזמנה במודל החדש (rv) שהסחורה שלה עוד לא יצאה – "טופל" (status out) מוריד עכשיו את המלאי הפיזי ומשחרר את השמירה
    const rx = !C.stkOut(p.d);
    const prods = (ch && ch.stock) || rx ? await C.loadProds(tx, db, (p.d.items || []).concat(ch ? ch.items : []).filter((x) => x.pid).map((x) => x.pid)) : null;
    const r = p.B.issue('inv', p.body);
    p.B.offset(r, open);
    p.B.flush();
    const now = Date.now();
    const rsv = rx ? C.rsvExit(tx, db, w, p.d, id, prods, ch ? ch.items : null, []) : null;
    if (prods && !rx) { // הזמנה ישנה (או שהמלאי שלה כבר ירד) – כמו קודם: ההפרש במלאי הפיזי
      const has = (x) => !x.pid || prods.has(x.pid);
      C.applyMoves(tx, db, w, prods, C.invert(C.moves(p.d.br, (p.d.items || []).filter(has)), 'edit').concat(C.moves(p.d.br, ch.items.filter(has))), { ord: id, no: p.d.no }, []);
    }
    const nd = ch ? Object.assign({}, p.d, ch.upd) : p.d;
    tx.update(ref, Object.assign(ch ? ch.upd : {}, ch && !p.body.disc && p.d.disc ? { disc: FV().delete() } : {}, { inv: { id: r.id, no: r.d.no, t: 'inv', draft: r.d.draft }, status: 'out', pkf: { at: now, by: w.uid, miss: p.miss.length, w: true },
      'pk.st': 'ok', 'pk.fin': C.pickFin(nd), upd: now }, rsv ? { rsv } : {}));
    if (ch && edit.dlu) C.dealWrite(tx, db, edit.dlu, now); // 15.12.2026: מאגר המבצעים – ההפרש בעריכה
    if (ch && ch.stock) tx.set(C.logRef(db, id), C.logData(w, 'edit', 'עריכה בתצוגה המקדימה של החשבונית'));
    tx.set(C.logRef(db, id), C.logData(w, 'ardoc', `חשבונית מס #${r.d.no}${r.d.draft ? ' (טיוטה)' : ''}${edit ? ' · נערכה ע"י מנהל' : ''}`));
    tx.set(C.logRef(db, id), C.logData(w, 'pickfin', 'work→out' + (p.miss.length ? ' · חסרו ' + p.miss.length : '')));
    miss = p.miss;
    res = { ok: true, dup: false, status: 'out', ar: { t: 'inv', id: r.id, no: r.d.no, draft: r.d.draft, gross: r.d.gross, due: r.d.due || '' } };
  }, { maxAttempts: 50 });
  if (!res.dup) {
    // אחרי הטרנזקציה: קובץ ושליחה בערוץ שבכרטיס הלקוח (גם בלי הסימון "לשלוח חשבוניות אוטומטית" – זו השליחה שבעל העסק ביקש). כשל כאן לא מבטל את החשבונית
    try { res.ar.sent = await require('./ar')._core.afterIssue(w, res.ar.id, { force: true, note: missTxt(miss) }); } catch (e) { logger.error('ord-fin: after failed', { name: e && e.name, msg: String(e && e.message).slice(0, 200) }); res.ar.sent = []; }
    res.miss = miss;
  }
  return res;
}

// שליח: מנהל, או עובד עם המתג dlv. לא דורש הרשאת הזמנות (ord) – רואה רק את רשימת המשלוחים ומסמן "הגיע"
async function courier(request) {
  const w = await requireStaff(request, { feature: 'orders' });
  if (w.role !== 'manager' && !hasPerm(w, 'dlv')) throw C.deny('no-perm', 'אין לך הרשאה לסמן משלוחים. פנה למנהל.');
  return C.withBr(w);
}
// orderArrived({ id }) – "הגיע": רק הזמנה ב"ממתין למשלוח" (out + pkf) → done
async function orderArrived(request) {
  const w = await courier(request);
  const input = inputObject(request);
  C.onlyKeys(input, ['id']);
  const id = C.idOf(input.id, 'הזמנה');
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  let res = null;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    C.ordAccess(w, s.exists ? s.data() : null);
    const d = s.data();
    if (d.status === 'done' && d.pkf) { res = { ok: true, dup: true }; return; }
    if (d.status !== 'out' || !d.pkf) throw C.pre('bad-status', 'אפשר לסמן "הגיע" רק בהזמנה שממתינה למשלוח');
    const now = Date.now();
    tx.update(ref, { status: 'done', dlv: { at: now, by: w.uid }, upd: now });
    tx.set(C.logRef(db, id), C.logData(w, 'arrived', 'out→done'));
    res = { ok: true, dup: false };
  });
  return res;
}
// dlvList() → { L:[{ id, no, br, name, phone, addr, n, at }] } – הזמנות שממתינות למשלוח (רק מה שהשליח צריך, בלי מחירים)
async function dlvList(request) {
  const w = await courier(request);
  C.onlyKeys(inputObject(request), []);
  // תיקון סבב 1 (ליקוי 5): הסינון בשאילתה – status 'out' וגם pkf.w (נכתב ב"טופל"). שני תנאי שוויון – בלי אינדקס מורכב
  const q = await T.tdb().collection('ord').where('status', '==', 'out').where('pkf.w', '==', true).limit(DLV_MAX).get();
  const L = [];
  q.forEach((s) => {
    const d = s.data();
    if (!d.pkf || (d.br && d.br !== C.NB && w.mine && !w.mine.includes(d.br))) return;
    const k = d.cust && typeof d.cust === 'object' ? d.cust : {};
    L.push({ id: s.id, no: d.no || 0, br: d.br || C.NB, name: String(k.name || '').slice(0, 60), phone: String(k.phone || '').slice(0, 30),
      addr: String((k.ship && k.ship.addr) || k.addr || '').slice(0, 160), n: Array.isArray(d.items) ? d.items.length : 0, at: d.pkf.at || 0 });
  });
  L.sort((a, b) => a.at - b.at);
  return { L };
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`ord-fin: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
const AR_FNS = ['orderInvPv', 'orderPickFin'];
const FNS = { orderInvPv, orderPickFin, orderArrived, dlvList };
for (const [k, f] of Object.entries(FNS)) exports[k] = onCall(AR_FNS.includes(k) ? { secrets: AR_SEC, timeoutSeconds: 120, memory: '512MiB' } : {}, wrap(k, f));
Object.defineProperty(exports, '_core', { enumerable: false, value: { bizTerms, pickState, finLines, sigOf, missTxt, ordFromInv, itemsOf } });
