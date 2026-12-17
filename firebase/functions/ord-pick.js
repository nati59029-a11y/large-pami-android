'use strict';
// 14.11.2026 (משימה 2026-11-14_הזמנות-לקוח-עסקי-וחשבוניות, משוב בעל הפרויקט סעיף 6, החלטות 19–20): מסך טיפול/ליקוט.
// העובד מסמן לכל מוצר בהזמנה "יש במלאי" / "אין". "אין" → (1) להוריד, (2) מוצר דומה, (3) להזמין מספק.
// שינוי הפריטים עצמם (הורדה/החלפה, סכום, מלאי, מינימום מחיר) – רק דרך updateOrder הקיים (orders.js), כדי לא לשכפל את לוגיקת הכסף והמלאי.
// כאן: שמירת הסימונים, צילום ההזמנה לפני השינויים (לסיכום "לפני/אחרי"), רשימת "להזמין מספקים", ו"הלקוח אישר את השינויים".
//
// נתונים (תוספות בלבד, בלי מיגרציה; הזמנה ישנה בלי pk מתנהגת כמו קודם):
//   ord/{id}.pk = { st:'ok'|'chg', rq, l:[{ i, ok, act?:'rm'|'rep'|'ord'|'part', rep?:{pid,n}, so?, sup?, sups?, qty?, eta?, have?, rest?:'rm'|'ord' }], sum:{ it:[{pid?,n,qty,price}], t, g? }, by, at, okBy?, okAt?, fin? }
//     fin (החלטה 32, תיקון סבב 1) = { due, k } – חותמת ההזמנה כש-st נהיה 'ok' (C.pickFin). "חויב" על הזמנה שהשתנתה מאז נדחה (pick-old) עד ליקוט מחדש.
//     i = מיקום השורה ב-sum.it (ההזמנה לפני השינויים). st 'chg' = יש שינויים שהלקוח עוד לא אישר; 'ok' = הכול במלאי או שהלקוח אישר.
//     כש-st === 'chg' השרת חוסם "נשלח" / "ממתין לתשלום" / "יצא למשלוח" / "הושלם" (setOrderStatus ב-orders.js). מנהל עוקף עם force:true.
//   supord/{ordId}_p_{pid} (שורה ידנית: {ordId}_n_{sha1(שם)}) = { ord, no, br, pid?, n, qty, sup, sups?, osup?, eta?, cust?, st:'open'|'ord'|'done'|'void', by, at, upd, sby? }
//     17.12.2026: sups – כמה ספקים (עד 5; sup = הראשון, לתאימות). osup – אצל מי סומן "הוזמן" (מי שהזמין ראשון). part עם rest:'ord' – היתרה (qty) לספק.
//     רשימה פנימית "להזמין מספקים" (לפי ספק). לא נשלח לספק ולא משנה מלאי. כשהסחורה מגיעה – "הכנסת מלאי" הקיים.
// סדר הקריאות מהמסך: orderPick (סימונים + צילום "לפני") ← updateOrder (רק כשיש הורדה/החלפה) ← orderPickOk (אחרי שיחה עם הלקוח).
// orderPick חוזר על עצמו בלי נזק עם אותו reqId: אם הפריטים עוד לא שונו – הסימונים מתעדכנים; אם כבר שונו – מוחזר applied:true ולא נוגעים.
//
// 15.11.2026 (החלטה 32, חלק א – חיוב אחרי ליקוט, בלי חיבור לחברת הסליקה): orderAuth = "המסגרת אושרה".
//   ord/{id}.auth = { amt, due, mg, via:'link'|'call', last4?, at, by } (תוספת בלבד). העובד הכניס באתר הסליקה עסקת מסגרת/אישור בלבד
//   (סכום ההזמנה × (1+מרווח), ArCalc.frameOf). בסוף הליקוט – "חויב" = markOrderPaid { method:'link', amt: הסכום הסופי } (orders.js), רק בתוך המסגרת.

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const logger = require('firebase-functions/logger');
const T = require('./lib/tenant');
const { inputObject } = require('./lib/roles');
const C = require('./orders')._core;
const FV = () => require('firebase-admin/firestore').FieldValue; // who, idOf, reqIdOf, onlyKeys, txt, qtyOf, bad, deny, pre, NB

