'use strict';
// "תטפלי בזה" שלב 2 (29.11.2026): firebase/functions/lib/sec-th.js – בדיקות יחידה, בלי אמולטור ובלי רשת.
// docPick (איזה מסמך – בקוד), cleanPlan (רשימת צעדים סגורה, נמען רק מהכרטיס/שולח מאומת), autoNo (מתי לא לבד), ruleMatch/ruleFor (מייל + כרטיס).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../functions/lib/sec-th');

const OPEN1 = [{ id: 'invD7', no: 7, open: 117000 }];
const pick = (f, st) => S.docPick(Object.assign({ lang: 'he' }, f), Object.assign({ bt: 'osek', rate: 18, open: [] }, st || {}));

describe('docWant – מה שהמנהל כתב קובע (23.12.2026)', () => {
  const cases = [
    ['לטפל במייל לפי הבקשה של הלקוח\nהקבלה צריכה להיות על שם טובה וברכה', 'rc'],
    ['1 לקוח חדש על שם טובה וברכה 2 להוציא קבלה', 'rc'],
    ['להפיק קבלה ולא חשבונית מס', 'rc'],
    ['לא חשבונית מס, אלא רק קבלה', 'rc'],
    ['לא חשבונית מס קבלה, רק קבלה', 'rc'],
    ['קבלה בלי חשבונית', 'rc'],
    ['לא להפיק חשבונית מס, להוציא קבלה', 'rc'],
    ['להפיק קבלה\nבעצם חשבונית מס קבלה', 'ir'],
    ['לא קבלה, אלא חשבונית מס קבלה', 'ir'],
    ['חשבונית מס/קבלה', 'ir'],
    ['להפיק קבלה\nהלקוח הוא אמשינאוו', 'rc'],
    ['להפיק קבלה\nלא קבלה, חשבונית מס', 'inv'],
    ['הלקוח מבקש קבלה. להכין אותה ולשלוח לו', ''],
    ['לא להפיק קבלה', ''],
    ['לפי הבקשה של הלקוח', ''], ['', ''],
  ];
  for (const [t, w] of cases) it(JSON.stringify(t) + ' → ' + (w || 'לא נקבע'), () => assert.equal(S.docWant(t), w));
  it('קבלה במפורש, שולם, בלי חשבונית פתוחה → קבלה בלבד', () => assert.deepEqual(pick({ paid: true, amt: 304.28, method: 'transfer', want: 'ir' }, { force: 'rc' }), { t: 'rc', amt: 30428, vm: 'inc', method: 'transfer', only: true }));
  it('קבלה במפורש – יש חוב בסכום אחר → עדיין שאלה', () => assert.equal(pick({ paid: true, amt: 1000 }, { force: 'rc', open: OPEN1 }).ask, 'amt-mismatch'));
  it('קבלה במפורש – הלקוח לא כתב ששילם → שאלה', () => assert.equal(pick({ paid: false, amt: 100, want: 'rc' }, { force: 'rc' }).ask, 'unclear'));
  it('עוסק פטור שביקש קבלה → קבלה', () => assert.equal(pick({ paid: true, amt: 100 }, { force: 'rc', bt: 'patur' }).t, 'rc'));
});

