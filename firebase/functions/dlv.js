'use strict';
// 3.12.2026 (פרק 7 באפיון – ניהול משלוחים ואספקות). נבנה מעל מה שקיים: ord.shp ("נשלח"), ord.pkf + orderArrived / dlvList (ord-fin.js),
// המתג dlv ("שליח"), מלאי שמור (orders.js: rsvExit / applyRsv / crLess) והתראות (pushTo / pushMgrs ב-daily-rep.js).
//
// נתונים (תוספות בלבד, בלי מיגרציה; הזמנה בלי dv מתנהגת בדיוק כמו קודם):
//   ord/{id}.dv = { tp:'our'|'self'|'co', co?, ct?, ph?, d?:'YYYY-MM-DD', w1?, w2?:'HH:MM', fee?, nt?, resp?, rn?, z?, o?, st, sa, sb,
//                   fw?:{ st, why, at, by }, dl?:[כמות שסופקה לכל שורה], pt?:true, dn?:{ at, by, rq } }
//     הכתובת – מהשדות הקיימים בהזמנה (cust.ship.addr / cust.addr), לא שדה חדש. fee – נשמר בלבד, לא נכנס לסכום ההזמנה ולחשבונית.
//     st – סטטוס המשלוח, נפרד מסטטוס ההזמנה: wait (ממתין לתיאום) / ready (מוכן) / out (יצא) / way (בדרך) / done (סופק) / fail (ניסיון מסירה נכשל) / rej (נדחה).
//     התאמה לסטטוסי ההזמנה: "סופק" מלא בהזמנה ב-out → done (כמו orderArrived, dlv:{at,by}). בשאר המצבים סטטוס ההזמנה לא משתנה.
//     הזמנה ב-done בלי dv.st סופי – מוצגת "סופק" (dlvDay).
//   ord/{id}.rsv.dq = { '<pid>|<סניף>': כמות } – מסירה חלקית בהזמנה במלאי שמור (rv:1) שהסחורה שלה עוד לא יצאה: רק מה שסופק יורד מהמלאי
//     (השמירה שלו משתחררת – why 'rsvout', והתנועות הרגילות), היתרה נשארת שמורה. crLess (orders.js) מוריד את dq מכל שחרור/יציאה בהמשך.
//     הזמנה שהמלאי שלה כבר ירד (ישנה / אחרי "יצא") – מסירה חלקית רק נרשמת; היתרה לא חוזרת למלאי אוטומטית (החזרה – בזיכוי, כמו היום).
//   ord/{id}/dp/{rq} = { t:'img'|'sig', at, by, np? } + p/{k} = { data } – אישור מסירה (צילום או חתימה באצבע), באותה שיטת חלקים כמו poImg.
//   dlvcfg/main = { z:[{ id, n }], upd } – אזורי משלוח (מנהל).
// הרשאות: פרטי משלוח – הרשאת הזמנות (ord). סטטוסים ורשימה יומית – גם שליח (המתג dlv). "סופק" – מנהל או שליח בלבד (כמו "הגיע").
// משלוח שנכשל / נדחה – התראה לאחראי ולמנהלים (pushTo, k:'ord').

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const logger = require('firebase-functions/logger');
const T = require('./lib/tenant');
const { inputObject, requireStaff, hasPerm } = require('./lib/roles');
const C = require('./orders')._core;

const DST = ['wait', 'ready', 'out', 'way', 'done', 'fail', 'rej'];
const ST_HE = { wait: 'ממתין לתיאום', ready: 'מוכן', out: 'יצא', way: 'בדרך', done: 'סופק', fail: 'ניסיון מסירה נכשל', rej: 'נדחה' };
const TP = ['our', 'self', 'co'];
const D_RE = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const Z_RE = /^[a-z0-9_]{1,20}$/;
const MAX_Z = 30, MAX_DAY = 300;
const IMG_CH = 700000, IMG_MAX = 4;
const IMG_HEAD = /^data:image\/(jpeg|png|webp);base64,/;
const IMG_CHARS = /^[A-Za-z0-9+/=:;,._-]+$/;
const r3 = C.r3;

