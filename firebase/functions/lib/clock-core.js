'use strict';
// שעון נוכחות (שלב 3, 19.12.2026) – פונקציות טהורות: מרחק, הגדרות, דקות עבודה, שעות נוספות ודוח חודשי. בלי גישה למסד.
// משמש את functions/clock.js (השרת). האפליקציה (www/clock.js) רק מציגה את מה שהשרת מחשב – חישוב אחד, במקום אחד.
//
// שעות נוספות – לפי יום (ההגדרה ניתנת לשינוי בהגדרות השעון של בעל העסק; "(לא מאומת – לבדוק מול רו"ח)"):
//   תקן יומי std (שעות): ברירת מחדל 8.6 בשבוע של 5 ימים, 8 בשבוע של 6 ימים (wk). מעל התקן: ot1 שעות (ברירת מחדל 2) ב-r1 (125%),
//   ומעבר לזה ב-r2 (150%). הפסקות לא נספרות. אין כאן חישוב שבועי (מעל 42 שעות), שבת/חג או משמרת לילה – לא מומש, ומסומן בדוח.

const TK = require('./tk-time');

const RANGE_M = 100;               // טווח הדיווח ממיקום הסניף (מטרים) – החלטת בעל המוצר 22
const MAX_REC_MS = 16 * 3600 * 1000; // רשומה פתוחה יותר מ-16 שעות – נחתכת בדוח ומסומנת "ארוכה" (כנראה שכחו להחתים יציאה)
const MAX_BRK = 20;
const CODE_RE = /^[0-9]{4,6}$/;
const WEAK = new Set(['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '0123', '9876',
  '00000', '11111', '12345', '54321', '000000', '111111', '123456', '654321', '123123']);
const DEF = Object.freeze({ wk: 5, ot1: 2, r1: 1.25, r2: 1.5 });
const stdOf = (wk) => (wk === 6 ? 8 : 8.6);

// מרחק בין שתי נקודות (מטרים, נוסחת haversine)
function dist(a, b) {
  const R = 6371000, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
const isPt = (p) => !!p && typeof p === 'object' && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0);
// הנקודה הקרובה ביותר מתוך pts { br: { lat, lng } } → { br, m } | null
function nearest(pts, at) {
  let best = null;
  for (const [br, p] of Object.entries(pts || {})) {
    if (!isPt(p)) continue;
    const m = dist(p, at);
    if (!best || m < best.m) best = { br, m };
  }
  return best;
}

// הגדרות השעון (clkcfg/main) עם ברירות מחדל. ערך לא תקין – ברירת המחדל
function cfgOf(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const wk = r.wk === 6 ? 6 : 5;
  const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : d);
  const pts = {};
  if (r.pts && typeof r.pts === 'object') for (const [k, p] of Object.entries(r.pts)) if (isPt(p)) pts[k] = { lat: p.lat, lng: p.lng };
  return { wk, std: num(r.std, 1, 12, stdOf(wk)), ot1: num(r.ot1, 0, 12, DEF.ot1), r1: num(r.r1, 1, 3, DEF.r1), r2: num(r.r2, 1, 4, DEF.r2), pts };
}

// מצב העובד לפי הרשומה הפתוחה: 'out' (אין רשומה פתוחה) | 'in' | 'brk' (בהפסקה)
function stateOf(open) {
  if (!open) return 'out';
  const b = Array.isArray(open.brk) ? open.brk : [];
  return b.length && b[b.length - 1] && b[b.length - 1].e == null ? 'brk' : 'in';
}
const ACTS = { out: ['in'], in: ['out', 'bs'], brk: ['be', 'out'] };

// דקות ברשומה: gross (כניסה → יציאה / עכשיו, עד 16 שעות), brk (הפסקות בתוך הרשומה), net = gross − brk
function recMin(rec, now) {
  if (!rec || !Number.isInteger(rec.in)) return { gross: 0, brk: 0, net: 0, open: false, long: false };
  const open = !Number.isInteger(rec.out);
  let end = open ? now : rec.out;
  const long = end - rec.in > MAX_REC_MS;
  if (long) end = rec.in + MAX_REC_MS;
  const gms = Math.max(0, end - rec.in);
  let bms = 0;
  for (const b of Array.isArray(rec.brk) ? rec.brk : []) {
    if (!b || !Number.isInteger(b.s)) continue;
    const s = Math.max(b.s, rec.in), e = Math.min(Number.isInteger(b.e) ? b.e : end, end);
    if (e > s) bms += e - s;
  }
  const gross = Math.floor(gms / 60000), brk = Math.min(gross, Math.floor(bms / 60000));
  return { gross, brk, net: gross - brk, open, long };
}

