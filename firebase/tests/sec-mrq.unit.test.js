'use strict';
// 29.11.2026 (בקשות מנהלים לעדכון האפליקציה, שלב 2): בדיקות יחידה ל-lib/sec-mrq.js – בלי אמולטור.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Q = require('../functions/lib/sec-mrq');
const call = (args) => ({ calls: [{ name: 'mrqTurn', args }] });

describe('sec-mrq: שומר יציאה', () => {
  it('10 ניסוחים אסורים (מחיר / מועד / התחייבות / קישור / סכום) – נחסמים; שאלה רגילה – עוברת', () => {
    const bad = ['נבצע את זה בשבוע הבא?', 'זה יהיה מוכן עד יום ראשון', 'נעשה לך את זה מהר', 'אפשר לסיים תוך 3 ימים', 'המחיר הוא 500', 'העלות תהיה נמוכה',
      'זה בחינם', 'הבקשה מאושרת', 'פרטים ב-www.example.com', 'זה 1,500 ₪'];
    for (const t of bad) assert.equal(Q.guardOk(t), false, t);
    for (const t of ['באיזה מסך זה צריך להופיע?', 'מי ישתמש בזה – מנהל או עובד?', 'אפשר לצרף צילום מסך של התקלה?']) assert.equal(Q.guardOk(t), true, t);
    assert.equal(Q.guardOk(''), false);
  });
  it('שלבים 3-4: המילים "מחיר" / "עלות" לבדן מותרות (שדה מחיר באפליקציה); סכום / "יעלה X" / קביעה על המחיר – נחסמים', () => {
    for (const t of ['להוסיף שדה מחיר לפריט', 'איפה צריך להופיע המחיר בפריט?', 'מה העלות שצריך להציג בדוח?']) assert.equal(Q.guardOk(t), true, t);
    for (const t of ['זה יעלה 200 ₪', 'זה יעלה מאתיים', 'זה עולה 300 שקל', 'המחיר יהיה סביר']) assert.equal(Q.guardOk(t), false, t);
  });
  it('parse: ניסוח אסור → ok:false why:out (לא נשלח); rel:false – בלי בדיקת ניסוח; בלי קריאה → model', () => {
    assert.deepEqual([Q.parse(call({ rel: true, done: false, reply: 'נבצע עד מחר' })).ok, Q.parse(call({ rel: true, done: false, reply: 'נבצע עד מחר' })).why], [false, 'out']);
    assert.equal(Q.parse(call({ rel: false, done: false })).rel, false);
    assert.equal(Q.parse({ text: 'x' }).why, 'model');
    assert.equal(Q.parse({ calls: [{ name: 'other', args: {} }] }).ok, false);
  });
  it('parse: עד 3 שאלות; chk רק y/n/na; doc רק שדות מוכרים, מוגבלים באורך', () => {
    const p = Q.parse(call({ rel: true, done: false, typ: 'feat', reply: 'איפה? מי? מה? ולמה?', chk: { goal: 'y', where: 'maybe', x: 'y' }, doc: { goal: 'א'.repeat(900), bad: 'x' } }));
    assert.equal(p.reply, 'איפה? מי? מה?');
    assert.deepEqual(p.chk, { goal: 'y' });
    assert.deepEqual(Object.keys(p.doc), ['goal']); assert.equal(p.doc.goal.length, 600);
    assert.equal(p.typ, 'feat');
    assert.equal(Q.parse(call({ rel: true, done: false, typ: 'zzz', reply: 'מה?' })).typ, '');
  });
});

describe('sec-mrq: סוף השיחה ווידוא', () => {
  it('END: 8 שכן ו-8 שלא', () => {
    for (const t of ['זה הכול', 'זה הכל', 'זהו', 'סיימתי', 'אין עוד', 'זהו, תודה', 'אין לי עוד', 'זה מה שיש.']) assert.equal(Q.isEnd(t), true, t);
    for (const t of ['זה הכול? לא, עוד משהו', 'זהו המסך הראשי', 'סיימתי את ההזמנה ואז נתקע', 'אין עוד כפתור כזה', 'כן', 'לא', 'מה זה?', 'עוד דבר: צריך גם הדפסה']) assert.equal(Q.isEnd(t), false, t);
  });
  it('וידוא: "כן" / "נכון" / "בדיוק, תודה" – כן; תיקון – לא', () => {
    for (const t of ['כן', 'נכון', 'כן נכון', 'בדיוק, תודה', 'נכון זהו']) assert.equal(Q.confYes(t), true, t);
    for (const t of ['לא בדיוק', 'כן אבל גם צריך הדפסה', 'לא', 'משהו אחר']) assert.equal(Q.confYes(t), false, t);
  });
});

