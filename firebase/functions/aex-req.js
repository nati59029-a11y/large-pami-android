'use strict';
// אליאקספרס – סבב 1, שלב D (21.12.2026): בקשת קנייה, אישור מנהל, פתיחת מסך התשלום, דיווח "בוצעה קנייה" ומעקב משלוח.
// בלי מפתחות API של אליאקספרס: הבקשה נבנית מקישור למוצר שהעובד מדביק + שם, כמות, מחיר ליחידה (אגורות – המסך ממיר משקלים), וריאציה, סניף.
// כל הנתיבים תחת b/{bizId}/ (T.tdb()). האוספים סגורים לגמרי בחוקים (אין match); קריאה וכתיבה רק דרך הפונקציות כאן. תוספת aex חייבת להיות דלוקה.
// כל הסכומים באגורות (מספרים שלמים). התקרות – limitOf / effOf / cfgOf של aex.js (שלב B).
//
//   aexr/{id}   בקשת קנייה. id = reqId מהמכשיר (פעם אחת – לחיצה כפולה / רשת חלשה לא יוצרות כפילות).
//               { st, by, byName, byMgr, br, lines:[{ n, url?, var?, qty, unit, est, cat?, stock, pid? }], est, item, note,
//                 need:'ok'|'apr', why?, apr (הסכום המאושר), ap?:{by,name,at}, rej?:{by,name,at,why}, res?:{ amt, mk }, o?, done?, sh?:[st], at, upd }
//               st: wait (ממתין לאישור) / ok (אפשר לשלם) / open (מסך התשלום נפתח – הסכום שמור בניצול החודשי) / done (בוצעה קנייה) / rej (נדחה) / cx (בוטל)
//   aexr/{id}/log/{k}  { t, by, name, act, note } – כל שינוי
//   aexo/{id}   קנייה שבוצעה (id = id הבקשה – קנייה אחת לבקשה).
//               { req, no, by, byName, br, lines:[{ n, url?, var?, qty, unit, amt, cat?, stock, pid?, sh:{ st, tn, note, at, by }, arrAt?, arrBy? }],
//                 paid, apr, cur:'ILS', over?:{ why, pct?, apr, paid }, h:[{ i, st?, tn?, note?, at, by, name }], at, mk }
//               שלב F: fin:{ n, at } – נכתבו שורות הוצאה לתור (aexx, lib/aex-fin.js); po – הזמנת הרכש לשורות "למלאי"; ret:[...] – החזרות (aex-fin.js). arrAt בשורה = הגיע (לקליטה).
//   aexm/{uid}_{YYYY-MM} { sum } – ניצול חודשי של מי שביקש: aexStart מוסיף את הסכום המאושר (שמירה), aexDone מחליף בסכום ששולם, ביטול / "לא בוצעה" משחרר.
//   aexl/{pid}  { by, o, n, url?, at } – הקנייה האחרונה של מוצר "למלאי" (למי לשלוח התראת מלאי חסר – lowq-push.js; "להזמין שוב").
// מי: עובד – רק הבקשות והקניות של עצמו (רשימה, פרטים, ביטול, דיווח, מעקב). יצירה ופתיחת מסך התשלום – רק ברמה req/buy/free (aexu).
//     מנהל – הכול בעסק שלו (כל הסניפים), ורק הוא מאשר / דוחה / משנה כמות. הפרדה בין עסקים – T.tdb() של העסק של המשתמש בלבד.
// מעקב משלוח (ידני): הוזמן / נשלח / בדרך / הגיע לארץ / בסניף דואר / הגיע + מספר מעקב + הערה, עם היסטוריה (מי ומתי). "הגיע" – מי שביקש או מנהל;
//   אחרי "הגיע" רק מנהל מחזיר למצב אחר.
// סבב 2 שלב 2 – "מאושר מראש" (aexcfg/pre, aex.js): כל השורות מתאימות לרשימת המנהל (מספר המוצר בקישור, כמות לכל קנייה, מחיר ליחידה, סניף / מוצר קטלוג אם הוגדרו)
//   ועובד ברמה req / buy → "אפשר לשלם" בלי אישור ובלי תקרת מוצר / קנייה; התקרה החודשית ו-NN_MAX עדיין חלים. נשמר pre:[מספר המוצר לכל שורה].
//   העובד לא מסמן בעצמו – השרת בודק מול הרשימה ב-aexReq, שוב ב-aexStart (מול הרשימה הנוכחית), וב-aexDone המחיר ליחידה בפועל נבדק מול המחיר המאושר מראש.
// קנייה חריגה: הסכום ששולם גבוה מהמאושר ביותר מ-5% (או קנייה שאושרה אוטומטית ועוברת את התקרה) – over נרשם + התראה למנהלים. אי אפשר לחסום – הכסף כבר שולם.

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const logger = require('firebase-functions/logger');
const T = require('./lib/tenant');
const { requireStaff, inputObject } = require('./lib/roles');
const O = require('./orders')._core;
const X = require('./aex')._core;
const F = require('./lib/aex-fin');

const { bad, deny } = O;
const nf = () => new HttpsError('not-found', 'הבקשה לא נמצאה', { reason: 'not-found' });
const badSt = (msg) => new HttpsError('failed-precondition', msg, { reason: 'bad-st' });
const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
const CAN = ['req', 'buy', 'free']; // רמות שמותר להן לבקש ולשלם ("חיפוש והשוואה" – לא)
const MAX_LINES = 30, QTY_MAX = 999, OVER_PCT = 5, LIST_MAX = 300, H_MAX = 200;
// "לא בוצעה קנייה" / ביטול אחרי פתיחת מסך התשלום (בידי עובד) – נספרים בחודש (aexm.nn). מעל NN_MAX בחודש – כל בקשה חדשה של העובד דורשת אישור מנהל עד סוף החודש
const NN_MAX = 2;
const Q_MAX = 30, MSG_MAX = 300; // שאלה ותשובה: הודעות לבקשה, תווים להודעה
const WHY_HE = { item: 'מחיר ליחידה מעל התקרה', buy: 'מעל תקרת קנייה', mon: 'מעל התקרה החודשית', lv: 'אין הרשאה', pct: `יותר מ-${OVER_PCT}% מעל המאושר`, nn: `יותר מ-${NN_MAX} "לא בוצעה" החודש`, again: 'פתיחה חוזרת אחרי "לא בוצעה"' };
const SHIP = ['ord', 'sent', 'way', 'il', 'post', 'arr'];
const SHIP_HE = { ord: 'הוזמן', sent: 'נשלח', way: 'בדרך', il: 'הגיע לארץ', post: 'בסניף דואר', arr: 'הגיע' };
const ST_HE = { wait: 'ממתין לאישור', ok: 'אפשר לשלם', open: 'בתשלום', done: 'בוצעה קנייה', rej: 'נדחה', cx: 'בוטל' };
// קישור למוצר: רק https, ורק אליאקספרס – הדומיינים של aliexpress מתוך app-source/www/aex-browser.js (HOSTS), הדומיין או תת־דומיין.
// alipay.com / alipayplus.com (דפי התשלום) ו-login/passport של alibaba – לא קישור למוצר, ולכן לא כאן.
const AEX_HOSTS = ['aliexpress.com', 'aliexpress.us', 'aliexpress.ru'];
const TN_RE = /^[A-Za-z0-9-]{4,40}$/; // מספר מעקב
const NO_RE = /^[A-Za-z0-9-]{4,30}$/; // מספר הזמנה באליאקספרס (ספרות ארוכות – לא עובר דרך txt, שחוסם רצף ספרות כמו מספר כרטיס)

