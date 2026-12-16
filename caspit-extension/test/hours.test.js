'use strict';
// lib/hours.js (0.1.14): ניתוח קובץ "שעות לעובד" – כותרות לפי מילות מפתח, ערכי טקסט ו-Excel, חצות, יציאה חסרה, מבנה לא מוכר, חודשים לסנכרון
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../src/lib/hours.js');
const X = require('../src/lib/xlsx.full.min.js');
const U = require('../src/lib/util.js');

test('CSV כמו בכספית המדומה: כותרת עם שם, תאריך/כניסה/יציאה/הפסקה/סה"כ, שורת סיכום, יציאה חסרה, חוצה חצות', () => {
  const rows = [
    ['דוח שעות עובד - מיכל רוזנצוויג'],
    [],
    ['תאריך', 'יום', 'כניסה', 'יציאה', 'זמן הפסקה', 'סה"כ שעות', 'שעות רגילות', '125%', '150%', 'פעולות'],
    ['03/11/2026', "ב'", '07:41', '15:58', '0:30', '7:47', '7:47', '0', '0', ''],
    ['04/11/2026', "ג'", '7:39', '', '', '', '', '', '', ''],
    ['05/11/2026', "ד'", '22:10', '06:05', '00:15', '', '', '', '', ''],
    ['31/10/2026', "ו'", '08:00', '12:00', '', '4:00', '', '', '', ''],
    ['סה"כ', '', '', '', '', '19:47', '', '', '', ''],
  ];
  const r = H.parse(rows, '2026-11');
  assert.equal(r.ok, true);
  assert.equal(r.nm, 'מיכל רוזנצוויג');
  assert.equal(r.out, 1, 'שורה מחוץ לחודש');
  assert.deepEqual(r.rows, [
    { d: '2026-11-03', i: '07:41', o: '15:58', b: 30, t: 467 },
    { d: '2026-11-04', i: '07:39', o: '', b: 0 },
    { d: '2026-11-05', i: '22:10', o: '06:05', b: 15, t: 460, n: 1 },
  ]);
});

test('xlsx עם ערכים גולמיים: מספר סידורי לתאריך, שבר יממה לשעה ולמשך; תאריך-שעה ביציאה ביום שאחרי', () => {
  const ws = X.utils.aoa_to_sheet([
    ['תאריך', 'שעת כניסה', 'שעת יציאה', 'הפסקה (דקות)', 'סה"כ'],
    [46329, 7 / 24 + 30 / 1440, 16 / 24, 20, 8 / 24 + 10 / 1440],
    [46330, 23 / 24, 46331 + 2 / 24, 0, ''],
  ]);
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'a');
  const u8 = new Uint8Array(X.write(wb, { type: 'array', bookType: 'xlsx' }));
  const rows = U.readRows(u8, 'x.xlsx', X, null);
  const day = (n) => new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10);
  const r = H.parse(rows, day(46329).slice(0, 7));
  assert.equal(r.ok, true);
  assert.deepEqual(r.rows[0], { d: day(46329), i: '07:30', o: '16:00', b: 20, t: 490 });
  assert.deepEqual(r.rows[1], { d: day(46330), i: '23:00', o: '02:00', b: 0, t: 180, n: 1 });
});

test('תאריך בלי שנה – לפי החודש המבוקש (גם מעבר שנה); תאריך ISO; עשרוני = שעות', () => {
  assert.equal(H.pDate('03/11', '2026-11'), '2026-11-03');
  assert.equal(H.pDate('31/12', '2027-01'), '2026-12-31');
  assert.equal(H.pDate('2026-11-03 07:00', '2026-11'), '2026-11-03');
  assert.equal(H.pDate('31/02/2026', '2026-02'), null);
  assert.equal(H.pDate('8:17', '2026-11'), null);
  assert.equal(H.pDur('8.5'), 510); assert.equal(H.pDur('8:17'), 497); assert.equal(H.pDur('30', true), 30); assert.equal(H.pDur('-0:10'), null);
  assert.deepEqual(H.pTime('7:05'), { min: 425 }); assert.equal(H.pTime('abc'), null); assert.equal(H.pTime('25:00'), null);
});

