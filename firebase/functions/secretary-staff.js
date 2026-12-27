'use strict';
// 29.11.2026 (גיטי עונה לצוות על האפליקציה): פנייה של עובד/מנהל מזוהה של העסק, בווצאפ או במייל.
//   שאלה על האפליקציה שגיטי בטוחה בה (סעיף מהמדריך) → נשלחת לבד: "היי, כאן גיטי, המזכירה של נתי" + התשובה.
//   לא בטוחה → נשלח לבד הנוסח הקבוע "אבדוק עם נתי…" ונפתחת שאלה בתור של נתי (sec_appq, בשורש – לכל העסקים; רק מנהל־על, secAppQ).
//   בקשה לתכונה / שיפור → בקשת פרטים מדויקים וצילום מסך, ונפתחת בקשה בתור. הודעות נוספות (וצילומים) מאותו שולח ב-24 השעות הבאות מצטרפות אליה.
//   פנייה שאינה על האפליקציה → { pass:true }: הזרימה הקיימת ממשיכה (טיוטה לאישור).
// כל שליחה אוטומטית: הבדיקות של הערוץ ("עצור הכל", מכסת היוצאים, פעם אחת להודעה). בלי תקרה לשולח (החלטת המשתמש, סבב 2). פריט חדש – התראת push לנתי.
// רשומות קיימות לא משתנות: רק אוספים חדשים (sec_stq בעסק, sec_appq בשורש) ושדות חדשים.
//
// sec_appq/{id}: { biz, bizName, ch:'wa'|'mail', to (מספר / כתובת), name, uid, role, k:'q'|'req', txt, more:[{t,text}], ni (מספר צילומים), st:'open'|'ans'|'ok'|'rej',
//                  t, upd, in, box?, thr?, mid?, subj?, pnid?, ans?, ansAt?, sent? ('sent'|'window'|'fail'|'off'), ar? (מזהה ב-appreq) }
// sec_appq/{id}/img/{n}: { data } – צילום כ-data:image (עד S.IMG_CHARS תווים)
// sec_stq/{key} (בעסק): { q (פריט פתוח), qK ('q'|'req'), qT (פתיחה), qUntil, qAck, qA (הפריט הוא בקשה ב-appreq של העסק – סבב שינוי 2),
//                         pq, pqT, pqUntil (מנהל שקיבל "כרגע זה לא קיים" – הבקשה, עד ההודעה הבאה שלו) }
// סבב שינוי 2 (29.11):
//   • הפתיחה לפי "שם המזכירה" / "המזכירה של" של העסק (sec_cfg/main.idn; S.helloOf) – בלארג' פעמי ברירת מחדל גיטי / נתי.
//   • עובד שמבקש תכונה → בקשה חדשה ב-appreq של העסק בסטטוס new (src:'sec') + התראה למנהלי העסק. המנהל מעביר לנתי בלחיצה (secAppQ op:'fwd').
//     פרטי הקשר לתשובה (ערוץ, מספר / מייל) – בצד השרת בלבד: sec_stq/a{מזהה הבקשה} { arc:{...} } (appreq גלוי לכל הצוות).
//     עסק בלי התוספת "בקשות לעדכון האפליקציה" – כמו קודם, ישר לתור של נתי.
//   • מנהל שמבקש משהו שלא קיים → הנוסח הקבוע S.NOEX, וההודעה הבאה שלו (בתוך S.PEND_MS): "כן" / פירוט → פריט בתור של נתי; "לא" → לא נשלח; אחר → הזרימה הקיימת.
//   • o.only:'feat' (ווצאפ ממספר המנהל): רק המסלול הזה; כל השאר – { pass } (היומן ממשיך כמו היום). o.pendOnly – בלי פנייה למודל כשאין בקשה ממתינה;
//     o.ynOnly – רק "כן"/"לא" (בקשת יומן); צילום בלי טקסט – לבקשה שנפתחה לפני פחות מ-o.imgMs (אחרת לתור החשבוניות)