async function staffW(request) { return C.withBr(await requireStaff(request, { feature: 'orders' })); }
const isMgr = (w) => w.role === 'manager';
const isCourier = (w) => isMgr(w) || hasPerm(w, 'dlv');
const canOrd = (w) => isMgr(w) || hasPerm(w, 'ord');
function need(ok) { if (!ok) throw C.deny('no-perm', 'אין לך הרשאה למשלוחים. פנה למנהל.'); }
const addrOf = (d) => { const k = d.cust && typeof d.cust === 'object' ? d.cust : {}; return String((k.ship && k.ship.addr) || k.addr || '').slice(0, 160); };
const optTxt = (v, n, what) => (v == null || v === '' ? '' : C.txt(v, n, 'bad-dv', what));

// dlvSave({ id, dv:{ tp, co?, ct?, ph?, d?, w1?, w2?, fee?, nt?, resp?, z? } }) – פרטי המשלוח (הרשאת הזמנות). לא משנה פריטים, סכום או מלאי
async function dlvSave(request) {
  const w = await staffW(request);
  need(canOrd(w));
  const input = inputObject(request);
  C.onlyKeys(input, ['id', 'dv']);
  const id = C.idOf(input.id, 'הזמנה');
  const v = input.dv;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw C.bad('bad-dv', 'פרטי משלוח לא תקינים');
  C.onlyKeys(v, ['tp', 'co', 'ct', 'ph', 'd', 'w1', 'w2', 'fee', 'nt', 'resp', 'z'], 'פרטי משלוח');
  if (!TP.includes(v.tp)) throw C.bad('bad-tp', 'בחרו סוג משלוח');
  const o = { tp: v.tp };
  const put = (k, x) => { if (x !== '' && x != null) o[k] = x; };
  put('co', v.tp === 'co' ? optTxt(v.co, 60, 'חברת שילוח') : '');
  put('ct', optTxt(v.ct, 60, 'איש קשר'));
  if (v.ph != null && v.ph !== '') { const ph = String(v.ph).replace(/[\s-]/g, ''); if (!/^\+?\d{7,15}$/.test(ph)) throw C.bad('bad-ph', 'טלפון לא תקין'); o.ph = ph; }
  if (v.d != null && v.d !== '') { if (typeof v.d !== 'string' || !D_RE.test(v.d) || isNaN(Date.parse(v.d + 'T00:00:00Z'))) throw C.bad('bad-d', 'תאריך לא תקין'); o.d = v.d; }
  for (const k of ['w1', 'w2']) if (v[k] != null && v[k] !== '') { if (typeof v[k] !== 'string' || !HM_RE.test(v[k])) throw C.bad('bad-w', 'שעה לא תקינה'); o[k] = v[k]; }
  if (o.w1 && o.w2 && o.w2 <= o.w1) throw C.bad('bad-w', 'חלון השעות: "עד" אחרי "מ-"');
  if (v.fee != null && v.fee !== '') o.fee = C.money(v.fee, 'עלות משלוח');
  put('nt', optTxt(v.nt, 300, 'הערות לשליח'));
  const db = T.tdb();
  if (v.z != null && v.z !== '') {
    if (typeof v.z !== 'string' || !Z_RE.test(v.z)) throw C.bad('bad-z', 'אזור לא תקין');
    const cf = await db.doc('dlvcfg/main').get();
    if (!(cf.exists && Array.isArray(cf.get('z')) && cf.get('z').some((x) => x && x.id === v.z))) throw C.bad('bad-z', 'אזור לא מוגדר');
    o.z = v.z;
  }
  if (v.resp != null && v.resp !== '') {
    const u = C.idOf(v.resp, 'אחראי');
    const st = await db.doc('staff/' + u).get();
    if (!st.exists || st.get('active') === false) throw C.bad('bad-resp', 'האחראי אינו עובד פעיל');
    o.resp = u; o.rn = String(st.get('name') || '').slice(0, 40);
  }
  const ref = db.doc('ord/' + id);
  let res = null;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    C.ordAccess(w, s.exists ? s.data() : null);
    const d = s.data();
    if (d.status === 'cancel') throw C.pre('locked', 'ההזמנה בוטלה');
    const old = d.dv && typeof d.dv === 'object' ? d.dv : {};
    // שדות המצב (סטטוס, סדר, מסירה) נשמרים; הפרטים מוחלפים במה שנשלח
    const keep = {};
    for (const k of ['st', 'sa', 'sb', 'fw', 'dl', 'pt', 'dn', 'o']) if (old[k] !== undefined) keep[k] = old[k];
    if (keep.o !== undefined && o.d !== old.d) delete keep.o; // תאריך אחר – הסדר של היום הקודם לא רלוונטי
    const now = Date.now();
    const dv = Object.assign({ st: 'wait', sa: now, sb: w.uid }, keep, o);
    tx.update(ref, { dv, upd: now });
    tx.set(C.logRef(db, id), C.logData(w, 'dlvset', `פרטי משלוח: ${{ our: 'שליח שלנו', self: 'איסוף עצמי', co: 'חברת שילוח' }[o.tp]}${o.d ? ' · ' + o.d : ''}${o.w1 ? ' ' + o.w1 + (o.w2 ? '–' + o.w2 : '') : ''}${o.rn ? ' · אחראי ' + o.rn : ''}`));
    res = { ok: true, dv };
  });
  return res;
}

