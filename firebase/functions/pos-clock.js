'use strict';
// קופה (POS), ש5 – שעון נוכחות. posClock({ op, … }).
//   posclock/{uid}_{in} = { who, name, in, out: null | זמן, day (YYYYMMDD, שעון ישראל), dev, br, by, fix?: [{ in, out, by, at, note }] }
//   כניסה פתוחה אחת לכל עובד. כלל הקריאה (שלב 0): מנהל – הכול; עובד – רק שלו (who).
//
//   op 'in' | 'out', { uid?, pin?, dev? }  → { id, in, out?, min? } – החתמה. בלי uid – המתחבר עצמו.
//                                          uid של עובד אחר (מסך קופה משותף) – חובה pin של אותו עובד (נעילה אחרי 5 שגויים, כמו בכל מקום).
//                                          כניסה מאוחרת ממשמרת היום (shifts.js posLate) → התראה למנהל, פעם ביום לעובד (גם מול כספית).
//   op 'status', { uid? }                  → { open: null | { id, in } } – לעצמי; לעובד אחר – אחראי / מנהל.
//   op 'list',  { from, to, uid? }         → { recs, sum } – מנהל: רשומות בטווח (עד 62 יום) וסיכום דקות לכל עובד.
//   op 'fix',   { id, in?, out?, note }    → { ok } – מנהל: תיקון החתמה (הערך הקודם נשמר ב-fix, ונרשם ב-poslog).
//   op 'code',  { code, dev? }             → { ok, act: 'in'|'out', name, id, in, out?, min? } – 15.12.2026: שעון בקוד בלבד (כל מי שבקופה).
//                                          העובד מקליד רק את הקוד האישי (4 ספרות, posAuth ecSet); השרת מוצא את כרטיס העובד ומחליף כניסה ↔ יציאה.
//                                          נרשם על who = 'c_' + מזהה הכרטיס (הקישור כרטיס ↔ משתמש לא מגיע לשרת – lib/pos-ecode.js).
//                                          הגנה: מונה קודים שגויים למכשיר ולעסק (poseclk) עם נעילה מדורגת והתראה למנהל.
// שגיאות: bad-op, bad-input, bad-time, clocked-in, not-in, no-rec, no-user, not-manager, not-lead, + שגיאות PIN;
//   קוד: bad-code, code-locked, no-card, just-in, no-card-key.

const logger = require('firebase-functions/logger');
const { onCall } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const AG = require('./lib/pos-agg');
const G = require('./lib/pos-gate');
const EC = require('./lib/pos-ecode');

const RANGE_MAX = 62 * AG.DAY_MS;
const ID_RE = /^[A-Za-z0-9_-]{1,128}_[0-9]{13}$/;

async function clock(request) {
  const input = inputObject(request);
  const op = input.op;
  if (!['in', 'out', 'status', 'list', 'fix', 'code'].includes(op)) throw G.bad('bad-op', 'פעולה לא מוכרת');
  if (op === 'code') return byCode(request, input);
  if (op === 'list') return list(request, input);
  if (op === 'fix') return fix(request, input);
  const { who, role, db } = await G.gate(request, { sell: true });
  const uid = input.uid == null ? who.uid : input.uid;
  if (typeof uid !== 'string' || !G.UID_RE.test(uid)) throw G.bad('bad-input', 'עובד לא תקין');
  const other = uid !== who.uid;
  const openQ = db.collection('posclock').where('who', '==', uid).where('out', '==', null).limit(1);

  if (op === 'status') {
    if (other && role !== 'lead' && role !== 'manager') throw G.deny('not-lead', 'הפעולה זמינה לאחראי משמרת או למנהל');
    const s = await openQ.get();
    return { ok: true, open: s.empty ? null : { id: s.docs[0].id, in: s.docs[0].get('in') } };
  }

  const x = other ? await G.roleOfUid(db, uid) : { role, name: (who.staff && who.staff.exists && who.staff.get('name')) || '' };
  if (!x.role) throw G.nf('no-user', 'העובד לא נמצא או שאין לו הרשאת קופה');
  if (other && typeof input.pin !== 'string') throw G.bad('bad-pin', 'כתבו את הקוד של העובד');
  const dev = G.K.isDev(input.dev) ? input.dev : null;
  const now = Date.now();
  let out, r = null;
  await G.runTx(db, async (tx) => {
    r = null;
    if (other) {
      r = await G.pinTx(tx, db, uid, input.pin, now);
      if (!r.ok) { G.pinWrite(tx, db, r, who, uid, now, dev); return; }
    }
    const s = await tx.get(openQ);
    if (r) G.pinWrite(tx, db, r, who, uid, now, dev);
    if (op === 'in') {
      if (!s.empty) throw G.pre('clocked-in', 'כבר החתמת כניסה. החתימו יציאה קודם');
      const id = uid + '_' + now;
      tx.create(db.doc('posclock/' + id), { who: uid, name: x.name || '', in: now, out: null, day: AG.dayOf(now), dev, br: x.br && typeof x.br === 'string' ? x.br : null, by: who.uid });
      out = { ok: true, id, in: now };
      return;
    }
    if (s.empty) throw G.pre('not-in', 'אין החתמת כניסה פתוחה');
    const d = s.docs[0];
    tx.update(d.ref, { out: now, outBy: who.uid });
    out = { ok: true, id: d.id, in: d.get('in'), out: now, min: AG.clockMin({ in: d.get('in'), out: now }, now).min };
  });
  if (r && !r.ok) { await G.pinAlert(db, who, uid, r); G.pinThrow(r); }
  // התראת איחור למנהל (shifts.js posLate – אותו רישום כפילויות כמו בכספית, shfsent/{day}.late). תקלה כאן לא מפילה את ההחתמה
  if (op === 'in' && out) {
    const send = G.O.send ? async (t, m, meta) => { await G.O.send(t, m, meta); return t.map((token) => ({ token, ok: true })); } : undefined;
    try { await require('./shifts')._core.posLate(uid, now, send ? { send } : {}); } catch (e) { logger.warn('posClock: late check failed', { name: e && e.name, code: e && e.code }); }
  }
  return out;
}

