'use strict';
// עסקים ועלויות (שלב 5ב, 20.12.2026; החלטות 39–40) – מנהל־על בלבד.
//   costsDaily (מתוזמנת, פעם ביום 04:00) – לכל עסק: נפח הנתונים (גיבוי בענן + קבצים ב-Storage – הערכה), מספר סריקות AI החודש
//     (scan_usage/_bizm), הודעות המזכירה החודש (sec_usage/{YYYY-MM}.msgs) – נשמר ב-bizcost/{bizId}.calc (מונים בלבד).
//   costsApi – op: get | setPrices | setBiz. המסך רק קורא: העלות = מונה × מחיר יחידה נוכחי (חישוב חשבוני בקריאה, בלי לטעון נתוני עסק).
//     מחירי יחידה (onbcfg/costs: gb, scan, msg) – שדות בהגדרות מנהל־על, בלי ברירת מחדל (לא מומצאים). תשלום חודשי והערה – ידניים (bizcost/{id}.pay / note).
//     המחירון של התוספות (בסיס + תוספת, לפני מע"מ) הוא onbcfg/price של onbAdmin – כאן רק מוצג לפי התוספות הדולקות, לא משוכפל.
// bizcost – אוסף שורש, שרת בלבד, SHARED בכלי ההעברה. עסק הדגמה לא נכלל.
const { HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { onCall, LEGACY_REGION } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const DC = require('./lib/demo-core');

const BKC = 700000, MAX = 100000, PRICE_KEYS = ['gb', 'scan', 'msg'];
const bad = (reason, message) => new HttpsError('invalid-argument', message, { reason });
const onlyKeys = (input, keys) => { if (!Object.keys(input).every((k) => keys.includes(k))) throw bad('bad-input', 'שדה לא מוכר'); };
const ymOf = (now) => new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).slice(0, 7);
const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

async function requireSuper(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'צריך להתחבר לאפליקציה', { reason: 'not-signed-in' });
  if (!(await T.isSuper(uid))) throw new HttpsError('permission-denied', 'הפעולה מותרת למנהל המערכת בלבד', { reason: 'not-superadmin' });
  return uid;
}

// הערכת נפח הגיבוי בענן מתוך bk/meta בלבד (בלי לקרוא את המסמכים): מקטע מלא = BKC תווים, האחרון – חצי (הערכה)
function estBk(meta) {
  if (!meta || typeof meta !== 'object') return 0;
  const chunks = (n) => (Number.isInteger(n) && n > 0 ? (n - 1) * BKC + BKC / 2 : 0);
  let b = chunks(meta.np);
  for (const f of Object.values(meta.files && typeof meta.files === 'object' ? meta.files : {})) if (f && Number.isInteger(f.n)) b += chunks(f.n);
  return Math.round(b);
}
async function storageBytes(bizId) { // עד 5,000 קבצים ראשונים – הערכה. נכשל = null
  try {
    const [files] = await require('firebase-admin/storage').getStorage().bucket().getFiles({ prefix: 'b/' + bizId + '/', maxResults: 5000, autoPaginate: false });
    return files.reduce((s, f) => s + (Number(f.metadata && f.metadata.size) || 0), 0);
  } catch (e) { return null; }
}

// המונים של עסק אחד (מתוך הנתונים שלו בלבד)
async function calcBiz(db, bizId, now, deps) {
  const biz = await T.loadBiz(bizId);
  if (!biz) return null;
  const px = T.bizPrefix(biz), ym = ymOf(now);
  const [mm, sc, su] = await Promise.all([db.doc(px + 'bk/meta').get(), db.doc(px + 'scan_usage/_bizm').get(), db.doc(px + 'sec_usage/' + ym).get()]);
  let meta = null;
  try { meta = mm.exists ? JSON.parse(String(mm.get('data') || '{}')) : null; } catch (e) { meta = null; }
  const st = px ? await ((deps && deps.storageBytes) || storageBytes)(bizId) : null; // לארג' פעמי (שורש) – אי אפשר להפריד קבצים בענן
  return {
    at: now, ym,
    bkBytes: estBk(meta), stBytes: st,
    scans: sc.exists ? (sc.get('day') === 'M:' + ym ? num(sc.get('count')) : 0) : null, // null = אין מונה חודשי לעסק
    msgs: su.exists ? num(su.get('msgs')) : 0,
  };
}

async function runDaily(now, deps) {
  const db = getFirestore();
  const ids = (await db.collection('b').select().get()).docs.map((d) => d.id).filter((id) => !DC.isDemoBiz(id));
  if (!ids.includes(T.BIZ0)) ids.push(T.BIZ0);
  let n = 0, fail = 0;
  for (const id of ids) {
    try {
      const c = await calcBiz(db, id, now, deps);
      if (c) { await db.doc('bizcost/' + id).set({ calc: c }, { merge: true }); n++; }
    } catch (e) { fail++; logger.error('costsDaily: biz failed', { name: e && e.name }); }
  }
  return { n, fail };
}