// ---------- עזר טהור ----------
function urlOf(v) {
  if (typeof v !== 'string' || !v.trim() || v.length > 1000) throw bad('bad-url', 'קישור למוצר: כתובת https של אליאקספרס');
  let u;
  try { u = new URL(v.trim()); } catch (e) { throw bad('bad-url', 'קישור למוצר: כתובת https של אליאקספרס'); }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !AEX_HOSTS.some((a) => h === a || h.endsWith('.' + a))) throw bad('bad-url', 'קישור למוצר: רק כתובת https של אליאקספרס');
  return u.toString();
}
const qtyIn = (v) => { if (!isInt(v) || v < 1 || v > QTY_MAX) throw bad('bad-qty', `כמות: מספר שלם 1 עד ${QTY_MAX}`); return v; };
// שורה מהמכשיר → שורה שמורה. pid נבדק מול הקטלוג אחר כך (בטרנזקציה)
function lineIn(l) {
  if (!l || typeof l !== 'object' || Array.isArray(l)) throw bad('bad-line', 'שורה לא תקינה');
  O.onlyKeys(l, ['n', 'url', 'var', 'qty', 'unit', 'cat', 'stock', 'pid'], 'שורה');
  const url = l.url == null || l.url === '' ? null : urlOf(l.url);
  const n = O.txt(l.n, 120, 'bad-name', 'שם המוצר', !url) || 'מוצר מאליאקספרס';
  const qty = qtyIn(l.qty);
  const unit = X.agIn(l.unit, 'מחיר ליחידה');
  if (unit < 1) throw bad('bad-amount', 'מחיר ליחידה – חובה'); // מחיר 0 היה עוקף את התקרות
  if (l.stock != null && typeof l.stock !== 'boolean') throw bad('bad-line', 'למלאי: כן / לא');
  const stock = l.stock === true;
  if (l.pid != null && l.pid !== '' && !stock) throw bad('bad-line', 'מוצר מהקטלוג – רק בשורה "למלאי"');
  const o = { n, qty, unit, est: unit * qty, stock };
  if (url) o.url = url;
  const vr = O.txt(l.var, 80, 'bad-var', 'וריאציה'); if (vr) o.var = vr;
  const cat = O.txt(l.cat, 40, 'bad-cat', 'קטגוריה'); if (cat) o.cat = cat;
  if (stock && l.pid != null && l.pid !== '') o.pid = O.idOf(l.pid, 'מוצר');
  return o;
}
function linesIn(v) {
  if (!Array.isArray(v) || !v.length || v.length > MAX_LINES) throw bad('bad-lines', `שורות: 1 עד ${MAX_LINES}`);
  return v.map(lineIn);
}
const sumOf = (L) => L.reduce((s, l) => s + l.est, 0);
const itemOf = (L) => L.reduce((m, l) => Math.max(m, l.unit), 0);
// חלוקת הסכום ששולם לשורות לפי המשוער (השארית בשורה האחרונה) – כשלא נשלח סכום לכל שורה
function split(paid, L) {
  const est = sumOf(L);
  const out = L.map((l) => Math.floor(est > 0 ? (paid * l.est) / est : paid / L.length));
  out[out.length - 1] += paid - out.reduce((s, a) => s + a, 0);
  return out;
}
// סכום לכל שורה מהמכשיר: שורה אחת לכל שורה בבקשה, וסכומן = הסכום ששולם
function amtsIn(v, paid, L) {
  if (v == null) return split(paid, L);
  if (!Array.isArray(v) || v.length !== L.length) throw bad('bad-lines', 'סכום לכל שורה – לכל השורות');
  const out = new Array(L.length).fill(null);
  for (const x of v) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw bad('bad-line', 'שורה לא תקינה');
    O.onlyKeys(x, ['i', 'amt'], 'שורה');
    if (!isInt(x.i) || x.i < 0 || x.i >= L.length || out[x.i] != null) throw bad('bad-line', 'שורה לא תקינה');
    out[x.i] = X.agIn(x.amt, 'סכום השורה');
  }
  if (out.reduce((s, a) => s + a, 0) !== paid) throw bad('bad-amount', 'סכום השורות שונה מהסכום ששולם');
  return out;
}
// קנייה חריגה: יותר מ-5% מעל המאושר (בדיוק 5% – לא חריגה). אגורות שלמות – בלי שגיאת עיגול
function overOf(paid, apr) {
  if (!(paid > apr)) return null;
  if (!(apr > 0)) return { why: 'pct', pct: null, apr, paid };
  if (paid * 100 <= apr * (100 + OVER_PCT)) return null;
  return { why: 'pct', pct: Math.round(((paid - apr) * 10000) / apr) / 100, apr, paid };
}
const shek = (a) => (a / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪';

// ---------- הרשאות ----------
const isMgr = (w) => w.role === 'manager';
async function who(request) {
  const w = await O.withBr(await requireStaff(request, { feature: 'aex' }));
  w.mgr = isMgr(w);
  w.name = w.name || (w.mgr ? 'מנהל' : 'עובד');
  w.db = T.tdb();
  return w;
}
// הרמה של העובד עכשיו (מנהל – free). u = מסמך aexu (snapshot)
const effNow = (mgr, u, cfg) => X.effOf(u && u.exists ? u.data() : null, cfg, mgr);
async function canAsk(w, tx) {
  if (w.mgr) return;
  const u = await (tx ? tx.get(w.db.doc('aexu/' + w.uid)) : w.db.doc('aexu/' + w.uid).get());
  if (!u.exists || !CAN.includes(u.get('lv'))) throw deny('no-perm', 'אין לך הרשאה לבקשת קנייה באליאקספרס. פנו למנהל.');
}
// הבקשה של העובד עצמו או מנהל. בקשה של אחר – כאילו לא קיימת
function mine(w, r) { if (!r.exists || (!w.mgr && r.get('by') !== w.uid)) throw nf(); return r.data(); }
const logData = (w, act, note) => ({ t: Date.now(), by: w.uid, name: w.name, act, note: String(note || '').slice(0, 300) });
const logAdd = (tx, w, id, act, note) => tx.set(w.db.collection(`aexr/${id}/log`).doc(), logData(w, act, note));
const mRef = (db, uid, mk) => db.doc(`aexm/${uid}_${mk}`);
const sumIn = (s) => (s && s.exists && isInt(s.get('sum')) ? s.get('sum') : 0);
const nnIn = (s) => (s && s.exists && isInt(s.get('nn')) ? s.get('nn') : 0);

// ---------- התראות (FCM, דרך pushTo של daily-rep.js). בבדיקות – HOOK.send מדומה ----------
const HOOK = { send: null };
const emuSend = async (toks) => toks.map((t) => ({ token: t, ok: true })); // אמולטור בלי שליחה מדומה – רק ספירה
async function push(w, to, msg) {
  const ids = [...new Set(to)].filter((u) => typeof u === 'string' && u && u !== w.uid);
  if (!ids.length) return 0;
  try {
    const send = HOOK.send || (process.env.FUNCTIONS_EMULATOR === 'true' ? emuSend : null);
    return await require('./daily-rep')._core.pushTo(w.db, ids, Object.assign({ k: 'aex' }, msg), send ? { send } : {}, w.bizId);
  } catch (e) {
    logger.warn('aex: push failed', { bizId: w.bizId, name: e && e.name, code: e && e.code });
    return 0;
  }
}
async function pushMgrs(w, msg) {
  try {
    const s = await w.db.collection('admins').limit(30).get();
    return await push(w, s.docs.map((d) => d.id), msg);
  } catch (e) { logger.warn('aex: admins failed', { name: e && e.name, code: e && e.code }); return 0; }
}
const firstN = (r) => (r.lines && r.lines[0] ? String(r.lines[0].n).slice(0, 40) : 'מוצר') + (r.lines && r.lines.length > 1 ? ` ועוד ${r.lines.length - 1}` : '');

// =====================================================================================
// aexReq({ reqId, br?, lines:[{ n?, url?, var?, qty, unit, cat?, stock?, pid? }], note? }) → { ok, id, st, need, why?, est, dup? }
// בתוך התקרה – st 'ok' ("אפשר לשלם"); מעבר – st 'wait' + התראה למנהלים. מנהל – תמיד ok.
// =====================================================================================
async function aexReq(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['reqId', 'br', 'lines', 'note']);
  const id = O.reqIdOf(input);
  const br = O.brOf(w, input.br);
  const lines = linesIn(input.lines);
  const note = O.txt(input.note, 300, 'bad-note', 'הערה');
  const est = sumOf(lines), item = itemOf(lines);
  X.agIn(est, 'סכום הקנייה');
  const db = w.db, ref = db.doc('aexr/' + id), mk = X.monKey();
  const pids = [...new Set(lines.filter((l) => l.pid).map((l) => l.pid))];
  let out;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (s.exists) {
      if (s.get('by') !== w.uid) throw bad('bad-req', 'מזהה בקשה תפוס');
      out = { ok: true, id, st: s.get('st'), need: s.get('need'), why: s.get('why') || null, est: s.get('est'), dup: true };
      return;
    }
    const [cs, us, ms, pr, ...ps] = await Promise.all([tx.get(db.doc('aexcfg/main')), w.mgr ? null : tx.get(db.doc('aexu/' + w.uid)), tx.get(mRef(db, w.uid, mk)), w.mgr ? null : tx.get(db.doc('aexcfg/pre')),
      ...pids.map((p) => tx.get(db.doc('prod/' + p)))]);
    ps.forEach((p, i) => { if (!p.exists) throw bad('bad-pid', 'מוצר מהקטלוג לא נמצא: ' + pids[i]); });
    const cfg = X.cfgOf(cs.exists ? cs.data() : null);
    // סבב 2 שלב 3: כשהמנהל הגדיר סוגי מוצרים – cat (סוג המוצר) חייב להיות אחד מהם, או ריק. בלי רשימה – טקסט חופשי כמו קודם
    if (cfg.ty.length) {
      const tn = new Set(cfg.ty.map((t) => t.n));
      const b0 = lines.find((l) => l.cat && !tn.has(l.cat));
      if (b0) throw bad('bad-cat', `סוג המוצר "${b0.cat}" לא ברשימת הסוגים. בחרו סוג מהרשימה או "ללא סוג".`);
    }
    const e = effNow(w.mgr, us, cfg);
    let lim = X.limitOf(e, cfg, sumIn(ms), est, item), pre = null;
    // מאושר מראש – רק כשהבדיקה הרגילה דורשת אישור (בתוך התקרה ממילא "אפשר לשלם")
    if (!lim.ok && lim.need === 'apr' && !w.mgr) {
      const pk = X.preOf(lines, X.preList(pr && pr.exists ? pr.data() : null), br), pl = pk && X.preLim(e, sumIn(ms), est);
      if (pl) { lim = pl; if (pl.ok) pre = pk; }
    }
    if (lim.ok && !w.mgr && nnIn(ms) > NN_MAX) { lim = { need: 'apr', why: 'nn' }; pre = null; }
    if (lim.need === 'no') throw deny('no-perm', 'אין לך הרשאה לבקשת קנייה באליאקספרס. פנו למנהל.');
    const now = Date.now(), okNow = !!lim.ok;
    const doc = { st: okNow ? 'ok' : 'wait', by: w.uid, byName: w.name, byMgr: w.mgr, br, lines, est, item, note, need: okNow ? 'ok' : 'apr', apr: okNow ? est : 0, at: now, upd: now };
    if (!okNow) doc.why = lim.why;
    if (pre) doc.pre = pre;
    tx.set(ref, doc);
    logAdd(tx, w, id, 'req', `${lines.length} שורות · ${shek(est)} · ${ST_HE[doc.st]}${pre ? ' · מאושר מראש' : ''}`);
    out = Object.assign({ ok: true, id, st: doc.st, need: doc.need, why: doc.why || null, est }, pre ? { pre: true } : {});
  });
  if (!out.dup && out.st === 'wait') await pushMgrs(w, { id, title: 'בקשת קנייה לאישור', body: `${w.name} · ${firstN({ lines })} · ${shek(est)}` });
  return out;
}

