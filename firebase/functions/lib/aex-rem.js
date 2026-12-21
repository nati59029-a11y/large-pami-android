'use strict';
// אליאקספרס סבב 2, שלב 1 (21.12.2026): תזכורות וביטול אוטומטי לבקשות קנייה שלא טופלו. נקרא מ-dueAll (aex-fin.js, aexDue – 10:00 בימי עסקים בלבד).
// בלי onCall ובלי פונקציה מתוזמנת חדשה. כל הנתיבים תחת b/{bizId}/ (T.tdb() של העסק – הקורא כבר בתוך runInBiz).
//
// remOf(r, now) – טהורה: מה לעשות בבקשה עכשיו → null / 'w2' / 'ok2' / 'op2' / 'op7' / 'cx'.
//   נקודת הזמן (base) = המאוחר מבין: ההודעה האחרונה בשאלה ותשובה (qt), החזרה למצב (wt – "לא בוצעה" / עבר את התקרה בפתיחה), ו:
//     wait – יצירה (at);  ok – האישור (ap.at), ובאישור אוטומטי – at;  open – פתיחת מסך התשלום (opened).
//   ביטול אוטומטי – רק אם תזכורת (w2 / ok2) נשלחה אחרי base לפחות 48 שעות קודם. בקשה מעל 7 ימים בלי תזכורת (הרצה ראשונה אחרי הפריסה, חג ארוך) –
//   מקבלת קודם תזכורת, ומתבטלת רק בהרצה שאחרי 48 שעות.
//   wait: אחרי 7 ימים – ביטול אוטומטי (cx); אחרי 48 שעות – תזכורת (w2): qo 'emp' – לעובד ("המנהל שאל שאלה"), אחרת – למנהלים.
//   ok:   אחרי 7 ימים – ביטול אוטומטי; אחרי 48 שעות – תזכורת (ok2) תמיד לעובד שביקש (qo 'mgr' – גם למנהלים, העובד ענה וממתין).
//   open: אחרי 48 שעות – תזכורת לעובד "האם בוצעה קנייה?" (op2); אחרי 7 ימים – תזכורת למנהלים (op7). אף פעם לא ביטול – ייתכן שכבר שולם
//         (החלטת בעל העסק, שאלה 1(א) סבב 2).
//   כל תזכורת פעם אחת: rem.<k> = הזמן שבו נשלחה, ונחשבת רק אם היא אחרי base – הודעה חדשה / שינוי מצב "מאפסים" אותה בלי כתיבה.
// remBiz(db, bizId, now, send) – עובר על הבקשות הפתוחות של העסק (עד 300), כותב בטרנזקציה (רק אם התוצאה של remOf לא השתנתה מאז הקריאה) ושולח.
//   ביטול אוטומטי: st 'cx', cx:{ by:'auto', name:'המערכת', at, why, auto:true }, יומן, התראה לעובד ולמנהלים. לא נספר ב-aexm.nn.
//   סכום שמור (res) קיים רק ב-open, ולכן בביטול לא אמור להיות – אם בכל זאת יש, משתחרר (בלי ספירה), כמו בביטול של מנהל.

const logger = require('firebase-functions/logger');
const { FieldValue } = require('firebase-admin/firestore');

const H = 3600000, DAY = 24 * H;
const REM_MS = 48 * H, CX_MS = 7 * DAY;
const LIST_MAX = 300;
const ST = ['wait', 'ok', 'open'];
const CX_WHY = 'לא טופל שבוע – בוטל אוטומטית';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const tOf = (...a) => a.reduce((m, v) => (isNum(v) && v > m ? v : m), 0);

