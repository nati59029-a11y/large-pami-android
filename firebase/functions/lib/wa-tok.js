'use strict';
// אסימון ווצאפ לכל עסק (חיבור אוטומטי – Embedded Signup של Meta). ספרייה בלבד.
// האסימון של העסק נשמר מוצפן (AES-GCM, מפתח נפרד לכל עסק, AAD = הנתיב) ב-private/sec_wa_tok בתוך העסק – אף אחד מהאפליקציה (חוקי private) –
// ולא ב-sec_cfg, כי מנהל־על קורא שם כל מסמך. מפתח ההצפנה: הסוד WA_TOK_KEY (base64 של 32 בתים ומעלה, כמו SEC_SENS_KEY).
//
// tokFor(db, bizId, fallback) → האסימון של העסק, ואם אין / אי אפשר לפענח / המפתח לא מוגדר – ה-fallback (האסימון הגלובלי WA_ACCESS_TOKEN).
// חשוב: כל תקלה כאן מחזירה את ה-fallback ולא זורקת – שליחה שעבדה עד היום ממשיכה לעבוד בדיוק כמו קודם.

const { defineSecret } = require('firebase-functions/params');
const S = require('./sec-sens');
const T = require('./tenant');

const WA_TOK_KEY = defineSecret('WA_TOK_KEY');
const TOK_PATH = 'private/sec_wa_tok';
const sv = (s) => { try { return s.value() || ''; } catch (e) { return ''; } };

const keyOf = () => sv(WA_TOK_KEY);
function seal(bizId, obj, key) { return S.seal(key !== undefined ? key : keyOf(), bizId, TOK_PATH, obj); }
function open(bizId, box, key) { return S.open(key !== undefined ? key : keyOf(), bizId, TOK_PATH, box); }

async function tokFor(db, bizId, fallback, key) {
  try {
    if (!db || typeof bizId !== 'string' || !bizId) return fallback;
    const s = await db.doc(TOK_PATH).get();
    if (!s.exists) return fallback;
    const o = open(bizId, s.get('box'), key);
    return o && typeof o.at === 'string' && o.at ? o.at : fallback;
  } catch (e) { return fallback; }
}
// בתוך הקשר עסק (T.runInBiz / T.scoped) – ה-bizId נלקח מההקשר. bizId מפורש (a.bizId) גובר
async function tokHere(db, fallback, bizId) {
  const sc = T.scope();
  return tokFor(db, bizId || (sc && sc.bizId) || '', fallback);
}

module.exports = { WA_TOK_KEY, TOK_PATH, keyOf, tokFor, tokHere, seal, open };