const OPEN = ['new', 'work', 'wait_pay'];
const AC = require('./lib/ar-calc'); // כמו PAYABLE ב-orders.js – אחרי "שולם" / ביטול / "נשלח" אין ליקוט
const ACTS = ['rm', 'rep', 'ord', 'part']; // part (17.12.2026): יש רק חלק מהכמות – השורה נשארת עם הכמות שיש (have)
const SO_ST = ['open', 'ord', 'done', 'void'];
const ETA_RE = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function access(w, d) {
  if (!d) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-ord' });
  if (d.br && d.br !== C.NB && w.mine && !w.mine.includes(d.br)) throw C.deny('foreign-br', 'אין לך הרשאה להזמנה של סניף אחר');
}
function lockCheck(d) {
  if (!OPEN.includes(d.status)) throw C.pre('locked', d.status === 'cancel' ? 'ההזמנה בוטלה' : 'ההזמנה שולמה – אי אפשר לשנות מוצרים');
  if (d.shp) throw C.pre('locked', 'ההזמנה נשלחה – אי אפשר לשנות מוצרים. תיקון – בזיכוי');
}
const logRef = (db, id) => db.collection(`ord/${id}/log`).doc();
const logData = (w, act, note) => ({ t: Date.now(), by: w.uid, act, note: String(note || '').slice(0, 300) });
// צילום השורות לסיכום (בלי עלות ושדות פנימיים)
const snapIt = (items) => items.map((x) => Object.assign({ n: String(x.n || '').slice(0, 80), qty: x.qty, price: x.price }, x.pid ? { pid: x.pid } : {}));
const sameIt = (a, b) => JSON.stringify(snapIt(a || [])) === JSON.stringify(snapIt(b || []));

// סימון אחד מהמסך: { i, ok, act?, pid? (rep), sup?, qty?, eta? (ord), have? (part) }
function markOf(m, n, base, items) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw C.bad('bad-pick', 'סימון לא תקין');
  C.onlyKeys(m, ['i', 'ok', 'act', 'pid', 'sup', 'sups', 'qty', 'eta', 'have', 'rest'], 'סימון');
  if (!Number.isInteger(m.i) || m.i < 0 || m.i >= n) throw C.bad('bad-pick', 'סימון לשורה שלא קיימת');
  if (m.ok === true) { if (m.act != null) throw C.bad('bad-pick', 'מוצר שיש במלאי – בלי פעולה'); return { i: m.i, ok: true }; }
  if (m.ok !== false) throw C.bad('bad-pick', 'סמנו לכל מוצר "יש" או "אין"');
  if (!ACTS.includes(m.act)) throw C.bad('no-act', 'מוצר שאין במלאי: בחרו להוריד, מוצר דומה, להזמין או יש חלק');
  const o = { i: m.i, ok: false, act: m.act };
  if (m.act === 'rep') o.pid = C.idOf(m.pid, 'מוצר חלופי');
  if (m.act === 'part') { // הכמות שיש – יותר מ-0 ופחות מהכמות שהוזמנה
    const b = base && base[m.i];
    o.have = C.qtyOf(m.have);
    if (!b || !(o.have < b.qty)) throw C.bad('bad-have', `"${String((b && b.n) || '')}": הכמות שיש צריכה להיות קטנה מהכמות שהוזמנה`);
    const ct = items && items[m.i] && items[m.i].pid === b.pid && Number.isInteger(items[m.i].ct) && items[m.i].ct >= 2 ? items[m.i].ct : 0; // שורת קרטונים – רק קרטונים שלמים
    if (ct && Math.round(o.have * 1000) % (ct * 1000) !== 0) throw C.bad('bad-have', `"${String(b.n || '')}": הכמות שיש – בקרטונים שלמים (${ct} מארזים בקרטון)`);
  }
  if (m.act === 'part' && m.rest != null && m.rest !== 'rm') { // 17.12.2026: מה עושים עם מה שחסר – להוריד (ברירת מחדל, אפליקציה ישנה) או להזמין מספק
    if (m.rest !== 'ord') throw C.bad('bad-rest', 'מה עושים עם מה שחסר: להוריד או להזמין מספק');
    o.rest = 'ord';
  }
  if (m.act === 'ord' || o.rest === 'ord') {
    o.sups = supsOf(m);
    o.sup = o.sups[0] || '';
    o.qty = C.qtyOf(m.qty);
    if (m.eta != null && m.eta !== '') {
      if (typeof m.eta !== 'string' || !ETA_RE.test(m.eta) || isNaN(Date.parse(m.eta + 'T00:00:00Z'))) throw C.bad('bad-eta', 'תאריך צפי לא תקין');
      o.eta = m.eta;
    }
  }
  return o;
}

