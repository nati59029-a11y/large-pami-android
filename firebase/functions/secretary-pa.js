'use strict';
// קבלה אוטומטית מאסמכתא של לקוח (16.12.2026, משימה 2026-12-16_קבלה-אוטומטית-מאסמכתא, סבב 1).
// לא מייצא onCall – רץ בתוך workIn של תור החשבוניות (secretary-inv.js), כלומר בתוך secWaWork ו-T.runInBiz של העסק.
//
// הזרימה (רק כשהמנהל הדליק את המתג arcfg/main.pa.on; כבוי – tryProof מחזיר null אחרי קריאה אחת, וממשיכים בדיוק כמו קודם):
//   קובץ ממייל / ווטסאפ → השולח (מייל: רשומת המייל ב-sec_in – אימות DKIM/DMARC, חשוד; ווטסאפ: המספר מה-webhook החתום)
//   → לא ספק מקושר, לא מנהל / עובד → לקוח לפי המייל / הטלפון בכרטיס בלבד (mail, cts, bml / phone, phs, phx, cust/p{טלפון})
//   → יש לו חשבונית פתוחה → זיהוי אסמכתא (הנחיה paproof, דרך מכסת הסריקה של העסק) → לא אסמכתא: null (תור הספקים כרגיל)
//   → אסמכתא: נשמרת ב-arproof/pa{טביעת הקובץ} עם המקור → כל התנאים (lib/ar-pa.js paNo) → כולם עוברים: rcCore עם הקצאה לחשבונית האחת
//     ועם האסמכתא → שליחה בערוץ המקור (אם afterIssue עוד לא שלח בו) → התראה למנהל. אחרת – התראה למנהל עם הסיבה (בלי קבלה).
//   הרשומה בתור הספקים נסגרת כ"לא חשבונית – אסמכתא של לקוח" (st:'rej', rejBy:'auto', notInv:'payproof', pf).
// תוכן הקובץ הוא מידע בלבד: הנמען לעולם לא נלקח מהקובץ – רק מהשולח המזוהה. הקבלה מופקת בשם המנהל שהדליק את המתג (pa.uid).
// arproof/{pa…}.pa = { st:'rc'|'mgr'|'err', why[], cust, inv, amt (אגורות), rc, no, ai:{method,amt,cur,date,ref,payer,via} (פרטי המוטב לא נשמרים), rk, t }   src = { ch, from, in, inv }
// arcfg/pa_{יום} = { n, c:{ [custId]: n } } – מונה יומי נפרד (לא המונה של כלל הלקוח)
const logger = require('firebase-functions/logger');
const { FieldValue } = require('firebase-admin/firestore');
const T = require('./lib/tenant');
const scan = require('./lib/scan');
const P = require('./lib/ar-pa');
const SI = require('./lib/sec-inv');
const ST = require('./lib/sec-th');
const W = require('./lib/sec-wa');
const S = require('./lib/ar-send');
const ARD = require('./lib/ar-doc');
const C = require('./secretary')._core;
const AR = () => require('./ar')._core;
const AF = () => require('./ar-file')._core;
const WA = () => require('./secretary-wa')._core;
const TH = () => require('./secretary-th');
const PERM = () => require('./lib/sec-perm');

const OLD_MS = 48 * 3600e3;   // כמו מייל ישן (lib/sec-google OLD_MS)
const PF_CH = 700000;         // גודל חלק ב-arproof/{id}/p/{k} – כמו arProof (ar.js)
const CUST_MAX = 5, SCAN_MAX = 3000, OPEN_MAX = 50, DOC_SCAN = 2000;
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const RACE = Object.freeze(['pa-open', 'bad-alloc', 'proof-used', 'pa-proof']); // מצב השתנה בינתיים (תשלום ידני) – למנהל, לא "כשל"
// בדיקות בלבד: transport מדומה למייל (lib/ar-send deps) ושליחת ווטסאפ מדומה. בפרודקשן null
const _t = { mail: null, send: null };

const sv = (s) => { try { return s.value() || ''; } catch (e) { return ''; } };
const why = (e) => String((e && e.details && e.details.reason) || (e && e.code) || 'error').slice(0, 40);
const plog = (act, extra) => Object.assign(C.logData('', 'auto', act, extra), { ch: 'inv' });
const shek = (ag) => '₪' + (ag / 100).toLocaleString('he-IL', { minimumFractionDigits: ag % 100 ? 2 : 0, maximumFractionDigits: 2 });
const M_TXT = { transfer: 'העברה', card: 'אשראי', chq: 'צ\'ק', cash: 'מזומן' };

