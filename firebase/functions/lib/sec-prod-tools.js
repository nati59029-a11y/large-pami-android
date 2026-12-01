'use strict';
// גיטי – רשימת מוצרים, קובץ רשימה ופתק מחיר לדוגמה (1.12.2026, docs/plans/2026-12-01-gitti-products-labels.md). נקרא מ-sec-tools.js (toolsFor / runTool).
//   getProducts     – קריאה בלבד: מוצרים מקטלוג המוצרים (prod + cat), ממוצרי האפייה (bake, t:'p') ומפתקי המחיר למדף (shelf/price, shelf/imp).
//   makeProductList – קובץ PDF של הרשימה (אותו סינון), מהנתונים עצמם – לא מטקסט של המודל.
//   makeShelfLabel  – פתק מחיר לדוגמה (PDF) למוצר אחד שנמצא בנתונים. השם והמחיר – מהנתונים בלבד (אין למודל פרמטר מחיר).
// מתי מוצעים: getProducts – כל מנהל בלי הגבלת סניפים (כמו getStock). שני כלי הקבצים – רק כשכלי המייל פעילים (mailOn), כי הקובץ נועד לצרופה.
// כל מקור נקרא רק כשהתוספת שלו פעילה בעסק (קטלוג: orders/pos; אפייה: bake, ולא בעסק legacy; מדף: shelf). מקור כבוי לא נקרא בכלל (off).
// הקבצים נשמרים ב-sec_att/{id} בתוך העסק (רק השרת קורא וכותב – אין כלל Firestore, ולכן נסגר בכלל האחרון):
//   { by, t, exp (7 ימים), fn, mime:'application/pdf', data (Bytes), n, k:'label'|'list', src }. עד 3 קבצים בתור, עד 30 ביום למנהל (sec_cfg/mail_use.att).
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
const SRC = ['catalog', 'bake', 'shelf'];
const SRCL = { catalog: 'קטלוג המוצרים', bake: 'מוצרי אפייה', shelf: 'פתקי מחיר למדף' };
const OUT_MAX = 200, LIST_MAX = 500, CAND_MAX = 10, ATT_TURN = 3, ATT_DAY = 30, ATT_DAYS = 7, ATT_BYTES = 900 * 1024;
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
  return false;
}