async function list(request, input) {
  const { db } = await G.gate(request, { mgr: true });
  const { from, to } = input;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from > to || to - from > RANGE_MAX) throw G.bad('bad-time', 'טווח תאריכים לא תקין (עד 62 יום)');
  let q = db.collection('posclock').where('in', '>=', from).where('in', '<', to).orderBy('in', 'asc').limit(3000);
  const s = await q.get();
  let recs = s.docs.map((d) => Object.assign({ id: d.id }, d.data()));
  if (typeof input.uid === 'string') recs = recs.filter((x) => x.who === input.uid);
  const now = Date.now();
  return { ok: true, recs: recs.map((x) => Object.assign(x, AG.clockMin(x, now))), sum: AG.clockSum(recs, now) };
}

async function fix(request, input) {
  const { who, db } = await G.gate(request, { mgr: true });
  if (typeof input.id !== 'string' || !ID_RE.test(input.id)) throw G.bad('bad-input', 'רשומה לא תקינה');
  const note = G.str(input.note, 200);
  if (!note) throw G.bad('bad-input', 'כתבו סיבה לתיקון');
  const now = Date.now();
  await G.runTx(db, async (tx) => {
    const ref = db.doc('posclock/' + input.id);
    const s = await tx.get(ref);
    if (!s.exists) throw G.nf('no-rec', 'הרשומה לא נמצאה');
    const d = s.data();
    const nin = input.in == null ? d.in : input.in, nout = input.out === undefined ? d.out : input.out;
    if (!Number.isInteger(nin) || (nout !== null && !Number.isInteger(nout)) || (nout !== null && nout <= nin) || nin > now + 60000 || (nout !== null && nout > now + 60000) || (nout !== null && nout - nin > 24 * 3600 * 1000)) {
      throw G.bad('bad-time', 'שעות לא תקינות');
    }
    const prev = Array.isArray(d.fix) ? d.fix : [];
    tx.update(ref, { in: nin, out: nout, day: AG.dayOf(nin), fix: prev.concat([{ in: d.in, out: d.out, by: who.uid, at: now, note }]).slice(-20) });
    tx.set(db.collection('poslog').doc(), { k: 'clock-fix', id: input.id, uid: d.who, from: { in: d.in, out: d.out }, to: { in: nin, out: nout }, note, by: who.uid, at: now });
  });
  return { ok: true };
}