// dlvSt({ id, st, why?, reqId?, l?:[כמות לכל שורה] }) – סטטוס משלוח.
//   wait/ready/out/way – שליח או הרשאת הזמנות. fail/rej – חובה סיבה; התראה לאחראי ולמנהלים. done – מנהל או שליח בלבד:
//   l (רשות) – הכמות שנמסרה עכשיו בכל שורה (ברירת מחדל: כל מה שנשאר). reqId חובה ב-done (חזרה עם אותו reqId – dup).
async function dlvSt(request, deps) {
  const w = await staffW(request);
  const input = inputObject(request);
  C.onlyKeys(input, ['id', 'st', 'why', 'reqId', 'l']);
  const id = C.idOf(input.id, 'הזמנה');
  const st = input.st;
  if (!DST.includes(st)) throw C.bad('bad-st', 'סטטוס משלוח לא מוכר');
  if (st === 'done') need(isCourier(w)); else need(isCourier(w) || canOrd(w));
  const why = st === 'fail' || st === 'rej' ? C.txt(input.why, 200, 'bad-why', 'סיבה') : '';
  if ((st === 'fail' || st === 'rej') && !why) throw C.bad('bad-why', 'כתבו סיבה');
  const rq = st === 'done' ? C.reqIdOf(input) : '';
  if (st !== 'done' && input.l !== undefined) throw C.bad('bad-l', 'כמויות – רק במסירה');
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  let res = null, pushIt = null;
  await db.runTransaction(async (tx) => {
    res = null; pushIt = null;
    const s = await tx.get(ref);
    C.ordAccess(w, s.exists ? s.data() : null);
    const d = s.data();
    const dv = d.dv && typeof d.dv === 'object' ? d.dv : null;
    if (!dv) throw C.pre('no-dv', 'קודם ממלאים פרטי משלוח');
    if (d.status === 'cancel') throw C.pre('locked', 'ההזמנה בוטלה');
    const now = Date.now();
    if (st !== 'done') {
      if (dv.st === 'done' && !dv.pt) throw C.pre('dlv-done', 'המשלוח כבר סופק');
      if (dv.st === st && st !== 'fail' && st !== 'rej') { res = { ok: true, st, dup: true }; return; }
      const nd = Object.assign({}, dv, { st, sa: now, sb: w.uid });
      if (why) nd.fw = { st, why, at: now, by: w.uid };
      tx.update(ref, { dv: nd, upd: now });
      tx.set(C.logRef(db, id), C.logData(w, 'dlvst', ST_HE[dv.st] + '→' + ST_HE[st] + (why ? ' · ' + why : '')));
      if (why) pushIt = { d, why, st };
      res = { ok: true, st, dup: false };
      return;
    }
    // ---- מסירה ----
    const dpRef = db.doc(`ord/${id}/dp/${rq}`);
    const items = Array.isArray(d.items) ? d.items : [];
    const dpS = await tx.get(dpRef);
    if (dpS.exists) { res = { ok: true, st: dv.st, dup: true, rq, pt: !!dv.pt }; return; }
    if (dv.st === 'done' && !dv.pt) throw C.pre('dlv-done', 'המשלוח כבר סופק');
    const dl0 = Array.isArray(dv.dl) ? dv.dl.slice() : items.map(() => 0);
    while (dl0.length < items.length) dl0.push(0);
    const left = items.map((it, i) => r3((it && it.qty || 0) - (dl0[i] || 0)));
    let now0;
    if (input.l === undefined) now0 = left.slice();
    else {
      if (!Array.isArray(input.l) || input.l.length !== items.length) throw C.bad('bad-l', 'כמות לכל שורה');
      now0 = input.l.map((q, i) => { const x = C.qtyOf(q, true); if (x > left[i] + 1e-9) throw C.bad('bad-l', 'כמות גדולה ממה שנשאר למסור'); return x; });
    }
    if (!now0.some((x) => x > 0)) throw C.bad('bad-l', 'לא סומנה כמות שנמסרה');
    const dl = dl0.map((x, i) => r3((x || 0) + now0[i]));
    const full = items.every((it, i) => r3((it && it.qty || 0) - dl[i]) <= 0);
    const hasCq = !!(d.rsv && d.rsv.cq && Object.keys(d.rsv.cq).length);
    const stk = !C.stkOut(d);
    if (stk && !full && hasCq) throw C.pre('dlv-cq', 'בהזמנה יש זיכוי לפני יציאה – מסירה חלקית לא אפשרית. מסרו את כל ההזמנה או פנו למנהל');
    const pids = items.filter((x) => x && x.pid).map((x) => x.pid);
    const prods = stk ? await C.loadProds(tx, db, pids) : null;
    const ordRef = d.status === 'out' && full;
    // כל הקריאות לפני הכתיבות
    const upd = { upd: now };
    const warn = [];
    if (stk) {
      if (full) {
        const r = C.rsvExit(tx, db, w, d, id, prods, null, warn); // היתרה (crLess מוריד את dq שכבר סופק)
        if (r) upd.rsv = r;
      } else {
        const sub = items.map((it, i) => (it && it.pid && prods.has(it.pid) && now0[i] > 0 ? Object.assign({}, it, { qty: now0[i] }) : null)).filter(Boolean);
        const ex = { ord: id, no: d.no };
        if (C.rsvOn(d)) C.applyRsv(tx, db, w, prods, C.rsvMoves(d.br, sub, -1, 'rsvout'), ex);
        C.applyMoves(tx, db, w, prods, C.moves(d.br, sub), ex, warn);
        const dq = Object.assign({}, (d.rsv && d.rsv.dq) || {});
        for (const it of sub) { const k = C.crKey(it.pid, it.from || d.br); dq[k] = r3((dq[k] || 0) + it.qty); }
        upd.rsv = Object.assign({}, d.rsv || {}, { dq });
      }
    }
    const nd = Object.assign({}, dv, { st: 'done', sa: now, sb: w.uid, dl, dn: { at: now, by: w.uid, rq } });
    if (full) delete nd.pt; else nd.pt = true;
    upd.dv = nd;
    if (ordRef) { upd.status = 'done'; upd.dlv = { at: now, by: w.uid }; }
    tx.update(ref, upd);
    tx.set(dpRef, { at: now, by: w.uid, l: now0, full });
    const txt = items.map((it, i) => (now0[i] > 0 ? `${String(it.n || '').slice(0, 30)} ${now0[i]}` : '')).filter(Boolean).join(', ');
    const rest = !full && !stk ? ' · המלאי כבר ירד – היתרה לא חזרה למלאי' : !full ? ' · היתרה נשארת שמורה' : '';
    tx.set(C.logRef(db, id), C.logData(w, 'dlvdone', (full ? 'סופק' : 'סופק חלקית') + ': ' + txt + rest + (ordRef ? ' · out→done' : '')));
    res = { ok: true, st: 'done', dup: false, rq, pt: !full, warn };
  });
  if (pushIt) res.push = await failPush(db, w, id, pushIt, deps);
  return res;
}
async function failPush(db, w, id, p, deps) {
  try {
    const pushTo = require('./daily-rep')._core.pushTo;
    const ad = await db.collection('admins').limit(50).get();
    const to = ad.docs.map((x) => x.id).concat(p.d.dv && p.d.dv.resp ? [p.d.dv.resp] : []).filter((u) => u !== w.uid);
    const nm = p.d.cust && p.d.cust.name ? ' (' + String(p.d.cust.name).slice(0, 40) + ')' : '';
    return await pushTo(db, to, { k: 'ord', id, title: p.st === 'rej' ? 'משלוח נדחה' : 'ניסיון מסירה נכשל', body: `הזמנה #${p.d.no}${nm} · ${p.why} · ${w.name || ''}`.slice(0, 200) }, deps || {}, w.bizId);
  } catch (e) { logger.warn('dlv: push failed', { name: e && e.name, code: e && e.code }); return 0; }
}

