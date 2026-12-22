'use strict';
// רכש מספקים (פרק 10 באפיון, 3.12.2026). כל הנתיבים תחת b/{bizId}/ (T.tdb()). כל כתיבה רק כאן, בטרנזקציה; הקריאה מהאפליקציה – דרך הפונקציות
// (poList / poGet / poSuggest) ולא ישירות מהחוקים (האוספים החדשים סגורים בחוקים כברירת מחדל).
// הספק – כרטיס הספק הקיים (קטגוריית הוצאה מסוג ספק, S.subs באפליקציה / cfg/main לעובדים): נשמרים רק המזהה והשם (sup: { id, name }).
//
//   po/{id}        { no, st, sup:{id,name}, br, lines:[{ pid, n, qty, unit:'u'|'pk'|'ct', f, price?, got }], note, total, by, byName, at, upd,
//                    ap?:{ by, name, at }, sent?:{ by, name, at }, cx?:{ by, name, at, why, from } }
//                    st: draft (טיוטה) / wait (ממתינה לאישור מנהל) / ok (מאושרת) / sent (נשלחה לספק) / part (התקבלה חלקית) / rcv (התקבלה) / cancel (בוטלה)
//                    qty – בכמות של היחידה שנבחרה; f – כמה יחידות מלאי ביחידה אחת (ct – prod.ct; pk ומוצר בלי pk – 1; u (יחידה בודדת) במוצר עם pk – 1/pk).
//                    price – מחיר קנייה צפוי ליחידה שנבחרה, לפני מע"מ (רשות). got – כמה התקבל עד עכשיו (באותה יחידה). total – סכום צפוי לפני מע"מ
//   po/{id}/log/{k}  { t, by, name, act, note }   – כל שינוי (create / edit / submit / approve / back / sent / recv / cancel)
//   po/{id}/rv/{reqId} { t, by, name, lines:[{ i, pid, n, q, sq, ord, tot, pe?, pa?, dq, dp? }], inv?, np?, img? }  – קליטה (reqId – פעם אחת)
//   po/{id}/rv/{reqId}/p/{k} { data }             – צילום חשבונית הספק בחלקים (כמו piImg בתמחור)
//   porx/{poId}_{reqId}_{i} { sup, pid, br, q, used, op, po, no, rq, i, t, lk?:[{ pinv, q, t }] } – 3.12.2026 (קליטה גוברת): כל שורה שנקלטה, ביחידות מלאי.
//                    תמחור חשבונית של אותו ספק (pricing.js piFinish) מקזז ממנה (used עולה, op:false כשנוצלה כולה), כדי שהמלאי לא יעלה פעמיים
//   pocfg/seq      { n }                          – מספור רץ לכל עסק
//   pprice/{supId}_{pid} { sup, supN, pid, n, last, lastAt, prev?, prevAt?, po, no } – מחיר קנייה אחרון וקודם לכל ספק ומוצר (לפני מע"מ, ליחידת מלאי)
//   prod/{id}.min? { <br> | '*': כמות }           – רף מינימום (רשות; '*' = כללי לכל הסניפים). נכתב רק ב-poMin
// קליטה: q עולה בסניף המקבל + stockLog { why:'in', po, no } – אותה תנועה של "הכנסת מלאי" (stockIn), כך שכל המסכים הקיימים סופרים אותה.
//   העלות (prod/{id}/p/cost) – כולל מע"מ ליחידת מלאי, כמו בתמחור (PC.withVat) + priceLog k:'c'.
// מי: עובד עם הרשאת הזמנות (ord) או "עדכון מחירים ומלאי" (prc), בסניפים שלו – יוצר, עורך טיוטה, שולח לאישור, מסמן "נשלחה" וקולט.
//   רק מנהל: אישור, החזרה לטיוטה, עריכת הזמנה מאושרת, ביטול אחרי אישור. התראה למנהלים על "ממתינה לאישור" – pushMgrs (daily-rep.js), k:'po'.
// "נשלחה" – רק כשהמשתמש לוחץ (אחרי ששלח בעצמו בווטסאפ / שיתוף). השרת לא שולח לספק ולא יודע אם ההודעה נשלחה או נקראה.

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const logger = require('firebase-functions/logger');
const { FieldPath } = require('firebase-admin/firestore');
const T = require('./lib/tenant');
const { requireStaff, inputObject, hasPerm } = require('./lib/roles');
const PC = require('./lib/pricing-calc');
const O = require('./orders')._core;

