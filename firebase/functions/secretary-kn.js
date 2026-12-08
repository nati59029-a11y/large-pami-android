'use strict';
// 7.12.2026 – גיטי: זיכרון משותף, שלב 4 – secAdminKn: "מה גיטי למדה" לנתי (מנהל־על בלבד, החלטות 3 ו-6).
//   אין op של ידע למנהל העסק או לעובד (לא ב-secPrefs ולא ב-STAFF.ops) – רק כאן, ורק superadmins/{uid}.
//   secAdminKn({ bizId, op, pool?, id?, text?, on?, off? }):
//     list                         – המאגר העסקי של bizId + המאגר הכללי (עם src.biz), מצב הדגל kn ומתג החירום. קריאה בלבד
//     edit  { pool, id, text }     – אותם מסננים בדיוק (KN.whyNot); בפריט כללי – גם שמות העסק המקור ושל העסק הנבחר (שלב 1: חובה להעביר names)
//     off | on | del { pool, id }  – ביטול / החזרה / מחיקה (מחיקה מוסיפה את הטביעה ל-tomb – לא נלמד שוב)
//     flag  { on }                 – הדגל kn של העסק (sec_cfg/main). כל הדלקה כותבת גם knAt = עכשיו (שלב 2: בלי knAt הלמידה לא פועלת;
//                                    לומדים רק מרגע ההדלקה – החלטה 7). הדלקה כשכבר דלוק – בלי שינוי (לא מזיזים את knAt)
//     stop  { off }                – מתג החירום של המאגר הכללי (sec_gk/main.off, בשורש האמיתי) – לכל העסקים
//   8.12.2026 (דף אכיל, שלב ד' חלק ב' – "מה גיטי למדה" מהנציגים): list { aud? } – 'cust' רק פריטי לקוחות (aud:'cust', מהמענה של נציג בחלון "לטיפול"),
//     'staff' – בלי פריטי לקוחות; בכל פריט לקוחות מופיע aud:'cust', וב-kn גם cust / custMax (מספר הפריטים והתקרה). העסק – bizId, כמו בשאר הפעולות.
//     עריכה של פריט לקוחות: הנוסח חייב להישאר "ש: … ת: …", והמסנן של פריט לקוחות (lib/edb-kn.js – בלי טלפון, קישור, סכומים, מספרים; שמות וכתובות מותרים).
//     auto { pool:'kn', id, on } – פריט לקוחות: on true "עונה לבד" (ok:true), false "מבקש אישור" (ok:false).
//   כל פעולה נרשמת ב-b/{bizId}/audit (act 'secAdminKn') – op, מאגר ומזהה בלבד, בלי הטקסט.
//   חוזה הנתונים – lib/sec-agent-kn.js (לא משתנה כאן). הפעולות כותבות רק items/tomb (KN.op), kn/knAt ב-sec_cfg/main, ו-off ב-sec_gk/main.
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('firebase-admin/firestore');
const logger = require('firebase-functions/logger');
const { onCall } = require('./lib/region');
const T = require('./lib/tenant');
const { requireStaff, inputObject } = require('./lib/roles');
const KN = require('./lib/sec-agent-kn');
const KL = require('./lib/sec-agent-kn-learn');
const EK = require('./lib/edb-kn');
const { bad, deny, pre, wrap } = require('./secretary')._core;

const OPS = ['list', 'edit', 'off', 'on', 'del', 'flag', 'stop', 'auto']; // auto { pool:'kn', id, on } – פריט לקוחות: "עונה לבד" / "מבקש אישור" (8.12.2026)
// סיבת דחייה של המסננים → הודעה לנתי
const WHY = {
  empty: 'הטקסט ריק', long: 'הטקסט ארוך מדי (עד ' + KN.TEXT_MAX + ' תווים)', ctrl: 'יש בטקסט תווים לא תקינים',
  phone: 'יש בטקסט טלפון, תעודת זהות, כרטיס או מספר חשבון', bank: 'יש בטקסט פרטי בנק', pass: 'יש בטקסט סיסמה או קוד',
  link: 'יש בטקסט קישור', inject: 'הטקסט נראה כמו הוראה לגיטי', claim: 'הטקסט נראה כמו טענה על אישור או הרשאה',
  pay: 'הטקסט עוסק בתשלום או בהעברת כסף', secret: 'יש בטקסט מספר ארוך או מידע סודי',
  num: 'בידע כללי אסור מספרים', money: 'בידע כללי אסורים סכומים', name: 'בידע כללי אסורים שמות של עסק, עובד, לקוח או ספק',
};

