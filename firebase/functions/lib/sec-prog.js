'use strict';
// 13.12.2026: מצב הטיפול של גיטי בבקשה (שאלה בצ'אט / תמונה / מסמך / סרטון), כדי שהאפליקציה תציג מה היא עושה עכשיו,
// ותדע להביא את התשובה גם אם יצאו מהאפליקציה באמצע. כשהמשתמש יצא (bg) – בסיום נשלחת התראה "גיטי סיימה".
//   sec_prog/{uid}: { rid, st: 'run'|'done'|'err', step, t0, upd, bg, seen?, mid?, kind }
// "יצא מהאפליקציה" = האפליקציה הודיעה (bg), או שהיא הפסיקה לשאול על המצב (seen ישן מ-AWAY_MS – אנדרואיד הקפיא אותה ברקע) – שרת בלבד (הכלל הסוגר בחוקים), מסמך אחד למשתמש (הבקשה האחרונה)
// כל כתיבה כאן "best effort": תקלה לא מפילה את התשובה עצמה.
const { logger } = require('firebase-functions');

const AWAY_MS = 12000;
const away = (s, now) => s.get('bg') === true || now - (Number(s.get('seen')) || Number(s.get('t0')) || now) > AWAY_MS;
const RID_RE = /^[A-Za-z0-9_-]{8,40}$/;
const ridOf = (input) => (input && typeof input.rid === 'string' && RID_RE.test(input.rid) ? input.rid : '');

// שם כלי → מה גיטי עושה עכשיו (בלי תוכן, בלי שמות)
const TOOL_L = {
  getMonthSummary: 'בודקת את סיכום החודש', getRecentEntries: 'עוברת על התנועות האחרונות', getOpenInvoices: 'בודקת חשבוניות פתוחות',
  getSupplierBalance: 'בודקת יתרות ספקים', getCashflowForecast: 'מחשבת תחזית תזרים', simulateScenario: 'מחשבת תרחיש', loanCalc: 'מחשבת הלוואה',
  calc: 'מחשבת', getTrends: 'בודקת מגמות', getOrderSuggestions: 'מכינה הצעת הזמנה', getImprovementIdeas: 'מחפשת רעיונות לשיפור',
  getTasks: 'בודקת משימות', getCashClosings: 'בודקת סגירות קופה', getOrders: 'בודקת הזמנות', getPayroll: 'בודקת נתוני שכר',
  getEmployeeActivity: 'בודקת פעילות עובדים', getEmployeeNotes: 'בודקת הערות על עובדים', getSensitiveInfo: 'בודקת מידע שמור',
  getShifts: 'בודקת משמרות', getStaffRequests: 'בודקת בקשות עובדים', getStock: 'בודקת מלאי', getProducts: 'מחפשת מוצרים',
  getPendingQueue: 'בודקת מה ממתין לטיפול', getBusinessFacts: 'בודקת את המידע על העסק', getCalendar: 'בודקת ביומן',
  getGroupMessages: 'קוראת הודעות בקבוצות', getAppHelp: 'בודקת איך עושים את זה באפליקציה',
  searchMail: 'מחפשת במיילים', readMail: 'קוראת מייל', fetchMailLink: 'פותחת קישור מהמייל', draftMailReply: 'מנסחת תשובה למייל',
  proposeMailAction: 'מכינה פעולה על מייל', proposeNewEmail: 'מנסחת מייל', refineMailPlan: 'משפרת את התוכנית למייל', markMailDone: 'מסמנת מייל כטופל',
  routeMailFile: 'מעבירה קובץ מהמייל', webSearch: 'מחפשת באינטרנט', readPage: 'קוראת דף באינטרנט',
  makeDocument: 'מכינה מסמך', makeProductList: 'מכינה רשימת מוצרים', makeShelfLabel: 'מכינה מדבקות מדף', sendWebFile: 'מכינה קובץ לשליחה',
  proposeTask: 'מכינה משימה', proposeCalendarEvent: 'מכינה אירוע ביומן', proposeFact: 'מכינה פרט לשמירה',
  noFeature: 'בודקת מה אפשר לעשות', toNati: 'מעבירה את הבקשה'
};
const toolStep = (name) => TOOL_L[name] || (/^get/.test(String(name)) ? 'אוספת נתונים' : /^make/.test(String(name)) ? 'מכינה קובץ' : 'עובדת על הבקשה');

const NOOP = Object.freeze({ step() {}, async done() { return false; }, async fail() {} });

