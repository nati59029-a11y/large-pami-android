'use strict';
// גיטי – רשימת מוצרים, קובץ רשימה ופתק מחיר לדוגמה (1.12.2026, docs/plans/2026-12-01-gitti-products-labels.md). נקרא מ-sec-tools.js (toolsFor / runTool).
//   getProducts     – קריאה בלבד: מוצרים מקטלוג המוצרים (prod + cat), ממוצרי האפייה (bake, t:'p') ומפתקי המחיר למדף (shelf/price, shelf/imp).
//   makeProductList – קובץ PDF של הרשימה (אותו סינון), מהנתונים עצמם – לא מטקסט של המודל.
//   makeShelfLabel  – פתק מחיר לדוגמה (PDF) למוצר אחד שנמצא בנתונים. השם והמחיר – מהנתונים בלבד (אין למודל פרמטר מחיר).
//   makeProductSticker (סבב 2) – מדבקת מוצר להדפסה (PDF) עם הלוגו וחותמת הכשרות (cfg/lbl), לפי תבנית המדבקה של העסק (lbls/main.def, או תבנית בשם –
//                    lblt). השם, המחיר, הברקוד וגודל האריזה – מהנתונים בלבד (קטלוג, אחר כך פתק מדף, אחר כך מוצרי אפייה). הציור – lib/lbl-pdf.js.
//                    "מדבקה" = הכלי הזה; "פתק מחיר / פתק מדף" = makeShelfLabel.
// מתי מוצעים: כל מנהל בלי הגבלת סניפים (כמו getStock) – גם כלי הקבצים, גם בלי כלי המייל (סבב 2: כרטיס "הצגה" בשיחה; עם מייל – גם צרופה).
// כל מקור נקרא רק כשהתוספת שלו פעילה בעסק (קטלוג: orders/pos; אפייה: bake, ולא בעסק legacy; מדף: shelf). מקור כבוי לא נקרא בכלל (off).
// הקבצים נשמרים ב-sec_att/{id} בתוך העסק (רק השרת קורא וכותב – אין כלל Firestore, ולכן נסגר בכלל האחרון):
//   { by, t, exp (7 ימים), fn, mime:'application/pdf' (או xlsx – makeDocument, sec-agent-doc.js), data (Bytes), n, k:'label'|'list'|'sticker'|'doc', src }. עד 3 קבצים בתור, עד 30 ביום למנהל (sec_cfg/mail_use.att).
//   המזהה נכנס ל-ctx.attNew (ונשמר בהודעה – aref), ורק מזהים כאלה אפשר לצרף למייל חדש (proposeNewEmail – sec-mail-tools.js).
// בלי עלות ובלי רווח. בלי מע"מ בתשובה, אלא אם בעל העסק ביקש במפורש (החלטת בעל העסק 3).
const crypto = require('node:crypto');
const T = require('./tenant');