const { bad, deny, pre, r3, NB } = O;
const FV = () => require('firebase-admin/firestore').FieldValue;
const ST = ['draft', 'wait', 'ok', 'sent', 'part', 'rcv', 'cancel'];
const ST_HE = { draft: 'טיוטה', wait: 'ממתינה לאישור מנהל', ok: 'מאושרת', sent: 'נשלחה לספק', part: 'התקבלה חלקית', rcv: 'התקבלה', cancel: 'בוטלה' };
const UNITS = ['u', 'pk', 'ct'];
const UNIT_HE = { u: 'יחידה', pk: 'אריזה', ct: 'קרטון' };
const MAX_LINES = 100;
const RECV_FROM = ['ok', 'sent', 'part'];
const IMG_CH = 700000, IMG_MAX = 8;
const IMG_HEAD = /^(data:image\/(jpeg|png|webp);base64,|PAGES:\["data:image\/(jpeg|png|webp);base64,)/;
const IMG_CHARS = /^[A-Za-z0-9+/=:;,"\[\]._-]+$/;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const MIN_ALL = '*';

// ---------- הרשאות ----------
async function who(request) {
  const w = await requireStaff(request, { feature: 'orders' });
  if (!hasPerm(w, 'ord') && !hasPerm(w, 'prc')) throw deny('no-perm', 'אין לך הרשאה להזמנות רכש (צריך הרשאת הזמנות או מלאי). פנה למנהל.');
  await O.withBr(w);
  if (!w.name) w.name = w.role === 'manager' ? 'מנהל' : 'עובד';
  return w;
}
const isMgr = (w) => w.role === 'manager';
function mgr(w) { if (!isMgr(w)) throw deny('manager-only', 'הפעולה מותרת למנהל בלבד'); }
function access(w, d) {
  if (!d) throw new HttpsError('not-found', 'הזמנת הרכש לא נמצאה', { reason: 'no-po' });
  if (d.br && d.br !== NB && w.mine && !w.mine.includes(d.br)) throw deny('foreign-br', 'אין לך הרשאה להזמנת רכש של סניף אחר');
}
const logRef = (db, id) => db.collection(`po/${id}/log`).doc();
const logData = (w, act, note, now) => ({ t: now || Date.now(), by: w.uid, name: w.name, act, note: String(note || '').slice(0, 300) });

// ---------- קלט ----------
function supIn(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('bad-sup', 'בחרו ספק מכרטיסי הספקים');
  O.onlyKeys(v, ['id', 'name'], 'ספק');
  const id = O.idOf(v.id, 'ספק');
  const name = O.txt(v.name, 60, 'bad-sup', 'שם הספק', true);
  return { id, name };
}
function linesIn(v) {
  if (!Array.isArray(v) || !v.length || v.length > MAX_LINES) throw bad('bad-lines', `שורות: 1 עד ${MAX_LINES}`);
  return v.map((l) => {
    if (!l || typeof l !== 'object' || Array.isArray(l)) throw bad('bad-lines', 'שורה לא תקינה');
    O.onlyKeys(l, ['pid', 'qty', 'unit', 'price'], 'שורה');
    const unit = l.unit == null ? 'pk' : l.unit;
    if (!UNITS.includes(unit)) throw bad('bad-unit', 'יחידה: יחידה / אריזה / קרטון');
    return { pid: O.idOf(l.pid, 'מוצר'), qty: O.qtyOf(l.qty), unit, price: l.price == null || l.price === '' ? null : O.money(l.price, 'מחיר קנייה') };
  });
}
// יחידות מלאי ביחידה אחת של השורה. ct בלי prod.ct – נדחה
function factor(p, unit) {
  const pk = isNum(p.pk) && p.pk > 1 ? p.pk : 0, ct = isNum(p.ct) && p.ct > 0 ? p.ct : 0;
  if (unit === 'ct') { if (!ct) throw bad('bad-unit', `במוצר "${String(p.name || '').slice(0, 40)}" אין כמות בקרטון – בחרו יחידה או אריזה`); return ct; }
  if (unit === 'u' && pk) return 1 / pk;
  return 1;
}
const totalOf = (lines) => Math.round(lines.reduce((s, l) => s + (isNum(l.price) ? l.qty * l.price : 0), 0) * 100) / 100;
async function prodsOf(tx, db, pids) {
  const ids = [...new Set(pids)];
  const ss = ids.length ? await tx.getAll(...ids.map((p) => db.doc('prod/' + p))) : [];
  const m = new Map();
  ss.forEach((s) => { if (!s.exists) throw new HttpsError('not-found', 'מוצר לא נמצא', { reason: 'no-prod' }); m.set(s.id, s); });
  return m;
}
function buildLines(raw, P, old) {
  return raw.map((l, i) => {
    const s = P.get(l.pid), p = s.data() || {};
    const prev = old && old[i] && old[i].pid === l.pid ? old[i] : null;
    return Object.assign({ pid: l.pid, n: String(p.name || '').slice(0, 60), qty: l.qty, unit: l.unit, f: factor(p, l.unit), got: prev ? prev.got || 0 : 0 }, l.price != null ? { price: l.price } : {});
  });
}

// =====================================================================================
// poSave({ reqId?, id?, ver?, sup, br, lines, note? }) – יצירה (reqId; מזהה 'po'+reqId – ניסיון חוזר לא יוצר שנייה) או עריכה (id)
// עריכה: טיוטה / ממתינה – כל מי שמורשה (עובד שעורך הזמנה ממתינה – חוזרת לטיוטה); מאושרת – רק מנהל (נשארת מאושרת). אחרי "נשלחה" – לא נערכת
// =====================================================================================
async function poSave(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['reqId', 'id', 'ver', 'sup', 'br', 'lines', 'note']);
  const sup = supIn(input.sup);
  const br = O.brOf(w, input.br, 'סניף מקבל');
  const raw = linesIn(input.lines);
  const note = input.note == null ? '' : O.txt(input.note, 300, 'bad-note', 'הערה');
  if (input.ver !== undefined && !isNum(input.ver)) throw bad('bad-field', 'ver לא תקין');
  const db = T.tdb();
  const edit = input.id != null;
  const id = edit ? O.idOf(input.id, 'הזמנת רכש') : 'po' + O.reqIdOf(input);
  const ref = db.doc('po/' + id);
  let res = null;
  await db.runTransaction(async (tx) => {
    const now = Date.now();
    const s = await tx.get(ref);
    if (!edit) {
      if (s.exists) { res = { ok: true, id, no: s.get('no'), st: s.get('st'), dup: true }; return; }
      const [seq, P] = await Promise.all([tx.get(db.doc('pocfg/seq')), prodsOf(tx, db, raw.map((l) => l.pid))]);
      const no = (seq.exists && isNum(seq.get('n')) ? seq.get('n') : 0) + 1;
      const lines = buildLines(raw, P, null);
      tx.set(db.doc('pocfg/seq'), { n: no });
      tx.set(ref, { no, st: 'draft', sup, br, lines, note, total: totalOf(lines), by: w.uid, byName: w.name, at: now, upd: now });
      tx.set(logRef(db, id), logData(w, 'create', `נוצרה טיוטה · ${sup.name} · ${lines.length} שורות`, now));
      res = { ok: true, id, no, st: 'draft', dup: false };
      return;
    }
    access(w, s.exists ? s.data() : null);
    const d = s.data();
    if (input.ver !== undefined && d.upd !== input.ver) throw pre('stale', 'הזמנת הרכש השתנתה בינתיים. טענו אותה מחדש');
    if (!['draft', 'wait', 'ok'].includes(d.st)) throw pre('locked', `אי אפשר לערוך הזמנת רכש במצב "${ST_HE[d.st] || d.st}"`);
    if (d.st === 'ok') mgr(w);
    const P = await prodsOf(tx, db, raw.map((l) => l.pid));
    const lines = buildLines(raw, P, d.lines);
    const st = d.st === 'wait' && !isMgr(w) ? 'draft' : d.st;
    tx.update(ref, { sup, br, lines, note, total: totalOf(lines), st, upd: now });
    tx.set(logRef(db, id), logData(w, 'edit', `נערכה · ${lines.length} שורות${st !== d.st ? ' · חזרה לטיוטה (צריך לשלוח שוב לאישור)' : ''}`, now));
    res = { ok: true, id, no: d.no, st, dup: false };
  });
  return res;
}

// =====================================================================================
// poAct({ id, act, note? }) – submit (טיוטה → ממתינה; מנהל – ישר למאושרת) / approve (מנהל) / back (מנהל: ממתינה/מאושרת → טיוטה) /
//   sent (מאושרת → נשלחה – רק כשהמשתמש לחץ) / cancel (עובד: טיוטה/ממתינה; מנהל: גם מאושרת/נשלחה/התקבלה חלקית). חזרה על אותה פעולה – dup
// =====================================================================================
const ACTS = {
  submit: { from: ['draft'], to: 'wait' },
  approve: { from: ['draft', 'wait'], to: 'ok', mgr: true },
  back: { from: ['wait', 'ok'], to: 'draft', mgr: true },
  sent: { from: ['ok'], to: 'sent' },
  cancel: { from: ['draft', 'wait', 'ok', 'sent', 'part'], to: 'cancel' },
};
async function poAct(request, deps) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'act', 'note']);
  const id = O.idOf(input.id, 'הזמנת רכש');
  const act = input.act;
  if (!Object.prototype.hasOwnProperty.call(ACTS, act)) throw bad('bad-act', 'פעולה לא מוכרת');
  const note = input.note == null ? '' : O.txt(input.note, 200, 'bad-note', 'הערה');
  if (act === 'cancel' && !note) throw bad('bad-note', 'כתבו סיבה לביטול');
  const A = ACTS[act];
  if (A.mgr) mgr(w);
  const db = T.tdb();
  const ref = db.doc('po/' + id);
  let res = null, pushIt = null;
  await db.runTransaction(async (tx) => {
    res = null; pushIt = null;
    const now = Date.now();
    const s = await tx.get(ref);
    access(w, s.exists ? s.data() : null);
    const d = s.data();
    let to = A.to;
    if (act === 'submit' && isMgr(w)) to = 'ok'; // מנהל ששולח לאישור – מאשר בעצמו
    if (d.st === to) { res = { ok: true, id, st: d.st, dup: true }; return; }
    if (!A.from.includes(d.st)) throw pre('bad-st', `אי אפשר מהמצב "${ST_HE[d.st] || d.st}"`);
    if (act === 'cancel' && !isMgr(w) && !['draft', 'wait'].includes(d.st)) throw deny('manager-only', 'ביטול הזמנת רכש מאושרת – מנהל בלבד');
    if (act === 'submit' && !(d.lines || []).length) throw pre('no-lines', 'אין שורות בהזמנה');
    const who0 = { by: w.uid, name: w.name, at: now };
    const upd = { st: to, upd: now };
    if (to === 'ok') upd.ap = who0;
    if (to === 'sent') upd.sent = who0;
    if (to === 'cancel') upd.cx = Object.assign({ why: note, from: d.st }, who0);
    if (to === 'draft') { upd.ap = FV().delete(); }
    tx.update(ref, upd);
    const NOTE = { submit: to === 'ok' ? 'מנהל שלח ואישר' : 'נשלחה לאישור מנהל', approve: 'אושרה', back: 'הוחזרה לטיוטה', sent: 'סומנה "נשלחה לספק"', cancel: d.st === 'part' ? 'נסגרה – היתרה לא תתקבל' : 'בוטלה' };
    tx.set(logRef(db, id), logData(w, act, NOTE[act] + (note ? ' · ' + note : ''), now));
    if (to === 'wait') pushIt = d;
    res = { ok: true, id, st: to, dup: false };
  });
  if (pushIt) {
    try {
      const pushMgrs = require('./daily-rep')._core.pushMgrs;
      res.push = await pushMgrs(db, { uid: w.uid, bizId: w.bizId }, id, '', Object.assign({}, deps || {}, { msg: { k: 'po', id, title: 'הזמנת רכש ממתינה לאישור', body: `#${pushIt.no} · ${String(pushIt.sup && pushIt.sup.name || '').slice(0, 40)} · ${w.name}` } }));
    } catch (e) { logger.warn('po: push failed', { name: e && e.name, code: e && e.code }); }
  }
  return res;
}

