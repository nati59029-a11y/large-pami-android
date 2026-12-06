'use strict';
// 3.12.2026 – גיטי כסוכנת כללית, שלב 7: פעולות באפליקציה דרך כרטיס. הכול רק כשהדגל agent דלוק למשתמש (AG.agentOn).
// עיקרון: המודל רק מציע. השרת מאמת (רשימה סגורה, סכמה סגורה, הרשאה), ויוצא כרטיס בלבד (k:'act'). בעל העסק פותח במכשיר את הטופס הקיים
//   של האפליקציה, ממולא, ושומר בכפתור השמירה הקיים – אותו מסלול כמו ידנית. הקובץ הזה לא כותב שום נתון עסקי (בדיקה סטטית).
// 1. ACTIONS – רשימה סגורה (Object.freeze עמוק). אותה הגדרה בדיוק בקובץ המסך app-source/www/sec-agent-act.js (בדיקת תאומים).
//    כל פריט: { id, label, need (מפתח מ-roles.PERM_KEYS – ההרשאה שהטופס עצמו בודק), fields, money, permType? (מפתח מ-sec-perm TYPES), screen, feat? }.
//    שדות: t – 'agorot' (המודל שולח ₪ עם עד 2 ספרות אחרי הנקודה; נשמר כשלם באגורות) | 'date' (YYYY-MM-DD) | 'str' | 'enum' | 'ref' (שם של ישות קיימת –
//    הטופס במכשיר בוחר; אף פעם לא נוצרת ישות חדשה בדרך עקיפה). req, max (אורך / סכום באגורות), min, vals, neg (שדה שבלעדיו סכום שלילי אסור).
// 2. proposeAppAction({ action, fields }) – הבדיקות, בסדר: הדגל → action ברשימה → כל שדה בסכמה (שדה לא מוכר דוחה) → סוג וטווח → hasPerm
//    (קריאה טרייה של admins/{uid}; כולל SA_ONLY) → PERM.decide ≠ 'deny' → "עצור הכל". כל כשל: { error: 'not-available' | 'bad-field' | 'no-perm' }, בלי כרטיס.
//    "לבד" (החלטה 17): רק exp / inc, רק כשהמנהל הגדיר "לבד" לסוג fin, הסכום ידוע ועד התקרה (השוואה באגורות שלמות), ו"עצור הכל" כבוי – אז הכרטיס
//    מסומן auto:true. גם אז השרת לא כותב: המכשיר מבקש תפיסה (op actAuto – בדיקה טרייה בטרנזקציה) ורושם דרך הטופס הקיים, כמו במסלול "חשבונית ספק לבד"
//    (secretary-inv.js – השרת מחליט, המכשיר רושם; הוצאות והכנסות של מנהל נשמרות במכשיר ולא באוסף בענן). אחרי תוכן צד שלישי / מידע רגיש –
//    הכלי לא מוצע ונדחה (BLOCK3, secretary.js), ולכן אין שם "לבד".
// 3. ops ב-secPrefs (שורת ניתוב אחת ב-secretary.js), תמיד על who.uid ועל ההודעה שלו בלבד (sec_chat/{uid}/m/{mid}):
//    actAuto – תפיסה לרישום "לבד" (טרנזקציה: הכרטיס auto, לא נתפס, הדגל, ההרשאה וה"עצור הכל" טריים). actDone – אחרי שמירה מוצלחת בטופס: הכרטיס מסומן
//    "בוצע" (ast:'ok') בטרנזקציה; כבר מסומן → { already: true }. "בטל" במכשיר לא שולח כלום.
// 4. שלב 7ב (3.12.2026, החלטה 21 – "לבד" עובד כל הזמן, גם כשהאפליקציה סגורה): כשההחלטה היא "לבד", הרישום נשמר מיד בשרת בתור מוגן sec_actq/{מזהה הכרטיס}
//    (שרת בלבד – הכלל הסוגר בחוקים; מגובה ב-SEC_COLLS ומועתק ב-migrate.js). הכתיבה נעשית יחד עם שמירת התשובה (secretary.js – אותו batch, create),
//    כך שתור שנכשל לא משאיר רישום בלי תשובה, ואין רישום כפול כשבעל העסק שולח שוב. הכרטיס מסומן q:true (ולא auto – מכשיר ישן לא מפעיל את המסלול של שלב 7).
//    המכשיר קולט לבד ל-S.tx (www/sec-agent-act.js): actQ (הרשימה של המשתמש) → actClaim (תפיסה אטומית למכשיר אחד) → רישום במבנה של רישום ידני (readTx)
//    במזהה הקבוע → actFin. חסר פרט במכשיר → actMan (הכרטיס עובר להשלמה ידנית). "בטל רישום" → actCancel: לא נקלט – מבוטל בשרת; נקלט – פתיחת הרשומה במכשיר.
//    sec_actq/{id} { v, uid, a:'exp'|'inc', f (סכומים באגורות), st:'new'|'cl'|'ok'|'man'|'can'|'ext', t, mid, dev, clAt, okAt, tid, why, purgeAt }
const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const T = require('./tenant');
const { hasPerm, PERM_KEYS } = require('./roles');
const PERM = require('./sec-perm');

