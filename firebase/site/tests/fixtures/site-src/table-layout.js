// שלב 4.1: מנוע סידור השולחן (פרק 4.3 ופרק 19 יג באפיון).
// ספרייה טהורה: בלי תלות, בלי מסד ובלי רשת. רצה בדפדפן (העורך, 4.2א) ובשרת (4.3, 4.4), והתוצאה זהה.
// קובץ ESM. בשרת (CommonJS): const L = await import('.../table-layout.js') (בצד הדפדפן: import רגיל).
//
// מערכת הצירים: סנטימטרים. x ימינה, y למטה (כמו ב-SVG). ראש השולחן הוא הפינה השמאלית העליונה של התיבה החוסמת.
//
// מה יש כאן:
//   layoutTable(spec)          ← צורת השולחן, המקומות (לאורך הצדדים החיצוניים בלבד), ומפה שמכסה גם את החיבורים
//   settingLayout(placeSetting) ← סט לסועד: צלחת, סכו"ם, כוס ומפיון, לפי הבחירה (פרק 20.2)
//   napkinSizeWarning(...)     ← אזהרת גודל מפיון (ב14)
//   tableSetQuantities(...)    ← כמויות לפי quantity_rules, אותו חישוב של tableSet.js (שלב 3.1)

// ---------------------------------------------------------------------------------------------
// ערכים מותרים (פרק 20.2). ערך אחר נדחה.
// ---------------------------------------------------------------------------------------------
export const SHAPES = ['rect', 'round', 'het3', 't', 'l']; // מלבני, עגול, ח' (3 שולחנות), T, L
export const GLASS_POSITIONS = ['right_above_knife', 'center', 'left'];
export const NAPKIN_POSITIONS = ['on_plate', 'left', 'in_glass', 'under_cutlery'];
export const NAPKIN_FOLDS = ['flat_rect', 'triangle', 'fan', 'cutlery_pocket', 'roll_ring'];

// כתוביות בעברית (פרק 19 יג) – לשורת הטקסט שהעובד רואה ("סידור מקום: כוס – …; מפיון – …")
export const LABELS_HE = {
  glass: { right_above_knife: 'ימין מעל הסכין', center: 'מרכז מעל הצלחת', left: 'שמאל' },
  napkinPos: { on_plate: 'על הצלחת', left: 'משמאל לצלחת', in_glass: 'בתוך הכוס', under_cutlery: 'מתחת לסכו"ם' },
  fold: { flat_rect: 'מלבן שטוח', triangle: 'משולש', fan: 'מניפה', cutlery_pocket: 'כיס לסכו"ם', roll_ring: 'גליל עם טבעת' },
  shape: { rect: 'מלבני', round: 'עגול', het3: "ח'", t: 'T', l: 'L' },
};

// ---------------------------------------------------------------------------------------------
// קבועים שקל לשנות
// ---------------------------------------------------------------------------------------------
// ב14: אזהרת גודל מפיון. הסף 40 ס"מ למניפה ולכיס סכו"ם (לא מאומת – הערכה של האפיון, לא נמדד במפיון אמיתי).
export const NAPKIN_MIN_SIZE_CM = { fan: 40, cutlery_pocket: 40 };
// הגודל לכל מקום (הנחות של המהנדס, לא מאומתות מול ישיבה אמיתית)
export const DEFAULTS = {
  seatWidthCm: 60,   // רוחב מקום לאורך הקצה
  chairDepthCm: 45,  // עומק הכיסא מקצה השולחן החוצה
  maxDimCm: 2000, minDimCm: 30,
  maxSeats: 200,
  // מידות ברירת מחדל לכל צורה
  rect: { lengthCm: 180, widthCm: 80 },
  round: { diameterCm: 150 },
  het3: { lengthCm: 180, widthCm: 80 },      // 3 שולחנות של 180×80
  t: { lengthCm: 240, widthCm: 80, stemCm: 200 },
  l: { lengthCm: 240, widthCm: 80, stemCm: 100 },
};

