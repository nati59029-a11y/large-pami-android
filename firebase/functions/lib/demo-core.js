'use strict';
// עסק הדגמה (שלב 5ב, 20.12.2026; החלטות 32–34): חנות קטנה עם 3 עובדים, נתוני דוגמה כלליים בלבד (בלי שום נתון של לארג' פעמי).
// ליבה טהורה: קבועים, יצירת הנתונים (לפי התאריך של היום, דטרמיניסטית) והגיבוי בפורמט של האפליקציה (bk/meta + bk/da_N).
// ההגנה שלא נוגעים בעסק אחר: כל כתיבה/מחיקה בעסק ההדגמה עוברת דרך assertDemoPath – נתיב שאינו בתוך b/demo-shop נדחה.

const DEMO_BIZ = 'demo-shop';
const DEMO_NAME = 'עסק הדגמה – נתונים לדוגמה';
const BKC = 700000; // כמו BKC באפליקציה
const DAYS = 90;

const isDemoBiz = (id) => id === DEMO_BIZ;
function assertDemoPath(p) {
  const s = String(p || '');
  if (!(s === 'b/' + DEMO_BIZ || s.startsWith('b/' + DEMO_BIZ + '/')) || s.includes('..') || s.includes('//')) {
    const e = new Error('demo-guard: נתיב מחוץ לעסק ההדגמה: ' + s.slice(0, 80));
    e.demoGuard = true;
    throw e;
  }
  return s;
}

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());

// קטגוריות כלליות (בלי שמות של לארג' פעמי)
const CATS = [
  { id: 'i_reg', kind: 'inc', name: 'קופה', beh: 'simple' },
  { id: 'e_sup', kind: 'exp', name: 'ספקים', beh: 'sup' },
  { id: 'e_sal', kind: 'exp', name: 'משכורות', beh: 'emp' },
  { id: 'e_fix', kind: 'exp', name: 'הוצאות קבועות', beh: 'fixed' },
  { id: 'e_misc', kind: 'exp', name: 'שונות', beh: 'free' },
  { id: 'e_own', kind: 'exp', name: 'משכורת בעלים', beh: 'simple' },
  { id: 'e_dep', kind: 'exp', name: 'הפקדה לבנק', beh: 'free' },
  { id: 'p_inc', kind: 'inc', name: 'ממתין לסיווג', beh: 'simple', hid: true },
  { id: 'p_exp', kind: 'exp', name: 'ממתין לסיווג', beh: 'simple', hid: true },
];
const SUBS = [
  { id: 'd_cash', cat: 'i_reg', name: 'מזומן' }, { id: 'd_card', cat: 'i_reg', name: 'אשראי' },
  { id: 'd_s1', cat: 'e_sup', name: 'ספק סחורה א׳' }, { id: 'd_s2', cat: 'e_sup', name: 'ספק סחורה ב׳' }, { id: 'd_s3', cat: 'e_sup', name: 'ספק אריזות' },
  { id: 'd_w1', cat: 'e_sal', name: 'עובדת לדוגמה א׳' }, { id: 'd_w2', cat: 'e_sal', name: 'עובד לדוגמה ב׳' }, { id: 'd_w3', cat: 'e_sal', name: 'עובדת לדוגמה ג׳' },
  { id: 'd_rent', cat: 'e_fix', name: 'שכירות' }, { id: 'd_el', cat: 'e_fix', name: 'חשמל' },
];
const WAGE = { d_w1: 6200, d_w2: 5400, d_w3: 4800 };

