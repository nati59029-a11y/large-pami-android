'use strict';
// הזמנות מהמזכירה ועדכוני לקוח (7.12.2026).
//   ordLineOk({ id, pid }) – חלק ב: עובד עם הרשאת הזמנות (בסניף ההזמנה) מאשר שורה שסומנה "לבדיקה" (ord.chk, ראו orders.js). המוצר יוצא מהרשימה,
//                            ורשימה ריקה נמחקת. יומן ההזמנה: act 'chk'. הזמנה בלי chk / מוצר שלא ברשימה – no-chk.
//   ordWaNotify / ordWaNotifyB – חלק ג: טריגר על כתיבת ord/{oid} (לארג' פעמי במצב legacy, בשורש) / b/{bizId}/ord/{oid}. אירוע לפי שינוי בהזמנה →
//     הודעת ווטסאפ ללקוח בתבנית מאושרת (lib/ar-send.js sendWa, noDoc; אסימון העסק ואם אין – הגלובלי; "עצור הכל" ומונה היציאות היומי – כמו שאר השליחות).
//     אירועים (EV): new – הזמנה נוצרה; ok – new→work ("בטיפול" = אושרה); rdy – משלוח מסוג איסוף עצמי (dv.tp 'self') עבר ל"מוכן", או הזמנה מהקישור
//       עם איסוף עצמי שליקוטה הושלם (pk.st 'ok'); out – status 'out' / "נשלח" (shp) / משלוח יצא (dv.st 'out'); done – status 'done' / משלוח סופק;
//       bal – status 'wait_pay' (סכום AC.payOf); when – תאריך או חלון המשלוח (dv.d / w1 / w2) השתנה אחרי שנקבע.
//     הגדרות: ordcfg/main.wn = { <ev>: true } – מנהל מדליק כל הודעה (setOrderCfg { wn }). ברירת מחדל: הכול כבוי.
//     תבנית: ordcfg/main.owt[<ev>] – נכתבת רק כשהתבנית אושרה ב-Meta (wa-es.js applyStatuses). אין תבנית / אין חיבור / אין טלפון / כבוי → לא נשלח כלום.
//     פעם אחת לכל אירוע: ordwa/{oid}_{ev}[_<מועד>] (create). תיעוד: ord/{oid}/log act 'wa' עם התוצאה שהשירות החזיר –
//       "התקבלה בווטסאפ" רק כשה-API החזיר מזהה הודעה (wamid). לא "נשלח"/"נקרא" (אין כאן אישורי מסירה). כשל – הסיבה (why). לא נכתב על מסמך ההזמנה עצמו (בלי טריגר חוזר).
const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { FieldValue } = require('firebase-admin/firestore');
const { onCall } = require('./lib/region');
const T = require('./lib/tenant');
const { inputObject } = require('./lib/roles');
const O = require('./orders')._core;
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const { NEW_REGION } = require('./lib/region');
const AC = require('./lib/ar-calc');
const WA_ACCESS_TOKEN = defineSecret('WA_ACCESS_TOKEN'); // אותו סוד של המזכירה ושל ar.js
const sv = (x) => { try { return x.value() || ''; } catch (e) { return ''; } };

async function ordLineOk(request) {
  const w = await O.who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'pid']);
  const id = O.idOf(input.id, 'הזמנה'), pid = O.idOf(input.pid, 'מוצר');
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  let left = 0;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    O.ordAccess(w, s.exists ? s.data() : null);
    const chk = Array.isArray(s.get('chk')) ? s.get('chk') : [];
    if (!chk.includes(pid)) throw O.pre('no-chk', 'השורה כבר אושרה או לא סומנה לבדיקה');
    const rest = chk.filter((x) => x !== pid);
    left = rest.length;
    tx.update(ref, { chk: rest.length ? rest : FieldValue.delete(), upd: Date.now() });
    const it = (s.get('items') || []).find((x) => x && x.pid === pid);
    tx.set(O.logRef(db, id), O.logData(w, 'chk', 'שורה אושרה: ' + String((it && it.n) || pid).slice(0, 80)));
  });
  return { ok: true, left };
}