// =====================================================================================
// poRecv({ id, reqId, lines:[{ i, qty, price? }], inv? }) – קליטה מלאה או חלקית מול הזמנת רכש מאושרת / שנשלחה / שהתקבלה חלקית.
//   qty – באותה יחידה של השורה (0 = לא הגיע). price – מחיר בפועל ליחידה (לפני מע"מ); בלי – המחיר הצפוי. reqId – פעם אחת (po/{id}/rv/{reqId})
// =====================================================================================
async function poRecv(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'reqId', 'lines', 'inv']);
  const id = O.idOf(input.id, 'הזמנת רכש');
  const reqId = O.reqIdOf(input);
  const inv = input.inv == null ? '' : O.txt(input.inv, 30, 'bad-inv', 'מספר חשבונית');
  if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > MAX_LINES) throw bad('bad-lines', 'בחרו מה התקבל');
  const want = input.lines.map((l) => {
    if (!l || typeof l !== 'object' || Array.isArray(l)) throw bad('bad-lines', 'שורה לא תקינה');
    O.onlyKeys(l, ['i', 'qty', 'price'], 'שורה');
    if (!Number.isInteger(l.i) || l.i < 0) throw bad('bad-lines', 'שורה לא תקינה');
    return { i: l.i, qty: O.qtyOf(l.qty, true), price: l.price == null || l.price === '' ? null : O.money(l.price, 'מחיר בפועל') };
  });
  if (new Set(want.map((x) => x.i)).size !== want.length) throw bad('bad-lines', 'אותה שורה פעמיים');
  if (!want.some((x) => x.qty > 0)) throw bad('bad-qty', 'לא סומנה כמות שהתקבלה');
  const db = T.tdb();
  const ref = db.doc('po/' + id);
  const mark = db.doc(`po/${id}/rv/${reqId}`);
  let res = null, upLow = null;
  await db.runTransaction(async (tx) => {
    res = null; upLow = null;
    const now = Date.now();
    const [s, m, cfg] = await tx.getAll(ref, mark, db.doc('ordcfg/main'));
    access(w, s.exists ? s.data() : null);
    const d = s.data();
    if (m.exists) { res = Object.assign({ ok: true, id, dup: true }, m.get('r') || {}); return; }
    if (!RECV_FROM.includes(d.st)) throw pre('bad-st', `אי אפשר לקלוט סחורה בהזמנת רכש במצב "${ST_HE[d.st] || d.st}"`);
    const L = (d.lines || []).map((l) => Object.assign({}, l));
    for (const x of want) if (!L[x.i]) throw bad('bad-lines', 'שורה לא קיימת בהזמנה');
    const act = want.filter((x) => x.qty > 0);
    const pids = [...new Set(act.map((x) => L[x.i].pid))];
    const sup = d.sup || {};
    const ps = await tx.getAll(...pids.map((p) => db.doc('prod/' + p)), ...pids.map((p) => db.doc(`prod/${p}/p/cost`)), ...pids.map((p) => db.doc(`pprice/${sup.id}_${p}`)));
    const np = pids.length;
    const P = new Map(pids.map((p, k) => [p, ps[k]])), C0 = new Map(pids.map((p, k) => [p, ps[np + k]])), PP = new Map(pids.map((p, k) => [p, ps[2 * np + k]]));
    const v = cfg.exists ? cfg.get('vat') : null;
    const vat = isNum(v) && v >= 0 && v <= 100 ? v : PC.VAT0;
    const br = d.br || NB;
    const addQ = new Map(), cost = new Map(), rows = [];
    for (const x of act) {
      const l = L[x.i], p = P.get(l.pid);
      if (!p || !p.exists) throw new HttpsError('not-found', `שורה ${x.i + 1}: המוצר לא נמצא`, { reason: 'no-prod' });
      const f = isNum(l.f) && l.f > 0 ? l.f : 1;
      const sq = r3(x.qty * f);
      addQ.set(l.pid, r3((addQ.get(l.pid) || 0) + sq));
      l.got = r3((l.got || 0) + x.qty);
      const pa = x.price != null ? x.price : (isNum(l.price) ? l.price : null);
      if (pa != null) cost.set(l.pid, { ex: Math.round((pa / f) * 100) / 100, pa, i: x.i });
      const row = { i: x.i, pid: l.pid, n: l.n || '', q: x.qty, sq, ord: l.qty, tot: l.got, dq: r3(l.got - l.qty) };
      if (isNum(l.price)) row.pe = l.price;
      if (pa != null) row.pa = pa;
      if (isNum(l.price) && pa != null) row.dp = Math.round((pa - l.price) * 100) / 100;
      rows.push(row);
    }
    // כתיבות
    const note = `הזמנת רכש #${d.no} · ${String(sup.name || '').slice(0, 60)}`;
    // 3.12.2026 (החלטת בעל העסק – קליטה מול הזמנת רכש גוברת): רישום הכמות שנקלטה לקיזוז בתמחור החשבונית (pricing.js)
    for (const r of rows) tx.set(db.doc(`porx/${id}_${reqId}_${r.i}`), { sup: String(sup.id || ''), pid: r.pid, br, q: r.sq, used: 0, op: true, po: id, no: d.no, rq: reqId, i: r.i, t: now });
    for (const [pid, q] of addQ) {
      const p = P.get(pid);
      const nq = r3(O.qOf(p.data(), br) + q);
      tx.update(p.ref, new FieldPath('q', br), nq, 'upd', now, 'lin', now, 'nc', FV().delete());
      tx.set(O.stockRef(db), { prod: pid, name: (p.get('name') || '').slice(0, 80), br, delta: q, why: 'in', po: id, no: d.no, note, by: w.uid, at: now });
    }
    for (const [pid, c] of cost) {
      const inc = PC.withVat(c.ex, vat);
      const cs = C0.get(pid), old = cs && cs.exists && isNum(cs.get('cost')) ? cs.get('cost') : null;
      if (old !== inc) {
        tx.set(db.doc(`prod/${pid}/p/cost`), { cost: inc, at: now, by: w.uid });
        tx.set(O.priceRef(db), { prod: pid, k: 'c', old, new: inc, src: 'po', po: id, by: w.uid, at: now });
      }
      if (sup.id) {
        const pp = PP.get(pid), o = pp && pp.exists ? pp.data() : null;
        const doc = { sup: sup.id, supN: String(sup.name || '').slice(0, 60), pid, n: (P.get(pid).get('name') || '').slice(0, 60), last: c.ex, lastAt: now, po: id, no: d.no };
        if (o && isNum(o.last) && o.last !== c.ex) Object.assign(doc, { prev: o.last, prevAt: o.lastAt || 0 });
        else if (o && isNum(o.prev)) Object.assign(doc, { prev: o.prev, prevAt: o.prevAt || 0 });
        tx.set(pp.ref, doc);
      }
    }
    const all = L.every((l) => (l.got || 0) >= l.qty);
    const st = all ? 'rcv' : 'part';
    tx.update(ref, { lines: L, st, upd: now });
    const dd = rows.filter((r) => r.dq || r.dp).map((r) => `${r.n}: ${r.dq ? (r.dq > 0 ? 'עודף ' : 'חסר ') + Math.abs(r.dq) : ''}${r.dq && r.dp ? ', ' : ''}${r.dp ? 'מחיר ' + (r.dp > 0 ? '+' : '') + r.dp : ''}`);
    tx.set(logRef(db, id), logData(w, 'recv', `נקלטו ${rows.length} שורות${inv ? ' · חשבונית ' + inv : ''} · ${ST_HE[st]}${dd.length ? ' · הפרשים: ' + dd.join('; ') : ''}`, now));
    res = { ok: true, id, st, rows, rq: reqId, dup: false };
    upLow = { pids: [...addQ.keys()], br };
    tx.set(mark, Object.assign({ t: now, by: w.uid, name: w.name, lines: rows, r: { st, rows, rq: reqId } }, inv ? { inv } : {}));
  });
  // G1 (21.12.2026): הקליטה העלתה את המלאי – סגירת התראת מלאי חסר פתוחה (lib/stock-min.js). כשל כאן לא מכשיל את הקליטה
  if (upLow && upLow.pids.length) { try { await require('./lib/stock-min').closeUp(db, upLow.pids, upLow.br, 'poRecv'); } catch (e) { logger.warn('poRecv: lowq close failed', { name: e && e.name, code: e && e.code }); } }
  return res;
}

