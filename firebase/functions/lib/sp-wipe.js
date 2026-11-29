'use strict';
// ספיישל פרינט – מחיקת יתרה בתום התוקף (משימה 2026-11-29, החלטת המשתמש: "תשאיר כמו שהיה" – כמו wipeExpired במקור).
// כרטיסייה שתוקפה עבר (daysLeft < 0) ויש בה יתרה: היתרה מתאפסת, הסכום שנמחק נשמר על הכרטיסייה (wiped, wipedOn)
// ונרשמת שורה ביומן (k:'exp', amt שלילי). הכול בטרנזקציה, והבדיקה חוזרת בתוכה – אז spDaily ופעולה ידנית באותו רגע לא מוחקות פעמיים.
// נקראת מ-spDaily (sp-ops.js) ולפני spUse / spAdj (sp.js). מחזיר null (אין מה למחוק) או { id, c, tn, wiped }.
const C = require('./sp-calc');

async function wipeOne(db, pid, now, by) {
  const today = C.ilDay(now);
  const ref = db.doc('spp/' + pid);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return null;
    const p = s.data() || {};
    if (!(Number.isInteger(p.bal) && p.bal > 0) || !C.validDay(p.exp) || C.daysLeft(p.exp, today) >= 0) return null;
    const lref = db.collection('spl').doc();
    tx.update(ref, { bal: 0, wiped: p.bal, wipedOn: today, ut: now });
    tx.create(lref, { p: pid, c: p.c, k: 'exp', amt: -p.bal, bal: 0, wiped: p.bal, at: now, by: String(by || ''), reqId: 'x_' + lref.id });
    return { id: lref.id, c: p.c, tn: p.tn || '', wiped: p.bal };
  });
}

module.exports = { wipeOne };