// ---------- הרשימה הסגורה ----------
function deepFreeze(o) { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) deepFreeze(o[k]); } return o; }
const AG_MAX = 50000000; // ₪500,000 באגורות – גבול עליון סביר להוצאה / הכנסה אחת (הנחה; הטופס עצמו לא מגביל)
const PRICE_MAX = 10000000; // ₪100,000 – מחיר מכירה של מוצר
const STR = (max, req) => (req ? { t: 'str', max, req: true } : { t: 'str', max });
const REF = (max, req) => (req ? { t: 'ref', max, req: true } : { t: 'ref', max });
const PAY = ['cash', 'credit', 'transfer', 'check'];
// מסכים שאפשר לפתוח (open). need – אותו מפתח שהמסך עצמו בודק (orders-cust.js / orders-staff.js: bzF('orders') && wp('ord'))
const SCREENS = deepFreeze({
  ox: { label: 'רשימת ההזמנות', need: 'ord', feat: 'orders', fields: {} },
  oxStock: { label: 'מלאי', need: 'ord', feat: 'orders', fields: {} },
  ocList: { label: 'לקוחות', need: 'ord', feat: 'orders', fields: {} },
});
const ACTIONS = deepFreeze({
  exp: { id: 'exp', label: 'רישום הוצאה', need: 'expW', permType: 'fin', money: true, screen: 'add:exp',
    fields: { amt: { t: 'agorot', req: true, min: -AG_MAX, max: AG_MAX, neg: 'sup', nz: true }, date: { t: 'date' }, sup: REF(60), cat: REF(60), inv: STR(30), desc: STR(80), note: STR(200), pay: { t: 'enum', vals: PAY } } },
  inc: { id: 'inc', label: 'רישום הכנסה', need: 'incW', permType: 'fin', money: true, screen: 'add:inc',
    fields: { amt: { t: 'agorot', req: true, min: 1, max: AG_MAX }, date: { t: 'date' }, cat: REF(60), sub: REF(60), desc: STR(80), note: STR(200) } },
  sup: { id: 'sup', label: 'ספק חדש', need: 'sup', money: false, screen: 'add:sub',
    fields: { name: STR(60, true), cat: REF(60) } },
  cust: { id: 'cust', label: 'לקוח חדש', need: 'ord', money: false, screen: 'ocNew', feat: 'orders',
    fields: { fn: STR(30), ln: STR(30), phone: STR(20, true), mail: STR(80), st: STR(80), city: STR(40) } },
  ordC: { id: 'ordC', label: 'הזמנת לקוח', need: 'ord', money: false, screen: 'oxNew', feat: 'orders',
    fields: { fn: STR(30), ln: STR(30), phone: STR(20), q: STR(60), note: STR(200) } },
  ordS: { id: 'ordS', label: 'הזמנה מספק', need: 'sup', permType: 'ord', money: true, screen: 'trOrd',
    fields: { sup: REF(60, true) } },
  prc: { id: 'prc', label: 'עדכון מחיר מוצר', need: 'prc', money: true, screen: 'oxEditP', feat: 'orders',
    fields: { prod: REF(60, true), price: { t: 'agorot', req: true, min: 0, max: PRICE_MAX } } },
  open: { id: 'open', label: 'פתיחת מסך', need: null, money: false, screen: 'open',
    fields: { scr: { t: 'enum', req: true, vals: Object.keys(SCREENS) } } },
});
const IDS = Object.keys(ACTIONS);
const AUTO_IDS = Object.freeze(['exp', 'inc']); // החלטה 17: "לבד" רק להוצאות ולהכנסות
// אחרי תוכן של צד שלישי (MEM.THIRD / thirdIn) או מידע רגיש – הכלים האלה לא מוצעים ונדחים (secretary.js)
const BLOCK3 = Object.freeze(['proposeMemory', 'proposeAppAction']);
const CARDS_MAX = 3;
const MID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const CID_RE = /^ac[0-9a-f]{16}$/;
const TID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const DEV_RE = /^[A-Za-z0-9_-]{6,64}$/; // מזהה המכשיר (lp-secdev ב-secretary.js)
const AUTO_MS = 10 * 60000;
// 7ב: התור בענן
const QCOLL = 'sec_actq';
const QMAX = 20; // רישומי "לבד" שעוד לא נקלטו, למשתמש – מעבר לזה כרטיס רגיל (הגנה מלולאה)
const QKEEP = 30 * 864e5; // רשומה שהסתיימה (נקלטה / בוטלה / הושלמה ידנית) נמחקת מהתור אחרי 30 יום
const QPEND = 100; // actQ: עד 100 רישומים פתוחים לכל מצב (new / man / cl) – שאילתה נפרדת לכל מצב, כך שרישומים גמורים לא דוחקים אותם (תיקון סבב 1, ליקוי 3)
const QIDS = 40; // actQ: עד 40 מזהים של כרטיסים בשיחה שהמכשיר מבקש את המצב שלהם
const QREL = 24 * 3600e3; // תיקון סבב 1, ליקוי 5: תפיסה של מכשיר אחר שלא הושלמה תוך 24 שעות (כמו sec_inv) – "תקוע": משתחרר להשלמה ידנית / לביטול
const QHOME = 30 * 864e5; // תיקון סבב 1, ליקוי 6: מחשב / דפדפן לא קולט אם לאותו מנהל יש אפליקציית Android שבדקה את התור ב-30 הימים האחרונים
const QHOME_W = 12 * 3600e3; // סימון "Android פעיל" נכתב לכל היותר פעם ב-12 שעות
const QPRE = Object.freeze(['actQ', 'actClaim', 'actFin', 'actMan']); // תיקון סבב 1, ליקוי 1: לפני מונה השינויים של secPrefs (כמו jobList / memList)
const LEGACY_NOTE = 'הכרטיס יירשם באפליקציה לפי ההרשאה "לבד" (עד התקרה). אל תכתבי שנרשם – האפליקציה תציג.';
const QOPS = Object.freeze(['actQ', 'actClaim', 'actFin', 'actMan', 'actCancel']);
const QWHY = Object.freeze(['sup', 'cat', 'req', 'form', 'dup', 'aw', 'br', 'act', 'credit', 'rel', 'other']);
const KIND = (v) => (v === 'and' ? 'and' : v === 'web' ? 'web' : ''); // and – אפליקציית Android; web – מחשב / דפדפן
const metaRef = (db, uid) => db.doc(QCOLL + '/m_' + uid); // סימון "Android פעיל" של המנהל (בלי uid / st – לא נכנס לשאילתות התור)
// פרט הכרחי שהשרת יכול לבדוק: הוצאה – ספק או קטגוריה; הכנסה – קטגוריה. השאר (מספר חשבונית לספק, סניף, כפילות) נבדק במכשיר מול הטופס הקיים
const reqOk = (def, f) => (def.id === 'exp' ? !!(f.sup || f.cat) : def.id === 'inc' ? !!f.cat : false);
const CTRL = /[\u0000-\u001f\u007f‪-‮⁦-⁩]/g;
const clean = (v, n) => (typeof v === 'string' ? v.replace(CTRL, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
const TZ = 'Asia/Jerusalem';
const dayOf = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ });

// ₪ (מספר או מחרוזת, עד 2 ספרות אחרי הנקודה) → אגורות שלמות. null = לא תקין. בלי חישוב צף בתוצאה (0.1+0.2 → 30)
function toAgorot(v) {
  // תיקון סבב 1: מספר – סבולת קבועה (מיליונית אגורה) ולא יחסית: 12345.678 / 10000.005 נדחים ולא מעוגלים, 0.1+0.2 → 30.
  // מחרוזת – פסיק רק כמפריד אלפים (1,200.05); "1,20" / "1,2,3" וכל צורה אחרת – נדחים
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || Math.abs(v) > 1e12) return null;
    const x = v * 100, r = Math.round(x);
    if (Math.abs(x - r) > 1e-6) return null;
    return Number.isSafeInteger(r) ? (Object.is(r, -0) ? 0 : r) : null;
  }
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s/g, '').replace(/₪/g, '').replace(/ש["״']?ח$/, '');
  const m = /^(-?)(\d{1,3}(?:,\d{3})+|\d{1,12})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const w = m[2].replace(/,/g, '');
  if (w.length > 12) return null;
  const r = Number(w) * 100 + Number(((m[3] || '') + '00').slice(0, 2));
  if (!Number.isSafeInteger(r)) return null;
  return m[1] && r ? -r : r;
}
// אגורות → "120" / "120.50" / "-35.10" (מחרוזת, בלי צף) – לתצוגה ולשדה בטופס
function agStr(ag) {
  if (!Number.isSafeInteger(ag)) return '';
  const a = Math.abs(ag), w = Math.floor(a / 100), c = a % 100;
  return (ag < 0 ? '-' : '') + w + (c ? '.' + String(c).padStart(2, '0') : '');
}
const ils = (ag) => '₪' + agStr(ag);
function realDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T12:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
// טווח סביר: עד שנה אחורה ועד 90 יום קדימה (לפי שעון ישראל)
function dateOk(s, now) {
  if (!realDate(s)) return false;
  const t = Date.parse(s + 'T12:00:00Z'), d0 = Date.parse(dayOf(now) + 'T12:00:00Z');
  return t >= d0 - 366 * 864e5 && t <= d0 + 90 * 864e5;
}

// אימות השדות לפי הסכמה. { f } – השדות הנקיים; { bad: 'שם-השדה', why } – נדחה
function checkFields(def, raw, now) {
  const x = raw === undefined || raw === null ? {} : raw;
  if (typeof x !== 'object' || Array.isArray(x)) return { bad: 'fields', why: 'not-object' };
  for (const k of Object.keys(x)) if (!Object.prototype.hasOwnProperty.call(def.fields, k)) return { bad: k, why: 'unknown' };
  const f = {};
  for (const [k, s] of Object.entries(def.fields)) {
    const v = x[k];
    if (v === undefined || v === null || v === '') { if (s.req) return { bad: k, why: 'missing' }; continue; }
    if (s.t === 'agorot') {
      const ag = toAgorot(v);
      if (ag === null || !Number.isSafeInteger(ag)) return { bad: k, why: 'not-amount' };
      if (ag < s.min || ag > s.max || (s.nz && ag === 0)) return { bad: k, why: s.nz && ag === 0 ? 'zero' : 'range' };
      f[k] = ag;
    } else if (s.t === 'date') {
      if (!dateOk(v, now)) return { bad: k, why: 'date' };
      f[k] = v;
    } else if (s.t === 'enum') {
      if (typeof v !== 'string' || !s.vals.includes(v)) return { bad: k, why: 'enum' };
      f[k] = v;
    } else { // str / ref – מחרוזת חתוכה באורך, בלי תווי בקרה ובלי < >
      if (typeof v !== 'string' && typeof v !== 'number') return { bad: k, why: 'type' };
      const c = clean(String(v), s.max).replace(/[<>]/g, ' ').trim();
      if (!c) { if (s.req) return { bad: k, why: 'missing' }; continue; }
      f[k] = c;
    }
  }
  for (const [k, s] of Object.entries(def.fields)) if (s.t === 'agorot' && s.neg && f[k] < 0 && !f[s.neg]) return { bad: k, why: 'negative' }; // זיכוי – רק בחשבונית ספק
  return { f };
}

// שדות של כרטיס שמור (סכומים באגורות שלמות) – אותה בדיקה בדיוק, דרך המחרוזת של הסכום (בלי צף)
function checkStored(def, f, now) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return { bad: 'fields', why: 'not-object' };
  const raw = {};
  for (const [k, v] of Object.entries(f)) {
    const s0 = def.fields[k];
    if (s0 && s0.t === 'agorot') { if (!Number.isSafeInteger(v)) return { bad: k, why: 'not-amount' }; raw[k] = agStr(v); } else raw[k] = v;
  }
  return checkFields(def, raw, now);
}

// ההרשאה לפעולה: need של הפריט (ב-open – של המסך)
const needOf = (def, f) => (def.id === 'open' ? (SCREENS[f.scr] || {}).need : def.need);
const featOf = (def, f) => (def.id === 'open' ? (SCREENS[f.scr] || {}).feat : def.feat);

// ---------- "לבד" – רק exp/inc, רק בהגדרה מפורשת, ועד התקרה (באגורות שלמות) ----------
// rec – הרשומה הטרייה של המנהל (PERM.readRec / recFrom); stop – "עצור הכל" פעיל. מחזיר { d, why } של PERM.decide, אחרי בדיקת התקרה באגורות
function autoOf(def, f, rec, stop) {
  if (!def || !AUTO_IDS.includes(def.id) || def.permType !== 'fin' || def.money !== true) return { d: 'approve', why: 'pmApr' };
  const ag = f && f.amt;
  if (!Number.isSafeInteger(ag)) return { d: 'approve', why: 'pmCap' };
  const pd = PERM.decide(rec, 'fin', { amount: ag / 100, stop: !!stop });
  if (pd.d !== 'auto') return pd;
  const p = PERM.permOf(rec).fin;
  if (!p || p.m !== 'auto' || !(typeof p.cap === 'number' && Number.isFinite(p.cap)) || Math.abs(ag) > Math.round(p.cap * 100)) return { d: 'approve', why: 'pmCap' };
  return { d: 'auto', why: '' };
}
const stopOn = (ws) => !!(ws && ws.exists && ws.get('stop') && ws.get('stop').on === true);

