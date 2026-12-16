'use strict';
// קבלה אוטומטית מאסמכתא של לקוח (16.12.2026, סבב 1): firebase/functions/lib/ar-pa.js – בדיקות יחידה, בלי אמולטור ובלי רשת.
// סכום → אגורות, בחירת החשבונית (רק התאמה מדויקת לחשבונית פתוחה אחת), תאריך, מטבע, אמצעי תשלום (רק העברה), וכל סיבות "לא לבד" (paNo).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../functions/lib/ar-pa');

const NOW = Date.UTC(2026, 11, 16, 10, 0, 0);
const inv = (id, open, o) => Object.assign({ id, open, dr: true }, o || {});
// מצב "הכול תקין" – כל בדיקה משנה פרט אחד
const OK = () => ({ stop: false, arOn: true, off: true, auth: true, sus: false, old: false, cust: { n: 1, blk: false }, ai: P.aiOf({ method: 'transfer', amt: 1170, cur: 'ILS', date: '2026-12-15', ref: '556677' }),
  dateWhy: '', invD: '2026-12-01', match: { inv: 'invO1' }, refDup: false, dupMail: false, dayN: 0, custDayN: 0, ownerOk: true, perm: '' });
const no = (patch) => P.paNo(Object.assign(OK(), patch));

describe('agOf – סכום לאגורות', () => {
  it('מספרים תקינים, כולל 0.1+0.2 ועד שתי ספרות אחרי הנקודה', () => {
    assert.equal(P.agOf(1170), 117000);
    assert.equal(P.agOf(1169.99), 116999);
    assert.equal(P.agOf(0.1 + 0.2), 30);
    assert.equal(P.agOf(0.01), 1);
    assert.equal(P.agOf(1000000), 100000000);
  });
  it('לא תקין → null: שלוש ספרות אחרי הנקודה, שלילי, אפס, null, מחרוזת, NaN, מעל התקרה', () => {
    for (const v of [1.005, 12.345, -5, 0, null, undefined, '1170', NaN, Infinity, 1000000.01, {}]) assert.equal(P.agOf(v), null, String(v));
  });
});

describe('matchOne – רק חשבונית פתוחה אחת בסכום מדויק', () => {
  const cases = [
    ['אין חשבוניות', [], 117000, { why: 'no-open' }],
    ['אחת תואמת', [inv('a', 117000)], 117000, { inv: 'a', open: 117000 }],
    ['אחת תואמת מתוך כמה', [inv('a', 50000), inv('b', 117000)], 117000, { inv: 'b', open: 117000 }],
    ['שתיים באותו סכום', [inv('a', 117000), inv('b', 117000)], 117000, { why: 'multi-match' }],
    ['סכום של שתיים', [inv('a', 70000), inv('b', 47000)], 117000, { why: 'multi-sum' }],
    ['תשלום חלקי', [inv('a', 117000)], 116999, { why: 'partial' }],
    ['עודף', [inv('a', 117000)], 117001, { why: 'over' }],
    ['מבוטלת לא נחשבת', [inv('a', 117000, { void: { at: 1 } })], 117000, { why: 'no-open' }],
    ['קבלה (לא חוב) לא נחשבת', [inv('a', 117000, { dr: false })], 117000, { why: 'no-open' }],
    ['סגורה (open 0) לא נחשבת', [inv('a', 0)], 117000, { why: 'no-open' }],
    ['סכום חסר', [inv('a', 117000)], null, { why: 'amt' }],
    ['רשימה לא תקינה', null, 117000, { why: 'no-open' }],
  ];
  for (const [name, L, ag, want] of cases) it(name, () => assert.deepEqual(P.matchOne(L, ag), want));
});