// פיצול דקות נטו של יום: { reg, o1, o2 } (דקות). cfg = cfgOf(...)
function dayOT(net, cfg) {
  const std = Math.round(cfg.std * 60), cap1 = Math.round(cfg.ot1 * 60), n = Math.max(0, Math.floor(net || 0));
  const reg = Math.min(n, std), o1 = Math.min(Math.max(n - std, 0), cap1), o2 = Math.max(n - std - cap1, 0);
  return { reg, o1, o2 };
}

const hmOf = (t) => { const w = TK.wall(t); return String(w.hh).padStart(2, '0') + ':' + String(w.mm).padStart(2, '0'); };
const dayKey = (t) => TK.dayStr(TK.ymdOf(t)); // YYYY-MM-DD בשעון ישראל

// דוח חודשי. recs – רשומות clk (עם id), names – Map uid → שם. → [{ uid, name, days: [{ d, recs, net, brk, reg, o1, o2, open, long }], tot }]
// יום = יום הכניסה (שעון ישראל). משמרת שחוצה חצות נספרת כולה ביום הכניסה.
function monthRep(recs, cfg, now, names) {
  const by = new Map();
  for (const r of recs || []) {
    if (!r || typeof r.who !== 'string' || !Number.isInteger(r.in)) continue;
    const d = dayKey(r.in), m = recMin(r, now);
    const u = by.get(r.who) || by.set(r.who, new Map()).get(r.who);
    const x = u.get(d) || u.set(d, { d, recs: [], net: 0, brk: 0, open: false, long: false }).get(d);
    x.recs.push({ id: r.id, in: r.in, out: Number.isInteger(r.out) ? r.out : null, brk: m.brk, net: m.net, br: typeof r.br === 'string' ? r.br : null, src: typeof r.src === 'string' ? r.src : '', fx: Array.isArray(r.fix) && r.fix.length > 0 });
    x.net += m.net; x.brk += m.brk; if (m.open) x.open = true; if (m.long) x.long = true;
    if (!x.nm && typeof r.name === 'string') x.nm = r.name;
  }
  const out = [];
  for (const [uid, days] of by) {
    const L = [...days.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
    const tot = { days: L.length, net: 0, brk: 0, reg: 0, o1: 0, o2: 0, open: 0, long: 0 };
    let nm = '';
    for (const x of L) {
      Object.assign(x, dayOT(x.net, cfg));
      x.recs.sort((a, b) => a.in - b.in);
      tot.net += x.net; tot.brk += x.brk; tot.reg += x.reg; tot.o1 += x.o1; tot.o2 += x.o2; if (x.open) tot.open++; if (x.long) tot.long++;
      if (!nm && x.nm) nm = x.nm;
      delete x.nm;
    }
    tot.pay = Math.round(tot.reg + tot.o1 * cfg.r1 + tot.o2 * cfg.r2); // "שעות לתשלום" בדקות (משוקלל), לעיון בלבד
    out.push({ uid, name: (names && names.get(uid)) || nm || 'עובד', days: L, tot });
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// "YYYY-MM-DD" + "HH:MM" בשעון ישראל → epoch | null
function atHM(day, hm) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hm || '')) return null;
  const [y, m, d] = day.split('-').map(Number);
  const t = TK.zoned(y, m - 1, d, +hm.slice(0, 2), +hm.slice(3, 5));
  return dayKey(t) === day ? t : null;
}
// טווח החודש "YYYY-MM" בשעון ישראל → [from, to)
function monthRange(m) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m || '')) return null;
  const y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1;
  return [TK.zoned(y, mo, 1, 0, 0), TK.zoned(y, mo + 1, 1, 0, 0)];
}

module.exports = { RANGE_M, MAX_REC_MS, MAX_BRK, CODE_RE, WEAK, DEF, ACTS, stdOf, dist, isPt, nearest, cfgOf, stateOf, recMin, dayOT, hmOf, dayKey, monthRep, atHM, monthRange };