// poImg({ id, rq, k, np, data }) – צילום חשבונית הספק לקליטה (po/{id}/rv/{rq}/p/{k}), בחלקים כמו piImg. רק אחרי הקליטה (rq קיים)
async function poImg(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'rq', 'k', 'np', 'data']);
  const id = O.idOf(input.id, 'הזמנת רכש');
  const rq = O.idOf(input.rq, 'קליטה');
  const { k, np, data } = input;
  if (!Number.isInteger(np) || np < 1 || np > IMG_MAX) throw bad('img-big', `הצילום גדול מדי (עד ${IMG_MAX} חלקים)`);
  if (!Number.isInteger(k) || k < 0 || k >= np) throw bad('bad-part', 'חלק לא תקין');
  if (typeof data !== 'string' || !data.length || data.length > IMG_CH) throw bad('img-big', `חלק בצילום: עד ${IMG_CH} תווים`);
  if (!IMG_CHARS.test(data) || (k === 0 && !IMG_HEAD.test(data))) throw bad('bad-img', 'הקובץ אינו תמונה');
  const db = T.tdb();
  const [s, r] = await Promise.all([db.doc('po/' + id).get(), db.doc(`po/${id}/rv/${rq}`).get()]);
  access(w, s.exists ? s.data() : null);
  if (!r.exists) throw new HttpsError('not-found', 'הקליטה לא נמצאה', { reason: 'no-rv' });
  await r.ref.collection('p').doc(String(k)).set({ data });
  if (k === np - 1) await r.ref.update({ np, img: Date.now() });
  return { ok: true, k, np };
}

