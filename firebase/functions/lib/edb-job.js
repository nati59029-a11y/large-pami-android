'use strict';
// דף אכיל (שלב ג', 7.12.2026): "מפרט העבודה" – מצב העריכה של הטיוטה שנשלחה ללקוח, כדי שהשרת יוכל לתקן אותה לפי תשובת הלקוח ולצייר אותה מחדש.
// טהור (בלי מסד נתונים ובלי רשת). אותו פורמט כמו רשומת הפרויקט באפליקציה (EdbCore.projPack), והנרמול – EdbCore.projUnpack עצמו (lib/edb-core.js, עותק זהה),
// כך שמה שהאפליקציה פותחת ומה שהשרת מצייר – אותם ערכים ואותם גבולות.
//   spec = { v:1, k (פריסה: c12 / full / ... / cu / mx), cu {sh,w,h}, mx? {pages,sd,warn}, ds:[עיצוב – normD], slots:[{d}], cut, gi (התמונה הכללית),
//            imgs:[{ p, w, h, cap, name } | null], sheets (1–5: כמה דפים זהים מכל דף בהדפסה אחרי האישור) }
//   p – איפה הקובץ: 'f0'–'f19' (עד 9.12.2026: f0–f3) = הקובץ המקורי מהמייל (edb_mail/{mid}/{n}); 'x0'–'x79' = קובץ שהשרת שמר (מהאפליקציה בשליחה, או מצורף מהלקוח בתשובה) – edb_mail/{mid}/x{n}.
const C = require('./edb-core');

const IMG_MAX = 64, X_MAX = 80, SHEETS = 5, P_RE = /^(?:f[0-9]|f1[0-9]|x[0-9]{1,2})$/; // 9.12.2026: f0–f19 (עד 20 קבצים במייל)
const okP = (p) => typeof p === 'string' && P_RE.test(p) && (p[0] === 'f' || +p.slice(1) < X_MAX);

