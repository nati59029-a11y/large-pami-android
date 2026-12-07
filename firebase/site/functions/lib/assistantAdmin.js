'use strict';
// שלב 3.7ב: כתיבה למקורות של עוזר הצ'אט – שאלות ותשובות (faqs) ומתכונים (recipes). מנהל בלבד (requireManager).
// העוזר (lib/assistant.js) קורא רק מסמכים עם active == true, ותשובה של המנהל היא אצלו "מקור מהימן" – עוברת נרמול בלבד,
// בלי סינון מחירים (החלטת המתאם, 3.7 סבב 3). לכן כאן, בשמירה:
//   - שדות מותרים בלבד, בכל רמה. סוג נבדק (טקסט / רשימה / מספר שלם / כן-לא).
//   - הטקסט מנורמל: NFKC, בלי תווים בלתי נראים ותווי בקרה (\p{C}: Cf – סימני כיוון, תווי תג, רווח ברוחב אפס; Cc; Co; Cn),
//     בלי תווי המילוי של האנגול, ובלי סימנים מצטרפים (\p{M}) – חוץ מניקוד וטעמים בעברית (U+0591–U+05C7).
//   - אורך מרבי אחרי הנרמול – כמו מה שהעוזר קורא (שאלה 300, תשובה 1000, שם מתכון 120, מרכיב / שלב 200, עד 25 מכל אחד).
//   - "מחיקה" = active: false (מחיקה רכה). העוזר לא קורא מסמך כבוי, והרשומה נשארת (אין מחיקה קשה).
//   - תקרה למסמכים פעילים: 50 שאלות ו-30 מתכונים – כמו מספר המסמכים שהעוזר סורק. מעבר לזה שאלה חדשה הייתה "נעלמת".
//   - כל שמירה נרשמת ב-audit_log (faq_create / faq_update / recipe_create / recipe_update), עם לפני ואחרי.
// קלט:  saveFaq({ faqId?, faq: { question, answer, active?, order?, topic? } })
//       saveRecipe({ recipeId?, recipe: { title, ingredients?, steps?, servings?, relatedProductIds?, source?, active? } })
//       בלי מזהה ← מסמך חדש. עם מזהה ← עדכון של מסמך קיים (מסמך שלא קיים – "לא נמצא").
//       השמירה היא של הרשומה המלאה: order / servings שלא נשלחו ← null. topic / source שלא נשלחו ← הערך הקיים (או ברירת מחדל).
// פלט:  { faqId, created } / { recipeId, created }