const priceOf = (s) => { const d = s && s.exists ? s.data() : {}; const o = {}; for (const k of PRICE_KEYS) o[k] = typeof d[k] === 'number' && d[k] >= 0 ? d[k] : null; return o; };
// עלות = מונה × מחיר יחידה נוכחי. מחיר חסר = null (לא נחשב). כל המספרים – הערכה
function costOf(calc, P) {
  if (!calc) return null;
  const gb = (num(calc.bkBytes) + num(calc.stBytes)) / 1e9;
  const o = {
    gb: r2(gb * 1000) / 1000, storage: P.gb == null ? null : r2(gb * P.gb),
    scans: calc.scans, scan: P.scan == null || calc.scans == null ? null : r2(calc.scans * P.scan),
    msgs: calc.msgs, msg: P.msg == null ? null : r2(calc.msgs * P.msg),
  };
  const known = [o.storage, o.scan, o.msg].filter((x) => x != null);
  o.total = known.length ? r2(known.reduce((s, x) => s + x, 0)) : null;
  o.partial = [o.storage, o.scan, o.msg].some((x) => x == null);
  return o;
}

async function opGet(db) {
  const [bs, cs, ps, cp] = await Promise.all([db.collection('b').select('name', 'status', 'features', 'demo').get(), db.collection('bizcost').get(), db.doc('onbcfg/costs').get(), db.doc('onbcfg/price').get()]);
  const P = priceOf(ps), pl = cp.exists ? cp.data() : {};
  const price = { base: typeof pl.base === 'number' ? pl.base : null, items: pl.items && typeof pl.items === 'object' ? pl.items : {} };
  const bc = new Map(cs.docs.map((d) => [d.id, d.data()]));
  const list = bs.docs.filter((d) => !d.get('demo') && !DC.isDemoBiz(d.id)).map((d) => ({ id: d.id, name: d.get('name') || '', status: d.get('status') === 'active' ? 'active' : 'suspended', features: d.get('features') || {} }));
  if (!list.some((x) => x.id === T.BIZ0)) list.push({ id: T.BIZ0, name: "לארג' פעמי", status: 'active', features: {} });
  const rows = list.map((b) => {
    const c = bc.get(b.id) || {};
    const plan = price.base == null ? null : r2(price.base + Object.entries(price.items).filter(([k, v]) => b.features[k] === true && typeof v === 'number').reduce((a, [, v]) => a + v, 0));
    const cost = costOf(c.calc, P);
    const pay = typeof c.pay === 'number' ? c.pay : null;
    return { id: b.id, name: b.name, status: b.status, at: c.calc ? c.calc.at : null, cost, pay, note: typeof c.note === 'string' ? c.note : '', plan, profit: pay != null && cost && cost.total != null ? r2(pay - cost.total) : null };
  }).sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id, 'he'));
  return { ok: true, prices: P, rows };
}

async function api(request) {
  const by = await requireSuper(request);
  const input = inputObject(request);
  const db = getFirestore();
  const numOk = (v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX);
  if (input.op === 'get') { onlyKeys(input, ['op']); return opGet(db); }
  if (input.op === 'setPrices') {
    onlyKeys(input, ['op', ...PRICE_KEYS]);
    const up = { upd: Date.now(), by };
    for (const k of PRICE_KEYS) { if (!(k in input)) continue; if (!numOk(input[k])) throw bad('bad-price', 'מחיר לא תקין'); up[k] = input[k]; }
    await db.doc('onbcfg/costs').set(up, { merge: true });
    return { ok: true, prices: priceOf(await db.doc('onbcfg/costs').get()) };
  }
  if (input.op === 'setBiz') {
    onlyKeys(input, ['op', 'bizId', 'pay', 'note']);
    if (typeof input.bizId !== 'string' || !T.BIZ_RE.test(input.bizId) || DC.isDemoBiz(input.bizId)) throw bad('bad-biz', 'מזהה עסק לא תקין');
    if (input.bizId !== T.BIZ0 && !(await db.doc('b/' + input.bizId).get()).exists) throw new HttpsError('not-found', 'העסק לא נמצא', { reason: 'no-biz' });
    const up = {};
    if ('pay' in input) { if (!numOk(input.pay)) throw bad('bad-pay', 'סכום לא תקין'); up.pay = input.pay; }
    if ('note' in input) { if (typeof input.note !== 'string') throw bad('bad-note', 'הערה לא תקינה'); up.note = input.note.trim().slice(0, 200); }
    up.upd = Date.now(); up.by = by;
    await db.doc('bizcost/' + input.bizId).set(up, { merge: true });
    return { ok: true };
  }
  throw bad('bad-op', 'פעולה לא מוכרת');
}

const wrap = (fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('costs: failed', { name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});

exports.costsApi = onCall({ memory: '256MiB' }, wrap(api));
exports.costsDaily = onSchedule({ region: LEGACY_REGION, schedule: 'every day 04:00', timeZone: 'Asia/Jerusalem', timeoutSeconds: 540, memory: '512MiB' }, async () => {
  const r = await runDaily(Date.now());
  logger.info('costsDaily', r);
});
Object.defineProperty(exports, '_core', { enumerable: false, value: { api: wrap(api), runDaily, calcBiz, costOf, estBk } });