// =====================================================================================
// קריאה: poList({ st?, sup? }) / poGet({ id, img? }) / poSuggest({ br? }) / poPdf({ id })
// =====================================================================================
const brief = (s) => { const d = s.data(); return { id: s.id, no: d.no, st: d.st, sup: d.sup || {}, br: d.br, n: (d.lines || []).length, total: d.total || 0, byName: d.byName || '', at: d.at, upd: d.upd }; };
async function poList(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['st', 'sup']);
  if (input.st != null && !ST.includes(input.st)) throw bad('bad-st', 'סטטוס לא מוכר');
  const db = T.tdb();
  let q = db.collection('po');
  if (input.sup != null) q = q.where('sup.id', '==', O.idOf(input.sup, 'ספק'));
  else if (input.st != null) q = q.where('st', '==', input.st);
  const ss = await q.limit(500).get();
  const L = ss.docs.map(brief).filter((x) => !w.mine || !x.br || x.br === NB || w.mine.includes(x.br)).sort((a, b) => (b.no || 0) - (a.no || 0));
  return { L, mgr: isMgr(w) };
}
// אליאקספרס סבב 2 שלב 5: כמה יחידות בהחזרה בכל שורה של הזמנת רכש שנוצרה מקנייה באליאקספרס (aexo.ret; שורות ממופות ב-ext.li). קריאה בלבד.
// t – כל ההחזרות שלא נדחו; nc – רק "לא הגיע" / "חסר בחבילה" (לא הגיעו פיזית)
async function aexRtOf(db, d) {
  const e = d.ext;
  if (!e || e.src !== 'aex' || !e.o || !Array.isArray(e.li)) return null;
  const s = await db.doc('aexo/' + e.o).get();
  const ret = ((s.exists && s.get('ret')) || []).filter((x) => x.st !== 'rej');
  const sum = (L) => e.li.map((i) => L.filter((x) => x.i === i).reduce((a, x) => a + x.qty, 0));
  return { t: sum(ret), nc: sum(ret.filter((x) => x.why === 'nar' || x.why === 'miss')) };
}
async function poGet(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'img']);
  const id = O.idOf(input.id, 'הזמנת רכש');
  const db = T.tdb();
  const s = await db.doc('po/' + id).get();
  access(w, s.exists ? s.data() : null);
  if (input.img != null) {
    const r = await db.doc(`po/${id}/rv/${O.idOf(input.img, 'קליטה')}`).get();
    const n = r.exists && Number.isInteger(r.get('np')) ? r.get('np') : 0;
    if (!n) throw new HttpsError('not-found', 'אין צילום לקליטה הזו', { reason: 'no-img' });
    const ps = await Promise.all([...Array(n).keys()].map((k) => r.ref.collection('p').doc(String(k)).get()));
    return { du: ps.map((p) => (p.exists ? p.get('data') || '' : '')).join('') };
  }
  const [lg, rv] = await Promise.all([s.ref.collection('log').orderBy('t', 'desc').limit(100).get(), s.ref.collection('rv').orderBy('t', 'desc').limit(50).get()]);
  const rt = await aexRtOf(db, s.data());
  return { ...(rt ? { rt } : {}), po: Object.assign({ id }, s.data()), log: lg.docs.map((x) => x.data()), rv: rv.docs.map((x) => { const r = x.data(); return { id: x.id, t: r.t, name: r.name || '', inv: r.inv || '', lines: r.lines || [], img: !!r.np }; }), mgr: isMgr(w) };
}

