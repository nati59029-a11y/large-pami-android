'use strict';
// אליאקספרס סבב 1, שלב F (21.12.2026): רישום כספי של קנייה – עזר משותף ל-aex-req.js (aexDone) ול-aex-fin.js (תור ההוצאות, החזרות, תזכורת).
// בלי onCall. כל הסכומים באגורות. כל הכתיבות כאן – בתוך טרנזקציה של הקורא, אחרי כל הקריאות.
//
//   aexx/{id}   תור הוצאות וזיכויים לרישום ב-S.tx במכשיר המנהל (ההוצאות נשמרות במכשיר, לא בשרת). id קבוע – שורה אחת לכל מוצר:
//               סבב 2 שלב 3: sup בשורה = כרטיס הספק של סוג המוצר (cat → aexcfg/main.ty), ואם אין – הספק הראשי. נשמר גם ב-aexo.lines[i].sup (לזיכוי).
//               קנייה: {o}_{i}   זיכוי: {o}_r_{k}   →   ב-S.tx המזהה הוא 'aex_' + id (אותה שורה לא נרשמת פעמיים באותו מכשיר).
//               { o, i, k:'exp'|'cr', amt (שלילי בזיכוי), n, qty, cat, sup:{id,name}|null, br, date 'YYYY-MM-DD', no, by, byName, rk?, st, at,
//                 dev?, clAt?, kind?, okAt?, tid?, why? }    st: new (ממתין) / cl (נתפס במכשיר) / ok (נרשם) / man (לא נרשם – חסר פרט)
//   po/{id}     הזמנת רכש לשורות "למלאי" עם מוצר מהקטלוג (רק כשתוספת orders דלוקה): id = 'px' + hash(id הקנייה), st 'sent' (כבר שולם ונשלח),
//               הספק = ספק אליאקספרס מההגדרות (בלי ספק – SUP0). שדה רשות חדש ext:{ src:'aex', o, no, li:[שורה בקנייה], lc:[עלות נחיתה ליחידה, אגורות] }.
//               בלי price בשורות – הקליטה (poRecv) לא משנה עלות ולא מחיר מכירה, אלא אם הקולט מקליד מחיר בעצמו.
// עלות נחיתה ליחידה = הסכום ששולם על השורה (כולל חלק יחסי מהמשלוח – aexDone מחלק את הסכום ששולם לפי המשוער) ÷ כמות.

const crypto = require('node:crypto');

const NB = '_';
const SUP0 = Object.freeze({ id: 'aliexpress', name: 'אליאקספרס' });
const DAY = 86400000;
const ilDay = (t) => new Date(t == null ? Date.now() : t).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const landed = (amt, qty) => (Number.isInteger(amt) && Number.isInteger(qty) && qty > 0 ? Math.round(amt / qty) : null);
const poIdOf = (o) => 'px' + crypto.createHash('sha1').update('aex:' + o).digest('hex').slice(0, 24);
const supOf = (cfg) => (cfg && cfg.sup && typeof cfg.sup.id === 'string' && cfg.sup.id ? { id: cfg.sup.id, name: String(cfg.sup.name || '').slice(0, 60) } : null);
// כרטיס הספק לשורה לפי סוג המוצר (cat = שם הסוג). סוג בלי כרטיס / לא ברשימה / בלי סוג – הספק הראשי (supOf)
function supFor(cfg, cat) {
  const t = cat && cfg && Array.isArray(cfg.ty) ? cfg.ty.find((x) => x && x.n === cat) : null;
  return t && t.sup && typeof t.sup.id === 'string' && t.sup.id ? { id: t.sup.id, name: String(t.sup.name || '').slice(0, 60) } : supOf(cfg);
}
// "זמן ההגעה + X": אחרי כמה זמן מהקנייה חבילה שלא הגיעה מקבלת תזכורת לפתוח מחלוקת
const dueOf = (at, cfg) => at + ((cfg && cfg.lead) || 20) * DAY + ((cfg && cfg.dsp) || 10) * DAY;

// שורת תור להוצאה / לזיכוי
function xRow(o) {
  return {
    o: o.o, i: o.i, k: o.k, amt: o.amt, n: String(o.n || '').slice(0, 120), qty: o.qty || 0, cat: String(o.cat || '').slice(0, 40),
    sup: o.sup || null, br: o.br || NB, date: o.date, no: o.no || '', by: o.by || '', byName: String(o.byName || '').slice(0, 60),
    st: 'new', at: o.at, ...(o.rk ? { rk: o.rk } : {}),
  };
}

// בתוך aexDone (אחרי הקריאות): שורת הוצאה לכל מוצר + הזמנת רכש לשורות "למלאי" עם מוצר קיים.
// a = { db, tx, id, r (הבקשה), lines (שורות הקנייה עם amt), no, now, cfg, w, seq (snapshot של pocfg/seq או null), P (Map pid→snapshot) }
// → { po: id|null, fin }
function doneWrites(a) {
  const { db, tx, id, r, lines, no, now, cfg, w, seq, P } = a;
  const sup = supOf(cfg), date = ilDay(now);
  lines.forEach((l, i) => {
    const ls = supFor(cfg, l.cat);
    if (ls) l.sup = ls; // lines = השורות של aexo (נכתב אחרי הקריאה הזו) – הזיכוי (aexRet) משתמש בכרטיס של השורה
    tx.set(db.doc(`aexx/${id}_${i}`), xRow({ o: id, i, k: 'exp', amt: l.amt, n: l.n, qty: l.qty, cat: l.cat, sup: ls, br: r.br, date, no, by: r.by, byName: r.byName, at: now }));
  });
  let po = null;
  const pl = [], li = [], lc = [];
  if (seq && P) {
    lines.forEach((l, i) => {
      if (!l.stock || !l.pid) return;
      const p = P.get(l.pid);
      if (!p || !p.exists) return; // המוצר נמחק מהקטלוג מאז הבקשה – בלי קליטה (השורה עדיין נרשמת כהוצאה)
      pl.push({ pid: l.pid, n: String(p.get('name') || l.n || '').slice(0, 60), qty: l.qty, unit: 'pk', f: 1, got: 0 });
      li.push(i); lc.push(landed(l.amt, l.qty));
    });
  }
  if (pl.length) {
    po = poIdOf(id);
    const n = (seq.exists && Number.isInteger(seq.get('n')) ? seq.get('n') : 0) + 1;
    const ps = sup || SUP0, who0 = { by: w.uid, name: w.name, at: now };
    tx.set(db.doc('pocfg/seq'), { n });
    tx.set(db.doc('po/' + po), { no: n, st: 'sent', sup: ps, br: r.br || NB, lines: pl, note: `אליאקספרס${no ? ' #' + no : ''} · נקנה דרך האפליקציה`.slice(0, 300), total: 0,
      by: r.by, byName: String(r.byName || '').slice(0, 60), at: now, upd: now, ap: who0, sent: who0, ext: { src: 'aex', o: id, no: no || '', li, lc } });
    tx.set(db.collection(`po/${po}/log`).doc(), { t: now, by: w.uid, name: w.name, act: 'create', note: `נוצרה מקנייה באליאקספרס${no ? ' #' + no : ''} · ${pl.length} שורות · נשלחה` });
  }
  return { po, fin: { n: lines.length, at: now } };
}

module.exports = { NB, SUP0, DAY, ilDay, landed, poIdOf, supOf, supFor, dueOf, xRow, doneWrites };