// =====================================================================================
// aexAct({ id, act, why?, lines? })
//   מנהל: 'ok' (אישור), 'rej' (דחייה, why רשות), 'qty' (lines:[{ i, qty }] – שינוי כמות; בבקשה מאושרת – הסכום המאושר מתעדכן)
//   סבב 2 שלב 1 – שאלה ותשובה (msg חובה, עד 300 תווים, עד Q_MAX הודעות לבקשה; q:[{ k, by, name, mgr, t, msg }], qo – ממי מחכים לתשובה, qt – זמן ההודעה האחרונה):
//     'ask' – מנהל, במצבים wait / ok → qo 'emp' + התראה למי שביקש.
//     'ans' – מי שביקש או מנהל, במצבים wait / ok / open. עובד → qo 'mgr' + התראה למנהלים; מנהל → כמו ask.
//     אישור / דחייה / ביטול / "לא בוצעה" / פתיחת התשלום / "בוצעה קנייה" מנקים את qo. הודעה חדשה מזיזה את מועד התזכורת / הביטול האוטומטי (lib/aex-rem.js).
//   מי שביקש או מנהל: 'cx' (ביטול לפני תשלום), 'none' ("לא בוצעה קנייה" – הסכום השמור משתחרר)
//   בקרה על שחרור הסכום השמור (בדיקה עצמאית D סבב 1): "לא בוצעה" בידי עובד מחזיר את הבקשה ל"ממתין לאישור" (why 'again') – פתיחה שנייה
//   של אותה בקשה דורשת אישור מנהל מחדש, גם בבקשה שמנהל כבר אישר. "לא בוצעה" / ביטול אחרי פתיחה בידי עובד – התראה למנהלים עם הסכום,
//   מספר הפתיחות ומספר הפעמים החודש, ונספר ב-aexm.nn. "לא בוצעה" בידי מנהל – חוזר ל"אפשר לשלם"
// =====================================================================================
async function aexAct(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'act', 'why', 'lines', 'msg']);
  const id = O.reqIdOf({ reqId: input.id });
  const act = input.act;
  if (!['ok', 'rej', 'qty', 'cx', 'none', 'ask', 'ans'].includes(act)) throw bad('bad-act', 'פעולה לא מוכרת');
  if (['ok', 'rej', 'qty', 'ask'].includes(act) && !w.mgr) throw deny('manager-only', 'הפעולה מותרת למנהל בלבד');
  if (input.why !== undefined && act !== 'rej' && act !== 'cx') throw bad('bad-field', 'סיבה – רק בדחייה או בביטול');
  if (input.lines !== undefined && act !== 'qty') throw bad('bad-field', 'שורות – רק בשינוי כמות');
  const isQ = act === 'ask' || act === 'ans';
  if (input.msg !== undefined && !isQ) throw bad('bad-field', 'הודעה – רק בשאלה או בתשובה');
  const why = O.txt(input.why, 200, 'bad-why', 'סיבה');
  const msg = isQ ? O.txt(input.msg, MSG_MAX, 'bad-msg', 'הודעה', true) : '';
  let qs = null;
  if (act === 'qty') {
    if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > MAX_LINES) throw bad('bad-lines', 'שינוי כמות – שורה אחת לפחות');
    qs = input.lines.map((x) => {
      if (!x || typeof x !== 'object' || Array.isArray(x)) throw bad('bad-line', 'שורה לא תקינה');
      O.onlyKeys(x, ['i', 'qty'], 'שורה');
      if (!isInt(x.i) || x.i < 0) throw bad('bad-line', 'שורה לא תקינה');
      return { i: x.i, qty: qtyIn(x.qty) };
    });
  }
  const db = w.db, ref = db.doc('aexr/' + id);
  let out, r0, rel;
  await db.runTransaction(async (tx) => {
    rel = null;
    const r = mine(w, await tx.get(ref));
    r0 = r;
    const now = Date.now(), upd = { upd: now };
    let res = null; // שחרור הסכום השמור
    if (act === 'ok') {
      if (r.st !== 'wait') throw badSt('אפשר לאשר רק בקשה שממתינה לאישור');
      Object.assign(upd, { st: 'ok', apr: r.est, ap: { by: w.uid, name: w.name, at: now } });
    } else if (isQ) {
      const sts = act === 'ask' ? ['wait', 'ok'] : ['wait', 'ok', 'open'];
      if (!sts.includes(r.st)) throw badSt(act === 'ask' ? 'אפשר לשאול רק לפני פתיחת התשלום' : 'אפשר לענות רק לפני שבוצעה קנייה');
      const q = Array.isArray(r.q) ? r.q.slice() : [];
      if (q.length >= Q_MAX) throw bad('q-full', `עד ${Q_MAX} הודעות לבקשה`);
      q.push({ k: require('node:crypto').randomBytes(5).toString('hex'), by: w.uid, name: w.name, mgr: w.mgr, t: now, msg });
      Object.assign(upd, { q, qo: w.mgr ? 'emp' : 'mgr', qt: now });
    } else if (act === 'rej') {
      if (r.st !== 'wait' && r.st !== 'ok') throw badSt('אפשר לדחות רק בקשה שעוד לא נפתחה לתשלום');
      Object.assign(upd, { st: 'rej', rej: { by: w.uid, name: w.name, at: now, why } });
    } else if (act === 'qty') {
      if (r.st !== 'wait' && r.st !== 'ok') throw badSt('אפשר לשנות כמות רק לפני התשלום');
      const L = r.lines.map((l) => Object.assign({}, l));
      for (const x of qs) {
        if (x.i >= L.length) throw bad('bad-line', 'שורה לא תקינה');
        L[x.i].qty = x.qty; L[x.i].est = L[x.i].unit * x.qty;
      }
      const est = sumOf(L);
      X.agIn(est, 'סכום הקנייה');
      Object.assign(upd, { lines: L, est });
      // מאושר מראש: כמות מעל המאושר (לפי הרשימה הנוכחית) – כבר לא "מאושר מראש", חוזר לבדיקה הרגילה
      if (Array.isArray(r.pre)) {
        const ps = await tx.get(db.doc('aexcfg/pre'));
        if (!X.preOf(L, X.preList(ps.exists ? ps.data() : null), r.br)) upd.pre = require('firebase-admin/firestore').FieldValue.delete();
      }
      if (r.st === 'ok') Object.assign(upd, { apr: est, ap: { by: w.uid, name: w.name, at: now } }); // המנהל קבע – זה הסכום המאושר
    } else if (act === 'cx') {
      if (!['wait', 'ok', 'open'].includes(r.st)) throw badSt('אפשר לבטל רק לפני שבוצעה קנייה');
      Object.assign(upd, { st: 'cx', cx: { by: w.uid, name: w.name, at: now, why } });
      res = r.res || null;
    } else { // none
      if (r.st !== 'open') throw badSt('"לא בוצעה קנייה" – רק אחרי פתיחת מסך התשלום');
      if (w.mgr) upd.st = 'ok';
      else { Object.assign(upd, { st: 'wait', need: 'apr', why: 'again', apr: 0 }); if (Array.isArray(r.pre)) upd.pre = require('firebase-admin/firestore').FieldValue.delete(); } // פתיחה שנייה – רק באישור מנהל
      upd.wt = now; // חזרה למצב – מכאן נספרים התזכורת והביטול האוטומטי (lib/aex-rem.js)
      res = r.res || null;
    }
    if (r.qo && ['ok', 'rej', 'cx', 'none'].includes(act)) upd.qo = null; // הוחלט / המצב התחלף – לא מחכים יותר לתשובה
    if (res) {
      // שחרור מהחודש שבו נשמר; עובד – גם ספירת "לא בוצעה" בחודש הנוכחי
      const mk = X.monKey(), cnt = !w.mgr;
      const mr = mRef(db, r.by, res.mk), mn = mRef(db, r.by, mk);
      const [m, m2] = await Promise.all([tx.get(mr), cnt && res.mk !== mk ? tx.get(mn) : null]);
      const nn = (res.mk === mk ? nnIn(m) : nnIn(m2)) + 1;
      tx.set(mr, Object.assign({ sum: Math.max(0, sumIn(m) - res.amt) }, cnt && res.mk === mk ? { nn } : {}), { merge: true });
      if (cnt && res.mk !== mk) tx.set(mn, { nn }, { merge: true });
      upd.res = require('firebase-admin/firestore').FieldValue.delete();
      if (cnt) rel = { amt: res.amt, opens: r.opens || 1, nn };
    }
    tx.update(ref, upd);
    const note = act === 'qty' ? `כמות: ${qs.map((x) => `שורה ${x.i + 1} → ${x.qty}`).join(', ')} · ${shek(upd.est)}${upd.pre ? ' · כבר לא מאושר מראש' : ''}` : act === 'rej' || act === 'cx' ? why : isQ ? msg : res ? `שוחרר ${shek(res.amt)}` : '';
    logAdd(tx, w, id, act, note);
    out = { ok: true, id, st: upd.st || r.st, est: upd.est != null ? upd.est : r.est };
  });
  // התראה למי שביקש על כל החלטה של המנהל
  const MSG = { ok: 'הבקשה אושרה – אפשר לשלם', rej: 'הבקשה נדחתה' + (why ? ': ' + why.slice(0, 60) : ''), qty: 'המנהל שינה כמות בבקשה', cx: 'הבקשה בוטלה' };
  if (w.mgr && MSG[act] && r0.by !== w.uid) await push(w, [r0.by], { id, title: 'אליאקספרס', body: `${MSG[act]} · ${firstN(r0)}` });
  // שאלה ותשובה: מנהל → מי שביקש; עובד → כל המנהלים
  if (isQ && w.mgr) await push(w, [r0.by], { id, title: 'אליאקספרס: שאלה מהמנהל', body: `${msg.slice(0, 80)} · ${firstN(r0)}` });
  else if (isQ) await pushMgrs(w, { id, title: 'אליאקספרס: ' + w.name + ' ענה על הבקשה', body: `${msg.slice(0, 80)} · ${firstN(r0)}` });
  // עובד שחרר סכום שמור (לא בוצעה / ביטול אחרי פתיחה) – התראה למנהלים
  if (rel) {
    const what = act === 'none' ? 'לא בוצעה קנייה – ממתין לאישור חוזר' : 'בוטל אחרי פתיחת התשלום';
    await pushMgrs(w, { id, title: 'אליאקספרס: ' + what, body: `${w.name} · ${firstN(r0)} · ${shek(rel.amt)} · פתיחה ${rel.opens} · ${rel.nn} פעמים החודש` });
  }
  if (rel) out.nn = rel.nn;
  return out;
}

