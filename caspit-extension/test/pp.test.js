'use strict';
// 0.1.36: ניקוי ההודעות של המסוף (lib/pp.js) – אף נתון רגיש לא יוצא, והמבנה השימושי נשאר
const test = require('node:test');
const assert = require('node:assert/strict');
const PP = require('../src/lib/pp.js');

// בקשת חיוב ותשובה "כמו" של הקופה – עם נתונים רגישים שתולים
const REQ = { method: 'pinpad_addon', request_uri: 'com.google.chrome.valu.pinpad_addon', message: { data: JSON.stringify({ cmd: 'Sale', amount: 1250, currency: 376, terminalNumber: '0881234', installments: 1, cashier: 'רותם', track2: '4580123412341234=27121010000012345678', cardNumber: '4580123412341234', expiry: '2712', cvv: '123', id: '123456782', phone: '052-1234567' }) } };
const RES = { text: JSON.stringify({ status: 0, result: 'OK', approval: '0012345', last4: '1234', cardHolder: 'COHEN/DAVID', track1: '%B4580123412341234^COHEN/DAVID^2712101?', emvData: 'A0000000031010A0000000041010FF9F2701809F26084A5B6C7D8E9F0011', pinblock: '1A2B3C4D5E6F7788', token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sflKxwRJSMeKKF2QT4fw', mail: 'owner@example.co.il', msg: 'עסקה אושרה' }) };
const SECRETS = ['4580123412341234', '0881234', '2712', '123456782', '052-1234567', '0012345', 'COHEN', 'DAVID', 'A0000000031010', '1A2B3C4D5E6F7788', 'eyJhbGciOiJIUzI1NiJ9', 'owner@example.co.il', '"123"'];

test('ניקוי: אף נתון רגיש לא נשאר (בקשה ותשובה)', () => {
  for (const x of [REQ, RES]) {
    const out = JSON.stringify(PP.rec('rt', x, 1));
    for (const s of SECRETS) assert.ok(!out.includes(s), 'leaked: ' + s + ' in ' + out);
    assert.ok(!/\d{5,}/.test(out.replace(/"at":\d+/, '')), 'long number: ' + out);
  }
});

test('ניקוי: המבנה השימושי נשאר – שם הפעולה, היעד, שמות השדות, סכום קטן, קוד תוצאה, 4 ספרות אחרונות', () => {
  const r = PP.rec('rt', REQ, 1).d;
  assert.equal(r.method, 'pinpad_addon');
  assert.equal(r.request_uri, 'com.google.chrome.valu.pinpad_addon');
  const d = r.message.data['{json}'];
  assert.equal(d.cmd, 'Sale');
  assert.equal(d.amount, 1250);
  assert.equal(d.currency, 376);
  assert.equal(d.installments, 1);
  assert.equal(d.terminalNumber, '#7');
  assert.equal(d.cardNumber, '{s:16}');
  assert.equal(d.cvv, '{s:3}');
  assert.equal(d.expiry, '{s:4}');
  const t = PP.rec('rt-re', RES, 1).d.text['{json}'];
  assert.equal(t.status, 0);
  assert.equal(t.result, 'OK');
  assert.equal(t.last4, '1234');
  assert.equal(t.approval, '#7');
  assert.equal(t.cardHolder, '{s:11}');
  assert.equal(t.msg, 'עסקה אושרה');
  assert.match(t.emvData, /^\{hex:\d+\}$/);
});

test('ניקוי: מספרים ארוכים, כרטיס עם רווחים, track1 בלי מפתח רגיש, מספר גדול', () => {
  assert.equal(PP.mask('כרטיס 4580 1234 1234 1234'), 'כרטיס #16');
  assert.equal(PP.mask('x %B4580^A^27?'), '{track:14}');
  assert.equal(PP.clean(4580123412341234), '#16');
  assert.equal(PP.clean(9999), 9999);
  assert.equal(PP.clean(12.5), 12.5);
  assert.equal(PP.clean('a'.repeat(1000)).length < 500, true);
});

test('ניקוי: עומק, מספר מפתחות, מפתח שהוא נתון, מערכים ארוכים', () => {
  let deep = { v: 1 }; for (let i = 0; i < 20; i++) deep = { x: deep };
  const s = JSON.stringify(PP.clean(deep));
  assert.ok(s.length < 500);
  const o = {}; for (let i = 0; i < 100; i++) o['k' + i] = i;
  const c = PP.clean(o);
  assert.equal(c['{+}'], 40);
  assert.deepEqual(PP.clean({ 4580123412341234: 'x', ok: 1 }), { '{k}#': 1, ok: 1 });
  assert.equal(PP.clean(Array.from({ length: 30 }, (_, i) => i)).length, 11);
});

test('התאמה: הודעה של המסוף מזוהה, הודעה אחרת לא', () => {
  assert.equal(PP.rel(REQ), true);
  assert.equal(PP.rel({ method: 'emv', data: 1 }), true);
  assert.equal(PP.rel('{"to":"PinPadAddon"}'), true);
  assert.equal(PP.rel({ type: 'resize', w: 100 }), false);
  assert.equal(PP.rel({ a: { b: 1 } }), false);
  const cyc = { a: 1 }; cyc.self = cyc;
  assert.equal(PP.rel(cyc), false); // לא זורק
  assert.deepEqual(PP.keysOnly({ type: 'resize', w: 100, nested: { phone: '0521234567' } }), { type: 'string', w: 'number', nested: { phone: 'string' } });
});

test('רשומה גדולה מדי → רק מבנה; ניקוי שני (again) – רק השדות הצפויים, ושוב ניקוי', () => {
  const big = { method: 'pinpad', list: Array.from({ length: 10 }, () => ({ a: 'x'.repeat(390), b: 'y'.repeat(390) })) };
  const r = PP.rec('msg', big, 1);
  assert.ok(r.big > PP.REC_MAX && r.keys && !r.d);
  const a = PP.again({ at: 5, via: 'rt<script>', d: { cardNumber: '4580123412341234', n: '4580123412341234' }, evil: 'x' });
  assert.deepEqual(a, { at: 5, via: 'rtscript', d: { cardNumber: '{s:16}', n: '#16' } });
  assert.equal(PP.again(null), null);
});

test('ניקוי שני של רשומה מנוקה – זהה (אידמפוטנטי)', () => {
  for (const x of [REQ, RES]) {
    const r = JSON.parse(JSON.stringify(PP.rec('rt', x, 1)));
    assert.deepEqual(PP.again(r), r);
  }
});
