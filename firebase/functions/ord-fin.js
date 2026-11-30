'use strict';
// 30.11.2026 (משימה 2026-11-30_תהליך-הזמנה-לקוח-עסקי): תהליך הזמנה ללקוח עסקי בשוטף (cust.wholesale + תנאי תשלום שאינם מיידי).
//   "טופל" בסוף הליקוט: תצוגה מקדימה של חשבונית המס (orderInvPv – בלי מספר ובלי כתיבה), ורק אחרי "אשר והפק" (orderPickFin):
//   חשבונית מס על מה שנשאר בהזמנה אחרי הליקוט (מוצר חסר – כבר הוסר מההזמנה), שליחה ללקוח בערוץ שבכרטיס שלו, והזמנה במצב out ("ממתין למשלוח").
//   "הגיע" (orderArrived): out → done. מנהל, או עובד עם המתג dlv ("שליח – מסמן הגיע", כבוי כברירת מחדל). dlvList – רשימת המשלוחים לשליח.
//
// נתונים (תוספות בלבד, בלי מיגרציה; הזמנה ישנה / לקוח פרטי / לקוח מיידי – בלי שינוי):
//   ord/{id}.pkf = { at, by, miss } – "טופל": החשבונית הופקה בסוף הליקוט (miss = מספר המוצרים שחסרו). status:'out' + pkf = "ממתין למשלוח".
//   ord/{id}.dlv = { at, by } – "הגיע" (orderArrived).
//   ord/{id}.inv – כמו בשלב 4 (lib/ar-doc.js). הזמנה עם inv לא מקבלת חשבונית נוספת (גם לא כשהסטטוס משתנה אחר כך).
// עריכה בתצוגה המקדימה: lines [{ n, q, p, k? }] – מנהל הכול; עובד רק כמות של שורה מקורית (0 עד הכמות שלוקטה) (k = מיקום השורה המקורית – שומר את המוצר ואת סניף המקור לזיכוי), disc (אחוז).
//   החשבונית שמופקת = בדיוק מה שאושר: התצוגה מחזירה sig (חתימה על השורות, הסכומים, גרסת ההזמנה וסדרת המספור), וההפקה מחשבת אותה מחדש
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

// לקוח עסקי בשוטף – רק לו התהליך החדש
const bizTerms = (c) => !!(c && c.wholesale === true && AC.termsOfCust(c).b !== 'imm');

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
    else miss.push({ n: String(b.n || '').slice(0, 80), qty: isNum(b.qty) ? b.qty : 0 });
  }
  const have = (Array.isArray(d.items) ? d.items : []).map(keyOf);
  if (!have.length || JSON.stringify(exp.sort()) !== JSON.stringify(have.sort())) throw C.pre('pick-items', 'פריטי ההזמנה לא תואמים לסימוני המלאי. סמנו מלאי מחדש');
  return miss;
}

// שורות שנערכו בתצוגה המקדימה. k = מיקום השורה המקורית (ARD.ordLines) – המוצר וסניף המקור עוברים ממנה (לא מהקלט). כמות 0 = השורה יורדת.
// מנהל: הכול (כמות, מחיר, תיאור, שורה חדשה). עובד (החלטת בעל העסק 30.11.2026): רק כמות של שורה מקורית, בין 0 לכמות שלוקטה – בלי מחיר, תיאור או שורה חדשה
function finLines(v, orig, isMgr) {
  if (!Array.isArray(v) || !v.length || v.length > MAX_LINES) throw C.bad('bad-lines', `שורות: 1 עד ${MAX_LINES}`);
  const used = new Set();
  const out = v.map((x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw C.bad('bad-lines', 'שורה לא תקינה');
    C.onlyKeys(x, ['n', 'q', 'p', 'k'], 'שורה');
    if (!isNum(x.q) || x.q < 0 || x.q > 100000 || Math.abs(x.q * 1000 - Math.round(x.q * 1000)) > 1e-6) throw C.bad('bad-lines', 'כמות: מספר לא שלילי, עד 3 ספרות אחרי הנקודה');
    if (!isNum(x.p) || Math.abs(x.p) > 1000000 || Math.abs(x.p * 100 - Math.round(x.p * 100)) > 1e-6) throw C.bad('bad-lines', 'מחיר: עד שתי ספרות אחרי הנקודה, ועד ₪1,000,000');
    const q = Math.round(x.q * 1000) / 1000, p = Math.round(x.p * 100) / 100;
    let o = null;
    if (x.k !== undefined && x.k !== null) {
      if (!Number.isInteger(x.k) || x.k < 0 || x.k >= orig.length || used.has(x.k)) throw C.bad('bad-lines', 'שורה מקורית לא תקינה');
      used.add(x.k);
      o = orig[x.k];
    }
    if (!isMgr && (!o || x.n !== o.n || Math.round(p * 100) !== Math.round(Number(o.p) * 100) || q > o.q)) throw C.deny('manager-only', 'עובד יכול לשנות רק כמות (עד הכמות שלוקטה). מחיר, תיאור ושורה חדשה – מנהל בלבד');
    // תיאור שלא השתנה – כמו בהזמנה (בלי בדיקת הטקסט מחדש); תיאור חדש / שורה חדשה – נבדק (אורך, בלי מספר כרטיס)
    const n = o && x.n === o.n ? o.n : C.txt(x.n, 120, 'bad-lines', 'תיאור השורה', true);
    const l = { n, q, p, u: '' };
    if (o) {
      if (o.pid) l.pid = o.pid;
      if (o.fr) l.fr = o.fr;
      if (o.u && o.q === q) l.u = o.u;
    }
    return l;
  }).filter((l) => l.q > 0);
  if (!out.length) throw C.bad('bad-lines', 'לא נשארו שורות בחשבונית. לביטול ההזמנה – "ביטול הזמנה"');
  return out;
}
function discOf(v) {
  if (v === undefined) return undefined;
  if (v === null || v === 0) return 0;
  if (!isNum(v) || v < 0 || v > 100 || Math.abs(Math.round(v * 100) - v * 100) > 1e-6) throw C.bad('bad-disc', 'הנחה כללית: אחוז בין 0 ל-100');
  return v;
}
const sigOf = (d, B, body) => crypto.createHash('sha256').update(JSON.stringify([d.upd || 0, B.ser, body.vm, body.rate, body.disc || 0, body.net, body.vat, body.gross, body.note || '',
  body.lines.map((l) => [l.n, l.q, l.p, l.u || '', l.pid || '', l.fr || ''])])).digest('hex').slice(0, 20);