// נתוני החנות ליום now (Date). דטרמיניסטי: אותו יום = אותם נתונים.
function seedData(now) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const tx = [];
  let n = 0;
  const id = () => 'dm' + (++n).toString(36);
  for (let k = DAYS; k >= 1; k--) {
    const d = new Date(end.getTime() - k * 86400000);
    if (d.getUTCDay() === 6) continue; // שבת סגור
    const date = ymd(d), q = d.getUTCDate() * 7 + d.getUTCMonth() * 13;
    tx.push({ id: id(), t: 'inc', cat: 'i_reg', sub: 'd_card', date, amt: 1100 + (q * 37) % 900, ts: '' });
    tx.push({ id: id(), t: 'inc', cat: 'i_reg', sub: 'd_cash', date, amt: 250 + (q * 53) % 450, ts: '' });
  }
  // לכל חודש (נוכחי ושניים אחורה): משכורות, שכירות, חשמל, חשבוניות ספקים
  for (let back = 2; back >= 0; back--) {
    const m = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - back, 1));
    const ym = m.getUTCFullYear() + '-' + pad(m.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0)).getUTCDate();
    const dd = (x) => ym + '-' + pad(Math.min(x, lastDay));
    if (dd(10) > ymd(end)) continue; // לא יוצרים תנועות עתידיות
    for (const [sub, amt] of Object.entries(WAGE)) if (dd(lastDay) <= ymd(end)) tx.push({ id: id(), t: 'exp', cat: 'e_sal', sub, date: dd(lastDay), amt, plan: ym, ts: '' });
    tx.push({ id: id(), t: 'exp', cat: 'e_fix', sub: 'd_rent', date: dd(1), amt: 4500, kind: 'inv', inv: 'ש-' + ym, pays: [{ id: id(), d: dd(2), a: 4500, m: 'העברה' }], ts: '' });
    tx.push({ id: id(), t: 'exp', cat: 'e_fix', sub: 'd_el', date: dd(12), amt: 640 + back * 35, kind: 'inv', inv: 'ח-' + ym, pays: back ? [{ id: id(), d: dd(14), a: 640 + back * 35, m: 'הוראת קבע' }] : [], ts: '' });
    for (const [i, sub] of ['d_s1', 'd_s2', 'd_s3'].entries()) {
      const date = dd(5 + i * 8), amt = 1800 + i * 900 + back * 120;
      if (date > ymd(end)) continue;
      tx.push({ id: id(), t: 'exp', cat: 'e_sup', sub, date, amt, kind: 'inv', inv: 'ד' + (100 + n), pays: back ? [{ id: id(), d: dd(Math.min(28, 5 + i * 8 + 14)), a: amt, m: 'העברה' }] : [], ts: '' });
    }
  }
  return {
    v: 3, theme: 'paper', fs: 1, cats: CATS.map((c) => Object.assign({}, c)), subs: SUBS.map((s) => Object.assign({}, s)), tx,
    fixTpl: [], fixOk: {}, loans: [], ccx: [], imp: null, inbox: [], created: end.toISOString(), demo: true,
  };
}

const ascii = (s) => s.replace(/[\u0080-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
// הגיבוי בפורמט bkCloud של האפליקציה: מסמכי bk (meta + da_N). מחזיר [{ id, data }] – הכתיבה עצמה בשרת, דרך assertDemoPath
function backupDocs(data, now) {
  const body = ascii(JSON.stringify({ app: 'large-pami', schema: 4, date: now.toISOString(), data }));
  const np = Math.max(1, Math.ceil(body.length / BKC));
  const docs = [];
  for (let k = 0; k < np; k++) docs.push({ id: 'da_' + k, data: body.slice(k * BKC, (k + 1) * BKC) });
  docs.push({ id: 'meta', data: JSON.stringify({ date: now.toISOString(), gen: 'a', np, files: {}, counts: { tx: data.tx.length, files: 0, fb: 0 } }) });
  return docs;
}

// עסק ההדגמה לא מקבל חברים ולא שולח החוצה: חסימה בשרת (מנהל־על מקבל הודעה ברורה)
function demoDeny(bizId, reason, msg) {
  if (!isDemoBiz(bizId)) return;
  const { HttpsError } = require('firebase-functions/v2/https');
  throw new HttpsError('failed-precondition', msg || 'בעסק הדגמה אין חברים ואין שליחה החוצה', { reason: reason || 'demo-blocked' });
}
// בתוך הקשר עסק (T.scope): האם זה עסק ההדגמה – להגנה בנקודות השליחה עצמן
function demoScope() { try { const sc = require('./tenant').scope(); return !!(sc && isDemoBiz(sc.bizId)); } catch (e) { return false; } }
// תוספות ששולחות החוצה – אסור להדליק בהדגמה
const SENDING_FEATURES = ['secretary', 'yemot', 'sp', 'dailyRep', 'cellular', 'feedback', 'orders', 'pos', 'cxSales', 'store3d', 'groups'];

module.exports = { demoDeny, demoScope, SENDING_FEATURES, DEMO_BIZ, DEMO_NAME, BKC, DAYS, isDemoBiz, assertDemoPath, seedData, backupDocs, WAGE, CATS, SUBS };
