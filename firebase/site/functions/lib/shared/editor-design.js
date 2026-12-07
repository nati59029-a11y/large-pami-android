// שלב 4.2א: מודל העיצוב של עורך השולחן, בלי תלות בדף (ספרייה טהורה, נבדקת גם בשרת).
// כאן: בדיקת קלט (עיצוב שמגיע מקישור, ממכשיר או מהמסד נחשב קלט לא בטוח), המרה למסמך table_designs ובחזרה,
// וקידוד קישור שיתוף (ב20). אין כאן מחיר: המחיר תמיד מהשרת.
import { SHAPES, DEFAULTS, layoutTable, validatePlaceSetting } from './table-layout.js';

export const MAX_ITEMS = 50;          // כמו buildTableSet
export const SHARE_DAYS = 30;          // ב20: תוקף קישור שיתוף
export const DAY_MS = 24 * 3600 * 1000;
export const DEFAULT_PLACE_SETTING = { glassPosition: 'right_above_knife', napkinPosition: 'on_plate', napkinFold: 'triangle' };
export const DIM_KEYS = { rect: ['lengthCm', 'widthCm'], round: ['diameterCm'], het3: ['lengthCm', 'widthCm'], t: ['lengthCm', 'widthCm', 'stemCm'], l: ['lengthCm', 'widthCm', 'stemCm'] };
export const DIM_LABELS = { lengthCm: 'אורך (ס"מ)', widthCm: 'רוחב (ס"מ)', stemCm: 'אורך הזרוע (ס"מ)', diameterCm: 'קוטר (ס"מ)' };
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

export class DesignError extends Error {
  constructor(message) { super(message); this.name = 'DesignError'; }
}
const bad = (m) => { throw new DesignError(m); };

export const defaultDims = (shape) => ({ ...(DEFAULTS[shape] || {}) });

// עיצוב חדש לצורה נתונה: מידות ברירת מחדל, וכל המקומות שנכנסים
export function newDesign(shape = 'rect') {
  const dims = defaultDims(shape);
  const seats = layoutTable({ shape, ...dims }).capacity;
  return { shape, dims, seats, placeSetting: { ...DEFAULT_PLACE_SETTING }, items: [], staging: { drinks: false, rolls: false, salads: false } };
}

// בדיקה ונרמול. מחזיר עיצוב נקי (רק שדות מוכרים), או זורק DesignError בעברית.
export function parseDesign(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad('העיצוב לא תקין');
  const shape = raw.shape;
  if (!SHAPES.includes(shape)) bad('צורת השולחן לא מוכרת');
  const rd = raw.dims && typeof raw.dims === 'object' && !Array.isArray(raw.dims) ? raw.dims : {};
  const dims = {};
  for (const k of DIM_KEYS[shape]) {
    const v = rd[k] == null ? DEFAULTS[shape][k] : rd[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) bad('מידה לא תקינה');
    dims[k] = v;
  }
  const seats = raw.seats;
  if (!Number.isInteger(seats) || seats < 1 || seats > DEFAULTS.maxSeats) bad('מספר המקומות לא תקין');
  const v = validatePlaceSetting(raw.placeSetting);
  if (!v.ok) bad('סידור המקום לא תקין');
  const placeSetting = { glassPosition: raw.placeSetting.glassPosition, napkinPosition: raw.placeSetting.napkinPosition, napkinFold: raw.placeSetting.napkinFold };
  const list = raw.items == null ? [] : raw.items;
  if (!Array.isArray(list) || list.length > MAX_ITEMS) bad('רשימת המוצרים לא תקינה');
  const items = list.map((it) => {
    if (!it || typeof it.productId !== 'string' || !ID_RE.test(it.productId)) bad('מזהה מוצר לא תקין');
    if (it.variantId != null && !(typeof it.variantId === 'string' && ID_RE.test(it.variantId))) bad('מזהה צבע לא תקין');
    return { productId: it.productId, variantId: it.variantId || null };
  });
  const s = raw.staging && typeof raw.staging === 'object' ? raw.staging : {};
  const staging = { drinks: s.drinks === true, rolls: s.rolls === true, salads: s.salads === true };
  let lay;
  try { lay = layoutTable({ shape, seats, ...dims }); } catch (e) { bad(e.message || 'מידות השולחן לא תקינות'); }
  if (lay.capacity < seats) bad(`בשולחן הזה יש מקום ל-${lay.capacity} סועדים לכל היותר`);
  const out = { shape, dims, seats, placeSetting, items, staging };
  if (raw.sourceInspirationId != null) {
    if (typeof raw.sourceInspirationId !== 'string' || !ID_RE.test(raw.sourceInspirationId)) bad('מזהה השראה לא תקין');
    out.sourceInspirationId = raw.sourceInspirationId;
  }
  return out;
}