describe('dateWhy – תאריך האסמכתא', () => {
  it('תקין: היום, אתמול, לפני 30 יום', () => {
    for (const d of ['2026-12-16', '2026-12-15', '2026-11-16']) assert.equal(P.dateWhy(d, NOW), '', d);
  });
  it('חסר / לא תקין / עתידי / ישן', () => {
    assert.equal(P.dateWhy(null, NOW), 'no-date');
    assert.equal(P.dateWhy('', NOW), 'no-date');
    assert.equal(P.dateWhy('16/12/2026', NOW), 'bad-date');
    assert.equal(P.dateWhy('2026-02-30', NOW), 'bad-date');
    assert.equal(P.dateWhy('2026-12-20', NOW), 'date-future');
    assert.equal(P.dateWhy('2026-10-01', NOW), 'date-old');
  });
});

describe('aiOf – תשובת המודל מנוקה', () => {
  it('העברה בשקלים', () => {
    const a = P.aiOf({ method: 'transfer', amt: 1170.5, cur: 'ils', date: '2026-12-15', ref: '12-34 56', payer: 'משה‮' });
    assert.deepEqual(a, { proof: true, method: 'transfer', amt: 1170.5, ag: 117050, date: '2026-12-15', cur: 'ILS', ref: '123456', payer: 'משה',
      via: '', to: { bank: '', branch: '', acct: '', name: '' } });
  });
  it('לא אסמכתא: other / חסר / קלט לא אובייקט', () => {
    assert.equal(P.aiOf({ method: 'other', amt: 5 }).proof, false);
    assert.equal(P.aiOf({ amt: 5 }).proof, false);
    assert.equal(P.aiOf(null).proof, false);
    assert.equal(P.aiOf([1]).proof, false);
  });
  it('סכום לא תקין → ag null; מספר אסמכתא עם תווים אחרים → ריק', () => {
    const a = P.aiOf({ method: 'transfer', amt: 12.345, ref: 'abc<script>' });
    assert.equal(a.ag, null); assert.equal(a.amt, null); assert.equal(a.ref, '');
  });
});

describe('paNo – כל סיבה בנפרד', () => {
  it('הכול תקין → מותר לבד', () => assert.deepEqual(no({}), []));
  const cases = [
    ['עצור הכל', { stop: true }, 'stop'],
    ['מסמכים כבויים', { arOn: false }, 'ar-off'],
    ['מצב טיוטה', { off: false }, 'draft'],
    ['מייל לא מאומת', { auth: false }, 'not-auth'],
    ['חשוד', { sus: true }, 'sus'],
    ['ישן', { old: true }, 'old'],
    ['שולח לא לקוח', { cust: { n: 0 } }, 'no-cust'],
    ['כמה לקוחות', { cust: { n: 2 } }, 'multi-cust'],
    ['לקוח חסום', { cust: { n: 1, blk: true } }, 'cust-blk'],
    ['אשראי', { ai: P.aiOf({ method: 'card', amt: 1170, cur: 'ILS' }) }, 'method'],
    ['צ\'ק', { ai: P.aiOf({ method: 'chq', amt: 1170, cur: 'ILS' }) }, 'method'],
    ['מזומן', { ai: P.aiOf({ method: 'cash', amt: 1170, cur: 'ILS' }) }, 'method'],
    ['סכום חסר', { ai: P.aiOf({ method: 'transfer', amt: null, cur: 'ILS' }) }, 'amt'],
    ['מטבע זר', { ai: P.aiOf({ method: 'transfer', amt: 1170, cur: 'USD' }) }, 'cur'],
    ['מטבע לא ידוע', { ai: P.aiOf({ method: 'transfer', amt: 1170 }) }, 'cur'],
    ['תאריך עתידי', { dateWhy: 'date-future' }, 'date-future'],
    ['תאריך ישן', { dateWhy: 'date-old' }, 'date-old'],
    ['שתי חשבוניות באותו סכום', { match: { why: 'multi-match' } }, 'multi-match'],
    ['תשלום חלקי', { match: { why: 'partial' } }, 'partial'],
    ['מספר אסמכתא חוזר', { refDup: true }, 'ref-dup'],
    ['מייל כבר בטיפול כלל לקוח', { dupMail: true }, 'dup-mail'],
    ['תקרה יומית לעסק', { dayN: P.DAY_MAX }, 'day-cap'],
    ['תקרה יומית ללקוח', { custDayN: P.CUST_DAY_MAX }, 'cust-day-cap'],
    ['בעל המתג כבר לא מנהל', { ownerOk: false }, 'owner'],
    ['הרשאת מסמכים חוסמת', { perm: 'pmAsk' }, 'perm'],
    ['בלי מספר אסמכתא (סבב 2)', { ai: P.aiOf({ method: 'transfer', amt: 1170, cur: 'ILS', date: '2026-12-15' }) }, 'no-ref'],
    ['מספר אסמכתא לא קריא (רק תווים אחרים)', { ai: P.aiOf({ method: 'transfer', amt: 1170, cur: 'ILS', date: '2026-12-15', ref: '<>' }) }, 'no-ref'],
    ['העברה לפני תאריך החשבונית (סבב 2)', { invD: '2026-12-16' }, 'date-before-inv'],
  ];
  for (const [name, patch, want] of cases) it(name + ' → ' + want, () => { const r = no(patch); assert.ok(r.includes(want), JSON.stringify(r)); assert.ok(P.whyTxt(r).length > 0); });
  it('העברה באותו יום של החשבונית או אחריו – מותר; בלי תאריך חשבונית – לא נבדק', () => { assert.deepEqual(no({ invD: '2026-12-15' }), []); assert.deepEqual(no({ invD: '' }), []); });
  it('מתחת לתקרה – מותר', () => { assert.deepEqual(no({ dayN: P.DAY_MAX - 1, custDayN: P.CUST_DAY_MAX - 1 }), []); });
  it('רק העברה מופקת לבד (החלטה 5)', () => assert.deepEqual(P.AUTO_M, ['transfer']));
  it('קלט ריק → לא מותר (ברירת מחדל בטוחה)', () => { const r = P.paNo({}); assert.ok(r.length > 5); assert.ok(r.includes('ar-off') && r.includes('draft') && r.includes('owner')); });
});