describe('docPick – איזה מסמך (טבלת מקרים)', () => {
  const cases = [
    // [שם, עובדות, מצב, צפוי: t או ask]
    ['העברה + חשבונית פתוחה באותו סכום → קבלה בלבד, מוקצית לה', { paid: true, amt: 1170, method: 'transfer', want: '?' }, { open: OPEN1 }, 'rc'],
    ['העברה + מספר חשבונית שהלקוח מזכיר ותואם → קבלה', { paid: true, amt: 1170, ref: '7', want: 'rc' }, { open: OPEN1 }, 'rc'],
    ['העברה בלי חשבונית פתוחה → חשבונית מס קבלה', { paid: true, amt: 1170, method: 'transfer', want: '?' }, {}, 'ir'],
    ['"העברתי, לשלוח חשבונית?" בלי חשבונית פתוחה → חשבונית מס קבלה', { paid: true, amt: 1170, want: 'inv' }, {}, 'ir'],
    ['"תשלחו חשבונית ואשלם בשוטף" → חשבונית מס', { paid: false, amt: 500, want: 'inv' }, {}, 'inv'],
    ['שולם, סכום לא תואם לחשבונית פתוחה → שאלה', { paid: true, amt: 1000 }, { open: OPEN1 }, 'amt-mismatch'],
    ['שולם, שתי חשבוניות שסכומן יחד = הסכום → שאלה', { paid: true, amt: 300 }, { open: [{ id: 'invD1', no: 1, open: 10000 }, { id: 'invD2', no: 2, open: 20000 }] }, 'multi-sum'],
    ['שולם, שתי חשבוניות באותו סכום → שאלה', { paid: true, amt: 100 }, { open: [{ id: 'invD1', no: 1, open: 10000 }, { id: 'invD2', no: 2, open: 10000 }] }, 'multi-match'],
    ['מספר חשבונית שלא קיים → שאלה', { paid: true, amt: 1170, ref: '99' }, { open: OPEN1 }, 'ref-unknown'],
    ['מספר חשבונית קיים, סכום שונה → שאלה', { paid: true, amt: 100, ref: 'invD7' }, { open: OPEN1 }, 'amt-mismatch'],
    ['שולם בלי סכום → שאלה', { paid: true, amt: null }, {}, 'no-amt'],
    ['סכום 3 ספרות אחרי הנקודה → שאלה', { paid: true, amt: 10.005 }, {}, 'no-amt'],
    ['סכום שלילי → שאלה', { paid: true, amt: -50 }, {}, 'no-amt'],
    ['סכום כמחרוזת → שאלה', { paid: true, amt: '1170' }, {}, 'no-amt'],
    ['חשבונית לתשלום בלי סכום → שאלה', { paid: false, want: 'inv' }, {}, 'no-amt'],
    ['עסק פטור → שאלה (אין חשבונית מס)', { paid: true, amt: 100 }, { bt: 'patur' }, 'patur'],
    ['לקוח עסקי מעל סף הקצאה, שולם → שאלה (לא לבד)', { paid: true, amt: 11800 }, { ws: true, amin: 5000 }, 'alloc'],
    ['לקוח עסקי מעל סף הקצאה, חשבונית → שאלה', { paid: false, amt: 11800, want: 'inv' }, { ws: true, amin: 5000 }, 'alloc'],
    ['לקוח עסקי מתחת לסף → חשבונית מס קבלה', { paid: true, amt: 1180 }, { ws: true, amin: 5000 }, 'ir'],
    ['לקוח פרטי מעל הסף – הקצאה לא נדרשת', { paid: true, amt: 11800 }, { ws: false, amin: 5000 }, 'ir'],
    ['קבלה על חשבונית פתוחה גם ללקוח עסקי מעל הסף (קבלה בלי הקצאה)', { paid: true, amt: 11800 }, { ws: true, amin: 5000, open: [{ id: 'invO3', no: 3, open: 1180000 }] }, 'rc'],
    ['לא שולם ולא ביקש חשבונית → שאלה', { paid: false, want: '?' }, {}, 'unclear'],
    ['לא שולם ומבקש קבלה → שאלה', { paid: false, amt: 100, want: 'rc' }, {}, 'unclear'],
    ['paid לא ברור (חסר) → שאלה', { amt: 100, want: 'inv' }, {}, 'unclear'],
    ['ניסוח באנגלית → שאלה (לא לבד)', { lang: 'en', paid: true, amt: 100 }, {}, 'lang'],
    ['ניסוח בשפה אחרת → שאלה', { lang: 'ar', paid: false, amt: 100, want: 'inv' }, {}, 'lang'],
    ['שפה לא זוהתה (אין lang) → שאלה', { lang: undefined, paid: true, amt: 100 }, {}, 'lang'],
    ['עובדות חסרות לגמרי → שאלה', null, null, 'unclear'],
  ];
  for (const [name, f, st, want] of cases) {
    it(name, () => {
      const r = f === null ? S.docPick(null, null) : pick(f, st);
      if (['inv', 'ir', 'rc'].includes(want)) { assert.equal(r.t, want, JSON.stringify(r)); assert.equal(r.ask, undefined); }
      else { assert.equal(r.ask, want, JSON.stringify(r)); assert.ok(r.q && typeof r.q === 'string'); assert.equal(r.t, undefined); }
    });
  }
  it('הקבלה מוקצית לחשבונית הנכונה, באגורות; method לא מוכר → other', () => {
    const r = pick({ paid: true, amt: 1170, method: 'bitcoin' }, { open: [{ id: 'invD1', no: 1, open: 5000 }, { id: 'invD7', no: 7, open: 117000 }] });
    assert.deepEqual(r, { t: 'rc', amt: 117000, vm: 'inc', method: 'other', alloc: [{ inv: 'invD7', amt: 117000 }] });
    assert.deepEqual(pick({ paid: true, amt: 1170, method: 'transfer' }), { t: 'ir', amt: 117000, vm: 'inc', method: 'transfer' });
  });
});