// =====================================================================================
// aexStart({ id }) – לפני פתיחת מסך התשלום (מי שביקש או מנהל; גם עובד מורשה משלם). רק st ok / open.
// שומר את הסכום המאושר בניצול החודשי של מי שביקש (טרנזקציה). בקשה שאושרה אוטומטית נבדקת שוב מול התקרה – שתי בקשות במקביל
// לא עוקפות את התקרה החודשית; אם עברה – חוזרת ל"ממתין לאישור" + התראה למנהלים. → { ok, st, urls } או { ok:false, need:'apr', why }
// =====================================================================================
async function aexStart(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id']);
  const id = O.reqIdOf({ reqId: input.id });
  const db = w.db, ref = db.doc('aexr/' + id);
  let out, r0;
  await db.runTransaction(async (tx) => {
    const r = mine(w, await tx.get(ref));
    r0 = r;
    const urls = r.lines.map((l) => l.url || null);
    if (r.st === 'open' && r.res) { // אותו מסך תשלום שוב (הסכום עדיין שמור) – נספר ונרשם, בלי שמירה כפולה
      const opens = (r.opens || 1) + 1;
      tx.update(ref, { opens, upd: Date.now() });
      logAdd(tx, w, id, 'reopen', `נפתח שוב (פתיחה ${opens}) · הסכום כבר שמור`);
      out = { ok: true, st: 'open', urls, dup: true, opens };
      return;
    }
    if (r.st !== 'ok') throw badSt(r.st === 'wait' ? 'הבקשה ממתינה לאישור מנהל' : 'אי אפשר לשלם על הבקשה הזו');
    await canAsk(w, tx);
    const mk = X.monKey(), mr = mRef(db, r.by, mk);
    const isPre = Array.isArray(r.pre) && r.need === 'ok' && !r.ap;
    const [m, cs, us, pr] = await Promise.all([tx.get(mr), tx.get(db.doc('aexcfg/main')), r.byMgr ? null : tx.get(db.doc('aexu/' + r.by)), isPre ? tx.get(db.doc('aexcfg/pre')) : null]);
    const used = sumIn(m), now = Date.now();
    let preOff = false; // מאושר מראש שכבר לא מתאים לרשימה הנוכחית (הוסר / מחיר או כמות ירדו / רמה השתנתה)
    if (r.need === 'ok' && !r.ap) {
      const cfg = X.cfgOf(cs.exists ? cs.data() : null), e = effNow(!!r.byMgr, us, cfg);
      let lim = null;
      if (isPre) {
        const pk = X.preOf(r.lines, X.preList(pr && pr.exists ? pr.data() : null), r.br);
        lim = pk && X.preLim(e, used, r.est);
        if (!lim) preOff = true;
      }
      if (!lim) lim = X.limitOf(e, cfg, used, r.est, r.item);
      if (lim.ok && !r.byMgr && nnIn(m) > NN_MAX) lim = { need: 'apr', why: 'nn' };
      if (!lim.ok) {
        const why = lim.why || 'lv';
        const u2 = { st: 'wait', need: 'apr', why, apr: 0, wt: now, upd: now };
        if (r.qo) u2.qo = null;
        if (Array.isArray(r.pre)) u2.pre = require('firebase-admin/firestore').FieldValue.delete();
        tx.update(ref, u2);
        logAdd(tx, w, id, 'recheck', `${preOff ? 'המוצר כבר לא מאושר מראש' : 'עבר את התקרה'} בפתיחה (${why}) – ממתין לאישור`);
        out = { ok: false, st: 'wait', need: 'apr', why };
        return;
      }
    }
    tx.set(mr, { sum: used + r.apr }, { merge: true });
    const opens = (r.opens || 0) + 1;
    const u1 = { st: 'open', res: { amt: r.apr, mk }, opened: now, opens, upd: now };
    if (r.qo) u1.qo = null;
    if (preOff) u1.pre = require('firebase-admin/firestore').FieldValue.delete(); // נפתח בתוך התקרה הרגילה – בלי סימון "מאושר מראש"
    tx.update(ref, u1);
    logAdd(tx, w, id, 'start', `נפתח מסך התשלום (פתיחה ${opens}) · נשמר ${shek(r.apr)}${isPre && !preOff ? ' · מאושר מראש' : ''}`);
    out = { ok: true, st: 'open', urls, opens };
  });
  if (out.st === 'wait') await pushMgrs(w, { id, title: 'בקשת קנייה לאישור', body: `${r0.byName || 'עובד'} · ${firstN(r0)} · ${shek(r0.est)} (${WHY_HE[out.why] || 'עבר את התקרה'})` });
  return out;
}