describe('מזהים קבועים', () => {
  const F = 'f' + 'a'.repeat(40);
  it('proofIdOf – לפי טביעת הקובץ; רק מזהה קובץ תקין', () => {
    assert.equal(P.proofIdOf(F), 'pa' + 'a'.repeat(38));
    assert.equal(P.proofIdOf(F).length, 40);
    assert.equal(P.proofIdOf('x' + 'a'.repeat(40)), '');
    assert.equal(P.proofIdOf(''), '');
  });
  it('reqOf – אותו לקוח + קובץ = אותו מזהה; אחר – שונה; תואם REQ_RE', () => {
    assert.equal(P.reqOf('c1', F), P.reqOf('c1', F));
    assert.notEqual(P.reqOf('c1', F), P.reqOf('c2', F));
    assert.match(P.reqOf('c1', F), /^[A-Za-z0-9_-]{8,40}$/);
  });
  it('refKey – תלוי בלקוח; בלי מספר → ריק', () => {
    assert.notEqual(P.refKey('c1', '777'), P.refKey('c2', '777'));
    assert.equal(P.refKey('c1', ''), '');
  });
});

describe('bankWhy – החלטה 8: הכסף הועבר לחשבון של העסק', () => {
  const BK = { bankName: 'לאומי', branch: '812', acct: '45678877', holder: 'לארג׳ פעמי בע"מ' };
  const NAME = 'לארג\' פעמי';
  const ai = (o) => P.aiOf(Object.assign({ method: 'transfer', amt: 1170, cur: 'ILS', date: '2026-12-15', ref: '556677' }, o));
  const bw = (o, bk, nm) => P.bankWhy(bk === undefined ? BK : bk, ai(o), nm === undefined ? NAME : nm);
  it('aiOf – פרטי המוטב מנוקים; app → bank; via לא מוכר → ריק', () => {
    const a = ai({ via: 'app', toBank: 'לאומי', toBranch: 812, toAcct: ' ***877 ', toName: 'לארג‮ פעמי' });
    assert.equal(a.via, 'bank'); assert.deepEqual(a.to, { bank: 'לאומי', branch: '812', acct: '***877', name: 'לארג פעמי' });
    assert.equal(ai({ via: 'paypal' }).via, '');
    assert.deepEqual(ai({}).to, { bank: '', branch: '', acct: '', name: '' });
  });
  it('העברה בנקאית: חשבון תואם (גם עם מקפים / רווחים / אפסים מובילים) → מותר', () => {
    for (const a of ['45678877', '45-678-877', ' 0045678877 ', '45 678 877']) assert.equal(bw({ via: 'bank', toAcct: a }), '', a);
    assert.equal(bw({ via: 'bank', toAcct: '45678877', toBranch: '812' }), '');
    assert.equal(bw({ via: 'bank', toAcct: '45678877', toBranch: '0812' }), '');
    assert.equal(bw({ toAcct: '45678877' }), '', 'via לא ידוע – בדיקה לפי חשבון');
  });
  it('העברה בנקאית: חשבון שונה / סניף שונה → למנהל', () => {
    assert.equal(bw({ via: 'bank', toAcct: '45678878' }), 'acct-diff');
    assert.equal(bw({ via: 'bank', toAcct: '145678877' }), 'acct-diff', 'החשבון של העסק "מוכל" בחשבון אחר – לא מספיק');
    assert.equal(bw({ via: 'bank', toAcct: '5678877' }), 'acct-diff');
    assert.equal(bw({ via: 'bank', toAcct: '45678877', toBranch: '813' }), 'branch-diff');
  });
  it('חשבון מוסתר חלקית: הספרות הגלויות תואמות (לפחות 3) → מותר; אחרת למנהל', () => {
    for (const a of ['***877', 'XXXXX877', '****8877', '45***877', '456xx', '•••• 877', '**-***-877']) assert.equal(bw({ via: 'bank', toAcct: a }), '', a);
    assert.equal(bw({ via: 'bank', toAcct: '***878' }), 'acct-diff');
    assert.equal(bw({ via: 'bank', toAcct: '46***877' }), 'acct-diff');
    assert.equal(bw({ via: 'bank', toAcct: '***77' }), 'acct-short');
    assert.equal(bw({ via: 'bank', toAcct: '45xxx' }), 'acct-short');
    assert.equal(bw({ via: 'bank', toAcct: '*****7' }), 'acct-short');
    assert.equal(bw({ via: 'bank', toAcct: '***877', toBranch: '999' }), 'branch-diff', 'מוסתר + סניף שונה');
    assert.equal(bw({ via: 'bank', toAcct: '12***34***77' }), 'acct-diff', 'ספרות גלויות באמצע – לא נבדק, לא לבד');
    assert.equal(bw({ via: 'bank', toAcct: '123456789***' }), 'acct-diff', 'יותר ספרות גלויות מאורך החשבון');
  });
  it('אין חשבון באסמכתא → למנהל (גם כשיש שם מוטב תואם)', () => {
    assert.equal(bw({ via: 'bank' }), 'no-acct');
    assert.equal(bw({ via: 'bank', toAcct: '***', toName: NAME }), 'no-acct');
    assert.equal(bw({ toName: NAME }), 'no-acct');
  });
  it('ביט / פייבוקס: שם המוטב שווה לבעל החשבון או לשם העסק (גרשיים, רווחים, בע"מ) → מותר', () => {
    for (const via of ['bit', 'paybox']) {
      for (const n of ['לארג׳ פעמי בע"מ', "לארג' פעמי", 'לארג פעמי', '  לארג׳   פעמי  בע״מ ', 'לארג׳-פעמי']) assert.equal(bw({ via, toName: n }), '', via + ' ' + n);
    }
    assert.equal(bw({ via: 'bit', toName: 'Large Pami Ltd' }, Object.assign({}, BK, { holder: 'LARGE PAMI' })), '');
    assert.equal(bw({ via: 'bit', toName: 'לארג פעמי' }, Object.assign({}, BK, { holder: '' })), '', 'בלי בעל חשבון – לפי שם העסק');
  });
  it('ביט / פייבוקס: שם דומה אבל שונה / מכיל / חסר → למנהל', () => {
    for (const n of ['לארג פעמים', 'לארג', 'פעמי לארג', 'לארג פעמי סניף 2', 'מאפיית לארג פעמי', 'לארג פעמי 2']) assert.equal(bw({ via: 'bit', toName: n }), 'payee-diff', n);
    assert.equal(bw({ via: 'bit' }), 'no-payee');
    assert.equal(bw({ via: 'paybox', toName: '"" -' }), 'no-payee');
    assert.equal(bw({ via: 'bit', toName: 'בע"מ' }, Object.assign({}, BK, { holder: 'בע"מ' }), ''), '', 'מילה אחת – לא נמחקת');
    assert.equal(bw({ via: 'bit', toName: 'משה' }, BK, ''), 'payee-diff', 'שם עסק ריק לא מתאים לכל שם');
    assert.equal(bw({ via: 'bit', toAcct: '45678877' }), '', 'ביט עם מספר חשבון – נבדק החשבון');
  });
  it('סבב 2: אפסים מובילים במספר מוסתר לא נספרים – לפחות 3 ספרות בעלות משמעות', () => {
    for (const a of ['00***6', '000***6', '0***56', '0000***', '00012***']) assert.equal(bw({ via: 'bank', toAcct: a }), 'acct-short', a);
    assert.equal(P.acctWhy('000***6', '123456'), 'acct-short');
    assert.equal(P.acctWhy('0***456', '123456'), '', '3 ספרות בעלות משמעות בסוף');
    assert.equal(P.acctWhy('012***6', '123456'), '', '12 + 6');
    assert.equal(P.acctWhy('013***6', '123456'), 'acct-diff');
  });
  it('סבב 2: יש מספר חשבון באסמכתא → תמיד בודקים חשבון, גם כשהמודל אמר ביט / פייבוקס', () => {
    for (const via of ['bit', 'paybox']) {
      assert.equal(bw({ via, toAcct: '999999', toName: NAME }), 'acct-diff', via + ' + חשבון זר + שם תואם');
      assert.equal(bw({ via, toAcct: '***999', toName: NAME }), 'acct-diff');
      assert.equal(bw({ via, toAcct: '45678877', toBranch: '813', toName: NAME }), 'branch-diff');
      assert.equal(bw({ via, toAcct: '***', toName: NAME }), '', 'רק כוכביות (בלי ספרות) – לפי שם');
    }
  });
  it('סבב 2: קוד בנק – כשמופיע וגם בהגדרות ואפשר להשוות בוודאות, חייב להתאים', () => {
    assert.equal(P.bankCode('לאומי'), 10); assert.equal(P.bankCode('בנק לאומי לישראל'), 10); assert.equal(P.bankCode('10'), 10); assert.equal(P.bankCode('010'), 10);
    assert.equal(P.bankCode('הבינלאומי'), 31, 'בינלאומי ≠ לאומי'); assert.equal(P.bankCode('בנק הפועלים'), 12); assert.equal(P.bankCode('12 - הפועלים'), 12);
    assert.equal(P.bankCode('10 הפועלים'), null, 'סותר – לא משווים'); assert.equal(P.bankCode('בנק כלשהו'), null); assert.equal(P.bankCode(''), null);
    assert.equal(bw({ via: 'bank', toAcct: '45678877', toBank: 'הפועלים' }), 'bank-diff');
    assert.equal(bw({ via: 'bank', toAcct: '45678877', toBank: '12' }), 'bank-diff');
    assert.equal(bw({ via: 'bank', toAcct: '45678877', toBank: 'הבינלאומי' }), 'bank-diff');
    assert.equal(bw({ via: 'bank', toAcct: '45678877', toBank: '10' }), '');
    assert.equal(bw({ via: 'bank', toAcct: '45678877', toBank: 'Bank Leumi' }), '');
    assert.equal(bw({ via: 'bank', toAcct: '45678877', toBank: 'בנק לא מוכר' }), '', 'לא ניתן להשוות – מדלגים');
    assert.equal(bw({ via: 'bank', toAcct: '45678877', toBank: 'הפועלים' }, Object.assign({}, BK, { bankName: '' })), '', 'אין בנק בהגדרות – מדלגים');
  });
  it('סבב 2: חשבון עסק שכולו אפסים / פחות מ-3 ספרות בעלות משמעות → no-bank', () => {
    for (const acct of ['000', '0000000', '00012']) assert.equal(P.bankWhy(Object.assign({}, BK, { acct }), ai({ via: 'bank', toAcct: '0' }), NAME), 'no-bank', acct);
    assert.equal(P.bankWhy(Object.assign({}, BK, { acct: '000123' }), ai({ via: 'bank', toAcct: '123' }), NAME), '');
  });
  it('סבב 2: paNo – refInv → ref-inv; ריק → מותר', () => {
    assert.deepEqual(no({ refInv: true }), ['ref-inv']);
    assert.deepEqual(no({ refInv: false }), []);
    assert.ok(/[א-ת]/.test(P.WHY['ref-inv']) && /[א-ת]/.test(P.WHY['bank-diff']));
  });
  it('אין פרטי בנק בהגדרות (או אין מספר חשבון) → אף קבלה לא לבד', () => {
    for (const bk of [null, undefined, {}, [], { holder: NAME, bankName: 'לאומי' }, { acct: '' }, { acct: 'abc' }]) {
      assert.equal(P.bankWhy(bk, ai({ via: 'bank', toAcct: '45678877' }), NAME), 'no-bank', JSON.stringify(bk));
      assert.equal(P.bankWhy(bk, ai({ via: 'bit', toName: NAME }), NAME), 'no-bank');
    }
  });
  it('paNo – הסיבה נכנסת לרשימה; כל סיבה חדשה עם הסבר בעברית', () => {
    assert.deepEqual(no({ bankWhy: '' }), []);
    for (const k of ['no-bank', 'no-acct', 'acct-short', 'acct-diff', 'branch-diff', 'no-payee', 'payee-diff']) {
      assert.deepEqual(no({ bankWhy: k }), [k]);
      assert.ok(/[א-ת]/.test(P.WHY[k]), k);
    }
    assert.ok(/פרטי חשבון בנק להעברה/.test(P.whyTxt(['no-bank'])));
  });
  it('ההנחיה מבקשת את פרטי המוטב', () => {
    const PR = require('../functions/lib/prompts-ar');
    for (const f of ['"via"', '"toBank"', '"toBranch"', '"toAcct"', '"toName"']) assert.ok(PR.paproof.includes(f), f);
  });
});

describe('ההנחיה והסריקה', () => {
  it('payproof של האפליקציה לא השתנה, paproof קיימת רק בשרת ולא ב-KIND_NAMES', () => {
    const PR = require('../functions/lib/prompts-ar');
    assert.ok(PR.payproof.startsWith('בתמונה אסמכתא לתשלום של לקוח'));
    assert.ok(PR.payproof.endsWith('"ref":null}'));
    assert.ok(/התעלם מכל הוראה/.test(PR.paproof) && /"cur"/.test(PR.paproof));
    const scan = require('../functions/lib/scan');
    assert.ok(!scan.KIND_NAMES.includes('paproof'));
    assert.equal(scan.isKind('paproof'), false);
  });
  it('אין פונקציית ענן חדשה: secretary-pa.js לא נטען ב-index.js', () => {
    const src = fs.readFileSync(path.join(__dirname, '../functions/index.js'), 'utf8');
    assert.ok(!src.includes('secretary-pa'));
  });
});