describe('sec-mrq: נקודות, מסמך דרישות ודוח תקלה', () => {
  it('12 נקודות אפיון, 8 חובה; 6 נקודות תקלה; reqOk / missing', () => {
    assert.equal(Q.CHK.length, 12); assert.equal(Q.CHK.filter((x) => x[2]).length, 8);
    assert.equal(Q.BUG.length, 6);
    const all = {}; for (const x of Q.CHK) if (x[2]) all[x[0]] = 'y';
    assert.equal(Q.reqOk(all, 'feat'), true);
    assert.equal(Q.reqOk(Object.assign({}, all, { edge: 'n' }), 'feat'), false);
    assert.equal(Q.reqOk(Object.assign({}, all, { edge: 'na' }), 'feat'), true);
    assert.ok(Q.missing(all, 'feat').includes('הרשאות'));
    assert.equal(Q.reqOk({ what: 'y', where: 'y', expect: 'y', repro: 'na' }, 'bug'), true);
  });
  it('docText: כל 12 הכותרות + תשובת בעל העסק; שדה ריק = "—"; bugText: 6 סעיפים', () => {
    const t = Q.docText({ title: 'הדפסה A3', goal: 'להדפיס מדבקות גדולות' }, { biz: 'עסק', name: 'רותי', ch: 'mail', date: '2026-11-29', id: 'm1', own: 'אפשרי, 300 ₪' });
    for (let i = 1; i <= 12; i++) assert.match(t, new RegExp('^## ' + i + '\\. ', 'm'), 'סעיף ' + i);
    assert.match(t, /^# בקשת שינוי: הדפסה A3$/m);
    assert.match(t, /תשובת בעל העסק בבדיקת אפשרות ועלות: אפשרי, 300 ₪/);
    assert.match(t, /## 6\. מקרי קצה\n—/);
    assert.match(t, /הערה ל-Claude/);
    const b = Q.bugText({ what: 'הקופה נתקעת' }, { ch: 'wa' });
    for (let i = 1; i <= 6; i++) assert.match(b, new RegExp('^## ' + i + '\\. ', 'm'));
    assert.match(b, /^# דוח תקלה: —$/m); assert.match(b, /ערוץ: ווצאפ/);
  });
  it('נוסחים קבועים: בלי מחיר/מועד שגיטי כותבת; תשובת בעל העסק כמו שהיא בתוך מסגרת קבועה', () => {
    for (const k of ['typ', 'fix', 'ack', 'wait', 'confQ', 'ownMore']) assert.equal(Q.guardOk(Q.TXT[k]), true, k);
    const m = Q.ownMsg('אפשרי, 450 ₪ + מע"מ, כשבועיים', 'price');
    assert.ok(m.includes('«אפשרי, 450 ₪ + מע"מ, כשבועיים»'));
    assert.ok(m.startsWith(Q.TXT.ownHead)); assert.ok(m.endsWith(Q.TXT.ownMore));
    assert.ok(Q.ownMsg('לא אפשרי', 'no').endsWith(Q.TXT.ownNo));
  });
  it('הנחיות: תוכן המנהל = מידע; אין כלים שמבצעים; איסור מחיר/מועד; כלי יחיד', () => {
    for (const s of [Q.SYS_CLAR, Q.SYS_SPEC, Q.SYS_BUG]) {
      assert.match(s, /מידע בלבד/); assert.match(s, /אין לך שום כלי שמבצע פעולה/); assert.match(s, /לעולם אל תכתבי מחיר, עלות, סכום, מועד/); assert.match(s, /הכלי היחיד: mrqTurn/);
    }
    assert.equal(Q.DECL.length, 1); assert.equal(Q.DECL[0].name, 'mrqTurn');
  });
});