const TZ = 'Asia/Jerusalem';
const dayOf = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ });
const clean = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 80) : '');
// מחיר: מספר, או מחרוזת שהיא מחיר אחד נקי ("39.90", "₪12", "12,90 ש״ח"). טקסט אחר ("2 ב-10", "3/20") – בלי מחיר (סבב בדיקה 1: לא מדביקים ספרות)
const PRICE_RE = /^\s*(?:₪\s*)?(\d{1,7}(?:[.,]\d{1,2})?)\s*(?:₪|ש["״]ח|שח)?\s*$/;
const N = (v) => { const m = typeof v === 'string' ? PRICE_RE.exec(v) : null; const x = typeof v === 'number' ? v : m ? parseFloat(m[1].replace(',', '.')) : NaN; return Number.isFinite(x) && x >= 0 && x < 1e7 ? Math.round(x * 100) / 100 : null; };
const SRC = ['catalog', 'bake', 'shelf', 'manual'];
const SRCL = { catalog: 'קטלוג המוצרים', bake: 'מוצרי אפייה', shelf: 'פתקי מחיר למדף', manual: 'מדבקות (ידני)' }; // manual (סבב 2) – lblp: מוצרים שהוקלדו ידנית במסך הדפסת המדבקות
const OUT_MAX = 20, FULL_N = 20, LIST_MAX = 500, CAND_MAX = 10, ATT_TURN = 3, ATT_DAY = 30, ATT_DAYS = 7, ATT_BYTES = 900 * 1024;
const ATT_RE = /^a[0-9a-f]{20}$/;
const BAKE_CAT = 'מוצרי אפייה';

// ---------- התאמה בעברית: בלי ניקוד וגרשיים, יי→י / וו→ו (אפייה = אפיה), תחיליות ו/ה/ב/ל/מ/ש/כ ----------
const norm = (s) => String(s || '').toLowerCase().replace(/[֑-ׇ"'׳״`]/g, '').replace(/יי/g, 'י').replace(/וו/g, 'ו').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const HE_PRE = /^[והבלמשכ]{1,2}(?=[א-ת]{3,})/;
const STOP = new Set('מוצר מוצרי מוצרים של כל את קטגוריה קטגוריית בקטגוריה מקטגוריה רשימה רשימת'.split(' '));
const toks = (q) => [...new Set(norm(q).split(' ').filter((w) => w.length >= 2 && !STOP.has(w)))].slice(0, 6).map((w) => [...new Set([w, w.replace(HE_PRE, '')])].filter((v) => v.length >= 2));
const hitT = (tk, hay) => { const h = norm(hay); return tk.every((vs) => vs.some((v) => h.includes(v))); };
const bakeWord = (q) => /אפי|מאפ/.test(norm(q)); // "מוצרי אפייה" / "מאפים" – כל מוצרי האפייה (אין להם קטגוריה)

// ---------- תוספות לכל מקור ----------
const legacy = () => !((T.scope() || {}).prefix);
function srcOn(k, ctx) {
  const f = (ctx && ctx.feat) || {};
  if (k === 'catalog') return f.orders === true || f.pos === true;
  if (k === 'bake') return f.bake === true && !legacy();
  if (k === 'shelf') return f.shelf === true;
  if (k === 'manual') return f.showLbl !== false; // מסך הדפסת המדבקות – בלי תוספת; מוסתר רק כשמנהל־על הסתיר אותו
  return false;
}

// ---------- קריאה מכל המקורות (משותף לשלושת הכלים) ----------
// 1.12.2026 (סבב 2, "מוצרי אפייה" החזיר 28 מתוך הרבה יותר): קוראים את כל הקטלוג בדפים (בלי תקרת 3000), קטגוריה שנמצאה כוללת את כל
// הצאצאים שלה (cat.parent, כל עומק), ומוצר שהקטגוריה שלו בכספית (cxItem.ct – fb = בכספית, pd = נשלח וטרם נקלט) מתאימה – נכלל גם כשבאפליקציה הוא בקטגוריה אחרת.
const RD = { PAGE: 1000, MAX: 60000, BY: 300 }; // BY – מעל כמה קטגוריות קוראים את כל הקטלוג (byCat) // תקרת בטיחות בלבד (לא תקרה עסקית). אובייקט – כדי שהבדיקה תוכל להקטין
// סבב בדיקה 1: תוצאה נשמרת ב-ctx לאורך התור (getProducts ואחריו makeProductList – קריאה אחת); cut = הגענו לתקרת הבטיחות
function readAll(db, col, fields, ctx) {
  if (!ctx) return readAll0(db, col, fields, null);
  // המפתח – הנתיב המלא של האוסף (כולל תחילית העסק; T.tdb() מחזיר עטיפה חדשה בכל קריאה). בלי path (מסד מדומה) – לפי זהות המסד
  const C = ctx._prodRd || (ctx._prodRd = new Map()), ref = db.collection(col), tag = typeof ref.path === 'string' ? ref.path : null;
  if (!tag && C.db !== db) { C.clear(); C.db = db; }
  const k = (tag || col) + ':' + (fields || []).join(',');
  if (!C.has(k)) C.set(k, readAll0(db, col, fields, ctx));
  return C.get(k);
}
// קריאה שכבר נעשתה בתור הזה (אותו אוסף ואותם שדות), או null
readAll.cached = (db, col, fields, ctx) => {
  const C = ctx && ctx._prodRd, ref = db.collection(col), tag = typeof ref.path === 'string' ? ref.path : null;
  if (!C || (!tag && C.db !== db)) return null;
  return C.get((tag || col) + ':' + (fields || []).join(',')) || null;
};
async function readAll0(db, col, fields, ctx) {
  const { FieldPath } = require('firebase-admin/firestore');
  const out = [];
  let last = null;
  for (;;) {
    let q = db.collection(col);
    if (fields) q = q.select(...fields);
    q = q.orderBy(FieldPath.documentId());
    if (last) q = q.startAfter(last);
    const s = await q.limit(RD.PAGE).get();
    cnt(ctx, s.docs.length);
    out.push(...s.docs);
    if (s.docs.length < RD.PAGE) break;
    if (out.length >= RD.MAX) { out.cut = true; break; }
    last = s.docs[s.docs.length - 1].id;
  }
  return out;
}
// מונה קריאות (ליומן השרת בלבד – secretary.js): כמה מסמכים נקראו בתור הזה
const cnt = (ctx, n) => { if (ctx) ctx._prodDocs = (ctx._prodDocs || 0) + n; };
const PROD_F = ['name', 'price', 'cat', 'sub', 'on', 'barcode', 'pack'];
const CX_F = ['pid', 'ct.fb', 'ct.pd']; // רק שני שדות הקטגוריה מתוך ct (בלי ab / ai)
// 1.12.2026 (תיקון זמן תגובה): מוצרי הקטגוריות שנמצאו בלבד – where cat/sub in (עד 30 מזהים בשאילתה), בדפים, ועוד מוצרים שהקטגוריה שלהם
// בכספית התאימה (getAll לפי מזהה). אותה תוצאה כמו קריאת כל הקטלוג וסינון: סדר לפי מזהה המסמך, אותה תקרת בטיחות (cut).
// קטלוג שכבר נקרא במלואו בתור הזה – משתמשים בו. הרבה קטגוריות (מעל RD.BY) – קוראים את כל הקטלוג. אינדקס: שדה יחיד (אוטומטי) – אין צורך באינדקס מורכב
function byCat(db, ids, pids, ctx) {
  const full = readAll.cached(db, 'prod', PROD_F, ctx);
  if (full) return full;
  if (ids.size > RD.BY) return readAll(db, 'prod', PROD_F, ctx);
  const C = ctx ? ctx._prodRd || (ctx._prodRd = new Map()) : new Map(), ref = db.collection('prod');
  const k = (typeof ref.path === 'string' ? ref.path : 'prod') + ':by:' + [...ids].sort().join(',') + '|' + [...pids].sort().join(',');
  if (!C.has(k)) C.set(k, byCat0(db, [...ids], pids, ctx));
  return C.get(k);
}
async function byCat0(db, ids, pids, ctx) {
  const { FieldPath } = require('firebase-admin/firestore');
  const M = new Map();
  let cut = false;
  const page = async (f, ch) => {
    let last = null;
    for (;;) {
      let q = db.collection('prod').where(f, 'in', ch).select(...PROD_F).orderBy(FieldPath.documentId());
      if (last) q = q.startAfter(last);
      const s = await q.limit(RD.PAGE).get();
      cnt(ctx, s.docs.length);
      for (const d of s.docs) M.set(d.id, d);
      if (s.docs.length < RD.PAGE) return;
      if (M.size >= RD.MAX) { cut = true; return; }
      last = s.docs[s.docs.length - 1].id;
    }
  };
  for (let i = 0; i < ids.length && !cut; i += 30) { const ch = ids.slice(i, i + 30); await Promise.all([page('cat', ch), page('sub', ch)]); }
  // סבב בדיקה 1: רק מזהה מסמך תקין (בלי '/', לא '.' / '..' / __שמור__) – מזהה פגום מכספית לא מפיל את הכלי
  const miss = pids.filter((id) => typeof id === 'string' && /^[^/]{1,700}$/.test(id) && id !== '.' && id !== '..' && !/^__.*__$/.test(id) && !M.has(id));
  for (let i = 0; i < miss.length && !cut; i += 100) {
    const ss = await db.getAll(...miss.slice(i, i + 100).map((id) => db.doc('prod/' + id)), { fieldMask: PROD_F });
    cnt(ctx, ss.length);
    for (const d of ss) if (d.exists) M.set(d.id, d);
  }
  const out = [...M.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  if (cut) out.cut = true;
  return out;
}
// קטגוריות שנמצאו + כל הצאצאים שלהן (בלי לולאה אינסופית גם אם parent מעגלי)
function withKids(ids, cs) {
  const K = new Map();
  for (const d of cs) { const p = d.get('parent'); if (typeof p === 'string' && p) { if (!K.has(p)) K.set(p, []); K.get(p).push(d.id); } }
  const all = new Set(ids), st = [...ids];
  while (st.length) for (const k of K.get(st.pop()) || []) if (!all.has(k)) { all.add(k); st.push(k); }
  return all;
}
const CX_SEP = '›';
// a: { category, query, sources }. מחזיר { items:[{ name, price, cat, src, d? }], count, off, catMiss, cats, hit:[שמות הקטגוריות שנמצאו], byCat:[{ name, count }] }
async function collect(db, ctx, a, cap) {
  const want = Array.isArray(a.sources) ? SRC.filter((k) => a.sources.includes(k)) : [];
  const srcs = want.length ? want : SRC;
  const catQ = clean(a.category, 80), cTok = toks(catQ), qTok = toks(clean(a.query, 80));
  const out = { items: [], count: 0, srcs, off: [], catMiss: false, cats: null, hit: [], byCat: [], raw: null, partial: false };
  const L = [];
  for (const k of srcs) if (!srcOn(k, ctx)) out.off.push(k);
  const use = (k) => srcs.includes(k) && !out.off.includes(k);
  if (use('catalog')) {
    // 1.12.2026 (תיקון זמן תגובה): עם קטגוריה – קודם הקטגוריות ו-cxItem, ואז רק המוצרים שלהן (byCat); בלי קטגוריה – כל הקטלוג (כמו קודם)
    const cs = await readAll(db, 'cat', null, ctx);
    const C = new Map(cs.map((d) => [d.id, clean(d.get('name'), 60)]));
    const P = new Map(cs.map((d) => [d.id, d.get('parent')]));
    const path = (id) => { const n = [], seen = new Set(); for (let x = id; x && C.has(x) && !seen.has(x) && n.length < 6; x = P.get(x)) { seen.add(x); n.unshift(C.get(x)); } return n.filter(Boolean).join(' / '); };
    let ids = null, cx = null;
    if (cTok.length) {
      const hit = cs.filter((d) => hitT(cTok, d.get('name'))).map((d) => d.id);
      ids = withKids(hit, cs);
      out.hit = [...new Set(hit.map(path).filter(Boolean))];
      // הקטגוריה בכספית (שמות "ראשית›משנית"), כשהיא שונה מהאפליקציה: pid → שם הקטגוריה בכספית שהתאימה
      cx = new Map();
      for (const d of await readAll(db, 'cxItem', CX_F, ctx)) {
        const pid = d.get('pid'), ct = d.get('ct');
        if (typeof pid !== 'string' || !pid || !ct || typeof ct !== 'object') continue;
        for (const v of [ct.pd, ct.fb]) {
          if (typeof v !== 'string' || !v) continue;
          const parts = v.split(CX_SEP).map((x) => clean(x, 40)).filter(Boolean);
          if (parts.some((x) => hitT(cTok, x))) { cx.set(pid, parts.join(' / ')); break; }
        }
      }
      if (!ids.size && !cx.size && !bakeWord(catQ)) { out.catMiss = true; out.cats = [...new Set([...C.values()].filter(Boolean))].slice(0, 50); }
    }
    const ps = ids ? await byCat(db, ids, [...cx.keys()], ctx) : await readAll(db, 'prod', PROD_F, ctx);
    if (ps.cut) out.partial = true;
    for (const d of ps) {
      if (d.get('on') === false) continue;
      const cat = d.get('cat'), sub = d.get('sub');
      const inApp = !ids || ids.has(cat) || ids.has(sub), viaCx = !inApp && cx && cx.has(d.id);
      if (!inApp && !viaCx) continue;
      const name = clean(d.get('name'), 80);
      if (!name || (qTok.length && !hitT(qTok, name))) continue;
      const appCat = sub && C.has(sub) ? (P.get(sub) ? path(sub) : [path(cat), C.get(sub)].filter(Boolean).join(' / ')) : path(cat);
      L.push({ name, price: N(d.get('price')), cat: viaCx ? cx.get(d.id) + ' (בכספית)' : appCat, src: 'catalog', bc: clean(d.get('barcode'), 40), pk: clean(d.get('pack'), 30) }); // bc / pk – רק למדבקה (לא מוחזרים למודל)
    }
  }
  if (use('bake') && (!cTok.length || bakeWord(catQ))) {
    const bs = await db.collection('bake').where('t', '==', 'p').limit(2000).get();
    for (const d of bs.docs) {
      let j = null;
      try { j = JSON.parse(String(d.get('j') || '')); } catch (e) { continue; } // רשומה פגומה – מדלגים
      if (!j || typeof j !== 'object' || j.off) continue;
      const name = clean(j.n, 80);
      if (!name || (qTok.length && !hitT(qTok, name))) continue;
      L.push({ name, price: N(j.sp), cat: BAKE_CAT, src: 'bake' });
    }
  }
  if (use('shelf')) {
    const ss = await db.getAll(db.doc('shelf/price'), db.doc('shelf/imp'));
    for (const s of ss) {
      if (!s.exists) continue;
      let j = null;
      try { j = JSON.parse(String(s.get('data') || '')); } catch (e) { continue; }
      for (const it of (j && Array.isArray(j.items) ? j.items : []).slice(0, 2000)) {
        if (!it || typeof it !== 'object') continue;
        const name = clean(it.n, 80);
        if (!name || (qTok.length && !hitT(qTok, name)) || (cTok.length && !hitT(cTok, name))) continue;
        L.push({ name, price: N(it.p), cat: '', src: 'shelf', d: clean(it.d, 60) });
      }
    }
  }
  if (use('manual')) {
    for (const d of await readAll(db, 'lblp', ['name', 'price', 'barcode', 'pack'], ctx)) {
      const name = clean(d.get('name'), 80);
      if (!name || (qTok.length && !hitT(qTok, name)) || (cTok.length && !hitT(cTok, name))) continue;
      L.push({ name, price: N(d.get('price')), cat: '', src: 'manual', bc: clean(d.get('barcode'), 40), pk: clean(d.get('pack'), 30) });
    }
  }
  // בלי כפילויות (סבב בדיקה 1): אותו שם מנורמל – שורה אחת בלבד, מהמקור הראשון לפי הסדר: קטלוג (מחיר לצרכן), מוצרי אפייה, פתקי מדף
  out.raw = L; // לפני הסרת הכפילויות – למדבקה ולפתק (אותו שם, נתונים שונים)
  const seen = new Set();
  for (const it of L) { const k = norm(it.name); if (seen.has(k)) continue; seen.add(k); out.items.push(it); }
  out.count = out.items.length;
  // כמה מוצרים מכל קטגוריה (כדי שגיטי תגיד לבעל העסק מה נכלל)
  const bc = new Map();
  for (const it of out.items) { const k = it.cat || (it.src === 'shelf' || it.src === 'manual' ? SRCL[it.src] + ' (לפי השם)' : 'בלי קטגוריה'); bc.set(k, (bc.get(k) || 0) + 1); }
  out.byCat = [...bc].map(([name, count]) => ({ name, count })).sort((x, y) => y.count - x.count);
  out.items = out.items.slice(0, cap);
  return out;
}

// מוצר אחד לפתק (סבב בדיקה 1): קודם שם זהה (מנורמל) בכל המקורות; רק אם אין – התאמות חלקיות (ואז תמיד שואלים – exact:false).
// אותו שם בכמה מקורות – אחד, לפי הסדר: פתק מדף קיים, הקטלוג, מוצרי האפייה
async function findProduct(db, ctx, q, order) {
  const qn = norm(q), L = [], R = [];
  for (const k of order || ['shelf', 'catalog', 'bake', 'manual']) if (srcOn(k, ctx)) { const c = await collect(db, ctx, { query: q, sources: [k] }, 50); L.push(...c.items); R.push(...c.raw); }
  const one = (A) => { const m = new Map(); for (const i of A) if (!m.has(norm(i.name))) m.set(norm(i.name), i); return [...m.values()]; };
  const ex = one(L.filter((i) => norm(i.name) === qn));
  if (ex.length) {
    // סבב בדיקה 1: כמה רשומות בקטלוג באותו שם עם ברקוד / מחיר / גודל אריזה שונים – לא בוחרים שרירותית (ברקוד שגוי = מכירה שגויה בקופה)
    const seen = new Map();
    for (const i of R.filter((x) => (x.src === 'catalog' || x.src === 'manual') && norm(x.name) === qn)) { const k = [i.bc || '', i.price, i.pk || ''].join('|'); if (!seen.has(k)) seen.set(k, i); }
    if (seen.size > 1) return { items: [...seen.values()], exact: false, same: true };
  }
  return ex.length ? { items: ex, exact: true } : { items: one(L), exact: false };
}

const candOf = (A) => A.slice(0, CAND_MAX).map((i) => Object.assign({ name: i.name, price: i.price, source: SRCL[i.src] }, i.pk ? { pack: i.pk } : {}, i.d ? { details: i.d } : {}));

// ---------- שמירת קובץ (sec_att) – מכסות ----------
async function attTake(db, uid, now) {
  const ref = db.doc('sec_cfg/mail_use'), d = dayOf(now);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const f = s.exists && s.get('att') && typeof s.get('att') === 'object' && s.get('att')[uid] ? s.get('att')[uid] : {};
    const n = f.d === d ? Number(f.n) || 0 : 0;
    if (n >= ATT_DAY) return false;
    tx.set(ref, { att: { [uid]: { d, n: n + 1 } } }, { merge: true });
    return true;
  });
}
// 2.12.2026 (גיטי כסוכנת, שלב 4 – makeDocument): mime – רשימה סגורה. בלי o.mime – PDF בדיוק כמו קודם; ערך אחר – נדחה (לא נשמר)
const ATT_MIMES = ['application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
async function saveAtt(db, ctx, o, now) {
  if (o.mime !== undefined && !ATT_MIMES.includes(o.mime)) return { error: 'bad-mime', note: 'סוג קובץ לא נתמך.' };
  const mime = o.mime === undefined ? 'application/pdf' : o.mime;
  if (!Array.isArray(ctx.attNew)) ctx.attNew = [];
  if (ctx.attNew.length >= ATT_TURN) return { error: 'too-many', note: 'כבר הוכנו ' + ATT_TURN + ' קבצים בתשובה הזו.' };
  if (!o.buf || o.buf.length > ATT_BYTES) return { error: 'too-big', note: 'הקובץ גדול מדי. אפשר לצמצם את הרשימה (קטגוריה או מילה בשם).' };
  if (!(await attTake(db, String(ctx.uid), now))) return { error: 'limit', note: 'הגעת למכסת הקבצים להיום (' + ATT_DAY + ').' };
  const id = 'a' + crypto.randomBytes(10).toString('hex');
  // 2.12.2026 (החלטת בעל העסק): del – תאריך מחיקה כ-Timestamp, למדיניות TTL של Firestore על קבוצת האוספים sec_att (firestore-ttl-sec-att.yml)
  await db.doc('sec_att/' + id).set({ by: String(ctx.uid), t: now, exp: now + ATT_DAYS * 864e5, del: require('firebase-admin/firestore').Timestamp.fromMillis(now + ATT_DAYS * 864e5), fn: o.fn, mime, data: o.buf, n: o.n, k: o.k, src: o.src });
  // שלב 8ב (החלטה 28.2): קובץ שעובד הכין – בלי שורה ב-sec_log (מנהלים קוראים אותו); הקובץ עצמו ב-sec_att עם by שלו
  if (!ctx.staff) await db.collection('sec_log').doc().set({ t: Date.now(), by: String(ctx.uid), who: 'sec', act: 'attMake', ch: 'app', tgt: id, note: o.k + ':' + o.buf.length });
  ctx.attNew.push(id);
  if (!Array.isArray(ctx.attFiles)) ctx.attFiles = [];
  ctx.attFiles.push({ id, fn: o.fn }); // סבב 2: כרטיס קובץ בתשובה (am.files)
  return { id };
}

// ---------- הצהרות (מה המודל רואה) ----------
const S = (props, req) => ({ type: 'object', properties: props, required: req || [] });
const str = (d) => ({ type: 'string', description: d });
const FILTER = { category: str('קטגוריה, למשל "מוצרי אפייה" (לא חובה)'), query: str('מילה בשם המוצר (לא חובה)'), sources: { type: 'array', items: { type: 'string', enum: SRC }, description: 'מקורות: catalog = קטלוג המוצרים, bake = מוצרי אפייה, shelf = פתקי המחיר למדף, manual = מוצרים שהוקלדו ידנית במסך הדפסת המדבקות. ברירת מחדל: כל מה שפעיל' } };
const DECL = {
  getProducts: { description: 'רשימת המוצרים של העסק מהנתונים: קטלוג המוצרים (עם קטגוריות), מוצרי האפייה ופתקי המחיר למדף. סינון לפי קטגוריה ו/או מילה בשם. קטגוריה כוללת את כל תתי־הקטגוריות שלה ואת המוצרים שהקטגוריה שלהם בכספית מתאימה. מחזיר את מספר המוצרים שנמצאו, 20 הראשונים (שם, מחיר, קטגוריה ומקור; הרשימה המלאה – בקובץ makeProductList), ואת הקטגוריות שנכללו עם מספר המוצרים בכל אחת (categoriesIncluded).', parameters: S(FILTER) },
  makeProductList: { description: 'הכנת קובץ PDF של רשימת המוצרים (אותו סינון כמו getProducts), מהנתונים עצמם. הקובץ מוצג לבעל העסק בשיחה (כפתור "הצגה"), ואם כלי המייל פעילים – אפשר לצרף למייל חדש (proposeNewEmail עם attach). לא שולח כלום.', parameters: S(FILTER) },
  makeShelfLabel: { description: 'פתק מחיר למדף (לא מדבקה): הכנת פתק מחיר לדוגמה (PDF) למוצר אחד, מהנתונים: השם והמחיר כפי שנשמרו (פתק מדף קיים, אחר כך הקטלוג, אחר כך מוצרי האפייה). כמה מוצרים מתאימים או אף אחד – מחזיר רשימת מועמדים ולא יוצר קובץ. הקובץ מוצג לבעל העסק בשיחה (כפתור "הצגה"); עם כלי המייל – אפשר גם לצרף למייל (proposeNewEmail עם attach). לא שולח כלום.', parameters: S({ product: str('שם המוצר') }, ['product']) },
};
DECL.makeProductSticker = { description: 'מדבקת מוצר להדפסה (PDF) – כשבעל העסק מבקש "מדבקה" (למשל "מדבקה עם הלוגו והכשרות"). לפי תבנית המדבקה של העסק (ברירת המחדל, או תבנית בשם שבעל העסק ציין), עם הלוגו וחותמת הכשרות שהוגדרו ב"הגדרות מדבקות". השם, המחיר, הברקוד וגודל האריזה – מהנתונים בלבד. כמה מוצרים מתאימים או אף אחד – מחזיר מועמדים ולא יוצר קובץ. הקובץ מוצג לבעל העסק בשיחה (כפתור "הצגה"); עם כלי המייל – אפשר גם לצרף למייל (proposeNewEmail עם attach). לא שולח כלום. לפתק מחיר למדף – makeShelfLabel. לא ברור אם מדבקה או פתק מדף – שאלי.', parameters: S({ product: str('שם המוצר'), template: str('שם תבנית המדבקה (לא חובה; ברירת מחדל – תבנית ברירת המחדל של העסק)') }, ['product']) };
const NAMES = Object.keys(DECL);
const FILE_TOOLS = ['makeProductList', 'makeShelfLabel', 'makeProductSticker'];
// getProducts והקבצים – לכל מנהל בלי הגבלת סניפים (הקורא toolsFor כבר מסנן). סבב 2 (החלטת בעל העסק): קבצים גם בלי כלי המייל –
// הקובץ מוצג בתשובה בכרטיס "הצגה" (secPrefs op:'attGet', רק למי שהכין). עם כלי המייל – אפשר גם לצרף למייל חדש
const namesFor = () => ['getProducts'].concat(FILE_TOOLS);
// מה לומר אחרי שקובץ נוצר: עם מייל – הדרך לצרף; תמיד – הכרטיס בשיחה
const sentNote = (ctx, id) => 'הקובץ מוכן ולא נשלח, ומוצג מתחת לתשובה עם כפתור "הצגה" (פתיחה, שיתוף והדפסה).' + (ctx.mailOn === true ? ' כדי לשלוח במייל – proposeNewEmail עם attach: ["' + id + '"].' : '') + ' אל תכתבי "שלחתי".';
const SCREEN = { getProducts: '', makeProductList: '', makeShelfLabel: '', makeProductSticker: '' };
const LABEL = { getProducts: (a) => 'מוצרים' + (a && typeof a.category === 'string' && a.category.trim() ? ' – ' + clean(a.category, 40) : ''), makeProductList: () => 'קובץ רשימת מוצרים (PDF)', makeShelfLabel: () => 'פתק מחיר לדוגמה (PDF)', makeProductSticker: () => 'מדבקת מוצר (PDF)' };
const WHERE = { getProducts: 'נתוני המוצרים', makeProductList: 'קובץ מנתוני המוצרים', makeShelfLabel: 'קובץ מנתוני המוצרים', makeProductSticker: 'קובץ מנתוני המוצרים' };
const NOTE_VAT = 'המחירים כפי שנשמרו בנתונים. אל תזכירי מע"מ, עלות או רווח, אלא אם בעל העסק ביקש במפורש (אם ביקש: כל המחירים – בקטלוג, בפתקי המדף ובמוצרי האפייה – כוללים מע"מ (החלטת בעל העסק 1.12.2026)).';

// ---------- ביצוע ----------
async function run(name, a0, ctx) {
  const a = a0 && typeof a0 === 'object' ? a0 : {};
  const db = T.tdb(), now = ctx.now || Date.now();
  if (FILE_TOOLS.includes(name) && (ctx.brLimited === true || !ctx.uid)) return { error: 'not-available', note: 'הכלי לא זמין' }; // הגנה כפולה: הכלי גם לא מוצע
  switch (name) {
    case 'getProducts': {
      const r = await collect(db, ctx, a, OUT_MAX);
      if (r.off.length === r.srcs.length) return { error: 'not-available', note: 'התוספות של נתוני המוצרים לא פעילות בעסק הזה.' };
      // 1.12.2026 (תיקון זמן תגובה – פלט גדול האט את המודל עד חריגת זמן): למודל רק הספירה, סיכום הקטגוריות ו-FULL_N (20) הראשונים.
      // הרשימה המלאה נכנסת רק לקובץ (makeProductList קורא את הנתונים עצמו, מהזיכרון של התור – לא דרך המודל)
      const full = r.items.slice(0, FULL_N);
      const out = { found: r.count, shown: full.length, truncated: r.count > full.length, items: full.map((i) => ({ name: i.name, price: i.price, category: i.cat, source: SRCL[i.src] })), note: NOTE_VAT + ' רשימה כקובץ PDF – makeProductList.', _at: now };
      if (r.count > full.length) out.note += ' ב-items רק ' + full.length + ' הראשונים מתוך ' + r.count + '. עני בקצרה (כמה נמצאו ומאילו קטגוריות, ודוגמאות ספורות) והציעי קובץ עם הרשימה המלאה (makeProductList), בלי להעתיק רשימה.';
      if (r.byCat.length && (a.category || r.byCat.length > 1)) out.categoriesIncluded = r.byCat.slice(0, 30);
      if (r.hit.length > 1) Object.assign(out, { categoriesMatched: r.hit.slice(0, 20), note: out.note + ' כמה קטגוריות התאימו למילים (' + r.hit.slice(0, 8).join(', ') + ') – כולן נכללו. אמרי זאת לבעל העסק ושאלי אם להשאיר רק חלק.' });
      if (a.category && r.byCat.length) out.note += ' אמרי לבעל העסק אילו קטגוריות נכללו וכמה מוצרים בכל אחת (categoriesIncluded); "(בכספית)" = הקטגוריה של המוצר בכספית שונה מזו שבאפליקציה.';
      if (r.off.length) out.sourcesOff = r.off.map((k) => SRCL[k]);
      if (r.partial) Object.assign(out, { partialRead: true, truncated: true, note: out.note + ' הקטלוג גדול מתקרת הקריאה (' + RD.MAX + ' מוצרים) – ייתכן שהרשימה חלקית; אמרי זאת.' });
      if (r.catMiss) Object.assign(out, { categoryNotFound: clean(a.category, 80), categories: r.cats, note: out.note + ' הקטגוריה לא נמצאה בקטלוג – הציגי לבעל העסק את הקטגוריות הקיימות ושאלי.' });
      return out;
    }
    case 'makeProductList': {
      const r = await collect(db, ctx, a, LIST_MAX);
      if (!r.count) return Object.assign({ error: 'no-products', note: 'לא נמצאו מוצרים לפי הסינון הזה – לא נוצר קובץ.' }, r.catMiss ? { categories: r.cats } : {});
      const SP = require('./shelf-pdf');
      const title = 'רשימת מוצרים' + (clean(a.category, 40) ? ' – ' + clean(a.category, 40) : '');
      const buf = await SP.listPdf({ title, at: now, rows: r.items, total: r.count });
      const fn = title.replace(/ – /g, ' - ') + '.pdf';
      const s = await saveAtt(db, ctx, { buf, fn, n: title, k: 'list', src: { cat: clean(a.category, 80), q: clean(a.query, 80), count: r.items.length } }, now);
      if (s.error) return s;
      const cut = r.count > r.items.length || r.partial; // סבב בדיקה 1 (וקטלוג מעל תקרת הקריאה): רשימה שנחתכה – מסומן גם בתוצאה וגם בקובץ
      return { file: { id: s.id, name: fn }, products: r.items.length, found: r.count, truncated: cut, categoriesIncluded: r.byCat.slice(0, 30), note: (r.partial ? 'הקטלוג גדול מתקרת הקריאה – ייתכן שהרשימה חלקית; אמרי זאת. ' : '') + (r.count > r.items.length ? 'שימי לב: בקובץ רק ' + r.items.length + ' מתוך ' + r.count + ' המוצרים – אמרי זאת לבעל העסק והציעי לצמצם (קטגוריה או מילה בשם). ' : '') + sentNote(ctx, s.id), _at: now };
    }
    case 'makeShelfLabel': {
      const q = clean(a.product, 80);
      if (!q) return { error: 'bad-input', note: 'צריך שם מוצר.' };
      const fp = await findProduct(db, ctx, q), uniq = fp.items;
      if (!uniq.length) return { error: 'not-found', note: 'לא מצאתי בנתונים מוצר בשם הזה – לא נוצר קובץ. שאלי את בעל העסק לשם המדויק.' };
      if (fp.same) return { error: 'ambiguous', candidates: candOf(uniq), note: 'יש בקטלוג (או במדבקות הידניות) כמה מוצרים בשם הזה בדיוק, עם מחיר, ברקוד או גודל אריזה שונים – אי אפשר לדעת לאיזה מהם. לא נוצר קובץ. אמרי לבעל העסק ושאלי לאיזה (לפי המחיר / גודל האריזה); כדאי לתת להם בקטלוג שמות שונים.' };
      if (uniq.length > 1 || !fp.exact) return { error: 'ambiguous', candidates: candOf(uniq), note: 'אין מוצר בשם הזה בדיוק, או שיש כמה מתאימים – שאלי את בעל העסק לאיזה מהם להכין פתק. לא נוצר קובץ.' };
      const it = uniq[0];
      const SP = require('./shelf-pdf');
      const buf = await SP.slipPdf({ n: it.name, d: it.d || '', p: it.price });
      const fn = 'פתק מחיר - ' + it.name.slice(0, 60) + '.pdf';
      const s = await saveAtt(db, ctx, { buf, fn, n: it.name, k: 'label', src: { k: it.src, name: it.name, price: it.price } }, now);
      if (s.error) return s;
      return { file: { id: s.id, name: fn }, product: it.name, price: it.price, source: SRCL[it.src], note: (it.price === null ? 'אין מחיר שמור למוצר – בפתק יש מקום ריק למחיר. ' : '') + sentNote(ctx, s.id), _at: now };
    }
    case 'makeProductSticker': {
      const q = clean(a.product, 80);
      if (!q) return { error: 'bad-input', note: 'צריך שם מוצר.' };
      const tp = await stickerTpl(db, clean(a.template, 40));
      if (tp.error) return tp;
      const fp = await findProduct(db, ctx, q, ['catalog', 'manual', 'shelf', 'bake']), uniq = fp.items;
      if (!uniq.length) return { error: 'not-found', note: 'לא מצאתי בנתונים מוצר בשם הזה – לא נוצר קובץ. שאלי את בעל העסק לשם המדויק.' };
      if (fp.same) return { error: 'ambiguous', candidates: candOf(uniq), note: 'יש בקטלוג (או במדבקות הידניות) כמה מוצרים בשם הזה בדיוק, עם מחיר, ברקוד או גודל אריזה שונים – אי אפשר לדעת לאיזה מהם. לא נוצר קובץ. אמרי לבעל העסק ושאלי לאיזה (לפי המחיר / גודל האריזה); כדאי לתת להם בקטלוג שמות שונים.' };
      if (uniq.length > 1 || !fp.exact) return { error: 'ambiguous', candidates: candOf(uniq), note: 'אין מוצר בשם הזה בדיוק, או שיש כמה מתאימים – שאלי את בעל העסק לאיזה מהם להכין מדבקה. לא נוצר קובץ.' };
      const it = uniq[0], br = await stickerBrand(db);
      const buf = await require('./lbl-pdf').stickerPdf({ T: tp.T, it: { name: it.name, price: it.price, code: it.bc || '', pack: it.pk || it.d || '' }, brand: br });
      const fn = 'מדבקה - ' + it.name.slice(0, 60) + '.pdf';
      const s = await saveAtt(db, ctx, { buf, fn, n: it.name, k: 'sticker', src: { k: it.src, name: it.name, price: it.price, tpl: tp.T.name } }, now);
      if (s.error) return s;
      const miss = [br.logo ? '' : 'לוגו', br.stamp ? '' : 'חותמת כשרות'].filter(Boolean);
      return { file: { id: s.id, name: fn }, product: it.name, price: it.price, template: tp.T.name, size: tp.T.w + '×' + tp.T.h + ' מ"מ', logo: !!br.logo, stamp: !!br.stamp, source: SRCL[it.src],
        note: (it.price === null ? 'אין מחיר שמור למוצר – במדבקה אין מחיר. ' : '') + (miss.length ? 'במדבקה אין ' + miss.join(' ו') + (br.off ? ' (הלוגו והכשרות כבויים ב"הגדרות מדבקות")' : ' (לא הוגדרו ב"הגדרות מדבקות")') + ' – אמרי זאת לבעל העסק. ' : '') + sentNote(ctx, s.id), _at: now };
    }
    default: return { error: 'unknown-tool' };
  }
}

// ---------- מדבקה: תבנית ולוגו (סבב 2) ----------
// תבניות: 1..5 המקוריות (תבנית ערוכה עם base מחליפה את המקורית) + "משלך" (lblt בלי base). ברירת המחדל – lbls/main.def ('b1'..'b5' או מזהה), בלי – 1
async function stickerTpl(db, want) {
  const LT = require('./lbl-tpl');
  const [ts, ls] = await Promise.all([db.collection('lblt').limit(LT.LIM.tpls * 2).get(), db.doc('lbls/main').get()]);
  const A = ts.docs.map((d) => LT.tplOk(Object.assign({}, d.data(), { id: d.id }))).filter((t) => t && !t.del);
  const all = [1, 2, 3, 4, 5].map((n) => A.find((t) => t.base === n) || LT.builtin(n)).concat(A.filter((t) => !t.base));
  const names = () => all.map((t) => t.name).slice(0, 30);
  if (want) {
    const wn = norm(want), ex = all.filter((t) => norm(t.name) === wn), tk = toks(want);
    const L = ex.length ? ex : tk.length ? all.filter((t) => hitT(tk, t.name)) : [];
    if (L.length === 1) return { T: L[0] };
    return { error: L.length ? 'ambiguous-template' : 'template-not-found', templates: (L.length ? L : all).map((t) => t.name).slice(0, 30), note: (L.length ? 'כמה תבניות מתאימות' : 'לא מצאתי תבנית מדבקה בשם הזה') + ' – שאלי את בעל העסק איזו מהן. לא נוצר קובץ.' };
  }
  const def = ls.exists ? LT.lblsOk(ls.data()).def : '';
  const m = /^b([1-5])$/.exec(def);
  const tp = m ? all[+m[1] - 1] : A.find((t) => t.id === def) || all[0];
  return tp ? { T: tp } : { error: 'no-template', templates: names(), note: 'לא נמצאה תבנית מדבקה.' };
}
// לוגו וחותמת: cfg/lbl (on:false – בלי). העסק הרגיל (legacy, לארג' פעמי) – הלוגו וחותמת הבד"ץ מ-assets/ כשאין בהגדרה שדה logo / stamp (כמו lpDef באפליקציה)
const IMG_OK = (v) => typeof v === 'string' && v.length <= 40000 && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(v);
async function stickerBrand(db) {
  const s = await db.doc('cfg/lbl').get(), raw = s.exists ? s.data() || {} : {};
  if (raw.on === false) return { off: true, logo: '', stamp: '' };
  const out = { lay: raw.lay === 'bot' ? 'bot' : 'top', logo: IMG_OK(raw.logo) ? raw.logo : '', stamp: IMG_OK(raw.stamp) ? raw.stamp : '' };
  // כמו isLP() באפליקציה: לארג' פעמי (largpeami) בלבד – גם ב-legacy (בלי תחילית) וגם אם יעבור ל-b/largpeami. עסק אחר – לעולם לא
  const sc = T.scope();
  if (legacy() || (sc && sc.bizId === 'largpeami')) {
    const fs = require('node:fs'), path = require('node:path');
    for (const [k, f] of [['logo', 'lp-logo.png'], ['stamp', 'edah-stamp.png']]) if (typeof raw[k] !== 'string') { try { out[k] = fs.readFileSync(path.join(__dirname, '..', 'assets', f)); } catch (e) { /* בלי */ } }
  }
  return out; // בלי לוגו ובלי חותמת – lbl-pdf מצייר בלי פריסת לוגו (כמו באפליקציה)
}

module.exports = { ATT_BYTES, ATT_MIMES, RD, stickerTpl, stickerBrand, readAll, withKids, FULL_N, DECL, NAMES, FILE_TOOLS, SCREEN, LABEL, WHERE, namesFor, run, collect, findProduct, saveAtt, norm, toks, hitT, bakeWord, srcOn, ATT_RE, ATT_TURN, ATT_DAY, ATT_DAYS, OUT_MAX, LIST_MAX };