// ---------- הכלי (ממשק אחיד) ----------
const S = (props, req) => ({ type: 'object', properties: props, required: req || [] });
const s = (d) => ({ type: 'string', description: d });
const FIELD_DECL = {
  amt: { type: 'number', description: 'סכום בשקלים (למשל 120 או 120.5). בהוצאה: מינוס רק בחשבונית זיכוי מספק' },
  date: s('תאריך YYYY-MM-DD (ריק = היום)'), sup: s('שם הספק כפי שבעל העסק אמר (ספק קיים – הטופס בוחר; לא יוצרים ספק חדש)'),
  cat: s('שם הקטגוריה (לא חובה)'), sub: s('תת-קטגוריה / מקור ההכנסה (לא חובה)'), inv: s('מספר חשבונית (לא חובה)'), desc: s('תיאור קצר'),
  note: s('הערה (לא חובה)'), pay: { type: 'string', enum: PAY, description: 'אמצעי תשלום: cash מזומן, credit אשראי, transfer העברה, check צ\'ק' },
  name: s('שם הספק החדש'), fn: s('שם פרטי'), ln: s('שם משפחה'), phone: s('טלפון'), mail: s('מייל'), st: s('רחוב ומספר'), city: s('עיר'),
  q: s('שם מוצר לחיפוש בהזמנה (לא חובה)'), prod: s('שם המוצר הקיים'), price: { type: 'number', description: 'מחיר מכירה חדש בשקלים' },
  scr: { type: 'string', enum: Object.keys(SCREENS), description: 'המסך: ' + Object.entries(SCREENS).map(([k, v]) => k + ' ' + v.label).join(', ') },
};
const ACT_DESC = IDS.map((k) => k + ' – ' + ACTIONS[k].label + ' (' + Object.keys(ACTIONS[k].fields).join(', ') + ')').join('; ');
const DECL = {
  proposeAppAction: {
    description: 'להכין לבעל העסק פעולה באפליקציה מתוך רשימה סגורה. לא מבצע: נוצר כרטיס, ובעל העסק פותח את הטופס הקיים ממולא ושומר בעצמו. '
      + 'פעולות: ' + ACT_DESC + '. "הזמנה" – ordC (הזמנת לקוח) או ordS (הזמנה מספק); כשלא ברור איזו – שאלי, אל תנחשי. '
      + 'פעולה שאינה ברשימה – noFeature. שדות רק מהרשימה של אותה פעולה, ורק מה שבעל העסק אמר – לא להמציא סכום, תאריך או שם.',
    parameters: S({ action: { type: 'string', enum: IDS, description: 'הפעולה' }, fields: { type: 'object', properties: FIELD_DECL, description: 'השדות של הפעולה' } }, ['action']),
  },
};
const NAMES = Object.keys(DECL);
const SCREEN = { proposeAppAction: '' };
const LABEL = { proposeAppAction: (a) => 'הצעת פעולה' + (a && ACTIONS[a.action] ? ': ' + ACTIONS[a.action].label : '') + ' (ממתינה לאישור)' };
const WHERE = { proposeAppAction: 'הצעה' };
const PROMPT = '18. פעולות באפליקציה: כשבעל העסק מבקש לרשום הוצאה או הכנסה, לפתוח ספק או לקוח, להכין הזמנה, לעדכן מחיר מוצר או לפתוח מסך – proposeAppAction. '
  + 'זו הצעה בלבד: בעל העסק פותח את הטופס ושומר בעצמו, אז אל תכתבי "רשמתי", "שמרתי" או "עדכנתי". רק אם הכלי חזר עם recorded – כתבי "נרשם" (לפי ההרשאה "לבד"; אפשר לבטל בכרטיס). אם חזר עם auto – כתבי "הכנתי, והאפליקציה תרשום לפי ההרשאה שהגדרת". '
  + '"הזמנה" לא ברורה (לקוח או ספק) – שאלי. פעולה שאינה ברשימה – noFeature.';
// מוצע רק כשהדגל דלוק, ולא למנהל עם הגבלת סניפים (הנחה לגל הראשון). ההרשאות לכל פעולה נבדקות שוב ב-run
const namesFor = (p) => (p && p.agent === true && p.brLimited !== true ? NAMES.slice() : []);
// ההצהרה לפי התוספות של העסק: פעולה שהתוספת שלה כבויה לא מופיעה ברשימת הפעולות
function declFor(name, p) {
  if (name !== 'proposeAppAction') return null;
  const feat = (p && p.feat) || {};
  const sa = p && p.staff && Array.isArray(p.staff.acts) ? p.staff.acts : null; // שלב 8 חלק ב': לעובד – רק הפעולות שלו
  const ids = IDS.filter((k) => (!ACTIONS[k].feat || feat[ACTIONS[k].feat] === true) && (!sa || sa.includes(k)));
  const d = JSON.parse(JSON.stringify(DECL.proposeAppAction));
  d.parameters.properties.action.enum = ids;
  return d;
}
// תיקון סבב 1: מזהה קבוע לכרטיס – אותו משתמש, אותו תור (ctx.now), אותה פעולה ואותם שדות מנורמלים (אחרי checkFields, בסדר הסכמה) → אותו מזהה.
// כרטיס זהה שני באותו תור לא נוסף (run מחזיר את הראשון)
function cardId(uid, turn, def, f) {
  const key = [uid, String(turn), def.id, JSON.stringify(Object.keys(def.fields).filter((k) => f[k] !== undefined).map((k) => [k, f[k]]))].join('|');
  return 'ac' + crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);
}
const NO = (error, note) => ({ error, note });