export class LayoutError extends Error {
  constructor(code, message) { super(message); this.name = 'LayoutError'; this.code = code; }
}
const fail = (code, msg) => { throw new LayoutError(code, msg); };

const num = (v) => typeof v === 'number' && Number.isFinite(v);
function dim(spec, key, def, d) {
  const v = spec && spec[key] != null ? spec[key] : def;
  if (!num(v) || v < d.minDimCm || v > d.maxDimCm) fail('bad_dimension', `המידה ${key} חייבת להיות בין ${d.minDimCm} ל-${d.maxDimCm} ס"מ`);
  return v;
}

// ---------------------------------------------------------------------------------------------
// צורות: מצולע חיצוני (עם כיוון השעון, y למטה), הצלעות שפנימיות (אסור לשבת בהן), והשולחנות הבודדים
// ---------------------------------------------------------------------------------------------
function outlineFor(shape, spec, d) {
  const def = d[shape] || {};
  if (shape === 'rect') {
    const L = dim(spec, 'lengthCm', def.lengthCm, d), W = dim(spec, 'widthCm', def.widthCm, d);
    return { tables: [{ x: 0, y: 0, w: L, h: W }], poly: [[0, 0], [L, 0], [L, W], [0, W]], inner: [], dims: { lengthCm: L, widthCm: W } };
  }
  if (shape === 'het3') {
    // ח': שני שולחנות-זרוע לאורך (L×W) ושולחן אחד ביניהם, לרוחב (L×W), צמוד לקצה העליון של הזרועות.
    // רוחב כולל L+2W, עומק L. הצלעות שפונות לפתח (3 צלעות) הן הצד הפנימי: אין בהן מקומות.
    const L = dim(spec, 'lengthCm', def.lengthCm, d), W = dim(spec, 'widthCm', def.widthCm, d);
    if (L <= W) fail('bad_dimension', 'בשולחן ח\' הזרוע חייבת להיות ארוכה מרוחבה');
    return {
      tables: [{ x: 0, y: 0, w: W, h: L }, { x: W, y: 0, w: L, h: W }, { x: W + L, y: 0, w: W, h: L }],
      poly: [[0, 0], [L + 2 * W, 0], [L + 2 * W, L], [L + W, L], [L + W, W], [W, W], [W, L], [0, L]],
      inner: [3, 4, 5], // צלעות הפתח
      seams: [{ x1: W, y1: 0, x2: W, y2: W }, { x1: W + L, y1: 0, x2: W + L, y2: W }],
      dims: { lengthCm: L, widthCm: W },
    };
  }
  if (shape === 't') {
    const L = dim(spec, 'lengthCm', def.lengthCm, d), W = dim(spec, 'widthCm', def.widthCm, d), S = dim(spec, 'stemCm', def.stemCm, d);
    if (L <= W) fail('bad_dimension', 'בשולחן T הרוחב חייב להיות קטן מאורך הקרש העליון');
    const sx = (L - W) / 2;
    return {
      tables: [{ x: 0, y: 0, w: L, h: W }, { x: sx, y: W, w: W, h: S }],
      poly: [[0, 0], [L, 0], [L, W], [sx + W, W], [sx + W, W + S], [sx, W + S], [sx, W], [0, W]],
      inner: [], seams: [{ x1: sx, y1: W, x2: sx + W, y2: W }], dims: { lengthCm: L, widthCm: W, stemCm: S },
    };
  }
  if (shape === 'l') {
    const L = dim(spec, 'lengthCm', def.lengthCm, d), W = dim(spec, 'widthCm', def.widthCm, d), S = dim(spec, 'stemCm', def.stemCm, d);
    if (L <= W) fail('bad_dimension', 'בשולחן L הרוחב חייב להיות קטן מאורך הזרוע');
    return {
      tables: [{ x: 0, y: 0, w: L, h: W }, { x: 0, y: W, w: W, h: S }],
      poly: [[0, 0], [L, 0], [L, W], [W, W], [W, W + S], [0, W + S]],
      inner: [], seams: [{ x1: 0, y1: W, x2: W, y2: W }], dims: { lengthCm: L, widthCm: W, stemCm: S },
    };
  }
  return fail('bad_shape', 'צורת שולחן לא מוכרת');
}

