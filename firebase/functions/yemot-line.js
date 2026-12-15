'use strict';
// תוכן שלוחות הקו (ימות המשיח) מתוך האפליקציה – חוזה 5.2-5.4, 5.9, 5.12 (משימה 2026-11-02).
//   publishLineItem – העלאת תוכן (טקסט או הקלטה בכל השלוחות – משימה 2026-11-04): recipes (שלוחה 1, עובד ומנהל), updates (שלוחה 3, עובד ומנהל),
//                     hours (שלוחה 4, מנהל; קבועה, או זמנית עם until), opening (הודעת הפתיחה ivr2:/M1000.<סיומת>, מנהל).
//   removeLineItem  – הורדת פריט שהשרת העלה (מנהל בלבד), או – בשלוחה 4 בלבד – כל קובץ תוכן לפי שם (כולל הקובץ הוותיק 000).
//   listLineFiles   – רשימת קובצי התוכן בשלוחה 4, כפי שהם בקו (מנהל בלבד).
//   getLineState    – הרשימות, המילון והמגבלות לאפליקציה (עובד ומנהל). בלי פנייה לימות. כולל voice (מנוע, ולמנהל – הגבול החודשי).
//   previewVoice    – "שמע קודם" בקול המשוכפל (עובד ומנהל): מחזיר שמע mp3 (base64). נשמר במטמון לשליחה של אותו נוסח.
//   runLineExpiry   – (לא מ-index.js) נקראת מ-expirePromosOnLine כל לילה: מוחקת הודעות זמניות בשלוחה 4 שפג תוקפן.
//   setLineLayout   – (מנהל, משימה 2026-11-17) "כל התוכן בשלוחה אחת": yemot_state/layout { single, ext:'1' }. בלי מסמך = המבנה הרגיל.
//                     השלוחה של כל העלאה חדשה – לפי ההגדרה (lib/yemot-layout.js). מחיקה/הורדה – לפי הנתיב השמור ברשומה.
// עקרונות:
//   * התפקיד נקבע בשרת (requireStaff: admins/staff במסד), לעולם לא משדה שהטלפון שולח.
//   * כל העלאה עוברת: ניקוי ← מילון הגייה ← lib/voice.js. רק voice.js מכיר את סוג הקובץ.
//   * השרת מוחק או דורס רק נתיב שרשום אצלו ב-yemot_items. קובצי 000.*, M* (חוץ מ-M1000 של הפתיחה), ext.ini וכל קובץ אחר – לא נוגעים.
//   * שלוחות 1 ו-3 (היסטוריה, פ4): כל פריט בקובץ חדש, במספר גבוה מכל מה שבשלוחה, כדי שיושמע ראשון. אין מילוי חורים.
//   * שלוחה 4 והפתיחה (החלפה): מעלים קודם את החדש, ורק אחרי הצלחה מוחקים את הקודם – אין רגע שבו השלוחה ריקה.
//   * המפתח של ימות רק בכספת (YEMOT_API_KEY), נשלח רק בכותרת. לא ביומן, לא ברשומה ולא בהודעה. גם טקסט מימות לא מועבר.
//   * אין ניסיון חוזר אוטומטי. ניסיון חוזר = אותו requestId מהאפליקציה (לא מעלה פעמיים, ומשתמש באותו נתיב).

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region'); // שני אזורים (europe-west1 + us-central1) – lib/region.js
const { defineSecret, defineInt, defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const roles = require('./lib/roles');
const T = require('./lib/tenant');
const { inputObject } = roles;
// ריבוי עסקים (שלב 5): פונקציות הקו – רק כשהתוספת yemot מופעלת בעסק, ורק בעסק שמחובר לקו (היום: largpeami בלבד).
// עסק אחר מקבל yemot-not-connected לפני כל פנייה לימות. הנתונים (T.tdb()) בתוך העסק; בשורש ללארג' פעמי במצב legacy.
const requireStaff = (request) => roles.requireStaff(request, { feature: 'yemot', yemotLine: true });
const { YemotError, apiBase, listDir, listDirInfo, downloadFile, deleteFiles } = require('./lib/yemot-client');
const voice = require('./lib/voice');
const { applyLexicon } = require('./lib/lexicon');
const { cleanText, israelDay, addDays, validDay, loadLexicon, ensureLexiconSeed, testFault, LOCK_MS, readCfg } = require('./yemot').shared;
const LY = require('./lib/yemot-layout');

const YEMOT_API_KEY = defineSecret('YEMOT_API_KEY');
const YEMOT_API_BASE = defineString('YEMOT_API_BASE', { default: 'https://www.call2all.co.il/ym/api/', description: 'כתובת ה-API של ימות המשיח' });
const YEMOT_TIMEOUT_MS = defineInt('YEMOT_TIMEOUT_MS', { default: 15000, description: 'זמן המתנה מרבי לכל קריאה לימות' });
const YEMOT_RECIPE_MAX = defineInt('YEMOT_RECIPE_MAX', { default: 2500, description: 'אורך מרבי למתכון (תווים, הערכה)' });
const YEMOT_TEMP_MAX_DAYS = defineInt('YEMOT_TEMP_MAX_DAYS', { default: 60, description: 'הודעה זמנית בשלוחה 4: עד כמה ימים קדימה' });
const YEMOT_REC_MAX_SEC = defineInt('YEMOT_REC_MAX_SEC', { default: 120, description: 'אורך מרבי להקלטה בשלוחת העדכונים (שניות, הערכה)' });

const ITEMS = 'yemot_items';
const LEXICON_DOC = 'yemot_lexicon/main';
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const REC_MAX_BYTES = 2000000;
// הקלטת פתיחה: עד דקה (החלטת המשתמש 04.11). שאר השלוחות: YEMOT_REC_MAX_SEC (120).
const YEMOT_OPENING_REC_MAX_SEC = 60;
// גיבוי שמע שמורד מהקו לפני החלפת פתיחה: עד הגודל הזה (חוזה 5.1, LISTEN_MAX_BYTES)
const LISTEN_MAX_BYTES = 3000000;
const ON_LINE = ['live', 'remove-failed'];

// slot → שלוחה. history = כל פריט נשמר (פ4=היסטוריה בשלוחה 3). replace = פריט פעיל אחד.
// state = מונה המספרים בשלוחה (ונעילת ההחלפה). אין שלוחה 2 כאן: מבצעים עוברים דרך sendPromoToLine.
// audio = מותר לשלוח הקלטה (משימה 2026-11-04: בכל השלוחות). recMaxSec = אורך מרבי מיוחד (פתיחה).
const SLOTS = Object.freeze({
  recipes: { ext: '1', name: 'המתכונים', mode: 'history', managerOnly: false, max: () => YEMOT_RECIPE_MAX.value(), state: 'yemot_state/ext-1', audio: true },
  updates: { ext: '3', name: 'העדכונים', mode: 'history', managerOnly: false, max: () => 800, state: 'yemot_state/ext-3', audio: true },
  // שלוחה 4 (סבב 3): היסטוריה – כל הודעה בקובץ חדש. המנהל מוחק ישנות בעצמו. הודעה זמנית (until) נמחקת בלילה שאחרי.
  // זוכה השבוע (משימה 2026-12-15): מנהל בלבד, היסטוריה (כל שבוע נשאר, החדש ראשון). השלוחה לפי המבנה: 3 ב"שלוחה אחת", אחרת 5 (yemot-layout.js)
  winners: { ext: '5', name: 'זוכה השבוע', mode: 'history', managerOnly: true, max: () => 600, state: 'yemot_state/ext-5', audio: true },
  hours: { ext: '4', name: 'השעות והכתובת', mode: 'history', managerOnly: true, max: () => 600, state: 'yemot_state/ext-4', temporary: true, audio: true },
  opening: { ext: '', name: 'הודעת הפתיחה', mode: 'replace', managerOnly: true, max: () => 600, state: 'yemot_state/structure', fixedName: 'M1000', audio: true, recMaxSec: YEMOT_OPENING_REC_MAX_SEC },
});
const SLOT_NAMES = Object.keys(SLOTS);
const isSlot = (s) => typeof s === 'string' && SLOT_NAMES.includes(s) && Object.hasOwn(SLOTS, s);
// השלוחה והמונה של סוג תוכן לפי מבנה השלוחות (משימה 2026-11-17). במבנה הרגיל – בדיוק SLOTS. הפתיחה – תמיד כמו שהיא.
function slotIn(slot, S0, layout) {
  if (S0.fixedName) return S0;
  const promoExt = String(readCfg().ext);
  const ext = LY.extOf(slot, layout, promoExt);
  return Object.assign({}, S0, { ext, state: LY.counterDoc(ext, promoExt) });
}

// נתיב שהשרת רשאי למחוק: קובץ ממוספר 001-999 בשלוחות 1/3, 000-999 בשלוחה 4 (גם הקובץ הוותיק 000), או קובץ הפתיחה M1000 בשורש.
// תמיד קובץ אחד בנתיב מדויק – אף פעם לא תיקייה. ("כל התוכן בשלוחה אחת" = שלוחה 1, ולכן פריטים לעולם לא בשלוחה 2.)
function safePath(p) {
  const m = /^ivr2:([1345])\/(\d{3})\.[A-Za-z0-9]+$/.exec(String(p || '')); // 5 = זוכה השבוע במבנה הרגיל (משימה 2026-12-15)
  if (m) return m[1] === '4' || Number(m[2]) >= 1;
  return /^ivr2:\/M1000\.[A-Za-z0-9]+$/.test(String(p || ''));
}

const bad = (reason, message, extra) => new HttpsError('invalid-argument', message, Object.assign({ reason }, extra || {}));
const isLocked = (x, nowMs) => !!(x && x.lockAt && nowMs - Date.parse(x.lockAt) < LOCK_MS);
const busy = () => new HttpsError('aborted', 'פעולה אחרת על הקו בטיפול. נסו שוב בעוד רגע.', { reason: 'busy' });
const noKey = () => new HttpsError('failed-precondition', 'הקו הטלפוני עוד לא מחובר בשרת. פנו למנהל.', { reason: 'no-key' });

function israelStamp(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(d || new Date()).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

// ---------------- הקלטה: WAV PCM 16 ביט, מונו, 8000Hz – הבדיקה עצמה ב-lib/voice.js (readRecording / parseWav) ----------------
const recMaxSec = (S) => Math.min(S.recMaxSec || Infinity, YEMOT_REC_MAX_SEC.value());

function validateItem(input) {
  const { requestId, slot, text, audio, source } = input;
  if (typeof requestId !== 'string' || !ID_RE.test(requestId)) throw bad('bad-request-id', 'הבקשה לא תקינה. נסו שוב.');
  if (!isSlot(slot)) throw bad('bad-slot', 'השלוחה לא מוכרת.');
  const S = SLOTS[slot];
  const hasText = text !== undefined && text !== null, hasAudio = audio !== undefined && audio !== null;
  if (hasText === hasAudio) throw bad('bad-input', 'קלט לא תקין');
  if (hasAudio && !S.audio) throw bad('audio-not-allowed', 'אי אפשר לשלוח הקלטה לשלוחה הזו.');
  if (hasAudio && source !== 'recording') throw bad('bad-input', 'קלט לא תקין');
  if (!hasAudio && !['typed', 'scan'].includes(source)) throw bad('bad-input', 'קלט לא תקין');
  // הודעה זמנית (until): רק בשלוחה 4 – גם לטקסט וגם להקלטה (משימה 2026-11-04)
  let until = null;
  if (input.until !== undefined && input.until !== null) {
    if (!S.temporary) throw bad('bad-input', 'קלט לא תקין');
    const today = israelDay(), maxDays = YEMOT_TEMP_MAX_DAYS.value();
    if (!validDay(input.until)) throw bad('bad-date', 'תאריך ההורדה לא תקין.');
    if (input.until < today) throw bad('date-past', 'תאריך ההורדה כבר עבר.');
    if (input.until > addDays(today, maxDays)) throw bad('date-too-far', `אפשר להשאיר הודעה זמנית עד ${maxDays} ימים.`, { max: maxDays });
    until = input.until;
  }
  if (hasAudio) {
    const { buf, durationSec } = voice.readRecording(audio, recMaxSec(S), REC_MAX_BYTES);
    return { requestId, slot, S, kind: 'audio', source, buf, durationSec, text: null, title: 'הקלטה ' + israelStamp(), until };
  }
  if (typeof text !== 'string') throw bad('empty-text', 'הנוסח ריק. כתבו מה יוקרא בקו.');
  const clean = cleanText(text);
  if (!clean) throw bad('empty-text', 'הנוסח ריק. כתבו מה יוקרא בקו.');
  const max = S.max();
  if (clean.length > max) throw bad('text-too-long', `הנוסח ארוך מדי (עד ${max} תווים).`, { max });
  const first = cleanText(text.split(/\r?\n/).find((l) => cleanText(l)) || clean);
  return { requestId, slot, S, kind: 'text', source, text: clean, title: first.slice(0, 60), until };
}

function context(key, base) {
  if (!key) throw noKey();
  try { return { key, base: apiBase(base), timeoutMs: YEMOT_TIMEOUT_MS.value() }; } catch (e) {
    logger.error('yemot-line: bad api base', { reason: e.code });
    throw noKey();
  }
}

// מספר חדש בשלוחה: max(nextNum, 1 + המספר הגבוה בשלוחה), מ-001. אין מילוי חורים. מעל 999: line-full.
// הרשימה נקראת מהקו בכל פעם; המונה בטרנזקציה מונע ששתי בקשות במקביל יקבלו אותו מספר.
async function allocate(db, ctx, S, itemRef, rendered) {
  const names = await listDir(ctx, S.ext);
  let maxOn = 0;
  for (const n of names) { const m = /^(\d{3})\.[A-Za-z0-9]+$/.exec(n); if (m) maxOn = Math.max(maxOn, Number(m[1])); }
  const stateRef = db.doc(S.state);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(stateRef);
    const nextNum = (s.exists && Number(s.get('nextNum'))) || 1;
    const recent = (s.exists && Array.isArray(s.get('recent')) ? s.get('recent') : []).map(Number);
    const n = Math.max(nextNum, maxOn + 1, 1);
    if (n > 999) throw new HttpsError('resource-exhausted', 'אין מקום לעוד קבצים בשלוחה. פנו למנהל.', { reason: 'line-full' });
    const file = voice.fileName(n, rendered);
    const now = new Date().toISOString();
    tx.set(stateRef, { nextNum: n + 1, recent: recent.concat(n).slice(-20), updatedAt: now }, { merge: true });
    tx.update(itemRef, { file, path: voice.pathOf(S.ext, file), updatedAt: now });
    return file;
  });
}

