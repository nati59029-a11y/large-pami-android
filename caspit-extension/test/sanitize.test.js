'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/lib/sanitize.js');

// סודות "שתולים" – אף אחד מהם לא אמור להופיע בדוח אחרי הניקוי
const SECRETS = ['SESSIONabc123def456', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sflKxwRJSMeKKF2QT4fwpM', 'owner@example.co.il', '052-1234567', '0521234567', '+972 52 123 4567',
  '039876543', '123456782', '4580123412341234', 'Zx9kQ2mP7vL4nR8sT1wY6bC3', 'hunter2pass', 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'];
const planted = {
  v: 1,
  cookie: 'sid=SESSIONabc123def456',
  headers: { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sflKxwRJSMeKKF2QT4fwpM', 'x-api-key': 'Zx9kQ2mP7vL4nR8sT1wY6bC3' },
  pages: [{ name: 'catalogs', controls: [
    { tag: 'button', text: 'שלח ל owner@example.co.il' },
    { tag: 'span', text: 'טלפון 052-1234567 או 0521234567 או +972 52 123 4567' },
    { tag: 'span', text: 'ח.פ 039876543 ת"ז 123456782 כרטיס 4580 1234 1234 1234' },
    { tag: 'input', name: 'password', password: 'hunter2pass' },
    { tag: 'a', href: '#/item/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d' },
  ] }],
  net: [{ m: 'GET', p: '/api/x', q: ['token={s}'], url: '/api/x?token=Zx9kQ2mP7vL4nR8sT1wY6bC3&page=2', st: 200, sz: 123456, rh: ['authorization', 'content-type'] }],
  big: 4580123412341234,
};

test('ניקוי: אף סוד שתול לא נשאר', () => {
  const out = JSON.stringify(S.clean(planted));
  for (const s of SECRETS) assert.ok(!out.includes(s), 'leaked: ' + s);
  assert.ok(!/\d{5,}/.test(out.replace(/"(sz|st)":\d+/g, '')), 'long number leaked: ' + out.match(/\d{5,}/));
});

test('ניקוי: המבנה השימושי נשאר (שמות כותרות, טקסט כפתורים, נתיב, סטטוס, גודל)', () => {
  const o = S.clean(planted);
  assert.equal(o.pages[0].controls[0].text.startsWith('שלח ל'), true);
  assert.deepEqual(o.net[0].rh, ['authorization', 'content-type']);
  assert.equal(o.net[0].p, '/api/x');
  assert.equal(o.net[0].st, 200);
  assert.equal(o.net[0].sz, 123456);
  assert.equal(o.headers.Authorization, '[x]');
  assert.equal(o.cookie, '[x]');
  assert.equal(o.pages[0].controls[3].password, '[x]');
  assert.match(o.net[0].url, /token=\[x\]/);
  assert.deepEqual(o.net[0].q, ['token={s}']); // מציין מקום (בלי ערך) נשאר
  assert.equal(o.big, '[n]');
});

test('ניקוי: טקסטים קוצרו ל-200 תווים, עברית ונתיבי # נשמרים', () => {
  const o = S.sanitize({ t: 'א'.repeat(500), h: '#/csv-imports', css: 'div.container>button.btn-primary' });
  assert.ok(o.t.length <= 201);
  assert.equal(o.h, '#/csv-imports');
  assert.equal(o.css, 'div.container>button.btn-primary');
});

test('גודל: דוח גדול מ-1MB מקוצר ומסומן truncated', () => {
  const rep = { v: 1, net: Array.from({ length: 3000 }, () => ({ m: 'GET', p: '/api/items/{n}/' + 'x'.repeat(150), q: ['a'.repeat(150), 'b'.repeat(150), 'c'.repeat(150)], st: 200 })) };
  const o = S.clean(rep);
  assert.ok(S.size(o) <= S.MAX_BYTES, 'size ' + S.size(o));
  assert.equal(o.truncated, true);
  assert.ok(o.net.length > 100);
  const small = S.clean({ v: 1, a: [1, 2] });
  assert.equal(small.truncated, undefined);
});

// ---------- 0.1.10: קובץ שעות עובד מההיכרות (empHours) ----------
test('שורת כותרות של קובץ השעות: רק מילים מוכרות נשלחות, כל תא אחר "?"; מ-5 השורות הראשונות רק סוג התא', () => {
  const NAMES = ['גלעד שפרינצק', 'משה', 'הדס', 'בני', 'מיכל רוזנצוויג', 'דוח שעות עובד - גלעד שפרינצק', 'עובד: דנה', 'שם: יוסי'];
  for (const n of NAMES) assert.equal(S.hdrCell(n), '?', n);
  for (const h of ['תאריך', 'יום', 'כניסה', 'יציאה', 'שעות', 'שעות רגילות', '100%', '125%', '150%', '175%', '200%', '225%', '250%', 'סה"כ', 'סה״כ שעות', 'הפסקה', 'זמן', 'הערות', 'סניף', 'חנות', 'שם העובד', 'כרטיס', 'שעת כניסה', 'כניסה ויציאה', "מס' כרטיס"]) assert.notEqual(S.hdrCell(h), '?', h);
  assert.equal(S.hdrCell(''), '');
  assert.equal(S.hdrCell('x'.repeat(50)), '?');
  const rows = [['דוח שעות עובד - גלעד שפרינצק'], ['תאריך', 'כניסה', 'יציאה', 'שעות רגילות', '125%', 'עובד: גלעד', ''], ['03/11/2026', '07:41', '15:58', '8:17', 0, 'גלעד', ''], ['04/11', '7:39', '16:05', 8.43, '0', '', null], ['סה"כ', '', '', '16:43', '', '', '']];
  const r = S.fileShape(rows, 5);
  assert.equal(r.hi, 1);
  assert.deepEqual(r.hdr, ['תאריך', 'כניסה', 'יציאה', 'שעות רגילות', '125%', '?', '']);
  assert.deepEqual(r.kinds[0], ['text']);
  assert.deepEqual(r.kinds[2], ['date', 'time', 'time', 'time', 'num', 'text', 'empty']);
  assert.deepEqual(r.kinds[3], ['date', 'time', 'time', 'num', 'num', 'empty', 'empty']);
  assert.equal(r.kinds.length, 5);
  const txt = JSON.stringify(S.clean({ files: [r] }));
  for (const x of ['גלעד', 'שפרינצק', '07:41', '15:58', '8:17', '03/11', '16:43', '8.43']) assert.ok(!txt.includes(x), 'דלף לדוח: ' + x);
  // בלי שורה עם 2 כותרות מוכרות – בלי כותרות בכלל
  assert.equal(S.fileShape([['דוח שעות עובד - דנה'], ['דנה', 'כהן']]).hdr, null);
  assert.equal(S.fileShape(null).hdr, null);
});

test('hdrRaw (0.1.12, קובץ מבצעים): שורת הכותרות כמו שהיא – הראשונה עם 2+ תאי טקסט בלבד; מהשורות רק סוג התא', () => {
  const R = [['מבצעים'], ['מספר מבצע', 'שם מבצע', 'מתאריך', 'מחיר מבצע'], [301, 'קוקה קולה 1+1', '01/11/2026', 12.9], ['302', 'במבה', '05/11/2026', 10]];
  const o = S.hdrRaw(R, 5);
  assert.equal(o.hi, 1);
  assert.deepEqual(o.hdr, ['מספר מבצע', 'שם מבצע', 'מתאריך', 'מחיר מבצע']);
  assert.deepEqual(o.kinds[2], ['num', 'text', 'date', 'num']);
  assert.ok(!JSON.stringify(o).includes('קוקה') && !JSON.stringify(o).includes('במבה'));
  assert.equal(S.hdrRaw([[1, 2], ['x']], 5).hdr, null, 'בלי שורת טקסט – בלי כותרות');
});

test('hdrRaw (תיקון בודק 0.1.12): כל תא דרך הרשימה הלבנה; ספרה / ₪ → "?" – שורת נתונים לא דולפת', () => {
  assert.deepEqual(S.hdrRaw([['מזומן', '1,234.50']], 5).hdr, ['מזומן', '?']);
  assert.deepEqual(S.hdrRaw([['קופאי', 'משה כהן']], 5).hdr, ['קופאי', '?']);
  assert.deepEqual(S.hdrRaw([['מבצע', '₪ 10', 'קוקה קולה', 'אשראי']], 5).hdr, ['מבצע', '?', '?', 'אשראי']);
  const t = JSON.stringify([S.hdrRaw([['מזומן', '1,234.50']], 5), S.hdrRaw([['קופאי', 'משה כהן']], 5)]);
  for (const x of ['1,234', 'משה', 'כהן']) assert.ok(!t.includes(x), x);
  assert.deepEqual(S.hdrStrict(['125%', 'שעות', 'סה"כ']), ['?', 'שעות', 'סה"כ']);
});

test('listSafe (0.1.13): רק תווית מוכרת שאינה של אנשים; אפשרות לא מוכרת → ?; שם סניף מתוך טקסט ארוך', () => {
  assert.deepEqual(S.listSafe('אמצעי תשלום', ['מזומן', 'אשראי', 'הקפה', "צ'ק"]), { lbl: 'אמצעי תשלום', opts: ['מזומן', 'אשראי', 'הקפה', "צ'ק"] });
  assert.deepEqual(S.listSafe('קופה', ['כל הקופות', 'קופה 2', 'יוסי כהן', '4580123412341234']), { lbl: 'קופה', opts: ['כל הקופות', 'קופה 2', '?', '?'] });
  assert.deepEqual(S.listSafe('סניף', ["לארג' פעמי-נחל לכיש"], ['יהודה הנשיא', 'נחל לכיש']).opts, ['נחל לכיש']);
  for (const l of ['קופאי', 'לקוח', 'שם עובד', 'בחר משתמש', 'סוכן', 'בלבלה', '', 'קופה 3']) assert.equal(S.listSafe(l, ['מזומן']), null, l);
});

test('promoText / promoField (0.1.28, טופסי מבצע): תווית / כותרת / כפתור רק דרך הרשימה הלבנה; placeholder – צורה; אפשרויות רק לרשימה מוכרת שאינה של אנשים / פריטים', () => {
  for (const t of ['סוג מבצע', 'מתאריך', 'עד תאריך', 'שם מבצע', 'פרטי מבצע', 'מוצרים במבצע', 'שמור', 'ביטול', 'מחק מבצע', 'הוספת מבצע', 'כל הימים', 'קנה X קבל Y']) assert.equal(S.promoText(t), t, t);
  for (const t of ['עריכת מבצע – קוקה קולה 1+1', 'קנה 2 קבל 1', 'מחיר 13.90', '₪ 10', 'משה כהן', '0521234567', 'a'.repeat(41)]) assert.equal(S.promoText(t), '?', t);
  assert.equal(S.promoShape('050-1234567'), '999-9999999'); assert.equal(S.promoShape('dd/mm/yyyy'), 'dd/mm/yyyy'); assert.equal(S.promoShape('הקלד שם לקוח'), 'א א א');
  const f = S.promoField({ lbl: 'סוג מבצע זלמן', kind: 'select', req: true, vis: true, filled: true, n: 4, opts: ['בחר סוג', 'מחיר קבוע', 'מחיר 12.90', '1234567'] });
  assert.deepEqual(f, { lbl: '?', kind: 'select', req: true, vis: true, filled: true, n: 4 }, 'תווית לא מוכרת → ? ובלי אפשרויות (רק המספר)');
  const g = S.promoField({ lbl: 'סוג מבצע', kind: 'select', n: 4, opts: ['בחר סוג', 'מחיר קבוע', 'מחיר 12.90', '1234567'] });
  assert.deepEqual(g.opts, ['בחר סוג', 'מחיר קבוע', 'א 99.99', '9999999'], 'אפשרות עם ספרה – צורה בלבד');
  for (const l of ['מועדון לקוחות', 'לקוח', 'מוצרים', 'פריט', 'חברי מועדון']) assert.equal(S.promoField({ lbl: l, kind: 'select', n: 2, opts: ['א', 'ב'] }).opts, undefined, l);
  assert.equal(S.promoField({ lbl: 'סוג הטבה', kind: 'multiselect', search: true, async: true, n: 0, opts: [] }).opts, undefined, 'אסינכרונית – רק המספר');
  const d = S.promoField({ lbl: 'מתאריך', kind: 'date', dp: 'vdp', fmt: 'dd/mm/yyyy', ph: '01/11/2026', filled: true, value: '01/11/2026', cur: 'x' });
  assert.equal(d.fmt, 'dd/mm/yyyy'); assert.equal(d.phShape, '99/99/9999'); assert.equal(d.value, undefined); assert.equal(d.cur, undefined);
  assert.equal(S.promoField({ fmt: '01/11/2026' }).fmt, undefined, 'fmt שאינו תבנית – לא יוצא');
});

test('תיקוני בודק 0.1.28 (סבב 1): ליקוי 1 – כותרות וכפתורים בלי ספרה / % / ₪ / שקל; כותרת עריכה – רק המילים המבניות שבתחילתה', () => {
  for (const t of ['עריכת מבצע - קנה 2 קבל 1', 'עריכת מבצע: 1+1 על כל המוצרים', 'הנחה 50 שקל', 'עריכת מבצע 20% הנחה', 'הנחה בשקלים']) assert.equal(S.promoText(t), '?', t);
  assert.equal(S.promoHead('עריכת מבצע: 1+1 על כל המוצרים', true), 'עריכת מבצע ?');
  assert.equal(S.promoHead('עריכת מבצע הנחה על כל המוצרים', true), 'עריכת מבצע ?', 'שם מבצע שכולו מילים מוכרות – גם הוא לא יוצא');
  assert.equal(S.promoHead('קוקה קולה', true), '?');
  for (const t of ['פרטי מבצע', 'תנאי המבצע', 'מוצרים במבצע', 'עריכת מבצע']) assert.equal(S.promoHead(t, true), t, t);
  assert.equal(S.promoHead('הוספת מבצע', false), 'הוספת מבצע');
});

test('תיקוני בודק 0.1.28 (סבב 1): ליקוי 2 – אפשרויות רק לתווית סוג מבצע / הנחה / ימים, וכל אפשרות רק מילים מוכרות בלי ספרות', () => {
  for (const l of ['בחר', 'בחירה', 'שם', 'ספק', 'תנאים', 'קטגוריה', 'סניף']) assert.equal(S.promoField({ lbl: l, kind: 'select', n: 2, opts: ['יוסי כהן', 'דנה לוי'] }).opts, undefined, l);
  assert.deepEqual(S.promoField({ lbl: 'סוג הנחה', kind: 'select', n: 5, opts: ['10', '50', '200 שקל', 'אחוז הנחה', 'יוסי כהן'] }).opts, ['99', '99', '999 א', 'אחוז הנחה', '?']);
  assert.deepEqual(S.promoField({ lbl: 'סוג', kind: 'multiselect', n: 2, opts: ['מחיר קבוע', 'קנה X קבל Y'] }).opts, ['מחיר קבוע', 'קנה X קבל Y']);
  const t = JSON.stringify([S.promoField({ lbl: 'בחר', kind: 'select', n: 1, opts: ['יוסי כהן'] }), S.promoField({ lbl: 'סוג מבצע', kind: 'select', n: 1, opts: ['יוסי כהן 50'] })]);
  for (const x of ['יוסי', 'כהן', '50']) assert.ok(!t.includes(x), x);
});

test('תיקוני בודק 0.1.28 (סבב 1): ליקוי 3 – תיבת סימון / רדיו בלי filled (המצב המסומן)', () => {
  for (const k of ['checkbox', 'radio']) assert.equal(S.promoField({ lbl: 'פעיל', kind: k, filled: true }).filled, undefined, k);
  assert.equal(S.promoField({ lbl: 'כמות', kind: 'number', filled: true }).filled, true);
});

test('0.1.29 promoRaw / promoField raw: טקסט גולמי עד 80 תווים עם הניקוי הכללי; לקוחות / מועדון / טלפון – רק המספר; מוצרים – מותר; עריכה – בלי def, כותרות רק המילים המבניות', () => {
  assert.equal(S.promoRaw('הנחה מיוחדת לפריט'), 'הנחה מיוחדת לפריט');
  assert.equal(S.promoRaw('מבצע 12345678 טלפון 052-1234567 owner@example.co.il'), 'מבצע [n] טלפון [phone] [email]');
  assert.equal(S.promoRaw('א'.repeat(100)).length, 80);
  const raw = { raw: true };
  const f = S.promoField({ lbl: 'כמות *', kind: 'number', vis: true, filled: true, ord: 3, name: 'qty', id: 'q12345', min: '1', max: '99', step: '0.5', def: '1', help: 'עזרה', title: 'כמה', grp: 'מבצע חדש', near: 'סוג מבצע', nearH: true, ph: '0.00', value: 'סודי', cur: 'x' }, raw);
  assert.deepEqual(f, { lbl: 'כמות', kind: 'number', req: false, vis: true, ord: 3, filled: true, name: 'qty', id: 'q{n}', ph: '0.00', help: 'עזרה', title: 'כמה', grp: 'מבצע חדש', near: 'סוג מבצע', min: '1', max: '99', step: '0.5', def: '1' });
  const e = S.promoField({ lbl: 'כמות', kind: 'number', def: '7', grp: 'עריכת מבצע קוקה קולה 1+1', near: 'קוקה קולה', nearH: true, min: 'abc' }, { raw: true, edit: true });
  assert.deepEqual([e.def, e.grp, e.near, e.min], [undefined, 'עריכת מבצע ?', '?', undefined]);
  assert.equal(S.promoField({ lbl: 'שם', kind: 'text', def: 'קוקה' }, raw).def, undefined, 'def – רק מספר');
  for (const c of [{ lbl: 'מועדון לקוחות' }, { lbl: '', ph: 'חיפוש לקוח' }, { lbl: '?', grp: 'חברי מועדון' }, { lbl: 'טלפון' }, { lbl: '', title: 'שם לקוח' }]) {
    const o = S.promoField(Object.assign({ kind: 'multiselect', n: 2, opts: ['משה כהן', 'רות לוי'] }, c), raw);
    assert.deepEqual([o.n, o.opts, o.optsHidden], [2, undefined, 'person'], JSON.stringify(c));
  }
  const it = S.promoField({ lbl: 'מוצרים', kind: 'multiselect', n: 45, opts: Array.from({ length: 45 }, (_, i) => 'קוקה קולה ' + i) }, raw);
  assert.deepEqual([it.opts.length, it.opts[0]], [40, 'קוקה קולה 0']);
  assert.deepEqual(S.promoIcon({ t: '', title: 'עזרה', icon: 'fa fa-question-circle', cls: 'btn btn123', bad: 'denied', on: true }), { title: 'עזרה', icon: 'fa fa-question-circle', cls: 'btn btn', bad: 'denied', on: true });
  const l = S.promoList({ cols: ['מזהה', 'שם'], ag: true, sum: { first: 1, last: 19, total: 57, page: 1, pages: 3, txt: '1 עד 19 מתוך 57' }, filters: [{ k: 'cb', t: 'הצג מבצעים לא פעילים' }] });
  assert.deepEqual(l, { cols: ['מזהה', 'שם'], ag: true, sum: { first: 1, last: 19, total: 57, page: 1, pages: 3, txt: '1 עד 19 מתוך 57' }, filters: [{ k: 'cb', t: 'הצג מבצעים לא פעילים' }] });
  // תיקון בודק 0.1.29 (סבב 1): בעריכה – בלי title / עזרה, כותרת קרובה רק אם היא כותרת; person (מ-selectors) → רק המספר; סמלים בלי class של מצב
  const e2 = S.promoField({ lbl: 'שם', kind: 'text', help: 'קוקה קולה 1+1', title: 'קוקה קולה', near: 'קוקה', ptxt: 'פעיל' }, { raw: true, edit: true });
  assert.deepEqual([e2.help, e2.title, e2.near, e2.ptxt], [undefined, undefined, undefined, 'פעיל']);
  assert.equal(S.promoField({ lbl: 'מבצע', kind: 'text', near: 'פרטי מבצע', nearH: true }, { raw: true, edit: true }).near, 'פרטי מבצע');
  assert.deepEqual(S.promoField({ lbl: '', kind: 'multiselect', n: 2, opts: ['א', 'ב'], person: true }, { raw: true, edit: true }).optsHidden, 'person');
  assert.deepEqual(S.promoIconEdit({ t: '', title: 'מצב', icon: 'fa fa-toggle-on', cls: 'btn btn-primary active is-on', on: true }), { title: 'מצב', icon: 'fa', cls: 'btn' });
  assert.deepEqual(S.promoIconEdit({ icon: 'fa-check-square checked', cls: 'selected' }), {});
  // בלי raw – ההתנהגות של 0.1.28 (רשימה לבנה) לא השתנתה
  assert.equal(S.promoField({ lbl: 'הנחה מיוחדת ללקוח', kind: 'text' }).lbl, '?');
});

test('0.1.30 promoSchema: רק סוגים, אורכי מערכים ושמות מפתחות; ערך שהגיע בטעות → ?; מפתח שהוא נתון → {n} (נספר)', () => {
  const r = S.promoSchema({ promo: { st: 200, keys: 9, s: { t: 'obj', k: { id: 'num', name: 'קוקה קולה', price: 13.9, ok: true, '7290000000017': 'str', 'phone_0521234567': 'str', 'שם': 'str', items: { t: 'arr', n: 2, of: { t: 'obj', k: { barcode: 'str', x: { t: 'arr', n: '5', of: ['str', 'num'] } } } } } } }, junk: { s: 'x' } });
  assert.deepEqual(r, { promo: { st: 200, keys: 8, s: { t: 'obj', k: { id: 'num', name: '?', price: '?', ok: '?', '{n}#': 3, '{n}': 'str', items: { t: 'arr', n: 2, of: { t: 'obj', k: { barcode: 'str', x: { t: 'arr', of: ['str', 'num'] } } } } } } } });
  assert.ok(!/קוקה|13\.9|7290000000017|0521234567/.test(JSON.stringify(r)));
});
