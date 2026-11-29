'use strict';
// המזכירה ממלאת טפסים – סבב 5 ("תיקון יסודי בתהליך נפרד"): כל פתיחה / ניתוח / מילוי של PDF או תמונה מבחוץ רץ בתהליך ילד נפרד
// (sec-form-worker.js), ולא בתהליך של השרת. השרת קורא רק לקובץ הזה – לא ל-sec-form.js ישירות – עבור inspect / fill / answers.
//
// הגבלות על הילד:
//   • ערימת JavaScript: --max-old-space-size=LIM.heapMb
//   • זיכרון כולל (RSS, כולל Buffer/ArrayBuffer שלא נספרים בערימה): האב קורא את /proc/<pid>/status כל LIM.pollMs ומחסל מעל LIM.rssMb.
//     הבדיקה רצה באב, ולכן היא עובדת גם כשהילד תקוע בפענוח סינכרוני. (אם /proc לא קריא – נשארות הערימה, הזמן והסריקה המקדימה)
//   • זמן: LIM.ms → SIGKILL
//   • גודל הפלט שחוזר: LIM.outBytes (נבדק בילד לפני השליחה)
//   • ילד אחד בכל רגע לכל מופע שרת; עד LIM.queue ממתינים (מעבר – "עסוק" מיד), ומועד אחרון לכל קריאה כולל ההמתנה (סבב 6).
//   • שומר זיכרון גם בתוך הילד (thread נפרד ב-sec-form-worker.js) – עובד גם כשהאב עסוק; קריאת זיכרון שנכשלת → כשל סגור (bad).
// בתוך הילד נשארת גם הסריקה המקדימה (pdfBomb ב-sec-form.js) כשכבה נוספת.
// כשל של הילד: inspect → { kind:'none', why:'big'|'bad' }; fill / answers → שגיאה עם reason 'big'|'bad'. השרת ממשיך כרגיל.

const path = require('node:path');
const fs = require('node:fs');
const { fork } = require('node:child_process');
const logger = require('firebase-functions/logger');
const F = require('./sec-form');

const LIM = { heapMb: 192, rssMb: 320, ms: 20000, pollMs: 15, outBytes: 30 * 1024 * 1024, queue: 3, deadlineMs: 90000, minMs: 1000 };
const WORKER = path.join(__dirname, 'sec-form-worker.js');
const last = { peakMb: 0, why: '', ms: 0 }; // מדידה של הריצה האחרונה (לבדיקות וליומן)