// ההודעה אחרי העלאה – עם מספר השלוחה שאליה עלה בפועל (במבנה הרגיל: 1, 3, 4 – כמו קודם)
const DONE_MSG = {
  recipes: (ext) => `המתכון עלה לקו (שלוחה ${ext}), ויושמע ראשון.`,
  updates: (ext) => `העדכון עלה לקו (שלוחה ${ext}), ויושמע ראשון.`,
  winners: (ext) => `ההודעה על זוכה השבוע עלתה לקו (שלוחה ${ext}), ותושמע ראשונה.`,
  hours: (ext) => `ההודעה עלתה לשלוחה ${ext}, ותושמע ראשונה.`,
  opening: () => 'הודעת הפתיחה עודכנה בקו.',
};

// ---------------- שמע שמור וגיבוי הפתיחה (משימה 2026-11-04, חוזה 5.3, 5.5.1) ----------------
// עותק של השמע שעלה לקו. כשל – audioError:'save-failed' ואזהרה 'audio-not-saved' (לא נכשלים בגללו).
async function keepAudio(ref, relBase, rendered, warnings, requestId) {
  const a = voice.savedAudioOf(rendered);
  if (!a) return false;
  try {
    await ref.update(await voice.saveLineAudio(`${relBase}.${a.ext}`, a.buf, a.mime));
    return true;
  } catch (e) {
    logger.warn('yemot-line: audio not saved', { reason: 'audio-not-saved', requestId });
    try { await ref.update({ audioError: 'save-failed' }); } catch (e2) { /* */ }
    if (!warnings.includes('audio-not-saved')) warnings.push('audio-not-saved');
    return false;
  }
}