// הצעות להשלמת מלאי: זמין (q-r) מתחת לרף (min[br] ואחרת min['*']), או חוסר להזמנות פתוחות (r > q).
// כמות מומלצת (ביחידות מלאי) = (הרף − הזמין שאינו שמור) + החוסר להזמנות − מה שכבר בהזמנות רכש פתוחות לאותו סניף. ספקים: מחיר אחרון לכל ספק (pprice) + prod.sup
const OPEN_PO = ['wait', 'ok', 'sent', 'part'];
async function poSuggest(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['br']);
  const br = O.brOf(w, input.br, 'סניף');
  const db = T.tdb();
  const [ps, pp, po, cfg] = await Promise.all([db.collection('prod').get(), db.collection('pprice').limit(10000).get(), db.collection('po').where('st', 'in', OPEN_PO).limit(500).get(), db.doc('ordcfg/main').get()]);
  const v = cfg.exists ? cfg.get('vat') : null;
  const vat = isNum(v) && v >= 0 && v <= 100 ? v : PC.VAT0;
  const onOrd = new Map();
  for (const s of po.docs) {
    const d = s.data();
    if ((d.br || NB) !== br) continue;
    for (const l of d.lines || []) { const f = isNum(l.f) && l.f > 0 ? l.f : 1, left = Math.max(0, (l.qty || 0) - (l.got || 0)) * f; if (left > 0 && l.pid) onOrd.set(l.pid, r3((onOrd.get(l.pid) || 0) + left)); }
  }
  const sups = new Map();
  for (const s of pp.docs) { const d = s.data(); if (!d.pid) continue; if (!sups.has(d.pid)) sups.set(d.pid, []); sups.get(d.pid).push({ id: d.sup, name: d.supN || '', last: d.last, at: d.lastAt || 0 }); }
  const out = [];
  for (const s of ps.docs) {
    const p = s.data();
    if (p.on === false) continue;
    const q = O.qOf(p, br), r = O.rOf(p, br);
    const mn = p.min && typeof p.min === 'object' ? (isNum(p.min[br]) ? p.min[br] : isNum(p.min[MIN_ALL]) ? p.min[MIN_ALL] : null) : null;
    const short = r3(Math.max(0, r - q)), free = r3(Math.max(0, q - r));
    const below = mn != null && free < mn ? r3(mn - free) : 0;
    if (!short && !below) continue;
    const oo = onOrd.get(s.id) || 0;
    const rec = r3(Math.max(0, below + short - oo));
    const S = (sups.get(s.id) || []).sort((a, b) => b.at - a.at).slice(0, 5);
    out.push({ pid: s.id, n: p.name || '', q, r, min: mn, short, below, onOrd: oo, rec, sup: p.sup || '', sups: S, pk: p.pk || null, ct: p.ct || null });
  }
  // מחיר אחרון כשאין היסטוריה אצל אף ספק – העלות במלאי (לפני מע"מ) לתצוגה בלבד
  const need = out.filter((x) => !x.sups.length).slice(0, 300);
  if (need.length) {
    const cs = await db.getAll(...need.map((x) => db.doc(`prod/${x.pid}/p/cost`)));
    cs.forEach((c, k) => { if (c.exists && isNum(c.get('cost'))) need[k].cost = PC.noVat(c.get('cost'), vat); });
  }
  out.sort((a, b) => b.short - a.short || b.below - a.below || String(a.n).localeCompare(String(b.n), 'he'));
  return { L: out.slice(0, 500), br };
}

