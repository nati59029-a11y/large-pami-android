'use strict';
// המזכירה ממלאת טפסים – סבב 5: תהליך ילד שמריץ את lib/sec-form.js על קובץ מבחוץ (PDF / תמונה).
// מופעל רק מ-sec-form-safe.js (child_process.fork, ערוץ IPC עם serialization:'advanced'). הודעה אחת נכנסת → תשובה אחת → יציאה.
// קריסה, חריגת זיכרון או פסק זמן כאן לא פוגעים בשרת: האב הורג את התהליך ומחזיר "לא נתמך".
const F = require('./sec-form');

const bufOf = (x) => (x == null ? x : Buffer.isBuffer(x) ? x : Buffer.from(x.buffer, x.byteOffset, x.byteLength));
const reply = (m) => process.send(m, () => process.exit(0));

process.once('message', async (m) => {
  try {
    if (m && m.noScan === true) F.OPT.scan = false; // בדיקות בלבד (ראו sec-form-safe.js)
    let r;
    if (m.op === 'inspect') r = await F.inspect(bufOf(m.buf), m.fn);
    else if (m.op === 'fill') r = await F.fill(bufOf(m.buf), m.kind, m.fields, Object.assign({}, m.opt, { sigPng: bufOf(m.opt && m.opt.sigPng) }));
    else if (m.op === 'answers') r = { pdf: await F.answers(bufOf(m.base), m.qa, m.o) };
    else return reply({ err: 'bad' });
    if (r && r.pdf && r.pdf.length > m.maxOut) return reply({ err: 'big' });
    reply({ ok: true, r });
  } catch (e) {
    reply({ err: String((e && e.reason) || 'bad').slice(0, 20) });
  }
});