class BackupError extends Error { constructor(code) { super('backup:' + code); this.code = code; } }
// החלטת המתאם (04.11, "דורש החלטה" 1 בחוזה): אפשרות ב' – פתיחה קודמת בקובץ שמע שנדרסת באותו שם רק אם יש לה עותק שמע אמיתי:
// שמע שמור ב-Storage, או הורדה מוצלחת מהקו (DownloadFile) ← בדיקה ← שמירה. אחרת – BackupError, והפתיחה לא מוחלפת.
// פתיחה קודמת בקובץ טקסט: הטקסט ברשומה הוא עותק מלא – אין מה להוריד. פתיחה קודמת שכבר לא בקו – אין מה לאבד.
// אם המשתמש יבחר באפשרות א' (גיבוי של הנוסח בלבד, אחרי אישור): השינוי הוא רק במקום המסומן "אפשרות א'" למטה –
//   כשההורדה נכשלת, ולרשומה הקודמת יש text, ובבקשה acceptTextBackup===true – לסמן ברשומה הקודמת backupKind:'text' ולהמשיך (continue) במקום לזרוק.
// הפתיחות הקודמות של האפליקציה (בקו) בקובץ שמע שההעלאה החדשה **תדרוס באותו שם** (target) – רק מהמסד, בלי פנייה לימות.
// סבב תיקון 1 (החלטת המתאם, לפי חוזה 5.5.1): גיבוי חובה רק בדריסה באותו נתיב. החלפה לנתיב אחר (למשל פתיחה בקול הממוחשב) – כמו היום.
async function audioOpenings(db, v, target) {
  return (await db.collection(ITEMS).where('slot', '==', 'opening').get()).docs
    .filter((d) => d.id !== v.requestId && ON_LINE.includes(d.get('status')) && d.get('path') === target && voice.isAudioFile(target));
}
// required (הבהרת המתאם, סבב תיקון 1): גיבוי חובה רק בהקלטת פתיחה, או כשלקודמת אין נוסח ברשומה.
// נוסח (קול משוכפל) שדורס פתיחה קודמת שיש לה נוסח: מנסים לשמור עותק שמע; אם נכשל – ממשיכים עם הנוסח בלבד
// (ההחזרה = הקראה מחדש, החלטה 4), מסמנים ברשומה הקודמת audioError:'backup-failed', ומחזירים אזהרה 'opening-backup-text-only'.
async function backupOpening(ctx, prev, files, isRecording, warnings) {
  const done = [];
  for (const d of prev) {
    const p = d.get('path');
    const onLine = files.find((f) => f.name === p.split('/').pop());
    if (!onLine) continue;
    if (d.get('audioPath')) {
      let size = null;
      try { size = await voice.lineAudioSize(d.get('audioPath')); } catch (e) { size = null; }
      if (size > 0) continue; // יש כבר עותק שמור
    }
    if (!safePath(p)) throw new BackupError('unsafe-path');
    const textOnly = !isRecording && typeof d.get('text') === 'string' && d.get('text').trim() !== '';
    let saved;
    try {
      let buf;
      try {
        buf = await downloadFile(ctx, p, LISTEN_MAX_BYTES);
        if (buf.length < 44 || buf.toString('latin1', 0, 4) !== 'RIFF') throw new BackupError('not-wav');
        if (onLine.size !== null && onLine.size !== buf.length) throw new BackupError('size-mismatch');
      } catch (e) {
        // אפשרות א' (לא פעילה): כאן – גיבוי של הנוסח בלבד גם בהקלטת פתיחה, רק אחרי אישור מפורש של המשתמש בבקשה.
        throw e instanceof BackupError ? e : new BackupError(e instanceof YemotError ? 'download-' + e.code : 'download-internal');
      }
      try { saved = await voice.saveLineAudio(`items/${d.id}.wav`, buf, 'audio/wav'); } catch (e) { throw new BackupError('save-failed'); }
    } catch (e) {
      if (!textOnly) throw e;
      logger.warn('yemot-line: opening backup text only', { reason: 'opening-backup-text-only', code: e.code, id: d.id });
      await d.ref.update({ audioError: 'backup-failed', updatedAt: new Date().toISOString() });
      if (!warnings.includes('opening-backup-text-only')) warnings.push('opening-backup-text-only');
      continue;
    }
    await d.ref.update(Object.assign(saved, { updatedAt: new Date().toISOString() }));
    done.push(d.id);
  }
  return done;
}

