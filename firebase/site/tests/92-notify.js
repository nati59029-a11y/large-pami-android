'use strict';
// שלב 2.5: מיילים, Push והתראות אבטחה – מנגנון בלבד, בלי ספק אמיתי (01-תוכנית-שלב-2.md, שלב 2.5).
// functions/lib/notify.js, mail.js, push.js, securityAlerts.js. MAIL_PROVIDER=log / PUSH_PROVIDER=log – יומנים מקומיים בתיקייה הזמנית.
// כל בדיקה של "נחסם / לא נשלח" מוודאת קודם שהנתון קיים, ושבמצב מותר זה כן עובר (תנאי קיום).

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const H = require('./helpers');

const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  return { status, result: json && json.result, message: json && json.error && json.error.message, raw: text };
}

const MAIL_LOG = path.join(os.tmpdir(), 'large-pami-mail.log');
const PUSH_LOG = path.join(os.tmpdir(), 'large-pami-push.log');
const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const mailsTo = (to) => lines(MAIL_LOG).filter((l) => l.to === to);

const FUNCS = path.join(H.ROOT, 'functions');
function inProcess() {
  if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
  process.env.MAIL_PROVIDER = 'log';
  process.env.PUSH_PROVIDER = 'log';
  require('../functions/index.js');
  const A = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
  if (!A.getApps().length) A.initializeApp();
  return {
    OF: require('../functions/lib/orderFlow'), N: require('../functions/lib/notify'), SA: require('../functions/lib/securityAlerts'),
    CO: require('../functions/lib/checkout'), P: require('../functions/lib/push'), M: require('../functions/lib/mail'),
    db: H.siteDb(),
  };
}

// פרטים אישיים של לקוחות בבדיקה – לסריקת יומן ה-Push בסוף (תנאי קיום: הם באמת במסד)
const PERSONAL = [];
const contactOf = (id) => {
  const c = { name: `לקוחה ${id} כהן-בדיקה`, phone: `050-7${String(100000 + PERSONAL.length).slice(-6)}`, email: `${id}.notify@example.invalid` };
  PERSONAL.push(c.name, c.phone, c.email);
  return c;
};
const ADDRESS = { street: 'רחוב ההודעות 42', city: 'בית שמש', notes: null };
PERSONAL.push(ADDRESS.street);

async function seed(env, extra) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    b.set(db.doc('customers/c_priv'), { type: 'customer_private', name: 'לקוחה פרטית כהן-בדיקה', email: 'c_priv.notify@example.invalid', phone: '050-7999999', createdVia: 'checkout', active: true });
    PERSONAL.push('לקוחה פרטית כהן-בדיקה', 'c_priv.notify@example.invalid', '050-7999999');
    b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: [{ id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false }] }, pickup: { holdDays: 2 } });
    b.set(db.doc('settings/private'), Object.assign({ invoices: { vatRate: 18 }, payments: { pendingPaymentTimeoutMinutes: 60 }, pickup: { reminderHoursBeforeExpiry: 12 }, stock: { alertAfterHours: 24 } }, (extra && extra.priv) || {}));
    b.set(db.doc('settings/manager'), Object.assign({ limits: { paymentAttemptsPerHour: 50, loginLinksPerHourPerEmail: 3, loginLinkDailyCap: 20 }, securityAlerts: { maxEmailsPerDay: 10, sameTypeIntervalMinutes: 60, chargeAbove: 3000 } }, (extra && extra.mgr) || {}));
    await b.commit();
  });
}
// הזמנה ישירות במסד. o: { id, status, kind: 'pickup' | 'delivery', terms: 'card' | 'deferred', source?, extra? }
async function mkOrder(db, o) {
  const fulfillment = o.kind === 'delivery' ? 'delivery' : 'pickup';
  const contact = contactOf(o.id);
  const b = db.batch();
  b.set(db.doc('orders/' + o.id), Object.assign({
    orderNumber: '301026-' + String(1000 + Math.floor(Math.random() * 8999)), customerUid: 'c_priv', customerType: 'customer_private', contact, status: o.status, hold: null,
    fulfillment, address: fulfillment === 'delivery' ? ADDRESS : null, zoneId: fulfillment === 'delivery' ? 'beit_shemesh' : null, paymentTerms: o.terms || 'card',
    source: o.source || 'site', createdAt: '2026-10-30T08:00:00.000Z', cancelReason: null, isDemo: true,
  }, o.extra || {}));
  b.set(db.doc(`orders/${o.id}/order_pricing/main`), { vatPercent: 18, pricesIncludeVat: true, subtotal: 250, shippingFee: 0, shippingFeeSetBy: 'auto', total: 250, installments: 1, isDemo: true, items: [] });
  await b.commit();
  return contact;
}
const emailDocs = async (db, orderId) => (await db.collection('notifications').where('orderId', '==', orderId).get()).docs.map((d) => d.data()).filter((n) => n.channel === 'email');
const nowIso = () => new Date().toISOString();