// מזהה שורת "להזמין מספקים" לפי הזמנה + מוצר (לא לפי reqId) – סימון מחדש מעדכן את אותה שורה ולא יוצר כפילות (תיקון אחרי בדיקה, ליקוי 1).
// שורה ידנית (בלי מוצר) – לפי השם. שני מוצרים זהים באותה הזמנה – שורה אחת, הכמויות מצטרפות.
// 17.12.2026: ספקים – sups (עד 5) או sup אחד (אפליקציה ישנה). כפילות (בלי הבדל אותיות) נמחקת; ריק = ספק ברירת המחדל של המוצר
function supsOf(m) {
  const a = Array.isArray(m.sups) ? m.sups : m.sups == null ? [m.sup] : null;
  if (!a || a.length > 5) throw C.bad('bad-sup', 'עד 5 ספקים');
  const out = [];
  for (const v of a) { const t = v == null ? '' : C.txt(v, 60, 'bad-sup', 'ספק'); if (t && !out.some((y) => y.toLowerCase() === t.toLowerCase())) out.push(t); }
  return out;
}
const soId = (id, it) => `${id}_` + (it.pid ? 'p_' + it.pid : 'n_' + require('crypto').createHash('sha1').update(String(it.n || '')).digest('hex').slice(0, 16));

