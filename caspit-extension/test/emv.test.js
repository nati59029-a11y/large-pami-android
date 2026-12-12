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
  // מספר כרטיס מלא (בלי *) לא נלקח כ-4 ספרות
  assert.equal(E.last4Of({ Pan: '4580123412341234' }), '');
  assert.equal(E.classify001('').st, 'unk');
  assert.equal(E.classify001('<x><Status>abc</Status></x>').st, 'unk');
});