async function superIn(request) {
  const who = await requireStaff(request);
  if (!who.superadmin) throw deny('not-superadmin', 'הפעולה מותרת למנהל המערכת בלבד');
  return who;
}

// שמות העסק (שם, סניפים, אנשים, ספקים, לקוחות – KL.namesOf) – בתוך העסק הנתון. מחזיר [nameIdx...]
async function namesIn(bizId) {
  const s = T.scope();
  if (s && s.bizId === bizId && s.prefix !== undefined) return (await KL.namesOf(T.tdb(), {})).all;
  const biz = await T.loadBiz(bizId);
  if (!biz) return [];
  return T.runInBiz({ bizId, prefix: T.bizPrefix(biz), biz }, async () => (await KL.namesOf(T.tdb(), {})).all);
}

function knErr(e) {
  if (!e || !e.code || e instanceof HttpsError) return e;
  if (e.code === 'not-found') return new HttpsError('not-found', 'הפריט לא נמצא (אולי כבר נמחק). רעננו את הרשימה.', { reason: 'not-found' });
  if (e.code === 'dup') return new HttpsError('already-exists', 'יש כבר פריט עם אותו נוסח', { reason: 'dup' });
  if (e.code === 'rejected') return bad('rejected', 'העריכה נדחתה: ' + (WHY[e.why] || 'הטקסט לא עבר את המסננים'));
  if (/^bad-/.test(e.code)) return bad(e.code, 'בקשה לא תקינה');
  return e;
}