// ---------------- publishLineItem ----------------
// pre (שלב 5, רק מ-restoreLineItem בתוך השרת – לא מהטלפון): { v, engine?, rendered?, recEngine?, restoredFrom }.
// התוכן כבר נבדק ונטען מהרשומה המקורית. כל השאר (הרשאה, נעילה, מספור חדש, גיבוי פתיחה, כפילות) – אותו מסלול בדיוק.
async function publishItem(request, key, base, pre) {
  const who = await requireStaff(request);
  const input = inputObject(request);
  const v = pre ? pre.v : validateItem(input);
  let S = v.S;
  if (S.managerOnly && who.role !== 'manager') {
    throw new HttpsError('permission-denied', `רק מנהל יכול לשנות את ${S.name}.`, { reason: 'slot-manager-only' });
  }
  // מנוע הקול: בלי engine = המוגדר בשרת (הקול המשוכפל); engine=tts = המשתמש בחר "שלח בקול הממוחשב". הקלטה – תמיד כמו שהיא.
  const engine = pre && pre.engine ? pre.engine : voice.pickEngine(input.engine);
  if (!engine) throw bad('bad-input', 'קלט לא תקין');
  const ctx = context(key, base);
  const db = T.tdb();
  // השלוחה שאליה הפריט עולה עכשיו (מבנה השלוחות, משימה 2026-11-17)
  S = slotIn(v.slot, v.S, await LY.loadLayout(db));
  // ההקראה עצמה (שעולה כסף בקול המשוכפל) נוצרת רק אחרי בדיקת הכפילות והנעילה – שלב 2 למטה
  let spoken = null, rendered = null;
  // החזרה (שלב 5) עם שמע שמור: מעלים את אותו שמע בדיוק, בלי הקראה (ובלי עלות). הנוסח ברשומה נשאר כמו במקור.
  if (pre && pre.rendered) { rendered = pre.rendered; spoken = v.kind === 'text' ? (pre.spoken || null) : null; }
  else if (v.kind === 'text') spoken = applyLexicon(v.text, await loadLexicon(db));
  else rendered = voice.fromRecording(v.buf);
  const ext = rendered ? rendered.ext : voice.extFor(engine);

  const itemRef = db.doc(`${ITEMS}/${v.requestId}`);
  const slotRef = S.mode === 'replace' ? db.doc(S.state) : null; // החלפה אחת בכל רגע בשלוחה
  const reply = (x, extra) => Object.assign({ ok: true, id: v.requestId, slot: v.slot, file: x.file, path: x.path, kind: x.kind, replaced: null, spoken: x.spoken == null ? null : x.spoken, duplicate: false }, extra);

  // 1. טרנזקציה: כפילות, נעילה, ורשומה "uploading"
  const plan = await db.runTransaction(async (tx) => {
    const s = await tx.get(itemRef);
    const l = slotRef ? await tx.get(slotRef) : null;
    const x = s.exists ? s.data() : null;
    const nowMs = Date.now();
    if (x && (x.slot !== v.slot || x.byUid !== who.uid)) throw bad('bad-request-id', 'הבקשה לא תקינה. נסו שוב.');
    if (x && ['live', 'replaced', 'removed', 'remove-failed'].includes(x.status)) return { kind: 'duplicate', x };
    if (isLocked(x, nowMs)) throw busy();
    if (l && l.exists && isLocked(l.data(), nowMs) && l.get('lockReq') !== v.requestId) throw busy();
    const now = new Date(nowMs).toISOString();
    // ניסיון חוזר אחרי כשל: אותו נתיב (גם אם ייתכן שהקובץ כבר עלה), כל עוד הסיומת לא השתנתה – ורק באותה שלוחה (משימה 2026-11-17)
    const keepPath = !!(x && x.path && voice.extOf(x.path) === ext && LY.dirOf(x.path) === S.ext);
    const rec = {
      slot: v.slot, ext: S.ext, kind: v.kind, source: v.source, title: v.title, text: v.text, spoken,
      durationSec: v.kind === 'audio' ? v.durationSec : null, engine: v.kind === 'audio' ? (pre && pre.recEngine) || 'recording' : engine, status: 'uploading', error: null,
      until: v.until || null, temporary: !!v.until,
      uncertain: keepPath ? !!x.uncertain : false, byUid: who.uid, byRole: who.role, updatedAt: now, lockAt: now, lockReq: v.requestId,
    };
    if (!keepPath) { rec.file = null; rec.path = null; }
    if (!x) Object.assign(rec, { createdAt: now, replacedBy: null, removedAt: null, removedBy: null });
    if (pre && pre.restoredFrom) rec.restoredFrom = pre.restoredFrom;
    tx.set(itemRef, rec, { merge: true });
    if (slotRef) tx.set(slotRef, { lockAt: now, lockReq: v.requestId, updatedAt: now }, { merge: true });
    return { kind: 'work', keepPath, x };
  });
  if (plan.kind === 'duplicate') return reply(plan.x, { duplicate: true, message: 'הפריט הזה כבר נשלח לקו.' });

  const stamp = () => new Date().toISOString();
  const unlockSlot = async () => {
    if (!slotRef) return;
    try {
      await db.runTransaction(async (tx) => { const l = await tx.get(slotRef); if (l.exists && l.get('lockReq') === v.requestId) tx.update(slotRef, { lockAt: null, lockReq: null, updatedAt: stamp() }); });
    } catch (e) { logger.error('yemot-line: unlock failed', { reason: 'unlock-failed' }); }
  };
  const fail = async (code, uncertain) => {
    await itemRef.update({ status: 'failed', uncertain: !!uncertain, error: code, lockAt: null, lockReq: null, updatedAt: stamp() });
    await unlockSlot();
  };

  try {
    // 2א. הפתיחה – לפני ההקראה (כדי לא לשלם לחינם) ולפני ההעלאה (ההחלפה דורסת באותו נתיב):
    //   (1) לא דורסים הקלטת פתיחה ישנה (M1000.wav) שלא הועלתה מהאפליקציה (opening-legacy-file, בלי שינוי);
    //   (2) פתיחה קודמת של האפליקציה בקובץ שמע, בלי שמע שמור – קודם גיבוי מהקו ל-Storage (backupOpening). אין גיבוי ← לא מחליפים.
    let backedUp = [];
    const warnings = [];
    const prevAudio = S.fixedName ? await audioOpenings(db, v, voice.pathOf(S.ext, voice.fileName(S.fixedName, { ext }))) : [];
    // קריאת התיקייה רק כשצריך (כמו קודם: פתיחה בשמע; ובנוסף – כשיש פתיחה קודמת בשמע לגבות)
    if (S.fixedName && ((!plan.keepPath && ext === 'wav') || prevAudio.length)) {
      let files;
      try { files = await listDirInfo(ctx, S.ext); } catch (e) {
        await fail(e instanceof YemotError ? 'dir-' + e.code : 'internal', false);
        logger.warn('yemot-line: dir failed', { reason: 'yemot-upload-failed', code: e.code, requestId: v.requestId });
        throw new HttpsError('unavailable', 'ההעלאה לקו נכשלה. נסו שוב מאוחר יותר.', { reason: 'yemot-upload-failed' });
      }
      const target = voice.fileName(S.fixedName, { ext });
      if (!plan.keepPath && ext === 'wav' && files.some((f) => f.name === target)) {
        const ours = (await db.collection(ITEMS).where('path', '==', voice.pathOf(S.ext, target)).get()).docs.some((d) => d.id !== v.requestId && ON_LINE.includes(d.get('status')));
        if (!ours) {
          await fail('opening-legacy-file', false);
          throw new HttpsError('failed-precondition', `בקו יש הקלטת פתיחה ישנה (${target}) שלא הועלתה מהאפליקציה. כדי לא למחוק אותה, הפתיחה לא הוחלפה. צריך קודם להעביר אותה לגיבוי (BACKUP_M1000.wav).`, { reason: 'opening-legacy-file' });
        }
      }
      try { backedUp = await backupOpening(ctx, prevAudio, files, v.kind === 'audio', warnings); } catch (e) {
        if (!(e instanceof BackupError)) throw e;
        await fail('backup-failed', false);
        logger.warn('yemot-line: opening backup failed', { reason: 'backup-failed', code: e.code, requestId: v.requestId });
        throw new HttpsError('unavailable', 'לא הצלחנו לשמור עותק של מה שבקו, ולכן שום דבר לא נמחק ולא הוחלף. נסו שוב מאוחר יותר.', { reason: 'backup-failed' });
      }
    }
    // 2ב. ההקראה (דרך voice.js). כשל או תקרה בקול המשוכפל – שגיאה מסודרת, בלי מעבר אוטומטי לקול הממוחשב.
    if (!rendered) {
      try { rendered = await voice.render(spoken, { engine }); } catch (e) {
        if (!(e instanceof voice.VoiceError)) throw e;
        await fail('voice-' + e.code, false);
        throw voice.toHttps(e, who.role === 'manager');
      }
    }
    // 2ג. נתיב: הפתיחה – שם קבוע. אחרת – הנתיב הקודם (ניסיון חוזר) או מספר חדש.
    let file = plan.keepPath ? plan.x.file : null;
    let path = plan.keepPath ? plan.x.path : null;
    try {
      // הגנה (משימה 2026-11-17): ניסיון חוזר לא עולה לנתיב הקודם אם רשומה אחרת (מבצע או פריט) מחזיקה אותו עכשיו – מקצים מספר חדש
      if (path && !S.fixedName) {
        const held = async (col) => (await db.collection(col).where('path', '==', path).get()).docs
          .some((d) => !(col === 'yemot_items' && d.id === itemRef.id) && LY.HOLD_STATUS.includes(d.get('status')));
        if (await held('yemot_promos') || await held('yemot_items')) { path = null; file = null; }
      }
      if (!path && S.fixedName) {
        file = voice.fileName(S.fixedName, rendered); path = voice.pathOf(S.ext, file);
        await itemRef.update({ file, path, updatedAt: stamp() });
      } else if (!path) {
        file = await allocate(db, ctx, S, itemRef, rendered);
        path = voice.pathOf(S.ext, file);
      }
    } catch (e) {
      if (e instanceof HttpsError) { await fail((e.details && e.details.reason) || 'internal', false); throw e; }
      await fail(e instanceof YemotError ? 'dir-' + e.code : 'internal', false);
      logger.warn('yemot-line: dir failed', { reason: 'yemot-upload-failed', code: e.code, requestId: v.requestId });
      throw new HttpsError('unavailable', 'ההעלאה לקו נכשלה. נסו שוב מאוחר יותר.', { reason: 'yemot-upload-failed' });
    }

    // 3. העלאה (דרך voice.js)
    try {
      await voice.upload(ctx, S.ext, file.slice(0, file.lastIndexOf('.')), rendered);
    } catch (e) {
      const uncertain = e instanceof YemotError && e.sent && e.code === 'timeout';
      await fail(e instanceof YemotError ? 'upload-' + e.code : 'internal', uncertain);
      logger.warn('yemot-line: upload failed', { reason: uncertain ? 'yemot-uncertain' : 'yemot-upload-failed', code: e.code, requestId: v.requestId });
      if (uncertain) throw new HttpsError('unavailable', 'לא בטוח שההעלאה הצליחה. בדקו ברשימה בעוד דקה לפני שליחה חוזרת.', { reason: 'yemot-uncertain' });
      throw new HttpsError('unavailable', 'ההעלאה לקו נכשלה. נסו שוב מאוחר יותר.', { reason: 'yemot-upload-failed' });
    }
    await testFault(db, 'line-after-upload');
    await itemRef.update({ status: 'live', uncertain: false, error: null, lockAt: null, lockReq: null, updatedAt: stamp() });

    // 3א. עותק של השמע שעלה (הקלטה / קול משוכפל) ב-line_audio/items/<id>. כשל = אזהרה בלבד; ההעלאה הצליחה.
    const audioSaved = await keepAudio(itemRef, `items/${v.requestId}`, rendered, warnings, v.requestId);

    // 4. החלפה: רק אחרי שהחדש בקו – הקודם יוצא. מחיקה רק של נתיב שרשום אצלנו, ורק אם הוא שונה מהחדש.
    let replaced = null;
    if (S.mode === 'replace') {
      const prev = (await db.collection(ITEMS).where('slot', '==', v.slot).get()).docs
        .filter((d) => d.id !== v.requestId && ON_LINE.includes(d.get('status')));
      for (const d of prev) {
        const p = d.get('path');
        const now = stamp();
        if (!p || p === path) { await d.ref.update({ status: 'replaced', replacedBy: v.requestId, removedAt: now, updatedAt: now }); replaced = replaced || d.get('file'); continue; }
        if (!safePath(p)) { logger.error('yemot-line: unsafe path skipped', { reason: 'unsafe-path', id: d.id }); continue; }
        try {
          await deleteFiles(ctx, [p]);
          await d.ref.update({ status: 'replaced', replacedBy: v.requestId, removedAt: now, updatedAt: now, error: null });
          replaced = replaced || d.get('file');
        } catch (e) {
          await d.ref.update({ status: 'remove-failed', replacedBy: v.requestId, error: 'delete-' + (e.code || 'internal'), uncertain: !!(e instanceof YemotError && e.code === 'timeout'), updatedAt: now });
          if (!warnings.includes('yemot-remove-failed')) warnings.push('yemot-remove-failed');
          logger.warn('yemot-line: previous not removed', { reason: 'yemot-remove-failed', code: e.code, requestId: v.requestId });
        }
      }
      await unlockSlot();
    }
    const message = DONE_MSG[v.slot](S.ext) + (v.until ? ` היא תרד מהקו אחרי ${v.until.split('-').reverse().join('/')}.` : '') + (warnings.includes('yemot-remove-failed') ? ' התוכן הקודם עוד לא הוסר מהקו – הוא יוסר בעדכון הבא.' : '')
      + (warnings.includes('opening-backup-text-only') ? ' לא נשמר עותק שמע של הפתיחה הקודמת – אפשר להחזיר אותה רק בהקראה מחדש של הנוסח.' : '');
    return reply({ file, path, kind: v.kind, spoken }, { replaced, warnings, message, engine: rendered.engine, audioSaved, backedUp });
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    // חריגה פנימית: משחררים נעילות ומסמנים "לא ודאי" (ייתכן שהקובץ עלה). ניסיון חוזר ישתמש באותו נתיב.
    try { await fail('internal', true); } catch (e2) { logger.error('yemot-line: cleanup failed', { reason: 'cleanup-failed' }); }
    throw e;
  }
}