describe('cleanPlan – רשימת צעדים סגורה', () => {
  const ctx = { to: ['Dana@X.invalid', 'auth@sender.invalid'] };
  const doc = { k: 'doc', a: { t: 'ir', vm: 'inc', lines: [{ n: 'תשלום עבור הזמנה', q: 1, p: 1170 }], pay: { method: 'transfer' } } };
  it('תרחיש הצילום: לקוח חדש → חשבונית מס קבלה → שליחה → סימון טופל', () => {
    const r = S.cleanPlan([{ k: 'cust', a: { card: { bn: 'חברת דוגמה בע"מ', vat: '515555555', phone: '050-1234567', mail: 'Dana@X.invalid' } } }, doc, { k: 'send', a: { to: 'dana@x.invalid' } }, { k: 'done' }], ctx);
    assert.equal(r.ok, true, JSON.stringify(r.errs));
    assert.deepEqual(r.steps.map((s) => s.k), ['cust', 'doc', 'send', 'done']);
    assert.equal(r.steps[0].a.card.phone, '0501234567');
    assert.equal(r.steps[0].a.card.mail, 'dana@x.invalid');
    assert.equal(r.steps[2].a.to, 'dana@x.invalid');
  });
  it('צעד לא מוכר → כל התוכנית נדחית', () => {
    for (const k of ['pay', 'delete', 'forward', 'rule', '__proto__']) assert.equal(S.cleanPlan([{ k, a: {} }], ctx).ok, false, k);
    assert.deepEqual(S.cleanPlan([{ k: 'reply', a: { text: 'שלום' } }, { k: 'wire', a: {} }], ctx).errs, [{ i: 1, why: 'bad-kind' }]);
  });
  it('כתובת יעד מגוף המייל (לא בכרטיס / לא השולח המאומת) → נדחה', () => {
    const r = S.cleanPlan([doc, { k: 'send', a: { to: 'x@evil.example' } }], ctx);
    assert.equal(r.ok, false); assert.equal(r.errs[0].why, 'bad-to');
    assert.equal(S.cleanPlan([doc, { k: 'send', a: { to: 'dana@x.invalid' } }], {}).ok, false); // בלי רשימת כתובות מותרות – אין שליחה
  });
  it('ארגומנט לא מוכר / שדה נוסף בצעד → נדחה', () => {
    assert.equal(S.cleanPlan([{ k: 'reply', a: { text: 'x', to: 'a@b.co' } }], ctx).ok, false);
    assert.equal(S.cleanPlan([{ k: 'reply', a: { text: 'x' }, run: true }], ctx).ok, false);
    assert.equal(S.cleanPlan([{ k: 'doc', a: Object.assign({}, doc.a, { cust: 'c1' }) }], ctx).ok, false);
    assert.equal(S.cleanPlan([{ k: 'done', a: { x: 1 } }], ctx).ok, false);
  });
  it('מסמך: סוג/vm/סכומים/שורות/תשלום לא תקינים → נדחה', () => {
    const bad = [
      { t: 'cr', vm: 'inc', lines: [{ n: 'x', q: 1, p: 1 }] },
      { t: 'ir', vm: 'x', lines: [{ n: 'x', q: 1, p: 1 }], pay: { method: 'cash' } },
      { t: 'ir', vm: 'inc', lines: [{ n: 'x', q: 1, p: 1 }] },
      { t: 'ir', vm: 'inc', lines: [{ n: 'x', q: 1, p: 1 }], pay: { method: 'crypto' } },
      { t: 'inv', vm: 'inc', lines: [{ n: 'x', q: 1, p: 1 }], pay: { method: 'cash' } },
      { t: 'inv', vm: 'inc', lines: [{ n: 'x', q: 1, p: 0 }] },
      { t: 'inv', vm: 'inc', lines: [{ n: 'x', q: 1, p: 1.005 }] },
      { t: 'inv', vm: 'inc', lines: [{ n: 'x', q: -1, p: 1 }] },
      { t: 'inv', vm: 'inc', lines: [{ n: 'חשבון 123456789', q: 1, p: 1 }] },
      { t: 'inv', vm: 'inc', lines: [{ n: 'x'.repeat(81), q: 1, p: 1 }] },
      { t: 'inv', vm: 'inc', lines: [] },
      { t: 'rc', vm: 'inc', amt: 0, pay: { method: 'cash' } },
      { t: 'rc', vm: 'inc', amt: 10, lines: [{ n: 'x', q: 1, p: 10 }], pay: { method: 'cash' } },
    ];
    for (const a of bad) assert.equal(S.cleanPlan([{ k: 'doc', a }], ctx).ok, false, JSON.stringify(a));
    const rcOk = S.cleanPlan([{ k: 'doc', a: { t: 'rc', vm: 'inc', amt: 1170, pay: { method: 'transfer', conf: 'AB-12' } } }], ctx);
    assert.equal(rcOk.ok, true);
  });
  it('סדר וכמות: שליחה בלי מסמך / לפני מסמך, שני מסמכים, done לא אחרון, יותר מ-10 צעדים, ריק → נדחה', () => {
    assert.equal(S.cleanPlan([{ k: 'send', a: { to: 'dana@x.invalid' } }], ctx).errs[0].why, 'send-no-doc');
    assert.equal(S.cleanPlan([{ k: 'send', a: { to: 'dana@x.invalid' } }, doc], ctx).ok, false);
    assert.equal(S.cleanPlan([doc, doc], ctx).ok, false);
    assert.equal(S.cleanPlan([{ k: 'done' }, { k: 'reply', a: { text: 'x' } }], ctx).ok, false);
    assert.equal(S.cleanPlan([doc, { k: 'cust', a: { card: { ct: 'דנה' } } }], ctx).ok, false);
    assert.equal(S.cleanPlan(Array.from({ length: 11 }, () => ({ k: 'reply', a: { text: 'x' } })), ctx).ok, false);
    assert.equal(S.cleanPlan([], ctx).ok, false);
    assert.equal(S.cleanPlan('reply', ctx).ok, false);
  });
  it('טקסט: תווי בקרה וכיווניות מוסרים; ארוך מדי / ריק → נדחה; askCust רק עם need מרשימה', () => {
    const r = S.cleanPlan([{ k: 'askCust', a: { text: '‮מה הח"פ?\u0007 ', need: ['vat'] } }], ctx);
    assert.equal(r.ok, true); assert.equal(r.steps[0].a.text, 'מה הח"פ?');
    assert.equal(S.cleanPlan([{ k: 'askCust', a: { text: 'x', need: ['password'] } }], ctx).ok, false);
    assert.equal(S.cleanPlan([{ k: 'askMgr', a: { text: 'x'.repeat(501) } }], ctx).ok, false);
    assert.equal(S.cleanPlan([{ k: 'reply', a: { text: '   ' } }], ctx).ok, false);
    assert.equal(S.cleanPlan([{ k: 'reply', a: { text: 'x'.repeat(5000) } }], ctx).ok, true);
  });
  it('כרטיס לקוח: בלי שם / ח"פ לא תקין / טלפון לא תקין / מייל לא תקין / שדה לא מוכר → נדחה', () => {
    for (const card of [{ vat: '515555555' }, { bn: 'x', vat: '12ab' }, { bn: 'x', phone: '12' }, { bn: 'x', mail: 'not-mail' }, { bn: 'x', iban: 'IL1' }])
      assert.equal(S.cleanPlan([{ k: 'cust', a: { card } }], ctx).ok, false, JSON.stringify(card));
    assert.equal(S.cleanPlan([{ k: 'cust', a: { card: { ct: 'דנה' }, ws: 'yes' } }], ctx).ok, false);
  });
});