async function secAdminKn(request) {
  const input = inputObject(request);
  const who = await superIn(request);
  const op = input.op;
  if (!OPS.includes(op)) throw bad('bad-op', 'פעולה לא מוכרת');
  const db = T.tdb(), root = getFirestore(), now = Date.now();
  // סבב 1 (הערה 1): כשל ברישום אחרי פעולה שכבר בוצעה לא הופך אותה לשגיאה אצל נתי – רק נרשם ביומן השרת
  const audit = (note) => root.collection(`b/${who.bizId}/audit`).doc().set({ by: who.uid, t: now, act: 'secAdminKn', note: String(note).slice(0, 200) })
    .catch((e) => logger.warn('secAdminKn: audit failed', { code: e && e.code }));

  if (op === 'list') {
    const aud = input.aud === 'cust' || input.aud === 'staff' ? { aud: input.aud } : {}; // סינון פריטי הלקוחות (דף אכיל)
    const [cs, kn, gk] = await Promise.all([db.doc('sec_cfg/main').get(), KN.op(db, 'kn', Object.assign({ op: 'list' }, aud)), KN.op(root, 'gk', { op: 'list' })]);
    const d = cs.exists ? cs.data() || {} : {};
    const f = KL.knOf(d);
    await audit('list');
    return { ok: true, bizId: who.bizId, flag: { on: f.on, at: f.at || null, cfg: cs.exists }, kn, gk };
  }

  if (op === 'flag') {
    if (typeof input.on !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    const ref = db.doc('sec_cfg/main');
    const r = await root.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists) { if (input.on) throw pre('no-cfg', 'קודם צריך להגדיר את המזכירה בעסק הזה'); return { on: false, at: null, same: true }; }
      const cur = KL.knOf(s.data());
      if (cur.on === input.on && (!input.on || cur.at)) return { on: cur.on, at: cur.at || null, same: true }; // כבר במצב הזה – לא מזיזים את knAt
      const upd = input.on ? { kn: true, knAt: now } : { kn: false }; // כל הדלקה – knAt (החלטה 7)
      tx.update(ref, Object.assign(upd, { upd: now, updBy: who.uid }));
      return { on: input.on, at: input.on ? now : cur.at || null };
    });
    await audit('flag=' + (input.on ? 'on' : 'off') + (r.same ? ',same' : ''));
    return { ok: true, flag: { on: r.on, at: r.at, cfg: true } };
  }

  if (op === 'stop') {
    if (typeof input.off !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    await KN.refOf(root, 'gk').set({ v: 1, off: input.off }, { merge: true });
    await audit('gk.off=' + (input.off ? 'on' : 'off'));
    return { ok: true, off: input.off };
  }

  // edit / off / on / del
  const pool = input.pool;
  if (!KN.POOLS.includes(pool)) throw bad('bad-pool', 'מאגר לא תקין');
  if (typeof input.id !== 'string' || !KN.ID_RE.test(input.id)) throw bad('bad-id', 'מזהה פריט לא תקין');
  const pdb = pool === 'gk' ? root : db;
  const o = { now };
  if (op === 'edit') {
    if (typeof input.text !== 'string') throw bad('bad-input', 'טקסט לא תקין');
    if (pool === 'gk') {
      // שלב 1 (הערה לשלב 4): פריט כללי נבדק מול שמות העסק המקור (src.biz) ושל העסק הנבחר – כל האינדקסים, בלי חיתוך
      const s = await KN.refOf(root, 'gk').get();
      const it = KN.itemsOf(s.exists ? s.data() : null, 'gk').find((i) => i.id === input.id);
      if (!it) throw knErr({ code: 'not-found' });
      const ids = [...new Set([it.src && it.src.biz, who.bizId].filter((b) => typeof b === 'string' && T.BIZ_RE.test(b)))];
      const all = [].concat(...(await Promise.all(ids.map(namesIn))));
      if (all.some((x) => KN.nameIn(input.text, x))) { await audit('edit:gk:' + input.id + ':rejected=name'); throw knErr({ code: 'rejected', why: 'name' }); }
      o.names = all[0] || [];
    } else {
      // פריט לקוחות (aud:'cust'): הנוסח "ש: … ת: …" נשמר, ושמות העסק / העובדים / הלקוחות / הספקים חסומים (המסנן המחמיר – KN.applyOp, scope 'cust').
      // החלטה מכוונת של בעל העסק (8.12.2026): כאן **אין** בדיקת פרטיות עם AI (כמו בשמירה של נציג – knPriv ב-edb-mail.js) – מנהל-על נחשב אמין.
      //   רק הביטויים הקבועים. לא להוסיף בדיקת AI בלי החלטה חדשה
      const s = await KN.refOf(db, 'kn').get();
      const it = KN.itemsOf(s.exists ? s.data() : null, 'kn').find((i) => i.id === input.id);
      if (it && it.aud === 'cust') {
        const qa = EK.qaOf(input.text.replace(/\s+/g, ' ').trim());
        const c = qa ? EK.check(qa.q, qa.a, await namesIn(who.bizId)) : { why: 'fmt' };
        if (c.why) { await audit('edit:kn:' + input.id + ':rejected=' + c.why); throw bad('rejected', 'העריכה נדחתה: ' + (EK.WHY[c.why] || 'הטקסט לא עבר את המסננים')); }
      }
    }
  }
  let out;
  if (op === 'auto' && (pool !== 'kn' || typeof input.on !== 'boolean')) throw bad('bad-input', 'בקשה לא תקינה');
  try { out = await KN.op(pdb, pool, { op, id: input.id, text: input.text, on: input.on }, o); } catch (e) {
    if (e && e.code === 'rejected') await audit(op + ':' + pool + ':' + input.id + ':rejected=' + String(e.why || ''));
    throw knErr(e);
  }
  await audit(op + ':' + pool + ':' + input.id);
  if (op === 'edit' && out && out.edited) { // סבב 1 (הערה 4): הנוסח כפי שנשמר (אחרי הניקוי בשרת) – המסך מציג אותו
    const s = await KN.refOf(pdb, pool).get();
    const it = KN.itemsOf(s.exists ? s.data() : null, pool).find((i) => i.id === input.id);
    if (it) out.text = it.text;
  }
  return Object.assign({ ok: true, pool }, out);
}

exports.secAdminKn = onCall(wrap('secAdminKn', secAdminKn));
Object.defineProperty(exports, '_core', { enumerable: false, value: { secAdminKn, WHY, OPS } });