// ---------- קריאה מכל המקורות (משותף לשלושת הכלים) ----------
// a: { category, query, sources }. מחזיר { items:[{ name, price, cat, src, d? }], count, off, catMiss, cats }
async function collect(db, ctx, a, cap) {
  const want = Array.isArray(a.sources) ? SRC.filter((k) => a.sources.includes(k)) : [];
  const srcs = want.length ? want : SRC;
  const catQ = clean(a.category, 80), cTok = toks(catQ), qTok = toks(clean(a.query, 80));
  const out = { items: [], count: 0, srcs, off: [], catMiss: false, cats: null };
  const L = [];
  for (const k of srcs) if (!srcOn(k, ctx)) out.off.push(k);
  const use = (k) => srcs.includes(k) && !out.off.includes(k);
  if (use('catalog')) {
    const [ps, cs] = await Promise.all([db.collection('prod').select('name', 'price', 'cat', 'sub', 'on').limit(3000).get(), db.collection('cat').limit(1000).get()]);
    const C = new Map(cs.docs.map((d) => [d.id, clean(d.get('name'), 60)]));
    let ids = null;
    if (cTok.length) {
      ids = new Set(cs.docs.filter((d) => hitT(cTok, d.get('name'))).map((d) => d.id));
      if (!ids.size && !bakeWord(catQ)) { out.catMiss = true; out.cats = [...new Set([...C.values()].filter(Boolean))].slice(0, 50); }
    }
    for (const d of ps.docs) {
      if (d.get('on') === false) continue;
      const cat = d.get('cat'), sub = d.get('sub');
      if (ids && !(ids.has(cat) || ids.has(sub))) continue;
      const name = clean(d.get('name'), 80);
      if (!name || (qTok.length && !hitT(qTok, name))) continue;
      L.push({ name, price: N(d.get('price')), cat: [C.get(cat), C.get(sub)].filter(Boolean).join(' / '), src: 'catalog' });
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
  // בלי כפילויות (סבב בדיקה 1): אותו שם מנורמל – שורה אחת בלבד, מהמקור הראשון לפי הסדר: קטלוג (מחיר לצרכן), מוצרי אפייה, פתקי מדף
  const seen = new Set();
  for (const it of L) { const k = norm(it.name); if (seen.has(k)) continue; seen.add(k); out.items.push(it); }
  out.count = out.items.length;
  out.items = out.items.slice(0, cap);
  return out;
}

// מוצר אחד לפתק (סבב בדיקה 1): קודם שם זהה (מנורמל) בכל המקורות; רק אם אין – התאמות חלקיות (ואז תמיד שואלים – exact:false).
// אותו שם בכמה מקורות – אחד, לפי הסדר: פתק מדף קיים, הקטלוג, מוצרי האפייה
async function findProduct(db, ctx, q) {
  const qn = norm(q), L = [];
  for (const k of ['shelf', 'catalog', 'bake']) if (srcOn(k, ctx)) L.push(...(await collect(db, ctx, { query: q, sources: [k] }, 50)).items);
  const one = (A) => { const m = new Map(); for (const i of A) if (!m.has(norm(i.name))) m.set(norm(i.name), i); return [...m.values()]; };
  const ex = one(L.filter((i) => norm(i.name) === qn));
  return ex.length ? { items: ex, exact: true } : { items: one(L), exact: false };
}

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
async function saveAtt(db, ctx, o, now) {
  if (!Array.isArray(ctx.attNew)) ctx.attNew = [];
  if (ctx.attNew.length >= ATT_TURN) return { error: 'too-many', note: 'כבר הוכנו ' + ATT_TURN + ' קבצים בתשובה הזו.' };
  if (!o.buf || o.buf.length > ATT_BYTES) return { error: 'too-big', note: 'הקובץ גדול מדי. אפשר לצמצם את הרשימה (קטגוריה או מילה בשם).' };
  if (!(await attTake(db, String(ctx.uid), now))) return { error: 'limit', note: 'הגעת למכסת הקבצים להיום (' + ATT_DAY + ').' };
  const id = 'a' + crypto.randomBytes(10).toString('hex');
  await db.doc('sec_att/' + id).set({ by: String(ctx.uid), t: now, exp: now + ATT_DAYS * 864e5, fn: o.fn, mime: 'application/pdf', data: o.buf, n: o.n, k: o.k, src: o.src });
  await db.collection('sec_log').doc().set({ t: Date.now(), by: String(ctx.uid), who: 'sec', act: 'attMake', ch: 'app', tgt: id, note: o.k + ':' + o.buf.length });
  ctx.attNew.push(id);
  return { id };
}

// ---------- הצהרות (מה המודל רואה) ----------
const S = (props, req) => ({ type: 'object', properties: props, required: req || [] });
const str = (d) => ({ type: 'string', description: d });
const FILTER = { category: str('קטגוריה, למשל "מוצרי אפייה" (לא חובה)'), query: str('מילה בשם המוצר (לא חובה)'), sources: { type: 'array', items: { type: 'string', enum: SRC }, description: 'מקורות: catalog = קטלוג המוצרים, bake = מוצרי אפייה, shelf = פתקי המחיר למדף. ברירת מחדל: כל מה שפעיל' } };
const DECL = {
  getProducts: { description: 'רשימת המוצרים של העסק מהנתונים: קטלוג המוצרים (עם קטגוריות), מוצרי האפייה ופתקי המחיר למדף. סינון לפי קטגוריה ו/או מילה בשם. מחזיר לכל מוצר שם, מחיר, קטגוריה ומקור (עד 200).', parameters: S(FILTER) },
  makeProductList: { description: 'הכנת קובץ PDF של רשימת המוצרים (אותו סינון כמו getProducts), מהנתונים עצמם – כדי לצרף למייל חדש (proposeNewEmail עם attach). מחזיר מזהה קובץ. לא שולח כלום.', parameters: S(FILTER) },
  makeShelfLabel: { description: 'הכנת פתק מחיר לדוגמה (PDF) למוצר אחד, מהנתונים: השם והמחיר כפי שנשמרו (פתק מדף קיים, אחר כך הקטלוג, אחר כך מוצרי האפייה). כמה מוצרים מתאימים או אף אחד – מחזיר רשימת מועמדים ולא יוצר קובץ. מחזיר מזהה קובץ לצירוף למייל (proposeNewEmail עם attach). לא שולח כלום.', parameters: S({ product: str('שם המוצר') }, ['product']) },
};
const NAMES = Object.keys(DECL);
const FILE_TOOLS = ['makeProductList', 'makeShelfLabel'];
// getProducts – תמיד (הקורא toolsFor כבר מסנן מנהל עם הגבלת סניפים). קבצים – רק כשכלי המייל פעילים
const namesFor = (p) => ['getProducts'].concat(p && p.mail === true ? FILE_TOOLS : []);
const SCREEN = { getProducts: '', makeProductList: '', makeShelfLabel: '' };
const LABEL = { getProducts: (a) => 'מוצרים' + (a && typeof a.category === 'string' && a.category.trim() ? ' – ' + clean(a.category, 40) : ''), makeProductList: () => 'קובץ רשימת מוצרים (PDF)', makeShelfLabel: () => 'פתק מחיר לדוגמה (PDF)' };
const WHERE = { getProducts: 'נתוני המוצרים', makeProductList: 'קובץ מנתוני המוצרים', makeShelfLabel: 'קובץ מנתוני המוצרים' };
const NOTE_VAT = 'המחירים כפי שנשמרו בנתונים. אל תזכירי מע"מ, עלות או רווח, אלא אם בעל העסק ביקש במפורש (אם ביקש: כל המחירים – בקטלוג, בפתקי המדף ובמוצרי האפייה – כוללים מע"מ (החלטת בעל העסק 1.12.2026)).';

// ---------- ביצוע ----------
async function run(name, a0, ctx) {
  const a = a0 && typeof a0 === 'object' ? a0 : {};
  const db = T.tdb(), now = ctx.now || Date.now();
  if (FILE_TOOLS.includes(name) && ctx.mailOn !== true) return { error: 'not-available', note: 'הכלי לא זמין' }; // הגנה כפולה: הכלי גם לא מוצע
  switch (name) {
    case 'getProducts': {
      const r = await collect(db, ctx, a, OUT_MAX);
      if (r.off.length === r.srcs.length) return { error: 'not-available', note: 'התוספות של נתוני המוצרים לא פעילות בעסק הזה.' };
      const out = { found: r.count, shown: r.items.length, truncated: r.count > r.items.length, items: r.items.map((i) => ({ name: i.name, price: i.price, category: i.cat, source: SRCL[i.src] })), note: NOTE_VAT + ' לשליחת הרשימה כקובץ במייל – makeProductList.', _at: now };
      if (r.off.length) out.sourcesOff = r.off.map((k) => SRCL[k]);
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
      const cut = r.count > r.items.length; // סבב בדיקה 1: רשימה שנחתכה – מסומן גם בתוצאה וגם בקובץ
      return { file: { id: s.id, name: fn }, products: r.items.length, found: r.count, truncated: cut, note: (cut ? 'שימי לב: בקובץ רק ' + r.items.length + ' מתוך ' + r.count + ' המוצרים – אמרי זאת לבעל העסק והציעי לצמצם (קטגוריה או מילה בשם). ' : '') + 'הקובץ מוכן ולא נשלח. כדי לשלוח – proposeNewEmail עם attach: ["' + s.id + '"]. אל תכתבי "שלחתי".', _at: now };
    }
    case 'makeShelfLabel': {
      const q = clean(a.product, 80);
      if (!q) return { error: 'bad-input', note: 'צריך שם מוצר.' };
      const fp = await findProduct(db, ctx, q), uniq = fp.items;
      if (!uniq.length) return { error: 'not-found', note: 'לא מצאתי בנתונים מוצר בשם הזה – לא נוצר קובץ. שאלי את בעל העסק לשם המדויק.' };
      if (uniq.length > 1 || !fp.exact) return { error: 'ambiguous', candidates: uniq.slice(0, CAND_MAX).map((i) => ({ name: i.name, price: i.price, source: SRCL[i.src] })), note: 'אין מוצר בשם הזה בדיוק, או שיש כמה מתאימים – שאלי את בעל העסק לאיזה מהם להכין פתק. לא נוצר קובץ.' };
      const it = uniq[0];
      const SP = require('./shelf-pdf');
      const buf = await SP.slipPdf({ n: it.name, d: it.d || '', p: it.price });
      const fn = 'פתק מחיר - ' + it.name.slice(0, 60) + '.pdf';
      const s = await saveAtt(db, ctx, { buf, fn, n: it.name, k: 'label', src: { k: it.src, name: it.name, price: it.price } }, now);
      if (s.error) return s;
      return { file: { id: s.id, name: fn }, product: it.name, price: it.price, source: SRCL[it.src], note: (it.price === null ? 'אין מחיר שמור למוצר – בפתק יש מקום ריק למחיר. ' : '') + 'הקובץ מוכן ולא נשלח. כדי לשלוח – proposeNewEmail עם attach: ["' + s.id + '"]. אל תכתבי "שלחתי".', _at: now };
    }
    default: return { error: 'unknown-tool' };
  }
}

module.exports = { DECL, NAMES, FILE_TOOLS, SCREEN, LABEL, WHERE, namesFor, run, collect, findProduct, saveAtt, norm, toks, hitT, bakeWord, srcOn, ATT_RE, ATT_TURN, ATT_DAY, ATT_DAYS, OUT_MAX, LIST_MAX };