// tracker(db, uid, rid, { kind, step, push }) – push(tokensDb, uid, rid) לבדיקות
function tracker(db, uid, rid, o) {
  if (!rid || !db || !uid) return NOOP;
  o = o || {};
  const ref = db.doc('sec_prog/' + uid);
  let last = '', chain = Promise.resolve();
  const put = (d) => { chain = chain.then(() => ref.set(Object.assign({ rid, upd: Date.now() }, d), { merge: true })).catch((e) => logger.warn('sec-prog: write failed', { code: e && e.code })); return chain; };
  last = o.step || 'קוראת את הבקשה';
  // מסמך חדש לבקשה הזו (בלי merge – לא משאירים bg / mid מבקשה קודמת)
  chain = ref.set({ rid, st: 'run', step: last, t0: Date.now(), upd: Date.now(), bg: false, kind: String(o.kind || 'chat').slice(0, 10) }).catch((e) => logger.warn('sec-prog: start failed', { code: e && e.code }));
  return {
    step(label) { label = String(label || '').slice(0, 80); if (!label || label === last) return; last = label; put({ step: label }); },
    // מסמן סיום. אם המשתמש יצא מהאפליקציה בזמן הטיפול – שולח התראה. מחזיר true כשנשלחה התראה
    async done(mid, msg) {
      await chain;
      let bg = false;
      try {
        bg = await db.runTransaction(async (tx) => {
          const s = await tx.get(ref);
          if (!s.exists || s.get('rid') !== rid) return false; // בקשה חדשה יותר כבר רצה
          tx.set(ref, { st: 'done', mid: String(mid || ''), upd: Date.now() }, { merge: true });
          return away(s, Date.now());
        });
      } catch (e) { logger.warn('sec-prog: done failed', { code: e && e.code }); return false; }
      if (!bg) return false;
      try { return (await (o.push || pushDone)(db, uid, rid, msg)) > 0; } catch (e) { logger.warn('sec-prog: push failed', { name: e && e.name }); return false; }
    },
    async fail() {
      await chain;
      try {
        const bg = await db.runTransaction(async (tx) => {
          const s = await tx.get(ref);
          if (!s.exists || s.get('rid') !== rid) return false;
          tx.set(ref, { st: 'err', upd: Date.now() }, { merge: true });
          return away(s, Date.now());
        });
        if (bg) await (o.push || pushDone)(db, uid, rid, { title: 'גיטי לא הצליחה לסיים', body: 'היכנסו לשיחה ונסו לשלוח שוב.' });
      } catch (e) { logger.warn('sec-prog: fail failed', { code: e && e.code }); }
    }
  };
}

async function pushDone(db, uid, rid, msg) {
  const RM = require('../secretary-remind')._core;
  const toks = (await RM.tokensOf(db, uid).catch(() => [])).slice(0, 50);
  if (!toks.length) return 0;
  const { getMessaging } = require('firebase-admin/messaging');
  const m = msg || { title: 'גיטי סיימה', body: 'התשובה מחכה לך בשיחה.' };
  const r = await getMessaging().sendEachForMulticast(RM.fcmPayload(toks, { title: m.title, body: m.body }, { data: { k: 'secc', rid }, tag: 'secc_' + rid }));
  const bad = r.responses.map((x, i) => (!x.success && x.error && RM.BAD_TOKEN.includes(x.error.code) ? toks[i] : null)).filter(Boolean);
  if (bad.length) await RM.dropTokens(db, uid, bad).catch(() => {});
  return r.successCount || 0;
}

// הודעת ההתראה: תחילת התשובה, רק כשאין בה מידע רגיש
function doneMsg(reply, sens) {
  const t = String(reply || '').replace(/\s+/g, ' ').trim();
  return { title: 'גיטי סיימה', body: sens || !t ? 'התשובה מחכה לך בשיחה.' : (t.length > 90 ? t.slice(0, 88) + '…' : t) };
}

// secChatProg({ op: 'get'|'bg'|'fg', rid }) – האפליקציה שואלת מה המצב / מודיעה שיצאו או חזרו
async function progOp(db, uid, input) {
  const rid = ridOf(input);
  if (!rid) return { ok: true, st: 'none' };
  const ref = db.doc('sec_prog/' + uid);
  const op = input.op === 'bg' || input.op === 'fg' ? input.op : 'get';
  const s = await db.runTransaction(async (tx) => {
    const x = await tx.get(ref);
    if (x.exists && x.get('rid') === rid && x.get('st') === 'run') tx.set(ref, op === 'get' ? { seen: Date.now() } : { bg: op === 'bg', seen: Date.now() }, { merge: true });
    return x;
  });
  if (!s.exists || s.get('rid') !== rid) return { ok: true, st: 'none' };
  const st = ['run', 'done', 'err'].includes(s.get('st')) ? s.get('st') : 'none';
  return Object.assign({ ok: true, st, step: String(s.get('step') || ''), t0: Number(s.get('t0')) || 0 }, st === 'done' ? { mid: String(s.get('mid') || '') } : {});
}

module.exports = { AWAY_MS, ridOf, tracker, toolStep, doneMsg, progOp, pushDone, TOOL_L, RID_RE };