// פינה קעורה (פנימית) במצולע עם כיוון השעון ו-y למטה: פנייה שמאלה
function isConcave(poly, i) {
  const a = poly[(i + poly.length - 1) % poly.length], b = poly[i], c = poly[(i + 1) % poly.length];
  return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < 0;
}

// חלוקת n מקומות בין הצלעות לפי הקיבולת של כל אחת (השיטה של השארית הגדולה), דטרמיניסטית
function distribute(n, caps) {
  const total = caps.reduce((a, b) => a + b, 0);
  if (n >= total) return caps.slice();
  const base = caps.map((c) => Math.floor((c * n) / total));
  let left = n - base.reduce((a, b) => a + b, 0);
  const order = caps.map((c, i) => ({ i, r: (c * n) / total - base[i] })).sort((p, q) => q.r - p.r || p.i - q.i);
  for (const o of order) { if (left <= 0) break; if (base[o.i] < caps[o.i]) { base[o.i]++; left--; } }
  return base;
}

const round2 = (v) => Math.round(v * 100) / 100;

// ---------------------------------------------------------------------------------------------
// layoutTable({ shape, seats?, seatWidthCm?, chairDepthCm?, <מידות> })
//   מחזיר: { shape, dims, bbox, tables[], seams[], cloth[], edges[], capacity, seats[], seatCount, warnings[] }
//   seat: { index, x, y (נקודת המקום על קצה השולחן), nx, ny (כיוון החוצה), angleDeg, edge, chair:[4 פינות] }
// ---------------------------------------------------------------------------------------------
export function layoutTable(spec) {
  if (!spec || typeof spec !== 'object') fail('bad_spec', 'חסר תיאור שולחן');
  const d = DEFAULTS;
  const shape = spec.shape;
  if (!SHAPES.includes(shape)) fail('bad_shape', 'צורת שולחן לא מוכרת');
  const seatW = spec.seatWidthCm == null ? d.seatWidthCm : spec.seatWidthCm;
  const depth = spec.chairDepthCm == null ? d.chairDepthCm : spec.chairDepthCm;
  if (!num(seatW) || seatW < 30 || seatW > 120) fail('bad_dimension', 'רוחב מקום חייב להיות בין 30 ל-120 ס"מ');
  if (!num(depth) || depth < 20 || depth > 100) fail('bad_dimension', 'עומק כיסא חייב להיות בין 20 ל-100 ס"מ');
  if (spec.seats != null && (!Number.isInteger(spec.seats) || spec.seats < 0 || spec.seats > d.maxSeats)) fail('bad_seats', `מספר המקומות חייב להיות מספר שלם בין 0 ל-${d.maxSeats}`);

  const warnings = [];
  let out;
  if (shape === 'round') out = layoutRound(spec, d, seatW, depth);
  else out = layoutPolygon(shape, spec, d, seatW, depth);

  const capacity = out.capacity;
  let n = spec.seats == null ? capacity : spec.seats;
  if (n > capacity) { warnings.push({ code: 'over_capacity', requested: n, capacity, message: `בשולחן הזה יש מקום ל-${capacity} סועדים לכל היותר` }); n = capacity; }
  const seats = out.place(n).map((s, i) => ({ index: i, ...s }));
  return { shape, dims: out.dims, bbox: out.bbox, tables: out.tables, seams: out.seams || [], cloth: out.cloth, edges: out.edges || [], capacity, seatCount: seats.length, seats, warnings };
}