// poMin({ pid, br, min }) – רף מינימום למוצר: br = סניף, או '*' לכל הסניפים (בעסק בלי סניפים: '_'). min null = מחיקה. מנהל או עובד מורשה
async function poMin(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['pid', 'br', 'min']);
  const pid = O.idOf(input.pid, 'מוצר');
  const k = input.br === MIN_ALL ? MIN_ALL : O.brOf(w, input.br);
  if (k === MIN_ALL && w.mine) throw deny('manager-only', 'רף כללי לכל הסניפים – מנהל בלבד');
  const val = input.min == null || input.min === '' ? null : O.qtyOf(input.min, true);
  const db = T.tdb();
  const ref = db.doc('prod/' + pid);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-prod' });
    const old = s.get('min') && typeof s.get('min') === 'object' ? s.get('min')[k] : undefined;
    tx.update(ref, new FieldPath('min', k), val == null ? FV().delete() : val);
    tx.set(O.stockRef(db), { prod: pid, name: (s.get('name') || '').slice(0, 80), br: k === MIN_ALL ? NB : k, delta: 0, why: 'prod', note: `רף מינימום${k === MIN_ALL ? ' (כללי)' : ''}: ${old == null ? '—' : old} → ${val == null ? '—' : val}`, by: w.uid, at: Date.now() });
  });
  return { ok: true, pid, br: k, min: val };
}