// orderPick({ id, reqId, l:[סימון לכל שורה], upd? }) → { ok, st, applied, so:[מזהי supord], upd }
//   upd (רשות) = ord.upd של ההזמנה כפי שנטענה במסך. השתנתה בינתיים (עובד אחר ערך) → stale, כדי לא לדרוס. בלי upd (גרסה ישנה) – בלי בדיקה.
//   יש שינויים שהלקוח עוד לא אישר (pk.st 'chg') – סימון חדש (reqId אחר) נדחה (pick-pending) עד "הלקוח אישר" (ליקוי 2): כך "לפני" נשמר מהמצב המקורי והחסימה לא יורדת.
async function orderPick(request) {
  const w = await C.who(request);
  const input = inputObject(request);
  C.onlyKeys(input, ['id', 'reqId', 'l', 'upd']);
  if (input.upd !== undefined && (typeof input.upd !== 'number' || !Number.isFinite(input.upd))) throw C.bad('bad-field', 'upd לא תקין');
  const id = C.idOf(input.id, 'הזמנה');
  const reqId = C.reqIdOf(input);
  if (!Array.isArray(input.l) || !input.l.length || input.l.length > C.SITE_MAX_ITEMS) throw C.bad('bad-pick', 'סימונים חסרים'); // 8.12.2026 (א6): עד SITE_MAX_ITEMS (64) רק בהזמנה מהאתר – נבדק בטרנזקציה
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  let res = null;
  await db.runTransaction(async (tx) => {
    res = null;
    const s = await tx.get(ref);
    access(w, s.exists ? s.data() : null);
    const d = s.data();
    if (input.l.length > 50 && !C.isSite(d)) throw C.bad('bad-pick', 'סימונים חסרים');
    const items = Array.isArray(d.items) ? d.items : [];
    const old = d.pk && typeof d.pk === 'object' ? d.pk : null;
    const again = !!(old && old.rq === reqId);
    // אותו reqId והפריטים כבר שונו (updateOrder הצליח) – לא נוגעים, רק מחזירים
    if (again && old.sum && !sameIt(old.sum.it, items)) { res = { ok: true, st: old.st, applied: true, dup: true, so: (old.l || []).filter((x) => x.so).map((x) => x.so), upd: d.upd }; return; }
    lockCheck(d);
    if (C.isSite(d) && old && old.st === 'ok' && !again) throw C.pre('site-charged', 'הזמנה מהאתר: הליקוט הסתיים והסכום נשלח לחיוב באתר. אין ליקוט מחדש – רק ביטול (מנהל)'); // א7 (site-st.js)
    // חריג: הסימון הקודם כלל הורדה/החלפה שלא נשמרה (updateOrder נכשל, למשל stale) – הפריטים עדיין כמו ב"לפני", ולכן אין שינוי להסתיר
    const unapplied = !!(old && old.sum && sameIt(old.sum.it, items) && (old.l || []).some((x) => x.act === 'rm' || x.act === 'rep' || (x.act === 'part' && x.rest !== 'ord'))); // part+להזמין: ההזמנה לא משתנה (17.12.2026, תיקון בודק)
    if (!again && old && old.st === 'chg' && !unapplied) throw C.pre('pick-pending', 'יש שינויים שהלקוח עוד לא אישר. קודם "הלקוח אישר את השינויים" (תיקון פריטים – ב"עריכה")');
    // גרסה: בקריאה ראשונה – ההזמנה כפי שנטענה; בניסיון חוזר עם אותו reqId – רק הסימון שלנו כתב מאז (upd === pk.at)
    if (input.upd !== undefined && d.upd !== (again ? old.at : input.upd)) throw C.pre('stale', 'ההזמנה השתנתה בינתיים. טענו אותה מחדש וסמנו שוב');
    const base = again && old.sum ? old.sum.it : snapIt(items); // צילום "לפני": מהקריאה הראשונה עם ה-reqId הזה
    const L = input.l.map((m) => markOf(m, base.length, base, items));
    if (new Set(L.map((x) => x.i)).size !== L.length || L.length !== base.length) throw C.bad('bad-pick', 'צריך סימון אחד לכל מוצר בהזמנה');
    L.sort((a, b) => a.i - b.i);
    if (L.every((x) => x.act === 'rm')) throw C.bad('all-rm', 'כל המוצרים מסומנים להורדה. לביטול ההזמנה – "ביטול הזמנה"');
    // מוצרים: החלופי (חייב להיות קיים וזמין) והמקורי (ספק ברירת מחדל – prod.sup)
    const pids = [...new Set(L.filter((x) => x.pid).map((x) => x.pid).concat(L.filter((x) => (x.act === 'ord' || x.rest === 'ord') && base[x.i].pid).map((x) => base[x.i].pid)))];
    const ps = pids.length ? await tx.getAll(...pids.map((p) => db.doc('prod/' + p))) : [];
    const P = new Map(ps.filter((x) => x.exists).map((x) => [x.id, x.data()]));
    const sids = [...new Set(L.filter((x) => x.act === 'ord' || x.rest === 'ord').map((x) => soId(id, base[x.i])))];
    const oldSo = [...new Set((old && old.l || []).filter((x) => x.so).map((x) => x.so))].filter((x) => !sids.includes(x));
    const cur = (sids.length + oldSo.length) ? await tx.getAll(...sids.concat(oldSo).map((x) => db.doc('supord/' + x))) : [];
    const SO = new Map(cur.map((x) => [x.id, x]));
    const grp = new Map(); // sid → שורת supord (כמויות מצטרפות)
    const now = Date.now();
    const so = [], out = [];
    for (const x of L) {
      const o = { i: x.i, ok: x.ok };
      if (x.act) o.act = x.act;
      if (x.act === 'part') { o.have = x.have; if (x.rest) o.rest = x.rest; }
      if (x.act === 'rep') {
        const p = P.get(x.pid);
        if (!p) throw new HttpsError('not-found', 'המוצר החלופי לא נמצא', { reason: 'no-prod' });
        if (p.on === false) throw C.pre('prod-off', `המוצר "${String(p.name || '')}" לא זמין`);
        o.rep = { pid: x.pid, n: String(p.name || '').slice(0, 80) };
      }
      if (x.act === 'ord' || x.rest === 'ord') {
        const it = base[x.i];
        const p = it.pid ? P.get(it.pid) : null;
        const sups = x.sups.length ? x.sups : (p && typeof p.sup === 'string' && p.sup.trim() ? [C.txt(p.sup, 60, 'bad-sup', 'ספק')] : []);
        if (!sups.length) throw C.bad('no-sup', `"${it.n}": חסר ספק – כתבו את שם הספק`);
        const sup = sups[0];
        const sid = soId(id, it);
        const g = grp.get(sid);
        if (g) { g.qty = Math.round((g.qty + x.qty) * 1000) / 1000; sups.forEach((v) => { if (!g.sups.some((y) => y.toLowerCase() === v.toLowerCase())) g.sups.push(v); }); g.sups = g.sups.slice(0, 5); g.sup = g.sups[0]; if (x.eta) g.eta = x.eta; }
        else grp.set(sid, Object.assign({ ord: id, no: d.no, br: d.br || C.NB, n: it.n, qty: x.qty, sup, sups }, it.pid ? { pid: it.pid } : {}, x.eta ? { eta: x.eta } : {}, d.cust && typeof d.cust.name === 'string' ? { cust: d.cust.name.slice(0, 60) } : {}));
        Object.assign(o, { so: sid, sup, sups, qty: x.qty }, x.eta ? { eta: x.eta } : {}); if (!so.includes(sid)) so.push(sid); // לסיכום במסך (העותק המלא ב-supord)
      }
      out.push(o);
    }
    // שורה קיימת: "הוזמן" נשאר "הוזמן" (הספק כבר קיבל הזמנה); אחרת (חדשה / להזמין / הגיע / לא צריך) – "להזמין". הכמות, הספק והצפי מתעדכנים
    for (const [sid, doc] of grp) {
      const e = SO.get(sid), keep = e && e.exists && e.get('st') === 'ord';
      if (e && e.exists && !doc.eta && e.get('eta')) doc.eta = FV().delete();
      if (!keep && e && e.exists && e.get('osup')) doc.osup = FV().delete(); // נפתחה מחדש – "הוזמן אצל" הישן לא נשאר
      tx.set(db.doc('supord/' + sid), Object.assign(doc, { st: keep ? 'ord' : 'open', by: w.uid, upd: now }, e && e.exists ? {} : { at: now }), { merge: true });
    }
    // שורה מהסימון הקודם שכבר לא "להזמין" – void אם עוד לא הוזמנה (לא נמחקת; "הוזמן"/"הגיע" נשארים כמו שהם)
    for (const x of oldSo) { const e = SO.get(x); if (e && e.exists && e.get('st') === 'open') tx.set(e.ref, { st: 'void', upd: now, sby: w.uid }, { merge: true }); }
    const st = out.every((x) => x.ok) ? 'ok' : 'chg';
    const pk = { st, rq: reqId, l: out, sum: Object.assign({ it: base, t: again && old.sum ? old.sum.t : d.total }, again && old.sum ? (typeof old.sum.g === 'number' ? { g: old.sum.g } : {}) : (d.vm && typeof d.gross === 'number' ? { g: d.gross } : {})), by: w.uid, at: now };
    if (st === 'ok') pk.fin = C.pickFin(d); // תיקון סבב 1: הכול במלאי – הפריטים כפי שהם עכשיו הם מה שלוקט
    tx.update(ref, { pk, upd: now });
    const cnt = (a) => out.filter((x) => x.act === a).length;
    tx.set(logRef(db, id), logData(w, 'pick', st === 'ok' ? 'הכול במלאי' : [`${out.filter((x) => x.ok).length} במלאי`, cnt('rm') && `${cnt('rm')} להוריד`, cnt('rep') && `${cnt('rep')} מוצר דומה`, cnt('ord') && `${cnt('ord')} להזמין מספק`, cnt('part') && `${cnt('part')} יש חלק`].filter(Boolean).join(' · ')));
    res = { ok: true, st, applied: false, so, upd: now };
  });
  return res;
}

