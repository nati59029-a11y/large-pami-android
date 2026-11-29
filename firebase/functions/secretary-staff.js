'use strict';
// 29.11.2026 (גיטי עונה לצוות על האפליקציה): פנייה של עובד/מנהל מזוהה של העסק, בווצאפ או במייל.
//   שאלה על האפליקציה שגיטי בטוחה בה (סעיף מהמדריך) → נשלחת לבד: "היי, כאן גיטי, המזכירה של נתי" + התשובה.
//   לא בטוחה → נשלח לבד הנוסח הקבוע "אבדוק עם נתי…" ונפתחת שאלה בתור של נתי (sec_appq, בשורש – לכל העסקים; רק מנהל־על, secAppQ).
//   בקשה לתכונה / שיפור → בקשת פרטים מדויקים וצילום מסך, ונפתחת בקשה בתור. הודעות נוספות (וצילומים) מאותו שולח ב-24 השעות הבאות מצטרפות אליה.
//   פנייה שאינה על האפליקציה → { pass:true }: הזרימה הקיימת ממשיכה (טיוטה לאישור).
// כל שליחה אוטומטית: תקרה יומית לשולח (S.DAY_MAX, בטרנזקציה על sec_stq/{key}) + הבדיקות של הערוץ ("עצור הכל", מכסת היוצאים, פעם אחת להודעה).
// רשומות קיימות לא משתנות: רק אוספים חדשים (sec_stq בעסק, sec_appq בשורש) ושדות חדשים.
//
// sec_appq/{id}: { biz, bizName, ch:'wa'|'mail', to (מספר / כתובת), name, uid, role, k:'q'|'req', txt, more:[{t,text}], ni (מספר צילומים), st:'open'|'ans'|'ok'|'rej',
//                  t, upd, in, box?, thr?, mid?, subj?, pnid?, ans?, ansAt?, sent? ('sent'|'window'|'fail'|'off'), ar? (מזהה ב-appreq) }
// sec_appq/{id}/img/{n}: { data } – צילום כ-data:image (עד S.IMG_CHARS תווים)
// sec_stq/{key} (בעסק): { d, n (שליחות היום), q (פריט פתוח), qUntil, qAck }

const logger = require('firebase-functions/logger');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const T = require('./lib/tenant');
const AI = require('./lib/sec-ai');
const S = require('./lib/sec-staff');
const slog = (act, m, note) => Object.assign(require('./secretary')._core.logData('', 'auto', act, { tgt: m.inId || '', note }), { ch: m.ch });

const dayKey = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });

// מקום אחד בתקרה היומית של השולח. give – החזרה (לא נשלח)
async function capTake(db, key, now, give) {
  const ref = db.doc('sec_stq/' + key), d = dayKey(now);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const n = s.exists && s.get('d') === d ? Number(s.get('n')) || 0 : 0;
    if (give) { if (n > 0) tx.set(ref, { d, n: n - 1 }, { merge: true }); return true; }
    if (n >= S.DAY_MAX) return false;
    tx.set(ref, { d, n: n + 1 }, { merge: true });
    return true;
  });
}
async function saveImgs(ref, imgs, from) {
  const ok = (imgs || []).filter(S.imgOk).slice(0, Math.max(0, S.IMG_MAX - from));
  for (const [i, data] of ok.entries()) await ref.collection('img').doc(String(from + i)).set({ data });
  return ok.length;
}
async function newItem(db, m, k, now, imgs) {
  const scope = T.scope() || {};
  const ref = getFirestore().collection('sec_appq').doc();
  const doc = { biz: scope.bizId || '', bizName: String((scope.biz && scope.biz.name) || '').slice(0, 60), ch: m.ch, to: m.addr, name: S.clean(m.name || m.who.name || '', 80), uid: m.who.uid, role: m.who.role,
    k, txt: S.clean(m.text, S.TXT_MAX), more: [], ni: 0, st: 'open', t: now, upd: now, in: m.inId || '' };
  for (const f of ['box', 'thr', 'mid', 'subj', 'pnid']) if (typeof m[f] === 'string' && m[f]) doc[f] = m[f].slice(0, 300);
  await ref.set(doc);
  const ni = await saveImgs(ref, imgs, 0);
  if (ni) await ref.update({ ni });
  await db.doc('sec_stq/' + S.keyOf(m.ch, m.addr)).set({ q: ref.id, qUntil: now + S.OPEN_MS, qAck: false }, { merge: true });
  return ref.id;
}
// הודעה נוספת לפריט פתוח: טקסט ל-more, צילומים ל-img. פריט שכבר טופל (לא open) – לא מצטרפים
async function addTo(id, m, now, imgs) {
  const ref = getFirestore().doc('sec_appq/' + id);
  const r = await getFirestore().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.get('st') !== 'open' || s.get('biz') !== ((T.scope() || {}).bizId || '')) return null;
    const more = Array.isArray(s.get('more')) ? s.get('more') : [];
    const up = { upd: now };
    const t = S.clean(m.text, S.TXT_MAX);
    if (t && more.length < S.MORE_MAX) up.more = more.concat([{ t: now, text: t }]);
    tx.update(ref, up);
    return { ni: Number(s.get('ni')) || 0 };
  });
  if (!r) return false;
  const n = await saveImgs(ref, imgs, r.ni);
  if (n) await ref.update({ ni: FieldValue.increment(n) });
  return true;
}

