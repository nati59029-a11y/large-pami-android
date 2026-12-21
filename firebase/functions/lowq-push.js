'use strict';
// התראת מלאי חסר (אליאקספרס סבב 1, שלב G1 – 21.12.2026). המסמך lowq/{pid}_{br} נכתב בתוך המכירה בקופה (pos-sale.js) רק כשהמכירה
// חצתה את המינימום (lib/stock-min.js), ונסגר (st 'done') בהחזרה / בקליטת רכש שהחזירו את המלאי, או ידנית (lowqDone).
//   lowqPush  – טריגר כתיבה על lowq/{id} (לארג' פעמי במצב legacy, בשורש).
//   lowqPushB – טריגר כתיבה על b/{bizId}/lowq/{id}.
//   שולח רק באירוע פתיחה חדש: מעבר אל 'open' (לפני: אין מסמך / לא open), או open→open כשמכירה אחרת (sale / at השתנו) חצתה שוב את המינימום
//   (המלאי עלה בינתיים בדרך שלא סגרה את ההתראה). רק כש-push:true (inv.minAlert = 'push' בזמן המכירה; ברירת המחדל), רק אם at בטווח 10 דקות.
//   'app' – בלי push; ההתראה מופיעה רק ברשימה (lowqList). שבת וחג (tk-time.js, quietAt) – בלי push (ההתראה נשארת ברשימה).
// מי מקבל: כל המנהלים (admins). כשאליאקספרס דלוק בעסק (התוספת aex – המתג היחיד, של מנהל־העל) – גם עובד פעיל עם aexu.lv ברמה "בקשת קנייה"
//   ומעלה (req / buy / free), וגם מי שהזמין את המוצר דרך אליאקספרס (aexl/{pid}.by – נכתב בשלב D), אם הוא עובד פעיל.
//   עובד עם סניפים משויכים (staff.br, מערך לא ריק) – רק התראות של הסניפים שלו; בלי שיוך – הכול. מנהל – הכול.
// data: { k:'lowq', id }, tag lowq_<id> (התראה חדשה על אותו מוצר וסניף מחליפה את הקודמת בטלפון). בלי ניסיון חוזר (לא לשלוח פעמיים).
// פונקציות (onCall): lowqList() – התראות פתוחות · lowqDone({ id }) – "טופל". למנהל, ולעובד עם הרשאת אליאקספרס "בקשה" ומעלה כשהתוספת דלוקה
//   (עובד – רק הסניפים שלו, כמו בהתראות).
// האוסף lowq סגור בחוקים (אין match) – קריאה וכתיבה רק מכאן ומ-pos-sale.js / po.js.
const { HttpsError } = require('firebase-functions/v2/https');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const logger = require('firebase-functions/logger');
const { NEW_REGION, onCall } = require('./lib/region');
const T = require('./lib/tenant');
const TK = require('./lib/tk-time');
const { requireStaff, inputObject } = require('./lib/roles');

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const NEW_MS = 10 * 60 * 1000;
const MAX_TO = 100;
const AEX_LV = ['req', 'buy', 'free']; // "בקשת קנייה" ומעלה

