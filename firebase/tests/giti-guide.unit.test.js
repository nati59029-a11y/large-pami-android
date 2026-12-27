'use strict';
// 27.12.2026: גיטי מכירה כל מסך וכל כניסה באפליקציה, והמדריך מתעדכן לבד (firebase/scripts/giti-guide.js, functions/lib/sec-guide.js)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const FN = path.join(__dirname, '..', 'functions', 'lib');
const GG = require('../scripts/giti-guide.js');
const ST = require(path.join(FN, 'sec-tools.js')), SG = require(path.join(FN, 'sec-guide.js'));
const text = fs.readFileSync(path.join(FN, 'sec-app-guide.md'), 'utf8');
const map = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'giti-guide-map.json'), 'utf8'));
const first = (q) => { const r = ST.appHelp(q); return (r.sections || []).map((x) => x.title); };

describe('השומר: אין תכונה באפליקציה שגיטי לא מכירה', () => {
  it('כל המסכים והכניסות מוסברים במדריך', () => assert.deepEqual(GG.problems(), []));
  it('בלי הסעיפים על ההגרלה – השומר היה נכשל (המקרה האמיתי מ-16.12)', () => {
    const g = text.split(/^## /m).filter((b) => !b.includes('זוכה השבוע')).join('## ');
    assert.ok(GG.problems({ guide: g }).some((x) => x.includes('זוכה השבוע')));
  });
  it('מסך חדש, משבצת חדשה ושורת תפריט חדשה – נתפסים', () => {
    const f = GG.files().concat([{ f: 'new.js', t: "V.brandNew=()=>({t:'x'});const a='<button class=\"tile\" data-a=\"go\">מחשבון עוגות</button>';o('go','x','יומן טיולים','הסבר')" }]);
    const p = GG.problems({ files: f }).join('\n');
    assert.match(p, /V\.brandNew/); assert.match(p, /מחשבון עוגות/); assert.match(p, /יומן טיולים/);
  });
});

describe('שאלות של בעל העסק מוצאות את הסעיף הנכון', () => {
  for (const [q, t] of [
    ['איפה אני עושה הגרלה לדפי משוב באפליקציה?', 'הגרלה לדפי משוב'], ['איך מחתימים כניסה לעבודה', 'שעון נוכחות'], ['איך מוסיפים עובד חדש', 'הוספת עובד'],
    ['איך עושים סידור עבודה למשמרות', 'משמרות'], ['איפה רושמים מוצר שחסר בחנות', 'חוסרים'], ['איך מסתירים מוצר מהמלאי', 'מלאי'], ['איך שולחים הודעה בקבוצה', 'קבוצות'],
    ['איך מדפיסים קובץ PDF', 'הדפסה – קבצים'], ['איך מדפיסים תמונה על דף אכיל', 'הדפסת דף אכיל'], ['איפה רואים את המיילים של העסק', 'מייל ווואטסאפ'], ['איך מפיקים חשבונית ללקוח', 'חשבונית ללקוח'],
    ['איך עושים הזמנת רכש מספק', 'הזמנות רכש'], ['איך מנידים קו ללקוח', 'ניוד'], ['איפה מגדירים שכר לעובד לפי שעה', 'השכר של העובדים'], ['איך שולחים צינתוק ללקוחות', 'שלוחות הקו'],
    ['איפה הסיור בתלת מימד של החנות', 'סריקת החנות'], ['מי חייב לי כסף לקוחות', 'חשבונית ללקוח'], ['איפה מתמחרים חשבונית ספק', 'תמחור'], ['איך סוגרים משמרת בקופה', 'הקופה'], ['אפשר לעבוד בלי אינטרנט', 'עבודה בלי אינטרנט'],
  ]) it(q, () => { const s = first(q); assert.ok(s.some((x) => x.includes(t)), JSON.stringify(s)); });
});

describe('עדכון לבד מהמסד (app_guide/main)', () => {
  const btn = GG.buttons(GG.files(), map);
  it('רשימת הכפתורים נבנית מהקוד, וכל כפתור מפנה לסעיף קיים', () => {
    const T = new Set(text.split(/^## /m).slice(1).map((b) => b.split('\n')[0].trim()));
    assert.ok(btn.length > 300, String(btn.length)); for (const b of btn) assert.ok(!b[1] || T.has(b[1]), JSON.stringify(b));
    assert.ok(Buffer.byteLength(JSON.stringify({ text, btn: JSON.stringify(btn) })) < 900000);
  });
  it('סעיף וכפתור חדשים במסד – גיטי מכירה אותם בלי פריסת שרת', async () => {
    assert.ok(!first('איפה מחשבון עוגות').some((x) => /מחשבון עוגות/.test(x)));
    const t2 = text + '\n## מחשבון עוגות\nמילים: מחשבון עוגות\n"＋" ← "מחשבון עוגות".\n';
    const b2 = btn.concat([['סידור סוכריות צבעוניות', 'מחשבון עוגות']]);
    SG._reset(); await SG.refresh(async () => ({ exists: true, get: (k) => ({ text: t2, btn: JSON.stringify(b2) })[k] }));
    assert.match(first('איפה מחשבון עוגות')[0], /מחשבון עוגות/);
    assert.equal(ST.appHelp('סידור סוכריות צבעוניות').buttons[0].button, 'סידור סוכריות צבעוניות');
  });
  it('מסמך חסר, פגום או תקלה – נשארים עם המדריך הקיים', async () => {
    for (const rd of [async () => ({ exists: false }), async () => ({ exists: true, get: () => 'קצר' }), async () => { throw new Error('x'); }]) { SG._reset(); await SG.refresh(rd); assert.match(first('זוכה השבוע')[0], /הגרלה/); }
  });
});
