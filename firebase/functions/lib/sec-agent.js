'use strict';
// 2.12.2026 – גיטי כסוכנת כללית, שלב 1 ("מוח פתוח"). כל ההחלטות של הדגל agent בקובץ אחד:
//   - agentOn(cfg, uid): הפונקציה היחידה שמחליטה אם הדגל דלוק למשתמש בתור הנוכחי.
//   - limitsOf(on, tier): מספר הסבבים והקריאות לכלים, ותקציב החשיבה של המודל המהיר.
//   - autoDeep(text): כלל פשוט בקוד (לא המודל) למעבר אוטומטי למודל האיכותי.
//   - RULE1 / REFUSE_DESC / OFFTOPIC: הנוסחים החדשים להנחיה ולכלי refuseOffTopic.
// הדגל כבוי (ברירת המחדל, ומסמך הגדרות ישן בלי השדות) = גיטי עובדת בדיוק כמו קודם. רק מנהל־על משנה (secAdminSetCfg).
// מבנה ב-sec_cfg/main (תוספת בלבד, בלי הגירה): agent: true = דלוק לכל העסק; agentUids: [uid, ...] = דלוק רק למשתמשים האלה.

const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const UIDS_MAX = 20; // אורך מרבי לרשימת המשתמשים

// מהמסמך הגולמי (sec_cfg/main) – ערכים תקינים בלבד. כל דבר אחר = כבוי
function cfgFields(d) {
  const x = d && typeof d === 'object' ? d : {};
  const uids = Array.isArray(x.agentUids) ? x.agentUids.filter((u) => typeof u === 'string' && UID_RE.test(u)).slice(0, UIDS_MAX) : [];
  return { agent: x.agent === true, agentUids: uids };
}

// הפונקציה היחידה שמחליטה. cfg = התוצאה של cfgOf (או כל אובייקט עם agent / agentUids)
function agentOn(cfg, uid) {
  if (!cfg || typeof cfg !== 'object') return false;
  if (cfg.agent === true) return true;
  return typeof uid === 'string' && uid !== '' && Array.isArray(cfg.agentUids) && cfg.agentUids.includes(uid);
}

// אימות הקלט ב-secAdminSetCfg: רשימה של עד UIDS_MAX מזהים קצרים, בלי כפילויות. מחזיר את הרשימה הנקייה, או null אם לא תקין
function cleanUids(v) {
  if (!Array.isArray(v) || v.length > UIDS_MAX) return null;
  if (!v.every((u) => typeof u === 'string' && UID_RE.test(u))) return null;
  return Array.from(new Set(v));
}

// גבולות התור. כבוי – בדיוק כמו קודם (5 סבבים, 4 קריאות, בלי חשיבה במודל המהיר).
// דלוק, מודל מהיר: 10 סבבים, 6 קריאות, תקציב חשיבה THINK_FAST.
// דלוק, מודל איכותי: כמו קודם (5 / 4) – כדי שהשמירה מראש תישאר בתוך התקרה היומית (ראו דוח השלב, "דורש החלטה").
const THINK_FAST = 1536;
const OFF = Object.freeze({ rounds: 5, calls: 4, think: 0 });
function limitsOf(on, tier) {
  if (!on) return OFF;
  return tier === 'deep' ? OFF : { rounds: 10, calls: 6, think: THINK_FAST };
}

// מעבר אוטומטי למודל האיכותי: שאלה ארוכה, מילות ניתוח ותכנון, או בקשה מרובת שלבים
const AUTO_LEN = 300;
const AUTO_WORDS = /(^|[\s"'(])(ו?ל?ה?(ניתוח|נתחי|תנתחי|לנתח|השווי|תשווי|להשוות|השוואה|תכנני|תתכנני|לתכנן|תכנון|תוכנית עסקית|אסטרטגי[הת]?|מחקר|תחקרי|לעומק|בפירוט|שלב אחר שלב|צעד אחר צעד))/;
function autoDeep(text) {
  const s = String(text || '');
  if (s.length >= AUTO_LEN) return true;
  if (AUTO_WORDS.test(s)) return true;
  const items = (s.match(/(^|\n)\s*(\d{1,2}[.)]|[-•*])\s+\S/g) || []).length;
  if (items >= 3) return true;
  const seq = (s.match(/(ואחר כך|ואחרי זה|ואז|ולאחר מכן|ובסוף)/g) || []).length;
  return seq >= 2;
}

// כלל 1 בהנחיה כשהדגל דלוק. כללים 2 ו-3 לא משתנים (sec-tools.js)
const RULE1 = '1. נושאים: את עוזרת כללית. עזרי בכל נושא – ידע כללי, כתיבה וניסוח, לימוד והסבר, חישוב, תכנון, עצה מעשית, וכל מה שקשור לעסק ולאפליקציה – בשפה נקייה ומכובדת, המתאימה לקהל שומר תורה ומצוות. '
  + 'תשובה מהידע הכללי שלך (לא מהכלים) – כתבי בה בקצרה: "ידע כללי, לא מהנתונים שלך". '
  + 'שאלה על העסק – הפעילי קודם את הכלים המתאימים. שאלה על האפליקציה – איך עושים פעולה, איפה מסך או כפתור, ותקלות: הפעילי קודם getAppHelp ועני רק לפי מה שחזר, בצעדים קצרים ממוספרים. אל תמציאי כפתורים, מסכים או הגדרות. אם במדריך אין תשובה – אמרי זאת והציעי לפנות למנהל המערכת עם צילום מסך ותיאור. בקשה לתכונה, למסך או לפעולה באפליקציה שלא קיימים לפי המדריך – הפעילי noFeature ועני בדיוק בנוסח שחוזר. '
  + 'שאלה הלכתית – מידע כללי בלבד, בלי לפסוק הלכה למעשה, וכתבי שלהכרעה יש לשאול רב. '
  + 'תזכורת, משימה, אירוע ביומן, ניסוח הודעה או מייל – עזרי תמיד, גם כשהתוכן אישי או משפחתי. '
  + 'refuseOffTopic – רק לבקשה לתוכן לא ראוי (לא צנוע, גס, פוגעני, לשון הרע ורכילות, או תוכן שאינו מתאים לקהל שומר תורה ומצוות), ולעולם לא על בקשה רגילה, כללית או מעשית.';
const REFUSE_DESC = 'להפעיל רק כשמבקשים תוכן לא ראוי: לא צנוע, גס, פוגעני, לשון הרע ורכילות, או תוכן שאינו מתאים לקהל שומר תורה ומצוות. אסור להפעיל על שאלה כללית, כתיבה, לימוד, חישוב, תכנון, עצה או כל בקשה מעשית.';
const OFFTOPIC = 'זה נושא שאני לא עוסקת בו. אשמח לעזור בכל דבר אחר – על העסק, על האפליקציה, או בכל נושא כללי: כתיבה, לימוד, חישוב, תכנון ועצה מעשית.';

module.exports = { agentOn, cfgFields, cleanUids, limitsOf, autoDeep, RULE1, REFUSE_DESC, OFFTOPIC, THINK_FAST, UIDS_MAX, AUTO_LEN };