// =====================================================================================
// aexDone({ id, reqId, paid, no?, lines?:[{ i, amt }] }) – "בוצעה קנייה" (מי שביקש או מנהל). paid = הסכום ששולם בפועל (אגורות).
// יוצר aexo/{id}, st 'done', מחליף בניצול החודשי את הסכום השמור בסכום ששולם, כותב aexl/{pid} לשורות "למלאי".
// reqId – פעם אחת (דיווח חוזר עם אותו reqId מחזיר dup). חריגה – over + התראה למנהלים "קנייה חריגה".
// =====================================================================================
async function aexDone(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'reqId', 'paid', 'no', 'lines']);
  const id = O.reqIdOf({ reqId: input.id });
  const reqId = O.reqIdOf(input);
  const paid = X.agIn(input.paid, 'הסכום ששולם');
  if (paid < 1) throw bad('bad-amount', 'הסכום ששולם – חובה ("לא בוצעה קנייה" אם לא שולם)');
  let no = '';
  if (input.no != null && input.no !== '') { if (typeof input.no !== 'string' || !NO_RE.test(input.no.trim())) throw bad('bad-no', 'מספר הזמנה: אותיות באנגלית, ספרות ומקף (4–30)'); no = input.no.trim(); }
  const db = w.db, ref = db.doc('aexr/' + id), oref = db.doc('aexo/' + id);
  let out, r0;
  await db.runTransaction(async (tx) => {
    const r = mine(w, await tx.get(ref));
    r0 = r;
    if (r.st === 'done') {
      if (r.done && r.done.reqId === reqId) { out = { ok: true, id, dup: true, over: r.over || null }; return; }
      throw badSt('כבר דווחה קנייה לבקשה הזו');
    }
    if (r.st !== 'open' || !r.res) throw badSt('אפשר לדווח קנייה רק אחרי פתיחת מסך התשלום מהאפליקציה'); // בלי aexStart אין סכום שמור ואין בדיקת תקרה
    const amts = amtsIn(input.lines, paid, r.lines);
    const mk = X.monKey(), now = Date.now();
    const res = r.res || null;
    const refs = [mRef(db, r.by, mk)];
    if (res && res.mk !== mk) refs.push(mRef(db, r.by, res.mk));
    // שלב F: הזמנת רכש לשורות "למלאי" עם מוצר מהקטלוג – רק כשתוספת הזמנות (orders) דלוקה (בלעדיה אין מסך קליטה)
    const spids = w.biz && w.biz.features && w.biz.features.orders === true ? [...new Set(r.lines.filter((l) => l.stock && l.pid).map((l) => l.pid))] : [];
    const isPre = Array.isArray(r.pre) && !r.ap;
    const [cs, us, seq, pr, ...rest] = await Promise.all([tx.get(db.doc('aexcfg/main')), r.byMgr ? null : tx.get(db.doc('aexu/' + r.by)), spids.length ? tx.get(db.doc('pocfg/seq')) : null,
      isPre ? tx.get(db.doc('aexcfg/pre')) : null, ...refs.map((x) => tx.get(x)), ...spids.map((p) => tx.get(db.doc('prod/' + p)))]);
    const ms = rest.slice(0, refs.length), P = new Map(spids.map((p, k) => [p, rest[refs.length + k]]));
    // שחרור השמירה, ואז הסכום ששולם בחודש הנוכחי
    let cur = sumIn(ms[0]);
    if (res && res.mk === mk) cur = Math.max(0, cur - res.amt);
    if (res && res.mk !== mk) tx.set(refs[1], { sum: Math.max(0, sumIn(ms[1]) - res.amt) }, { merge: true });
    tx.set(refs[0], { sum: cur + paid }, { merge: true });
    // חריגה: יותר מ-5% מעל המאושר; עובד שההרשאה שלו בוטלה / ירדה ל"חיפוש" (lv); בבקשה שאושרה אוטומטית – מחיר ליחידה בפועל
    // (סכום השורה ÷ כמות) מעל התקרה (item), או הסכום ששולם מעל תקרת הקנייה / החודשית
    let over = overOf(paid, r.apr);
    if (!over && !r.byMgr) {
      const cfg = X.cfgOf(cs.exists ? cs.data() : null);
      const e = effNow(false, us, cfg);
      if (!CAN.includes(e.lv)) over = { why: 'lv', apr: r.apr, paid };
      else if (isPre && e.lv !== 'free') {
        // מאושר מראש: מחיר ליחידה בפועל מול המחיר המאושר מראש של המוצר (הרשימה הנוכחית; מוצר שהוסר בינתיים – מול המחיר שבבקשה), ותקרה חודשית בלבד
        const PL = new Map(X.preList(pr && pr.exists ? pr.data() : null).map((x) => [x.k, x.unit]));
        const bad1 = r.lines.map((l, i) => ({ u: Math.ceil(amts[i] / l.qty), cap: PL.get(r.pre[i]) || l.unit })).find((x) => x.u > x.cap);
        if (bad1) over = { why: 'item', apr: r.apr, paid, unit: bad1.u, pre: true };
        else if (cur + paid > e.mon) over = { why: 'mon', apr: r.apr, paid, pre: true };
      } else if (!r.ap && e.lv !== 'free') {
        const unitMax = r.lines.reduce((mx, l, i) => Math.max(mx, Math.ceil(amts[i] / l.qty)), 0);
        if (unitMax > e.item) over = { why: 'item', apr: r.apr, paid, unit: unitMax };
        else {
          const lim = X.limitOf(e, cfg, cur, paid, 0);
          if (!lim.ok) over = { why: lim.why, apr: r.apr, paid };
        }
      }
    }
    const lines = r.lines.map((l, i) => Object.assign({}, l, { amt: amts[i], sh: { st: 'ord', tn: '', note: '', at: now, by: w.uid } }));
    for (const l of lines) delete l.est;
    const o = { req: id, no, by: r.by, byName: r.byName || '', br: r.br, lines, paid, apr: r.apr, cur: 'ILS', h: [], at: now, mk, rep: { by: w.uid, name: w.name } };
    if (over) o.over = over;
    // שלב F: שורת הוצאה לכל מוצר (תור aexx – נרשם ב-S.tx במכשיר המנהל) + הזמנת רכש לשורות "למלאי" (קליטה במסך הקליטה הקיים)
    const fx = F.doneWrites({ db, tx, id, r, lines, no, now, cfg: X.cfgOf(cs.exists ? cs.data() : null), w, seq, P });
    o.fin = fx.fin;
    if (fx.po) o.po = fx.po;
    tx.set(oref, o);
    const upd = { st: 'done', o: id, done: { reqId, at: now, by: w.uid, paid, no }, sh: lines.map(() => 'ord'), upd: now };
    upd.res = require('firebase-admin/firestore').FieldValue.delete();
    if (over) upd.over = over;
    if (r.qo) upd.qo = null;
    tx.update(ref, upd);
    for (const l of lines) if (l.stock && l.pid) tx.set(db.doc('aexl/' + l.pid), Object.assign({ by: r.by, o: id, n: l.n, at: now }, l.url ? { url: l.url } : {}));
    logAdd(tx, w, id, 'done', `שולם ${shek(paid)} (אושר ${shek(r.apr)})${no ? ' · הזמנה ' + no : ''}${over ? ' · חריגה' : ''}`);
    out = { ok: true, id, over: over || null };
  });
  if (!out.dup && out.over) {
    const ov = out.over;
    await pushMgrs(w, { id, title: 'קנייה חריגה באליאקספרס', body: `${r0.byName || 'עובד'} · שולם ${shek(ov.paid)} (אושר ${shek(ov.apr)}) · ${WHY_HE[ov.why] || ''}${ov.pct != null ? ` +${ov.pct}%` : ''}` });
  }
  return out;
}