// poPdf({ id }) → { no, name, b64 } – מסמך להזמנה מהספק (רק אחרי אישור). אותו מנוע של המסמכים ללקוח (lib/ar-pdf.js), טבלה בלי מע"מ
async function poPdf(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id']);
  const id = O.idOf(input.id, 'הזמנת רכש');
  const db = T.tdb();
  const s = await db.doc('po/' + id).get();
  access(w, s.exists ? s.data() : null);
  const d = s.data();
  if (!['ok', 'sent', 'part', 'rcv'].includes(d.st)) throw pre('not-approved', 'מסמך לספק – רק אחרי אישור מנהל');
  const AR = require('./ar')._core, PDF = require('./lib/ar-pdf');
  const cfg = await AR.cfgOf(db);
  const biz = await AR.bizOf(db, w, cfg);
  delete biz.bank; // פרטי הבנק שלנו לא שייכים להזמנת רכש לספק
  const brN = (w.branches.find((b) => b.id === d.br) || {}).name || '';
  const rows = (d.lines || []).map((l, i) => [String(i + 1), l.n || '', UNIT_HE[l.unit] || '', PDF.qtyTxt(l.qty), isNum(l.price) ? l.price : '', isNum(l.price) ? Math.round(l.qty * l.price * 100) / 100 : '']);
  const doc = { t: 'oc', title: 'הזמנת רכש', no: d.no, d: new Date(d.at || Date.now()).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }), biz,
    cust: { name: (d.sup && d.sup.name) || '', addr: brN ? 'לסניף: ' + brN : '' },
    table: { head: ['#', 'מוצר', 'יחידה', 'כמות', 'מחיר צפוי (לפני מע״מ)', 'סה״כ'], rows, num: [4, 5] },
    sums: d.total ? [['סה״כ צפוי לפני מע״מ', d.total]] : [], note: d.note || '' };
  const buf = await PDF.render(doc);
  return { no: d.no, name: `הזמנת רכש ${d.no}.pdf`, b64: buf.toString('base64') };
}

const FNS = { poSave, poAct, poRecv, poImg, poList, poGet, poSuggest, poMin, poPdf };
const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`po: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
const OPT = { poSuggest: { timeoutSeconds: 120, memory: '512MiB' }, poPdf: { timeoutSeconds: 120, memory: '512MiB' } };
for (const [k, fn] of Object.entries(FNS)) exports[k] = onCall(OPT[k] || {}, wrap(k, fn));
// לבדיקות בלבד (לא נספר כפונקציה)
Object.defineProperty(exports, '_core', { enumerable: false, value: Object.assign({ factor, ST, ST_HE, UNITS, MIN_ALL }, FNS) });