// בדיקות בלבד: _t.rss מחליף את קריאת הזיכרון של הילד (למשל כדי לדמות /proc חסום)
const _t = { rss: null };
function rssOf(pid) {
  if (_t.rss) return _t.rss(pid);
  try { const m = /VmRSS:\s+(\d+)\s+kB/.exec(fs.readFileSync('/proc/' + pid + '/status', 'utf8')); return m ? Number(m[1]) * 1024 : 0; } catch (e) { return 0; }
}
function runOnce(msg, ms) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let ch;
    try {
      ch = fork(WORKER, [], { execArgv: ['--max-old-space-size=' + LIM.heapMb], serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env: { SEC_FORM_RSS_MB: String(LIM.rssMb) } });
    } catch (e) { resolve({ err: 'bad' }); return; }
    let done = false, peak = 0, zero = 0, exited = false;
    const end = (v, why) => {
      if (done) return;
      done = true; clearInterval(iv); clearTimeout(to);
      try { ch.kill('SIGKILL'); } catch (e) { /* כבר יצא */ }
      last.peakMb = Math.round(peak / 1048576); last.why = why || ''; last.ms = Date.now() - t0;
      if (why === 'noproc') logger.warn('sec-form-safe: child memory unreadable – killed (fail closed)', { ms: last.ms });
      resolve(v);
    };
    // שומר זיכרון באב (שכבה 2; שכבה 1 – בתוך הילד, sec-form-worker.js). סבב 6: כשל סגור – אם אי אפשר לקרוא את הזיכרון של ילד חי
    // (3 קריאות רצופות בלי ערך ובלי שום קריאה מוצלחת קודם) → הורגים ומחזירים bad, ונרשם ביומן
    const iv = setInterval(() => {
      if (exited) return;
      const r = rssOf(ch.pid);
      if (r > peak) peak = r;
      if (r > LIM.rssMb * 1048576) return end({ err: 'big' }, 'rss');
      if (!r && !peak && ++zero >= 3) end({ err: 'bad' }, 'noproc');
    }, LIM.pollMs);
    const to = setTimeout(() => end({ err: 'big' }, 'time'), Math.max(1, Math.min(LIM.ms, ms)));
    ch.on('message', (m) => end(m && (m.ok === true || typeof m.err === 'string') ? m : { err: 'bad' }, m && m.ok ? '' : 'err'));
    // יציאה: מחכים רגע להודעה שאולי עוד בדרך. חריגת ערימה = abort; הריגה עצמית של שומר הזיכרון בילד = SIGKILL
    ch.on('exit', (code, sig) => { exited = true; setTimeout(() => end({ err: code === 134 || sig === 'SIGABRT' || sig === 'SIGKILL' ? 'big' : 'bad' }, 'exit:' + (sig || code)), 30); });
    ch.on('error', () => end({ err: 'bad' }, 'error'));
    try { ch.send(Object.assign({ maxOut: LIM.outBytes }, msg)); } catch (e) { end({ err: 'bad' }, 'send'); }
  });
}
// תור (סבב 6): ילד אחד בכל רגע; עד LIM.queue ממתינים – מעבר לזה "עסוק" מיד. לכל קריאה מועד אחרון (ברירת מחדל: LIM.deadlineMs מזמן הקריאה,
// מתחת ל-120 השניות של secMail) שכולל את ההמתנה: מי שהמועד שלו עבר לפני תורו – לא מופעל ("עסוק"), ולילד ניתן רק הזמן שנשאר.
let queue = Promise.resolve(), pending = 0; // pending = הרץ + הממתינים
function run(msg, o) {
  const dl = o && Number.isFinite(o.deadline) ? o.deadline : Date.now() + LIM.deadlineMs;
  if (pending >= 1 + LIM.queue) return Promise.resolve({ err: 'busy' });
  pending++;
  const p = queue.then(() => {
    const left = dl - Date.now();
    return left < LIM.minMs ? { err: 'busy' } : runOnce(msg, left);
  }).finally(() => { pending--; });
  queue = p.catch(() => {});
  return p;
}
const fail = (reason) => Object.assign(new Error('sec-form-safe: ' + reason), { reason });
const outOf = (r) => Object.assign({}, r, { pdf: Buffer.from(r.pdf.buffer, r.pdf.byteOffset, r.pdf.byteLength) });

// _o.deadline – מועד אחרון (ms, Date.now) כולל המתנה בתור. _o.noScan – בדיקות בלבד: מכבה בילד את הסריקה המקדימה,
// כדי לבדוק שההגבלות על התהליך לבדן עוצרות פצצה. "עסוק" → inspect: why:'busy'; fill/answers: reason 'busy'
async function inspect(buf, fn, _o) {
  if (!Buffer.isBuffer(buf)) return { kind: 'none', why: 'bad', pages: 0, sizes: [] };
  const k = F.kindOf(buf, fn);
  if (k.kind === 'none' || k.kind === 'office') return F.inspect(buf, fn); // לא נפתח ב-pdf-lib – אין צורך בתהליך
  const r = await run({ op: 'inspect', buf, fn, noScan: !!(_o && _o.noScan) }, _o);
  return r.ok ? r.r : { kind: 'none', why: ['big', 'busy', 'filter', 'enc'].includes(r.err) ? r.err : 'bad', pages: 0, sizes: [] };
}
async function fill(buf, kind, fields, opt, _o) {
  const r = await run({ op: 'fill', buf, kind, fields, opt: opt || {}, noScan: !!(_o && _o.noScan) }, _o);
  if (!r.ok) throw fail(r.err);
  return outOf(r.r);
}
async function answers(base, qa, o, _o) {
  const r = await run({ op: 'answers', base: base || null, qa, o: o || {}, noScan: !!(_o && _o.noScan) }, _o);
  if (!r.ok) throw fail(r.err);
  return outOf(r.r).pdf;
}

// שלב 4 סבב 2: טקסט מ-Word/Excel (docx / xlsx) – בתהליך הנפרד, עם אותן הגבלות (זיכרון, זמן, תור, busy). → טקסט | null; עסוק → reason 'busy'
async function officeText(buf, sub, _o) {
  if (!Buffer.isBuffer(buf) || (sub !== 'docx' && sub !== 'xlsx')) return null;
  const r = await run({ op: 'otext', buf, sub }, _o);
  if (!r.ok) { if (r.err === 'busy') throw fail('busy'); return null; }
  return r.r && typeof r.r.text === 'string' && r.r.text ? r.r.text : null;
}

module.exports = { inspect, fill, answers, officeText, kindOf: F.kindOf, cleanFlat: F.cleanFlat, cleanMap: F.cleanMap, resolve: F.resolve, sha: F.sha, WHY: F.WHY, LIM, last, _t };