// ---------- השולח ----------
async function senderOf(db, x, now) {
  const s0 = (x.src || [])[0] || {};
  const t = Number(s0.t) || 0;
  if (s0.ch === 'mail') {
    const from = ST.mailNorm(s0.from);
    if (!from) return null;
    // אימות השולח – מרשומת המייל עצמה (sec_in, לפי מזהה Gmail). לא נמצאה – לא מאומת
    const ms = typeof s0.in === 'string' && s0.in ? (await db.collection('sec_in').where('gid', '==', s0.in).limit(3).get()).docs : [];
    return { ch: 'mail', from, to: from, key: SI.senderKey('mail', s0.from), auth: ms.length > 0 && s0.ua !== true && ms.every((d) => d.get('auth') === true),
      sus: s0.sus === true || x.sus === true || ms.some((d) => d.get('st') === 'sus'), old: now - t > OLD_MS, mails: ms.map((d) => d.id), t, in: String(s0.in || '') };
  }
  if (s0.ch === 'wa') {
    const loc = W.localOf(String(s0.from || ''));
    if (!loc) return null;
    // ווטסאפ: המספר מגיע מה-webhook החתום (secWaHook) – זה האימות
    return { ch: 'wa', from: loc, to: String(s0.from), key: SI.senderKey('wa', s0.from), auth: true, sus: s0.sus === true || x.sus === true, old: now - t > OLD_MS, mails: [], t, in: String(s0.in || '') };
  }
  return null;
}
// מנהל / עובד של העסק (טלפון / מייל בכרטיס) – לא נכנס לזרימה
async function isStaff(db, snd) {
  const f = snd.ch === 'wa' ? ['phone', snd.from] : ['email', snd.from];
  const [a, s] = await Promise.all([db.collection('admins').where(f[0], '==', f[1]).limit(1).get(), db.collection('staff').where(f[0], '==', f[1]).limit(1).get()]);
  return !a.empty || !s.empty;
}
// לקוחות לפי המייל / הטלפון בכרטיס בלבד (בלי שם, ח"פ או היסטוריה). לקוח שהועבר (mv) – לא נחשב
async function custIds(db, snd) {
  const ids = new Set();
  const add = (d) => { if (d && d.exists && !d.get('mv')) ids.add(d.id); };
  if (snd.ch === 'mail') {
    (await db.collection('cust').where('mail', '==', snd.from).limit(CUST_MAX).get()).docs.forEach(add);
    const all = await db.collection('cust').select('mail', 'bml', 'cts', 'mv').limit(SCAN_MAX).get();
    for (const d of all.docs) if (!d.get('mv') && ST.custMails(d.data()).includes(snd.from)) ids.add(d.id);
  } else {
    add(await db.doc('cust/p' + snd.from).get());
    const qs = await Promise.all([['phx', 'array-contains'], ['phone', '=='], ['phs', 'array-contains']].map(([f, op]) => db.collection('cust').where(f, op, snd.from).limit(CUST_MAX).get()));
    qs.forEach((q) => q.docs.forEach(add));
  }
  return [...ids].slice(0, CUST_MAX + 1);
}
// חשבוניות פתוחות של הלקוח (חוב, לא מבוטלות, open > 0) – כמו rcCore
async function openOf(db, cid) {
  const q = await db.collection('ardoc').where('cust', '==', cid).where('open', '>', 0).limit(OPEN_MAX).get();
  return q.docs.filter((d) => ARD.isDr(d.data()) && !d.get('void')).map((d) => ({ id: d.id, no: d.get('no'), open: d.get('open'), d: String(d.get('d') || ''), dr: true }));
}
// בדיקה זולה לפני סריקת כרטיסי הלקוחות: יש בעסק חשבונית פתוחה כלשהי (חוב, לא מבוטלת). 50 מסמכים פתוחים בלי אף חוב – ממשיכים (לא מנחשים)
async function anyOpen(db) {
  const q = await db.collection('ardoc').where('open', '>', 0).limit(OPEN_MAX).get();
  return q.size >= OPEN_MAX || q.docs.some((d) => ARD.isDr(d.data()) && !d.get('void'));
}
// מספר האסמכתא כבר רשום אצל הלקוח: בקבלה / חשבונית מס קבלה שלא בוטלה (גם ידנית – pay.conf, מנורמל כמו ref),
// או באסמכתא אחרת מאותו לקוח (כל מצב – גם כזו שהועברה למנהל)
async function refUsed(db, cid, ref, rk, pid) {
  if (!ref) return false;
  const [ds, ps] = await Promise.all([db.collection('ardoc').where('cust', '==', cid).select('pay', 'void').limit(DOC_SCAN).get(), rk ? db.collection('arproof').where('pa.rk', '==', rk).limit(5).get() : null]);
  if (ds.docs.some((d) => !d.get('void') && P.refOf((d.get('pay') || {}).conf) === ref)) return true;
  return !!(ps && ps.docs.some((d) => d.id !== pid));
}
// סבב 2: מספר האסמכתא שווה למספר של מסמך של העסק (חשבונית, קבלה, הצעה...) – כנראה המסמך של העסק נשלח בחזרה ולא אישור העברה
async function refIsDoc(db, ref) {
  if (!/^\d{1,9}$/.test(String(ref || ''))) return false;
  return !(await db.collection('ardoc').where('no', '==', Number(ref)).limit(1).get()).empty;
}
// המייל כבר בטיפול של כלל לקוח / "תטפלי בזה" (מסמך שכבר הופק לפי המייל, או תוכנית קיימת)
async function mailBusy(db, snd) {
  for (const mid of snd.mails) {
    const [rq, th] = await Promise.all([db.doc('arcfg/req_' + TH().docReq(mid)).get(), db.doc('sec_th/' + mid).get()]);
    if (rq.exists || th.exists) return true;
  }
  return false;
}
// עותק של הקובץ באסמכתא (sec_inv נמחק אחרי 30 יום). אותו קובץ → אותו מזהה; קיים – לא נכתב שוב
async function saveProof(db, pid, uid, x, data, snd, invId, now) {
  const ref = db.doc('arproof/' + pid);
  if ((await ref.get()).exists) return false;
  const np = Math.max(1, Math.ceil(data.length / PF_CH));
  for (let k = 0; k < np; k += 10) {
    const b = db.batch();
    for (let j = k; j < Math.min(np, k + 10); j++) b.set(ref.collection('p').doc(String(j)), { data: data.slice(j * PF_CH, (j + 1) * PF_CH) });
    await b.commit();
  }
  try {
    await ref.create({ by: UID_RE.test(String(uid || '')) ? uid : '', np, at: now, done: true, doneAt: now, mime: String(x.mime || ''), size: Number(x.size) || 0,
      src: { ch: snd.ch, from: snd.ch === 'wa' ? snd.to : snd.from, in: snd.in.slice(0, 100), inv: invId } });
  } catch (e) { if (!(e && e.code === 6)) throw e; return false; }
  return true;
}
// מונה יומי: עד DAY_MAX לעסק ו-CUST_DAY_MAX ללקוח. מחזיר '' (נספר) או סיבה
async function takeDay(db, cid, now) {
  const ref = db.doc('arcfg/pa_' + C.dayKey(now));
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const n = s.exists ? Number(s.get('n')) || 0 : 0;
    const c = s.exists && s.get('c') && typeof s.get('c') === 'object' ? s.get('c') : {};
    if (n >= P.DAY_MAX) return 'day-cap';
    if ((Number(c[cid]) || 0) >= P.CUST_DAY_MAX) return 'cust-day-cap';
    tx.set(ref, { n: n + 1, c: { [cid]: (Number(c[cid]) || 0) + 1 } }, { merge: true });
    return '';
  });
}
// ההפקה נכשלה אחרי שנלקח מקום במונה – המקום חוזר
async function giveDay(db, cid, now) {
  const ref = db.doc('arcfg/pa_' + C.dayKey(now));
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return;
    const n = Number(s.get('n')) || 0, c = s.get('c') && typeof s.get('c') === 'object' ? s.get('c') : {};
    tx.set(ref, { n: Math.max(0, n - 1), c: { [cid]: Math.max(0, (Number(c[cid]) || 0) - 1) } }, { merge: true });
  }).catch(() => {});
}
// כשל בהפקה: מונה רציף; FAIL_MAX → המתג נכבה לבד. הצלחה – המונה מתאפס
async function failCount(db, ok, now) {
  const ref = db.doc('arcfg/main');
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const pa = s.exists && s.get('pa') && typeof s.get('pa') === 'object' ? s.get('pa') : null;
    if (!pa) return false;
    if (ok) { if (pa.fail) tx.update(ref, { 'pa.fail': 0 }); return false; }
    const f = (Number(pa.fail) || 0) + 1;
    const off = f >= P.FAIL_MAX && pa.on === true;
    tx.update(ref, Object.assign({ 'pa.fail': f }, off ? { 'pa.on': false, 'pa.offAt': now, 'pa.offBy': 'auto' } : {}));
    return off;
  }).catch(() => false);
}