// ---------- מסמך table_designs (הכללים ב-firestore.rules: validTableDesign) ----------
export function toDesignDoc(design, ownerUid) {
  const d = parseDesign(design);
  const doc = { ownerUid, tableShape: d.shape, dimensions: d.dims, guests: d.seats, layout: { seats: d.seats }, placeSetting: d.placeSetting, items: d.items, staging: d.staging };
  if (d.sourceInspirationId) doc.sourceInspirationId = d.sourceInspirationId;
  return doc;
}
export function fromDesignDoc(doc) {
  if (!doc || typeof doc !== 'object') bad('העיצוב לא תקין');
  return parseDesign({
    shape: doc.tableShape, dims: doc.dimensions, seats: doc.layout && Number.isInteger(doc.layout.seats) ? doc.layout.seats : doc.guests,
    placeSetting: doc.placeSetting, items: doc.items, staging: doc.staging, sourceInspirationId: doc.sourceInspirationId,
  });
}

// ---------- שיתוף (ב20) ----------
// הקישור נושא את העיצוב עצמו (מזהי מוצרים, מידות וסידור – בלי שם, מחיר או פרטים אישיים) ואת זמן היצירה.
// אין שירות חיצוני ואין שמירה בשרת. התוקף (30 יום) נבדק בדפדפן בלבד, ולכן הוא הגבלה נוחה ולא הגנה.
const toB64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (c) => new TextDecoder().decode(Uint8Array.from(atob(c.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)));

export function encodeShare(design, nowMs = Date.now()) {
  const d = parseDesign(design);
  const o = { v: 1, t: nowMs, s: d.shape, m: d.dims, n: d.seats, p: d.placeSetting, i: d.items.map((x) => (x.variantId ? [x.productId, x.variantId] : [x.productId])), g: d.staging };
  if (d.sourceInspirationId) o.q = d.sourceInspirationId;
  return toB64(JSON.stringify(o));
}
// מחזיר { design, createdAt, expiresAt, expired }. קוד פגום ← DesignError.
export function decodeShare(code, nowMs = Date.now()) {
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{8,6000}$/.test(code)) bad('קישור השיתוף לא תקין');
  let o;
  try { o = JSON.parse(fromB64(code)); } catch { bad('קישור השיתוף לא תקין'); }
  if (!o || o.v !== 1 || !Number.isFinite(o.t) || !Array.isArray(o.i)) bad('קישור השיתוף לא תקין');
  const design = parseDesign({
    shape: o.s, dims: o.m, seats: o.n, placeSetting: o.p, staging: o.g, sourceInspirationId: o.q,
    items: o.i.map((x) => (Array.isArray(x) ? { productId: x[0], variantId: x[1] } : null)),
  });
  const expiresAt = o.t + SHARE_DAYS * DAY_MS;
  return { design, createdAt: o.t, expiresAt, expired: nowMs > expiresAt };
}

export function shareText(design, url) {
  const label = { rect: 'מלבני', round: 'עגול', het3: "ח'", t: 'T', l: 'L' }[design.shape];
  return `תראו איך תכננתי את השולחן ב"לארג' פעמי": שולחן ${label}, ${design.seats} מקומות.\n${url}`;
}
export const waLink = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