test('מבנה לא מוכר → ok:false (לא שולחים שורות); קובץ ריק עם כותרות → 0 שורות', () => {
  assert.deepEqual(H.parse([['דוח שעות עובד - x'], ['a', 'b'], ['1', '2']], '2026-11'), { ok: false, why: 'no-hdr' });
  assert.deepEqual(H.parse([['שם', 'שעות'], ['x', '8']], '2026-11'), { ok: false, why: 'no-hdr' });
  const r = H.parse([['תאריך', 'כניסה', 'יציאה']], '2026-11');
  assert.equal(r.ok, true); assert.equal(r.rows.length, 0);
  assert.equal(H.parse([['תאריך', 'כניסה', 'יציאה']], '2026-13').ok, false);
});

test('מגבלה: עד 200 שורות לעובד', () => {
  const rows = [['תאריך', 'כניסה', 'יציאה']].concat(Array.from({ length: 300 }, () => ['03/11/2026', '08:00', '09:00']));
  assert.equal(H.parse(rows, '2026-11').rows.length, 200);
});

test('חודשים לסנכרון: בימים 1–5 גם הקודם (גם בינואר); בוקר – רק הנוכחי', () => {
  assert.deepEqual(H.monthsFor('2026-11-22'), ['2026-11']);
  assert.deepEqual(H.monthsFor('2026-11-05'), ['2026-10', '2026-11']);
  assert.deepEqual(H.monthsFor('2027-01-01'), ['2026-12', '2027-01']);
  assert.deepEqual(H.monthsFor('2026-11-02', true), ['2026-11']);
});

test('0.1.15: שורות נתונים שלא פוענחו נספרות ב-bad (לא שורת סה"כ, לא שורה ריקה, לא יום בלי כניסה); קובץ ריק בלי כותרות – ok:false (hours-format, אף פעם לא empty)', () => {
  const HD = ['תאריך', 'כניסה', 'יציאה', 'סה"כ שעות'];
  // כספית שינתה את פורמט התאריך / השעה – אף שורה לא נכנסת, אבל bad > 0 → לא "ריק"
  let r = H.parse([HD, ['Nov 3 2026', '07:41', '15:58', '8:17'], ['Nov 4 2026', '07:39', '', '']], '2026-11');
  assert.equal(r.ok, true); assert.deepEqual(r.rows, []); assert.equal(r.bad, 2, 'תאריך לא מוכר');
  r = H.parse([HD, ['Nov 3 2026', '7h41', '', ''], ['03/11/2026', '7h41', '', '']], '2026-11');
  assert.deepEqual(r.rows, []); assert.equal(r.bad, 2);
  // רק שורת סה"כ, שורות ריקות ויום בלי החתמה → bad = 0 (באמת אין שורות)
  r = H.parse([['דוח שעות עובד - פלוני'], HD, ['03/11/2026', '', '', ''], [], ['', '', '', ''], ['סה"כ', '', '', '0:00']], '2026-11');
  assert.equal(r.ok, true); assert.deepEqual(r.rows, []); assert.equal(r.out, 0); assert.equal(r.bad, 0);
  // קובץ ריק / רק שורת כותרת של הדוח / בלי שורת כותרות → ok:false
  for (const rows of [[], [[]], [['דוח שעות עובד - פלוני']], [['דוח שעות עובד - פלוני'], ['', '']], [['שם', 'ערך']]]) assert.equal(H.parse(rows, '2026-11').ok, false, JSON.stringify(rows));
});

test('0.1.15 emptyPick: רק מי שנשלח בעבר עם שורות; כל העובדים ריקים / יותר מ-2 → אף אחד + hours-empty-many', () => {
  const E = (id, z) => ({ id, z: z ? { '2026-11': 1 } : {} });
  assert.deepEqual(H.emptyPick([E('1', 1), E('2'), E('3', 1)], '2026-11', ['1', '2']), { ids: ['1'], warn: '' });
  assert.deepEqual(H.emptyPick([E('1', 1), E('2'), E('3', 1)], '2026-11', []), { ids: [], warn: '' }, 'לא נשלחו בעבר – אין מה למחוק');
  assert.deepEqual(H.emptyPick([E('1', 1), E('2', 1)], '2026-11', ['1']), { ids: [], warn: 'hours-empty-many' }, 'כל העובדים בסניף ריקים');
  assert.deepEqual(H.emptyPick([E('1', 1), E('2', 1), E('3', 1), E('4', 1), E('5')], '2026-11', ['1', '2', '3']), { ids: [], warn: 'hours-empty-many' }, 'יותר מ-2');
  assert.deepEqual(H.emptyPick([E('1', 1), E('2', 1), E('3')], '2026-11', ['1', '2']), { ids: ['1', '2'], warn: '' }, '2 – מותר');
  assert.deepEqual(H.emptyPick([E('1', 1), E('2')], '2026-10', ['1']), { ids: [], warn: '' }, 'חודש אחר');
});

