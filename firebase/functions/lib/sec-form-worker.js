'use strict';
// המזכירה ממלאת טפסים – סבב 5: תהליך ילד שמריץ את lib/sec-form.js על קובץ מבחוץ (PDF / תמונה).
// מופעל רק מ-sec-form-safe.js (child_process.fork, ערוץ IPC עם serialization:'advanced'). הודעה אחת נכנסת → תשובה אחת → יציאה.
// קריסה, חריגת זיכרון או פסק זמן כאן לא פוגעים בשרת: האב הורג את התהליך ומחזיר "לא נתמך".
const { Worker } = require('node:worker_threads');

// סבב 6 – שומר זיכרון בתוך הילד, שלא תלוי באב: thread נפרד בודק כל 10ms את ה-RSS של התהליך כולו (כולל Buffer) ומחסל אותו
// (SIGKILL) מעל התקרה – גם כשה-thread הראשי תקוע בפענוח סינכרוני וגם כשהאב עסוק. הוא גם מחסל ילד יתום (האב מת → ppid השתנה).
const RSS_MAX = (Number(process.env.SEC_FORM_RSS_MB) || 320) * 1048576;
const guard = new Worker(`
  const { workerData } = require('node:worker_threads');
  const ppid = process.ppid;
  setInterval(() => {
    if (process.memoryUsage.rss() > workerData.max || process.ppid !== ppid) process.kill(process.pid, 'SIGKILL');
  }, 10);
`, { eval: true, workerData: { max: RSS_MAX } });
guard.unref();
process.on('disconnect', () => process.kill(process.pid, 'SIGKILL')); // ערוץ ה-IPC נסגר (האב יצא) – לא ממשיכים לבד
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
    else if (m.op === 'otext') r = { text: require('./sec-form-office').text(bufOf(m.buf), m.sub) }; // שלב 4 סבב 2: Word/Excel – גם הם רק בתהליך הנפרד
    else return reply({ err: 'bad' });
    if (r && r.pdf && r.pdf.length > m.maxOut) return reply({ err: 'big' });
    reply({ ok: true, r });
  } catch (e) {
    reply({ err: String((e && e.reason) || 'bad').slice(0, 20) });
  }
});