function chairBox(x, y, nx, ny, seatW, depth) {
  // מלבן הכיסא: רוחב seatW לאורך הקצה, עומק depth החוצה. פינות לפי הסדר
  const tx = -ny, ty = nx; // כיוון המשיק
  const h = seatW / 2;
  return [
    [x + tx * h, y + ty * h], [x - tx * h, y - ty * h],
    [x - tx * h + nx * depth, y - ty * h + ny * depth], [x + tx * h + nx * depth, y + ty * h + ny * depth],
  ].map(([a, b]) => [round2(a), round2(b)]);
}

function layoutPolygon(shape, spec, d, seatW, depth) {
  const o = outlineFor(shape, spec, d);
  const P = o.poly, m = P.length;
  const edges = [];
  for (let i = 0; i < m; i++) {
    const a = P[i], b = P[(i + 1) % m];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    // כיוון השעון ו-y למטה: "החוצה" הוא ימין של כיוון ההליכה = (-uy, ux)... נבדוק: הצלע העליונה הולכת ימינה (ux=1), והחוצה הוא למעלה (y שלילי)
    const nx = uy, ny = -ux;
    const inner = o.inner.includes(i);
    // בפינה קעורה (פנימית) משאירים חלק ריק בגודל עומק הכיסא, כדי שכיסאות משתי הצלעות לא ייפגשו
    const trimA = isConcave(P, i) ? depth : 0;
    const trimB = isConcave(P, (i + 1) % m) ? depth : 0;
    const usable = Math.max(0, len - trimA - trimB);
    const cap = inner ? 0 : Math.floor(usable / seatW + 1e-9);
    edges.push({ index: i, from: a, to: b, length: round2(len), ux, uy, nx, ny, inner, trimA, usable: round2(usable), capacity: cap });
  }
  const capacity = edges.reduce((s, e) => s + e.capacity, 0);
  const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
  return {
    dims: o.dims, tables: o.tables, seams: o.seams, capacity,
    cloth: P.map((p) => p.slice()), // המפה: המצולע השלם של האיחוד, כך שבחיבורים היא לא "נופלת" פנימה
    bbox: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) },
    edges: edges.map(({ index, from, to, length, inner, capacity: c }) => ({ index, from, to, length, inner, capacity: c })),
    place(n) {
      const per = distribute(n, edges.map((e) => e.capacity));
      const res = [];
      edges.forEach((e, ei) => {
        const k = per[ei];
        if (!k) return;
        const slot = e.usable / k;
        for (let j = 0; j < k; j++) {
          const t = e.trimA + slot * (j + 0.5);
          const x = e.from[0] + e.ux * t, y = e.from[1] + e.uy * t;
          res.push({ x: round2(x), y: round2(y), nx: e.nx, ny: e.ny, angleDeg: round2((Math.atan2(e.ny, e.nx) * 180 / Math.PI + 360) % 360), edge: ei, chair: chairBox(x, y, e.nx, e.ny, seatW, depth) });
        }
      });
      return res;
    },
  };
}