// 0.1.25 (29.11.2026): הקובץ של העובד הנכון – השם בכותרת מול השם ברשימה
test('sameName: סדר שם פרטי/משפחה לא משנה; שם אחר – false; שם חסר – null', () => {
  const H = require('../src/lib/hours.js');
  assert.equal(H.sameName('אהרון ברגר', 'ברגר אהרון'), true);
  assert.equal(H.sameName('ברגר  אהרון', 'אהרון'), true);
  assert.equal(H.sameName('אהרון ברגר', 'משה כהן'), false);
  assert.equal(H.sameName('אהרון ברגר', 'אהרון כהן'), false);
  assert.equal(H.sameName('', 'משה כהן'), null);
  assert.equal(H.sameName('משה כהן', undefined), null);
  assert.equal(H.sameName("ש' לוי", 'ש לוי'), true);
});

test('0.1.44 חודש בלי נוכחות – הקובץ המקוצר של כספית (עמודה אחת, בלי כניסה / יציאה) → ok, בלי שורות, noCols (לא empty); כל סטייה → ok:false', () => {
  const NOTE1 = 'שעות נוספות מחושבות לפי הגדרות העסק ומוצגות לפי סוג השעות בדוח', NOTE2 = 'שעות העבודה בדוח מוצגות לפי ההחתמות של העובד בשעון הנוכחות, הערה, הערה נוספת ולצורך ההמחשה בלבד בבדיקה';
  const base = () => [['דוח שעות עובד - פלוני אלמוני'], ['תאריך'], ['סה"כ'], [''], [NOTE1], [NOTE2]];
  let r = H.parse(base(), '2026-12');
  assert.deepEqual([r.ok, r.rows, r.out, r.bad, r.noCols, r.nm], [true, [], 0, 0, 1, 'פלוני אלמוני'], JSON.stringify(r));
  // כמו שהספרייה קוראת xlsx: תאים ריקים נוספים בשורה, null
  r = H.parse([['דוח שעות עובד - פלוני', null], ['תאריך', ''], ['סה"כ', null], [], [NOTE1, '']], '2026-12');
  assert.equal(r.ok, true); assert.equal(r.noCols, 1);
  const bad = [
    [['דוח שעות עובד - פלוני'], ['תאריך'], ['03/12/2026']], // תאריך בתא
    [['דוח שעות עובד - פלוני'], ['תאריך'], ['סה"כ 7:41']], // שעה בתא
    [['דוח שעות עובד - פלוני'], ['תאריך'], [0.32]], // מספר (שבר של יממה)
    [['דוח שעות עובד - פלוני'], ['תאריך', 'שם']], // שתי עמודות
    [['תאריך'], ['דוח שעות עובד - פלוני']], // "תאריך" לפני הכותרת
    [['דוח שעות עובד - פלוני'], ['סה"כ']], // בלי "תאריך"
    [['דוח מכירות'], ['תאריך']], // לא דוח שעות עובד
    [['דוח שעות עובד - פלוני'], ['תאריך לידה']], // לא בדיוק "תאריך"
    base().concat(Array.from({ length: 10 }, () => [''])), // יותר מ-15 שורות
    [['דוח שעות עובד - פלוני'], ['', 'תאריך'], ['', '', 'סה"כ']], // פרוס על כמה עמודות
    [['', 'דוח שעות עובד - פלוני'], ['', 'תאריך'], ['', 'סה"כ']], // רק בעמודה ב'
    [['דוח שעות עובד - פלוני'], ['תאריך'], ['8.5']], // מספר כטקסט
    [['דוח שעות עובד - פלוני'], ['תאריך'], ['סה"כ 8']], // סה"כ עם ערך
    [['דוח שעות עובד - פלוני'], ['תאריך'], ['12/2026']], // חודש
    [['דוח שעות עובד - פלוני'], ['תאריך']], // בלי סה"כ
    [['דוח שעות עובד - פלוני'], ['תאריך'], ['סה"כ'], ['כניסה']], // שורה קצרה נוספת
    [['דוח שעות עובד - פלוני'], ['תאריך'], ['סה"כ'], ['הערה ארוכה מאוד בלי המילה הנדרשת, רק טקסט כללי לבדיקה']], // הערה בלי "שעות"
  ];
  for (const rows of bad) { const x = H.parse(rows, '2026-12'); assert.equal(x.ok, false, JSON.stringify(rows)); assert.equal(x.noCols, undefined); }
  // בלם emptyPick: עובד עם nc נספר כ"ריק" – עובד אחד ריק רגיל + כל השאר מקוצרים → אף אחד לא נמחק
  const E = [{ id: '1', z: { '2026-12': 1 }, nc: {} }, { id: '2', z: {}, nc: { '2026-12': 1 } }, { id: '3', z: {}, nc: { '2026-12': 1 } }];
  assert.deepEqual(H.emptyPick(E, '2026-12', ['1'], 2), { ids: [], warn: 'hours-empty-many' });
  E.push({ id: '4', z: {}, nc: {} });
  assert.deepEqual(H.emptyPick(E, '2026-12', ['1'], 2), { ids: ['1'], warn: '' });
  // קובץ רגיל עם כותרות – בלי noCols
  r = H.parse([['דוח שעות עובד - פלוני'], ['תאריך', 'כניסה', 'יציאה'], ['03/12/2026', '07:41', '15:58']], '2026-12');
  assert.equal(r.ok, true); assert.equal(r.rows.length, 1); assert.equal(r.noCols, undefined);
});