// ============================================================================================
// 1. בדיקות טהורות (בלי מסד): ההחלטה, השעון, הספקים, והבדיקה הסטטית של המעברים
// ============================================================================================
describe('שלב 2.5 – בדיקות טהורות', () => {
  const N = require('../functions/lib/notify');
  const OF = require('../functions/lib/orderFlow');
  const cfg = { stopAt: 70, hardLimit: 100, securityMax: 10 };

  it('ההחלטה (9.3): לא-חיוני עד 70; חיוני עד 100 ואז תור; קישור כניסה לא לתור; אבטחה: 10 ביום ופעם בשעה', () => {
    const d = (sent, sec) => ({ sent, securityEmails: sec || 0 });
    assert.equal(N.decideEmail(d(69), { essential: false }, cfg).state, 'send');
    assert.equal(N.decideEmail(d(70), { essential: false }, cfg).state, 'site_only');
    assert.equal(N.decideEmail(d(99), { essential: true }, cfg).state, 'send');
    assert.equal(N.decideEmail(d(100), { essential: true }, cfg).state, 'queued');
    assert.deepEqual(N.decideEmail(d(100), { essential: true, noQueue: true }, cfg), { state: 'failed', reason: 'daily-limit-no-queue' });
    assert.equal(N.decideEmail(d(10, 9), { essential: true, security: true }, cfg).state, 'send');
    assert.deepEqual(N.decideEmail(d(10, 10), { essential: true, security: true }, cfg), { state: 'held', reason: 'security-daily-cap' });
    assert.deepEqual(N.decideEmail(d(10, 1), { essential: true, security: true, sameTypeRecent: true }, cfg), { state: 'held', reason: 'security-same-type' });
  });

  it('"למחרת" = חצות בשעון ישראל, בחורף (UTC+2) ובקיץ (UTC+3)', () => {
    assert.equal(new Date(N.nextIlMidnight(Date.parse('2026-11-03T15:00:00Z'))).toISOString(), '2026-11-03T22:00:00.000Z');
    assert.equal(new Date(N.nextIlMidnight(Date.parse('2026-07-01T20:59:00Z'))).toISOString(), '2026-07-01T21:00:00.000Z');
    assert.equal(new Date(N.nextIlMidnight(Date.parse('2026-07-01T21:30:00Z'))).toISOString(), '2026-07-02T21:00:00.000Z');
  });

  it('ספק log (מייל ו-Push) מסרב לרוץ בפרויקט largpeami וב-SITE_ENV=prod; ספק אמיתי = "ספק לא מחובר"', async () => {
    const M = require('../functions/lib/mail');
    const P = require('../functions/lib/push');
    const keys = ['MAIL_PROVIDER', 'PUSH_PROVIDER', 'GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT', 'FUNCTIONS_EMULATOR', 'SITE_ENV'];
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    const before = [lines(MAIL_LOG).length, lines(PUSH_LOG).length];
    try {
      for (const k of keys) delete process.env[k];
      process.env.MAIL_PROVIDER = 'log'; process.env.PUSH_PROVIDER = 'log';
      // תנאי קיום: בפרויקט הדמה – מותר
      process.env.GCLOUD_PROJECT = 'demo-largpeami';
      assert.equal(M.mailProviderState().ok, true);
      assert.equal(P.pushProviderState().ok, true);
      for (const env of [{ GCLOUD_PROJECT: 'largpeami' }, { GOOGLE_CLOUD_PROJECT: 'largpeami' }, { GCLOUD_PROJECT: 'largpeami', FUNCTIONS_EMULATOR: 'true' }, { GCLOUD_PROJECT: 'demo-largpeami', SITE_ENV: 'prod' }]) {
        for (const k of ['GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT', 'FUNCTIONS_EMULATOR', 'SITE_ENV']) delete process.env[k];
        Object.assign(process.env, env);
        const tag = JSON.stringify(env);
        assert.deepEqual(await M.sendMail({ to: 'x@example.invalid', kind: 'order_received', subject: 's', text: 't' }), { sent: false, provider: 'log', reason: 'log-not-allowed-here' }, tag);
        assert.deepEqual(await M.transport({ to: 'x@example.invalid', kind: 'k', subject: 's', text: 't' }), { sent: false, provider: 'log', reason: 'log-not-allowed-here' }, tag);
        assert.deepEqual(await P.sendPush({ audience: 'manager', kind: 'new_order', title: 't', body: 'הזמנה חדשה #1' }), { sent: false, provider: 'log', reason: 'log-not-allowed-here' }, tag);
      }
      process.env.GCLOUD_PROJECT = 'demo-largpeami';
      for (const v of ['sendgrid', 'resend', 'smtp', 'mock']) {
        process.env.MAIL_PROVIDER = v; process.env.PUSH_PROVIDER = v === 'mock' ? 'fcm' : v;
        const m = await M.sendMail({ to: 'x@example.invalid', kind: 'order_received', subject: 's', text: 't' });
        assert.deepEqual([m.sent, m.reason, m.error], [false, 'provider-not-connected', 'ספק מיילים לא מחובר'], v);
        const p = await P.sendPush({ audience: 'manager', kind: 'new_order', title: 't', body: 'הזמנה חדשה #1' });
        assert.deepEqual([p.sent, p.reason, p.error], [false, 'provider-not-connected', 'ספק Push לא מחובר'], v);
      }
      // בלי ספק (כמו בפרויקט הבדיקה, שאין בו MAIL_PROVIDER) – לא נשלח
      delete process.env.MAIL_PROVIDER; delete process.env.PUSH_PROVIDER;
      assert.equal((await M.sendMail({ to: 'x@example.invalid', kind: 'order_received', subject: 's', text: 't' })).reason, 'no-provider');
    } finally {
      for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    }
    assert.deepEqual([lines(MAIL_LOG).length, lines(PUSH_LOG).length], before, 'שום שורה לא נכתבה ליומנים');
  });

  it('אין בקוד מפתח של ספק אמיתי (מייל / Push / ענן)', () => {
    const files = [path.join(FUNCS, 'index.js'), ...fs.readdirSync(path.join(FUNCS, 'lib')).filter((f) => f.endsWith('.js')).map((f) => path.join(FUNCS, 'lib', f))];
    for (const f of fs.readdirSync(FUNCS)) if (/^\.env/.test(f)) files.push(path.join(FUNCS, f));
    const KEY_RE = [/SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/, /\bre_[A-Za-z0-9]{20,}/, /xkeysib-[a-f0-9]{20,}/, /\bkey-[a-f0-9]{32}\b/, /AIza[0-9A-Za-z_-]{35}/, /AKIA[0-9A-Z]{16}/,
      /BEGIN (RSA |EC )?PRIVATE KEY/, /AAAA[A-Za-z0-9_-]{7}:APA91[A-Za-z0-9_-]{100,}/, /(MAIL|SMTP|SENDGRID|RESEND|FCM|PUSH)_(API_)?(KEY|PASS|PASSWORD|TOKEN|SECRET)\s*[=:]/i];
    let n = 0;
    for (const f of files) {
      const s = fs.readFileSync(f, 'utf8');
      n++;
      for (const re of KEY_RE) assert.ok(!re.test(s), `${path.basename(f)}: נראה כמו מפתח (${re})`);
    }
    assert.ok(n >= 25, 'נסרקו כל הקבצים: ' + n);
    // ערכי הספקים: רק log / none (ו-mock לסליקה). אין שורת MAIL_PROVIDER בקובץ של פרויקט הבדיקה
    const testEnv = fs.readFileSync(path.join(FUNCS, '.env.largpeami-test-f4691'), 'utf8');
    assert.ok(!/^\s*(MAIL|PUSH)_PROVIDER\s*=/m.test(testEnv), 'בפרויקט הבדיקה אין ספק מייל או Push');
    const demoEnv = fs.readFileSync(path.join(FUNCS, '.env.demo-largpeami'), 'utf8');
    assert.match(demoEnv, /^MAIL_PROVIDER=log$/m);
    assert.match(demoEnv, /^PUSH_PROVIDER=log$/m);
  });

  it('Push: טקסט שנראה כמו מייל או טלפון לא נשלח; מספר הזמנה כן', async () => {
    const P = require('../functions/lib/push');
    for (const t of ['050-7654321', '0507654321', '02-6737071', '+972-501234567', 'a@b.co']) assert.ok(P.looksPersonal('הזמנה של ' + t), t);
    for (const t of ['הזמנה חדשה #051126-1234', 'הזמנה חדשה #301026-9999', '12 מיילים חיוניים ממתינים']) assert.ok(!P.looksPersonal(t), t);
    assert.deepEqual(await P.sendPush({ audience: 'manager', kind: 'new_order', title: 'הזמנה חדשה', body: 'לקוחה 050-7654321' }), { sent: false, reason: 'pii-blocked' });
  });

  // ---- הבדיקה הסטטית: לכל מעבר בטבלת המעברים יש קריאה ל-notifyOrderEvent ----
  // החריגים (הערת המתאם, בדיקות/שלב2-2.1_סבב-1.md הערה 5): mark_item ו-complete – לפי האפיון אין בהם הודעה ללקוח.
  const EXEMPT = { mark_item: 'סימון שורה – פנימי לצוות', complete: '"הושלמה" – באזור האישי בלבד, בלי הודעה (פרק 7.2)' };
  it('כל מעבר בטבלה (חוץ מ-mark_item ו-complete) מגדיר סוג הודעה מוכר, ו-applyTransition כותב בדיוק הודעה אחת', () => {
    const T = OF.TRANSITIONS;
    assert.ok(Object.keys(T).length >= 11, 'הטבלה נקראה מהקוד');
    const covered = [];
    for (const [action, t] of Object.entries(T)) {
      if (EXEMPT[action]) { assert.equal(t.notify, undefined, `${action}: מוחרג, ולכן בלי הודעה`); continue; }
      assert.ok(t.notify && OF.NOTIFY_KINDS.includes(t.notify), `${action}: אין סוג הודעה (notify) בטבלה`);
      // הפעלה של applyTransition עם טרנזקציה מדומה: נכתב מסמך אחד באזור האישי, מהסוג שבטבלה
      const writes = [];
      const fakeDb = { collection: (p) => ({ doc: () => ({ id: 'x', path: p + '/x', firestore: fakeDb }) }) };
      const tx = { update() {}, set(ref, doc) { writes.push([ref.path, doc]); } };
      const ref = { id: 'o1', path: 'orders/o1', firestore: fakeDb };
      const order = { status: t.from[0], fulfillment: t.fulfillment || 'pickup', hold: null, contact: { email: 'static@example.invalid' }, orderNumber: '1' };
      const role = t.roles.includes('employee') ? 'employee' : t.roles[0];
      OF.applyTransition(tx, ref, order, action, { uid: 'u', role }, '2026-10-30T10:00:00.000Z');
      // א3: השרת כותב דרך dbOf(ref) – הנתיב מקבל את התחילית b/{bizId}/
      const site = writes.filter(([p, d]) => p.startsWith(H.PREFIX + 'notifications/') && d.channel === 'site');
      assert.equal(site.length, 1, `${action}: בדיוק הודעה אחת באזור האישי`);
      assert.equal(site[0][1].kind, t.notify, action);
      covered.push(action);
    }
    console.log(`# שלב 2.5: מעברים עם הודעה (${covered.length}): ${covered.join(', ')}; מוחרגים: ${Object.keys(EXEMPT).join(', ')}`);
  });

  it('סריקת הקוד: כל מעבר נעשה דרך applyTransition, אף קריאה לא מבטלת את ההודעה, ואין כתיבת סטטוס עוקפת', () => {
    const libDir = path.join(FUNCS, 'lib');
    const ORDER_STATUSES = OF.STATUSES.join('|');
    // כתיבות סטטוס ישירות שמותרות (לא מעבר בטבלה), עם הסיבה:
    const DIRECT_OK = {
      'checkout.js:cancelled': 'ביטול אוטומטי של הזמנה שלא שולמה (pending_payment) – לפני "התקבלה"; ללקוח: orderStatusMail בהזמנת צוות',
      'checkout.js:received': 'התשלום אושר (pending_payment ← התקבלה) – מייל "קיבלנו" + קישור כניסה (afterReceived), ו-Push לצוות',
    };
    const found = [];
    const actionsCalled = new Set();
    for (const f of fs.readdirSync(libDir).filter((x) => x.endsWith('.js'))) {
      const src = fs.readFileSync(path.join(libDir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      // 1. כתיבה ישירה של status בהזמנה (update / set עם status: '<סטטוס>')
      const re = new RegExp(`\\.(update|set)\\([^;]*?\\bstatus:\\s*'(${ORDER_STATUSES})'`, 'g');
      let m;
      while ((m = re.exec(src))) {
        const line = src.slice(0, m.index).split('\n').length;
        const ctx = src.slice(m.index, m.index + 200);
        if (!/ref\b|orders\//.test(ctx.split(',')[0])) continue; // רק כתיבה למסמך ההזמנה
        found.push(`${f}:${m[2]}`);
        assert.ok(DIRECT_OK[`${f}:${m[2]}`], `${f}:${line}: כתיבת סטטוס "${m[2]}" שלא דרך applyTransition – צריך notifyOrderEvent או מעבר בטבלה`);
      }
      // 2. קריאות ל-applyTransition: אסור notify: false; כל פעולה כתובה בטבלה
      const ap = /(function\s+)?applyTransition\(\s*tx\s*,/g;
      while ((m = ap.exec(src))) {
        if (m[1]) continue; // ההגדרה עצמה
        const callSrc = src.slice(m.index, src.indexOf(';', m.index));
        assert.ok(!/notify:\s*false/.test(callSrc), `${f}: applyTransition עם notify: false`);
        const lit = /,\s*'([a-z_]+)'\s*,/.exec(callSrc);
        if (lit) { assert.ok(OF.TRANSITIONS[lit[1]], `${f}: פעולה לא בטבלה: ${lit[1]}`); actionsCalled.add(lit[1]); } else {
          assert.match(callSrc, /,\s*action\s*,/, `${f}: applyTransition בלי שם פעולה מוכר: ${callSrc.slice(0, 80)}`);
          for (const a of OF.CHANGE_STATUS_ACTIONS) actionsCalled.add(a); // changeStatus – הפעולה מהקלט, מתוך CHANGE_STATUS_ACTIONS
        }
      }
    }
    // כל פעולה בטבלה מופעלת איפשהו בקוד (אחרת יש מעבר "מת" שלא נבדק)
    for (const a of Object.keys(OF.TRANSITIONS)) assert.ok(actionsCalled.has(a), `הפעולה ${a} לא נקראת דרך applyTransition`);
    console.log(`# שלב 2.5: פעולות שנקראות דרך applyTransition: ${[...actionsCalled].sort().join(', ')}; כתיבות סטטוס ישירות מותרות: ${found.join(', ')}`);
  });
});

// ============================================================================================
// 2. באמולטור
// ============================================================================================
describe('שלב 2.5 – מיילים, Push והתראות (אמולטור)', () => {
  let env; let X;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
    X = inProcess();
  });
  after(async () => {
    require('../functions/lib/orderFlow').clock._set();
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });
  // מעבר אחד בדיוק כמו הפונקציות (applyTransition בטרנזקציה)
  async function tr(id, action, role) {
    const ref = X.db.doc('orders/' + id);
    await X.db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      X.OF.applyTransition(tx, ref, Object.assign({ id }, s.data()), action, { uid: { manager: 'u_mgr', system: null }[role] === undefined ? 'u_emp' : { manager: 'u_mgr', system: null }[role], role: role || 'employee' }, nowIso());
    });
  }
  // מוודא: מסמך מייל אחד מהסוג, חיוני / לא, ונשלח (אחרי processMailQueue) – ושורה ביומן המייל לכתובת של הלקוח
  async function expectMail(orderId, to, kind, essential) {
    const q = await X.N.processMailQueue();
    const docs = (await emailDocs(X.db, orderId)).filter((n) => n.kind === kind);
    assert.equal(docs.length, 1, `${kind}: מסמך מייל אחד (processMailQueue: ${JSON.stringify(q)})`);
    assert.deepEqual([docs[0].essential, docs[0].state, docs[0].to], [essential, 'sent', to], kind);
    assert.equal(docs[0].text, undefined, `${kind}: הטקסט לא נשמר במסד אחרי השליחה`);
    const log = mailsTo(to).filter((l) => l.kind === kind);
    assert.equal(log.length, 1, `${kind}: שורה אחת ביומן המייל`);
    return log[0];
  }

  // ---------------- טבלה 7.2: כל שורה = בדיקה אחת ----------------
  describe('טבלה 7.2 – אירוע ← סוג מייל ← חיוני או לא', () => {
    before(async () => { await seed(env); });

    it('שורה 1: "קיבלנו" + קישור כניסה (סטטוס 1) – חיוני, ו-Push לצוות "הזמנה חדשה"', async () => {
      const id = 'r1';
      const contact = await mkOrder(X.db, { id, status: 'pending_payment', extra: { createdAt: nowIso(), customerUid: null } });
      await X.db.doc('customers/c_r1').set({ type: 'customer_private', name: contact.name, email: contact.email, phone: contact.phone, createdVia: 'checkout', active: true });
      const order = (await X.db.doc('orders/' + id).get()).data();
      const r = await X.CO.handlePayment({ provider: 'mock', event: 'authorized', orderId: id, amount: 25000, providerTxId: 'tx_r1_12345678', installments: 1, ts: Date.now() });
      assert.equal(r.status, 'received', JSON.stringify(r));
      const rec = lines(MAIL_LOG).filter((l) => l.to === contact.email);
      assert.deepEqual(rec.map((l) => l.kind).sort(), ['login_link', 'order_received']);
      const docs = (await X.db.collection('notifications').where('to', '==', contact.email).get()).docs.map((d) => d.data());
      assert.deepEqual(docs.map((n) => [n.kind, n.essential, n.state]).sort(), [['login_link', true, 'sent'], ['order_received', true, 'sent']]);
      assert.ok(docs.every((n) => n.text === undefined), 'קישור הכניסה לא נשמר במסד');
      const push = lines(PUSH_LOG).filter((l) => l.kind === 'new_order' && l.body === `הזמנה חדשה #${order.orderNumber}`);
      assert.equal(push.length, 1);
      assert.deepEqual([push[0].audience, push[0].recipients], ['staff', 4], 'u_mgr, u_mgr_old (admins) + u_emp, u_emp2 (פעילים); u_off מושבת');
    });

    it('שורה 2: "יש הכול" (סטטוס 3) – חיוני', async () => {
      const c = await mkOrder(X.db, { id: 'r2', status: 'stock_check' });
      await tr('r2', 'confirm_stock');
      const m = await expectMail('r2', c.email, 'status_awaiting_packing', true);
      assert.match(m.subject, /יש הכול/);
    });

    it('שורה 3: שוטף – "נמסרה" + חשבונית מס (סטטוס 7) – חיוני; בכרטיס – אזור אישי בלבד', async () => {
      const c = await mkOrder(X.db, { id: 'r3', status: 'out_for_delivery', kind: 'delivery', terms: 'deferred' });
      await tr('r3', 'deliver');
      await expectMail('r3', c.email, 'status_delivered', true);
      await mkOrder(X.db, { id: 'r3b', status: 'out_for_delivery', kind: 'delivery', terms: 'card' });
      await tr('r3b', 'deliver');
      await X.N.processMailQueue();
      assert.equal((await emailDocs(X.db, 'r3b')).length, 0, 'בכרטיס – בלי מייל');
      assert.equal((await X.db.collection('notifications').where('orderId', '==', 'r3b').get()).docs.filter((d) => d.get('channel') === 'site').length, 1, 'אבל כן באזור האישי');
    });

    it('שורה 5: בקשת אישור (תחליף / הורדה / מחיר משלוח) – חיוני', async () => {
      const c = await mkOrder(X.db, { id: 'r5', status: 'stock_check' });
      const ref = X.db.doc('orders/r5');
      await X.db.runTransaction(async (tx) => { const s = await tx.get(ref); X.OF.notifyOrderEvent(Object.assign({ id: 'r5' }, s.data()), 'approval_requested', { tx, db: X.db, at: nowIso() }); });
      await expectMail('r5', c.email, 'approval_requested', true);
    });

    it('שורה 6: קישור תשלום חדש (מסגרת פגה) – חיוני (אותה קריאה כמו orderMoney.startPaymentRetry)', async () => {
      const to = 'r6.notify@example.invalid';
      const r = await X.M.sendMail({ to, kind: 'payment_link', subject: 'קישור לתשלום', text: 'לתשלום: http://127.0.0.1/x?r=abc' });
      assert.deepEqual([r.sent, r.state], [true, 'sent']);
      const d = (await X.db.doc('notifications/' + r.notificationId).get()).data();
      assert.deepEqual([d.kind, d.essential, d.state, d.text], ['payment_link', true, 'sent', undefined]);
      assert.equal(mailsTo(to).length, 1);
    });

    it('שורה 7: קישור כניסה לפי בקשה ("שלחו לי קישור") – חיוני', async () => {
      const r = await call('sendLoginLink', null, { email: 'c_priv.notify@example.invalid' });
      assert.equal(r.status, 'OK', r.raw);
      const docs = (await X.db.collection('notifications').where('to', '==', 'c_priv.notify@example.invalid').get()).docs.map((d) => d.data());
      assert.deepEqual(docs.map((n) => [n.kind, n.essential, n.state]), [['login_link', true, 'sent']]);
      assert.equal(mailsTo('c_priv.notify@example.invalid').filter((l) => l.kind === 'login_link').length, 1);
    });

    it('שורה 8: קישור להגדרת סיסמה לסיטונאי חדש – חיוני', async () => {
      const to = 'r8.notify@example.invalid';
      const r = await X.M.sendMail({ to, kind: 'wholesale_set_password', subject: 'הגדרת סיסמה', text: 'קישור' });
      const d = (await X.db.doc('notifications/' + r.notificationId).get()).data();
      assert.deepEqual([r.sent, d.essential, d.state], [true, true, 'sent']);
    });

    it('שורה 9: ביטול / זיכוי – חיוני (גם ביטול וגם זיכוי בהזמנה שהושלמה)', async () => {
      const c = await mkOrder(X.db, { id: 'r9', status: 'awaiting_packing' });
      await tr('r9', 'cancel', 'manager');
      await expectMail('r9', c.email, 'status_cancelled', true);
      const c2 = await mkOrder(X.db, { id: 'r9b', status: 'completed' });
      await X.OF.notifyOrderEvent(Object.assign({ id: 'r9b' }, (await X.db.doc('orders/r9b').get()).data()), 'refund_issued', { db: X.db });
      await expectMail('r9b', c2.email, 'refund_issued', true);
    });

    it('שורה 10: חשבונית – שליחה חוזרת (התור של 2.3) – חיוני, נשלח מהתור עם מספר החשבונית', async () => {
      const to = 'r10.notify@example.invalid';
      await X.db.doc('invoices/inv_r10').set({ number: 4711, docType: 'tax_invoice_receipt', buyerUid: 'c_priv', orderId: null, buyer: { email: to }, isDemo: true });
      // בדיוק המסמך ש-invoices.resendInvoice כותב
      const ref = X.db.collection('notifications').doc();
      const at = nowIso();
      await ref.set({ channel: 'email', kind: 'invoice_resend', essential: true, to, customerUid: 'c_priv', orderId: null, invoiceId: 'inv_r10', state: 'queued', sendAfter: at, attempts: 0, createdAt: at, isDemo: true });
      await X.N.processMailQueue();
      const d = (await ref.get()).data();
      assert.deepEqual([d.state, d.essential, d.attempts], ['sent', true, 1]);
      const log = mailsTo(to);
      assert.equal(log.length, 1);
      assert.match(log[0].subject, /4711/);
    });

    it('שורה 11: התראת אבטחה למנהל – חיוני, במייל וגם ב-Push', async () => {
      const r = await X.SA.raiseSecurityAlert(X.db, 'staff_change', {});
      assert.deepEqual([r.email.sent, r.push.sent], [true, true]);
      const d = (await X.db.doc('notifications/' + r.email.notificationId).get()).data();
      assert.deepEqual([d.kind, d.essential, d.state, d.alertType], ['security_alert', true, 'sent', 'staff_change']);
    });

    it('שורה 12: "מוכנה לאיסוף" (סטטוס 5, איסוף) / "בדרך אליך" (סטטוס 6, משלוח) – לא חיוני; "מוכנה" במשלוח – בלי מייל', async () => {
      const c = await mkOrder(X.db, { id: 'r12a', status: 'packing', kind: 'pickup' });
      await tr('r12a', 'finish_packing');
      await expectMail('r12a', c.email, 'status_ready', false);
      const c2 = await mkOrder(X.db, { id: 'r12b', status: 'ready', kind: 'delivery' });
      await tr('r12b', 'load');
      await expectMail('r12b', c2.email, 'status_out_for_delivery', false);
      await mkOrder(X.db, { id: 'r12c', status: 'packing', kind: 'delivery' });
      await tr('r12c', 'finish_packing');
      assert.equal((await emailDocs(X.db, 'r12c')).length, 0);
    });

    it('שורה 14: תזכורת איסוף – לא חיוני', async () => {
      const c = await mkOrder(X.db, { id: 'r14', status: 'ready' });
      await X.OF.notifyOrderEvent(Object.assign({ id: 'r14' }, (await X.db.doc('orders/r14').get()).data()), 'pickup_reminder', { db: X.db });
      await expectMail('r14', c.email, 'pickup_reminder', false);
    });

    it('ההערה שמתחת לטבלה: "בבדיקת מלאי", "באריזה", "נמסרה" (בכרטיס) ו"הושלמה" – באזור האישי בלבד', async () => {
      await mkOrder(X.db, { id: 'rn', status: 'received' });
      await tr('rn', 'claim');
      await tr('rn', 'confirm_stock');
      await tr('rn', 'start_packing');
      await tr('rn', 'finish_packing');
      await tr('rn', 'picked_up');
      await tr('rn', 'complete', 'system');
      await X.N.processMailQueue();
      const all = (await X.db.collection('notifications').where('orderId', '==', 'rn').get()).docs.map((d) => d.data());
      assert.deepEqual(all.filter((n) => n.channel === 'site').map((n) => n.kind).sort(), ['status_awaiting_packing', 'status_delivered', 'status_packing', 'status_ready', 'status_stock_check']);
      assert.deepEqual(all.filter((n) => n.channel === 'email').map((n) => n.kind).sort(), ['status_awaiting_packing', 'status_completed', 'status_ready'], '"יש הכול", "מוכנה לאיסוף" ו"נאספה, תודה" (החלטה 11) במייל');
    });

    it('החלטה 11: איסוף שהושלם באתר (picked_up) – מייל קצר "נאספה, תודה" אחד; שוטף – רק "נמסרה" + חשבונית (מייל אחד); משלוח – בלי', async () => {
      const c = await mkOrder(X.db, { id: 'r11', status: 'ready' });
      await tr('r11', 'picked_up');
      const m = await expectMail('r11', c.email, 'status_completed', false);
      assert.match(m.subject, /נאספה/);
      await tr('r11', 'complete', 'system'); // "הושלמה" האוטומטי – בלי מייל נוסף
      await assert.rejects(tr('r11', 'picked_up')); // מעבר חוזר לא אפשרי
      await X.N.processMailQueue();
      assert.deepEqual((await emailDocs(X.db, 'r11')).map((n) => n.kind), ['status_completed']);
      const c2 = await mkOrder(X.db, { id: 'r11b', status: 'ready', terms: 'deferred' });
      await tr('r11b', 'picked_up');
      await expectMail('r11b', c2.email, 'status_delivered', true);
      assert.deepEqual((await emailDocs(X.db, 'r11b')).map((n) => n.kind), ['status_delivered'], 'שוטף – מייל אחד בלבד');
      await mkOrder(X.db, { id: 'r11c', status: 'out_for_delivery', kind: 'delivery' });
      await tr('r11c', 'deliver');
      await X.N.processMailQueue();
      assert.equal((await emailDocs(X.db, 'r11c')).length, 0, 'משלוח בכרטיס – בלי מייל');
    });

    it('הזמנה שהצוות פתח: מייל הסטטוס של שלב 1 (order_status) – בלי כפילות, וחיוני לפי הסטטוס', async () => {
      const c = await mkOrder(X.db, { id: 'rs', status: 'stock_check', source: 'staff' });
      await tr('rs', 'confirm_stock');
      await X.N.processMailQueue();
      assert.equal((await emailDocs(X.db, 'rs')).length, 0, 'notify לא שולח – orderStatusMail שולח');
      const o = Object.assign({ id: 'rs' }, (await X.db.doc('orders/rs').get()).data());
      await X.CO.orderStatusMail(o, 'awaiting_packing');
      await X.CO.orderStatusMail(o, 'packing');
      const docs = (await X.db.collection('notifications').where('to', '==', c.email).get()).docs.map((d) => d.data());
      assert.deepEqual(docs.map((n) => [n.kind, n.status, n.essential]).sort(), [['order_status', 'awaiting_packing', true], ['order_status', 'packing', false]]);
    });
  });

  // ---------------- 9.3: הדמיה של 112 בקשות מייל ביום (26 הזמנות) ----------------
  describe('פרק 9.3 – הדמיה של 112 בקשות מייל ביום', () => {
    before(async () => { await seed(env); });
    // 26 הזמנות: 79.5 חיוניים ו-32.5 לא חיוניים לפי פרק 9.3 ← בשלמים: 80 חיוניים ו-32 לא חיוניים (112)
    // קישור כניסה לא בהדמיה: הוא לא נכנס לתור (נבדק בנפרד למטה), וכאן בודקים ש"אף חיוני לא נזרק".
    // סבב 2: בהדמיה – מיילים ישירים שאין בהם קישור אישי (TEXT_SAFE). קישור תשלום ומיילים מתבנית בתור – בבדיקת הפרטיות למטה
    const ESS = ['order_received', 'order_placed', 'order_status'];
    const NON = ['status_ready', 'status_out_for_delivery', 'pickup_reminder'];
    function sequence(order) {
      const e = 80; const ne = 32; const seq = [];
      if (order === 'spread') { // מתפזרים לאורך היום: לא-חיוני כל 112/32 = 3.5 בקשות
        let k = 0;
        for (let i = 0; i < e + ne; i++) { const wantNe = Math.floor(((i + 1) * ne) / (e + ne)) > k; if (wantNe) k++; seq.push(!wantNe); }
      } else { for (let i = 0; i < ne; i++) seq.push(false); for (let i = 0; i < e; i++) seq.push(true); } // הגרוע: כל הלא חיוניים קודם
      return seq.map((ess, i) => ({ essential: ess, kind: ess ? ESS[i % ESS.length] : NON[i % NON.length] }));
    }
    // חישוב צפוי בכלי (בלי קוד השרת): מונה פשוט לפי הכללים 1–4 של פרק 9.3
    function expected(seq) {
      let sent = 0; const out = { sent: 0, ess: 0, ne: 0, siteOnly: 0, queued: 0, failed: 0, neAfter70: 0 };
      for (const s of seq) {
        if (!s.essential) { if (sent >= 70) out.siteOnly++; else { sent++; out.ne++; } continue; }
        if (sent >= 100) { if (s.kind === 'login_link') out.failed++; else out.queued++; } else { sent++; out.ess++; }
      }
      out.sent = sent;
      return out;
    }
    for (const [order, day] of [['spread', '2026-11-03'], ['worst', '2026-11-04']]) {
      it(`112 בקשות (${order === 'spread' ? 'מתפזרות לאורך היום' : 'המקרה הגרוע: הלא חיוניים קודם'}), ${day}: מה-71 אין לא-חיוני במייל; אף חיוני לא נזרק; מעל 100 – תור, ונשלח למחרת`, async () => {
        const seq = sequence(order);
        assert.equal(seq.length, 112);
        assert.deepEqual([seq.filter((s) => s.essential).length, seq.filter((s) => !s.essential).length], [80, 32]);
        const exp = expected(seq);
        const t0 = Date.parse(day + 'T05:00:00Z'); // 07:00 בישראל
        const res = [];
        const pushBefore = lines(PUSH_LOG).length;
        for (let i = 0; i < seq.length; i++) {
          const to = `sim-${order}-${i}@example.invalid`;
          const r = await X.N.requestEmail({ to, kind: seq[i].kind, status: seq[i].kind === 'order_status' ? 'awaiting_packing' : undefined, subject: 'הדמיה', text: 'הדמיה ' + i }, { db: X.db, at: new Date(t0 + i * 6 * 60000).toISOString() });
          res.push(Object.assign({ i, to }, seq[i], { state: r.state }));
        }
        // 1. עד המייל ה-70 – הכול נשלח
        const sentIdx = res.filter((r) => r.state === 'sent');
        assert.ok(res.slice(0, 70).every((r) => r.state === 'sent'), 'הבקשות 1–70 נשלחו כולן');
        // 2. מהמייל ה-71 – אף לא-חיוני לא נשלח במייל (אחרי שה-70 נשלח, כל לא-חיוני הוא site_only)
        const idx70 = sentIdx[69].i;
        const neMailedAfter = res.filter((r) => r.i > idx70 && !r.essential && r.state === 'sent');
        assert.equal(neMailedAfter.length, 0, 'אין לא-חיוני במייל אחרי המייל ה-70');
        assert.ok(res.filter((r) => !r.essential && r.state !== 'sent').every((r) => r.state === 'site_only'));
        // 3. אף חיוני לא נזרק: נשלח או בתור (קישור כניסה – לא לתור, ונספר בנפרד)
        assert.ok(res.filter((r) => r.essential).every((r) => r.state === 'sent' || r.state === 'queued' || (r.kind === 'login_link' && r.state === 'failed')));
        const got = { sent: sentIdx.length, ess: sentIdx.filter((r) => r.essential).length, ne: sentIdx.filter((r) => !r.essential).length, siteOnly: res.filter((r) => r.state === 'site_only').length, queued: res.filter((r) => r.state === 'queued').length, failed: res.filter((r) => r.state === 'failed').length, neAfter70: neMailedAfter.length };
        assert.deepEqual(got, exp, 'המספרים זהים לחישוב בכלי');
        assert.ok(got.sent <= 100);
        // המונים במסד
        const dd = (await X.db.doc('notifications/sys_mail_day_' + day).get()).data();
        assert.deepEqual([dd.sent, dd.essentialSent, dd.nonEssentialSent, dd.siteOnly || 0, dd.queued || 0, dd.dropped || 0], [exp.sent, exp.ess, exp.ne, exp.siteOnly, exp.queued, exp.failed]);
        // יומן המייל: בדיוק המיילים שנשלחו
        assert.equal(lines(MAIL_LOG).filter((l) => l.to.startsWith(`sim-${order}-`)).length, exp.sent);
        // Push למנהל: עומס (פעם אחת, עם שתי האפשרויות), ותור (אם יש)
        const pushes = lines(PUSH_LOG).slice(pushBefore);
        const over = pushes.filter((p) => p.kind === 'mail_overload');
        assert.equal(over.length, 1);
        assert.deepEqual([over[0].audience, over[0].data.options], ['manager', ['site_only', 'upgrade_plan']]);
        const qp = pushes.filter((p) => p.kind === 'mail_queue');
        assert.equal(qp.length > 0, exp.queued + exp.failed > 0);
        if (qp.length) assert.match(qp[0].body, /ממתינים לשליחה מחר/);
        // "למחרת": לפני חצות – לא נשלח; אחרי חצות בישראל – כל התור נשלח, ונספר במונה של היום החדש
        const midnight = X.N.nextIlMidnight(t0);
        const early = await X.N.processMailQueue(midnight - 60000);
        assert.equal(early.sent, 0, 'לפני חצות – עוד לא');
        const next = await X.N.processMailQueue(midnight + 60000);
        assert.equal(next.sent, exp.queued, 'כל התור נשלח למחרת');
        const queuedTo = res.filter((r) => r.state === 'queued').map((r) => r.to);
        for (const to of queuedTo) {
          assert.equal(mailsTo(to).length, 1, to);
          const d = (await X.db.collection('notifications').where('to', '==', to).get()).docs[0].data();
          assert.deepEqual([d.state, d.overflow, d.text], ['sent', true, undefined], 'אחרי השליחה הטקסט נמחק');
        }
        const nd = (await X.db.doc('notifications/sys_mail_day_' + X.N.ilDate(midnight + 60000)).get()).data() || {};
        assert.equal(nd.sent || 0, exp.queued);
        // ריצה נוספת – שום דבר לא נשלח פעמיים
        assert.equal((await X.N.processMailQueue(midnight + 120000)).sent, 0);
        console.log(`# שלב 2.5: הדמיה ${order}: בקשות=112 (חיוניים 80, לא חיוניים 32); נשלחו ביום=${exp.sent} (חיוניים ${exp.ess}, לא חיוניים ${exp.ne}); לא-חיוניים לאזור האישי=${exp.siteOnly}; חיוניים לתור=${exp.queued}; קישורי כניסה שלא נשלחו=${exp.failed}; נשלחו למחרת=${next.sent}; המייל ה-70 = בקשה מס' ${idx70 + 1}`);
      });
    }
  });

  // ---------------- 9.3: קישורי כניסה ----------------
  describe('פרק 9.3 – קישורי כניסה', () => {
    before(async () => {
      await seed(env);
      const b = X.db.batch();
      for (let i = 1; i <= 21; i++) b.set(X.db.doc(`customers/c_l${i}`), { type: 'customer_private', name: `לקוח קישור ${i}`, email: `login${i}.notify@example.invalid`, phone: '050-0000000', createdVia: 'checkout', active: true });
      await b.commit();
    });

    it('בקשה מס\' 21 של "שלחו לי קישור" ביום נדחית עם ההודעה של פרק 9.3; 20 הראשונות נשלחו', async () => {
      for (let i = 1; i <= 20; i++) {
        const r = await call('sendLoginLink', null, { email: `login${i}.notify@example.invalid` });
        assert.equal(r.status, 'OK', `${i}: ${r.raw}`);
        assert.equal(mailsTo(`login${i}.notify@example.invalid`).filter((l) => l.kind === 'login_link').length, 1, String(i));
      }
      // תנאי קיום: הלקוח ה-21 קיים ופעיל
      assert.equal((await X.db.doc('customers/c_l21').get()).get('active'), true);
      const r21 = await call('sendLoginLink', null, { email: 'login21.notify@example.invalid' });
      assert.equal(r21.status, 'RESOURCE_EXHAUSTED', r21.raw);
      assert.equal(r21.message, 'הגענו למספר הקישורים שאפשר לשלוח היום. אפשר להיכנס מהקישור שבכל מייל הזמנה, או לנסות מחר');
      assert.equal(mailsTo('login21.notify@example.invalid').length, 0);
      // גם מייל לא רשום מקבל את אותה תשובה (לא מגלה מי רשום)
      assert.equal((await call('sendLoginLink', null, { email: 'nobody.notify@example.invalid' })).status, 'RESOURCE_EXHAUSTED');
      // "חייב": כשהמנהל מעלה את התקרה ל-21 – אותה בקשה עוברת (הדחייה הייתה בגלל התקרה בלבד)
      await X.db.doc('settings/manager').update({ 'limits.loginLinkDailyCap': 21 });
      assert.equal((await call('sendLoginLink', null, { email: 'login21.notify@example.invalid' })).status, 'OK');
      assert.equal(mailsTo('login21.notify@example.invalid').length, 1);
    });

    it('קישור כניסה ישן לא נכנס לתור: כשהמכסה (100) מלאה – קישור כניסה לא נשלח ולא נשמר לתור, ומייל חיוני אחר כן נכנס לתור', async () => {
      const t = Date.parse('2026-11-06T08:00:00Z');
      const day = X.N.ilDate(t);
      await X.db.doc('notifications/sys_mail_day_' + day).set({ sys: 'mail_day', date: day, sent: 100, essentialSent: 100 });
      const a = await X.N.requestEmail({ to: 'old-link@example.invalid', kind: 'login_link', subject: 'קישור', text: '/login?t=SECRET' }, { db: X.db, at: new Date(t).toISOString() });
      assert.deepEqual([a.sent, a.state, a.reason], [false, 'failed', 'daily-limit-no-queue']);
      const d = (await X.db.doc('notifications/' + a.notificationId).get()).data();
      assert.deepEqual([d.state, d.text, d.sendAfter <= new Date(t).toISOString()], ['failed', undefined, true], 'הקישור לא נשמר במסד');
      const b = await X.N.requestEmail({ to: 'other-ess@example.invalid', kind: 'order_received', subject: 'קיבלנו', text: 'קיבלנו את ההזמנה' }, { db: X.db, at: new Date(t).toISOString() });
      assert.equal(b.state, 'queued', 'חייב: מייל חיוני אחר באותו רגע – בתור');
      const r = await X.N.processMailQueue(X.N.nextIlMidnight(t) + 60000);
      assert.equal(r.sent, 1);
      assert.deepEqual([mailsTo('old-link@example.invalid').length, mailsTo('other-ess@example.invalid').length], [0, 1]);
    });
  });

  // ---------------- 7.3: התראות אבטחה ----------------
  describe('פרק 7.3 – התראות אבטחה למנהל (חוץ מהעוזר)', () => {
    before(async () => { await seed(env); });
    const mgrMails = () => lines(MAIL_LOG).filter((l) => l.kind === 'security_alert');
    const secPush = () => lines(PUSH_LOG).filter((l) => l.kind === 'security_alert');

    // === שלב 5.6א – התחלה === תיקון שם הבדיקה: 10 סוגים (coupon_guessing נוסף ב-3.6ב). הבדיקה עצמה לא השתנתה
    it('כל 10 הסוגים מופעלים ומגיעים ליומן המייל וליומן ה-Push (ספים מ-settings/manager)', async () => {
    // === שלב 5.6א – סוף ===
      const m0 = mgrMails().length; const p0 = secPush().length;
      const seen = {};
      const check = (type) => {
        const p = secPush().filter((l) => l.data && l.data.alertType === type);
        const m = mgrMails().filter((l) => l.subject.includes(X.SA.TYPES[type].title));
        seen[type] = [m.length, p.length];
        assert.ok(p.length >= 1, `${type}: Push`);
        assert.ok(m.length >= 1, `${type}: מייל`);
        assert.ok(m.every((l) => l.to === 'u_mgr@example.invalid, old@example.invalid'), `${type}: למייל של המנהלים (admins)`);
      };
      // אין עדיין מקור בשרת (נקרא מ-2.8 / האפליקציה / 2.4) – דרך הממשק
      for (const type of ['staff_change', 'staff_new_device', 'deferred_payment', 'app_check', 'coupon_guessing' /* שלב 3.6ב – מקור: promotions.js */]) { await X.SA.raiseSecurityAlert(X.db, type, {}); check(type); }
      // ספים: 5 כניסות כושלות – בחמישית; יותר מ-10 תשלומים שנכשלו – באחד-עשר; יותר מ-50 הזמנות לעובד – בחמישים ואחת
      for (const [type, key, n] of [['failed_logins', 'u_emp', 5], ['failed_payments', 'site', 11], ['employee_orders', 'u_emp2', 51]]) {
        for (let i = 1; i < n; i++) assert.equal((await X.SA.recordSecurityEvent(X.db, type, key)).alerted, false, `${type}: ${i} – עוד לא`);
        assert.equal(secPush().filter((l) => l.data && l.data.alertType === type).length, 0, `${type}: לפני הסף – אין התראה`);
        assert.equal((await X.SA.recordSecurityEvent(X.db, type, key)).alerted, true, `${type}: ${n} – התראה`);
        check(type);
        assert.equal((await X.SA.recordSecurityEvent(X.db, type, key)).alerted, false, `${type}: אחרי ההתראה – לא שוב באותה שעה`);
      }
      // שינוי במחירון הסיטונאי – דרך הפונקציה האמיתית (מנהל)
      await X.db.doc('products/pA').set({ name: 'דמו – צלחת', categoryId: 'cat_a', sku: 'PA', pricePrivate: 100, active: true });
      const w = await call('setWholesalePrices', 'u_mgr', { prices: [{ productId: 'pA', price: 70 }] });
      assert.equal(w.status, 'OK', w.raw);
      check('price_change');
      // כסף: חיוב מעל 3,000 ₪ – כן; 3,000 בדיוק – לא (תנאי קיום לסף)
      await mkOrder(X.db, { id: 'big1', status: 'awaiting_packing' });
      const before = secPush().filter((l) => l.data && l.data.alertType === 'money_out').length;
      await X.SA.afterCharge(X.db, 'big1', 300000, nowIso());
      assert.equal(secPush().filter((l) => l.data && l.data.alertType === 'money_out').length, before, '3,000 ₪ בדיוק – בלי התראה');
      await X.SA.afterCharge(X.db, 'big1', 300001, nowIso());
      check('money_out');
      assert.deepEqual(Object.keys(seen).sort(), Object.keys(X.SA.TYPES).sort(), 'כל הסוגים');
      console.log(`# שלב 2.5: התראות אבטחה [מיילים, Push] לפי סוג: ${JSON.stringify(seen)}; מיילים חדשים=${mgrMails().length - m0}; Push חדשים=${secPush().length - p0}`);
      // רשימה במסך המנהל
      const site = (await X.db.collection('notifications').where('kind', '==', 'security_alert').get()).docs.filter((d) => d.get('channel') === 'site');
      assert.ok(site.length >= 9 && site.every((d) => d.get('to') === 'manager' && d.get('customerUid') === null));
    });

    it('זיכוי וביטול אחרי חיוב (cancelOrRefund) מפעילים התראה; ביטול בלי חיוב – לא', async () => {
      await mkOrder(X.db, { id: 'mo1', status: 'completed' });
      const n0 = secPush().filter((l) => l.data && l.data.alertType === 'money_out').length;
      await X.SA.afterMoneyOut(X.db, { orderNumber: '1' }, 0, true, nowIso());
      assert.equal(secPush().filter((l) => l.data && l.data.alertType === 'money_out').length, n0, 'בלי כסף שיצא – בלי התראה');
      await X.SA.afterMoneyOut(X.db, { orderNumber: '1' }, 25000, false, nowIso());
      assert.equal(secPush().filter((l) => l.data && l.data.alertType === 'money_out').length, n0 + 1);
    });

    it('מייל אבטחה מס\' 11 ביום: Push בלבד; ואותו סוג פעמיים בשעה: המייל השני – Push בלבד', async () => {
      const t0 = Date.parse('2026-11-05T05:00:00Z'); // 07:00 בישראל; 11 התראות, כל 61 דקות – עד 17:10 באותו יום
      const res = [];
      for (let i = 0; i < 11; i++) res.push(await X.SA.raiseSecurityAlert(X.db, 'app_check', {}, { at: new Date(t0 + i * 61 * 60000).toISOString() }));
      assert.deepEqual(res.map((r) => r.email.state), [...Array(10).fill('sent'), 'held']);
      assert.equal(res[10].email.reason, 'security-daily-cap');
      assert.ok(res.every((r) => r.push.sent === true), 'כל 11 – ב-Push');
      const day = (await X.db.doc('notifications/sys_mail_day_2026-11-05').get()).data();
      assert.deepEqual([day.securityEmails, day.securityHeld], [10, 1]);
      // אותו סוג בתוך שעה (יום אחר, כדי שהתקרה היומית לא תשפיע)
      const t1 = Date.parse('2026-11-07T06:00:00Z');
      const a = await X.SA.raiseSecurityAlert(X.db, 'staff_new_device', {}, { at: new Date(t1).toISOString() });
      const b = await X.SA.raiseSecurityAlert(X.db, 'staff_new_device', {}, { at: new Date(t1 + 30 * 60000).toISOString() });
      const c = await X.SA.raiseSecurityAlert(X.db, 'staff_change', {}, { at: new Date(t1 + 31 * 60000).toISOString() });
      const d = await X.SA.raiseSecurityAlert(X.db, 'staff_new_device', {}, { at: new Date(t1 + 61 * 60000).toISOString() });
      assert.deepEqual([a.email.state, b.email.state, b.email.reason, c.email.state, d.email.state], ['sent', 'held', 'security-same-type', 'sent', 'sent']);
      assert.ok([a, b, c, d].every((r) => r.push.sent));
    });
  });

  // ---------------- 6.3: התראות תפעול (Push בלבד) ----------------
  describe('פרק 6.3 – התראות תפעול למנהל ב-Push', () => {
    before(async () => { await seed(env); });

    it('התראה למנהל מתוך מעבר (pickup_overdue בטרנזקציה): Push אחד דרך processMailQueue, גם אחרי שתי ריצות; בלי מייל', async () => {
      await mkOrder(X.db, { id: 'op1', status: 'ready' });
      const ref = X.db.doc('orders/op1');
      await X.db.runTransaction(async (tx) => { const s = await tx.get(ref); X.OF.notifyOrderEvent(Object.assign({ id: 'op1' }, s.data()), 'pickup_overdue', { tx, db: X.db, at: nowIso() }); });
      const n = (await X.db.collection('notifications').where('orderId', '==', 'op1').get()).docs.map((d) => d.data());
      assert.deepEqual(n.map((x) => [x.channel, x.to, x.pushState]), [['site', 'manager', 'queued']]);
      const num = (await ref.get()).get('orderNumber');
      const r1 = await X.N.processMailQueue();
      const r2 = await X.N.processMailQueue();
      assert.deepEqual([r1.pushes, r2.pushes], [1, 0]);
      const p = lines(PUSH_LOG).filter((l) => l.kind === 'pickup_overdue' && l.body.includes(num));
      assert.equal(p.length, 1);
      assert.deepEqual([p[0].audience, p[0].body], ['manager', `הזמנה #${num} לא נאספה בזמן`]);
      assert.equal(mailsTo((await ref.get()).get('contact').email).length, 0, 'התראת תפעול – בלי מייל');
    });

    it('התראה למנהל בלי טרנזקציה (invoice_failed): Push מיד', async () => {
      await mkOrder(X.db, { id: 'op2', status: 'awaiting_packing' });
      const o = Object.assign({ id: 'op2' }, (await X.db.doc('orders/op2').get()).data());
      await X.OF.notifyOrderEvent(o, 'invoice_failed', { db: X.db });
      const n = (await X.db.collection('notifications').where('orderId', '==', 'op2').get()).docs.map((d) => d.data());
      assert.deepEqual(n.map((x) => [x.kind, x.pushState]), [['invoice_failed', 'sent']]);
      assert.equal(lines(PUSH_LOG).filter((l) => l.kind === 'invoice_failed' && l.body.includes(o.orderNumber)).length, 1);
    });

    it('הזמנה שלא נבדקה 24 שעות (stock.alertAfterHours): Push אחד למנהל, גם אחרי שתי ריצות של scheduledAlerts; 23 שעות – עוד לא', async () => {
      const t = Date.now();
      await mkOrder(X.db, { id: 'op3', status: 'received', extra: { receivedAt: new Date(t - 23 * 3600000).toISOString() } });
      let r = await X.CO.runScheduledAlerts(t);
      assert.equal(r.notify.stockOverdue, 0, 'אחרי 23 שעות – עוד לא');
      r = await X.CO.runScheduledAlerts(t + 2 * 3600000);
      assert.equal(r.notify.stockOverdue, 1);
      r = await X.CO.runScheduledAlerts(t + 3 * 3600000);
      assert.equal(r.notify.stockOverdue, 0, 'פעם אחת בלבד');
      const num = (await X.db.doc('orders/op3').get()).get('orderNumber');
      assert.equal(lines(PUSH_LOG).filter((l) => l.kind === 'stock_check_overdue' && l.body === `הזמנה #${num} עוד לא נבדקה`).length, 1);
      // הזמנה שכבר נקלטה – לא מתריעים
      await mkOrder(X.db, { id: 'op4', status: 'stock_check', extra: { receivedAt: new Date(t - 48 * 3600000).toISOString() } });
      r = await X.CO.runScheduledAlerts(t + 4 * 3600000);
      assert.equal(r.notify.stockOverdue, 0);
    });

    it('processMailQueue בודק שהפריט עדיין queued: פריט שסומן בינתיים – לא נשלח; שתי ריצות במקביל – כל מייל נשלח פעם אחת', async () => {
      const at = nowIso();
      const mk = async (to) => { const ref = X.db.collection('notifications').doc(); await ref.set({ channel: 'email', kind: 'payment_link', essential: true, to, customerUid: null, orderId: null, state: 'queued', sendAfter: at, attempts: 0, createdAt: at, subject: 's', text: 't' }); return ref; };
      const a = await mk('race-a@example.invalid');
      await a.update({ state: 'sent' }); // "נשלח בריצה אחרת"
      const list = [];
      for (let i = 0; i < 6; i++) list.push(await mk(`race-${i}@example.invalid`));
      const [r1, r2] = await Promise.all([X.N.processMailQueue(), X.N.processMailQueue()]);
      assert.equal(r1.sent + r2.sent, 6, JSON.stringify([r1, r2]));
      assert.equal(mailsTo('race-a@example.invalid').length, 0);
      for (let i = 0; i < 6; i++) assert.equal(mailsTo(`race-${i}@example.invalid`).length, 1, String(i));
    });
  });

  // ---------------- פרטיות: אף טוקן או קישור אישי לא נשמר בתור (סבב 2) ----------------
  describe('פרטיות – מסמכי התור בלי טוקן; קישור תשלום נבנה מחדש בשליחה', () => {
    before(async () => { await seed(env); });
    const TOKEN_RE = /[?&](r|t)=[A-Za-z0-9_-]{16,}/;

    it('קישור תשלום שנכנס לתור: במסד אין טוקן; למחרת נוצר קישור חדש, והקודם מפסיק לעבוד (קישור אחד פעיל)', async () => {
      const S = require('../functions/lib/sessions');
      const t = Date.parse('2026-11-09T08:00:00Z');
      const at = new Date(t).toISOString();
      const day = X.N.ilDate(t);
      await X.db.doc('notifications/sys_mail_day_' + day).set({ sys: 'mail_day', date: day, sent: 100, essentialSent: 100 });
      // q1: ממתינה לתשלום מחדש (2.2). q2: הזמנה שהצוות פתח וממתינה לתשלום (שלב 1). q3: שולמה בינתיים. q4: בלי orderId
      const old = { q1: S.newToken(), q2: S.newToken(), q3: S.newToken(), q4: S.newToken() };
      await mkOrder(X.db, { id: 'q1', status: 'stock_check', extra: { hold: 'payment_retry', paymentRetry: { tokenHash: S.hashToken(old.q1), deadline: '2026-11-11T08:00:00.000Z', sentCount: 1 } } });
      await X.db.doc('orders/q1/order_pricing/main').update({ paymentRetryAmount: 120 });
      await mkOrder(X.db, { id: 'q2', status: 'pending_payment', source: 'staff', extra: { accessTokenHash: S.hashToken(old.q2) } });
      await mkOrder(X.db, { id: 'q3', status: 'stock_check', extra: { hold: 'payment_retry', paymentRetry: { tokenHash: S.hashToken(old.q3) } } });
      const res = {};
      for (const id of ['q1', 'q2', 'q3']) {
        const to = (await X.db.doc('orders/' + id).get()).get('contact').email;
        const p = id === 'q2' ? 't' : 'r';
        res[id] = await X.M.sendMail({ to, kind: 'payment_link', orderId: id, subject: 'קישור לתשלום', text: `לתשלום: http://127.0.0.1/x?o=${id}&${p}=${old[id]}` }, { db: X.db, at });
        assert.equal(res[id].state, 'queued', id);
      }
      res.q4 = await X.M.sendMail({ to: 'q4.notify@example.invalid', kind: 'payment_link', subject: 'קישור', text: `לתשלום: http://127.0.0.1/x?r=${old.q4}` }, { db: X.db, at });
      assert.deepEqual([res.q4.state, res.q4.reason], ['failed', 'daily-limit-no-queue'], 'בלי orderId אי אפשר לבנות מחדש – לא לתור');
      // הסריקה: אף מסמך ב-notifications לא מכיל טוקן או קישור אישי (תנאי קיום: יש 3 מסמכים בתור)
      const all = (await X.db.collection('notifications').get()).docs.map((d) => [d.id, d.data()]);
      assert.equal(all.filter(([, d]) => d.channel === 'email' && d.state === 'queued').length, 3);
      for (const [id, d] of all) {
        const j = JSON.stringify(d);
        assert.ok(!TOKEN_RE.test(j), `notifications/${id}: נמצא קישור עם טוקן`);
        for (const v of Object.values(old)) assert.ok(!j.includes(v), `notifications/${id}: נמצא טוקן`);
      }
      // q3 שולמה בינתיים
      await X.db.doc('orders/q3').update({ hold: null });
      const r = await X.N.processMailQueue(X.N.nextIlMidnight(t) + 60000);
      assert.deepEqual([r.sent, r.failed], [2, 1], JSON.stringify(r));
      for (const [id, p, field] of [['q1', 'r', 'paymentRetry.tokenHash'], ['q2', 't', 'accessTokenHash']]) {
        const o = await X.db.doc('orders/' + id).get();
        const log = mailsTo(o.get('contact').email);
        assert.equal(log.length, 1, id);
        const m = new RegExp(`[?&]${p}=([A-Za-z0-9_-]+)`).exec(log[0].text);
        assert.ok(m && m[1] !== old[id], `${id}: קישור חדש`);
        assert.equal(o.get(field), S.hashToken(m[1]), `${id}: רק הקישור החדש פעיל`);
        assert.notEqual(o.get(field), S.hashToken(old[id]), `${id}: הקישור הישן כבר לא פעיל`);
        const d = (await X.db.doc('notifications/' + res[id].notificationId).get()).data();
        assert.deepEqual([d.state, d.text], ['sent', undefined]);
        assert.ok(!TOKEN_RE.test(JSON.stringify(d)), id);
      }
      const d3 = (await X.db.doc('notifications/' + res.q3.notificationId).get()).data();
      assert.deepEqual([d3.state, d3.reason], ['failed', 'stale-link']);
      assert.equal(mailsTo((await X.db.doc('orders/q3').get()).get('contact').email).length, 0, 'שולמה – לא נשלח קישור');
      assert.equal((await X.db.doc('orders/q3').get()).get('paymentRetry.tokenHash'), S.hashToken(old.q3), 'ולא נוצר לה קישור');
    });

    it('מייל ישיר בלי קישור (למשל "קיבלנו") נשמר בתור עם הטקסט, ומייל מתבנית – בלי טקסט (נבנה בשליחה)', async () => {
      const t = Date.parse('2026-11-10T08:00:00Z');
      const day = X.N.ilDate(t);
      await X.db.doc('notifications/sys_mail_day_' + day).set({ sys: 'mail_day', date: day, sent: 100, essentialSent: 100 });
      const a = await X.M.sendMail({ to: 'safe.notify@example.invalid', kind: 'order_received', subject: 'קיבלנו', text: 'קיבלנו את ההזמנה 1.' }, { db: X.db, at: new Date(t).toISOString() });
      assert.equal(a.state, 'queued');
      assert.equal((await X.db.doc('notifications/' + a.notificationId).get()).get('text'), 'קיבלנו את ההזמנה 1.');
      assert.equal(X.N.canQueue({ kind: 'wholesale_set_password' }), false);
      assert.equal(X.N.canQueue({ kind: 'some_new_kind' }), false, 'סוג חדש בלי טקסט בטוח – לא לתור (ברירת מחדל בטוחה)');
      assert.equal(X.N.canQueue({ kind: 'status_awaiting_packing', template: 'status_awaiting_packing' }), true);
    });
  });

  // ---------------- פרטיות: סריקת כל יומן ה-Push ----------------
  describe('פרטיות – יומן ה-Push', () => {
    it('אין שם, כתובת, טלפון או מייל של לקוח באף הודעת Push (כל היומן)', () => {
      const all = lines(PUSH_LOG);
      assert.ok(all.length >= 30, 'יש מה לסרוק: ' + all.length);
      const kinds = new Set(all.map((l) => l.kind));
      for (const k of ['new_order', 'security_alert', 'mail_overload', 'mail_queue', 'pickup_overdue', 'invoice_failed', 'stock_check_overdue']) assert.ok(kinds.has(k), 'נסרק גם ' + k);
      assert.ok(PERSONAL.length >= 20, 'תנאי קיום: יש פרטים אישיים במסד הבדיקה');
      const raw = fs.readFileSync(PUSH_LOG, 'utf8');
      for (const v of PERSONAL) assert.ok(!raw.includes(v), 'נמצא ביומן ה-Push: ' + v);
      for (const l of all) {
        const t = [l.title, l.body, JSON.stringify(l.data || {})].join(' ');
        assert.ok(!/@/.test(t), 'מייל ב-Push: ' + t);
        assert.ok(!/(?:^|\D)0(?:5\d|[2-489])-?\d{7}(?!\d)/.test(t), 'טלפון ב-Push: ' + t);
        assert.equal(l.tokens === undefined || Number.isInteger(l.tokens), true, 'ביומן – רק מספר הטלפונים, לא המזהים עצמם');
      }
      console.log(`# שלב 2.5: נסרקו ${all.length} הודעות Push (${[...kinds].sort().join(', ')}) מול ${PERSONAL.length} ערכים אישיים – 0 נמצאו`);
    });
  });
});