const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, relPath } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const { requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const C = require('./catalog');
const { demoMark } = require('./demo');
const A = require('./assistant');

const LIMITS = {
  question: 300, answer: 1000, title: 120, item: 200, items: 25, source: 120, products: 5,
  activeFaqs: A.FAQ_SCAN, activeRecipes: A.RECIPE_SCAN,
};
const TOPICS = ['משלוח', 'תשלום', 'הזמנות', 'מאפייה', 'כללי']; // ארכיטקטורה 8 (faqs.topic)
const FAQ_KEYS = ['question', 'answer', 'active', 'order', 'topic'];
const RECIPE_KEYS = ['title', 'ingredients', 'steps', 'servings', 'relatedProductIds', 'source', 'active'];
const nowIso = () => new Date().toISOString();

class FieldErr extends Error {}
const fail = (m) => { throw new FieldErr(m); };

// נרמול של טקסט מהימן לפני שמירה. multiline: שורות נשמרות (בתשובה); אחרת – שורה אחת.
const HANGUL_FILL = /[\u115F\u1160\u3164\uFFA0]/g;
function cleanTrusted(v, label, max, o) {
  const opt = Object.assign({ required: true, multiline: false, min: 1 }, o);
  if (v === undefined || v === null) { if (opt.required) fail(`${label}: חסר ערך`); return null; }
  if (typeof v !== 'string') fail(`${label}: צריך להיות טקסט`);
  if (v.length > max * 4) fail(`${label}: ארוך מדי (עד ${max} תווים)`); // לפני העיבוד – קלט ענק לא מעובד
  let t = v.normalize('NFKC').replace(/\r\n?|[\u2028\u2029\u0085]/g, '\n').replace(/\t/g, ' ');
  t = t.replace(/\p{M}/gu, (c) => (c >= '\u0591' && c <= '\u05C7' ? c : ''));
  t = t.replace(/[^\S\n]/g, ' '); // כל סוגי הרווח ← רווח רגיל
  t = t.replace(/(?!\n)\p{C}/gu, '').replace(HANGUL_FILL, '');
  t = t.normalize('NFC');
  t = opt.multiline
    ? t.split('\n').map((x) => x.replace(/ {2,}/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
    : t.replace(/\s+/g, ' ').trim();
  if (!t) { if (opt.required) fail(`${label}: חסר ערך`); return null; }
  if (t.length < opt.min) fail(`${label}: קצר מדי`);
  if (t.length > max) fail(`${label}: ארוך מדי (עד ${max} תווים)`);
  return t;
}
function strictBool(v, label) { if (typeof v !== 'boolean') fail(`${label}: צריך להיות כן או לא (true / false)`); return v; }
function intOrNull(v, label, lo, hi) {
  if (v === undefined || v === null || v === '') return null;
  if (!Number.isInteger(v) || v < lo || v > hi) fail(`${label}: מספר שלם בין ${lo} ל-${hi}`);
  return v;
}
function textList(v, label, maxItems, maxLen) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) fail(`${label}: צריך להיות רשימה`);
  if (v.length > maxItems) fail(`${label}: עד ${maxItems}`);
  const out = [];
  v.forEach((x, i) => { const t = cleanTrusted(x, `${label} ${i + 1}`, maxLen, { required: false }); if (t) out.push(t); });
  return out;
}
function plainObject(v, label, keys) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(`${label}: חסר או לא תקין`);
  for (const k of Object.keys(v)) if (!keys.includes(k)) fail(`${label}: שדה לא מוכר: ${String(k).slice(0, 40)}`);
  return v;
}
function topLevel(input, idKey, objKey) {
  for (const k of Object.keys(input)) if (![idKey, objKey].includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  return input[idKey] == null ? null : U.id(input[idKey], idKey);
}
// כל השגיאות בבת אחת, כמו בשאר פונקציות השמירה
function collect(fns) {
  const errors = [];
  for (const f of fns) { try { f(); } catch (e) { if (e instanceof FieldErr) errors.push(e.message); else throw e; } }
  if (errors.length) throw U.bad(errors.join(' | '), 'invalid-fields', { errors });
}

// ---- בדיקת הקלט (בלי מסד) – מיוצאת גם לבדיקות היחידה ----
function cleanFaq(f) {
  const out = {};
  collect([
    () => plainObject(f, 'שאלה', FAQ_KEYS),
  ]);
  collect([
    () => { out.question = cleanTrusted(f.question, 'השאלה', LIMITS.question, { min: 2 }); },
    () => { out.answer = cleanTrusted(f.answer, 'התשובה', LIMITS.answer, { multiline: true }); },
    () => { if (f.active !== undefined) out.active = strictBool(f.active, 'פעילה'); },
    () => { out.order = intOrNull(f.order, 'סדר', -999999, 999999); },
    () => { if (f.topic !== undefined && f.topic !== null) { if (!TOPICS.includes(f.topic)) fail(`נושא: אחד מ-${TOPICS.join(' / ')}`); out.topic = f.topic; } },
  ]);
  return out;
}
function cleanRecipe(r) {
  const out = {};
  collect([() => plainObject(r, 'מתכון', RECIPE_KEYS)]);
  collect([
    () => { out.title = cleanTrusted(r.title, 'שם המתכון', LIMITS.title, { min: 2 }); },
    () => { out.ingredients = textList(r.ingredients, 'מרכיב', LIMITS.items, LIMITS.item); },
    () => { out.steps = textList(r.steps, 'שלב', LIMITS.items, LIMITS.item); },
    () => { out.servings = intOrNull(r.servings, 'מספר מנות', 1, 1000); },
    () => {
      const v = r.relatedProductIds == null ? [] : r.relatedProductIds;
      if (!Array.isArray(v) || v.length > LIMITS.products) fail(`מוצרים קשורים: רשימה של עד ${LIMITS.products}`);
      for (const x of v) if (typeof x !== 'string' || !C.ID_RE.test(x)) fail('מוצרים קשורים: מזהה לא תקין');
      out.relatedProductIds = [...new Set(v)];
    },
    () => { if (r.source !== undefined && r.source !== null) out.source = cleanTrusted(r.source, 'מקור', LIMITS.source); },
    () => { if (r.active !== undefined) out.active = strictBool(r.active, 'פעיל'); },
  ]);
  return out;
}

// כמה מסמכים פעילים יש, חוץ מזה שנשמר (בטרנזקציה)
async function activeOthers(tx, db, coll, ownId, max) {
  const s = await tx.get(db.collection(coll).where('active', '==', true).limit(max + 1));
  return s.docs.filter((d) => d.id !== ownId).length;
}

async function saveDoc(request, kind) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  const isFaq = kind === 'faq';
  const id = topLevel(input, isFaq ? 'faqId' : 'recipeId', kind);
  const clean = isFaq ? cleanFaq(input[kind]) : cleanRecipe(input[kind]);
  const db = getFirestore();
  const coll = isFaq ? 'faqs' : 'recipes';
  const ref = id ? db.doc(`${coll}/${id}`) : db.collection(coll).doc();
  return db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (id && !cur.exists) throw new HttpsError('not-found', isFaq ? 'השאלה לא נמצאה' : 'המתכון לא נמצא', { reason: isFaq ? 'no-faq' : 'no-recipe' });
    const old = cur.exists ? cur.data() : {};
    // מוצר קשור – חייב להיות קיים במסד (העוזר בודק שוב, בכל תשובה, שהוא פעיל ולא אזל)
    if (!isFaq && clean.relatedProductIds.length) {
      const snaps = await Promise.all(clean.relatedProductIds.map((p) => tx.get(db.doc('products/' + p))));
      const missing = clean.relatedProductIds.filter((p, i) => !snaps[i].exists);
      if (missing.length) throw new HttpsError('not-found', `מוצר קשור לא נמצא: ${missing.join(', ')}`, { reason: 'no-product', missing });
    }
    const next = Object.assign({}, clean);
    if (next.active === undefined) next.active = cur.exists ? old.active !== false : true;
    if (isFaq && next.topic === undefined) next.topic = TOPICS.includes(old.topic) ? old.topic : 'כללי';
    if (!isFaq && next.source === undefined) next.source = typeof old.source === 'string' && old.source ? old.source : 'העסק';
    const cap = isFaq ? LIMITS.activeFaqs : LIMITS.activeRecipes;
    if (next.active && (await activeOthers(tx, db, coll, ref.id, cap)) >= cap) {
      throw new HttpsError('failed-precondition', `אפשר עד ${cap} ${isFaq ? 'שאלות פעילות' : 'מתכונים פעילים'}. כבו קודם ${isFaq ? 'שאלה' : 'מתכון'} אחר`, { reason: 'too-many-active', max: cap });
    }
    const mark = cur.exists ? {} : await demoMark(db, tx);
    const at = nowIso();
    const after = Object.assign({}, old, next, mark, { updatedBy: who.uid, updatedAt: at }, cur.exists ? {} : { createdAt: at });
    tx.set(ref, after);
    tx.set(db.collection('audit_log').doc(), {
      actorUid: who.uid, action: `${kind}_${cur.exists ? 'update' : 'create'}`, target: relPath(ref), before: cur.exists ? old : null, after, at,
    });
    return { [isFaq ? 'faqId' : 'recipeId']: ref.id, created: !cur.exists };
  });
}

const saveFaq = (request) => saveDoc(request, 'faq');
const saveRecipe = (request) => saveDoc(request, 'recipe');

module.exports = { saveFaq, saveRecipe, cleanFaq, cleanRecipe, cleanTrusted, LIMITS, TOPICS };