// m: { ch, addr, who, text, name, inId, box?, thr?, mid?, subj?, pnid?, imgs?: async () => [dataURL] }
// o: { now, ai, cost: (fn) => r (מונה העלות של הערוץ; { saving } = מצב חיסכון), send: async (text) => { sent } }
async function run(db, m, o) {
  const now = o.now || Date.now();
  const key = S.keyOf(m.ch, m.addr);
  const st = (await db.doc('sec_stq/' + key).get()).data() || {};
  const open = typeof st.q === 'string' && st.q && Number(st.qUntil) > now ? st.q : '';
  const text = S.clean(m.text, S.TXT_MAX);
  const getImgs = async () => { try { return m.imgs ? (await m.imgs()) || [] : []; } catch (e) { logger.warn('secretary-staff: image failed', { reason: (e && e.details && e.details.reason) || (e && e.code) || 'error' }); return []; } };
  const say = async (body, kind) => {
    if (!(await capTake(db, key, now))) { await db.collection('sec_log').doc().set(slog('staffCap', m, kind)); return { cap: true }; }
    const r = await o.send(S.HELLO + '\n\n' + body, kind);
    if (!r || !r.sent) await capTake(db, key, now, true).catch(() => {});
    return r || {};
  };
  // רק תמונה/קובץ, בלי טקסט: מצטרף לפריט פתוח (צילום מסך), אחרת – הזרימה הקיימת (למשל חשבונית לתור החשבוניות)
  if (!text) {
    if (!open) return { pass: true };
    const ok = await addTo(open, m, now, await getImgs());
    if (!ok) return { pass: true };
    let r = {};
    if (!st.qAck) { r = await say(S.MORE, 'staffMore'); if (r.sent) await db.doc('sec_stq/' + key).set({ qAck: true }, { merge: true }); }
    return { handled: true, kind: 'more', item: open, sent: !!r.sent };
  }
  const tt = S.turnsOf(text);
  const ar = await o.cost(() => (o.ai || AI.chat)({ tier: 'fast', system: S.SYS, turns: tt.turns, tools: S.DECL, timeoutMs: 30000 }));
  if (ar.saving) return open ? { handled: !!(await addTo(open, m, now, await getImgs())), kind: 'more', item: open, saving: true } : { pass: true, saving: true };
  const p = S.parse(ar, tt.titles);
  if (p.kind === 'app' && p.sure) {
    const r = await say(p.text, 'staffApp');
    if (r.cap) return { pass: true, cap: true }; // מעבר לתקרה – טיוטה לאישור כמו היום
    return { handled: true, kind: 'app', sent: !!r.sent, text: p.text };
  }
  if (open) {
    const ok = await addTo(open, m, now, await getImgs());
    if (ok) {
      let r = {};
      if (!st.qAck) { r = await say(S.MORE, 'staffMore'); if (r.sent) await db.doc('sec_stq/' + key).set({ qAck: true }, { merge: true }); }
      return { handled: true, kind: 'more', item: open, sent: !!r.sent };
    }
  }
  if (p.kind === 'other') return { pass: true };
  const k = p.kind === 'feature' ? 'req' : 'q';
  const item = await newItem(db, m, k, now, await getImgs());
  const r = await say(k === 'req' ? S.FEAT : S.UNSURE, k === 'req' ? 'staffReq' : 'staffQ');
  await db.collection('sec_log').doc().set(slog('staffItem', m, k + ':' + item));
  return { handled: true, kind: k, item, sent: !!r.sent };
}

Object.defineProperty(exports, '_core', { enumerable: false, value: { run, capTake } });
