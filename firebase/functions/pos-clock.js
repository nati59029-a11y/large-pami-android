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
//                                          27.12.2026: כל עובד פעיל וכל מנהל (גם בלי הרשאת קופה), כל עוד kp לא כובה. act:'in'|'out' – העובד בחר בעצמו (בלי act – מתחלף לבד, כמו בקופה).
//                                          act 'out' בלי כניסה ידועה → יציאה בלבד (xo); הכניסה תגיע מכספית. נכנס כאן ויצא בכספית → הכניסה כאן לא חוסמת כניסה חדשה (cxEnd).
//   op 'cfg', { self?, kp?, g? }           → { self, kp } – kp (ברירת מחדל: פעיל) – שעון בקוד אצל כל מי שנכנס לאפליקציה. self: מנהל (24.12.2026): self – עובד בלי הרשאת קופה מחתים מהטלפון שלו (רק את עצמו).
//                                          g = [{ w:[מזהי who של אותו אדם: משתמש, 'c_'+כרטיס], c:['סניף|מזהה בכספית'] }] – הקישורים מהמכשיר של המנהל.
//   שעון אחד עם כספית (24.12.2026): אדם אחד = כל ה-w שלו. נכנס בכספית ולא כאן → החתמה הבאה כאן היא יציאה: רשומה { in: out, xo: 1 } (יציאה בלבד).
//     כניסה פתוחה מעל 14 שעות (היציאה הייתה בכספית, או שנשכחה) נסגרת ב-{ out: in, eo: 1 } (כניסה בלבד) ולא חוסמת. החיבור עצמו – www/pay-cx-core.js.
// שגיאות: bad-op, bad-input, bad-time, clocked-in, not-in, no-rec, no-user, not-manager, not-lead, + שגיאות PIN;
//   קוד: bad-code, code-locked, no-card, just-in, no-card-key.

const logger = require('firebase-functions/logger');
const { onCall } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const AG = require('./lib/pos-agg');
const G = require('./lib/pos-gate');
const EC = require('./lib/pos-ecode');
const TK = require('./lib/tk-time');

const RANGE_MAX = 62 * AG.DAY_MS;
const STALE = 14 * 3600e3, CLK = 'paycfg/clock', G_MAX = 300;
const ID_RE = /^[A-Za-z0-9_-]{1,128}_[0-9]{13}$/;