// orderPickOk({ id }) – "הלקוח אישר את השינויים". עובד עם ord בסניף או מנהל.
async function orderPickOk(request) {
  const w = await C.who(request);
  const input = inputObject(request);
  C.onlyKeys(input, ['id']);
  const id = C.idOf(input.id, 'הזמנה');
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  let res = null;
  await db.runTransaction(async (tx) => {
    res = null;
    const s = await tx.get(ref);
    access(w, s.exists ? s.data() : null);
    const pk = s.get('pk');
    if (!pk || typeof pk !== 'object') throw C.pre('no-pick', 'אין בהזמנה סימוני ליקוט');
    if (pk.st === 'ok') { res = { ok: true, dup: true }; return; }
    if (s.get('status') === 'cancel') throw C.pre('locked', 'ההזמנה בוטלה');
    const now = Date.now();
    tx.update(ref, { 'pk.st': 'ok', 'pk.okBy': w.uid, 'pk.okAt': now, 'pk.fin': C.pickFin(s.data()), upd: now }); // תיקון סבב 1: אחרי ההורדה/ההחלפה – זה מה שלוקט
    tx.set(logRef(db, id), logData(w, 'pickok', ''));
    res = { ok: true, dup: false };
  });
  return res;
}

// supOrdSet({ id, st?, sup?, qty? }) – "להזמין מספקים": open (להזמין) → ord (הוזמן) → done (הגיע); void = לא צריך. לא משנה מלאי.
// 17.12.2026: sup – אצל איזה ספק סומן "הוזמן" (osup, מי שהזמין ראשון; שאר הספקים רואים "הוזמן אצל…"). חזרה ל"להזמין" מוחקת אותו.
//   qty – שינוי הכמות (רק כשהשורה "להזמין" או "הוזמן"). אפשר לשלוח qty בלי st.
async function supOrdSet(request) {
  const w = await C.who(request);
  const input = inputObject(request);
  C.onlyKeys(input, ['id', 'st', 'sup', 'qty']);
  if (typeof input.id !== 'string' || !/^[A-Za-z0-9_-]{1,130}$/.test(input.id)) throw C.bad('bad-id', 'מזהה לא תקין');
  if (input.st != null && !SO_ST.includes(input.st)) throw C.bad('bad-status', 'סטטוס לא מוכר');
  if (input.st == null && input.qty == null) throw C.bad('bad-status', 'סטטוס לא מוכר');
  const sup = input.sup == null || input.sup === '' ? '' : C.txt(input.sup, 60, 'bad-sup', 'ספק');
  const qty = input.qty == null ? null : C.qtyOf(input.qty);
  const db = T.tdb();
  const ref = db.doc('supord/' + input.id);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'השורה לא נמצאה', { reason: 'no-supord' });
    access(w, { br: s.get('br') });
    const cur = s.get('st'), st = input.st == null ? cur : input.st, u = {};
    if (qty !== null) {
      if (!['open', 'ord'].includes(st)) throw C.pre('so-closed', 'אפשר לשנות כמות רק במוצר שעוד לא הגיע');
      if (qty !== s.get('qty')) u.qty = qty;
    }
    if (st !== cur) u.st = st;
    if (st === 'ord' && sup && input.st != null) {
      const own = (Array.isArray(s.get('sups')) && s.get('sups').length ? s.get('sups') : [s.get('sup')]).filter((v) => typeof v === 'string');
      if (!own.some((v) => v.toLowerCase() === sup.toLowerCase())) throw C.bad('bad-sup', 'הספק לא רשום במוצר הזה');
      const os = s.get('osup');
      if (cur === 'ord' && os && os.toLowerCase() !== sup.toLowerCase()) throw C.pre('so-taken', `כבר הוזמן אצל ${os}`); // מי שהזמין ראשון – לא נדרס, והשני יודע
      if (cur !== 'ord' || !os) u.osup = sup;
    }
    if (st === 'open' && s.get('osup')) u.osup = FV().delete();
    if (!Object.keys(u).length) return;
    tx.update(ref, Object.assign(u, { upd: Date.now(), sby: w.uid }));
  });
  return { ok: true };
}