describe('autoNo – מתי לא לבד', () => {
  const OK = { stop: false, save: false, auth: true, sus: false, instr: false, hum: true, old: false, ownerOk: true, perm: 'auto', off: true,
    rule: { on: true, mode: 'auto', t: 'auto' }, pick: { t: 'ir', amt: 117000 }, dupMail: false, dup7: false, dayN: 0, ruleDayN: 0 };
  const no = (patch) => S.autoNo(Object.assign({}, OK, patch));
  it('כל התנאים עוברים → מותר; בלי תקרת סכום (גם ₪900,000)', () => {
    assert.deepEqual(no({}), []);
    assert.deepEqual(no({ pick: { t: 'ir', amt: 90000000 } }), []);
  });
  it('כל תנאי נכשל בנפרד → סיבה', () => {
    const t = [
      [{ stop: true }, 'stop'], [{ save: true }, 'save'], [{ auth: false }, 'not-auth'], [{ sus: true }, 'sus'], [{ instr: true }, 'instr'],
      [{ hum: false }, 'not-human'], [{ old: true }, 'old'], [{ ownerOk: false }, 'owner'], [{ perm: 'approve' }, 'perm'], [{ perm: undefined }, 'perm'],
      [{ off: false }, 'draft'], [{ rule: { on: false, mode: 'auto' } }, 'rule-off'], [{ rule: { on: true, mode: 'offer' } }, 'offer'],
      [{ pick: { ask: 'unclear' } }, 'pick'], [{ pick: { ask: 'alloc' } }, 'alloc'], [{ rule: { on: true, mode: 'auto', t: 'inv' } }, 'rule-t'],
      [{ dupMail: true }, 'dup-mail'], [{ dup7: true }, 'dup-7d'], [{ dayN: 20 }, 'day-cap'], [{ ruleDayN: 3 }, 'rule-day-cap'],
    ];
    for (const [p, why] of t) assert.deepEqual(no(p), [why], JSON.stringify(p));
    assert.ok(S.autoNo({}).length > 5);
  });
});

