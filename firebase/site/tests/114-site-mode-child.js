'use strict';
// ב1/א1-בדיקה: תסריט עזר ל-114-site-mode-off.js. רץ כתהליך Node נפרד, בלי אמולטור ובלי הרשאות.
// טוען את functions/index.js כש-Firestore, Storage ו-fetch מוחלפים במלכודות שסופרות כל גישה (וזורקות),
// מפעיל כל ייצוא לפי הסוג שלו, ומדפיס שורת JSON אחת עם התוצאות. ההחלטה (עבר/נכשל) – בקובץ הבדיקה.
const Module = require('module');
const path = require('path');

const FUNCS = path.join(__dirname, '..', 'functions');
const hits = { load: [], run: [] };
let phase = 'load';
const note = (what) => { hits[phase].push(what); };
const trap = (label) => new Proxy(function () {}, {
  get(t, k) { if (k === 'then' || typeof k === 'symbol') return undefined; note(label + '.' + String(k)); throw new Error('DB access in site-off: ' + label + '.' + String(k)); },
  apply() { note(label + '()'); throw new Error('DB access in site-off: ' + label + '()'); },
});

const origLoad = Module._load;
Module._load = function (req) {
  const m = origLoad.apply(this, arguments);
  if (req === 'firebase-admin/firestore') {
    const copy = Object.create(null);
    for (const k of Object.keys(m)) copy[k] = m[k];
    copy.getFirestore = (...a) => { note('getFirestore(' + a.join(',') + ')'); return trap('firestore'); };
    return copy;
  }
  if (req === 'firebase-admin/storage') {
    const copy = Object.create(null);
    for (const k of Object.keys(m)) copy[k] = m[k];
    copy.getStorage = () => { note('getStorage()'); return trap('storage'); };
    return copy;
  }
  return m;
};
global.fetch = (...a) => { note('fetch(' + String(a[0]).slice(0, 60) + ')'); return Promise.reject(new Error('network in site-off')); };

const logs = [];
const origLog = console.log;
console.log = (...a) => { logs.push(a.join(' ')); };

(async () => {
  const ex = require(path.join(FUNCS, 'index.js'));
  phase = 'run';
  const res = [];
  for (const name of Object.keys(ex).sort()) {
    const fn = ex[name];
    const ep = (fn && fn.__endpoint) || {};
    const trigger = ep.callableTrigger ? 'onCall' : ep.httpsTrigger ? 'onRequest' : ep.scheduleTrigger ? 'onSchedule' : ep.eventTrigger ? 'onDocumentWritten' : '?';
    const r = { name, marker: (fn && fn.__siteMode) || null, trigger, ok: false, detail: '' };
    const before = hits.run.length;
    const logsBefore = logs.length;
    try {
      if (trigger === 'onCall') {
        try {
          await fn.run({ data: {}, auth: { uid: 'u_site_off', token: {} }, rawRequest: { headers: {} }, acceptsStreaming: false });
          r.detail = 'resolved';
        } catch (e) {
          r.ok = e && e.code === 'failed-precondition' && e.details && e.details.reason === 'site-off' && e.message === 'האתר כבוי כרגע';
          r.detail = (e && e.code) + ':' + (e && e.message);
        }
      } else if (trigger === 'onRequest') {
        const out = await new Promise((resolve) => {
          const res2 = { code: 200, headers: {}, status(c) { this.code = c; return this; }, set(k, v) { this.headers[k] = v; return this; },
            setHeader(k, v) { this.headers[k] = v; }, getHeader(k) { return this.headers[k]; }, send(b) { resolve({ code: this.code, body: b }); return this; },
            json(b) { resolve({ code: this.code, body: b }); return this; }, end(b) { resolve({ code: this.code, body: b }); } };
          Promise.resolve(fn({ method: 'POST', headers: {}, body: {}, query: {}, url: '/', rawBody: Buffer.from('{}') }, res2)).catch((e) => resolve({ code: 'throw', body: String(e && e.message) }));
          setTimeout(() => resolve({ code: 'timeout' }), 3000);
        });
        r.ok = out.code === 503 && out.body === 'האתר כבוי כרגע';
        r.detail = out.code + ':' + out.body;
      } else if (trigger === 'onSchedule') {
        const v = await fn.run({ scheduleTime: new Date().toISOString(), jobName: 'site-off-test' });
        r.ok = v === undefined && logs.slice(logsBefore).some((l) => l.startsWith('site-off'));
        r.detail = 'returned ' + typeof v;
      } else if (trigger === 'onDocumentWritten') {
        const snap = (exists) => ({ exists, data: () => (exists ? { status: 'x' } : undefined), get: () => undefined, ref: trap('ref') });
        const v = await fn.run({ params: { uid: 'u1', bizId: 'largpeami', oid: 'o1' }, data: { before: snap(false), after: snap(true) } });
        r.ok = v === undefined && logs.slice(logsBefore).some((l) => l.startsWith('site-off'));
        r.detail = 'returned ' + typeof v;
      }
    } catch (e) {
      r.detail = 'error: ' + String(e && e.message).slice(0, 200);
    }
    r.access = hits.run.slice(before);
    if (r.access.length) r.ok = false;
    res.push(r);
  }
  origLog(JSON.stringify({ count: res.length, loadAccess: hits.load, runAccess: hits.run, res }));
  process.exit(0);
})().catch((e) => { origLog(JSON.stringify({ fatal: String(e && e.stack || e).slice(0, 2000), loadAccess: hits.load })); process.exit(0); });