// orderAuth({ id, via:'link'|'call', last4?, amt? }) – "המסגרת אושרה". עובד עם ord בסניף או מנהל.
//   רק בעסק עם קישור + "חיוב אחרי ליקוט" (private/pay), רק בהזמנה פתוחה שלא נשלחה, לא ללקוח בשוטף (החלטות 13, 18).
//   החלטה 35 (15.11.2026): המסגרת = ArCalc.frameOf(סכום ההזמנה, מרווח העסק) – מחושבת ונשמרת בשרת. amt שנשלח ושונה ממנה נדחה (auth-amt), לא מתעלמים –
//   כך אפליקציה ישנה (ששולחת את הסכום שהוצג) עובדת, וסכום שהוקלד ידנית או הזמנה שהשתנתה בינתיים לא נרשמים בשקט.
//   אישור חוזר (קישור חדש אחרי חריגה) מחליף את הקודם; ההיסטוריה ביומן. 4 ספרות בלבד – אין מספר כרטיס.
async function orderAuth(request) {
  const w = await C.who(request);
  const input = inputObject(request);
  C.onlyKeys(input, ['id', 'amt', 'via', 'last4']);
  const id = C.idOf(input.id, 'הזמנה');
  // החלטה 35: המסגרת מחושבת בשרת (frameOf על סכום ההזמנה והמרווח של העסק). amt רשות (תאימות לאפליקציה ישנה) – אם נשלח ושונה מהמחושבת → auth-amt
  const amtIn = input.amt === undefined || input.amt === null || input.amt === '' ? undefined : C.money(input.amt, 'סכום המסגרת');
  if (!['link', 'call'].includes(input.via)) throw C.bad('bad-via', 'בחרו: קישור ללקוח או מילוי בשיחה');
  let last4 = '';
  if (input.last4 != null && input.last4 !== '') {
    if (typeof input.last4 !== 'string' || !/^\d{4}$/.test(input.last4)) throw C.bad(C.digRun(input.last4) >= 8 ? 'card-like' : 'bad-last4', '4 ספרות אחרונות בלבד – אסור מספר כרטיס מלא');
    last4 = input.last4;
  }
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  let res = null;
  await db.runTransaction(async (tx) => {
    res = null;
    const [s, p] = await tx.getAll(ref, db.doc('private/pay'));
    access(w, s.exists ? s.data() : null);
    const d = s.data();
    C.siteNo(d); // 8.12.2026 (א6): הזמנה מהאתר – התשלום באתר, בלי מסגרת כאן
    if (!OPEN.includes(d.status)) throw C.pre('bad-status', d.status === 'cancel' ? 'ההזמנה בוטלה' : 'ההזמנה כבר שולמה');
    if (d.shp) throw C.pre('locked', 'ההזמנה נשלחה');
    if (!(p.exists && p.get('mode') === 'link' && p.get('link') && p.get('after') === true)) throw C.pre('no-after', 'בעסק לא מוגדר חיוב אחרי ליקוט');
    const cid = d.custId;
    const cs = typeof cid === 'string' && C.ID_RE.test(cid) ? await tx.get(db.doc('cust/' + cid)) : null;
    if (cs && cs.exists && AC.termsOfCust(cs.data()).b !== 'imm') throw C.pre('terms', 'לקוח בשוטף – בלי מסגרת אשראי');
    const due = AC.payOf(d);
    const amt = AC.frameOf(due, p.get('mg'));
    if (!(amt > 0)) throw C.pre('bad-price', 'סכום ההזמנה: יותר מ-0');
    if (amtIn !== undefined && AC.ag(amtIn) !== AC.ag(amt)) throw C.pre('auth-amt', `המסגרת של ההזמנה היא ₪${amt} (מחושבת לבד). רעננו את ההזמנה ונסו שוב`);
    const now = Date.now();
    const auth = Object.assign({ amt, due, mg: AC.mgOf(p.get('mg')), via: input.via, at: now, by: w.uid }, last4 ? { last4 } : {});
    tx.update(ref, { auth, upd: now });
    tx.set(logRef(db, id), logData(w, 'auth', `מסגרת ₪${amt} · ${input.via === 'link' ? 'קישור ללקוח' : 'בשיחה'}${last4 ? ' · ****' + last4 : ''}${d.auth && typeof d.auth.amt === 'number' ? ' (במקום ₪' + d.auth.amt + ')' : ''}`));
    res = { ok: true, auth };
  });
  return res;
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`ord-pick: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
const FNS = { orderPick, orderPickOk, supOrdSet, orderAuth };
for (const [k, f] of Object.entries(FNS)) exports[k] = onCall({}, wrap(k, f));