describe('ruleMatch / ruleFor – לפי מייל וגם לפי כרטיס', () => {
  const rule = { id: 'r1', cust: 'c1', mails: ['old@client.invalid'], on: true };
  const card = { name: 'לקוח', mail: 'Main@Client.invalid', cts: [{ n: 'רו"ח', mail: 'acc@client.invalid' }, { n: 'בלי מייל' }] };
  it('כתובת מהכלל, מהכרטיס, או מאיש קשר בכרטיס → מתאים (בלי תלות באותיות גדולות/רווחים)', () => {
    assert.equal(S.ruleMatch('old@client.invalid', rule, card), true);
    assert.equal(S.ruleMatch(' MAIN@client.invalid ', rule, card), true);
    assert.equal(S.ruleMatch('acc@client.invalid', rule, card), true);
    assert.deepEqual(S.cardMails(card), ['main@client.invalid', 'acc@client.invalid']);
  });
  it('כתובת אחרת / כלל כבוי / לקוח הועבר או חסום / כרטיס חסר / כתובת לא תקינה → לא מתאים', () => {
    assert.equal(S.ruleMatch('other@client.invalid', rule, card), false);
    assert.equal(S.ruleMatch('old@client.invalid', Object.assign({}, rule, { on: false }), card), false);
    assert.equal(S.ruleMatch('main@client.invalid', rule, Object.assign({}, card, { mv: 't1' })), false);
    assert.equal(S.ruleMatch('main@client.invalid', rule, Object.assign({}, card, { blk: true })), false);
    assert.equal(S.ruleMatch('old@client.invalid', rule, null), false);
    assert.equal(S.ruleMatch('Name <main@client.invalid>', rule, card), false);
  });
  it('כתובת שהוסרה מהכרטיס ולא ברשימת הכלל → לא מתאים', () => {
    assert.equal(S.ruleMatch('acc@client.invalid', rule, { mail: 'main@client.invalid' }), false);
  });
  it('ruleFor: כלל אחד → הוא; שני כללים של לקוחות שונים לאותה כתובת → null (לא מנחשים)', () => {
    const r2 = { id: 'r2', cust: 'c2', mails: [], on: true };
    assert.equal(S.ruleFor('acc@client.invalid', [rule, r2], { c1: card, c2: { mail: 'x@y.invalid' } }).id, 'r1');
    assert.equal(S.ruleFor('acc@client.invalid', [rule, r2], { c1: card, c2: { mail: 'acc@client.invalid' } }), null);
    assert.equal(S.ruleFor('nobody@x.invalid', [rule], { c1: card }), null);
  });
});

describe('sec-th: בלי מסד ובלי רשת', () => {
  it('הקובץ לא טוען מודולים (require) ולא פונה לרשת', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'functions', 'lib', 'sec-th.js'), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/require\(|fetch\(|https?:|firestore|getFirestore/i.test(src));
  });
});