// הגנה כפולה: בלי הדגל לא רץ. אין כאן שום כתיבה לנתוני העסק – רק כרטיס בתשובה (ctx.cards), וקריאות להרשאות
async function run(name, a, ctx) {
  if (!ctx || ctx.agent !== true || name !== 'proposeAppAction') return NO('not-available', 'הכלי לא זמין');
  const id = a && typeof a.action === 'string' ? a.action : '';
  const def = Object.prototype.hasOwnProperty.call(ACTIONS, id) ? ACTIONS[id] : null;
  if (!def) return NO('not-available', 'הפעולה לא ברשימה. אם בעל העסק ביקש פעולה שלא קיימת באפליקציה – הפעילי noFeature.');
  const now = Number.isFinite(ctx.now) ? ctx.now : Date.now();
  const c = checkFields(def, a.fields, now);
  if (c.bad) return NO('bad-field', 'שדה לא תקין: ' + c.bad + (c.why === 'unknown' ? ' (לא קיים בפעולה הזו)' : c.why === 'missing' ? ' (חסר)' : c.why === 'negative' ? ' (מינוס רק בחשבונית זיכוי מספק)' : c.why === 'zero' ? ' (סכום 0)' : '') + '. שאלי את בעל העסק או תקני.');
  const f = c.f;
  const uid = (ctx.who && ctx.who.uid) || ctx.uid;
  if (typeof uid !== 'string' || !UID_RE.test(uid)) return NO('no-perm', 'לא מזוהה משתמש');
  const need = needOf(def, f);
  if (!need || !PERM_KEYS.includes(need)) return NO('no-perm', 'אין הרשאה');
  const fe = featOf(def, f);
  if (fe && !(ctx.feat && ctx.feat[fe] === true)) return NO('not-available', 'התוספת לא פעילה בעסק');
  if (ctx.brLimited === true) return NO('no-perm', 'למנהל עם הגבלת סניפים אין פעולות דרך גיטי');
  const db = T.tdb();
  // שלב 8 חלק ב': עובד – רק פעולה מהרשימה שלו (ctx.staff.acts), ההרשאה מול staff/{uid} טרי, ותמיד כרטיס רגיל: בלי "לבד", בלי q ובלי sec_actq
  if (ctx.staff) return runStaff(db, uid, def, f, need, now, ctx);
  const ad = await db.doc('admins/' + uid).get();
  if (!ad.exists || !hasPerm({ role: 'manager', admin: ad, superadmin: !!(ctx.who && ctx.who.superadmin) }, need)) return NO('no-perm', 'אין לך הרשאה לפעולה הזו באפליקציה');
  const [rec, ws] = await Promise.all([PERM.readRec(db, uid), db.doc('sec_cfg/wa').get()]);
  if (def.permType && PERM.decide(rec, def.permType).d === 'deny') return NO('no-perm', 'לפי מסך ההרשאות שלך גיטי לא רשאית להכין ' + def.label + '. אפשר לשנות בהגדרות המזכירה ← הרשאות.');
  if (stopOn(ws)) return NO('no-perm', '"עצור הכל" פעיל – גיטי לא מכינה פעולות עכשיו.');
  const cards = Array.isArray(ctx.cards) ? ctx.cards : [];
  const cid = cardId(uid, now, def, f);
  const dup = cards.find((x) => x && x.k === 'act' && x.id === cid);
  if (dup) return { proposed: true, duplicate: true, needsApproval: dup.q !== true, recorded: dup.q === true, action: def.id, show: showOf(def, f), note: 'הכרטיס הזה כבר הוכן בתשובה הזו – לא נוסף כרטיס שני.' };
  if (cards.filter((x) => x && x.k === 'act').length >= CARDS_MAX) return NO('too-many', 'כבר הוכנו כמה פעולות בתשובה הזו.');
  const card = { k: 'act', id: cid, a: def.id, f };
  let auto = false;
  if (AUTO_IDS.includes(def.id)) {
    const ad2 = autoOf(def, f, rec, false);
    if (ad2.d === 'auto') auto = true;
    else if (ad2.why === 'pmAsk') await PERM.ask(db, uid, 'fin', 'רישום הוצאה / הכנסה מגיטי').catch(() => {});
  }
  // 7ב: "לבד" = רישום בתור בענן (נכתב עם שמירת התשובה). לא ברקע (משימה – תמיד כרטיס), לא אחרי תוכן צד שלישי, וחסר פרט הכרחי / תור מלא – כרטיס רגיל
  let miss = '';
  if (auto && (ctx.bg === true || ctx.third === true)) auto = false;
  // תיקון סבב 1, ליקוי 4: אפליקציה שלא הודיעה שהיא מכירה את התור (aq:1 ב-secChat – APK של שלב 7 ומטה) – בדיוק כמו בשלב 7: כרטיס auto שהמכשיר רושם
  if (auto && ctx.aq !== true) {
    card.auto = true; cards.push(card);
    return { proposed: true, needsApproval: false, auto: true, action: def.id, show: showOf(def, f), note: LEGACY_NOTE };
  }
  if (auto && !reqOk(def, f)) { auto = false; miss = def.id === 'exp' ? 'חסר ספק או קטגוריה' : 'חסרה קטגוריה'; }
  if (auto) {
    const qs = await db.collection(QCOLL).where('uid', '==', uid).where('st', '==', 'new').limit(QMAX).get();
    const turn = cards.filter((x) => x && x.k === 'act' && x.q === true).length; // תיקון סבב 1 (הערה 2): גם כרטיסי "לבד" מאותה תשובה
    if (qs.size + turn >= QMAX) { auto = false; miss = 'יש כבר הרבה רישומים שממתינים לקליטה במכשיר'; }
  }
  if (auto) card.q = true;
  cards.push(card);
  return { proposed: true, needsApproval: !auto, recorded: auto, action: def.id, show: showOf(def, f),
    note: auto ? 'נרשם לפי ההרשאה "לבד" (עד התקרה). כתבי "נרשם" – הרישום ייכנס לרשימה באפליקציה מיד כשהיא פתוחה (או בפתיחה הבאה), ואפשר לבטל בכרטיס.'
      : 'נוצר כרטיס' + (miss ? ' (לא נרשם לבד: ' + miss + ')' : '') + '. שום דבר לא נשמר עד שבעל העסק יפתח את הטופס וישמור.' };
}
// שלב 8 חלק ב' (גיטי לעובדים): העובד הוא לא מנהל – אין לו admins/{uid}, אין מסך הרשאות של גיטי, ואין "לבד".
// בדיקות: הפעולה ברשימה שלו (EMP_ACTS ∩ hasPerm – sec-agent-staff.js) → עובד פעיל ו-hasPerm מהרשומה הטרייה (שלב 8ב: גם עם הגבלת סניפים) → "עצור הכל" כבוי
async function runStaff(db, uid, def, f, need, now, ctx) {
  const sw = ctx.staff;
  if (sw && sw.uid === uid && Array.isArray(sw.old) && sw.old.includes(def.id)) return NO('no-perm', require('./sec-agent-staff').EW_OLD); // תיקון 8ב סבב 1: אפליקציה בלי ew:1 – הסבר, בלי כרטיס
  if (!sw || sw.uid !== uid || !Array.isArray(sw.acts) || !sw.acts.includes(def.id)) return NO('no-perm', require('./sec-agent-staff').EMP_NO[def.id] || 'אין לך הרשאה לפעולה הזו באפליקציה, או שהתוספת לא פעילה בעסק. אפשר לפנות למנהל העסק.');
  const [st, ws] = await Promise.all([db.doc('staff/' + uid).get(), db.doc('sec_cfg/wa').get()]);
  if (!st.exists || st.get('active') !== true || !hasPerm({ role: 'employee', staff: st }, need)) return NO('no-perm', 'אין לך הרשאה לפעולה הזו באפליקציה'); // שלב 8ב: גם עם הגבלת סניפים – המסלול של העובד מגביל לסניפים שלו
  if (stopOn(ws)) return NO('no-perm', '"עצור הכל" פעיל – גיטי לא מכינה פעולות עכשיו.');
  const cards = Array.isArray(ctx.cards) ? ctx.cards : [];
  const cid = cardId(uid, now, def, f);
  const dup = cards.find((x) => x && x.k === 'act' && x.id === cid);
  if (dup) return { proposed: true, duplicate: true, needsApproval: true, action: def.id, show: showOf(def, f), note: 'הכרטיס הזה כבר הוכן בתשובה הזו – לא נוסף כרטיס שני.' };
  if (cards.filter((x) => x && x.k === 'act').length >= CARDS_MAX) return NO('too-many', 'כבר הוכנו כמה פעולות בתשובה הזו.');
  cards.push({ k: 'act', id: cid, a: def.id, f });
  return { proposed: true, needsApproval: true, action: def.id, show: showOf(def, f), note: def.id === 'exp' ? 'נוצר כרטיס: טופס ההוצאה של העובד ייפתח ממולא; הוא מצרף צילום של החשבונית ושולח למנהל לבדיקה. שום דבר לא נשלח עד אז – אל תכתבי "נרשם".'
    : def.id === 'inc' ? 'נוצר כרטיס: ייפתח מסך סגירת הקופה; העובד ממלא ושולח למנהל. שום דבר לא נשלח עד אז – אל תכתבי "נרשם".' : 'נוצר כרטיס. שום דבר לא נשמר עד שהעובד יפתח את הטופס וישמור.' };
}
// 7ב: מהכרטיסים שנשמרים בתשובה – הרשומות לתור (secretary.js: b.create באותו batch של התשובה). רק כרטיס q של exp/inc שעבר את הבדיקה של run
function queueOf(cards, uid, now, mid) {
  if (!Array.isArray(cards) || typeof uid !== 'string' || !UID_RE.test(uid)) return [];
  return cards.filter((c) => c && c.k === 'act' && c.q === true && AUTO_IDS.includes(c.a) && typeof c.id === 'string' && CID_RE.test(c.id) && c.f && typeof c.f === 'object' && Number.isSafeInteger(c.f.amt))
    .map((c) => ({ id: c.id, doc: { v: 1, uid, a: c.a, f: c.f, st: 'new', t: now, mid: typeof mid === 'string' && MID_RE.test(mid) ? mid : '' } }));
}
// הצגה בעברית של השדות (גם לתשובת הכלי וגם לתצוגה במכשיר – באותו קובץ תאום)
const FL = { amt: 'סכום', date: 'תאריך', sup: 'ספק', cat: 'קטגוריה', sub: 'תת-קטגוריה', inv: 'חשבונית', desc: 'תיאור', note: 'הערה', pay: 'תשלום', name: 'שם', fn: 'שם פרטי', ln: 'שם משפחה', phone: 'טלפון', mail: 'מייל', st: 'רחוב', city: 'עיר', q: 'מוצר', prod: 'מוצר', price: 'מחיר', scr: 'מסך' };
const PAYL = { cash: 'מזומן', credit: 'אשראי', transfer: 'העברה', check: 'צ\'ק' };
function showOf(def, f) {
  return Object.keys(def.fields).filter((k) => f[k] !== undefined).map((k) => {
    const s0 = def.fields[k];
    const v = s0.t === 'agorot' ? ils(f[k]) : k === 'pay' ? PAYL[f[k]] : k === 'scr' ? (SCREENS[f[k]] || {}).label : f[k];
    return [FL[k] || k, String(v)];
  });
}
const srcOf = () => ({ where: 'הצעה' });