async function clock(request) {
  const input = inputObject(request);
  const op = input.op;
  if (!['in', 'out', 'status', 'list', 'fix', 'code', 'cfg'].includes(op)) throw G.bad('bad-op', 'פעולה לא מוכרת');
  if (op === 'code') return byCode(request, input);
  if (op === 'list') return list(request, input);
  if (op === 'fix') return fix(request, input);
  if (op === 'cfg') return cfg(request, input);
  const { who, role, db } = await G.gate(request, {});
  const ck = await clkCfg(db);
  // בלי הרשאת קופה: רק עובד פעיל, רק על עצמו, ורק כשהמנהל הפעיל החתמה מהטלפון
  if (!role && !(who.role === 'employee' && ck.self && (input.uid == null || input.uid === who.uid))) {
    if (op === 'status' && (input.uid == null || input.uid === who.uid)) return { ok: true, open: null, self: false, kp: ck.kp };
    throw G.deny('not-pos', 'אין לך הרשאת קופה');
  }
  const uid = input.uid == null ? who.uid : input.uid;
  if (typeof uid !== 'string' || !G.UID_RE.test(uid)) throw G.bad('bad-input', 'עובד לא תקין');
  const other = uid !== who.uid;
  const gr = groupOf(ck, uid);
  const openQ = openQOf(db, gr);

  if (op === 'status') {
    if (other && role !== 'lead' && role !== 'manager') throw G.deny('not-lead', 'הפעולה זמינה לאחראי משמרת או למנהל');
    const s = await openQ.get();
    const n0 = Date.now(), f0 = freshOf(s, n0), od = f0 && !(await gone(db, gr, f0, n0)) ? f0 : null, cx = f0 ? null : await cxOpen(db, gr, n0);
    return Object.assign({ ok: true, open: od ? { id: od.id, in: od.get('in') } : null, self: role ? true : ck.self, kp: ck.kp }, cx ? { cx } : {});
  }

  const x = other ? await G.roleOfUid(db, uid) : { role, name: (who.staff && who.staff.exists && who.staff.get('name')) || '' };
  if (other && !x.role) throw G.nf('no-user', 'העובד לא נמצא או שאין לו הרשאת קופה');
  if (other && typeof input.pin !== 'string') throw G.bad('bad-pin', 'כתבו את הקוד של העובד');
  const dev = G.K.isDev(input.dev) ? input.dev : null;
  const now = Date.now();
  let out, r = null;
  const cxIn = op === 'out' ? await cxOpen(db, gr, now) : null;
  await G.runTx(db, async (tx) => {
    r = null;
    if (other) {
      r = await G.pinTx(tx, db, uid, input.pin, now);
      if (!r.ok) { G.pinWrite(tx, db, r, who, uid, now, dev); return; }
    }
    const s = await tx.get(openQ);
    const f0 = op === 'in' ? freshOf(s, now) : null, left = !!f0 && await gone(db, gr, f0, now, true); // יצא בכספית → כניסה חדשה
    if (r) G.pinWrite(tx, db, r, who, uid, now, dev);
    const od = freeOf(tx, s, now, left);
    if (op === 'in') {
      if (od) throw G.pre('clocked-in', 'כבר החתמת כניסה. החתימו יציאה קודם');
      const id = uid + '_' + now;
      tx.create(db.doc('posclock/' + id), { who: uid, name: x.name || '', in: now, out: null, day: AG.dayOf(now), dev, br: x.br && typeof x.br === 'string' ? x.br : null, by: who.uid });
      out = { ok: true, id, in: now };
      return;
    }
    if (!od) {
      if (!cxIn && input.xo !== true) throw G.pre('not-in', 'אין החתמת כניסה פתוחה');
      const id = uid + '_' + now;
      tx.create(db.doc('posclock/' + id), { who: uid, name: x.name || '', in: now, out: now, xo: 1, day: AG.dayOf(now), dev, br: x.br && typeof x.br === 'string' ? x.br : null, by: who.uid });
      out = Object.assign({ ok: true, id, xo: true, out: now }, cxIn ? { in: cxIn, min: AG.clockMin({ in: cxIn, out: now }, now).min } : {});
      return;
    }
    const d = od;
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

// ---------- שעון אחד עם כספית (24.12.2026) ----------
async function clkCfg(db) { const s = await db.doc(CLK).get(); return { self: s.exists && s.get('self') === true, kp: !(s.exists && s.get('kp') === false), g: s.exists && Array.isArray(s.get('g')) ? s.get('g') : [] }; }
const groupOf = (ck, w) => { const g = ck.g.find((x) => x && Array.isArray(x.w) && x.w.includes(w)); return { w: g ? g.w.slice(0, 10) : [w], c: g && Array.isArray(g.c) ? g.c : [] }; };
const openQOf = (db, gr) => { const q = db.collection('posclock'); return (gr.w.length === 1 ? q.where('who', '==', gr.w[0]) : q.where('who', 'in', gr.w)).where('out', '==', null).limit(5); };
// הכניסה הפתוחה (עד 14 שעות). ישנה יותר – נסגרת כ"כניסה בלבד"
// all – הכניסה הפתוחה הסתיימה בכספית: גם היא נסגרת כך
function freeOf(tx, s, now, all) {
  let od = null;
  for (const d of s.docs) { if (all || now - d.get('in') >= STALE) tx.update(d.ref, { out: d.get('in'), eo: 1 }); else if (!od || d.get('in') > od.get('in')) od = d; }
  return od;
}
const freshOf = (s, now) => s.docs.filter((d) => now - d.get('in') < STALE).sort((a, b) => b.get('in') - a.get('in'))[0] || null;
// נכנס כאן ב-tin ויצא בכספית? → זמן היציאה | null. בכספית היציאה היא שורה מלאה (אם החתים כניסה גם שם), או החתמה יחידה 45 דקות ומעלה אחרי הכניסה (כמו www/pay-cx-core.js merge)
async function cxEnd(db, gr, tin, now) {
  if (!gr.c.length) return null;
  const mons = [...new Set([tin, now].map((x) => TK.dayStr(TK.ymdOf(x)).slice(0, 7)))], days = new Set([tin, now].map((x) => TK.dayStr(TK.ymdOf(x))));
  let e = null;
  for (const m of mons) {
    const q = await db.collection('cxHrs').where('m', '==', m).limit(1000).get();
    for (const d of q.docs) {
      if (!gr.c.includes(d.get('br') + '|' + d.get('e'))) continue;
      for (const r of d.get('rows') || []) {
        if (!r || !days.has(r.d) || typeof r.i !== 'string') continue;
        const [y, mo, da] = r.d.split('-').map(Number), z = (v, p) => { const [h, mi] = v.split(':').map(Number); return TK.zoned(y, mo - 1, da + p, h, mi); };
        const i = z(r.i, 0), o = typeof r.o === 'string' && r.o ? z(r.o, r.o < r.i ? 1 : 0) : null, t = o !== null ? o : i - tin >= 45 * 60e3 ? i : null;
        if (t !== null && t > tin && t <= now && (e === null || t > e)) e = t;
      }
    }
  }
  return e;
}
// sure – העובד בחר "כניסה" בעצמו. אחרת רק אם היציאה בכספית לפני חצי שעה ומעלה (מי שמחתים יציאה בשני השעונים ברצף – זו עדיין יציאה)
// "כניסה" כשהכניסה הפתוחה מאתמול ולפני 10 שעות ומעלה – היציאה נשכחה, והיא לא חוסמת
async function gone(db, gr, od, now, sure) {
  const tin = od.get('in');
  if (sure && now - tin >= 10 * 3600e3 && AG.dayOf(tin) !== AG.dayOf(now)) return true;
  const e = await cxEnd(db, gr, tin, now);
  return e !== null && (sure === true || now - e >= 30 * 60e3);
}
// כניסה פתוחה בכספית מהיום (מה שהרובוט העלה), לפחות 10 דקות לפני עכשיו. → זמן | null
async function cxOpen(db, gr, now) {
  if (!gr.c.length) return null;
  const today = TK.dayStr(TK.ymdOf(now)), q = await db.collection('cxHrs').where('m', '==', today.slice(0, 7)).limit(1000).get();
  let t = null;
  for (const d of q.docs) {
    if (!gr.c.includes(d.get('br') + '|' + d.get('e'))) continue;
    for (const r of d.get('rows') || []) {
      if (!r || r.d !== today || r.o || typeof r.i !== 'string') continue;
      const [h, mi] = r.i.split(':').map(Number), o = TK.ymdOf(now), z = TK.zoned(o.y, o.m, o.d, h, mi);
      if (now - z >= 600e3 && now - z < STALE && (t === null || z > t)) t = z;
    }
  }
  if (t === null) return null;
  // כבר נרשמה כאן יציאה אחרי הכניסה הזו
  const x = await (gr.w.length === 1 ? db.collection('posclock').where('who', '==', gr.w[0]) : db.collection('posclock').where('who', 'in', gr.w)).where('day', '==', AG.dayOf(now)).limit(50).get();
  return x.docs.some((d) => Number.isInteger(d.get('out')) && d.get('out') > t && !d.get('eo')) ? null : t;
}
async function cfg(request, input) {
  const { who, db } = await G.gate(request, { mgr: true });
  if (Object.keys(input).some((k) => !['op', 'self', 'kp', 'g'].includes(k)) || ['self', 'kp'].some((k) => input[k] !== undefined && typeof input[k] !== 'boolean')) throw G.bad('bad-input', 'בקשה לא תקינה');
  const u = {};
  if (input.self !== undefined) u.self = input.self;
  if (input.kp !== undefined) u.kp = input.kp;
  if (input.g !== undefined) {
    const sL = (a, n, re) => Array.isArray(a) && a.length <= n && a.every((v) => typeof v === 'string' && re.test(v));
    if (!Array.isArray(input.g) || input.g.length > G_MAX || !input.g.every((x) => x && Object.keys(x).every((k) => k === 'w' || k === 'c') && sL(x.w, 10, G.UID_RE) && x.w.length && sL(x.c, 20, /^[^|]{0,80}\|[^|]{1,40}$/))) throw G.bad('bad-input', 'הקישורים לא תקינים');
    u.g = input.g.map((x) => ({ w: x.w, c: x.c }));
  }
  if (Object.keys(u).length) await db.doc(CLK).set(Object.assign(u, { at: Date.now(), by: who.uid }), { merge: true });
  const c = await clkCfg(db);
  return { ok: true, self: c.self, kp: c.kp };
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
const hmOf = (t) => { const w = TK.wall(t); return String(w.hh).padStart(2, '0') + ':' + String(w.mm).padStart(2, '0'); };
async function byCode(request, input) {
  const { who, role, db } = await G.gate(request, {});
  const ck = await clkCfg(db);
  if (!role && !ck.kp) throw G.pre('not-pos', 'השעון בקוד כבוי באפליקציה. אפשר להחתים בקופה או בכספית');
  const act = input.act;
  if (act !== undefined && act !== 'in' && act !== 'out') throw G.bad('bad-input', 'בחרו כניסה או יציאה');
  if (typeof input.code !== 'string' || !EC.CODE_RE.test(input.code)) throw G.bad('bad-code', 'כתבו קוד בן 4 ספרות');
  const dev = G.K.isDev(input.dev) ? input.dev : null;
  const k = EC.lookup(who.bizId, input.code); // סוד חסר → שגיאה לפני כל ספירה
  const cards = await EC.cardsOf(db);
  const now = Date.now();
  let out = null, f = null;
  await G.runTx(db, async (tx) => {
    out = null; f = null;
    let card = null;
    // 16.12.2026: המונים והנעילות – EC.guardTx (משותף עם המוכר בקוד, posAuth op 'seller')
    const g = await EC.guardTx(tx, db, who.uid, dev, now, async () => {
      const ks = await tx.get(db.doc('posecodek/' + k));
      card = ks.exists ? ks.get('card') : null;
      const cs = typeof card === 'string' && EC.CARD_RE.test(card) ? await tx.get(db.doc('posecode/' + card)) : null;
      return !!(cs && cs.exists && cs.get('k') === k);
    });
    if (!g.ok) { f = g.f; return; }
    if (!cards.has(card)) { f = { why: 'no-card' }; return; } // הכרטיס הוסר מרשימת העובדים – לא נספר כשגוי
    const whoK = EC.WHO_PFX + card, name = cards.get(card);
    const gr = groupOf(ck, whoK), s = await tx.get(openQOf(db, gr));
    const f0 = freshOf(s, now), left = !!f0 && act !== 'out' && await gone(db, gr, f0, now, act === 'in');
    const cxIn = f0 ? null : await cxOpen(db, gr, now);
    if (act === 'in' && ((f0 && !left) || cxIn)) { f = { why: 'clocked-in', t: cxIn || f0.get('in'), cx: !!cxIn, name }; return; }
    if (act === 'out' && !f0 && !cxIn) { // לא ידוע על כניסה: יציאה בלבד. שתי יציאות ברצף – לחיצה כפולה
      const q = db.collection('posclock'), l = await (gr.w.length === 1 ? q.where('who', '==', gr.w[0]) : q.where('who', 'in', gr.w)).where('day', '==', AG.dayOf(now)).limit(50).get();
      const last = l.docs.filter((d) => Number.isInteger(d.get('out')) && !d.get('eo')).map((d) => d.get('out')).sort((a, b) => b - a)[0];
      if (last && now - last < 10 * 60e3) { f = { why: 'just-out', t: last, name }; return; }
    }
    const od = freeOf(tx, s, now, left);
    if (!od && (cxIn || act === 'out')) { // נכנס בכספית → זו היציאה
      const id = whoK + '_' + now;
      tx.create(db.doc('posclock/' + id), { who: whoK, name, in: now, out: now, xo: 1, day: AG.dayOf(now), dev, br: null, by: who.uid, card, src: 'code' });
      out = Object.assign({ ok: true, act: 'out', name, id, out: now, xo: true }, cxIn ? { in: cxIn, min: AG.clockMin({ in: cxIn, out: now }, now).min } : {});
      return;
    }
    if (!od) {
      const id = whoK + '_' + now;
      tx.create(db.doc('posclock/' + id), { who: whoK, name, in: now, out: null, day: AG.dayOf(now), dev, br: null, by: who.uid, card, src: 'code' });
      out = { ok: true, act: 'in', name, id, in: now };
      return;
    }
    const d = od;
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
    if (f.why === 'clocked-in') throw G.pre('clocked-in', `${f.name} – כבר נרשמה כניסה${f.cx ? ' בכספית' : ''} ב-${hmOf(f.t)}. ליציאה לחצו "יציאה"`);
    if (f.why === 'just-out') throw G.pre('just-out', `${f.name} – היציאה כבר נרשמה ב-${hmOf(f.t)}`);
    if (f.why === 'just-in') throw G.pre('just-in', 'הכניסה נרשמה לפני רגע. ליציאה – הקלידו שוב בעוד דקה');
    throw G.pre('bad-code', f.left > 0 ? `קוד שגוי. נותרו ${f.left} ניסיונות` : 'קוד שגוי');
  }
  return out;
}

exports.posClock = onCall({ secrets: [EC.KEY] }, G.wrap('posClock', clock));
Object.defineProperty(exports, '_core', { enumerable: false, value: { clock, call: () => G.wrap('posClock', clock) } });
