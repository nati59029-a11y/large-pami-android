'use strict';
// 0.1.39: בקשות ותשובות של המסוף (lib/emv.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/lib/emv.js');

test('001: אותם שדות ובאותו סדר כמו הקופה של כספית (מדוח ההאזנה); סכום ומספר מסוף נבדקים', () => {
  const x = E.sale001(490, '0881234', 1797117029228);
  const t = E.tags(x);
  assert.deepEqual(Object.keys(t), ['Command', 'TerminalId', 'TimeoutInSeconds', 'TermNo', 'RequestId', 'PanEntryMode', 'XField', 'Mti', 'TranType', 'Amount', 'Currency', 'CreditTerms', 'ParameterJ', 'SwitchSend']);
  assert.equal(t.Command, '001'); assert.equal(t.Amount, '490'); assert.equal(t.Currency, '376'); assert.equal(t.ParameterJ, '4'); assert.equal(t.TranType, '1');
  assert.match(t.RequestId, /^\d{13}$/);
  for (const [a, term] of [[0, '1'], [-5, '1'], [1.5, '1'], [5000001, '1'], [100, ''], [100, '12a'], [100, '<x>']]) assert.throws(() => E.sale001(a, term, 1));
  const s = E.tags(E.status003(Date.UTC(2026, 11, 12, 10, 0, 0)));
  assert.equal(s.Command, '003'); assert.match(s.RequestId, /^\d{14}$/); assert.equal(s.TerminalId, undefined);
});

test('xmlOf: מחרוזת / result / שדה אחר; אחרת ריק', () => {
  assert.equal(E.xmlOf('<a>1</a>'), '<a>1</a>');
  assert.equal(E.xmlOf({ result: '<a>1</a>' }), '<a>1</a>');
  assert.equal(E.xmlOf({ zz: '<a>1</a>' }), '<a>1</a>');
  assert.equal(E.xmlOf({ result: 'ok' }), '');
  assert.equal(E.xmlOf(null), '');
});

test('סיווג 001: ביטול מהדוח → no; הצלחה עם אישור ו-4 ספרות → ok; הצלחה בלי → unk; תשובה ריקה → unk', () => {
  const cancel = '<?xml version="1.0"?><EMV_Output>\r\n<Command>1</Command>\r\n<ResultCode>10038</ResultCode>\r\n<Status>1038</Status>\r\n<AshStatus>706</AshStatus>\r\n<Amount>490</Amount>\r\n</EMV_Output>';
  const c = E.classify001(cancel);
  assert.equal(c.st, 'no'); assert.equal(c.code, '#/1038/706');
  const ok = '<EMV_Output><ResultCode>0</ResultCode><Status>000</Status><AshStatus>000</AshStatus><AuthNo>0123456</AuthNo><Pan>458012******1234</Pan></EMV_Output>';
  assert.deepEqual(E.classify001(ok), { st: 'ok', appr: '0123456', last4: '1234', code: '0/000/000' });
  const ok2 = '<EMV_Output><ResultCode>0</ResultCode><Status>0</Status><AuthManpikNo>778899</AuthManpikNo><Last4Digits>9876</Last4Digits></EMV_Output>';
  assert.equal(E.classify001(ok2).last4, '9876');
  const noAppr = '<EMV_Output><ResultCode>0</ResultCode><Status>0</Status><Pan>458012******1234</Pan></EMV_Output>';
  assert.equal(E.classify001(noAppr).st, 'unk');
  // רק 4 הספרות שבסוף יוצאות, בכל צורת הסתרה; משהו שלא נגמר ב-4 ספרות – לא
  assert.equal(E.last4Of({ Pan: 'XXXXXXXXXXXXXXX1234' }), '1234');
  assert.equal(E.last4Of({ Pan: '1234' }), '');
  assert.equal(E.last4Of({ Pan: '458012******123' }), '');
  assert.equal(E.classify001('').st, 'unk');
  assert.equal(E.classify001('<x><Status>abc</Status></x>').st, 'unk');
});

// 14.12.2026: המבנה מדוח ההאזנה של חיוב 1 ₪ שאושר וזיכוי שלו (הערכים כאן מומצאים; בדוח הם הוסתרו – רק האורכים ידועים)
const REAL = (tranType, respId) => '<?xml version="1.0"?>\r\n<EMV_Output>\r\n<Command>1</Command>\r\n<TerminalId>0881234</TerminalId>\r\n<ResultCode>0</ResultCode>\r\n<Status>0</Status>\r\n' +
  '<AshStatus>0</AshStatus>\r\n<PinpadStep>9000</PinpadStep>\r\n<Amount>100</Amount>\r\n<TranType>' + tranType + '</TranType>\r\n<ResponseId>' + respId + '</ResponseId>\r\n' +
  '<AuthCodeManpik>1</AuthCodeManpik>\r\n<AuthCodeSolek>0</AuthCodeSolek>\r\n<AuthManpikNo>0654321</AuthManpikNo>\r\n<Pan>XXXXXXXXXXXXXXX4321</Pan>\r\n' +
  '<CardName>CAL VISA 123</CardName>\r\n<CardHash>abcdefabcdefabcdefabcdefabcdefab</CardHash>\r\n<Uid>26121410272700100000000</Uid>\r\n</EMV_Output>';

test('14.12: חיוב וזיכוי שאושרו (מבנה אמיתי) → ok עם AuthManpikNo, 4 ספרות ושם הכרטיס בלי ספרות', () => {
  for (const [tt, rid] of [['1', '0'], ['53', '3']]) {
    assert.deepEqual(E.classify001(REAL(tt, rid)), { st: 'ok', appr: '0654321', last4: '4321', code: '0/0/0', brand: 'CAL VISA' });
  }
  // בלי AuthManpikNo – הדגל AuthCodeManpik (תו אחד) לא נחשב מספר אישור
  const noNo = REAL('1', '0').replace(/<AuthManpikNo>.*?<\/AuthManpikNo>/, '');
  const u = E.classify001(noNo);
  assert.equal(u.st, 'unk'); assert.equal(u.appr, undefined);
  // Pan בצורה לא צפויה → unk, ובאבחון רק הצורה (בלי ספרות)
  const odd = E.classify001(REAL('1', '0').replace(/<Pan>.*?<\/Pan>/, '<Pan>4580-12**-9</Pan>'));
  assert.equal(odd.st, 'unk'); assert.equal(odd.shape, 'Pan:9999-99**-9'); assert.doesNotMatch(JSON.stringify(odd), /4580/);
});

test('14.12: זיכוי = 001 עם TranType 53 ובלי SwitchSend (כמו בקופה של כספית)', () => {
  const t = E.tags(E.refund001(100, '0881234', 1797276471025));
  assert.deepEqual(Object.keys(t), ['Command', 'TerminalId', 'TimeoutInSeconds', 'TermNo', 'RequestId', 'PanEntryMode', 'XField', 'Mti', 'TranType', 'Amount', 'Currency', 'CreditTerms', 'ParameterJ']);
  assert.equal(t.TranType, '53'); assert.equal(t.Amount, '100');
  assert.throws(() => E.refund001(0, '1', 1));
});

test('0.1.49: שם כרטיס בעברית מהמסוף – בסדר הפוך; מתקנים. לטיני – כמו שהוא', () => {
  assert.equal(E.brandOf({ CardName: 'בהז הזיו' }), 'ויזה זהב');
  assert.equal(E.brandOf({ CardName: 'דראקרטסאמ' }), 'מאסטרקארד');
  assert.equal(E.brandOf({ CardName: 'CAL VISA' }), 'CAL VISA');
  assert.equal(E.brandOf({}), '');
});