// ---------- ops ב-secPrefs ----------
const OPS = Object.freeze(['actAuto', 'actDone', 'actCancel']); // שאר ops התור (QPRE) – לפני מונה השינויים, דרך qpre
const bad = (reason, message) => new HttpsError('invalid-argument', message, { reason });
const pre = (reason, message) => new HttpsError('failed-precondition', message, { reason });
function cardIn(ms, id) {
  const cards = ms.exists && Array.isArray(ms.get('cards')) ? ms.get('cards') : [];
  const i = cards.findIndex((c) => c && c.k === 'act' && c.id === id);
  return { cards, i, c: i >= 0 ? cards[i] : null };
}
const mark = (cards, i, patch) => cards.map((c, j) => (j === i ? Object.assign({}, c, patch) : c));
// uid – תמיד who.uid מהשער (secretary.js). on – AG.agentOn(cfg, uid). מחזיר את out של secPrefs; זורק HttpsError
async function prefs(db, uid, input, on, t, sa) {
  if (typeof uid !== 'string' || !UID_RE.test(uid)) throw new HttpsError('permission-denied', 'משתמש לא תקין', { reason: 'bad-user' });
  if (QOPS.includes(input.op)) return qprefs(db, uid, input, on, t);
  const mid = typeof input.mid === 'string' && MID_RE.test(input.mid) ? input.mid : '';
  const id = typeof input.id === 'string' && CID_RE.test(input.id) ? input.id : '';
  if (!mid || !id) throw bad('bad-input', 'ערך לא תקין');
  const mRef = db.doc(`sec_chat/${uid}/m/${mid}`);
  if (input.op === 'actDone') {
    const tid = typeof input.tid === 'string' && TID_RE.test(input.tid) ? input.tid : '';
    return db.runTransaction(async (tx) => {
      const ms = await tx.get(mRef);
      const k = cardIn(ms, id);
      if (!k.c) throw pre('not-found', 'הכרטיס לא נמצא');
      // 7ב: כרטיס שנרשם בתור ונשמר בטופס (השלמה ידנית / מכשיר ישן) – הרשומה בתור נסגרת (ext), כדי שלא תיקלט שוב
      const qRef = k.c.q === true ? db.doc(QCOLL + '/' + id) : null;
      const qs = qRef ? await tx.get(qRef) : null;
      if (qs && qs.exists && qs.get('uid') === uid && ['new', 'man'].includes(qs.get('st'))) tx.update(qRef, { st: 'ext', extAt: t, purgeAt: t + QKEEP });
      if (k.c.ast === 'ok') return { id, st: 'ok', already: true };
      const aok = k.c.ast === 'cl' && input.man !== true; // man – הטופס נשמר בידי בעל העסק (הרישום לבד נעצר באמצע) – "בוצע" ולא "נרשם לבד"
      tx.update(mRef, { cards: mark(k.cards, k.i, Object.assign({ ast: 'ok', astAt: t }, aok ? { aok: true } : {}, tid ? { atid: tid } : {})) });
      return { id, st: 'ok', auto: aok };
    });
  }
  if (input.op === 'actAuto') {
    if (!on) return { id, auto: false, why: 'off' };
    const dev = typeof input.dev === 'string' && DEV_RE.test(input.dev) ? input.dev : '';
    if (!dev) throw bad('bad-input', 'ערך לא תקין'); // תיקון סבב 1: התפיסה נקשרת למכשיר
    return db.runTransaction(async (tx) => {
      const [ms, ps, mn, ws, ad0] = await Promise.all([tx.get(mRef), tx.get(db.doc(PERM.COLL + '/' + uid)), tx.get(db.doc('sec_cfg/main')), tx.get(db.doc('sec_cfg/wa')), tx.get(db.doc('admins/' + uid))]);
      const k = cardIn(ms, id);
      if (!k.c) throw pre('not-found', 'הכרטיס לא נמצא');
      if (k.c.ast === 'ok') return { id, auto: false, already: true };
      if (k.c.ast === 'cl') return { id, auto: false, taken: true, mine: k.c.adev === dev }; // תפיסה שנייה – לא רושמים פעמיים; המכשיר מזהיר ומבקש אישור
      const def = ACTIONS[k.c.a];
      if (k.c.auto !== true || !def) return { id, auto: false, why: 'not-auto' };
      const off = (why) => { tx.update(mRef, { cards: mark(k.cards, k.i, { auto: false }) }); return { id, auto: false, why }; };
      const mt = ms.get('t');
      if (!(typeof mt === 'number' && t - mt >= 0 && t - mt < AUTO_MS)) return off('stale'); // תיקון סבב 1: "לבד" רק לתשובה טרייה (10 דקות)
      // תיקון סבב 1: ההרשאה באפליקציה נבדקת שוב (כמו ב-run) – מנהל שהוסרה לו ההרשאה או שהוגבל לסניפים לא נרשם לבד
      const need = needOf(def, k.c.f || {});
      if (!ad0.exists || (sa !== true && Array.isArray(ad0.get('br'))) || !need || !hasPerm({ role: 'manager', admin: ad0, superadmin: sa === true }, need)) return off('no-perm');
      const chk = checkStored(def, k.c.f, t); // הכרטיס השמור – סכומים כבר באגורות
      const rec = PERM.recFrom(ps, mn.exists ? mn.data() : {}, uid);
      const ad = chk.f ? autoOf(def, chk.f, rec, stopOn(ws)) : { d: 'approve', why: 'bad' };
      if (ad.d !== 'auto') return off(ad.why || 'pmApr');
      tx.update(mRef, { cards: mark(k.cards, k.i, { ast: 'cl', astAt: t, adev: dev }) });
      return { id, auto: true };
    });
  }
  throw bad('bad-op', 'פעולה לא מוכרת');
}