describe('1.12.2026: "על שם", כתובות הכרטיס, שם לקוח, פרטי בנק', () => {
  const K = require('../functions/lib/sec-know');
  it('billToOf: שם חובה, ח"פ 9 ספרות (רווחים / מקפים מנוקים), כתובת עד 160; לא תקין → null', () => {
    assert.deepEqual(S.billToOf({ name: ' חברת האם  בע"מ ', bn: '51-333 3333', addr: 'הרצל 1' }), { name: 'חברת האם בע"מ', bn: '513333333', addr: 'הרצל 1' });
    assert.deepEqual(S.billToOf({ name: 'א' }), { name: 'א', bn: '', addr: '' });
    assert.equal(S.billToOf({ name: '' }), null);
    assert.equal(S.billToOf({ name: 'א', bn: '123' }), null);
    assert.equal(S.billToOf({ name: 'א', x: 1 }), null);
    assert.equal(S.billToOf({ name: 'א', addr: 'x'.repeat(161) }), null);
  });
  it('cleanPlan: billTo בצעד doc – נשמר מנוקה (גם בקבלה); לא תקין → bad-billto', () => {
    const inv = { k: 'doc', a: { t: 'inv', vm: 'inc', lines: [{ n: 'ייעוץ', q: 1, p: 100 }], billTo: { name: 'חברה', bn: '513333333', addr: '' } } };
    const r = S.cleanPlan([inv, { k: 'done', a: {} }], { to: [] });
    assert.ok(r.ok, JSON.stringify(r.errs)); assert.deepEqual(r.steps[0].a.billTo, { name: 'חברה', bn: '513333333', addr: '' });
    const rc = S.cleanPlan([{ k: 'doc', a: { t: 'rc', vm: 'inc', amt: 100, pay: { method: 'cash' }, billTo: { name: 'חברה' } } }], { to: [] });
    assert.ok(rc.ok); assert.equal(rc.steps[0].a.billTo.name, 'חברה');
    const bad = S.cleanPlan([{ k: 'doc', a: Object.assign({}, inv.a, { billTo: { name: 'x', bn: '1' } }) }], { to: [] });
    assert.equal(bad.ok, false); assert.equal(bad.errs[0].why, 'bad-billto');
  });
  it('custMails: כמה כתובות בשדה, רישיות, אנשי קשר, bml; cardMails לא השתנה', () => {
    const c = { mail: 'Moshe@Cust.example; billing@cust.example', cts: [{ n: 'דנה', mail: 'DANA@x.example' }], bml: 'a@b.example, mailto:c@d.example.' };
    assert.deepEqual(S.custMails(c).sort(), ['a@b.example', 'billing@cust.example', 'c@d.example', 'dana@x.example', 'moshe@cust.example']);
    assert.deepEqual(S.custMails(null), []);
    assert.deepEqual(S.cardMails({ mail: 'a@b.example' }), ['a@b.example']);
  });
  it('nameNorm: בלי בע"מ / גרשיים / סופיות / רישיות', () => {
    assert.equal(S.nameNorm('אמשינאוו בע"מ'), 'אמשינאוו');
    assert.equal(S.nameNorm('דנה  כהן'), S.nameNorm('דנה כהנ'));
    assert.equal(S.nameNorm('ACME Ltd.'), 'acme');
  });
  it('bankFact: רק כשיש מילת בנק ומספר 4+ ספרות שעוד לא שמור', () => {
    assert.equal(K.bankFact('פרטי הבנק: לאומי סניף 800 חשבון 123456', ''), 'פרטי הבנק: לאומי סניף 800 חשבון 123456');
    assert.equal(K.bankFact('פרטי הבנק: לאומי סניף 800 חשבון 123456', 'חשבון 123456 בלאומי'), '');
    assert.equal(K.bankFact('תכתבי יותר בנימוס', ''), '');
    assert.equal(K.bankFact('חשבון', ''), '');
    assert.equal(K.bankFact('IBAN IL62-0108-0000-0009-9999-999', ''), 'IBAN IL62-0108-0000-0009-9999-999');
  });
});