// מפרט מהמכשיר / מהמסד → מפרט נקי, או null (פגום / בלי תמונה). כל הערכים בגבולות של normD / normT / mxNorm (דרך projUnpack)
function specNorm(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.imgs) || raw.imgs.length > IMG_MAX) return null;
  const imgs0 = raw.imgs.map((m) => (m && typeof m === 'object' && okP(m.p) && Number.isInteger(m.w) && Number.isInteger(m.h) && m.w > 0 && m.h > 0 && m.w <= 12000 && m.h <= 12000
    ? { id: m.p, name: typeof m.name === 'string' ? m.name : '', w: m.w, h: m.h, cap: Number.isInteger(m.cap) && m.cap > 0 && m.cap <= 12000 ? m.cap : 0 } : null));
  const ps = imgs0.filter(Boolean).map((m) => m.id);
  if (new Set(ps).size !== ps.length) return null; // אותו קובץ פעמיים – לא
  let st;
  try { st = C.projUnpack({ k: raw.k, cu: raw.cu, cut: raw.cut, ds: Array.isArray(raw.ds) ? raw.ds : [], slots: raw.slots, gi: raw.gi, imgs: imgs0, mx: raw.mx }); } catch (e) { return null; }
  if (!st || st.gi < 0 || !st.imgs[st.gi]) return null;
  if (raw.k === 'mx' && st.k !== 'mx') return null; // טיוטה משולבת פגומה – לא "מתקנים" ל-12 עיגולים
  const sheets = Number.isInteger(raw.sheets) && raw.sheets >= 1 && raw.sheets <= SHEETS ? raw.sheets : 1;
  const o = { v: 1, k: st.k, cu: st.cu, ds: st.ds, slots: st.slots, cut: st.cut, gi: st.gi, imgs: st.imgs.map((m) => (m ? { p: m.id, w: m.w, h: m.h, cap: m.cap, name: m.name } : null)), sheets };
  if (st.mx) o.mx = st.mx;
  return JSON.parse(JSON.stringify(o));
}
// הדפים: [{ slots:[{ x, y, w, h, sh, rt?, d }] }] – כמו lay() / build באפליקציה (פריסה קבועה: דף אחד, משבצת בלי עיצוב – העיצוב המשותף 0)
function pagesOf(spec) {
  if (spec.k === 'mx' && spec.mx) {
    let j = 0;
    return spec.mx.pages.map((p) => ({ slots: p.slots.map((q) => ({ x: q.x, y: q.y, w: q.w, h: q.h, sh: q.sh, d: spec.mx.sd[j++] })) }));
  }
  const L = C.layout(spec.k, spec.cu);
  return [{ slots: L.slots.map((q, i) => Object.assign({ x: q.x, y: q.y, w: q.w, h: q.h, sh: L.shape, d: spec.slots[i] && spec.slots[i].d < spec.ds.length ? spec.slots[i].d : 0 }, q.rt ? { rt: 1 } : {})) }];
}
const imgOfD = (spec, d) => (d && d.im != null && spec.imgs[d.im] ? spec.imgs[d.im] : spec.imgs[spec.gi]);
const nPcs = (spec) => pagesOf(spec).reduce((a, p) => a + p.slots.length, 0);
// הטיוטה שהשרת הכין (EM.srvDraft) → מפרט, בדיוק כמו fromPlan באפליקציה (עיצוב חדש לכל פריט: im, x, y, rot). ims[f] = { w, h } (אחרי סיבוב EXIF), null – PDF / לא ירד
function specFromDraft(L, ims) {
  if (!L || !Array.isArray(L.pages) || !L.pages.length) return null;
  const sd = [];
  const pages = L.pages.map((p) => ({ slots: p.slots.map((q) => { sd.push(q.d); return { x: q.x, y: q.y, w: q.w, h: q.h, sh: q.sh }; }) }));
  const imgs = (Array.isArray(ims) ? ims : []).slice(0, 20).map((m, i) => { if (!m || !(m.w > 0 && m.h > 0)) return null; const F = C.fitCap(m.w, m.h, C.CAP); return { p: 'f' + i, w: F.w, h: F.h, cap: C.CAP, name: 'קובץ ' + (i + 1) }; });
  const ds = L.ds.map((x) => Object.assign(C.newD(0), { im: x.f, x: x.x, y: x.y, rot: x.rot }));
  return specNorm({ k: 'mx', cu: { sh: 'c', w: 50, h: 50 }, mx: { pages, sd, warn: [] }, ds, slots: sd.map((d) => ({ d })), cut: false, gi: L.ds[0] ? L.ds[0].f : 0, imgs, sheets: 1 });
}
// חתימת גרסה (לזיהוי "לא השתנה כלום"): FNV-1a על ה-JSON של המפרט הנקי
function specHash(spec) {
  const s = JSON.stringify(spec);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return String(h);
}
// הפריסה הקבועה / החופשית, בעברית קצרה (לתיאור השינויים ולהנחיה למודל)
function layTxt(spec) {
  if (spec.k === 'mx' && spec.mx) return 'טיוטה משולבת: ' + spec.mx.pages.length + ' דפים, ' + nPcs(spec) + ' צורות';
  return C.layTxt(C.layout(spec.k, spec.cu));
}
// עיצוב "פשוט" – רק הזזה וסיבוב של 0 / 90, בלי זום / היפוך / התאמות צבע / הסרת רקע: השרת מצייר אותו בדיוק כמו קודם (tile ב-edb-mail.js)
const simple = (d) => !!d && !(+d.z > 1) && !d.fl && !C.adjNeeded(d) && !d.kc && !d.fr && [0, 90].includes(+d.rot || 0);

module.exports = { C, IMG_MAX, X_MAX, SHEETS, okP, specNorm, pagesOf, imgOfD, nPcs, specFromDraft, specHash, layTxt, simple };