// dlvImg({ id, rq, t:'img'|'sig', k, np, data }) – אישור מסירה (אחרי dlvSt done עם אותו rq). שליח / מנהל
async function dlvImg(request) {
  const w = await staffW(request);
  need(isCourier(w));
  const input = inputObject(request);
  C.onlyKeys(input, ['id', 'rq', 't', 'k', 'np', 'data']);
  const id = C.idOf(input.id, 'הזמנה');
  const rq = C.idOf(input.rq, 'מסירה');
  const { t, k, np, data } = input;
  if (t !== 'img' && t !== 'sig') throw C.bad('bad-t', 'צילום או חתימה');
  if (!Number.isInteger(np) || np < 1 || np > IMG_MAX) throw C.bad('img-big', 'הצילום גדול מדי');
  if (!Number.isInteger(k) || k < 0 || k >= np) throw C.bad('bad-part', 'חלק לא תקין');
  if (typeof data !== 'string' || !data.length || data.length > IMG_CH) throw C.bad('img-big', 'הצילום גדול מדי');
  if (!IMG_CHARS.test(data) || (k === 0 && !IMG_HEAD.test(data))) throw C.bad('bad-img', 'הקובץ אינו תמונה');
  const db = T.tdb();
  const [s, r] = await Promise.all([db.doc('ord/' + id).get(), db.doc(`ord/${id}/dp/${rq}`).get()]);
  C.ordAccess(w, s.exists ? s.data() : null);
  if (!r.exists) throw new HttpsError('not-found', 'המסירה לא נמצאה', { reason: 'no-dp' });
  await r.ref.collection('p').doc(String(k)).set({ data });
  if (k === np - 1) {
    await r.ref.update({ t, np, img: Date.now() });
    await db.collection(`ord/${id}/log`).add(C.logData(w, 'dlvpf', t === 'sig' ? 'חתימת הלקוח נשמרה' : 'צילום מסירה נשמר'));
  }
  return { ok: true, k, np };
}
// dlvPf({ id }) → { L:[{ rq, at, t, l, full, du? }] } – המסירות של ההזמנה עם האישור (צילום/חתימה)
async function dlvPf(request) {
  const w = await staffW(request);
  need(isCourier(w) || canOrd(w));
  const input = inputObject(request);
  C.onlyKeys(input, ['id']);
  const id = C.idOf(input.id, 'הזמנה');
  const db = T.tdb();
  const s = await db.doc('ord/' + id).get();
  C.ordAccess(w, s.exists ? s.data() : null);
  const q = await db.collection(`ord/${id}/dp`).limit(20).get();
  const L = [];
  for (const x of q.docs) {
    const d = x.data();
    const o = { rq: x.id, at: d.at || 0, l: d.l || [], full: !!d.full, t: d.t || '' };
    if (d.np) { const ps = await x.ref.collection('p').get(); const m = new Map(ps.docs.map((p) => [p.id, p.get('data')])); let du = ''; for (let k = 0; k < d.np; k++) du += m.get(String(k)) || ''; o.du = du; }
    L.push(o);
  }
  L.sort((a, b) => a.at - b.at);
  return { L };
}