// ---------- שליחה בערוץ המקור ----------
// afterIssue (בתוך rcCore) כבר שלח לפי cust.snd. אם עוד לא נשלח בהצלחה בערוץ שממנו הגיעה האסמכתא – שולחים בו (בלי כפילות באותו ערוץ).
// ווטסאפ בלי תבנית מאושרת: בתוך חלון 24 השעות מההודעה של הלקוח – הודעת מסמך (sendWa win). מחוץ לחלון – לא נשלח, והמנהל מקבל התראה
async function sendSrc(db, w, res, snd, cfg) {
  const A = AR();
  const doc = await A.docOf(db, res.id);
  // ניסיון חוזר (אותו reqId – rcCore מחזיר dup בלי sent): מה שכבר נשלח – מהמסמך עצמו
  const recs = res.dup ? (Array.isArray(doc.sent) ? doc.sent : []) : Array.isArray(res.sent) ? res.sent : [];
  if (recs.some((r) => r && r.ch === snd.ch && r.ok)) return recs;
  const buf = await A.docBuf(db, w, doc, cfg, false);
  let r;
  if (snd.ch === 'mail') r = await A.sendDoc(db, w, doc, 'mail', snd.to, true, buf, cfg, false, _t.mail ? { mail: _t.mail } : undefined);
  else {
    r = await A.sendDoc(db, w, doc, 'wa', snd.to, true, buf, cfg, false, _t.send ? { send: _t.send } : undefined);
    const now = Date.now();
    if (!r.ok && r.why === 'no-tpl' && W.inWindow(snd.t, now)) {
      const nm = A.docName(doc, false);
      const lk = await AF().mkLink({ biz: w.bizId, id: ARD.fileOf(doc.id, false), n: nm });
      r = await S.sendWa(db, { to: snd.to, win: true, caption: `קבלה מס׳ ${doc.no} על סך ${shek(doc.gross)}${cfg.name ? '\n' + cfg.name : ''}`, link: lk.url, fileName: nm,
        auto: true, by: w.uid, token: sv(A.WA_ACCESS_TOKEN), now, send: _t.send || undefined });
    }
  }
  const rr = Object.assign({}, r, { auto: true, by: w.uid });
  await A.docRecord(db, res.id, [rr]);
  return recs.concat([rr]);
}