// ---------------- removeLineItem (מנהל) ----------------
async function removeItem(request, key, base, whoKnown) {
  const who = whoKnown || await requireStaff(request);
  const input = inputObject(request);
  if (who.role !== 'manager') throw new HttpsError('permission-denied', 'הפעולה הזו מותרת למנהל בלבד.', { reason: 'manager-only' });
  if (typeof input.requestId !== 'string' || !ID_RE.test(input.requestId)) throw bad('bad-request-id', 'הבקשה לא תקינה. נסו שוב.');
  const notFound = () => new HttpsError('not-found', 'הפריט לא נמצא (ייתכן שכבר הוסר).', { reason: 'item-not-found' });
  if (input.confirmNoBackup !== undefined && typeof input.confirmNoBackup !== 'boolean') throw bad('bad-input', 'קלט לא תקין');
  // שלב 5 (חוזה 5.5.5): מבצע (promoKey) – yemot-board.js. קובץ לפי שם (ext+file) – שלוחות 1–4.
  if (input.promoKey !== undefined) return require('./yemot-board')._core.removePromo(who, input, key, base);
  if (input.file !== undefined) return removeFile(who, input, key, base);
  if (typeof input.id !== 'string' || !ID_RE.test(input.id)) throw notFound();
  const ctx = context(key, base);
  const db = T.tdb();
  const ref = db.doc(`${ITEMS}/${input.id}`);
  const plan = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw notFound();
    const x = s.data();
    if (x.status === 'removed') return { kind: 'done', x };
    if (!ON_LINE.includes(x.status)) throw notFound();
    if (x.slot === 'opening') throw bad('bad-slot', 'את הודעת הפתיחה אי אפשר להסיר, רק להחליף.');
    if (isLocked(x, Date.now())) throw busy();
    if (!safePath(x.path)) { logger.error('yemot-line: unsafe path refused', { reason: 'unsafe-path', id: input.id }); throw notFound(); }
    const now = new Date().toISOString();
    tx.update(ref, { lockAt: now, lockReq: input.requestId, updatedAt: now });
    return { kind: 'work', x };
  });
  const ok = { ok: true, id: input.id, removed: true, message: 'הפריט הוסר מהקו.' };
  if (plan.kind === 'done') return Object.assign(ok, { duplicate: true });
  const x = plan.x;
  const stamp = () => new Date().toISOString();
  const failed = async (e) => {
    await ref.update({ status: 'remove-failed', error: 'delete-' + (e.code || 'internal'), uncertain: !!(e instanceof YemotError && e.code === 'timeout'), lockAt: null, lockReq: null, updatedAt: stamp() });
    logger.warn('yemot-line: remove failed', { reason: 'yemot-remove-failed', code: e.code, id: input.id });
    return new HttpsError('unavailable', 'ההסרה מהקו נכשלה. נסו שוב.', { reason: 'yemot-remove-failed' });
  };
  try {
    let infos;
    try { infos = await listDirInfo(ctx, x.ext); } catch (e) { throw await failed(e); }
    const names = infos.map((f) => f.name);
    const file = x.path.split('/').pop();
    // שלב 5: הקלטה בלי עותק שמור (ובלי נוסח) – קודם מנסים לשמור עותק מהקו. אין עותק ← no-backup-confirm, עד שהמנהל מאשר (confirmNoBackup).
    if (names.includes(file)) {
      const ok = await require('./yemot-board')._core.keepBeforeRemove(ctx, ref, x, `items/${input.id}.wav`, infos.find((f) => f.name === file));
      if (!ok && input.confirmNoBackup !== true) {
        await ref.update({ lockAt: null, lockReq: null, updatedAt: stamp() });
        throw new HttpsError('failed-precondition', 'אין עותק שמור של ההקלטה הזו. אחרי ההורדה לא יהיה אפשר להחזיר אותה. לאשר?', { reason: 'no-backup-confirm' });
      }
    }
    if (names.includes(file)) {
      try { await deleteFiles(ctx, [x.path]); } catch (e) { throw await failed(e); }
    }
    await ref.update({ status: 'removed', removedAt: stamp(), removedBy: who.uid, uncertain: false, error: names.includes(file) ? null : 'already-missing', lockAt: null, lockReq: null, updatedAt: stamp() });
    return ok;
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    try { await ref.update({ lockAt: null, lockReq: null, updatedAt: stamp() }); } catch (e2) { /* */ }
    throw e;
  }
}

