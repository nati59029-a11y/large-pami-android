'use strict';
// שאלון לקוח חדש (שלב 2א, 19.12.2026) – הליבה הטהורה (בלי Firestore), משותפת לשרת ולבדיקות היחידה.
// המאגר: onb/general.json (קידומת g.) ו-onb/type.json (קידומת t.). מבנה שאלה: {id, sec, q, type, opts:[{v,t,do:{feat,cat,price,admin}}], if, why}.
// סדר ההצגה: הנושא הראשון של g, אחריו כל t, אחריו שאר g. תנאי if: `id=v`, `id!=v` (ב-multi: לא סימן), `id~v` (multi כולל), `&&` קודם ל-`||`.
// שאלה מוצגת רק אם התנאי שלה מתקיים לפי תשובות של שאלות שמוצגות (לפי הסדר). תשובות של שאלה מוסתרת נשמרות אבל לא נספרות.
// המשמעות (מה נפתח, מה בתשלום, מה לטיפול) נקבעת כאן – בשרת – ולא לפי מה שהדף שולח.
const path = require('node:path');

// תוספות סטנדרטיות (החלטת בעל המוצר, 04-תוכנית-בנייה.md) – אותה רשימה כמו OWNER_FEATS ב-business.js. רק הן נפתחות לבד.
const STD = Object.freeze(['suppliers', 'tasks', 'cashClose', 'orders', 'groups', 'shelf', 'scan', 'showHs', 'showAct', 'showEnt']);
// בתשלום ובאישור מנהל־על
const PAID = Object.freeze(['yemot', 'feedback', 'secretary', 'pos', 'cxSales', 'cellular', 'bake', 'dailyRep', 'showLbl']);
// ידני בלבד – לא נפתח מהשאלון בכלל; בחירה כזו נכנסת לתור "לטיפול"
const MANUAL = Object.freeze(['showEdb', 'sp', 'store3d', 'ordCard', 'requests']);
const FN = Object.freeze({ scan: 'זיהוי מסמכים', shelf: 'מחירים ומבצעים למדף', feedback: 'משוב לקוחות', tasks: 'משימות', suppliers: 'ספקים וחשבוניות ספק', requests: 'בקשות', cashClose: 'סגירת קופה והפקדות', yemot: 'קו טלפוני', orders: 'הזמנות', cellular: 'ניודים בסלולר', ordCard: 'אשראי בהזמנה', secretary: 'מזכירה חכמה', store3d: 'סריקת חנות בתלת מימד', dailyRep: 'סיכום יומי', groups: 'קבוצות התכתבות', pos: 'קופה', cxSales: 'מכירות מכספית', bake: 'עלות אפייה', sp: 'בית דפוס', showHs: 'חוסרים', showLbl: 'מדבקות', showEdb: 'דף אכיל', showAct: 'יומן שימוש בעובדים', showEnt: 'יומן הכנסות והוצאות' });

const ID_RE = /^[gt]\.\d{3,4}$/;
const TEXT_MAX = 500;
const DK = 'dk';

function load(dir) {
  const d = dir || path.join(__dirname, '..', 'onb');
  const g = require(path.join(d, 'general.json')), t = require(path.join(d, 'type.json'));
  return order(g, t);
}
function order(g, t) {
  const s0 = g.length ? g[0].sec : null;
  return g.filter((q) => q.sec === s0).concat(t, g.filter((q) => q.sec !== s0));
}

// ---------- תנאים ----------
function parseCond(c) {
  if (!c) return null;
  return String(c).split('||').map((p) => p.split('&&').map((a) => {
    const m = /^\s*([\w.]+)\s*(!=|~|=)\s*(.+?)\s*$/.exec(a);
    if (!m) throw new Error('bad cond: ' + a);
    return { id: m[1], op: m[2], v: m[3] };
  }));
}
function has(A, id, v) { const a = A[id]; if (a == null) return false; return Array.isArray(a) ? a.includes(v) : String(a) === v; }
function atom(A, x) {
  if (x.op === '!=') return A[x.id] != null && !has(A, x.id, x.v);
  return has(A, x.id, x.v); // '=' וגם '~'
}
function condOk(A, parsed) { return !parsed || parsed.some((p) => p.every((x) => atom(A, x))); }

