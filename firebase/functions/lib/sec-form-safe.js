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
//   • ילד אחד בכל רגע לכל מופע שרת (תור), כדי ששני טפסים במקביל לא יכפילו את הזיכרון.
// בתוך הילד נשארת גם הסריקה המקדימה (pdfBomb ב-sec-form.js) כשכבה נוספת.
// כשל של הילד: inspect → { kind:'none', why:'big'|'bad' }; fill / answers → שגיאה עם reason 'big'|'bad'. השרת ממשיך כרגיל.

const path = require('node:path');
const fs = require('node:fs');
const { fork } = require('node:child_process');
const F = require('./sec-form');

const LIM = { heapMb: 192, rssMb: 320, ms: 20000, pollMs: 15, outBytes: 30 * 1024 * 1024 };
const WORKER = path.join(__dirname, 'sec-form-worker.js');
const last = { peakMb: 0, why: '', ms: 0 }; // מדידה של הריצה האחרונה (לבדיקות וליומן)

function rssOf(pid) {
  try { const m = /VmRSS:\s+(\d+)\s+kB/.exec(fs.readFileSync('/proc/' + pid + '/status', 'utf8')); return m ? Number(m[1]) * 1024 : 0; } catch (e) { return 0; }
}
function runOnce(msg) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let ch;
    try {
      ch = fork(WORKER, [], { execArgv: ['--max-old-space-size=' + LIM.heapMb], serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env: {} });
    } catch (e) { resolve({ err: 'bad', why: 'fork' }); return; }
    let done = false, peak = 0;
    const end = (v, why) => {
      if (done) return;
      done = true; clearInterval(iv); clearTimeout(to);
      try { ch.kill('SIGKILL'); } catch (e) { /* כבר יצא */ }
      last.peakMb = Math.round(peak / 1048576); last.why = why || ''; last.ms = Date.now() - t0;
      resolve(v);
    };
    const iv = setInterval(() => { const r = rssOf(ch.pid); if (r > peak) peak = r; if (r > LIM.rssMb * 1048576) end({ err: 'big' }, 'rss'); }, LIM.pollMs);
    const to = setTimeout(() => end({ err: 'big' }, 'time'), LIM.ms);
    ch.on('message', (m) => end(m && (m.ok === true || typeof m.err === 'string') ? m : { err: 'bad' }, m && m.ok ? '' : 'err'));
    ch.on('exit', (code, sig) => end({ err: code === 134 || sig === 'SIGABRT' ? 'big' : 'bad' }, 'exit:' + (sig || code))); // חריגת ערימה = abort
    ch.on('error', () => end({ err: 'bad' }, 'error'));
    try { ch.send(Object.assign({ maxOut: LIM.outBytes }, msg)); } catch (e) { end({ err: 'bad' }, 'send'); }
  });
}
let queue = Promise.resolve();
function run(msg) { const p = queue.then(() => runOnce(msg)); queue = p.catch(() => {}); return p; }
const fail = (reason) => Object.assign(new Error('sec-form-safe: ' + reason), { reason: reason === 'big' ? 'big' : reason });
const outOf = (r) => Object.assign({}, r, { pdf: Buffer.from(r.pdf.buffer, r.pdf.byteOffset, r.pdf.byteLength) });

// _o.noScan – בדיקות בלבד: מכבה בילד את הסריקה המקדימה, כדי לבדוק שההגבלות על התהליך לבדן עוצרות פצצה
async function inspect(buf, fn, _o) {
  if (!Buffer.isBuffer(buf)) return { kind: 'none', why: 'bad', pages: 0, sizes: [] };
  const k = F.kindOf(buf, fn);
  if (k.kind === 'none' || k.kind === 'office') return F.inspect(buf, fn); // לא נפתח ב-pdf-lib – אין צורך בתהליך
  const r = await run({ op: 'inspect', buf, fn, noScan: !!(_o && _o.noScan) });
  return r.ok ? r.r : { kind: 'none', why: r.err === 'big' ? 'big' : r.err === 'filter' || r.err === 'enc' ? r.err : 'bad', pages: 0, sizes: [] };
}
async function fill(buf, kind, fields, opt, _o) {
  const r = await run({ op: 'fill', buf, kind, fields, opt: opt || {}, noScan: !!(_o && _o.noScan) });
  if (!r.ok) throw fail(r.err);
  return outOf(r.r);
}
async function answers(base, qa, o, _o) {
  const r = await run({ op: 'answers', base: base || null, qa, o: o || {}, noScan: !!(_o && _o.noScan) });
  if (!r.ok) throw fail(r.err);
  return outOf(r.r).pdf;
}

module.exports = { inspect, fill, answers, kindOf: F.kindOf, cleanFlat: F.cleanFlat, cleanMap: F.cleanMap, resolve: F.resolve, sha: F.sha, WHY: F.WHY, LIM, last };