const clean = (v) => String(typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const isId = (u) => typeof u === 'string' && ID_RE.test(u);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isOpen = (d) => !!d && typeof d === 'object' && d.st === 'open';
// אירוע פתיחה חדש (מעבר אל open, או חציה חוזרת: open→open עם מכירה / זמן אחרים), push דלוק, ונוצר עכשיו (לא מסמך ישן שהועתק).
// עדכון של התראה פתוחה שאינו חציה חדשה (אותם sale ו-at) – לא נשלח
const again = (b, a) => !isOpen(b) || b.sale !== a.sale || b.at !== a.at;
const fresh = (b, a, now) => isOpen(a) && again(b, a) && a.push === true && isNum(a.at) && Math.abs(now - a.at) <= NEW_MS;
// סניפים משויכים לעובד: מערך לא ריק = רק הם; אחרת (אין שיוך) = הכול. br '_' (עסק בלי סניפים) – תמיד
const brsOf = (staff) => { const v = staff && staff.exists ? staff.get('br') : null; return Array.isArray(v) && v.length ? v.filter((x) => typeof x === 'string') : null; };
const brOk = (brs, br) => !brs || br === '_' || brs.includes(br);
const fmt = (v) => (isNum(v) ? String(Math.round(v * 1000) / 1000) : '?');
const msgOf = (d) => ({ title: 'מלאי חסר', body: cut(cut(clean(d.n), 80) || 'מוצר', 100) + ' · נשארו ' + fmt(d.q) + ' (מינימום ' + fmt(d.min) + ')' });

// אליאקספרס דלוק בעסק: התוספת aex (המתג היחיד – החלטת בעל העסק 21.12.2026; aexcfg.on בוטל)
const aexOn = (biz) => !!biz && !!biz.features && biz.features.aex === true;
// הנמענים: מנהלים + (כשאליאקספרס דלוק) עובדים פעילים ברמה req ומעלה + מי שהזמין את המוצר
async function toOf(db, biz, pid, br) {
  const on = aexOn(biz);
  const [ad, au, al] = await Promise.all([db.collection('admins').get(), on ? db.collection('aexu').get() : null, on && isId(pid) ? db.doc('aexl/' + pid).get() : null]);
  const adm = ad.docs.map((x) => x.id);
  const cand = [];
  if (au) for (const x of au.docs) if (AEX_LV.includes(x.get('lv'))) cand.push(x.id);
  const orderer = al && al.exists && isId(al.get('by')) ? al.get('by') : null;
  if (orderer && !adm.includes(orderer)) cand.push(orderer);
  const ids = [...new Set(cand.filter(isId))].filter((u) => !adm.includes(u)).slice(0, MAX_TO);
  const ss = ids.length ? await db.getAll(...ids.map((u) => db.doc('staff/' + u))) : [];
  const emp = ids.filter((u, i) => ss[i].exists && ss[i].get('active') === true && brOk(brsOf(ss[i]), br));
  return [...new Set(adm.filter(isId).concat(emp))].slice(0, MAX_TO);
}

async function fcmSend(tokens, msg, tag) {
  const { getMessaging } = require('firebase-admin/messaging');
  const RM = require('./secretary-remind')._core;
  const r = await getMessaging().sendEachForMulticast(RM.fcmPayload(tokens, msg, { data: { k: 'lowq' }, tag }));
  return r.responses.map((x, i) => ({ token: tokens[i], ok: x.success, code: x.error && x.error.code }));
}

// b / a = המסמך לפני / אחרי. opts – רק לבדיקות (send מדומה, now)
async function onLow(bizId, id, b, a, opts) {
  const o = opts || {};
  const now = o.now || Date.now();
  if (!fresh(b, a, now)) return { ok: true, r: 'skip' }; // לפני כל קריאה מהמסד
  if (!isId(String(id || '')) || (bizId && !T.BIZ_RE.test(String(bizId)))) return { ok: false, r: 'bad' };
  if (TK.quietAt(now)) return { ok: true, r: 'quiet' };
  const biz = await T.loadBiz(bizId || T.BIZ0);
  if (!biz || biz.status !== 'active') return { ok: false, r: 'biz' };
  if (!bizId && biz.dataRoot !== 'legacy') return { ok: false, r: 'not-legacy' };
  const prefix = bizId ? 'b/' + bizId + '/' : '';
  return T.runInBiz({ bizId: biz.bizId, prefix }, async () => {
    const db = T.tdb();
    const to = await toOf(db, biz, a.pid, a.br);
    const msg = Object.assign({ id }, msgOf(a));
    const RM = require('./secretary-remind')._core;
    const send = o.send || (process.env.FUNCTIONS_EMULATOR === 'true' ? null : fcmSend);
    let sent = 0;
    for (const u of to) {
      try {
        const toks = await RM.tokensOf(db, u);
        if (!toks.length) continue;
        if (!send) { sent++; continue; } // אמולטור בלי שליחה מדומה – רק ספירה
        const res = await send(toks, msg, 'lowq_' + id);
        if (res.some((r) => r.ok)) sent++;
        await RM.dropTokens(db, u, res.filter((r) => !r.ok && RM.BAD_TOKEN.includes(r.code)).map((r) => r.token));
      } catch (e) {
        logger.warn('lowqPush: push failed', { bizId: biz.bizId, name: e && e.name, code: e && e.code });
      }
    }
    return { ok: true, k: 'lowq', n: to.length, sent };
  });
}

// ---------- רשימה ו"טופל" ----------
const deny = (reason, msg) => new HttpsError('permission-denied', msg, { reason });
const bad = (reason, msg) => new HttpsError('invalid-argument', msg, { reason });
async function who(request) {
  const w = await requireStaff(request, {});
  const db = T.tdb();
  if (w.role === 'manager') return Object.assign(w, { mgr: true, db, brs: null });
  if (aexOn(w.biz)) {
    const u = await db.doc('aexu/' + w.uid).get();
    if (u.exists && AEX_LV.includes(u.get('lv'))) return Object.assign(w, { mgr: false, db, brs: brsOf(w.staff) });
  }
  throw deny('no-perm', 'אין לך הרשאה להתראות מלאי חסר');
}
const noKeys = (input, keys) => { for (const k of Object.keys(input)) if (!keys.includes(k)) throw bad('bad-input', 'קלט לא תקין'); };
const pub = (s) => { const d = s.data(); return { id: s.id, pid: d.pid || '', br: d.br || '_', n: d.n || '', q: isNum(d.q) ? d.q : null, min: isNum(d.min) ? d.min : null, at: d.at || 0 }; };

// G2 (21.12.2026) "להזמין שוב": כשאליאקספרס דלוק – לכל שורה עם קנייה קודמת (aexl/{pid}) ax = { n, url?, at, way }.
//   way = הכמות בשורה של המוצר בקנייה האחרונה (aexo/{aexl.o}) שעוד לא סומנה "הגיע" (בדרך); 0 אם הגיעה / לא נמצאה. unit = מחיר ליחידה שם (אגורות), אם יש. תוספת בלבד – שדות קיימים לא משתנים.
//   כשל בקריאה – הרשימה חוזרת בלי ax (לא מכשיל).
async function withAx(w, L) {
  if (!L.length || !aexOn(w.biz)) return;
  try {
    const pids = [...new Set(L.map((x) => x.pid).filter(isId))];
    if (!pids.length) return;
    const ls = await w.db.getAll(...pids.map((p) => w.db.doc('aexl/' + p)));
    const ax = new Map();
    ls.forEach((s, i) => { if (s.exists) ax.set(pids[i], s.data()); });
    const oids = [...new Set([...ax.values()].map((a) => a.o).filter(isId))];
    const os = oids.length ? await w.db.getAll(...oids.map((o) => w.db.doc('aexo/' + o))) : [];
    const om = new Map(os.filter((s) => s.exists).map((s) => [s.id, s.data()]));
    for (const x of L) {
      const a = ax.get(x.pid);
      if (!a) continue;
      const o = isId(a.o) ? om.get(a.o) : null;
      const ol = o && Array.isArray(o.lines) ? o.lines.filter((l) => l && l.pid === x.pid) : [];
      const way = ol.filter((l) => !l.arrAt && isNum(l.qty)).reduce((t, l) => t + l.qty, 0);
      const unit = ol.length && Number.isInteger(ol[0].unit) && ol[0].unit > 0 ? ol[0].unit : null;
      x.ax = Object.assign({ n: String(a.n || x.n || '').slice(0, 120), at: isNum(a.at) ? a.at : 0, way }, typeof a.url === 'string' ? { url: a.url } : {}, unit ? { unit } : {});
    }
  } catch (e) {
    logger.warn('lowqList: aexl read failed', { name: e && e.name, code: e && e.code });
  }
}
// lowqList() → { L:[{ id, pid, br, n, q, min, at, ax? }], mgr } – פתוחות, החדשות קודם (עד 300)
async function lowqList(request) {
  const w = await who(request);
  noKeys(inputObject(request), []);
  const q = await w.db.collection('lowq').where('st', '==', 'open').limit(300).get();
  const L = q.docs.map(pub).filter((x) => brOk(w.brs, x.br)).sort((x, y) => y.at - x.at);
  await withAx(w, L);
  return { L, mgr: w.mgr };
}
// lowqDone({ id }) – "טופל": open ← done (by, name). כבר סגורה – בלי שינוי (dup)
async function lowqDone(request) {
  const w = await who(request);
  const input = inputObject(request);
  noKeys(input, ['id']);
  if (!isId(input.id)) throw bad('bad-id', 'התראה לא תקינה');
  const ref = w.db.doc('lowq/' + input.id);
  let dup = false;
  await w.db.runTransaction(async (tx) => {
    dup = false;
    const s = await tx.get(ref);
    if (!s.exists || !brOk(w.brs, s.get('br') || '_')) throw new HttpsError('not-found', 'ההתראה לא נמצאה', { reason: 'not-found' }); // סניף אחר – כאילו לא קיימת
    if (s.get('st') !== 'open') { dup = true; return; }
    const name = String((w.staff && w.staff.exists && w.staff.get('name')) || (w.mgr ? 'מנהל' : 'עובד')).slice(0, 60);
    tx.update(ref, { st: 'done', dAt: Date.now(), dBy: w.uid, dN: name });
  });
  return { ok: true, id: input.id, dup };
}

const FNS = { lowqList, lowqDone };
const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`lowq: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
for (const [k, fn] of Object.entries(FNS)) exports[k] = onCall({}, wrap(k, fn));

const OPTS = { region: NEW_REGION, retry: false, timeoutSeconds: 60, memory: '256MiB', maxInstances: 5 };
const fail = (e) => { logger.error('lowqPush failed', { reason: 'internal', name: e && e.name, code: e && e.code }); };
const dataOf = (s) => (s && typeof s.data === 'function' && s.exists !== false ? s.data() : null);
const runLow = (bizId, ev, opts) => Promise.resolve().then(() => onLow(bizId, ev.params.id, dataOf(ev.data && ev.data.before), dataOf(ev.data && ev.data.after), opts)).catch(fail);
exports.lowqPush = onDocumentWritten(Object.assign({ document: 'lowq/{id}' }, OPTS), (ev) => runLow(null, ev));
exports.lowqPushB = onDocumentWritten(Object.assign({ document: 'b/{bizId}/lowq/{id}' }, OPTS), (ev) => {
  if (!T.BIZ_RE.test(String(ev.params.bizId || ''))) return null;
  return runLow(ev.params.bizId, ev);
});
Object.defineProperty(exports, '_core', { enumerable: false, value: Object.assign({ onLow, runLow, msgOf, fresh, toOf, aexOn, brOk, NEW_MS, AEX_LV }, FNS) });