describe('כמה תשלומים במייל אחד – קבלה לכל שורה (28.12.2026)', () => {
  const T = ['נא לשלוח קבלות חסרות על העברות שקיבלתם', 'תאריך פרעון שם מוטב סכום', '10/05/2026 לארג פעמי 35,614.50', "08/06/2026 לארג' פעמי 1,831.67", "29/09/2026 לארג' פעמי 17,000.00", "09/10/2026 לארג' פעמי 20,272.00", "01/11/2026 לארג' פעמי 12,936.38", '0533145567'].join('\n');
  const P = [{ amt: 35614.5, d: '2026-05-10' }, { amt: 1831.67, d: '2026-06-08' }, { amt: 17000, d: '2026-09-29' }, { amt: 20272, d: '2026-10-09' }, { amt: 12936.38, d: '2026-11-01' }];
  const st = (o) => Object.assign({ bt: 'osek', rate: 18, open: [], force: 'rc' }, o || {});
  const he = { lang: 'he', paid: true };
  it('כל השורות נקראות, והתאריך נלקח מהשורה גם כשהמודל הפך יום וחודש', () => {
    assert.deepEqual(S.payRows(P, T), { rows: P, lost: [], drop: 0, n: 5 });
    assert.equal(S.payRows([{ amt: 1831.67, d: '2026-08-06' }], T).rows[0].d, '2026-06-08');
  });
  it('סכום שלא כתוב – ב-lost; שורת סה"כ ושורה שהמודל חזר עליה – לא נספרות', () => {
    assert.deepEqual(S.payRows([{ amt: 999 }], T).lost, [999]);
    const r = S.payRows(P.concat([{ amt: 87654.55 }, P[0]]), T + '\nסה"כ 87,654.55');
    assert.deepEqual(r.rows, P);
  });
  it('טבלה שכל תא בה בשורה נפרדת; שנה בשתי ספרות; שתי שורות זהות באמת', () => {
    assert.deepEqual(S.payRows([{ amt: 100, d: '2026-05-10' }], '10.5.26\n100.00').rows, [{ amt: 100, d: '2026-05-10' }]);
    assert.equal(S.payRows([{ amt: 100 }, { amt: 100 }], '1/5/2026 100.00\n1/5/2026 100.00').rows.length, 2);
  });
  it('כמה תשלומים בשורה אחת, סה"כ בשורת תשלום, אותו סכום בכמה תאריכים, תאריך בלי שנה (ממצאי הבודק)', () => {
    const a = S.payRows([{ amt: 1000, d: '2026-11-01' }, { amt: 2000, d: '2026-11-08' }, { amt: 3000 }], 'שילמנו 1,000 ש"ח ב-01/11/2026 ו-2,000 ש"ח ב-08/11/2026, סה"כ 3,000 ש"ח');
    assert.deepEqual(a.rows, [{ amt: 1000, d: '2026-11-01' }, { amt: 2000, d: '2026-11-08' }]); assert.equal(a.drop, 0);
    assert.equal(S.payRows([{ amt: 1000 }, { amt: 500 }], '01/11/2026 סה"כ 1,000 ₪\n02/11/2026 סה"כ 500 ₪').rows.length, 2);
    const f = ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22'].map((d) => ({ amt: 500, d }));
    assert.deepEqual(S.payRows(f, '4 העברות של 500 ₪ בתאריכים: 1/11/2026, 8/11/2026, 15/11/2026, 22/11/2026').rows, f);
    const r = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10), [, m, d] = r.split('-').map(Number);
    assert.equal(S.payRows([{ amt: 1000, d: r }], d + '/' + m + ' - 1,000 ₪').rows[0].d, r);
    assert.equal(S.payRows([{ amt: 1000, d: '2020-11-01' }], '1/11 - 1,000 ₪').rows[0].d, undefined);
    assert.equal(S.payRows(P.slice(0, 2), T).n, 5);
  });
  it('סבב 2 של הבודק: תשלום ששווה לסכום האחרים, תאריך וסכום בשורות נפרדות, תשלום אחד עם שני תאריכים', () => {
    const P3 = [{ amt: 1000, d: '2026-11-01' }, { amt: 2000, d: '2026-11-08' }, { amt: 3000, d: '2026-11-15' }];
    const t = 'שילמנו 1,000 ש"ח ב-01/11/2026, 2,000 ש"ח ב-08/11/2026 ו-3,000 ש"ח ב-15/11/2026, סה"כ 6,000 ש"ח';
    assert.deepEqual(S.payRows(P3, t).rows, P3);
    assert.deepEqual(S.payRows(P3.concat([{ amt: 6000, d: '2026-11-15' }]), t).rows, P3);
    assert.deepEqual(S.payRows(P3.map((x) => ({ amt: x.amt })), 'שילמנו 1,000, 2,000 ו-3,000, סה"כ 6,000 ש"ח').rows.map((x) => x.amt), [1000, 2000, 3000]);
    assert.deepEqual(S.payRows([P3[0], P3[1], { amt: 3000, d: '2026-11-30' }], '01/11/2026 1,000 ₪\n08/11/2026 2,000 ₪\nסה"כ עד 30/11/2026: 3,000 ₪').rows, P3.slice(0, 2));
    assert.deepEqual(S.payRows(P3, '01/11/2026 סה"כ 1,000 ₪\n08/11/2026 סה"כ 2,000 ₪\n15/11/2026 סה"כ 3,000 ₪').rows, P3);
    assert.deepEqual(['אין צורך להפיק הכל', 'לא להפיק בכל זאת'].map(S.dupAns), ['', '']);
    assert.equal(S.payRows(P3.slice(0, 2), '01/11/2026\n1,000 ₪\n08/11/2026\n2,000 ₪\n15/11/2026\nפעמי\n3,000 ₪').n, 3);
    assert.equal(S.payRows([], 'חשבונית 123 מיום 01/11/2026 על סך 1,000 ש"ח שולמה ב-10/11/2026').n, 1);
    assert.equal(S.payRows([{ amt: 500 }], '3 העברות של 500 ₪: 1/11/2026, 8/11/2026, 15/11/2026').n, 3);
    assert.deepEqual(['כולן כבר קיימות', 'לא להפיק שוב את הכל', 'הכל', 'תפיקי את כולן', 'להפיק בכל זאת'].map(S.dupAns), ['', '', 'all', 'all', 'all']);
  });
  it('סוג המסמך: קבלות בלבד רק כשהמנהל ביקש; חשבונית פתוחה באותו סכום – משויכת', () => {
    const a = S.docPickRows(P, he, st());
    assert.equal(a.only, true); assert.equal(a.rows.length, 5); assert.deepEqual(a.rows[0], { amt: 3561450, alloc: [] });
    assert.equal(S.docPickRows(P, he, st({ force: '' })).ask, 'rows-kind');
    assert.equal(S.docPickRows(P, he, st({ force: 'ir' })).ask, 'rows-ir');
    const inv = [{ id: 'invO1', no: 1, open: 1700000 }];
    assert.deepEqual(S.docPickRows(P, he, st({ open: inv })).rows[2].alloc, [{ inv: 'invO1', amt: 1700000 }]);
    const two = inv.concat([{ id: 'invO2', no: 2, open: 555 }]);
    assert.equal(S.docPickRows(P, he, st({ open: two })).ask, 'rows-open');
    assert.equal(S.docPickRows(P, he, st({ open: two, credit: true })).rows.length, 5);
  });
  it('שתי חשבוניות באותו סכום: שני תשלומים – אחת לכל אחד; תשלום אחד – שאלה', () => {
    const o = [{ id: 'a1', no: 1, open: 10000 }, { id: 'a2', no: 2, open: 10000 }];
    assert.deepEqual(S.docPickRows([{ amt: 100 }, { amt: 100 }], he, st({ force: '', open: o })).rows.map((r) => r.alloc[0].inv), ['a1', 'a2']);
    assert.equal(S.docPickRows([{ amt: 100 }, { amt: 50 }], he, st({ open: o })).ask, 'multi-match');
  });
  it('קבלות קיימות: כל מסמך מכסה שורה אחת; מסמך ישן מהתשלום – לא אותו תשלום', () => {
    const ds = [{ id: 'rcO1', no: 1, d: '2026-05-12', gross: 3561450 }, { id: 'rcO2', no: 2, d: '2026-01-01', gross: 183167 }];
    assert.deepEqual(S.rowDups(P, ds), [{ i: 0, id: 'rcO1', no: 1, d: '2026-05-12' }]);
    assert.equal(S.rowDups([P[0], P[0]], ds).length, 1);
    assert.deepEqual(['לדלג', 'להפיק הכל', 'לא לדלג, להפיק הכל', 'מה?'].map(S.dupAns), ['skip', 'all', 'all', '']);
    assert.deepEqual(['לא להפיק הכל', 'אל תפיקי הכל, רק את החסרות', 'לא לדלג', 'רק את החסרות'].map(S.dupAns), ['', 'skip', '', 'skip']);
  });
  it('docWant ברבים, "כזכות"', () => {
    assert.equal(S.docWant('תשלחי להם קבלות לפי הנתונים שרשום'), 'rc');
    assert.equal(S.docWant('חשבוניות מס קבלה'), 'ir');
    assert.equal(S.docWant('קבלות, לא חשבוניות מס'), 'rc');
    assert.equal(S.wantCredit('כזכות'), true); assert.equal(S.wantCredit('לא כזכות'), false); assert.equal(S.wantCredit('בזכות אבות'), false);
  });
  it('cleanPlan: כמה קבלות – כן; ערבוב סוגים, יותר מ-15, תאריך לא קיים, שליחה באמצע – לא', () => {
    const d = (o) => ({ k: 'doc', a: Object.assign({ t: 'rc', amt: 5, vm: 'inc', pay: { method: 'transfer' } }, o || {}) });
    const send = { k: 'send', a: { to: 'a@b.example' } }, C = { to: ['a@b.example'] };
    const w = (L) => { const r = S.cleanPlan(L, C); return r.ok ? 'ok' : r.errs[0].why; };
    assert.equal(w([d({ d: '2026-05-10' }), d(), send, { k: 'done' }]), 'ok');
    assert.equal(w([...Array(15).fill(d()), send, { k: 'done' }]), 'ok');
    assert.equal(w(Array(16).fill(d())), 'too-many');
    assert.equal(w([d(), { k: 'doc', a: { t: 'ir', vm: 'inc', lines: [{ n: 'x', q: 1, p: 1 }], pay: { method: 'cash' } } }]), 'two-docs');
    assert.equal(w([d({ d: '2026-02-30' })]), 'bad-date');
    assert.equal(w([d(), send, d()]), 'send-no-doc');
  });
});