// התכנון המשותף לתצוגה ולהפקה – קריאות בלבד (בתוך טרנזקציה). edit = שורות/הנחה מהמנהל (או null)
async function plan(tx, db, w, s, edit) {
  const d = s.data();
  if (d.status === 'cancel') throw C.pre('locked', 'ההזמנה בוטלה');
  if (d.status !== 'work' || d.shp) throw C.pre('bad-status', 'אפשר לסיים טיפול רק בהזמנה במצב "בטיפול"');
  if (!d.vm) throw C.pre('no-vm', 'הזמנה ישנה – בלי חשבונית בסוף הליקוט');
  const B = new ARD.Book(tx, db, w);
  await B.init();
  if (!B.on) throw C.pre('ar-off', 'מסמכים ללקוח כבויים. מנהל מפעיל אותם בהגדרות ההזמנות');
  const cid = typeof d.custId === 'string' && C.ID_RE.test(d.custId) ? d.custId : '';
  const c = cid ? await B.needCust(cid) : null;
  if (!c || !c.data || !bizTerms(c.data)) throw C.pre('not-biz', 'חשבונית בסוף הליקוט – רק ללקוח עסקי בשוטף');
  const miss = pickState(d);
  await B.needSeq('inv');
  let body;
  if (!edit) {
    const ob = ARD.ordBody(B, d, s.id, c, 'inv');
    if (ob.err) throw C.pre(ob.err, 'סכום ההזמנה לא תואם. פנו למנהל');
    body = ob.body;
  } else {
    const orig = ARD.ordLines(d);
    const lines = edit.lines ? finLines(edit.lines, orig, w.role === 'manager') : orig;
    const vm = d.vm === 'ex' ? 'ex' : 'inc';
    const rate = B.rateOf(d.vr);
    const disc = edit.disc !== undefined ? edit.disc : (isNum(d.disc) && d.disc > 0 ? d.disc : 0);
    const sm = AC.docSums(lines, vm, rate, disc);
    if (!(sm.gross > 0) || sm.gross > 100000000) throw C.bad('bad-amt', 'סכום החשבונית: גדול מ-0 ועד ₪1,000,000');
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
  return { b64: Buffer.from(buf).toString('base64'), sig: p.sig, lines: p.body.lines.map((l) => ({ n: l.n, q: l.q, p: l.p, u: l.u || '' })), vm: p.body.vm, rate: p.body.rate,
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
    const r = p.B.issue('inv', p.body);
    p.B.offset(r, open);
    p.B.flush();
    const now = Date.now();
    tx.update(ref, { inv: { id: r.id, no: r.d.no, t: 'inv', draft: r.d.draft }, status: 'out', pkf: { at: now, by: w.uid, miss: p.miss.length },
      'pk.st': 'ok', 'pk.fin': C.pickFin(p.d), upd: now });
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
  const q = await T.tdb().collection('ord').where('status', '==', 'out').limit(DLV_MAX).get();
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
Object.defineProperty(exports, '_core', { enumerable: false, value: { bizTerms, pickState, finLines, sigOf, missTxt } });