// ---------- השלמה אחרי נפילה ----------
// p = arproof קיים. הקבלה כבר הופקה (used) אבל הסיום לא נרשם – שליחה בערוץ המקור (בלי כפילות: מה שכבר נשלח נקרא מהמסמך) והתראה.
// לא הופקה ולא נרשמה החלטה – למנהל (לא מנסים לבד שוב). בכל מקרה הרשומה בתור הספקים נסגרת כאסמכתא
async function resume(db, id, pid, p, snd, cfg, o, now) {
  const p0 = p.pa && typeof p.pa === 'object' ? p.pa : {};
  const rc = typeof p.used === 'string' ? p.used : '';
  let st = p0.st || '';
  const whyL = Array.isArray(p0.why) ? p0.why : [];
  if (rc && st !== 'rc') {
    const doc = await AR().docOf(db, rc);
    const sc = T.scope() || {};
    const w = { uid: doc.by, bizId: sc.bizId, biz: sc.biz, role: 'manager', auto: true, mine: null };
    const sent = await sendSrc(db, w, { id: rc, dup: true }, snd, cfg).catch(() => []);
    st = 'rc';
    await db.doc('arproof/' + pid).set({ pa: { st, why: [], rc, no: doc.no, t: now } }, { merge: true });
    await WA().notifyMgrs(db, 'pa|' + rc, 'הופקה קבלה אוטומטית מאסמכתא', `הופקה קבלה #${doc.no} מאסמכתא של לקוח (${shek(doc.gross)}). `
      + (sent.some((r) => r && r.ok) ? 'הקבלה נשלחה ללקוח.' : 'הקבלה לא נשלחה ללקוח – אפשר לשלוח מכרטיס הלקוח.') + ' אם זו טעות – אפשר לבטל את הקבלה בכרטיס הלקוח (ביטול קבלה).', now).catch(() => {});
  } else if (!st) {
    st = 'mgr';
    await db.doc('arproof/' + pid).set({ pa: { st, why: ['fail', 'retry'], t: now } }, { merge: true });
    await WA().notifyMgrs(db, 'pa|' + pid, 'אסמכתא מלקוח – לא הופקה קבלה לבד', 'הגיעה אסמכתא מלקוח, והטיפול בה נקטע באמצע. לא הופקה קבלה לבד. האסמכתא נשמרה – אפשר להפיק קבלה ידנית בכרטיס הלקוח.', now).catch(() => {});
  }
  await o.live({ st: 'rej', k: 'unk', notInv: 'payproof', pf: pid, rejAt: now, rejBy: 'auto', el: false, why: ['type'], wk: FieldValue.delete(), qwt: FieldValue.delete(), purgeAt: now + SI.KEEP_DAYS * 864e5 });
  await db.collection('sec_log').doc().set(plog('paProof', { tgt: id, note: st + ':resume' }));
  return { k: 'unk', notInv: 'payproof', pa: st, pf: pid, rc: st === 'rc' ? rc || p0.rc || '' : '', why: st === 'rc' ? [] : whyL.length ? whyL : ['fail', 'retry'] };
}