// ---------- חלק ג: הודעות ווטסאפ לפי סטטוס ----------
const EV = ['new', 'ok', 'rdy', 'out', 'done', 'bal', 'when'];
const EV_HE = { new: 'ההזמנה התקבלה', ok: 'ההזמנה אושרה', rdy: 'מוכנה לאיסוף', out: 'יצאה למשלוח', done: 'סופקה', bal: 'נותרה יתרה לתשלום', when: 'שינוי במועד' };
const WHY_HE = { 'no-tpl': 'אין תבנית מאושרת', 'no-wa': 'ווטסאפ לא מחובר', stopped: '"עצור הכל" מופעל', limit: 'הגיעו לתקרת ההודעות היומית', 'bad-to': 'אין טלפון תקין ללקוח', 'no-wa-token': 'ווטסאפ לא מחובר בשרת' };
const dvOf = (d) => (d && d.dv && typeof d.dv === 'object' ? d.dv : {});
const ymd = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
const whenOf = (dv) => [ymd(dv.d), dv.w1 && dv.w2 ? dv.w1 + '–' + dv.w2 : dv.w1 || ''].filter(Boolean).join(' ');
// האירועים שהשינוי הזה יוצר (לפי הסדר). a = לפני (או null), b = אחרי
function evOf(a, b) {
  if (!b) return [];
  if (!a) return b.status === 'new' && !(b.sec && b.sec.ch === 'wa' && /^wo/.test(String(b.sec.in || ''))) ? ['new'] : []; // הזמנה מהשיחה בווצאפ (secretary-wa-ord.js) – הלקוח כבר קיבל שם את מספר ההזמנה
  const out = [];
  const st = a.status !== b.status ? b.status : '';
  const da = dvOf(a), db = dvOf(b);
  if (st === 'work' && a.status === 'new') out.push('ok');
  if ((db.st === 'ready' && da.st !== 'ready' && db.tp === 'self') || (b.web && b.web.ship === 'pick' && b.pk && b.pk.st === 'ok' && !(a.pk && a.pk.st === 'ok'))) out.push('rdy');
  if (st === 'out' || (b.shp && !a.shp) || (db.st === 'out' && da.st !== 'out' && db.tp !== 'self')) out.push('out');
  if (st === 'done' || (db.st === 'done' && da.st !== 'done')) out.push('done');
  if (st === 'wait_pay') out.push('bal');
  if (da.d && (da.d !== db.d || (da.w1 || '') !== (db.w1 || '') || (da.w2 || '') !== (db.w2 || '')) && whenOf(db)) out.push('when');
  return out.filter((x, i, L) => L.indexOf(x) === i);
}
const ilsOf = (v) => '₪' + (Math.round((+v || 0) * 100) / 100).toFixed(2);
function paramsOf(ev, d) {
  const nm = String((d.cust && d.cust.name) || 'לקוח').slice(0, 60), no = String(d.no || '');
  if (ev === 'new') return [nm, no, ilsOf(AC.payOf(d))];
  if (ev === 'bal') return [nm, no, ilsOf(AC.payOf(d))];
  if (ev === 'when') return [nm, no, whenOf(dvOf(d))];
  return [nm, no];
}
// אירוע אחד בהזמנה אחת. מחזיר את הרשומה שנכתבה ליומן, או null (כבוי / כבר טופל)
async function sendEv(db, oid, d, ev, cfg, o) {
  const wn = cfg.wn && typeof cfg.wn === 'object' ? cfg.wn : {};
  if (wn[ev] !== true) return null;
  const key = oid + '_' + ev + (ev === 'when' ? '_' + require('node:crypto').createHash('sha1').update(whenOf(dvOf(d))).digest('hex').slice(0, 10) : '');
  try { await db.doc('ordwa/' + key).create({ at: o.now, ev }); } catch (e) { if (e && (e.code === 6 || e.code === 'already-exists')) return null; throw e; }
  const owt = cfg.owt && typeof cfg.owt === 'object' ? cfg.owt : {};
  const tpl = typeof owt[ev] === 'string' && /^[a-z0-9_]{1,100}$/.test(owt[ev]) ? owt[ev] : '';
  const phone = d.cust && d.cust.phone;
  let r;
  if (!tpl) r = { ok: false, why: 'no-tpl' };
  else r = await require('./lib/ar-send').sendWa(db, { to: phone, tpl: { name: tpl, lang: 'he', params: paramsOf(ev, d) }, noDoc: true, auto: true, by: 'sys', token: o.token, bizId: o.bizId, now: o.now, send: o.send });
  const note = 'ווטסאפ "' + EV_HE[ev] + '": ' + (r.ok ? 'התקבלה בווטסאפ' + (r.id ? ' (' + String(r.id).slice(0, 80) + ')' : '') : 'לא נשלחה – ' + (WHY_HE[r.why] || r.why || 'שגיאה'));
  await db.collection(`ord/${oid}/log`).add({ t: o.now, by: 'sys', act: 'wa', note: note.slice(0, 300), ev, ok: !!r.ok, why: r.ok ? '' : String(r.why || '').slice(0, 40) });
  await db.doc('ordwa/' + key).set({ ok: !!r.ok, why: r.ok ? '' : String(r.why || '').slice(0, 40), id: r.id || '' }, { merge: true });
  return { ev, ok: !!r.ok, why: r.why || '' };
}
// גוף הטריגר, בתוך העסק (T.runInBiz). o = { now?, token?, send?, bizId }
async function onOrd(oid, a, b, o) {
  if (b && b.src === 'site') return []; // 8.12.2026 (א6): הזמנה מהאתר – ההודעות ללקוח נשלחות מהאתר (מייל לכל שינוי סטטוס, החלטה 5)
  const evs = evOf(a, b);
  if (!evs.length) return [];
  const s = T.scope();
  if (!s || !s.biz || !s.biz.features || s.biz.features.orders !== true || s.biz.status !== 'active') return [];
  const db = T.tdb();
  const cs = await db.doc('ordcfg/main').get();
  const cfg = cs.exists ? cs.data() || {} : {};
  if (!cfg.wn || !EV.some((k) => cfg.wn[k] === true)) return [];
  const out = [];
  for (const ev of evs) { const r = await sendEv(db, oid, b, ev, cfg, Object.assign({ now: Date.now(), bizId: s.bizId }, o)); if (r) out.push(r); }
  return out;
}
async function runEv(bizId, oid, ev, o) {
  const biz = await T.loadBiz(bizId);
  if (!biz) return [];
  const a = ev.data && ev.data.before && ev.data.before.exists ? ev.data.before.data() : null;
  const b = ev.data && ev.data.after && ev.data.after.exists ? ev.data.after.data() : null;
  try {
    return await T.runInBiz({ bizId, prefix: T.bizPrefix(biz), biz }, () => onOrd(oid, a, b, Object.assign({ token: sv(WA_ACCESS_TOKEN) }, o || {})));
  } catch (e) { logger.error('ordWaNotify failed', { bizId, name: e && e.name, code: e && e.code }); return []; }
}
const TOPTS = { region: NEW_REGION, retry: false, timeoutSeconds: 60, memory: '256MiB', maxInstances: 5, secrets: [WA_ACCESS_TOKEN, require('./lib/wa-tok').WA_TOK_KEY] };
// בשורש – רק לארג' פעמי במצב legacy (בלי מסמך b/largpeami, או dataRoot legacy)
exports.ordWaNotify = onDocumentWritten(Object.assign({ document: 'ord/{oid}' }, TOPTS), async (ev) => {
  const biz = await T.loadBiz(T.BIZ0);
  if (!biz || T.bizPrefix(biz) !== '') return;
  await runEv(T.BIZ0, ev.params.oid, ev);
});
exports.ordWaNotifyB = onDocumentWritten(Object.assign({ document: 'b/{bizId}/ord/{oid}' }, TOPTS), async (ev) => {
  if (!T.BIZ_RE.test(String(ev.params.bizId || ''))) return;
  const biz = await T.loadBiz(ev.params.bizId);
  if (!biz || T.bizPrefix(biz) !== 'b/' + ev.params.bizId + '/') return;
  await runEv(ev.params.bizId, ev.params.oid, ev);
});

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`ord-notify: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.ordLineOk = onCall({}, wrap('ordLineOk', ordLineOk));
Object.defineProperty(exports, '_core', { enumerable: false, value: { ordLineOk, evOf, onOrd, paramsOf, EV, EV_HE, call: { ordLineOk: wrap('ordLineOk', ordLineOk) } } });