// אינדקס: id → שאלה, ותנאים מפורקים מראש. נבדק פעם אחת בטעינה (תנאי שמפנה לשאלה מאוחרת/לא קיימת – שגיאה).
function index(Q) {
  const byId = new Map(), pos = new Map();
  Q.forEach((q, i) => {
    if (!q || !ID_RE.test(q.id) || byId.has(q.id)) throw new Error('bad question id: ' + (q && q.id));
    if (!['single', 'multi', 'text', 'number'].includes(q.type)) throw new Error('bad type: ' + q.id);
    byId.set(q.id, q); pos.set(q.id, i);
  });
  const cond = new Map();
  Q.forEach((q, i) => {
    const p = parseCond(q.if);
    if (p) for (const a of p) for (const x of a) if (!pos.has(x.id) || pos.get(x.id) >= i) throw new Error('cond refers to later/missing: ' + q.id);
    cond.set(q.id, p);
  });
  return { Q, byId, cond };
}

// התשובות שנספרות: רק של שאלות שמוצגות, לפי הסדר
function visible(I, A) {
  const eff = {}, vis = [];
  for (const q of I.Q) {
    if (!condOk(eff, I.cond.get(q.id))) continue;
    vis.push(q);
    if (A[q.id] != null) eff[q.id] = A[q.id];
    if (A[q.id + '#o'] != null) eff[q.id + '#o'] = A[q.id + '#o'];
  }
  return { vis, eff };
}

// ---------- אימות ערך אחד (onbSave) ----------
// מחזיר את הערך המנוקה, או null (מחיקת תשובה). שגיאה – זורק Error עם code.
function cleanVal(I, key, v) {
  const err = (c) => { const e = new Error(c); e.code = c; throw e; };
  const other = key.endsWith('#o');
  const id = other ? key.slice(0, -2) : key;
  const q = I.byId.get(id);
  if (!q) err('unknown-q');
  if (v === null) return null;
  if (other) {
    if (!(q.opts || []).some((o) => o.v === 'other')) err('bad-value');
    return cleanText(v, err);
  }
  if (q.type === 'text') return cleanText(v, err);
  if (q.type === 'number') {
    if (v === DK) return DK;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e9) err('bad-value');
    return Math.round(v * 100) / 100;
  }
  const vs = new Set((q.opts || []).map((o) => o.v));
  if (q.type === 'single') {
    if (typeof v !== 'string' || (v !== DK && !vs.has(v))) err('bad-value');
    return v;
  }
  // multi
  if (!Array.isArray(v) || v.length > vs.size + 1) err('bad-value');
  const out = [];
  for (const x of v) {
    if (typeof x !== 'string' || (x !== DK && !vs.has(x))) err('bad-value');
    if (!out.includes(x)) out.push(x);
  }
  if (out.includes(DK) && out.length > 1) err('bad-value');
  return out;
}
function cleanText(v, err) {
  if (typeof v !== 'string') err('bad-value');
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  if (s.length > TEXT_MAX) err('too-long');
  return s;
}

