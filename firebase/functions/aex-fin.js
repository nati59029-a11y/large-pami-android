'use strict';
// אליאקספרס סבב 1, שלב F (21.12.2026): רישום כספי, החזרות וזיכויים, תזכורת מחלוקת. כל הנתיבים תחת b/{bizId}/ (T.tdb()); תוספת aex חייבת להיות דלוקה.
// האוספים סגורים בחוקים (אין match) – קריאה וכתיבה רק כאן, ב-aex-req.js וב-lib/aex-fin.js. כל הסכומים באגורות.
//
// 1. aexLed({ op, ... }) – תור ההוצאות (aexx, ראו lib/aex-fin.js) לרישום ב-S.tx במכשיר המנהל (www/aex-ledger.js). מנהל של העסק בלבד (admins), לא עובד.
//    q      { k:'and'|'web' }      → { L:[שורות new/cl/man], may } – הרשימה. may=false במחשב/דפדפן כשאין שורה ישנה מ-24 שעות (קודם – הטלפון של המנהל קולט)
//    claim  { id, dev, k }         → { claimed:true, item } | { already } | { taken } | { home } | { st }. תפיסה אטומית – מכשיר אחד.
//                                    תיקון סבב 1: תפיסה של מכשיר אחר שלא הסתיימה תוך 10 דקות לא נתפסת – עוברת ל-man why 'rel' (אולי כבר נרשם שם).
//    take   { id, dev, k? }        → מנהל לחץ "רשום" על שורה ב-man (כולל rel, אחרי בדיקה) – נתפסת למכשיר הזה.  mark { id, dev } – "כבר רשום" – נסגר בלי רישום.
//    fin    { id, dev, tid }       → { st:'ok' } – נרשם ב-S.tx במזהה הקבוע tid ('aex_' + id). רק המכשיר שתפס.
//    man    { id, dev, why }       → { st:'man' } – לא נרשם (חסר ספק / פרט חובה בטופס). מוצג למנהל במסך אליאקספרס.
//    retry  { id? }                → { n } – החזרה של "לא נרשם" לתור (אחרי שהמנהל תיקן, למשל בחר ספק). בלי id – כולם.
//                                    שורה בלי כרטיס ספק (או why 'sup') – הכרטיס מחושב מחדש לפי ההגדרות הנוכחיות (supFor).
//    סבב 2 שלב 4 (הגנה מכפילות): q מחזיר now (זמן השרת). כל שורה לבדיקה (man/rel) מחזירה גם relMine (המכשיר הזה הוא שהתחיל לרשום ולא סיים)
//                                    ו-relSeen (המכשיר ההוא סיים סבב טיפול בתור שהתחיל אחרי שהשורה עברה לבדיקה – manAt). take מחזיר גם relSeen.
//                                    מזהה המכשיר האחר לא נחשף. relSeen=true לא אומר "אין אצלו" – רק שהתחבר ולא אישר (אישור = fin / nohave).
//    seen   { dev, k, at }         → { ok } – המכשיר סיים לטפל בכל השורות שלו (relMine) בהצלחה, בסבב שה-q שלו היה בזמן at (now של q).
//                                    aexdev/{dev} { at, uid, kind } – לא אחורה בזמן ולא יותר מפעם בדקה. at: עד שעה אחורה, לא בעתיד.
//    nohave { id, dev }            → { st:'new' } – רק המכשיר שנרשם כ-relDev, רק בשורה man + why 'rel': "אין אצלי רישום" – השורה חוזרת לתור
//                                    (relBack: { at, dev, uid }). אחרת – { st } בלי שינוי.
// 2. aexRet({ op, ... }) – החזרה / בעיה בשורה של קנייה: מי שביקש או מנהל. כל שינוי נשמר בהיסטוריה (ret[].h) וביומן הבקשה.
//    new    { o, i, reqId, qty, why, note? } – פתיחה: st 'open'. why: nar (לא הגיע) / dmg (פגום) / wrong (לא תואם) / miss (חסר בחבילה) / other.
//                                    כמות: מספר שלם, עד מה שנקנה פחות החזרות פתוחות/שהסתיימו בשורה (נדחתה – לא נספרת). reqId – פעם אחת.
//    st     { o, k, st, amt?, note? }– מנהל: sent (נשלח חזרה) / cr (זיכוי התקבל, amt באגורות) / rej (נדחתה) / open (פתיחה מחדש של נדחתה).
//                                    מי שביקש (עובד): רק sent / cr כבקשה לאישור מנהל (ret[].req, היסטוריה req-sent / req-cr) – בלי מלאי ובלי כסף.
//                                    sent: אם השורה נקלטה למלאי (הזמנת הרכש של הקנייה) – הוצאה ממלאי בתנועת rtv (lib/pos-stock.js move),
//                                    עד הכמות שנקלטה ועוד לא הוצאה (לא בסיבה nar / miss – היחידות לא הגיעו). זיכוי (בכרטיס הספק של השורה, aexo.lines[i].sup; קנייה ישנה – הספק הראשי): עד הסכום ששולם על השורה פחות זיכויים קודמים →
//                                    שורת זיכוי בתור (amt שלילי, aexx/{o}_r_{k}) + הניצול החודשי של מי שביקש יורד (בחודש של הקנייה, לא מתחת ל-0).
//    img    { o, k, part, np, data } – צילום (רשות) בחלקים, כמו poImg: aexo/{o}/rimg/{k}_{part}. imgGet { o, k } → { du }
//    aexo.ret[]: { k, i, qty, why, note, st, by, byName, at, upd, out?, cr?:{ amt, at, by, name }, img?, h:[{ st, at, by, name, note?, amt?, out? }] }
//    aexr.rt – כמה החזרות פתוחות (open / sent) – לרשימה.
// 3. aexDue – מתוזמנת, פעם ביום ב-10:00 (שעון ישראל, ימי עסקים): קנייה שעבר לה "זמן ההגעה + dsp ימים" (aexcfg lead/dsp, ברירת מחדל 20+10)
//    ויש בה שורה שלא הגיעה ואין לה החזרה – התראה למי שביקש ולמנהלים "לפתוח מחלוקת". aexrem/{o} – פעם אחת לקנייה (create נכשל אם קיים).

const { HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { FieldValue } = require('firebase-admin/firestore');
const logger = require('firebase-functions/logger');
const { onCall, LEGACY_REGION } = require('./lib/region');
const T = require('./lib/tenant');
const TK = require('./lib/tk-time');
const { inputObject } = require('./lib/roles');
const O = require('./orders')._core;
const X = require('./aex')._core;
const R = require('./aex-req')._core;
const F = require('./lib/aex-fin');
const PS = require('./lib/pos-stock');

const { bad, deny } = O;
const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
const XID_RE = /^[A-Za-z0-9_-]{8,100}$/;
const DEV_RE = /^[A-Za-z0-9_-]{4,80}$/;
const TID_RE = /^aex_[A-Za-z0-9_-]{8,100}$/;
const CL_MS = 10 * 60 * 1000, WEB_MS = 24 * 3600 * 1000, SEEN_MS = 60 * 1000;
const MAN_WHY = ['sup', 'cat', 'req', 'form', 'other'];
const WHY = ['nar', 'dmg', 'wrong', 'miss', 'other'];
const WHY_HE = { nar: 'לא הגיע', dmg: 'הגיע פגום / שבור', wrong: 'לא תואם להזמנה', miss: 'חסר בחבילה', other: 'אחר' };
const RST = ['open', 'sent', 'cr', 'rej'];
const RST_HE = { open: 'נפתחה', sent: 'נשלח חזרה', cr: 'זיכוי התקבל', rej: 'נדחתה' };
const MOVE = { open: ['sent', 'cr', 'rej'], sent: ['cr', 'rej'], rej: ['open'], cr: [] };
const RET_MAX = 60, H_MAX = 30;
const IMG_CH = 700000, IMG_MAX = 8;
const IMG_HEAD = /^data:image\/(jpeg|png|webp);base64,/;
const IMG_CHARS = /^[A-Za-z0-9+/=:;,._-]+$/;

// ---------- עזר טהור ----------
// כמה כבר בהחזרה בשורה (נדחתה – לא נספרת), כמה זוכה וכמה הוצא ממלאי
const retQty = (ret, i, skip) => (ret || []).filter((x) => x.i === i && x.st !== 'rej' && x.k !== skip).reduce((s, x) => s + x.qty, 0);
const crSum = (ret, i) => (ret || []).filter((x) => x.i === i && x.cr).reduce((s, x) => s + x.cr.amt, 0);
const outSum = (ret, i) => (ret || []).filter((x) => x.i === i).reduce((s, x) => s + (x.out || 0), 0);
// כמה נקלט למלאי מהשורה i של הקנייה (שורות הזמנת הרכש ממופות ב-ext.li)
function gotOf(po, i) {
  if (!po || !po.ext || !Array.isArray(po.ext.li)) return { got: 0, j: -1 };
  const j = po.ext.li.indexOf(i);
  const l = j >= 0 && po.lines ? po.lines[j] : null;
  return { got: l && typeof l.got === 'number' ? l.got * (typeof l.f === 'number' && l.f > 0 ? l.f : 1) : 0, j, pid: l ? l.pid : null };
}
const nextSt = (from, to) => (MOVE[from] || []).includes(to);
const openCnt = (ret) => (ret || []).filter((x) => x.st === 'open' || x.st === 'sent').length;

// ---------- 1. aexLed ----------
async function mgrOnly(request) {
  const w = await R.who(request);
  if (!w.mgr || !(w.admin && w.admin.exists)) throw deny('manager-only', 'הפעולה מותרת למנהל בלבד');
  return w;
}
const xOut = (s, dev, t) => {
  const x = s.data();
  return { id: s.id, o: x.o, i: x.i, k: x.k, amt: x.amt, n: x.n, qty: x.qty, cat: x.cat || '', sup: x.sup || null, br: x.br, date: x.date, no: x.no || '', byName: x.byName || '',
    ...(x.rk ? { rk: x.rk } : {}),
    st: x.st, why: x.why || '', relAt: x.relAt || 0, relKind: x.relKind || '', mine: !!dev && x.dev === dev, stale: x.st === 'cl' && !(t - (x.clAt || 0) < CL_MS), at: x.at,
    ...(x.st === 'man' && x.why === 'rel' ? { relMine: !!dev && x.relDev === dev } : {}) };
};
// סבב 2 שלב 4: האם המכשיר שהתחיל לרשום (relDev) בדק את התור אחרי שהשורה עברה לבדיקה (manAt; ברשומה ישנה – relAt)
const relSince = (x) => x.manAt || x.relAt || 0;
const seenOf = (x, devDoc) => !!(x.relDev && devDoc && devDoc.exists && (devDoc.get('at') || 0) > relSince(x));
async function aexLed(request) {
  const w = await mgrOnly(request);
  const input = inputObject(request);
  const op = input.op;
  const db = w.db, t = Date.now();
  const dev = typeof input.dev === 'string' && DEV_RE.test(input.dev) ? input.dev : '';
  const kind = input.k === 'and' || input.k === 'web' ? input.k : '';
  if (op === 'q') {
    O.onlyKeys(input, ['op', 'dev', 'k']);
    const s = await db.collection('aexx').where('st', 'in', ['new', 'cl', 'man']).limit(300).get();
    const rd = [...new Set(s.docs.filter((d) => d.get('st') === 'man' && d.get('why') === 'rel' && DEV_RE.test(String(d.get('relDev') || ''))).map((d) => d.get('relDev')))];
    const DV = new Map(await Promise.all(rd.map(async (k) => [k, await db.doc('aexdev/' + k).get()])));
    const L = s.docs.map((d) => { const o = xOut(d, dev, t); if (o.relMine !== undefined) o.relSeen = seenOf(d.data(), DV.get(d.get('relDev'))); return o; })
      .sort((a, b) => a.at - b.at || String(a.id).localeCompare(String(b.id)));
    return { L, may: kind !== 'web' || L.some((x) => x.st === 'new' && t - x.at >= WEB_MS), now: t };
  }
  if (op === 'seen') { // סבב 2 שלב 4: נשלח רק אחרי שהמכשיר טיפל בהצלחה בכל השורות שלו (fin / nohave)
    O.onlyKeys(input, ['op', 'dev', 'k', 'at']);
    if (!dev || !(isInt(input.at) && input.at <= t && t - input.at <= 3600 * 1000)) throw bad('bad-input', 'ערך לא תקין');
    const dref = db.doc('aexdev/' + dev);
    await db.runTransaction(async (tx) => {
      const d0 = await tx.get(dref), a0 = d0.exists ? d0.get('at') || 0 : 0;
      if (!d0.exists || input.at - a0 >= SEEN_MS) tx.set(dref, { at: input.at, uid: w.uid, kind: kind || '' });
    });
    return { ok: true };
  }
  if (op === 'retry') {
    O.onlyKeys(input, ['op', 'id']);
    if (input.id !== undefined && !(typeof input.id === 'string' && XID_RE.test(input.id))) throw bad('bad-id', 'מזהה לא תקין');
    const docs = input.id ? [await db.doc('aexx/' + input.id).get()] : (await db.collection('aexx').where('st', '==', 'man').limit(300).get()).docs;
    let n = 0;
    for (const d of docs) {
      const ok = await db.runTransaction(async (tx) => {
        const s = await tx.get(d.ref);
        if (!s.exists || s.get('st') !== 'man' || s.get('why') === 'rel') return false; // שוחרר מתפיסה של מכשיר אחר – רק החלטה ידנית (take / mark)
        // שורה בלי כרטיס ספק (לא נבחר, או שהכרטיס הוסר – why 'sup'): הכרטיס מחושב מחדש לפי ההגדרות הנוכחיות. אותה שורה – בלי כפילות
        const x = s.data(), upd = { st: 'new', why: FieldValue.delete(), dev: FieldValue.delete(), retryAt: t };
        let oref = null, lines = null;
        if (!x.sup || x.why === 'sup') {
          const cs = await tx.get(db.doc('aexcfg/main'));
          let sup = F.supFor(X.cfgOf(cs.exists ? cs.data() : null), x.cat);
          if (x.k === 'cr') { // זיכוי – לכרטיס של שורת ההוצאה של אותו מוצר, אם יש לה כרטיס אחר
            const e = await tx.get(db.doc(`aexx/${x.o}_${x.i}`)), es = e.exists ? e.get('sup') : null;
            if (es && es.id && es.id !== (x.sup && x.sup.id)) sup = es;
          }
          if (sup) {
            upd.sup = sup;
            if (x.k === 'exp') { // נשמר גם בשורת הקנייה – זיכוי עתידי יירשם באותו כרטיס
              oref = db.doc('aexo/' + x.o);
              const os = await tx.get(oref);
              if (os.exists && (os.get('lines') || [])[x.i]) lines = os.get('lines').map((l, i) => (i === x.i ? Object.assign({}, l, { sup }) : l));
            }
          }
        }
        tx.update(d.ref, upd);
        if (lines) tx.update(oref, { lines });
        return true;
      });
      if (ok) n++;
    }
    return { ok: true, n };
  }
  if (!['claim', 'fin', 'man', 'take', 'mark', 'nohave'].includes(op)) throw bad('bad-op', 'פעולה לא מוכרת');
  O.onlyKeys(input, ['op', 'id', 'dev', 'k', 'tid', 'why']);
  if (!(typeof input.id === 'string' && XID_RE.test(input.id)) || !dev) throw bad('bad-input', 'ערך לא תקין');
  if (op === 'claim' && !kind) throw bad('bad-input', 'ערך לא תקין');
  const ref = db.doc('aexx/' + input.id);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'הרישום לא נמצא', { reason: 'not-found' });
    const x = s.data(), mine = x.dev === dev, stale = x.st === 'cl' && !(t - (x.clAt || 0) < CL_MS);
    if (op === 'claim') {
      if (x.st === 'ok') return { id: s.id, already: true, mine };
      if (x.st === 'man') return { id: s.id, st: 'man', why: x.why || '' };
      if (x.st === 'cl' && mine) return { id: s.id, claimed: true, again: true, item: xOut(s, dev, t) };
      if (x.st === 'cl' && !stale) return { id: s.id, taken: true };
      if (x.st === 'cl') { // תיקון סבב 1, ליקוי 1: תקוע אצל מכשיר אחר – אולי כבר נרשם שם (S.tx נפרד בכל מכשיר). לא נרשם לבד: עובר להחלטה ידנית
        tx.update(ref, { st: 'man', why: 'rel', relDev: x.dev || '', relAt: x.clAt || 0, relKind: x.kind || '', manAt: t });
        return { id: s.id, st: 'man', why: 'rel' };
      }
      if (kind === 'web' && t - x.at < WEB_MS) return { id: s.id, home: true }; // קודם – הטלפון של המנהל
      tx.update(ref, { st: 'cl', dev, clAt: t, kind });
      return { id: s.id, claimed: true, item: Object.assign(xOut(s, dev, t), { st: 'cl', mine: true, stale: false }) };
    }
    if (op === 'fin') {
      const tid = typeof input.tid === 'string' && TID_RE.test(input.tid) ? input.tid : '';
      if (x.st === 'ok' && mine) return { id: s.id, st: 'ok', again: true };
      // המכשיר ששוחרר חזר ואכן רשם – הסימון שלו נקלט (ההחלטה הידנית כבר לא נחוצה)
      if (x.st === 'man' && x.why === 'rel' && x.relDev === dev && tid) { tx.update(ref, { st: 'ok', okAt: t, tid, dev, why: FieldValue.delete() }); return { id: s.id, st: 'ok', late: true }; }
      if (!(x.st === 'cl' && mine && tid)) throw new HttpsError('failed-precondition', 'הרישום לא נתפס במכשיר הזה', { reason: 'not-mine' });
      tx.update(ref, { st: 'ok', okAt: t, tid });
      return { id: s.id, st: 'ok' };
    }
    // take – מנהל לחץ "רשום" על שורה ב"לא נרשם" (כולל rel – אחרי שבדק שלא נרשמה במכשיר אחר): נתפסת למכשיר הזה, ללא תנאי זמן
    if (op === 'take') {
      if (x.st === 'cl' && mine) return { id: s.id, claimed: true, again: true, item: xOut(s, dev, t) };
      if (x.st !== 'man') return { id: s.id, st: x.st, mine };
      const isRel = x.why === 'rel' && DEV_RE.test(String(x.relDev || ''));
      const relSeen = isRel ? seenOf(x, await tx.get(db.doc('aexdev/' + x.relDev))) : false; // קריאה לפני הכתיבה (כלל הטרנזקציה)
      tx.update(ref, { st: 'cl', dev, clAt: t, kind: kind || 'man', why: FieldValue.delete(), takeBy: w.uid, takeAt: t });
      const item = Object.assign(xOut(s, dev, t), { st: 'cl', mine: true, stale: false, why: '' });
      delete item.relMine;
      return { id: s.id, claimed: true, relSeen, item };
    }
    // nohave – סבב 2 שלב 4: המכשיר שהתחיל לרשום ולא סיים (relDev) בדק ואין אצלו רישום – השורה חוזרת לתור הרגיל (תירשם פעם אחת)
    if (op === 'nohave') {
      if (!(x.st === 'man' && x.why === 'rel' && x.relDev === dev)) return { id: s.id, st: x.st, mine };
      tx.update(ref, { st: 'new', why: FieldValue.delete(), dev: FieldValue.delete(), relBack: { at: t, dev, uid: w.uid } });
      return { id: s.id, st: 'new' };
    }
    // mark – "כבר רשום" (נמצא במכשיר אחר / נרשם ידנית): נסגר בלי רישום במכשיר הזה
    if (op === 'mark') {
      if (x.st === 'ok') return { id: s.id, st: 'ok', again: true };
      if (x.st !== 'man') return { id: s.id, st: x.st, mine };
      tx.update(ref, { st: 'ok', okAt: t, tid: 'mark', markBy: w.uid, why: FieldValue.delete() });
      return { id: s.id, st: 'ok', mark: true };
    }
    // man
    const why = MAN_WHY.includes(input.why) ? input.why : 'other';
    if (x.st === 'new' || (x.st === 'cl' && mine)) { tx.update(ref, { st: 'man', why, manAt: t, dev }); return { id: s.id, st: 'man' }; }
    return { id: s.id, st: x.st, mine };
  });
}