const logger = require('firebase-functions/logger');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const T = require('./lib/tenant');
const AI = require('./lib/sec-ai');
const S = require('./lib/sec-staff');
const EXT = () => require('./lib/sec-agent-ext'); // 4.12.2026 (שלב 9): עובדים בווצאפ / במייל
const slog = (act, m, note) => Object.assign(require('./secretary')._core.logData('', 'auto', act, { tgt: m.inId || '', note }), { ch: m.ch });

// התראת push לנתי (כל מנהלי־העל) על פריט חדש. הטוקנים – בשורש (legacy) ובעסק של הפריט. o.push – בדיקות בלבד. תקלה לא עוצרת
async function pushSuper(item, doc, o) {
  try {
    const fs = getFirestore();
    const sa = await fs.collection('superadmins').limit(10).get();
    if (sa.empty) return 0;
    const msg = { title: doc.title || (doc.k === 'req' ? 'בקשה חדשה לשינוי באפליקציה' : 'שאלה חדשה על האפליקציה'), body: (doc.bizName || doc.biz) + ' · ' + (doc.name || (doc.role === 'admin' ? 'מנהל' : 'עובד')) + ': ' + String(doc.txt || '').slice(0, 80), id: item };
    const RM = require('./secretary-remind')._core;
    const dbs = [fs].concat(doc.biz ? [T.tdb()] : []);
    const toks = new Set();
    for (const u of sa.docs) for (const d of dbs) (await RM.tokensOf(d, u.id).catch(() => [])).forEach((t) => toks.add(t));
    if (!toks.size) return 0;
    const L = [...toks].slice(0, 100);
    if (o && o.push) { await o.push(L, msg); return L.length; }
    const { getMessaging } = require('firebase-admin/messaging');
    await getMessaging().sendEachForMulticast(RM.fcmPayload(L, msg, { data: { k: 'saq' }, tag: 'saq_' + item }));
    return L.length;
  } catch (e) { logger.warn('secretary-staff: push failed', { name: e && e.name }); return 0; }
}
async function saveImgs(ref, imgs, from) {
  const ok = (imgs || []).filter(S.imgOk).slice(0, Math.max(0, S.IMG_MAX - from));
  for (const [i, data] of ok.entries()) await ref.collection('img').doc(String(from + i)).set({ data });
  return ok.length;
}
async function newItem(db, m, k, now, imgs, o) {
  const scope = T.scope() || {};
  const ref = getFirestore().collection('sec_appq').doc();
  const doc = { biz: scope.bizId || '', bizName: String((scope.biz && scope.biz.name) || '').slice(0, 60), ch: m.ch, to: m.addr, name: S.clean(m.name || m.who.name || '', 80), uid: m.who.uid, role: m.who.role,
    k, txt: S.clean(m.text, S.TXT_MAX), more: [], ni: 0, st: 'open', t: now, upd: now, in: m.inId || '' };
  for (const f of ['box', 'thr', 'mid', 'subj', 'pnid']) if (typeof m[f] === 'string' && m[f]) doc[f] = m[f].slice(0, 300);
  await ref.set(doc);
  const ni = await saveImgs(ref, imgs, 0);
  if (ni) await ref.update({ ni });
  if (m.ch !== 'app') await db.doc('sec_stq/' + S.keyOf(m.ch, m.addr)).set({ q: ref.id, qK: k, qT: now, qUntil: now + S.OPEN_MS, qAck: false, qA: false }, { merge: true });
  await pushSuper(ref.id, doc, o);
  return { id: ref.id, ni };
}
// סבב שינוי 2: בקשה של עובד → appreq של העסק (רשומה חדשה, st:'new', כמו בקשה מהאפליקציה) + פרטי הקשר בצד השרת + התראה למנהלים
async function newAr(db, m, now, imgs, o) {
  const ref = db.collection('appreq').doc();
  const pk = S.pack((imgs || []).filter(S.imgOk).slice(0, S.IMG_MAX));
  const by = S.clean(m.who.name || m.name || 'עובד', 100) || 'עובד', txt = S.clean(m.text, 2000) || '(בלי טקסט)';
  const arc = { ch: m.ch, to: m.addr, uid: m.who.uid, role: m.who.role, name: by, in: m.inId || '' };
  for (const f of ['box', 'thr', 'mid', 'subj', 'pnid']) if (typeof m[f] === 'string' && m[f]) arc[f] = m[f].slice(0, 300);
  const b = db.batch();
  b.set(ref, { uid: m.who.uid, by, txt, t: now, st: 'new', np: pk.np, src: 'sec', ni: pk.n });
  for (let k = 0; k < pk.np; k++) b.set(ref.collection('p').doc(String(k)), { data: pk.all.slice(k * S.PG_CH, (k + 1) * S.PG_CH) });
  b.set(db.doc('sec_stq/a' + ref.id), { arc, t: now });
  b.set(db.doc('sec_stq/' + S.keyOf(m.ch, m.addr)), { q: ref.id, qK: 'req', qT: now, qUntil: now + S.OPEN_MS, qAck: false, qA: true }, { merge: true });
  await b.commit();
  await require('./secretary-wa')._core.notifyMgrs(db, 'sreq|' + ref.id, 'בקשה מעובד לשינוי באפליקציה', by + ': ' + txt.slice(0, 300) + S.forBiz('\nאפשר לראות ולהעביר לנתי: עוד ← בקשות לעדכון האפליקציה.', (T.scope() || {}).bizId || ''), now)
    .catch((e) => logger.warn('secretary-staff: notify failed', { name: e && e.name }));
  return { id: ref.id, ni: pk.n };
}
// הודעה נוספת לבקשה ב-appreq: רק כל עוד היא חדשה, מהמזכירה, ולא הועברה לנתי. טקסט – מתווסף (עד 2000), צילומים – נארזים מחדש לחלקים
async function addToAr(db, id, m, now, imgs) {
  const ref = db.doc('appreq/' + id);
  const ok = (imgs || []).filter(S.imgOk);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.get('st') !== 'new' || s.get('src') !== 'sec' || s.get('fw')) return null;
    const ni = Number(s.get('ni')) || 0, n = Math.min(ok.length, Math.max(0, S.IMG_MAX - ni));
    const up = {};
    const t = S.clean(m.text, S.TXT_MAX), txt = String(s.get('txt') || '');
    if (t && txt.length < 2000) up.txt = (txt + '\n' + t).slice(0, 2000);
    let pk = null;
    if (n) {
      const np0 = Number(s.get('np')) || 0;
      let all = '';
      for (let k = 0; k < np0; k++) { const c = await tx.get(ref.collection('p').doc(String(k))); all += c.exists ? String(c.get('data') || '') : ''; }
      pk = S.pack(S.unpack(all).filter(S.imgOk).concat(ok.slice(0, n)));
      for (let k = 0; k < pk.np; k++) tx.set(ref.collection('p').doc(String(k)), { data: pk.all.slice(k * S.PG_CH, (k + 1) * S.PG_CH) });
      for (let k = pk.np; k < np0; k++) tx.delete(ref.collection('p').doc(String(k)));
      up.np = pk.np; up.ni = pk.n;
    }
    if (Object.keys(up).length) tx.update(ref, up);
    return { ni: pk ? Math.max(0, pk.n - ni) : 0 };
  });
}
// הודעה נוספת לפריט פתוח: טקסט ל-more, צילומים ל-img (האינדקס נשמר בטרנזקציה). פריט שכבר טופל (לא open) – לא מצטרפים.
// מחזיר null (לא צורף) או { ni } – מספר הצילומים שצורפו
async function addTo(id, m, now, imgs) {
  const ref = getFirestore().doc('sec_appq/' + id);
  const ok = (imgs || []).filter(S.imgOk);
  const r = await getFirestore().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.get('st') !== 'open' || s.get('biz') !== ((T.scope() || {}).bizId || '')) return null;
    const more = Array.isArray(s.get('more')) ? s.get('more') : [];
    const from = Number(s.get('ni')) || 0, n = Math.min(ok.length, Math.max(0, S.IMG_MAX - from));
    const up = { upd: now };
    const t = S.clean(m.text, S.TXT_MAX);
    if (t && more.length < S.MORE_MAX) up.more = more.concat([{ t: now, text: t }]);
    if (n) up.ni = from + n;
    tx.update(ref, up);
    return { from, n };
  });
  if (!r) return null;
  for (let i = 0; i < r.n; i++) await ref.collection('img').doc(String(r.from + i)).set({ data: ok[i] });
  return { ni: r.n };
}