// ---------- 7ב: התור בענן (ops ב-secPrefs, תמיד על who.uid) ----------
// הרשומה כבר הוחלטה ונרשמה ("נרשם"), ולכן הקליטה לא תלויה בדגל: גם אם הדגל כובה בינתיים, מה שנרשם נקלט / מבוטל. כשהדגל כבוי ואין רשומות – אין כלום
const staleOf = (x, t) => x.st === 'cl' && t - (+x.clAt || 0) > QREL;
const qOut = (id, x, dev, t) => ({ id, a: x.a, f: x.f, t: x.t, st: x.st, mine: !!dev && x.dev === dev, stale: staleOf(x, t), tid: x.st === 'ok' && typeof x.tid === 'string' ? x.tid : '', why: x.st === 'man' && typeof x.why === 'string' ? x.why : '' });
// תיקון סבב 1, ליקוי 2: המצב הסופי נשמר גם בכרטיס בהודעה (qst) – כרטיס ישן מוצג נכון גם אחרי שהרשומה נמחקה מהתור. נקרא לפני הכתיבות (טרנזקציה)
async function cardOf(tx, db, uid, x, id) {
  const mid = typeof x.mid === 'string' && MID_RE.test(x.mid) ? x.mid : '';
  if (!mid) return null;
  const mRef = db.doc(`sec_chat/${uid}/m/${mid}`);
  const k = cardIn(await tx.get(mRef), id);
  return k.c ? { mRef, k } : null;
}
const markQ = (tx, m, patch) => { if (m) tx.update(m.mRef, { cards: mark(m.k.cards, m.k.i, patch) }); };
// 'web' קולט רק אם אין Android פעיל לאותו מנהל (30 יום)
const homeOk = (kind, ms, t) => kind === 'and' || !(ms && ms.exists && typeof ms.get('ph') === 'number' && t - ms.get('ph') < QHOME);
// לפני מונה השינויים (secretary.js). log(tx, act, tgt) – רישום ביומן באותה טרנזקציה, רק כשנכתב שינוי. מחזיר out (בלי ok – secPrefs / הניתוב מוסיף)
async function qpre(db, uid, input, on, t, log) {
  if (typeof uid !== 'string' || !UID_RE.test(uid)) throw new HttpsError('permission-denied', 'משתמש לא תקין', { reason: 'bad-user' });
  return qprefs(db, uid, input, on, t, log);
}
async function qprefs(db, uid, input, on, t, log) {
  const dev = typeof input.dev === 'string' && DEV_RE.test(input.dev) ? input.dev : '';
  const kind = KIND(input.k);
  const lg = (tx, act, tgt) => { if (typeof log === 'function') log(tx, act, tgt); };
  if (input.op === 'actQ') {
    if (!dev) throw bad('bad-input', 'ערך לא תקין');
    // ליקוי 3: שאילתה נפרדת לכל מצב פתוח (שוויון בלבד – בלי אינדקס מורכב), ומצב של מזהים מבוקשים (כרטיסים בשיחה)
    const ids = Array.isArray(input.ids) ? [...new Set(input.ids.filter((v) => typeof v === 'string' && CID_RE.test(v)))].slice(0, QIDS) : [];
    const [sn, sm, sc, ms, ...sx] = await Promise.all([
      ...['new', 'man', 'cl'].map((st) => db.collection(QCOLL).where('uid', '==', uid).where('st', '==', st).limit(QPEND).get()),
      metaRef(db, uid).get(),
      ...ids.map((x) => db.doc(QCOLL + '/' + x).get()),
    ]);
    const items = [], seen = new Set();
    for (const d of [...sn.docs, ...sm.docs, ...sc.docs]) { seen.add(d.id); items.push(qOut(d.id, d.data(), dev, t)); }
    const known = [];
    for (const d of sx) { if (d.exists && d.get('uid') === uid && !seen.has(d.id)) known.push(qOut(d.id, d.data(), dev, t)); }
    const gone = ids.filter((x) => !seen.has(x) && !known.some((k) => k.id === x));
    items.sort((a, b) => (a.t || 0) - (b.t || 0));
    // ליקוי 6: Android מסמן שהוא פעיל (כתיבה לכל היותר פעם ב-12 שעות); מחשב / דפדפן – קולט רק אם אין Android פעיל
    if (kind === 'and' && !(ms.exists && typeof ms.get('ph') === 'number' && t - ms.get('ph') < QHOME_W)) await metaRef(db, uid).set({ ph: t }, { merge: true }).catch(() => {});
    // ניקוי – רק בפתיחת האפליקציה (purge), רק רשומות שהסתיימו ופג תוקפן; new / man / cl לא נמחקים
    if (input.purge === true) {
      const fin = await Promise.all(['ok', 'can', 'ext'].map((st) => db.collection(QCOLL).where('uid', '==', uid).where('st', '==', st).limit(30).get()));
      const old = fin.flatMap((q) => q.docs).filter((d) => typeof d.get('purgeAt') === 'number' && d.get('purgeAt') < t);
      if (old.length) { const b = db.batch(); old.forEach((d) => b.delete(d.ref)); await b.commit().catch(() => {}); }
    }
    return { on: !!on, items, known, gone, may: kind ? homeOk(kind, ms, t) : false };
  }
  const id = typeof input.id === 'string' && CID_RE.test(input.id) ? input.id : '';
  if (!id) throw bad('bad-input', 'ערך לא תקין');
  if (input.op !== 'actCancel' && !dev) throw bad('bad-input', 'ערך לא תקין');
  if (input.op === 'actClaim' && !kind) throw bad('bad-input', 'ערך לא תקין');
  const ref = db.doc(QCOLL + '/' + id);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.get('uid') !== uid) throw pre('not-found', 'הרישום לא נמצא');
    const x = s.data(), mine = !!dev && x.dev === dev, stale = staleOf(x, t);
    if (input.op === 'actClaim') {
      const ms = kind === 'web' ? await tx.get(metaRef(db, uid)) : null;
      if (x.st === 'cl' && mine) return { id, claimed: true, again: true, item: qOut(id, x, dev, t) };
      if (x.st === 'cl' && stale) { // ליקוי 5: תקוע – אולי כבר נקלט במכשיר האחר, אז לא קולטים לבד: עובר להשלמה ידנית עם אזהרה
        const m = await cardOf(tx, db, uid, x, id);
        tx.update(ref, { st: 'man', why: 'rel', relAt: t }); markQ(tx, m, { qst: 'man', qwhy: 'rel' }); lg(tx, 'actRel', id);
        return { id, st: 'man', why: 'rel' };
      }
      if (x.st === 'cl') return { id, taken: true };
      if (x.st === 'ok') return { id, already: true, mine };
      if (x.st !== 'new') return { id, st: x.st, why: x.why || '' }; // can / man / ext – לא נקלט לבד
      if (!homeOk(kind, ms, t)) return { id, home: true }; // ליקוי 6: ייקלט באפליקציית Android של המנהל
      tx.update(ref, { st: 'cl', dev, clAt: t, kind }); lg(tx, 'actClaim', id);
      return { id, claimed: true, item: qOut(id, Object.assign({}, x, { st: 'cl', dev, clAt: t }), dev, t) }; // claimed ולא ok – secPrefs מוסיף ok:true לכל תשובה
    }
    if (input.op === 'actFin') {
      const tid = typeof input.tid === 'string' && TID_RE.test(input.tid) ? input.tid : '';
      if (x.st === 'ok' && mine) return { id, st: 'ok', again: true };
      // גם תפיסה ששוחררה (rel) של המכשיר הזה – הוא כן קלט, רק הסימון התעכב
      if (!((x.st === 'cl' || (x.st === 'man' && x.why === 'rel')) && mine && tid)) throw pre('not-mine', 'הרישום לא נתפס במכשיר הזה');
      const m = await cardOf(tx, db, uid, x, id);
      tx.update(ref, { st: 'ok', okAt: t, tid, purgeAt: t + QKEEP }); markQ(tx, m, { qst: 'ok' }); lg(tx, 'actFin', id);
      return { id, st: 'ok', auto: true };
    }
    if (input.op === 'actMan') {
      const why = QWHY.includes(input.why) && input.why !== 'rel' ? input.why : 'other';
      if (x.st === 'new' || (x.st === 'cl' && mine)) {
        const m = await cardOf(tx, db, uid, x, id);
        tx.update(ref, { st: 'man', why, manAt: t }); markQ(tx, m, { qst: 'man', qwhy: why }); lg(tx, 'actMan', id);
        return { id, st: 'man' };
      }
      return { id, st: x.st, mine };
    }
    // actCancel – "בטל רישום" (במונה השינויים, דרך prefs)
    if (x.st === 'new' || x.st === 'man' || (x.st === 'cl' && !mine && stale)) {
      const m = await cardOf(tx, db, uid, x, id);
      tx.update(ref, { st: 'can', canAt: t, purgeAt: t + QKEEP }); markQ(tx, m, { qst: 'can' });
      return { id, st: 'can', cancelled: true };
    }
    if (x.st === 'can') return { id, st: 'can', cancelled: true, already: true };
    if (x.st === 'cl') return { id, st: 'cl', absorbing: true, mine };
    return { id, st: x.st, absorbed: true, mine, tid: typeof x.tid === 'string' ? x.tid : '' }; // ok / ext – נקלט: המכשיר פותח את הרשומה עם המחיקה הקיימת
  });
}

module.exports = {
  NAMES, DECL, SCREEN, LABEL, WHERE, PROMPT, namesFor, declFor, run, srcOf,
  ACTIONS, SCREENS, IDS, AUTO_IDS, BLOCK3, OPS, prefs, checkFields, checkStored, toAgorot, agStr, autoOf, showOf, CARDS_MAX, AG_MAX, PRICE_MAX, cardId, AUTO_MS,
  QCOLL, QOPS, QPRE, QMAX, QKEEP, QREL, QHOME, queueOf, reqOk, qpre,
};