// =====================================================================================
// aexShip({ o, i?, st?, tn?, note? }) – מעקב משלוח (מי שביקש או מנהל). i חסר = כל השורות. tn '' = מחיקת מספר המעקב.
// "הגיע" (arr) – arrAt/arrBy בשורה (לשלב F – קליטה). אחרי "הגיע" רק מנהל מחזיר למצב אחר.
// =====================================================================================
async function aexShip(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['o', 'i', 'st', 'tn', 'note']);
  const id = O.reqIdOf({ reqId: input.o });
  if (input.st === undefined && input.tn === undefined && input.note === undefined) throw bad('bad-input', 'לא נשלח שום שינוי');
  if (input.st !== undefined && !SHIP.includes(input.st)) throw bad('bad-ship', 'מצב: הוזמן / נשלח / בדרך / הגיע לארץ / בסניף דואר / הגיע');
  let tn;
  if (input.tn !== undefined) { tn = typeof input.tn === 'string' ? input.tn.trim() : null; if (tn === null || (tn && !TN_RE.test(tn))) throw bad('bad-tn', 'מספר מעקב: אותיות באנגלית, ספרות ומקף (4–40)'); }
  const note = input.note === undefined ? undefined : O.txt(input.note, 200, 'bad-note', 'הערה');
  const db = w.db, ref = db.doc('aexo/' + id), rref = db.doc('aexr/' + id);
  let out, rcv = null;
  await db.runTransaction(async (tx) => {
    rcv = null;
    const s = await tx.get(ref);
    const o = mine(w, s);
    const L = o.lines.map((l) => Object.assign({}, l, { sh: Object.assign({}, l.sh) }));
    let idx;
    if (input.i === undefined) idx = L.map((_, k) => k);
    else { if (!isInt(input.i) || input.i < 0 || input.i >= L.length) throw bad('bad-line', 'שורה לא תקינה'); idx = [input.i]; }
    const now = Date.now(), h = Array.isArray(o.h) ? o.h.slice() : [];
    for (const k of idx) {
      const l = L[k];
      if (input.st !== undefined && l.sh.st === 'arr' && input.st !== 'arr' && !w.mgr) throw deny('arr-mgr', 'המוצר סומן "הגיע" – רק מנהל משנה');
      const e = { i: k, at: now, by: w.uid, name: w.name };
      if (input.st !== undefined && input.st !== l.sh.st) { e.st = input.st; l.sh.st = input.st; }
      if (tn !== undefined && tn !== l.sh.tn) { e.tn = tn; l.sh.tn = tn; }
      if (note !== undefined && note !== l.sh.note) { e.note = note; l.sh.note = note; }
      if (e.st === undefined && e.tn === undefined && e.note === undefined) continue;
      l.sh.at = now; l.sh.by = w.uid;
      if (e.st === 'arr') { l.arrAt = now; l.arrBy = w.uid; if (o.po && l.stock && l.pid) rcv = { n: l.n, po: o.po }; }
      else if (e.st !== undefined) { delete l.arrAt; delete l.arrBy; }
      h.push(e);
    }
    const nochg = h.length === (Array.isArray(o.h) ? o.h.length : 0);
    if (!nochg) {
      tx.update(ref, { lines: L, h: h.slice(-H_MAX), upd: now });
      tx.update(rref, { sh: L.map((l) => l.sh.st), upd: now });
    }
    out = Object.assign({ ok: true, o: id, sh: L.map((l) => ({ st: l.sh.st, tn: l.sh.tn, note: l.sh.note })) }, nochg ? { same: true } : {});
  });
  // שלב F: מוצר "למלאי" הגיע – התראה למנהלים לקליטה במסך הקליטה הקיים (הזמנת רכש o.po). מנהל שסימן בעצמו – בלי התראה
  if (rcv && !w.mgr) { out.po = rcv.po; await pushMgrs(w, { id, title: 'אליאקספרס: הגיע – לקליטה למלאי', body: `${w.name} · ${String(rcv.n || 'מוצר').slice(0, 40)}` }); }
  else if (rcv) out.po = rcv.po;
  return out;
}