// 0.1.51 (סבב בדיקה 1): אבחון רשימת העובדים – lst ו-lstCap (כל lst עד 1500 תווים)
test('0.1.51 lst / lstCap: pg / ncK / ce; מעל 1500 תווים – קיצוץ pg לשלושה ראשונים ושלושה אחרונים (pgN), ואחר כך הסרת שדות; קטן – בלי שינוי', () => {
  const pgs = (n) => Array.from({ length: n }, (_, i) => ({ n: 20, nc: 5, first: i * 25 + 1, last: i * 25 + 25, total: n * 25, page: i + 1, pages: n, vr: [26, 25, 25] }));
  const r = (n) => ({ tot: n * 25, pages: n, noCtl: n * 5, grid: 1, cnt: 26, pgs: pgs(n), dg: { k: { button: n * 5, 'a:hrs-hid': 3 }, cc: 50, rc: 10, cn: 20, rn: 4 } });
  const one = H.lst(r(2));
  assert.deepEqual([one.ce, one.ncK, one.pg.length], [[5, 5], { button: 10, 'a:hrs-hid': 3 }, 2]);
  assert.deepEqual(H.lst({ tot: null, pages: 1, noCtl: 0, grid: 0, cnt: 0 }), { tot: null, pages: 1, noCtl: 0, grid: 0, cnt: 0 }, 'בלי אבחון – כמו 0.1.45');
  const small = [H.lst(r(2)), H.lst(r(2))], j0 = JSON.stringify(small);
  assert.equal(JSON.stringify(H.lstCap(small)), j0, 'קטן – בלי שינוי');
  const big = H.lstCap([H.lst(r(30)), H.lst(r(30))]);
  assert.ok(JSON.stringify(big).length <= 1500, String(JSON.stringify(big).length));
  assert.deepEqual([big[0].pgN, big[0].pg.map((p) => p.page)], [30, [1, 2, 3, 28, 29, 30]]);
  const huge = H.lstCap(Array.from({ length: 6 }, () => H.lst(r(40))));
  assert.ok(JSON.stringify(huge).length <= 1500, String(JSON.stringify(huge).length));
  assert.ok(huge.every((x) => x.tot === 1000 && x.pages === 40), 'השדות הבסיסיים נשארים');
});
// 0.1.55 (סבב בדיקה 1): nh – שורות שלא הוכרעו ("חצי מצוירות" / נגמר תקציב ההמתנה) – באבחון רק כשגדול מ-0, יחד עם short
test('0.1.55 lst: nh רק כשיש; nh 0 – בלי השדה', () => {
  assert.deepEqual(H.lst({ tot: 25, pages: 1, noCtl: 0, nh: 3, short: 1, grid: 1, cnt: -1 }), { tot: 25, pages: 1, noCtl: 0, grid: 1, cnt: -1, short: 1, nh: 3 });
  assert.equal('nh' in H.lst({ tot: 25, pages: 1, noCtl: 0, nh: 0, grid: 1, cnt: -1 }), false);
});