function baseOf(r) {
  const ex = [r.qt, r.wt];
  if (r.st === 'wait') return tOf(r.at, ...ex);
  if (r.st === 'ok') return tOf(r.ap && isNum(r.ap.at) ? r.ap.at : r.at, ...ex);
  if (r.st === 'open') return tOf(isNum(r.opened) ? r.opened : r.at, ...ex);
  return 0;
}
function remOf(r, now) {
  if (!r || !ST.includes(r.st)) return null;
  const base = baseOf(r);
  if (!base) return null;
  const age = now - base;
  const rem = r.rem && typeof r.rem === 'object' ? r.rem : {};
  const sent = (k) => isNum(rem[k]) && rem[k] >= base;
  if (r.st === 'open') {
    if (age >= CX_MS) return sent('op7') ? null : 'op7';
    if (age >= REM_MS) return sent('op2') || sent('op7') ? null : 'op2';
    return null;
  }
  const k = r.st === 'wait' ? 'w2' : 'ok2';
  if (age < REM_MS) return null;
  if (!sent(k)) return k;
  return age >= CX_MS && now - rem[k] >= REM_MS ? 'cx' : null;
}
// למי: 'emp' – מי שביקש, 'mgr' – כל המנהלים, 'all' – שניהם
function toOf(r, k) {
  if (k === 'cx') return 'all';
  if (k === 'w2') return r.qo === 'emp' ? 'emp' : 'mgr';
  if (k === 'ok2') return r.qo === 'mgr' ? 'all' : 'emp';
  return k === 'op2' ? 'emp' : 'mgr';
}
// mgr – הנוסח למנהלים (ב-ok2 העובד והמנהלים מקבלים נוסח שונה)
function msgOf(r, k, id, mgr) {
  const R = require('../aex-req')._core;
  const n = R.firstN(r), nm = r.byName || 'עובד';
  const M = {
    w2: r.qo === 'emp' ? ['אליאקספרס: המנהל שאל שאלה על הבקשה', `${n} · ממתין לתשובה שלך יומיים`] : ['אליאקספרס: בקשה ממתינה לאישור יומיים', `${nm} · ${n} · ${R.shek(r.est || 0)}`],
    ok2: mgr && r.qo === 'mgr' ? ['אליאקספרס: העובד ענה – ממתין לתשובה', `${nm} · ${n}`] : ['אליאקספרס: הבקשה אושרה ועוד לא שולמה', `${n} · אפשר לשלם או לבטל`],
    op2: ['אליאקספרס: האם בוצעה קנייה?', `${n} · מסך התשלום נפתח ולא דווח. "בוצעה קנייה" או "לא בוצעה"`],
    op7: ['אליאקספרס: מסך התשלום נפתח לפני שבוע ולא דווח', `${nm} · ${n} · ${R.shek(r.apr || 0)} · לבדוק אם שולם`],
    cx: ['אליאקספרס: בקשה בוטלה אוטומטית', `${nm} · ${n} · ${CX_WHY}`],
  };
  return { k: 'aex', id, title: M[k][0], body: M[k][1] };
}

// פעולה אחת בבקשה אחת. → הפעולה שבוצעה (או null אם המצב השתנה בינתיים)
async function act1(db, ref, k, now) {
  let done = null;
  await db.runTransaction(async (tx) => {
    done = null;
    const s = await tx.get(ref);
    if (!s.exists) return;
    const r = s.data();
    if (remOf(r, now) !== k) return; // אושר / בוטל / נענה בינתיים – לא נוגעים
    const res = k === 'cx' && r.res && isNum(r.res.amt) && typeof r.res.mk === 'string' ? r.res : null;
    const mr = res ? db.doc(`aexm/${r.by}_${res.mk}`) : null;
    const m = mr ? await tx.get(mr) : null;
    const log = { t: now, by: 'auto', name: 'המערכת', act: k === 'cx' ? 'cx' : 'rem', note: k === 'cx' ? CX_WHY : 'תזכורת ' + k };
    if (k === 'cx') {
      const upd = { st: 'cx', cx: { by: 'auto', name: 'המערכת', at: now, why: CX_WHY, auto: true }, upd: now, ['rem.cx']: now };
      if (r.qo) upd.qo = null;
      if (res) {
        const cur = m && m.exists && Number.isInteger(m.get('sum')) ? m.get('sum') : 0;
        tx.set(mr, { sum: Math.max(0, cur - res.amt) }, { merge: true }); // בלי nn – לא "לא בוצעה" של העובד
        upd.res = FieldValue.delete();
        log.note += ` · שוחרר ${require('../aex-req')._core.shek(res.amt)}`;
      }
      tx.update(ref, upd);
    } else {
      tx.update(ref, { ['rem.' + k]: now }); // בלי upd – תזכורת אינה שינוי בבקשה
    }
    tx.set(db.collection(`aexr/${ref.id}/log`).doc(), log);
    done = r;
  });
  return done;
}

async function remBiz(db, bizId, now, send) {
  const s = await db.collection('aexr').where('st', 'in', ST).limit(LIST_MAX).get();
  let n = 0, mgrs = null;
  for (const d of s.docs) {
    const k = remOf(d.data(), now);
    if (!k) continue;
    let r;
    try { r = await act1(db, d.ref, k, now); } catch (e) { logger.warn('aexRem: tx failed', { bizId, name: e && e.name, code: e && e.code }); continue; }
    if (!r) continue;
    n++;
    const to = toOf(r, k);
    if (to !== 'emp' && !mgrs) {
      try { mgrs = (await db.collection('admins').limit(30).get()).docs.map((x) => x.id); } catch (e) { mgrs = []; }
    }
    const ok = (u) => typeof u === 'string' && u;
    const emp = to !== 'mgr' ? [r.by].filter(ok) : [];
    const adm = to !== 'emp' ? [...new Set(mgrs.filter((u) => ok(u) && !emp.includes(u)))] : [];
    for (const [ids, forMgr] of [[emp, false], [adm, true]]) {
      if (!ids.length) continue;
      try { await require('../daily-rep')._core.pushTo(db, ids, msgOf(r, k, d.id, forMgr), send ? { send } : {}, bizId); } catch (e) { logger.warn('aexRem: push failed', { bizId, name: e && e.name }); }
    }
  }
  return n;
}

module.exports = { remOf, remBiz, act1, baseOf, toOf, REM_MS, CX_MS, CX_WHY };
