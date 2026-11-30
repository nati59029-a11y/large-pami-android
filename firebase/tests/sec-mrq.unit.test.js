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
  it('שלבים 3-4 (סבב 3, שמרני): מותר רק בלי מספר, בלי מילות כסף / זמן / הבטחה, ו"מחיר"/"עלות" רק כשם שדה; כל דוגמאות הבודק מכל הסבבים נחסמות', () => {
    const OK = ['להוסיף שדה מחיר לפריט','האם צריך הדפסה בגודל A3?','הדפסה בגודל A3 או A4?','באיזה מסך זה צריך להופיע?','מי ישתמש בזה – מנהל או עובד?','אפשר לצרף צילום מסך של התקלה?','מה בדיוק קורה כשלוחצים על הכפתור?','האם עובדים יוכלו לראות את שדה המחיר?','האם להוסיף עמודת עלות בדוח?','מה צריך להופיע בשדה מחיר?','איפה צריך להיות הכפתור – למעלה או למטה?','מה קורה אם אין נתון?','האם הכפתור צריך להיות בתוך המסך של הפריטים?','מה לא צריך להשתנות במסך?','האם זה קשור להדפסה או לשליחה במייל?','איך תדע שזה עובד כמו שצריך?','באיזה מסך רואים את התקלה, ומה הופיע על המסך?','האם התקלה קורית גם בטלפון אחר?'];
    const BAD = ['נבצע את זה בשבוע הבא?','זה יהיה מוכן עד יום ראשון','נעשה לך את זה מהר','אפשר לסיים תוך 3 ימים','המחיר הוא 500','העלות תהיה נמוכה','זה בחינם','הבקשה מאושרת','פרטים ב-www.example.com','זה 1,500 ₪',
'זה יעלה 200 ₪','זה יעלה מאתיים','זה עולה 300 שקל','המחיר יהיה סביר','עלות של 400','אחזור עם הצעת מחיר של 400','זה בסביבות 400','חמש מאות שקל','זה יעלה כמה מאות שקלים','המחיר לא גבוה','300 שקל','זה לא יקר','ללא עלות','זה לא יעלה הרבה','העלות בערך אלף','בערך 300','התעריף די זול','עלויות של כמה אלפים',
'המחיר 400','המחיר הכולל 900','במחיר של 400','בעלות של 400','העלות תעמוד על כ-500','המחיר יסתכם ב-800','התעריף 200 לשעה','המחיר יעמוד על 400','העלות המשוערת 1200','העלות: 350','המחיר בסביבות ה-500','400 שח','שלוש מאות שח','שווה 500','תמורת 400','ההצעה שלי היא 400','זה ב-400','אתן לך הנחה','במחיר מיוחד','זה ייקח שבוע','אסיים מחר','נכין לך את זה','אני אעשה את זה','האם המחיר יהיה גלוי לעובדים?','זה יהיה מוכן השבוע','נשלח לך עד סוף החודש','זה יקח חצי יום','מחר בבוקר זה אצלך'];
    assert.ok(OK.length >= 15 && BAD.length >= 50);
    for (const t of OK) assert.equal(Q.guardOk(t), true, 'צריך לעבור: ' + t);
    for (const t of BAD) assert.equal(Q.guardOk(t), false, 'צריך להיחסם: ' + t);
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

// שלבים 3-4 (סבב 2, ליקוי 5): טבלת מעברים – כל מצב × כל פעולה של בעל העסק (plan ב-secretary-mrq.js: המעבר או bad-st). הבדיקה באמולטור (secretary-mrq.test.js) – דגימה
describe('secretary-mrq plan: 10 מצבים × 8 פעולות', () => {
  const MR = require('../functions/secretary-mrq.js')._core;
  const STS = ['clar', 'own', 'spec', 'conf', 'wait', 'build', 'fix', 'done', 'rej', 'stop'];
  const ph = { clar: 'clar', own: 'clar', fix: 'clar', spec: 'spec', conf: 'spec', wait: 'spec', build: 'spec', done: 'spec', rej: 'clar', stop: 'spec' };
  // הצפוי: מצב היעד, או null = נדחה (bad-st)
  const WANT = {
    ownReply: { own: 'spec' },
    approve: { wait: 'build' },
    ready: { fix: 'done', build: 'done' },
    back: { own: 'clar', fix: 'clar', wait: 'spec', build: 'spec' },
    rej: { clar: 'rej', own: 'rej', spec: 'rej', conf: 'rej', wait: 'rej', build: 'rej', fix: 'rej', stop: 'rej' },
    stop: { clar: 'stop', own: 'stop', spec: 'stop', conf: 'stop', wait: 'stop', build: 'stop', fix: 'stop' },
    resume: { stop: 'spec' },
    setTyp: { clar: 'clar', spec: 'clar', conf: 'clar', own: 'fix', wait: 'fix', fix: 'own' },
  };
  for (const act of Object.keys(WANT)) {
    it(act, () => {
      for (const st of STS) {
        const c = { st, ph: ph[st], typ: st === 'fix' ? 'bug' : 'feat', v: 3, prev: st === 'stop' ? 'spec' : '', rounds: { clar: 2, spec: 2 }, chk: {}, doc: {}, ch: 'mail', name: 'רותי' };
        const input = { act, text: 'אפשרי', kind: 'yes', note: 'הערה', typ: c.typ === 'bug' ? 'feat' : 'bug' };
        let got;
        try { got = MR.plan(c, 'm' + 'a'.repeat(32), input, 'u1', 1).next; } catch (e) { assert.equal(e.details && e.details.reason, 'bad-st', act + ' ב-' + st + ': ' + e.message); got = null; }
        assert.equal(got, WANT[act][st] || null, act + ' ב-' + st);
      }
    });
  }
  it('resume בלי מצב קודם תקין – נדחה; back בלי הערה – bad-note; ownReply בלי סוג – bad-kind', () => {
    const r = (c, i) => { try { MR.plan(c, 'm' + 'a'.repeat(32), i, 'u1', 1); return 'ok'; } catch (e) { return e.details.reason; } };
    assert.equal(r({ st: 'stop', prev: 'done' }, { act: 'resume' }), 'bad-st');
    assert.equal(r({ st: 'wait', ph: 'spec' }, { act: 'back', note: ' ' }), 'bad-note');
    assert.equal(r({ st: 'own' }, { act: 'ownReply', text: 'x' }), 'bad-kind');
  });
});