// m: { ch, addr, who, text, name, inId, box?, thr?, mid?, subj?, pnid?, imgs?: async () => [dataURL] }
// o: { now, ai, cost: (fn) => r (מונה העלות של הערוץ; { saving } = מצב חיסכון), send: async (text) => { sent }, push? (בדיקות) }
// תוצאה: { pass } – הזרימה הקיימת; או { handled, kind, item?, sent, att } – att: הצילומים צורפו לבקשה (אחרת הם נשארים לזרימה הקיימת, למשל תור החשבוניות)
// סבב 2 (בודק): צילומים מצטרפים רק לבקשה לשינוי (req) שגיטי ביקשה בה צילום; תמונה בלי טקסט – רק בתוך IMG_MS מפתיחת הבקשה.
// הודעה שסווגה other – תמיד הזרימה הקיימת, גם כשיש פריט פתוח. בלי תקרה לשולח (החלטת המשתמש) – נשארים "עצור הכל" ומכסת היוצאים של הערוץ
const IMG_MS = 2 * 3600e3;
async function run(db, m, o) {
  const now = o.now || Date.now();
  const key = S.keyOf(m.ch, m.addr);
  const scope = T.scope() || {};
  const [ss, cs] = await Promise.all([db.doc('sec_stq/' + key).get(), db.doc('sec_cfg/main').get()]);
  const st = ss.data() || {};
  const hello = S.helloOf(cs.exists ? cs.data() : null, scope.bizId || '');
  const isAdm = m.who.role === 'admin', only = o.only === 'feat';
  // only:'feat' (מספר המנהל): פריט פתוח רק לצילום בלי טקסט (תיקון בודק, ליקוי 3), בחלון o.imgMs
  const open = (!only || !String(m.text || '').trim()) && typeof st.q === 'string' && st.q && Number(st.qUntil) > now ? st.q : '';
  const openReq = open && st.qK === 'req' ? open : '';
  // בקשה ממתינה של מנהל: pend – עד PEND_MS מ"כרגע זה לא קיים" (שולחים ישר); pold – אחרי זה ועד pqUntil (7 ימים) – רק אחרי שאלת וידוא.
  // pc – נשאלה שאלת הווידוא (הטקסט שהמנהל כתב אז; '' = רק "כן"), מחכים לתשובה עד pcUntil
  const pq = isAdm && typeof st.pq === 'string' && st.pq && Number(st.pqUntil) > now ? st.pq : '';
  const pend = pq && now - (Number(st.pqT) || 0) <= S.PEND_MS ? pq : '';
  const pold = pq && !pend ? pq : '';
  const pc = pold && typeof st.pc === 'string' && Number(st.pcUntil) > now ? st.pc : null;
  const T_ = (t) => S.forBiz(t, scope.bizId || ''); // מחוץ ללארג' פעמי – "מפתח האפליקציה" במקום "נתי"
  const text = S.clean(m.text, S.TXT_MAX);
  const getImgs = async () => { try { return m.imgs ? (await m.imgs()) || [] : []; } catch (e) { logger.warn('secretary-staff: image failed', { reason: (e && e.details && e.details.reason) || (e && e.code) || 'error' }); return []; } };
  const say = async (body, kind) => (await o.send(hello + '\n\n' + body, kind)) || {};
  const more = async (imgs) => {
    const im = imgs ? await getImgs() : [];
    const r0 = st.qA ? await addToAr(db, open, m, now, im) : await addTo(open, m, now, im);
    if (!r0) return null;
    let r = {};
    if (!st.qAck) { r = await say(S.MORE, 'staffMore'); if (r.sent) await db.doc('sec_stq/' + key).set({ qAck: true }, { merge: true }); }
    return { handled: true, kind: 'more', item: open, sent: !!r.sent, att: r0.ni > 0 };
  };
  // רק תמונה, בלי טקסט: צילום מסך לבקשה פתוחה שנפתחה לפני פחות מ-IMG_MS; אחרת – הזרימה הקיימת (חשבונית לתור החשבוניות). בקשה ממתינה של מנהל לא נצרכת
  if (!text) {
    if (!openReq || !m.imgs || !(now - (Number(st.qT) || 0) < (o.imgMs || IMG_MS))) return { pass: true };
    return (await more(true)) || { pass: true };
  }
  // 29.11.2026 (בקשות מנהלים, שלב 2): שיחת בירור פעילה בווצאפ (sec_stq.mr) – קודם לכל השאר (גם לבקשת יומן ממספר המנהל). rel:false → הזרימה הקיימת.
  // התור אצל בעל העסק (own/wait/build/fix) – רק הודעה שמודל הצוות מסווג כבקשה (feature) נשמרת בשיחה; כל השאר – הזרימה הקיימת. במייל הניתוב לפי השרשור (secretary-google)
  const MR = () => require('./secretary-mrq')._core;
  const mrId = m.ch === 'wa' && isAdm && typeof st.mr === 'string' && st.mr && Number(st.mrUntil) > now ? st.mr : '';
  let mrOwn = '', mrBusy = false;
  if (mrId) {
    const cv = await MR().peek(db, mrId);
    mrBusy = !!cv && cv.uid === m.who.uid && !['done', 'rej'].includes(cv.st); // יש שיחה (גם מושהית) – לא נפתחת שיחה נוספת מההודעה הזו
    if (cv && cv.uid === m.who.uid && ['clar', 'spec', 'conf'].includes(cv.st)) { const r = await MR().onMsg(db, mrId, m, Object.assign({}, o, { now })); if (!r.pass) return r; }
    else if (cv && cv.uid === m.who.uid && ['own', 'wait', 'build', 'fix'].includes(cv.st)) mrOwn = mrId;
  }
  if (only && o.pendOnly && !pq) return { pass: true };
  // סבב שינוי 2: ההודעה הבאה של המנהל אחרי "כרגע זה לא קיים" – הבקשה הממתינה נצרכת עכשיו (רק הודעה אחת)
  if (pend) await db.doc('sec_stq/' + key).set({ pq: FieldValue.delete(), pqT: FieldValue.delete(), pqUntil: FieldValue.delete() }, { merge: true });
  const clearPq = () => db.doc('sec_stq/' + key).set({ pq: FieldValue.delete(), pqT: FieldValue.delete(), pqUntil: FieldValue.delete(), pc: FieldValue.delete(), pcUntil: FieldValue.delete() }, { merge: true });
  const toNati = async (details) => {
    const it = await newItem(db, Object.assign({}, m, { text: details }), 'req', now, await getImgs(), o);
    const r = await say(T_(S.NOEX_SENT), 'staffNoexSent');
    await db.collection('sec_log').doc().set(slog('staffItem', m, 'req:' + it.id));
    return { handled: true, kind: 'req', item: it.id, sent: !!r.sent, att: it.ni > 0 };
  };
  if (pend) {
    const yn = S.yesNo(text);
    if (yn === 'yes') return toNati(pend);
    if (yn === 'no') { const r = await say(S.NOEX_NO, 'staffNoexNo'); return { handled: true, kind: 'noexNo', sent: !!r.sent, att: false }; }
  }
  // תשובה לשאלת הווידוא: "כן"/"זה" → לנתי (הבקשה + מה שנכתב אז); "לא"/"משהו אחר" → לא נשלח (ומה שנכתב אז – בקשה חדשה עם הנוסח הקבוע); אחר → הזרימה הרגילה
  let answered = false;
  if (pc !== null) {
    answered = true;
    const c = S.confirmOf(text);
    if (c === 'yes') { await clearPq(); return toNati((pc ? pold + '\n' + pc : pold).slice(0, S.TXT_MAX)); }
    if (c === 'no') {
      await clearPq();
      if (pc) {
        await db.doc('sec_stq/' + key).set({ pq: pc, pqT: now, pqUntil: now + S.PEND_KEEP }, { merge: true });
        const r = await say(T_(S.NOEX), 'staffNoex');
        return { handled: true, kind: 'noex', sent: !!r.sent, att: false };
      }
      const r = await say(S.NOEX_NO, 'staffNoexNo'); return { handled: true, kind: 'noexNo', sent: !!r.sent, att: false };
    }
    await db.doc('sec_stq/' + key).set({ pc: FieldValue.delete(), pcUntil: FieldValue.delete() }, { merge: true });
  }
  const askIt = async (said) => {
    await db.doc('sec_stq/' + key).set({ pc: said, pcUntil: now + S.PEND_MS }, { merge: true });
    const r = await say(S.askOf(pold), 'staffNoexAsk');
    return { handled: true, kind: 'noexAsk', sent: !!r.sent, att: false };
  };
  // בקשה ישנה (אחרי PEND_MS): "כן" – שאלת וידוא, לא שולחים ישר
  if (pold && !answered && S.yesNo(text) === 'yes') return askIt('');
  // תיקון בודק (ליקוי 2): בקשת יומן ממספר המנהל – רק "כן"/"לא" מטופלים כאן; כל השאר ליומן כרגיל, בלי מודל הצוות
  if (o.ynOnly) return { pass: true };
  await require('./lib/sec-guide').refresh(); // 27.12.2026: המדריך העדכני
  const tt = S.turnsOf(text, { mgr: isAdm }); // שלב 0 (בקשות מנהלים): רמז "האם ניתן להוסיף…" למנהל
  // 4.12.2026 (גיטי כסוכנת, שלב 9): עובד מזוהה שגיטי לעובדים דלוקה לו (בדיקה טרייה בכל הודעה) – גם הסוג ask. אחרת (מנהל, מתג כבוי, לא אישר) – בדיוק כמו קודם
  const el = !isAdm && !only ? await EXT().eligible(db, m, cs.exists ? cs.data() : null, scope.biz).catch((e) => { logger.warn('secretary-staff: ext check failed', { code: e && e.code }); return null; }) : null;
  const ar = await o.cost(() => (o.ai || AI.chat)({ tier: 'fast', system: el ? S.SYS_W : S.SYS, turns: tt.turns, tools: el ? S.DECL_W : S.DECL, timeoutMs: 30000 }));
  if (ar.saving) return { pass: true, saving: true };
  const p = S.parse(ar, tt.titles, !!el);
  if (p.kind === 'other') return { pass: true };
  // שלב 9: שאלה של העובד – תשובה לבד, רק קריאה ורק מה שמותר לו (lib/sec-agent-ext.js). כל יציאה מוקדמת / כשל – הזרימה הקיימת
  if (p.kind === 'ask') {
    if (!el) return { pass: true };
    const xr = await EXT().answer(db, m, { now, ai: o.ai, say, key, st, el, text, biz: scope.biz, bizId: scope.bizId || '', dl: o.dl, log: (act, note) => db.collection('sec_log').doc().set(slog(act, m, note)) })
      .catch((e) => { logger.warn('secretary-staff: ext failed', { code: e && e.code }); return null; });
    return xr || { pass: true };
  }
  // שלב 2: תקלה שמנהל מדווח עליה (bug) – כשהתכונה פעילה, נכנסת לשיחת הבירור (מסלול תקלה) כמו בקשה. בלי התכונה – בדיוק כמו קודם (kind לא השתנה)
  const mrqOn = isAdm && cs.exists && cs.get('mrq') === true;
  const mrK = p.kind === 'feature' || (mrqOn && p.bug && !(p.kind === 'app' && p.sure));
  if (mrOwn && mrK) { const r = await MR().onMsg(db, mrOwn, m, Object.assign({}, o, { now })); if (!r.pass) return r; }
  // פירוט אחרי "כרגע זה לא קיים": הבקשה הקודמת + ההודעה הזו → לנתי
  if (pend && (p.kind === 'feature' || (p.kind === 'app' && !p.sure))) return toNati((pend + '\n' + text).slice(0, S.TXT_MAX));
  if (pold && !answered && (p.kind === 'feature' || (p.kind === 'app' && !p.sure))) return askIt(text);
  if (only) {
    if (!(isAdm && (p.kind === 'feature' || (mrqOn && mrK)))) return { pass: true };
  } else if (p.kind === 'app' && p.sure) {
    const r = await say(p.text, 'staffApp');
    return { handled: true, kind: 'app', sent: !!r.sent, text: p.text, att: false };
  }
  if (open) { const r = await more(!!openReq); if (r) return r; }
  // שלב 2 (בקשות מנהלים): כשהתכונה פעילה בעסק (sec_cfg/main.mrq === true) – מנהל שמבקש שינוי / מדווח על תקלה: גיטי פותחת שיחת בירור מיד (לפני כל אישור).
  // כבר OPEN_MAX בקשות פתוחות למנהל – הזרימה הקיימת (הנוסח הקבוע)
  if (mrqOn && mrK && !mrBusy) {
    const r = await MR().start(db, Object.assign({}, m, { text, typ: p.kind === 'feature' ? '' : 'bug' }), Object.assign({}, o, { now }));
    if (r) return r;
  }
  if (o.mrqOnly) return { pass: true }; // מנהל של עסק אחר (secretary-google moMail) – רק שיחת בירור; כל השאר – הזרימה הקיימת
  // מנהל שמבקש משהו שלא קיים – הנוסח הקבוע, והבקשה נשמרת עד ההודעה הבאה שלו
  if (isAdm && p.kind === 'feature') {
    await db.doc('sec_stq/' + key).set({ pq: text, pqT: now, pqUntil: now + S.PEND_KEEP, pc: FieldValue.delete(), pcUntil: FieldValue.delete() }, { merge: true });
    const r = await say(T_(S.NOEX), 'staffNoex');
    await db.collection('sec_log').doc().set(slog('staffNoex', m, ''));
    return { handled: true, kind: 'noex', sent: !!r.sent, att: false };
  }
  const k = p.kind === 'feature' ? 'req' : 'q';
  // עובד שמבקש תכונה – קודם למנהלי העסק (appreq), אם התוספת "בקשות לעדכון האפליקציה" פעילה בעסק
  if (k === 'req' && !isAdm && reqOn(scope)) {
    const a = await newAr(db, m, now, await getImgs(), o);
    const r = await say(S.FEAT_W, 'staffReqW');
    await db.collection('sec_log').doc().set(slog('staffAr', m, 'appreq:' + a.id));
    return { handled: true, kind: 'reqW', item: a.id, sent: !!r.sent, att: a.ni > 0 };
  }
  const it = await newItem(db, m, k, now, k === 'req' ? await getImgs() : [], o);
  const r = await say(T_(k === 'req' ? S.FEAT : S.UNSURE), k === 'req' ? 'staffReq' : 'staffQ');
  await db.collection('sec_log').doc().set(slog('staffItem', m, k + ':' + it.id));
  return { handled: true, kind: k, item: it.id, sent: !!r.sent, att: it.ni > 0 };
}
// התוספת "בקשות לעדכון האפליקציה" בעסק (בלארג' פעמי / בלי הקשר – פעילה)
const reqOn = (scope) => S.isRootBiz(scope.bizId) || !!(scope.biz && scope.biz.features && scope.biz.features.requests === true);

// סבב שינוי 2: צ'אט באפליקציה – מנהל אישר לשלוח לנתי (כלי toNati). פריט בתור, ch:'app' (התשובה של נתי מגיעה אליו כהתראה במזכירה)
async function appItem(db, who, text, now, o) {
  return newItem(db, { ch: 'app', addr: '', who: { uid: who.uid, role: 'admin', name: who.name || '' }, text, name: who.name || '', inId: '' }, 'req', now, [], o || {});
}

Object.defineProperty(exports, '_core', { enumerable: false, value: { run, pushSuper, IMG_MS, appItem, newItem, newAr, addToAr, addTo } });