// ---------- התוצאה (onbSubmit) ----------
// features – התוספות שכבר דלוקות בעסק (T.loadBiz().features): תוספת בתשלום שכבר דלוקה לא נכנסת לתור.
// מחזיר: { std:[{k,why}], paid:[{key,feat,label,why}], handle:[{key,label,a}], cats:[{k:'inc'|'exp',n,why}], answered, dk }
function result(I, A, features) {
  const F = features || {};
  const { vis, eff } = visible(I, A);
  const std = new Map(), paid = new Map(), handle = new Map(), cats = new Map();
  const texts = [], dks = [];
  let answered = 0;
  const why = (q, o) => (q.q + ' – ' + o.t).slice(0, 300);
  for (const q of vis) {
    const a = eff[q.id];
    if (a == null || a === '' || (Array.isArray(a) && !a.length)) continue;
    answered++;
    if (a === DK || (Array.isArray(a) && a.includes(DK))) { dks.push(q.q); continue; }
    if (q.type === 'text') { texts.push(q.q + ': ' + a); continue; }
    if (q.type === 'number') continue;
    const vs = Array.isArray(a) ? a : [String(a)];
    for (const o of q.opts || []) {
      if (!vs.includes(o.v)) continue;
      const d = o.do || {};
      const feats = Array.isArray(d.feat) ? d.feat : d.feat ? [d.feat] : [];
      for (const f of feats) {
        if (typeof f !== 'string') continue;
        if (f.startsWith('new:')) { const k = 'new:' + f.slice(4); if (!handle.has(k)) handle.set(k, { key: k, label: 'כלי שעוד לא קיים: ' + f.slice(4), a: why(q, o) }); continue; }
        if (MANUAL.includes(f) || (!STD.includes(f) && !PAID.includes(f))) { const k = 'feat:' + f; if (!handle.has(k)) handle.set(k, { key: k, label: 'תוספת שנפתחת ידנית: ' + (FN[f] || f), a: why(q, o) }); continue; }
        if (d.price === 'paid' || PAID.includes(f)) { if (F[f] !== true && !paid.has('feat:' + f)) paid.set('feat:' + f, { key: 'feat:' + f, feat: f, label: FN[f] || f, why: why(q, o) }); continue; }
        if (!std.has(f)) std.set(f, { k: f, why: why(q, o) });
      }
      if (d.price === 'paid' && !feats.length) { const k = 'opt:' + q.id + '=' + o.v; paid.set(k, { key: k, feat: null, label: why(q, o), why: why(q, o) }); }
      for (const c of Array.isArray(d.cat) ? d.cat : d.cat ? [d.cat] : []) {
        const m = /^(inc|exp):(.{1,40})$/.exec(String(c));
        if (m && !cats.has(c)) cats.set(c, { k: m[1], n: m[2].trim(), why: why(q, o) });
      }
      if (d.admin === true || o.v === 'other') {
        const k = 'opt:' + q.id + '=' + o.v;
        const ot = typeof eff[q.id + '#o'] === 'string' && eff[q.id + '#o'] ? ' (כתב: ' + eff[q.id + '#o'] + ')' : '';
        if (!handle.has(k)) handle.set(k, { key: k, label: why(q, o), a: (why(q, o) + ot).slice(0, 800) });
      }
    }
  }
  // תוספת שמסומנת בתשלום בתשובה אחת – לא נפתחת לבד גם אם תשובה אחרת סימנה אותה כסטנדרטית
  for (const p of paid.values()) if (p.feat) std.delete(p.feat);
  if (texts.length || dks.length) {
    const a = (texts.length ? 'תשובות בכתב:\n' + texts.join('\n') : '') + (dks.length ? (texts.length ? '\n' : '') + '"לא יודע" ב-' + dks.length + ' שאלות:\n' + dks.join('\n') : '');
    handle.set('txt', { key: 'txt', label: 'תשובות בכתב ו"לא יודע" לבדיקה', a: a.slice(0, 6000) });
  }
  return { std: [...std.values()], paid: [...paid.values()], handle: [...handle.values()], cats: [...cats.values()], answered, shown: vis.length, dk: dks.length, acct: acctOf(I, A) }; // acct – שלב 4א: הגדרות מע"מ ורו"ח
}

// ---------- הגדרות לדוחות לרו"ח (שלב 4א, 20.12.2026) ----------
// מתשובות של שאלות שמוצגות בלבד: g.002 (מעמד – patur = עוסק פטור), g.106 (תדירות מע"מ m1/m2), g.107 (הכנסות בלי מע"מ), g.113 (מייל הרו"ח).
// מחזיר רק מה שנענה (בלי "לא יודע"). נשמר ב-acctcfg/main.onb – הגדרה שמנהל העסק שומר גוברת.
const MAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
function acctOf(I, A) {
  const { eff } = visible(I, A || {});
  const o = {};
  const v = (id) => (typeof eff[id] === 'string' && eff[id] !== DK ? eff[id] : '');
  if (v('g.002') === 'patur') o.st = 'patur'; else if (['murshe', 'company', 'partner'].includes(v('g.002'))) o.st = 'murshe'; // עמותה / לא רשום – לא נקבע (ברירת המחדל)
  if (['m1', 'm2'].includes(v('g.106'))) o.freq = v('g.106');
  if (v('g.107')) o.nvInc = v('g.107') !== 'no';
  const m = v('g.113').trim();
  if (m && m.length <= 254 && MAIL_RE.test(m)) o.mail = m.toLowerCase();
  return o;
}

module.exports = { acctOf, STD, PAID, MANUAL, FN, ID_RE, TEXT_MAX, DK, load, order, parseCond, condOk, index, visible, cleanVal, result };