// ---------------- מחיקה לפי שם קובץ – שלוחות 1–4 (סבב 3; הורחב בשלב 5 של משימה 2026-11-04, חוזה 5.5.5) ----------------
// קלט: { requestId, ext:'1'..'4', file:'NNN.<סיומת קול>' }. קובץ אחד בנתיב מדויק (FileAction delete), אף פעם לא תיקייה, ext.ini או M*.
// קובץ שיש לו רשומה של האפליקציה ← אותו מסלול כמו הורדת פריט (id) או מבצע (promoKey).
// קובץ ותיק (בלי רשומה, למשל 000 בקול הממוחשב) ← גיבוי חובה (yemot_line_backups + Storage) לפני המחיקה. אין גיבוי ← backup-failed, לא נמחק כלום.
// (שינוי מכוון לפי החלטה 1: עד עכשיו הקובץ הוותיק 000 בשלוחה 4 נמחק בלי גיבוי.) ניסיון חוזר אחרי הצלחה: "כבר לא בקו".
const FILE_RE = /^\d{3}\.[A-Za-z0-9]{1,5}$/;
const FILE_EXTS = ['1', '2', '3', '4'];
// הנתיב היחיד שמותר למחוק לפי שם: voice.isSafeFilePath (ivr2:<1-4>/NNN.<סיומת קול מהרשימה הסגורה>, כולל 000). safePath הקיים – בלי שינוי.
const safeFilePath = (p) => voice.isSafeFilePath(p);
const BAD_FILE_MSG = 'אפשר למחוק מהאפליקציה רק קובצי תוכן (tts/wav) בשלוחות 1–4.';
async function removeFile(who, input, key, base) {
  // FILE_RE – צורת השם; voice.isDeletableContent – רשימה סגורה של סיומות קול (tts/wav). שם אחר (למשל 001.ini) נדחה בלי פנייה לימות.
  // requestId בלי אף אות/ספרה (רק _ ו--) ← מזהה הגיבוי לא היה תקין (סבב תיקון 1, הערה 3)
  if (!/[A-Za-z0-9]/.test(input.requestId)) throw bad('bad-request-id', 'הבקשה לא תקינה. נסו שוב.');
  if (typeof input.ext !== 'string' || !FILE_EXTS.includes(input.ext) || typeof input.file !== 'string' || !FILE_RE.test(input.file) || !voice.isDeletableContent(input.file)) throw bad('bad-file', BAD_FILE_MSG);
  const ext = input.ext;
  const path = `ivr2:${ext}/${input.file}`;
  if (!safeFilePath(path)) throw bad('bad-file', BAD_FILE_MSG);
  const ctx = context(key, base);
  const db = T.tdb();
  const B = require('./yemot-board')._core;
  // פריט של האפליקציה בנתיב הזה ← המסלול הרגיל שלו (עם הנעילה, הסימון והגיבוי שלו)
  const atPath = (await db.collection(ITEMS).where('path', '==', path).get()).docs;
  const items = atPath.filter((d) => ON_LINE.includes(d.get('status')));
  // העלאה שמצבה לא ודאי באותו נתיב – לא מוחקים "כקובץ ותיק" (ייתכן שזה הקובץ שלה)
  if (!items.length && atPath.some((d) => d.get('status') === 'uploading' || (d.get('status') === 'failed' && d.get('uncertain')))) {
    throw new HttpsError('aborted', 'מצב הפריט בקו עוד לא ברור. רעננו ונסו שוב בעוד דקה.', { reason: 'item-uncertain' });
  }
  if (items.length) return removeItem({ auth: { uid: who.uid }, data: Object.assign({}, input, { id: items[0].id, file: undefined, ext: undefined }) }, key, base, who);
  const promo = await B.promoAt(db, path);
  if (promo === 'uncertain') throw new HttpsError('aborted', 'מצב הפריט בקו עוד לא ברור. רעננו ונסו שוב בעוד דקה.', { reason: 'item-uncertain' });
  if (promo) return B.removePromo(who, Object.assign({}, input, { promoKey: promo, file: undefined, ext: undefined }), key, base);
  const lockRef = db.doc(`yemot_state/ext-${ext}`); // בשלוחה 2: מסמך נפרד (yemot_state/line נכתב בלי merge בהקצאת מספר)
  await db.runTransaction(async (tx) => {
    const l = await tx.get(lockRef);
    if (l.exists && isLocked(l.data(), Date.now()) && l.get('lockReq') !== input.requestId) throw busy();
    tx.set(lockRef, { lockAt: new Date().toISOString(), lockReq: input.requestId, updatedAt: new Date().toISOString() }, { merge: true });
  });
  const unlock = () => lockRef.set({ lockAt: null, lockReq: null, updatedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
  try {
    let infos;
    try { infos = await listDirInfo(ctx, ext); } catch (e) {
      logger.warn('yemot-line: remove file failed', { reason: 'yemot-remove-failed', code: e.code });
      throw new HttpsError('unavailable', 'ההסרה מהקו נכשלה. נסו שוב.', { reason: 'yemot-remove-failed' });
    }
    const info = infos.find((f) => f.name === input.file);
    // הקובץ כבר לא בקו: אם יש גיבוי שלו ממחיקה שלא הסתיימה בוודאות (פסק זמן) – זו הייתה המחיקה שלנו ← הגיבוי applied, ויופיע ב"ירדו" (סבב תיקון 1)
    if (!info) {
      const backupId = await B.settleBackup(db, path);
      return { ok: true, file: input.file, removed: true, duplicate: true, backupId, message: 'הקובץ כבר לא בקו.' };
    }
    // גיבוי חובה לפני מחיקה (זורק backup-failed אם אי אפשר). ניסיון חוזר באותו requestId משתמש בגיבוי שכבר נשמר.
    const backupId = await B.backupLegacy(ctx, db, who, input.requestId, ext, input.file, info);
    try { await deleteFiles(ctx, [path]); } catch (e) {
      // פסק זמן: ייתכן שימות מחקה בפועל ← uncertain (מופיע ב"ירדו" כשהקובץ לא בתיקייה). כשל ודאי ← not-applied
      await B.backupResult(db, backupId, e instanceof YemotError && e.code === 'timeout' ? 'uncertain' : 'not-applied', 'delete-' + (e.code || 'internal'));
      logger.warn('yemot-line: remove file failed', { reason: 'yemot-remove-failed', code: e.code });
      throw new HttpsError('unavailable', 'ההסרה מהקו נכשלה. נסו שוב.', { reason: 'yemot-remove-failed' });
    }
    await B.backupResult(db, backupId, 'applied', null);
    return { ok: true, file: input.file, removed: true, duplicate: false, backupId, message: 'הקובץ הוסר מהקו. עותק שלו נשמר, ואפשר להחזיר אותו בשבוע הקרוב.' };
  } finally { await unlock(); }
}

// ---------------- listLineFiles – הקבצים בשלוחה 4 כפי שהם בקו (מנהל, סבב 3) ----------------
// קלט { ext:'4' }. פלט: קובצי תוכן בלבד (NNN.<סיומת>), מהגבוה לנמוך – סדר ההשמעה. ext.ini וקובצי M* לא מוצגים.
async function listFiles(request, key, base) {
  const who = await requireStaff(request);
  const input = inputObject(request);
  if (who.role !== 'manager') throw new HttpsError('permission-denied', 'הפעולה הזו מותרת למנהל בלבד.', { reason: 'manager-only' });
  const db = T.tdb();
  // שלוחת השעות לפי מבנה השלוחות (משימה 2026-11-17). '4' מתקבל תמיד (גרסאות ישנות של האפליקציה) ומציג את שלוחת השעות הנוכחית.
  const hx = LY.extOf('hours', await LY.loadLayout(db), String(readCfg().ext));
  if (input.ext !== '4' && input.ext !== hx) throw bad('bad-slot', 'השלוחה לא מוכרת.');
  const ctx = context(key, base);
  let names;
  try { names = await listDir(ctx, hx); } catch (e) {
    logger.warn('yemot-line: list failed', { reason: 'yemot-list-failed', code: e.code });
    throw new HttpsError('unavailable', 'לא הצלחנו לקרוא את השלוחה מהקו. נסו שוב.', { reason: 'yemot-list-failed' });
  }
  const items = new Map();
  const view = (d) => ({ id: d.id, title: d.get('title') || '', until: d.get('until') || null, temporary: !!d.get('temporary'), createdAt: d.get('createdAt') || null });
  if (hx === '4') {
    for (const d of (await db.collection(ITEMS).where('slot', '==', 'hours').get()).docs) if (ON_LINE.includes(d.get('status'))) items.set(d.get('file'), view(d));
  } else {
    // שלוחה משותפת: כל הפריטים והמבצעים שבה (לא "קובץ ותיק")
    for (const d of (await db.collection(ITEMS).where('status', 'in', ON_LINE).get()).docs) if (LY.dirOf(d.get('path')) === hx) items.set(d.get('file'), view(d));
    for (const d of (await db.collection('yemot_promos').where('status', 'in', ON_LINE).get()).docs) {
      if (LY.dirOf(d.get('path')) !== hx || items.has(d.get('file'))) continue;
      items.set(d.get('file'), { id: d.id, title: (d.get('source') && d.get('source').name) || d.get('title') || cleanText(d.get('text') || '').slice(0, 60) || 'מבצע', until: d.get('until') || null, temporary: true, createdAt: d.get('createdAt') || null });
    }
  }
  const files = names.filter((n) => FILE_RE.test(n)).sort().reverse().map((name) => {
    const it = items.get(name);
    return { name, legacy: !it, deletable: voice.isDeletableContent(name), item: it || null };
  });
  return { ok: true, ext: hx, files };
}

// ---------------- runLineExpiry – הודעות זמניות בשלוחה 4 (נקראת מ-expirePromosOnLine) ----------------
// until = היום האחרון שבו ההודעה מושמעת (כמו במבצעים). נמחקת בריצה הראשונה שאחריו (00:15 שעון ישראל).
// מוחקת רק פריט זמני של השרת בשלוחה 4, בנתיב ivr2:4/NNN (001-999). קובץ שכבר נעלם – removed. כשל – remove-failed, וניסיון בלילה הבא.
async function runLineExpiry(opts) {
  const o = opts || {};
  const db = T.tdb();
  const today = israelDay(o.now);
  const out = { today, checked: 0, removed: 0, missing: 0, failed: 0, skipped: 0 };
  const key = o.key !== undefined ? o.key : YEMOT_API_KEY.value();
  if (!key) { logger.error('yemot-line: expiry without key', { reason: 'no-key' }); return Object.assign(out, { error: 'no-key' }); }
  const ctx = { key, base: apiBase(o.base !== undefined ? o.base : YEMOT_API_BASE.value()), timeoutMs: o.timeoutMs || YEMOT_TIMEOUT_MS.value() };
  const nowMs = Date.now();
  const holds = (x) => ON_LINE.includes(x.status) || (x.status === 'failed' && x.uncertain) || (x.status === 'uploading' && !isLocked(x, nowMs));
  const all = (await db.collection(ITEMS).where('slot', '==', 'hours').get()).docs;
  const isDue = (x) => x.temporary === true && typeof x.until === 'string' && x.until < today && holds(x) && !isLocked(x, nowMs);
  const due = all.filter((d) => isDue(d.data()));
  // נתיב שרשומה אחרת (שלא יורדת עכשיו) מחזיקה – לא מוחקים, כדי לא למחוק הודעה חדשה שקיבלה את אותו מספר (כמו runExpiry במבצעים)
  const keep = new Set(all.filter((d) => { const x = d.data(); return x.path && !isDue(x) && (holds(x) || isLocked(x, nowMs)); }).map((d) => d.get('path')));
  out.checked = due.length;
  if (!due.length) return out;
  // (משימה 2026-11-17) הודעה זמנית נמחקת לפי הנתיב השמור שלה: שלוחה 4, או שלוחת "כל התוכן בשלוחה אחת".
  // בשלוחה משותפת: נתיב שפריט מסוג אחר או מבצע מחזיקים – לא מוחקים.
  for (const d of (await db.collection(ITEMS).where('status', 'in', ON_LINE.concat('failed', 'uploading')).get()).docs) { const x = d.data(); if (x.slot !== 'hours' && x.path && (holds(x) || isLocked(x, nowMs))) keep.add(x.path); }
  for (const d of (await db.collection('yemot_promos').where('status', 'in', ON_LINE.concat('failed', 'uploading')).get()).docs) { const x = d.data(); if (x.path && (holds(x) || isLocked(x, nowMs))) keep.add(x.path); }
  // שלוחה 4 – כמו קודם. שלוחת "שלוחה אחת" – רק לפריט שנוצר שם (שדה ext ברשומה), גם אחרי חזרה למבנה הרגיל.
  const oneExt = (await LY.loadLayout(db)).ext;
  const RE = /^ivr2:([0-9]+)\/(\d{3})\.[A-Za-z0-9]+$/;
  const matchOf = (x) => { const m = RE.exec(String(x.path || '')); return m && (m[1] === '4' || (m[1] === oneExt && x.ext === m[1])) ? m : null; };
  const dirs = new Map();
  for (const e of ['4'].concat(due.map((d) => (matchOf(d.data()) || [])[1]).filter(Boolean))) {
    if (dirs.has(e)) continue;
    try { dirs.set(e, await listDir(ctx, e)); } catch (err) { logger.error('yemot-line: expiry dir failed', { reason: 'dir-failed', code: err.code }); return Object.assign(out, { error: 'dir-failed' }); }
  }
  for (const d of due) {
    const x = d.data();
    const now = new Date().toISOString();
    const m = matchOf(x);
    if (!m || Number(m[2]) < 1) { out.skipped++; continue; } // רק קובץ ממוספר שהשרת העלה, אף פעם לא 000
    const names = dirs.get(m[1]);
    if (keep.has(x.path)) { await d.ref.update({ status: x.status === 'failed' || x.status === 'uploading' ? 'failed' : 'removed', removedAt: now, updatedAt: now, uncertain: false, error: 'path-reused' }); out.skipped++; continue; }
    if (!names.includes(x.path.split('/').pop())) {
      await d.ref.update({ status: x.status === 'failed' || x.status === 'uploading' ? 'failed' : 'removed', removedAt: now, updatedAt: now, uncertain: false, error: 'expired-missing' });
      out.missing++; continue;
    }
    try {
      await deleteFiles(ctx, [x.path]);
      await d.ref.update({ status: 'removed', removedAt: now, removedBy: 'expiry', updatedAt: now, uncertain: false, error: null });
      out.removed++;
    } catch (e) {
      await d.ref.update({ status: 'remove-failed', error: 'delete-' + (e.code || 'internal'), updatedAt: now });
      out.failed++;
    }
  }
  logger.info('yemot-line: expiry done', out);
  return out;
}

// ---------------- getLineState (עובד ומנהל, בלי פנייה לימות) ----------------
async function lineState(request) {
  const who = await requireStaff(request);
  const input = inputObject(request);
  const mgr = who.role === 'manager';
  const allowed = mgr ? SLOT_NAMES : ['recipes', 'updates'];
  let want = allowed;
  if (input.slots !== undefined) {
    if (!Array.isArray(input.slots) || input.slots.length > SLOT_NAMES.length || !input.slots.every(isSlot)) throw bad('bad-input', 'קלט לא תקין');
    want = allowed.filter((s) => input.slots.includes(s)); // עובד שמבקש hours/opening – פשוט לא מקבל
  }
  const db = T.tdb();
  const slots = {};
  for (const slot of want) {
    const docs = (await db.collection(ITEMS).where('slot', '==', slot).get()).docs
      .filter((d) => !['removed', 'replaced'].includes(d.get('status')))
      .sort((a, b) => String(b.get('createdAt')).localeCompare(String(a.get('createdAt'))))
      .slice(0, 50);
    const list = docs.map((d) => ({ id: d.id, title: d.get('title') || '', file: d.get('file') || null, status: d.get('status'), createdAt: d.get('createdAt') || null, byRole: d.get('byRole') || null, until: d.get('until') || null }));
    if (slot === 'opening') {
      const cur = docs.find((d) => d.get('status') === 'live');
      slots.opening = { mode: 'file', current: cur ? { id: cur.id, text: cur.get('text') || '', createdAt: cur.get('createdAt') || null } : null, items: list };
    } else slots[slot] = list;
  }
  await ensureLexiconSeed(db);
  const lx = await db.doc(LEXICON_DOC).get();
  // מבנה השלוחות (משימה 2026-11-17): לתוויות באפליקציה – לאיזו שלוחה עולה כל סוג תוכן עכשיו
  const ly = await LY.loadLayout(db);
  const px = String(readCfg().ext);
  const layout = { single: ly.single, ext: ly.ext, exts: Object.fromEntries(LY.CONTENT_SLOTS.map((s) => [s, LY.extOf(s, ly, px)])) };
  // הקול: איזה מנוע מוגדר, ול"שמע קודם" – האם יש קול אמיתי. למנהל גם מצב הגבול החודשי (כדי להתריע לפני שנגמר).
  const engine = voice.configuredEngine();
  const vInfo = { engine, preview: engine === 'elevenlabs' ? 'voice' : 'phone' };
  if (mgr && engine === 'elevenlabs') { try { vInfo.quota = await voice.quotaView(); } catch (e) { vInfo.quota = null; } }
  // משימה 2026-11-30: מכסת "שמע קודם" של המשתמש (לכפתור "כמה נשאר") – לכל עובד ומנהל
  if (engine === 'elevenlabs') { try { vInfo.previewQuota = await voice.previewQuotaView(who.uid); } catch (e) { vInfo.previewQuota = null; } }
  return {
    voice: vInfo, layout,
    ok: true, role: who.role, slots, lexicon: lx.exists && typeof lx.get('text') === 'string' ? lx.get('text') : '',
    limits: {
      recipes: YEMOT_RECIPE_MAX.value(), updates: 800, hours: 600, winners: 600, opening: 600, recordSec: YEMOT_REC_MAX_SEC.value(), recordBytes: REC_MAX_BYTES, tempMaxDays: YEMOT_TEMP_MAX_DAYS.value(),
      // משימה 2026-11-04 (חוזה 5.5.9): אורך הקלטה לכל שלוחה, ומה מותר למשתמש הזה להקליט (התצוגה בלבד – האכיפה בשרת)
      recordSecBySlot: { recipes: recMaxSec(SLOTS.recipes), promos: YEMOT_REC_MAX_SEC.value(), updates: recMaxSec(SLOTS.updates), hours: recMaxSec(SLOTS.hours), winners: recMaxSec(SLOTS.winners), opening: recMaxSec(SLOTS.opening) },
      canRecord: { recipes: true, promos: true, updates: true, hours: mgr, winners: mgr, opening: mgr },
    },
    preview: 'phone', structure: 'off',
  };
}

// ---------------- previewVoice – "שמע קודם" בקול האמיתי (עובד ומנהל) ----------------
// קלט { text }. אותו עיבוד בדיוק כמו בשליחה (ניקוי ← מילון), ולכן אותו hash: שליחה של אותו נוסח משתמשת בשמע מהמטמון
// בלי פנייה נוספת ל-ElevenLabs. מגבלה יומית לכל משתמש (VOICE_PREVIEW_DAILY). כשל = האפליקציה משמיעה בקול הטלפון.
async function previewItem(request) {
  const who = await requireStaff(request);
  const input = inputObject(request);
  if (typeof input.text !== 'string') throw bad('empty-text', 'אין נוסח להשמעה.');
  const clean = cleanText(input.text);
  if (!clean) throw bad('empty-text', 'אין נוסח להשמעה.');
  const max = YEMOT_RECIPE_MAX.value() || 2500;
  if (clean.length > max) throw bad('text-too-long', `הנוסח ארוך מדי (עד ${max} תווים).`, { max });
  const spoken = applyLexicon(clean, await loadLexicon(T.tdb()));
  try {
    const r = await voice.preview(spoken, who.uid);
    return { ok: true, mime: r.mime, data: r.data, cached: r.cached, spoken, parts: r.parts, newParts: r.newParts };
  } catch (e) {
    if (e instanceof voice.VoiceError) throw voice.toHttps(e, who.role === 'manager');
    throw e;
  }
}

// ---------------- setLineLayout – "כל התוכן בשלוחה אחת" (מנהל, משימה 2026-11-17) ----------------
// קלט { single: boolean, confirm: true }. כותב רק את yemot_state/layout (ושדה stale במטמון של "ההודעות שבקו"). בלי שום פנייה לימות,
// בלי מחיקה ובלי שינוי ברשומות קיימות: מה שכבר בקו נשאר בשלוחה שלו, ויורד/נמחק לפי הנתיב השמור ברשומה. אפשר לחזור בכל רגע.
async function setLayout(request) {
  const who = await requireStaff(request);
  const input = inputObject(request);
  if (who.role !== 'manager') throw new HttpsError('permission-denied', 'הפעולה הזו מותרת למנהל בלבד.', { reason: 'manager-only' });
  if (typeof input.single !== 'boolean' || (input.ext !== undefined && !LY.SINGLE_EXTS.includes(input.ext))) throw bad('bad-input', 'קלט לא תקין');
  if (input.confirm !== true) throw bad('confirm-needed', 'צריך לאשר את השינוי.');
  const db = T.tdb();
  const prev = await LY.loadLayout(db);
  const now = new Date().toISOString();
  await db.doc(LY.LAYOUT_DOC).set({ single: input.single, ext: LY.SINGLE_EXTS[0], updatedAt: now, updatedBy: who.uid, previous: prev.single }, { merge: true });
  // רשימות "בקו עכשיו" שבמטמון שייכות למבנה הקודם – נקראות מחדש מהקו
  for (const s of LY.CONTENT_SLOTS) await db.doc(`yemot_state/board-${s}`).set({ stale: true }, { merge: true });
  logger.info('yemot-line: layout set', { single: input.single, changed: prev.single !== input.single });
  return {
    ok: true, single: input.single, ext: LY.SINGLE_EXTS[0], changed: prev.single !== input.single,
    message: input.single ? `מעכשיו מבצעים, מתכונים ועדכונים עולים לשלוחה ${LY.SINGLE_EXTS[0]}. שעות וכתובת נשארות בשלוחה 4.` : 'חזרנו לחלוקה הרגילה: כל סוג תוכן עולה לשלוחה שלו.',
  };
}

// עטיפה: כל שגיאה שאינה HttpsError → "internal" בעברית, בלי פרטים (אולי מכילים טקסט מימות)
const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`yemot-line: ${name} failed`, { reason: 'internal', name: e && e.name });
    throw new HttpsError('internal', 'שגיאה בפעולה מול הקו.', { reason: 'internal' });
  }
});