// ---------- 2. aexRet ----------
async function aexRet(request) {
  const w = await R.who(request);
  const input = inputObject(request);
  const op = input.op;
  const db = w.db;
  if (op === 'img' || op === 'imgGet') return retImg(w, input);
  if (op !== 'new' && op !== 'st') throw bad('bad-op', 'פעולה לא מוכרת');
  O.onlyKeys(input, op === 'new' ? ['op', 'o', 'i', 'reqId', 'qty', 'why', 'note'] : ['op', 'o', 'k', 'st', 'amt', 'note']);
  const id = O.reqIdOf({ reqId: input.o });
  const note = O.txt(input.note, 200, 'bad-note', 'הערה');
  let k, i, qty, why, st, amt = null;
  if (op === 'new') {
    k = O.reqIdOf(input);
    if (!isInt(input.i) || input.i < 0) throw bad('bad-line', 'שורה לא תקינה');
    i = input.i;
    if (!isInt(input.qty) || input.qty < 1 || input.qty > 999) throw bad('bad-qty', 'כמות: מספר שלם 1 עד 999');
    qty = input.qty;
    if (!WHY.includes(input.why)) throw bad('bad-why', 'סיבה: לא הגיע / פגום / לא תואם / חסר / אחר');
    why = input.why;
    if (why === 'other' && !note) throw bad('bad-note', 'כתבו מה הבעיה');
  } else {
    k = O.reqIdOf({ reqId: input.k });
    if (!RST.includes(input.st)) throw bad('bad-st', 'מצב: נשלח חזרה / זיכוי התקבל / נדחתה / נפתחה');
    st = input.st;
    if (st === 'cr') { amt = X.agIn(input.amt, 'סכום הזיכוי'); if (amt < 1) throw bad('bad-amount', 'סכום הזיכוי – חובה'); }
    else if (input.amt !== undefined) throw bad('bad-field', 'סכום – רק בזיכוי');
  }
  const oref = db.doc('aexo/' + id), rref = db.doc('aexr/' + id);
  let out, push0 = null;
  await db.runTransaction(async (tx) => {
    push0 = null;
    const os = await tx.get(oref);
    const o = R.mine(w, os);
    const ret = Array.isArray(o.ret) ? o.ret.map((x) => Object.assign({}, x, { h: (x.h || []).slice() })) : [];
    const now = Date.now(), who0 = { at: now, by: w.uid, name: w.name };
    if (op === 'new') {
      const dup = ret.find((x) => x.k === k);
      if (dup) { out = { ok: true, o: id, k, st: dup.st, dup: true }; return; }
      const l = (o.lines || [])[i];
      if (!l) throw bad('bad-line', 'שורה לא תקינה');
      if (ret.length >= RET_MAX) throw bad('too-many', 'יותר מדי החזרות בקנייה הזו');
      const left = l.qty - retQty(ret, i);
      if (qty > left) throw bad('bad-qty', left > 0 ? `אפשר להחזיר עד ${left} יחידות בשורה הזו` : 'כל הכמות בשורה הזו כבר בהחזרה');
      ret.push({ k, i, qty, why, note, st: 'open', by: w.uid, byName: w.name, at: now, upd: now, h: [Object.assign({ st: 'open' }, who0, note ? { note } : {})] });
      tx.update(oref, { ret, upd: now });
      tx.update(rref, { rt: openCnt(ret), upd: now });
      R.logAdd(tx, w, id, 'ret', `החזרה / בעיה: ${String(l.n || 'מוצר').slice(0, 40)} · ${qty} יח' · ${WHY_HE[why]}${note ? ' · ' + note : ''}`);
      if (!w.mgr) push0 = { mgr: true, title: 'אליאקספרס: החזרה / בעיה', body: `${w.name} · ${String(l.n || 'מוצר').slice(0, 40)} · ${WHY_HE[why]}` };
      out = { ok: true, o: id, k, st: 'open' };
      return;
    }
    const j = ret.findIndex((x) => x.k === k);
    if (j < 0) throw new HttpsError('not-found', 'ההחזרה לא נמצאה', { reason: 'not-found' });
    const x = ret[j], l = (o.lines || [])[x.i] || {};
    if (x.st === st) { out = { ok: true, o: id, k, st, dup: true }; return; }
    if (!nextSt(x.st, st)) throw R.badSt(`אי אפשר לעבור מ"${RST_HE[x.st]}" ל"${RST_HE[st]}"`);
    // תיקון סבב 1, ליקוי 2: שינוי מצב (נשלח חזרה – הוצאה ממלאי, זיכוי – כסף ותקרה, נדחתה, פתיחה מחדש) – מנהל בלבד.
    // עובד (מי שביקש) רק מדווח "שלחתי חזרה" / "התקבל זיכוי" – נשמר כבקשה (x.req) שממתינה לאישור מנהל + התראה. שום דבר לא נרשם בספרים או במלאי.
    if (!w.mgr) {
      if (st !== 'sent' && st !== 'cr') throw deny('manager-only', 'עדכון מצב ההחזרה – מנהל בלבד');
      if (st === 'cr' && amt > (l.amt || 0) - crSum(ret, x.i)) throw bad('bad-amount', 'הזיכוי גדול מהסכום ששולם על השורה');
      if (x.req && x.req.st === st && (st !== 'cr' || x.req.amt === amt)) { out = { ok: true, o: id, k, st: x.st, req: st, dup: true }; return; }
      x.req = Object.assign({ st }, who0, st === 'cr' ? { amt } : {}, note ? { note } : {});
      x.upd = now; x.h = x.h.concat([Object.assign({ st: 'req-' + st }, who0, st === 'cr' ? { amt } : {}, note ? { note } : {})]).slice(-H_MAX);
      ret[j] = x;
      tx.update(oref, { ret, upd: now });
      R.logAdd(tx, w, id, 'ret-req', `${String(l.n || 'מוצר').slice(0, 40)}: ${st === 'cr' ? 'דווח שהתקבל זיכוי ' + R.shek(amt) : 'דווח "שלחתי חזרה"'} – ממתין לאישור מנהל${note ? ' · ' + note : ''}`);
      push0 = { mgr: true, title: 'אליאקספרס: לאישור – ' + (st === 'cr' ? 'התקבל זיכוי' : 'נשלח חזרה'), body: `${w.name} · ${String(l.n || 'מוצר').slice(0, 40)}${st === 'cr' ? ' · ' + R.shek(amt) : ''}` };
      out = { ok: true, o: id, k, st: x.st, req: st };
      return;
    }
    if (st === 'open' && x.qty > l.qty - retQty(ret, x.i, x.k)) throw bad('bad-qty', 'הכמות בשורה כבר בהחזרה אחרת');
    // קריאות לפני כתיבות: הזמנת הרכש והמוצר (הוצאה ממלאי בשליחה חזרה)
    let mv = null;
    // nar (לא הגיע) / miss (חסר בחבילה) – היחידות לא הגיעו מעולם, ולכן "נשלח חזרה" לא מוציא אותן מהמלאי
    if (st === 'sent' && o.po && x.why !== 'nar' && x.why !== 'miss') {
      const ps = await tx.get(db.doc('po/' + o.po));
      const g = gotOf(ps.exists ? ps.data() : null, x.i);
      const q = Math.min(x.qty - (x.out || 0), Math.max(0, g.got - outSum(ret, x.i))); // תיקון סבב 1, ליקוי 3: החזרה שנפתחה מחדש לא מוציאה שוב
      if (q > 0 && g.pid) {
        const pr = await tx.get(db.doc('prod/' + g.pid));
        if (pr.exists) mv = { pid: g.pid, q, br: (ps.get('br') || F.NB), name: pr.get('name') || l.n };
      }
    }
    let ms = null, mref = null, cfg = null;
    if (st === 'cr') {
      const max = (l.amt || 0) - crSum(ret, x.i);
      if (amt > max) throw bad('bad-amount', max > 0 ? `הזיכוי גדול מהסכום ששולם על השורה (נשאר ${R.shek(max)})` : 'השורה כבר זוכתה במלואה');
      mref = R.mRef(db, o.by, o.mk || X.monKey(o.at));
      const [m0, cs] = await Promise.all([tx.get(mref), tx.get(db.doc('aexcfg/main'))]);
      ms = m0; cfg = X.cfgOf(cs.exists ? cs.data() : null);
    }
    const h = Object.assign({ st }, who0, note ? { note } : {});
    if (mv) {
      PS.move(tx, db, { pid: mv.pid, br: mv.br, delta: -mv.q, why: 'rtv', by: w.uid, name: mv.name, ref: 'aex:' + id, note: `החזרה לאליאקספרס${o.no ? ' #' + o.no : ''}` });
      x.out = (x.out || 0) + mv.q; h.out = mv.q;
    }
    if (st === 'cr') {
      x.cr = { amt, at: now, by: w.uid, name: w.name }; h.amt = amt;
      tx.set(db.doc(`aexx/${id}_r_${k}`), F.xRow({ o: id, i: x.i, k: 'cr', amt: -amt, n: l.n, qty: x.qty, cat: l.cat, sup: l.sup && l.sup.id ? l.sup : F.supOf(cfg), br: o.br, date: F.ilDay(now), no: o.no, by: o.by, byName: o.byName, rk: k, at: now }));
      tx.set(mref, { sum: Math.max(0, R.sumIn(ms) - amt) }, { merge: true });
    }
    if (x.req) { if (x.req.st === st || st === 'rej') h.ok = x.req.name || ''; delete x.req; } // בקשת העובד טופלה
    x.st = st; x.upd = now; x.h = x.h.concat([h]).slice(-H_MAX);
    ret[j] = x;
    tx.update(oref, { ret, upd: now });
    tx.update(rref, { rt: openCnt(ret), upd: now });
    R.logAdd(tx, w, id, 'ret-' + st, `${String(l.n || 'מוצר').slice(0, 40)}: ${RST_HE[st]}${st === 'cr' ? ' ' + R.shek(amt) : ''}${mv ? ` · יצא מהמלאי ${mv.q}` : ''}${note ? ' · ' + note : ''}`);
    if (o.by !== w.uid) push0 = { to: o.by, title: 'אליאקספרס: עדכון החזרה', body: `${String(l.n || 'מוצר').slice(0, 40)} · ${RST_HE[st]}${st === 'cr' ? ' ' + R.shek(amt) : ''}` };
    out = Object.assign({ ok: true, o: id, k, st }, mv ? { out: mv.q } : {});
  });
  if (push0 && push0.mgr) await R.pushMgrs(w, { id, title: push0.title, body: push0.body });
  else if (push0 && push0.to) await R.push(w, [push0.to], { id, title: push0.title, body: push0.body });
  return out;
}
async function retImg(w, input) {
  const db = w.db;
  if (input.op === 'imgGet') {
    O.onlyKeys(input, ['op', 'o', 'k']);
    const id = O.reqIdOf({ reqId: input.o }), k = O.reqIdOf({ reqId: input.k });
    const o = R.mine(w, await db.doc('aexo/' + id).get());
    const x = (o.ret || []).find((r) => r.k === k);
    const n = x && isInt(x.img) ? x.img : 0;
    if (!n) throw new HttpsError('not-found', 'אין צילום להחזרה הזו', { reason: 'no-img' });
    const ps = await Promise.all([...Array(n).keys()].map((p) => db.doc(`aexo/${id}/rimg/${k}_${p}`).get()));
    return { du: ps.map((p) => (p.exists ? p.get('data') || '' : '')).join('') };
  }
  O.onlyKeys(input, ['op', 'o', 'k', 'part', 'np', 'data']);
  const id = O.reqIdOf({ reqId: input.o }), k = O.reqIdOf({ reqId: input.k });
  const { part, np, data } = input;
  if (!isInt(np) || np < 1 || np > IMG_MAX) throw bad('img-big', `הצילום גדול מדי (עד ${IMG_MAX} חלקים)`);
  if (!isInt(part) || part < 0 || part >= np) throw bad('bad-part', 'חלק לא תקין');
  if (typeof data !== 'string' || !data.length || data.length > IMG_CH) throw bad('img-big', `חלק בצילום: עד ${IMG_CH} תווים`);
  if (!IMG_CHARS.test(data) || (part === 0 && !IMG_HEAD.test(data))) throw bad('bad-img', 'הקובץ אינו תמונה');
  const oref = db.doc('aexo/' + id);
  const o = R.mine(w, await oref.get());
  if (!(o.ret || []).some((r) => r.k === k)) throw new HttpsError('not-found', 'ההחזרה לא נמצאה', { reason: 'not-found' });
  await db.doc(`aexo/${id}/rimg/${k}_${part}`).set({ data });
  if (part === np - 1) {
    await db.runTransaction(async (tx) => {
      const s = await tx.get(oref);
      const ret = (s.get('ret') || []).map((r) => (r.k === k ? Object.assign({}, r, { img: np, h: (r.h || []).concat([{ st: r.st, at: Date.now(), by: w.uid, name: w.name, note: 'צורף צילום' }]).slice(-H_MAX) }) : r));
      tx.update(oref, { ret });
    });
  }
  return { ok: true, part, np };
}