// =====================================================================================
// aexList({ st?, mine? }) – עובד: רק שלו; מנהל: הכול (mine:true – רק שלו). החדשות קודם, עד 300.
// aexGet({ id }) – בקשה + קנייה (אם יש) + יומן (50 אחרונים)
// =====================================================================================
const row = (s) => {
  const d = s.data();
  return { id: s.id, st: d.st, by: d.by, byName: d.byName || '', br: d.br, n: firstN(d), cnt: (d.lines || []).length, est: d.est, apr: d.apr, need: d.need, why: d.why || null,
    paid: d.done ? d.done.paid : null, o: d.o || null, sh: d.sh || null, over: !!d.over, rt: d.rt || 0, at: d.at, upd: d.upd,
    qo: d.qo || null, qn: Array.isArray(d.q) ? d.q.length : 0, pre: Array.isArray(d.pre) };
};
async function aexList(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['st', 'mine']);
  if (input.st !== undefined && !Object.keys(ST_HE).includes(input.st)) throw bad('bad-st', 'מצב לא מוכר');
  if (input.mine !== undefined && typeof input.mine !== 'boolean') throw bad('bad-field', 'mine: כן / לא');
  let q = w.db.collection('aexr');
  if (!w.mgr || input.mine) q = q.where('by', '==', w.uid);
  if (input.st) q = q.where('st', '==', input.st);
  const s = await q.orderBy('at', 'desc').limit(LIST_MAX).get(); // אינדקסים: aexr (by, at) / (st, at) / (by, st, at) – firestore.indexes.json
  return { L: s.docs.map(row), mgr: w.mgr };
}
async function aexGet(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id']);
  const id = O.reqIdOf({ reqId: input.id });
  const r = mine(w, await w.db.doc('aexr/' + id).get());
  const [os, ls, cs] = await Promise.all([r.o ? w.db.doc('aexo/' + r.o).get() : null, w.db.collection(`aexr/${id}/log`).orderBy('t', 'desc').limit(50).get(), r.o ? w.db.doc('aexcfg/main').get() : null]);
  const req = Object.assign({ id }, r);
  delete req.res;
  const ord = os && os.exists ? Object.assign({ id: os.id }, os.data()) : null;
  const out = { req, ord, log: ls.docs.map((d) => d.data()), mgr: w.mgr };
  if (ord) {
    // שלב F: מועד התזכורת לפתיחת מחלוקת, הזמנת הרכש (קליטה) ומצב הרישום בהוצאות לכל שורה
    out.due = F.dueOf(ord.at || 0, X.cfgOf(cs && cs.exists ? cs.data() : null));
    const [ps, xs] = await Promise.all([ord.po ? w.db.doc('po/' + ord.po).get() : null, w.db.collection('aexx').where('o', '==', ord.id).limit(200).get()]);
    if (ps && ps.exists) { const p = ps.data(); out.po = { id: ps.id, no: p.no, st: p.st, br: p.br, lines: (p.lines || []).map((l) => ({ qty: l.qty, got: l.got || 0 })), li: (p.ext && p.ext.li) || [] }; }
    out.fin = xs.docs.map((d) => { const x = d.data(); return { id: d.id, k: x.k, i: x.i, amt: x.amt, rk: x.rk || null, st: x.st, why: x.why || '' }; });
  }
  return out;
}

const FNS = { aexReq, aexAct, aexStart, aexDone, aexShip, aexList, aexGet };
const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`aex: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
for (const [k, fn] of Object.entries(FNS)) exports[k] = onCall({}, wrap(k, fn));
// לבדיקות (לא נספר כפונקציה). HOOK.send – שליחת התראה מדומה בבדיקות בתוך התהליך
Object.defineProperty(exports, '_core', { enumerable: false, value: Object.assign({ urlOf, lineIn, linesIn, split, amtsIn, overOf, HOOK, AEX_HOSTS, SHIP, SHIP_HE, ST_HE, OVER_PCT, NN_MAX, Q_MAX, MSG_MAX, WHY_HE, who, mine, logAdd, push, pushMgrs, firstN, shek, mRef, sumIn, nf, badSt }, FNS) });