exports.publishLineItem = onCall({ secrets: [YEMOT_API_KEY, voice.ELEVENLABS_API_KEY], timeoutSeconds: 120 }, wrap('publish', (r) => publishItem(r, YEMOT_API_KEY.value(), YEMOT_API_BASE.value())));
exports.removeLineItem = onCall({ secrets: [YEMOT_API_KEY], timeoutSeconds: 60 }, wrap('remove', (r) => removeItem(r, YEMOT_API_KEY.value(), YEMOT_API_BASE.value())));
exports.getLineState = onCall(wrap('state', (r) => lineState(r)));
exports.previewVoice = onCall({ secrets: [voice.ELEVENLABS_API_KEY], timeoutSeconds: 120 }, wrap('preview', (r) => previewItem(r)));
exports.setLineLayout = onCall(wrap('layout', (r) => setLayout(r)));
exports.listLineFiles = onCall({ secrets: [YEMOT_API_KEY], timeoutSeconds: 60 }, wrap('list', (r) => listFiles(r, YEMOT_API_KEY.value(), YEMOT_API_BASE.value())));
// נקראת מ-expirePromosOnLine (yemot.js). לא נספרת כפונקציה.
Object.defineProperty(exports, 'runLineExpiry', { enumerable: false, value: runLineExpiry });

// לבדיקות בלבד (לא נספרים כפונקציות): הליבה, כדי לקרוא לה בתוך תהליך הבדיקה עם voice.js מוחלף או פסק זמן קצר.
Object.defineProperty(exports, '_core', { enumerable: false, value: { publishItem, removeItem, lineState, listFiles, previewItem, runLineExpiry, setLayout, parseWav: voice.parseWav, safePath, safeFilePath, SLOTS, backupOpening, FILE_RE, ON_LINE, context, wrap, ID_RE, YEMOT_TEMP_MAX_DAYS, LISTEN_MAX_BYTES } });