// ---------- 3. aexDue – תזכורת לפתוח מחלוקת ----------
async function dueBiz(db, bizId, now, send) {
  const cs = await db.doc('aexcfg/main').get();
  const cfg = X.cfgOf(cs.exists ? cs.data() : null);
  const cut = now - ((cfg.lead + cfg.dsp) * F.DAY);
  const s = await db.collection('aexo').where('at', '<=', cut).where('at', '>=', now - 180 * F.DAY).limit(300).get();
  let n = 0;
  let mgrs = null;
  for (const d of s.docs) {
    const o = d.data();
    const open = (o.lines || []).map((l, i) => ({ l, i })).filter(({ l, i }) => !(l.sh && l.sh.st === 'arr') && !(o.ret || []).some((x) => x.i === i && x.st !== 'rej'));
    if (!open.length) continue;
    try { await db.doc('aexrem/' + d.id).create({ at: now, n: open.length }); } catch (e) { continue; } // כבר נשלחה תזכורת לקנייה הזו
    if (!mgrs) mgrs = (await db.collection('admins').limit(30).get()).docs.map((x) => x.id);
    const msg = { k: 'aex', id: d.id, title: 'אליאקספרס: חבילה לא הגיעה – לפתוח מחלוקת', body: `${String(open[0].l.n || 'מוצר').slice(0, 40)}${open.length > 1 ? ` ועוד ${open.length - 1}` : ''} · עבר זמן ההגעה. "החזרה / בעיה" ← "לא הגיע"` };
    try { await require('./daily-rep')._core.pushTo(db, [...new Set([o.by, ...mgrs].filter(Boolean))], msg, send ? { send } : {}, bizId); } catch (e) { logger.warn('aexDue: push failed', { bizId, name: e && e.name }); }
    n++;
  }
  return n;
}
async function dueAll(now, send) {
  const o = TK.ymdOf(now);
  if (!TK.tkBiz(o)) return 0; // לא בשישי, שבת וחג
  let n = 0;
  for (const biz of await T.bizzesWith('aex')) {
    try { await T.runInBiz({ prefix: T.bizPrefix(biz), bizId: biz.bizId }, async () => { n += await dueBiz(T.tdb(), biz.bizId, now, send); n += await require('./lib/aex-rem').remBiz(T.tdb(), biz.bizId, now, send); }); } catch (e) { logger.warn('aexDue: biz failed', { bizId: biz.bizId, name: e && e.name, code: e && e.code }); }
  }
  return n;
}

const FNS = { aexLed, aexRet };
const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`aex: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
for (const [k, fn] of Object.entries(FNS)) exports[k] = onCall({}, wrap(k, fn));
exports.aexDue = onSchedule({ region: LEGACY_REGION, schedule: 'every day 10:00', timeZone: TK.TZ, timeoutSeconds: 300, memory: '256MiB' }, async () => { await dueAll(Date.now()); });
// לבדיקות (לא נספר כפונקציה)
Object.defineProperty(exports, '_core', { enumerable: false, value: Object.assign({ retQty, crSum, outSum, gotOf, nextSt, dueBiz, dueAll, WHY, RST, CL_MS, WEB_MS }, FNS) });