// dlvDay({ d:'YYYY-MM-DD' }) → { d, z:[אזורים], L:[...] } – משלוחי היום (בלי מחירים), לפי הסדר הידני. שליח או הרשאת הזמנות
async function dlvDay(request) {
  const w = await staffW(request);
  need(isCourier(w) || canOrd(w));
  const input = inputObject(request);
  C.onlyKeys(input, ['d']);
  if (typeof input.d !== 'string' || !D_RE.test(input.d)) throw C.bad('bad-d', 'תאריך לא תקין');
  const db = T.tdb();
  const [q, cf] = await Promise.all([db.collection('ord').where('dv.d', '==', input.d).limit(MAX_DAY).get(), db.doc('dlvcfg/main').get()]);
  const L = [];
  q.forEach((s) => {
    const d = s.data();
    if (d.status === 'cancel' || (d.br && d.br !== C.NB && w.mine && !w.mine.includes(d.br))) return;
    const k = d.cust && typeof d.cust === 'object' ? d.cust : {};
    const dv = d.dv;
    let st = dv.st || 'wait';
    if (d.status === 'done' && !['done', 'fail', 'rej'].includes(st)) st = 'done';
    const dl = Array.isArray(dv.dl) ? dv.dl : [];
    L.push({ id: s.id, no: d.no || 0, br: d.br || C.NB, os: d.status, name: String(k.name || '').slice(0, 60), phone: String(k.phone || '').slice(0, 30), addr: addrOf(d),
      tp: dv.tp, co: dv.co || '', ct: dv.ct || '', ph: dv.ph || '', w1: dv.w1 || '', w2: dv.w2 || '', fee: dv.fee || 0, nt: dv.nt || '', resp: dv.resp || '', rn: dv.rn || '', z: dv.z || '',
      o: typeof dv.o === 'number' ? dv.o : 1e6, st, pt: !!dv.pt, fw: dv.fw || null,
      it: (Array.isArray(d.items) ? d.items : []).map((x, i) => ({ n: String(x.n || '').slice(0, 80), q: x.qty, dq: dl[i] || 0 })) });
  });
  L.sort((a, b) => a.o - b.o || a.no - b.no);
  return { d: input.d, z: cf.exists && Array.isArray(cf.get('z')) ? cf.get('z') : [], L, mgr: isMgr(w), cr: isCourier(w), ord: canOrd(w) };
}
// dlvOrd({ d, ids:[...] }) – סידור ידני של משלוחי היום (שליח או הרשאת הזמנות). הזמנה שאינה בתאריך – מדולגת
async function dlvOrd(request) {
  const w = await staffW(request);
  need(isCourier(w) || canOrd(w));
  const input = inputObject(request);
  C.onlyKeys(input, ['d', 'ids']);
  if (typeof input.d !== 'string' || !D_RE.test(input.d)) throw C.bad('bad-d', 'תאריך לא תקין');
  if (!Array.isArray(input.ids) || !input.ids.length || input.ids.length > MAX_DAY) throw C.bad('bad-ids', 'רשימה לא תקינה');
  const ids = input.ids.map((x) => C.idOf(x, 'הזמנה'));
  if (new Set(ids).size !== ids.length) throw C.bad('bad-ids', 'הזמנה פעמיים');
  const db = T.tdb();
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    await db.runTransaction(async (tx) => {
      const ss = await tx.getAll(...part.map((x) => db.doc('ord/' + x)));
      ss.forEach((s, j) => {
        if (!s.exists) return;
        const d = s.data();
        if (!d.dv || d.dv.d !== input.d || (d.br && d.br !== C.NB && w.mine && !w.mine.includes(d.br))) return;
        tx.update(s.ref, { 'dv.o': i + j }); // בלי upd – סידור לא נחשב התקדמות של ההזמנה (מלאי שמור)
      });
    });
  }
  return { ok: true };
}
// dlvCfg({ z:[{ id?, n }] }) – אזורי משלוח (מנהל). אזור בלי id מקבל מזהה חדש
async function dlvCfg(request) {
  const w = await staffW(request);
  if (!isMgr(w)) throw C.deny('manager-only', 'הגדרת אזורים – מנהל בלבד');
  const input = inputObject(request);
  C.onlyKeys(input, ['z']);
  if (!Array.isArray(input.z) || input.z.length > MAX_Z) throw C.bad('bad-z', `עד ${MAX_Z} אזורים`);
  const used = new Set();
  const z = input.z.map((x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw C.bad('bad-z', 'אזור לא תקין');
    C.onlyKeys(x, ['id', 'n'], 'אזור');
    const n = C.txt(x.n, 40, 'bad-z', 'שם אזור');
    if (!n) throw C.bad('bad-z', 'שם אזור');
    let id = x.id == null || x.id === '' ? '' : String(x.id);
    if (id && !Z_RE.test(id)) throw C.bad('bad-z', 'אזור לא תקין');
    if (!id) { let k = 1; while (used.has('z' + k) || input.z.some((y) => y && y.id === 'z' + k)) k++; id = 'z' + k; }
    if (used.has(id)) throw C.bad('bad-z', 'אזור פעמיים');
    used.add(id);
    return { id, n };
  });
  await T.tdb().doc('dlvcfg/main').set({ z, upd: Date.now(), by: w.uid });
  return { ok: true, z };
}

const wrap = (name, fn) => T.scoped(async (request, deps) => {
  try { return await fn(request, deps); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`dlv: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
const FNS = { dlvSave, dlvSt, dlvImg, dlvPf, dlvDay, dlvOrd, dlvCfg };
for (const [k, f] of Object.entries(FNS)) exports[k] = onCall({}, wrap(k, f));
Object.defineProperty(exports, '_core', { enumerable: false, value: Object.assign({ DST, ST_HE }, FNS) });