function layoutRound(spec, d, seatW, depth) {
  const D = dim(spec, 'diameterCm', d.round.diameterCm, d);
  const R = D / 2;
  // המקום הפנימי של הכיסא (קצה השולחן) חייב להכיל את רוחב המקום: מיתר של 2R·sin(π/n) ≥ רוחב מקום
  const ratio = seatW / (2 * R);
  const capacity = ratio >= 1 ? 1 : Math.max(1, Math.floor(Math.PI / Math.asin(ratio) + 1e-9));
  return {
    dims: { diameterCm: D }, tables: [{ circle: true, cx: R, cy: R, r: R }], capacity,
    cloth: { circle: true, cx: R, cy: R, r: R }, bbox: { x: 0, y: 0, w: D, h: D },
    place(n) {
      const res = [];
      for (let i = 0; i < n; i++) {
        const a = (-90 + (360 * i) / n) * Math.PI / 180; // המקום הראשון למעלה, ומשם עם כיוון השעון
        const nx = Math.cos(a), ny = Math.sin(a);
        const x = R + nx * R, y = R + ny * R;
        res.push({ x: round2(x), y: round2(y), nx: round2(nx * 1e6) / 1e6, ny: round2(ny * 1e6) / 1e6, angleDeg: round2((a * 180 / Math.PI + 360) % 360), edge: 0, chair: chairBox(x, y, nx, ny, seatW, depth) });
      }
      return res;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// סט לסועד: פריסה במערכת צירים של הסועד. x ימינה של הסועד, y קדימה (מקצה השולחן לכיוון המרכז), במרכז הסט = 0.
// כל פריט: { kind, shape:'rect'|'circle', cx, cy, w, h, layer, on? }. פריטים שמונחים זה על זה מסומנים ב-on (או under),
// ופריטים באותה שכבה לא חופפים.
// ---------------------------------------------------------------------------------------------
// גדלי הפריטים (הנחות של המהנדס, לא מאומתות מול מוצרים אמיתיים)
export const SETTING_SIZES = {
  plate: { w: 26, h: 26 }, fork: { w: 3, h: 19 }, knife: { w: 3, h: 21 }, glass: { w: 8, h: 8 },
  napkinTopView: { w: 6, h: 6 }, // מפיון בתוך כוס: מבט מלמעלה
  napkin: { // טביעת הרגל של המפיון המקופל, לפי הקיפול
    flat_rect: { w: 12, h: 16 }, triangle: { w: 16, h: 8 }, fan: { w: 10, h: 14 }, cutlery_pocket: { w: 10, h: 22 }, roll_ring: { w: 5, h: 18 },
  },
  gapCm: 2,
};
const PLATE_CY = 22;

export function validatePlaceSetting(ps) {
  const errors = [];
  if (!ps || typeof ps !== 'object' || Array.isArray(ps)) return { ok: false, errors: ['placeSetting חסר'] };
  if (!GLASS_POSITIONS.includes(ps.glassPosition)) errors.push('glassPosition');
  if (!NAPKIN_POSITIONS.includes(ps.napkinPosition)) errors.push('napkinPosition');
  if (!NAPKIN_FOLDS.includes(ps.napkinFold)) errors.push('napkinFold');
  return { ok: errors.length === 0, errors };
}

export function settingLayout(ps) {
  const v = validatePlaceSetting(ps);
  if (!v.ok) fail('bad_place_setting', `ערך לא מותר בסידור המקום: ${v.errors.join(', ')}`);
  const S = SETTING_SIZES, g = S.gapCm;
  const items = [];
  const add = (kind, shape, cx, cy, w, h, layer, extra) => { items.push({ kind, shape, cx: round2(cx), cy: round2(cy), w, h, layer, ...extra }); };
  const plateR = S.plate.w / 2;
  add('plate', 'circle', 0, PLATE_CY, S.plate.w, S.plate.h, 0);
  const forkX = -(plateR + g + S.fork.w / 2), knifeX = plateR + g + S.knife.w / 2;
  add('fork', 'rect', forkX, PLATE_CY, S.fork.w, S.fork.h, 1);
  add('knife', 'rect', knifeX, PLATE_CY, S.knife.w, S.knife.h, 1);

  // כוס
  const glassCy = PLATE_CY + plateR + g + S.glass.h / 2 + 2; // מעל הצלחת
  const glassCx = ps.glassPosition === 'center' ? 0 : ps.glassPosition === 'left' ? forkX - S.glass.w / 2 - 1 - 2 : knifeX + 1;
  add('glass', 'circle', glassCx, glassCy, S.glass.w, S.glass.h, 0);

  // מפיון
  const f = S.napkin[ps.napkinFold];
  const np = ps.napkinPosition;
  if (np === 'on_plate') add('napkin', 'rect', 0, PLATE_CY, f.w, f.h, 1, { on: 'plate' });
  else if (np === 'in_glass') add('napkin', 'rect', glassCx, glassCy, S.napkinTopView.w, S.napkinTopView.h, 1, { on: 'glass' });
  else if (np === 'left') add('napkin', 'rect', forkX - S.fork.w / 2 - g - f.w / 2, PLATE_CY, f.w, f.h, 0);
  else add('napkin', 'rect', -(plateR + 0.5 + f.w / 2), PLATE_CY, f.w, f.h, 0, { under: 'fork' }); // מתחת לסכו"ם: צמוד לצלחת, מתחת למזלג (לא על הצלחת)
  return { placeSetting: { glassPosition: ps.glassPosition, napkinPosition: np, napkinFold: ps.napkinFold }, items, text: describePlaceSetting(ps) };
}

// "סידור מקום: כוס – ימין מעל הסכין; מפיון – משולש, על הצלחת" (פרק 19 יג)
export function describePlaceSetting(ps) {
  const v = validatePlaceSetting(ps);
  if (!v.ok) fail('bad_place_setting', `ערך לא מותר בסידור המקום: ${v.errors.join(', ')}`);
  return `סידור מקום: כוס – ${LABELS_HE.glass[ps.glassPosition]}; מפיון – ${LABELS_HE.fold[ps.napkinFold]}, ${LABELS_HE.napkinPos[ps.napkinPosition]}`;
}

// כל הצירופים (3×4×5 = 60), לבדיקות ולתצוגה
export function allPlaceSettings() {
  const out = [];
  for (const glassPosition of GLASS_POSITIONS) for (const napkinPosition of NAPKIN_POSITIONS) for (const napkinFold of NAPKIN_FOLDS) out.push({ glassPosition, napkinPosition, napkinFold });
  return out;
}

// סט לכל המקומות: מחזיר לכל מקום את פריטי הסט במערכת צירי השולחן (סיבוב לפי כיוון המקום)
export function placeSettingsForSeats(seats, ps) {
  const base = settingLayout(ps);
  return seats.map((s) => ({
    seat: s.index,
    items: base.items.map((it) => {
      // x של הסועד פונה לימינו; הוא מביט אל השולחן, כלומר נגד כיוון "החוצה" (nx,ny). ימין של הסועד = (ny, -nx)... מחושב כך שה-y הקדמי הולך פנימה
      const fx = -s.nx, fy = -s.ny;           // קדימה (אל השולחן)
      const rx = -fy, ry = fx;                // ימין של הסועד (מסובב 90° מקדימה)
      return { ...it, x: round2(s.x + rx * it.cx + fx * it.cy), y: round2(s.y + ry * it.cx + fy * it.cy) };
    }),
  }));
}

// ---------------------------------------------------------------------------------------------
// אזהרת גודל מפיון (ב14): רק אם במוצר מוזן sizeCm. בלי מידה אין אזהרה. הסף NAPKIN_MIN_SIZE_CM (לא מאומת).
// product: { sizeCm? , productId?, name? }.  options.napkins: מפיונים אחרים לבחירה [{ productId, name, sizeCm }]
// ---------------------------------------------------------------------------------------------
export function napkinSizeWarning(napkinFold, product, options) {
  if (!NAPKIN_FOLDS.includes(napkinFold)) fail('bad_place_setting', 'צורת קיפול לא מוכרת');
  const min = NAPKIN_MIN_SIZE_CM[napkinFold];
  if (min == null || !product || !num(product.sizeCm) || product.sizeCm <= 0) return null;
  if (product.sizeCm >= min) return null;
  const list = options && Array.isArray(options.napkins) ? options.napkins : [];
  const fit = list.filter((p) => p && num(p.sizeCm) && p.sizeCm >= min).sort((a, b) => a.sizeCm - b.sizeCm)[0] || null;
  return {
    code: 'napkin_too_small', fold: napkinFold, sizeCm: product.sizeCm, minCm: min, suggestedSizeCm: min,
    suggestion: fit ? { productId: fit.productId || null, name: fit.name || null, sizeCm: fit.sizeCm } : null,
    message: `לקיפול "${LABELS_HE.fold[napkinFold]}" מומלץ מפיון של ${min}×${min} ס"מ לפחות. המפיון שנבחר הוא ${product.sizeCm}×${product.sizeCm}.`,
  };
}

// ---------------------------------------------------------------------------------------------
// כמויות. אותו חישוב מדויק של firebase/functions/lib/tableSet.js (שלב 3.1): מספרים שלמים, עיגול כלפי מעלה.
// הספרייה לא יכולה לטעון את tableSet.js (הוא תלוי ב-firebase-admin). בשרת מעבירים את הפונקציה האמיתית:
//   tableSetQuantities(input, { quantityFor: require('./tableSet').quantityFor })
// ובדפדפן משתמשים בעותק שכאן. בדיקה אוטומטית משווה בין השניים (מאות כללים, כולל מקרי קצה).
// ---------------------------------------------------------------------------------------------
const ceilDiv = (a, b) => Math.floor((a + b - 1) / b);
const RULE_TYPES = ['per_guest', 'per_table', 'fixed'];
function amount100(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
  const a = Math.round(v * 100);
  return Math.abs(v * 100 - a) > 1e-6 ? null : a;
}
const validMargin = (v) => (Number.isInteger(v) && v >= 0 && v <= 100 ? v : null);
export function unitsFor(rule, guests, defaultMarginPercent) {
  if (!rule || !RULE_TYPES.includes(rule.ruleType) || !Number.isInteger(guests) || guests < 1) return null;
  const a = amount100(rule.amount);
  if (a === null) return null;
  const m = rule.safetyMarginPercent == null ? (validMargin(defaultMarginPercent) ?? 0) : validMargin(rule.safetyMarginPercent);
  if (m === null) return null;
  let units;
  if (rule.ruleType === 'per_guest') units = ceilDiv(guests * a * (100 + m), 10000);
  else if (rule.ruleType === 'per_table') units = ceilDiv(ceilDiv(guests * 100, a) * (100 + m), 100);
  else units = ceilDiv(a * (100 + m), 10000);
  return Math.max(1, units);
}
export function packsFor(units, unitsPerPack) {
  const per = Number.isInteger(unitsPerPack) && unitsPerPack >= 1 ? unitsPerPack : 1;
  return ceilDiv(units, per);
}
export function quantityFor(rule, guests, unitsPerPack, defaultMarginPercent) {
  if (!rule) { const per = Number.isInteger(unitsPerPack) && unitsPerPack >= 1 ? unitsPerPack : 1; return { units: per, packs: 1 }; }
  const units = unitsFor(rule, guests, defaultMarginPercent);
  if (units === null) return null;
  return { units, packs: packsFor(units, unitsPerPack) };
}

// items: [{ productId, unitsPerPack, rule }]. מספר הסועדים: מספר שלם 1–1000 (כמו buildTableSet).
// מחזיר { guests, lines: [{ productId, units, packs }], skipped: [productId] } (שורה עם כלל פגום מדולגת, לא מנחשים).
// אין כאן מחירים: המחיר תמיד מהשרת (buildTableSet / getCheckoutQuote).
export function tableSetQuantities(input, options) {
  if (!input || !Number.isInteger(input.guests) || input.guests < 1 || input.guests > 1000) fail('bad_guests', 'מספר הסועדים חייב להיות מספר שלם בין 1 ל-1000');
  if (!Array.isArray(input.items) || input.items.length > 50) fail('bad_items', 'רשימת המוצרים חייבת להכיל עד 50 מוצרים');
  const qf = options && typeof options.quantityFor === 'function' ? options.quantityFor : quantityFor;
  const margin = input.defaultMarginPercent;
  const lines = [], skipped = [];
  for (const it of input.items) {
    const q = qf(it.rule || null, input.guests, it.unitsPerPack, margin);
    if (!q) { skipped.push(it.productId); continue; }
    lines.push({ productId: it.productId, units: q.units, packs: q.packs });
  }
  return { guests: input.guests, lines, skipped };
}