// ---------- הכניסה מ-workIn ----------
// o: { now, ai(file) – זיהוי (מודל), live(update) – עדכון sec_inv רק אם לא נדחה בינתיים, scanUid, userDay }
// מחזיר null (לא אסמכתא של לקוח מוכר – ממשיכים לזיהוי הרגיל) או תוצאה (הרשומה בתור הספקים כבר נסגרה)
async function tryProof(db, id, x, data, o) {
  const now = o.now || Date.now();
  const ms = await db.doc('arcfg/main').get();
  const cfg = ms.exists ? ms.data() || {} : {};
  const pa = cfg.pa && typeof cfg.pa === 'object' && !Array.isArray(cfg.pa) ? cfg.pa : null;
  if (!pa || pa.on !== true) return null; // המתג כבוי (ברירת המחדל) – בדיוק כמו קודם
  const pid = P.proofIdOf(id);
  if (!pid) return null;
  const snd = await senderOf(db, x, now);
  if (!snd) return null;
  // ניסיון חוזר אחרי נפילה (הרשומה חזרה לתור): הקובץ כבר נשמר כאסמכתא – לא מזהים ולא מפיקים שוב, רק משלימים את הסיום
  const ex = await db.doc('arproof/' + pid).get();
  if (ex.exists && ex.get('src')) return resume(db, id, pid, ex.data() || {}, snd, cfg, o, now);
  // ספק מקושר (sec_cfg/inv.links) – תור הספקים כרגיל
  if (SI.invCfgOf(await db.doc('sec_cfg/inv').get()).links[snd.key]) return null;
  if (await isStaff(db, snd)) return null;
  if (!(await anyOpen(db))) return null; // אין בעסק חשבונית פתוחה – בלי סריקת הכרטיסים
  const ids = await custIds(db, snd);
  if (!ids.length) return null;
  const cards = (await db.getAll(...ids.map((c) => db.doc('cust/' + c)))).filter((s) => s.exists && !s.get('mv'));
  if (!cards.length) return null;
  const opens = {};
  for (const c of cards) opens[c.id] = await openOf(db, c.id);
  if (!cards.some((c) => opens[c.id].length)) return null; // אין חשבונית פתוחה – אין מה להתאים, תור הספקים כרגיל
  // הזיהוי – דרך מכסת הסריקה של העסק (קובץ = 1), כמו הזיהוי הרגיל. מכסה מלאה / תקלה – הזיהוי הרגיל ימשיך כמו קודם
  const bizId = (T.scope() || {}).bizId;
  let usage = null;
  try {
    const caps = await scan.bizCaps(bizId, o.userDay);
    usage = await scan.reserveScan(o.scanUid, caps.perUser, caps.bizDaily, 1, caps.bizKey, caps.period, caps.monthCap);
  } catch (e) { if (e && e.code === 'resource-exhausted') return null; throw e; }
  let raw;
  try { raw = await o.ai({ mimeType: x.mime, data }); } catch (e) {
    if (usage) await scan.refundScan(o.scanUid, usage.day).catch(() => {});
    logger.warn('secretary-pa: ai failed', { reason: why(e) });
    return null;
  }
  const ai = P.aiOf(raw);
  if (!ai.proof) return null; // לא אסמכתא לתשלום – תור הספקים כרגיל

  // ---- אסמכתא: נשמרת, ונבדקים כל התנאים ----
  await saveProof(db, pid, pa.uid, x, data, snd, id, now);
  const one = cards.length === 1 ? cards[0] : null;
  const cid = one ? one.id : '';
  const card = one ? one.data() || {} : {};
  const custN = one ? String(card.name || card.bn || '').slice(0, 80) : '';
  const match = one ? P.matchOne(opens[cid], ai.ag) : null;
  const rk = one ? P.refKey(cid, ai.ref) : '';
  const [stopS, offS, dayS, refDup, busy, own, refInv] = await Promise.all([db.doc('sec_cfg/wa').get(), db.doc('arcfg/off').get(), db.doc('arcfg/pa_' + C.dayKey(now)).get(),
    one ? refUsed(db, cid, ai.ref, rk, pid) : false, mailBusy(db, snd), TH().ownOk(db, pa.uid), refIsDoc(db, ai.ref)]);
  const invD = match && match.inv ? ((opens[cid] || []).find((v) => v.id === match.inv) || {}).d : '';
  const st0 = stopS.exists ? stopS.get('stop') : null;
  const dc = dayS.exists && dayS.get('c') && typeof dayS.get('c') === 'object' ? dayS.get('c') : {};
  const no = P.paNo({ stop: !!(st0 && typeof st0 === 'object' && st0.on === true), arOn: cfg.on === true, off: !!(offS.exists && offS.get('on') === true), auth: snd.auth, sus: snd.sus, old: snd.old,
    cust: { n: cards.length, blk: !!(one && card.blk === true) }, ai, dateWhy: P.dateWhy(ai.date, now), invD, match, refDup,
    dupMail: busy, dayN: dayS.exists ? Number(dayS.get('n')) || 0 : 0, custDayN: cid ? Number(dc[cid]) || 0 : 0, ownerOk: own === true, perm: '',
    bankWhy: P.AUTO_M.includes(ai.method) ? P.bankWhy(cfg.bank, ai, cfg.name) : '', refInv }); // החלטה 8: הכסף הועבר לחשבון של העסק (פרטי הבנק לא נכתבים ליומן)
  // הרשאת בעל המתג לסוג 'doc' – רק כשכל השאר עבר (לא שואלים את המנהל שאלת הרשאה מיותרת), ואחר כך המונה היומי
  if (!no.length) { const pw = await PERM().blockWhy(db, pa.uid, 'doc', {}, 'קבלה אוטומטית מאסמכתא של לקוח'); if (pw) no.push('perm'); }
  if (!no.length) { const tk = await takeDay(db, cid, now); if (tk) no.push(tk); }

  let res = null, err = '', sent = [];
  const sc = T.scope() || {};
  const w = { uid: pa.uid, bizId: sc.bizId, biz: sc.biz, role: 'manager', auto: true, mine: null };
  if (!no.length) {
    try {
      res = await AR().rcCore(w, { reqId: P.reqOf(cid, id), cust: cid, amt: ai.ag / 100, method: 'transfer', ...(ai.ref ? { conf: ai.ref } : {}), proofId: pid, alloc: [{ inv: match.inv, amt: ai.ag / 100 }] }, { pa: { proof: pid } });
    } catch (e) { err = why(e); logger.warn('secretary-pa: receipt failed', { reason: err }); await giveDay(db, cid, now); }
  }
  if (res) { try { sent = await sendSrc(db, w, res, snd, cfg); } catch (e) { logger.warn('secretary-pa: send failed', { reason: why(e) }); sent = Array.isArray(res.sent) ? res.sent : []; } }
  const st = res ? 'rc' : no.length || RACE.includes(err) ? 'mgr' : 'err';
  const whyL = res ? [] : no.length ? no : ['fail', err];
  const off = !no.length && !RACE.includes(err) ? await failCount(db, !!res, now) : false;
  const invNo = match && match.inv ? ((opens[cid] || []).find((v) => v.id === match.inv) || {}).no : '';
  await db.doc('arproof/' + pid).set({ pa: { st, why: whyL.slice(0, 20), cust: cid, inv: (match && match.inv) || '', amt: ai.ag, rc: res ? res.id : '', no: res ? res.no : 0,
    ai: { method: ai.method, amt: ai.amt, cur: ai.cur, date: ai.date, ref: ai.ref, payer: ai.payer, via: ai.via }, rk, t: now } }, { merge: true });
  // הרשומה בתור הספקים – "לא חשבונית: אסמכתא של לקוח" (לא מופיעה בממתינות). האסמכתא עצמה נשמרה ב-arproof
  if (!(await o.live({ st: 'rej', k: 'unk', notInv: 'payproof', pf: pid, rejAt: now, rejBy: 'auto', el: false, why: ['type'], wk: FieldValue.delete(), qwt: FieldValue.delete(), purgeAt: now + SI.KEEP_DAYS * 864e5 }))) {
    logger.info('secretary-pa: queue item already rejected', { st });
  }
  await db.collection('sec_log').doc().set(plog('paProof', { tgt: id, note: st + (whyL.length ? ':' + whyL.join('+') : '') + (res ? ':' + res.id : '') }));
  // התראה למנהלים – אחרי כל קבלה אוטומטית, ובכל מקרה שלא הופקה לבד
  const who = custN || (snd.ch === 'wa' ? W.waShow(snd.to) : snd.from);
  const what = (M_TXT[ai.method] || 'תשלום') + (ai.ag != null ? ' על ' + shek(ai.ag) : '');
  try {
    if (res) {
      const ok = sent.some((r) => r && r.ok);
      const fails = sent.filter((r) => r && !r.ok).map((r) => r.why || 'error');
      await WA().notifyMgrs(db, 'pa|' + res.id, 'הופקה קבלה אוטומטית מאסמכתא', `הלקוח ${who} שלח אסמכתא (${what}). הופקה קבלה #${res.no}${res.draft ? ' (טיוטה)' : ''} לחשבונית #${invNo}, והחשבונית סומנה כשולמה. `
        + (ok ? 'הקבלה נשלחה ללקוח.' : 'הקבלה לא נשלחה ללקוח' + (fails.length ? ' (' + fails.join(', ') + ')' : '') + ' – אפשר לשלוח מכרטיס הלקוח.') + ' אם זו טעות – אפשר לבטל את הקבלה בכרטיס הלקוח (ביטול קבלה).', now);
    } else {
      await WA().notifyMgrs(db, 'pa|' + pid, 'אסמכתא מלקוח – לא הופקה קבלה לבד', `הגיעה אסמכתא (${what}) מ-${who}${snd.ch === 'wa' ? ' בווטסאפ' : ' במייל'}. לא הופקה קבלה לבד: ${P.whyTxt(whyL)}. האסמכתא נשמרה – אפשר להפיק קבלה ידנית בכרטיס הלקוח.`, now);
    }
    if (off) await WA().notifyMgrs(db, 'paoff|' + now, 'הקבלה האוטומטית מאסמכתא נעצרה', `ההפקה נכשלה ${P.FAIL_MAX} פעמים ברצף, ולכן המתג "קבלה אוטומטית מאסמכתא" כובה. אפשר להדליק אותו שוב בהגדרות אישור ההזמנה.`, now);
  } catch (e) { logger.warn('secretary-pa: notify failed', { reason: why(e) }); }
  return { k: 'unk', notInv: 'payproof', pa: st, pf: pid, rc: res ? res.id : '', why: whyL };
}

module.exports = { tryProof, senderOf, custIds, openOf, anyOpen, refUsed, refIsDoc, sendSrc, _t };