// ---------- שעון בקוד בלבד (15.12.2026) ----------
async function byCode(request, input) {
  const { who, db } = await G.gate(request, { sell: true });
  if (typeof input.code !== 'string' || !EC.CODE_RE.test(input.code)) throw G.bad('bad-code', 'כתבו קוד בן 4 ספרות');
  const dev = G.K.isDev(input.dev) ? input.dev : null;
  const k = EC.lookup(who.bizId, input.code); // סוד חסר → שגיאה לפני כל ספירה
  const cards = await EC.cardsOf(db);
  const now = Date.now();
  const uRef = db.doc('poseclk/u_' + who.uid), bRef = db.doc('poseclk/biz');
  let out = null, f = null;
  await G.runTx(db, async (tx) => {
    out = null; f = null;
    const u = await tx.get(uRef), b = await tx.get(bRef), ks = await tx.get(db.doc('posecodek/' + k));
    const ur = u.exists ? u.data() : null, br = b.exists ? b.data() : null;
    const lu = EC.lockState(ur, now), lb = EC.lockState(br, now);
    if (lu.locked || lb.locked) { f = { why: 'code-locked', wait: Math.max(lu.wait, lb.wait), biz: lb.locked }; return; }
    const card = ks.exists ? ks.get('card') : null;
    const cs = typeof card === 'string' && EC.CARD_RE.test(card) ? await tx.get(db.doc('posecode/' + card)) : null;
    if (!cs || !cs.exists || cs.get('k') !== k) {
      const nu = EC.afterFail(ur, now, EC.DEV), nb = EC.afterFail(br, now, EC.BIZ);
      const row = (x) => ({ n: x.n, w: x.w, lv: x.lv, lockUntil: x.lockUntil, lastLock: x.lastLock, upd: now });
      tx.set(uRef, Object.assign(row(nu), { uid: who.uid, dev }));
      tx.set(bRef, row(nb));
      if (nu.lock) tx.set(db.collection('poslog').doc(), { k: 'ecode-lock', by: who.uid, dev, lv: nu.lv, until: nu.lockUntil, at: now });
      if (nb.lock) tx.set(db.collection('poslog').doc(), { k: 'ecode-biz-lock', by: who.uid, dev, until: nb.lockUntil, at: now });
      f = nu.lock || nb.lock ? { why: 'code-locked', wait: Math.max(nu.lock ? nu.dur : 0, nb.lock ? nb.dur : 0), aU: nu.lock, aB: nb.lock, uDur: nu.dur, bDur: nb.dur, biz: nb.lock }
        : { why: 'bad-code', left: nu.left };
      return;
    }
    if (!cards.has(card)) { f = { why: 'no-card' }; return; } // הכרטיס הוסר מרשימת העובדים – לא נספר כשגוי
    const whoK = EC.WHO_PFX + card, name = cards.get(card);
    const s = await tx.get(db.collection('posclock').where('who', '==', whoK).where('out', '==', null).limit(1));
    if (s.empty) {
      const id = whoK + '_' + now;
      tx.create(db.doc('posclock/' + id), { who: whoK, name, in: now, out: null, day: AG.dayOf(now), dev, br: null, by: who.uid, card, src: 'code' });
      out = { ok: true, act: 'in', name, id, in: now };
      return;
    }
    const d = s.docs[0];
    if (Number.isInteger(d.get('in')) && now - d.get('in') < EC.JUST_IN_MS) { f = { why: 'just-in' }; return; }
    tx.update(d.ref, { out: now, outBy: who.uid });
    out = { ok: true, act: 'out', name, id: d.id, in: d.get('in'), out: now, min: AG.clockMin({ in: d.get('in'), out: now }, now).min };
  });
  if (f) {
    if (f.aU || f.aB) {
      const me = (who.staff && who.staff.exists && who.staff.get('name')) || '';
      const where = (dev ? 'קופה ' + dev : 'מכשיר') + (me ? ', ' + me : '');
      if (f.aU) await G.alertMgrs(db, who, 'קופה – נעילת שעון הנוכחות', `5 קודים שגויים בשעון הנוכחות (${where}). השעון במכשיר הזה ננעל ל-${EC.minTxt(f.uDur)} דקות.`, 'ecl_' + who.uid + '_' + now);
      if (f.aB) await G.alertMgrs(db, who, 'קופה – נעילת שעון הנוכחות בכל העסק', `יותר מדי קודים שגויים בשעון הנוכחות (אחרון: ${where}). השעון בקוד ננעל בכל הקופות ל-${EC.minTxt(f.bDur)} דקות.`, 'eclb_' + now);
    }
    if (f.why === 'code-locked') throw G.pre('code-locked', `יותר מדי קודים שגויים. השעון נעול${f.biz ? ' בכל העסק' : ''} – נסו שוב בעוד ${EC.minTxt(f.wait)} דקות`);
    if (f.why === 'no-card') throw G.nf('no-card', 'העובד לא נמצא ברשימת העובדים. פנו למנהל');
    if (f.why === 'just-in') throw G.pre('just-in', 'הכניסה נרשמה לפני רגע. ליציאה – הקלידו שוב בעוד דקה');
    throw G.deny('bad-code', f.left > 0 ? `קוד שגוי. נותרו ${f.left} ניסיונות` : 'קוד שגוי');
  }
  return out;
}

exports.posClock = onCall({ secrets: [EC.KEY] }, G.wrap('posClock', clock));
Object.defineProperty(exports, '_core', { enumerable: false, value: { clock, call: () => G.wrap('posClock', clock) } });
