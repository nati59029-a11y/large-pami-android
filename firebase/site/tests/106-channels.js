'use strict';
// שלב 5.5: ערוצי SMS ו-וואטסאפ – תשתית כבויה (ב17). אין ספק מחובר ואין שום פנייה ברשת.
// מתג כבוי ← כלום. מתג דלוק + בלי ספק ← 'held' עם סיבה. ספק log ← שורה ביומן מקומי בלבד.
// כל בדיקה של "לא נשלח" מוודאת קודם שהנתון קיים ושהמצב המותר כן עובד (תנאי קיום).

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const H = require('./helpers');

const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${name}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  return { status: json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), result: json && json.result, message: json && json.error && json.error.message, raw: text };
}

const FUNCS = path.join(H.ROOT, 'functions');
const PHONE = '050-7123456';
const KEYS = ['SMS_PROVIDER', 'WHATSAPP_PROVIDER', 'GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT', 'SITE_ENV'];

describe('שלב 5.5 – SMS ו-וואטסאפ (תשתית כבויה)', () => {
  let env; let db; let N; let M; let saved;
  const outside = []; // כל פנייה החוצה (fetch / http / https / חיבור לכתובת שאינה מקומית) בזמן הקריאות לערוצים
  let watching = false;
  const restore = [];
  const logFile = (ch) => N.channelLogFile(ch);
  const logLines = (ch) => (fs.existsSync(logFile(ch)) ? fs.readFileSync(logFile(ch), 'utf8').trim().split('\n').filter(Boolean).length : 0);
  const mailLog = () => (fs.existsSync(M.LOG_FILE) ? fs.readFileSync(M.LOG_FILE, 'utf8').length : 0);
  const chDocs = async (ch) => (await db.collection('notifications').where('channel', '==', ch).get()).docs.map((d) => d.data());
  const setFlags = (f) => db.doc('settings/manager').set({ channels: f }, { merge: true });
  const msg = (channel, extra) => Object.assign({ channel, to: PHONE, kind: 'order_received', text: 'טקסט הבדיקה 1234', isDemo: true }, extra || {});
  const isLocal = (h) => !h || /^(127\.|localhost|::1|\[::1\]|0\.0\.0\.0)/.test(String(h));

  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
    if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
    saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
    delete process.env.SMS_PROVIDER; delete process.env.WHATSAPP_PROVIDER;
    require('../functions/index.js');
    const A = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
    if (!A.getApps().length) A.initializeApp();
    db = require(require.resolve('firebase-admin/firestore', { paths: [FUNCS] })).getFirestore();
    N = require('../functions/lib/notify'); M = require('../functions/lib/mail');
    await H.seed(env);
    await db.doc('settings/manager').set({ isDemo: true, limits: { loginLinkDailyCap: 20, paymentAttemptsPerHour: 50 } });
    // מדידת פניות החוצה. fetch / http / https – כל קריאה נספרת; חיבור TCP – רק לכתובת שאינה מקומית
    const f0 = globalThis.fetch; globalThis.fetch = function (...a) { if (watching) outside.push('fetch ' + String(a[0] && a[0].url || a[0])); return f0.apply(this, a); };
    restore.push(() => { globalThis.fetch = f0; });
    for (const [mod, name] of [[http, 'http'], [https, 'https']]) for (const fn of ['request', 'get']) {
      const o = mod[fn]; mod[fn] = function (...a) { if (watching) outside.push(`${name}.${fn}`); return o.apply(this, a); };
      restore.push(() => { mod[fn] = o; });
    }
    const c0 = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function (...a) {
      const o = a[0]; const host = o && typeof o === 'object' ? o.host : (typeof a[1] === 'string' ? a[1] : undefined);
      if (watching && !isLocal(host)) outside.push('tcp ' + host);
      return c0.apply(this, a);
    };
    restore.push(() => { net.Socket.prototype.connect = c0; });
  });
  after(async () => {
    restore.forEach((r) => r());
    for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    delete process.env.SMS_PROVIDER; delete process.env.WHATSAPP_PROVIDER;
    for (const ch of ['sms', 'whatsapp']) fs.rmSync(logFile(ch), { force: true });
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  it('ספקים: ריק / none = אין ספק; log רק בסביבת בדיקה (לא ב-largpeami ולא ב-prod); כל ערך אחר = "ספק לא מחובר"', () => {
    const st = (ch, v, extra) => {
      const k = ch === 'sms' ? 'SMS_PROVIDER' : 'WHATSAPP_PROVIDER';
      const s0 = Object.fromEntries(KEYS.map((x) => [x, process.env[x]]));
      try {
        delete process.env.GOOGLE_CLOUD_PROJECT; delete process.env.SITE_ENV; process.env.GCLOUD_PROJECT = 'demo-largpeami';
        Object.assign(process.env, extra || {});
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
        return N.channelProviderState(ch);
      } finally { for (const x of KEYS) { if (s0[x] === undefined) delete process.env[x]; else process.env[x] = s0[x]; } delete process.env[k]; }
    };
    for (const ch of ['sms', 'whatsapp']) {
      assert.deepEqual([st(ch, undefined).ok, st(ch, undefined).reason], [false, 'no-provider']);
      assert.deepEqual([st(ch, 'none').ok, st(ch, 'none').provider, st(ch, 'none').reason], [false, 'none', 'no-provider']);
      assert.equal(st(ch, 'log').ok, true, 'תנאי קיום: log מותר בפרויקט דמה');
      assert.equal(st(ch, 'log', { GCLOUD_PROJECT: 'largpeami' }).reason, 'log-not-allowed-here');
      assert.equal(st(ch, 'log', { SITE_ENV: 'prod' }).reason, 'log-not-allowed-here');
      for (const v of ['twilio', 'mock', 'rules']) assert.equal(st(ch, v).reason, 'provider-not-connected', v);
    }
    assert.equal(N.channelProviderState('telegram').reason, 'bad-channel');
  });

  it('מתגי ההגדרות: כבויים כברירת מחדל; מנהל בלבד; ערך שאינו כן או לא נדחה; נשמר, ושאר ההגדרות לא נפגעות', async () => {
    const before0 = (await db.doc('settings/manager').get()).data();
    assert.ok(before0 && before0.limits, 'תנאי קיום: הגדרות המנהל של הדמו קיימות');
    assert.equal(before0.channels, undefined, 'ברירת מחדל: אין מתג דלוק');
    const vals = { 'channels.smsEnabled': true, 'channels.whatsappEnabled': true };
    for (const [uid, st] of [['u_emp', 'PERMISSION_DENIED'], ['c_priv', 'PERMISSION_DENIED'], [null, 'UNAUTHENTICATED']]) {
      const b = await call('updateSiteSettings', uid, { doc: 'manager', values: vals });
      assert.equal(b.status, st, b.raw);
    }
    for (const bad of ['maybe', 7, null, {}, []]) {
      const b = await call('updateSiteSettings', 'u_mgr', { doc: 'manager', values: { 'channels.smsEnabled': bad } });
      assert.equal(b.status, 'INVALID_ARGUMENT', JSON.stringify(bad) + ' ' + b.raw);
    }
    assert.equal((await db.doc('settings/manager').get()).get('channels'), undefined, 'שום דבר לא נשמר מבקשה שנדחתה');
    const ok = await call('updateSiteSettings', 'u_mgr', { doc: 'manager', values: vals });
    assert.equal(ok.status, 'OK', ok.raw);
    const after1 = (await db.doc('settings/manager').get()).data();
    assert.deepEqual(after1.channels, { smsEnabled: true, whatsappEnabled: true });
    assert.deepEqual(after1.limits, before0.limits, 'ההגדרות האחרות לא השתנו');
    const off = await call('updateSiteSettings', 'u_mgr', { doc: 'manager', values: { 'channels.smsEnabled': false, 'channels.whatsappEnabled': false } });
    assert.equal(off.status, 'OK', off.raw);
    assert.deepEqual((await db.doc('settings/manager').get()).get('channels'), { smsEnabled: false, whatsappEnabled: false });
  });

  it('מתג כבוי: שום דבר לא נכתב ושום הודעה לא יוצאת – גם כשיש ספק log (ובלי מתג בכלל)', async () => {
    await db.doc('settings/manager').update({ channels: require(require.resolve('firebase-admin/firestore', { paths: [FUNCS] })).FieldValue.delete() });
    for (const ch of ['sms', 'whatsapp']) fs.rmSync(logFile(ch), { force: true });
    const n0 = (await db.collection('notifications').get()).size;
    process.env.SMS_PROVIDER = 'log'; process.env.WHATSAPP_PROVIDER = 'log'; process.env.GCLOUD_PROJECT = 'demo-largpeami';
    watching = true;
    try {
      for (const ch of ['sms', 'whatsapp']) {
        const r = await N.requestChannelMessage(msg(ch));
        assert.deepEqual([r.sent, r.state, r.reason], [false, 'off', 'channel-off'], ch + ' בלי מתג');
      }
      await setFlags({ smsEnabled: false, whatsappEnabled: false });
      for (const ch of ['sms', 'whatsapp']) assert.equal((await N.requestChannelMessage(msg(ch))).state, 'off', ch + ' מתג false');
    } finally { watching = false; delete process.env.SMS_PROVIDER; delete process.env.WHATSAPP_PROVIDER; }
    assert.equal((await db.collection('notifications').get()).size, n0, 'לא נוצר מסמך');
    assert.deepEqual([logLines('sms'), logLines('whatsapp')], [0, 0], 'לא נכתב יומן');
    assert.deepEqual(outside, [], 'אין פניות החוצה');
  });

  it('מתג דלוק + ספק none (או בלי ספק): המצב held עם סיבה, שום הודעה לא יוצאת, ובמסמך אין טקסט ואין מספר מלא', async () => {
    await setFlags({ smsEnabled: true, whatsappEnabled: true });
    assert.equal((await db.doc('settings/manager').get()).get('channels.smsEnabled'), true, 'תנאי קיום: המתג דלוק');
    watching = true;
    try {
      for (const v of [undefined, 'none']) for (const ch of ['sms', 'whatsapp']) {
        const k = ch === 'sms' ? 'SMS_PROVIDER' : 'WHATSAPP_PROVIDER';
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
        const r = await N.requestChannelMessage(msg(ch, { orderId: 'o_ch_' + ch }));
        assert.deepEqual([r.sent, r.state, r.reason], [false, 'held', 'no-provider'], `${ch} ספק ${v}`);
        const d = (await db.doc('notifications/' + r.notificationId).get()).data();
        assert.deepEqual([d.channel, d.state, d.reason, d.provider, d.isDemo], [ch, 'held', 'no-provider', 'none', true]);
        const raw = JSON.stringify(d);
        assert.ok(!raw.includes('1234') && !raw.includes('7123456') && !raw.includes('טקסט הבדיקה'), 'אין טקסט ואין מספר מלא במסמך');
        assert.equal(d.to, '***3456');
        delete process.env[k];
      }
    } finally { watching = false; }
    assert.deepEqual([logLines('sms'), logLines('whatsapp')], [0, 0], 'לא נכתב יומן');
    assert.equal((await chDocs('sms')).length, 2); assert.equal((await chDocs('whatsapp')).length, 2);
    assert.deepEqual(outside, [], 'אין פניות החוצה');
  });

  it('ספק אמיתי שמוגדר בטעות: held עם "ספק לא מחובר"; מתג של ערוץ אחד לא מפעיל את השני', async () => {
    watching = true;
    try {
      for (const v of ['twilio', 'mock']) {
        process.env.SMS_PROVIDER = v; process.env.WHATSAPP_PROVIDER = v;
        for (const ch of ['sms', 'whatsapp']) {
          const r = await N.requestChannelMessage(msg(ch));
          assert.deepEqual([r.sent, r.state, r.reason], [false, 'held', 'provider-not-connected'], ch + ' ' + v);
        }
      }
      delete process.env.SMS_PROVIDER; delete process.env.WHATSAPP_PROVIDER;
      await setFlags({ smsEnabled: true, whatsappEnabled: false });
      assert.equal((await N.requestChannelMessage(msg('sms'))).state, 'held', 'תנאי קיום: ה-SMS דלוק');
      assert.equal((await N.requestChannelMessage(msg('whatsapp'))).state, 'off', 'וואטסאפ נשאר כבוי');
    } finally { watching = false; delete process.env.SMS_PROVIDER; delete process.env.WHATSAPP_PROVIDER; }
    assert.deepEqual([logLines('sms'), logLines('whatsapp')], [0, 0]);
    assert.deepEqual(outside, [], 'אין פניות החוצה');
  });

  it('מתג דלוק + ספק log: שורה ביומן המקומי של הערוץ בלבד (מסמך במצב logged), ובפרויקט largpeami הספק מסרב', async () => {
    await setFlags({ smsEnabled: true, whatsappEnabled: true });
    const mail0 = mailLog();
    watching = true;
    try {
      process.env.GCLOUD_PROJECT = 'demo-largpeami';
      for (const ch of ['sms', 'whatsapp']) {
        process.env[ch === 'sms' ? 'SMS_PROVIDER' : 'WHATSAPP_PROVIDER'] = 'log';
        const r = await N.requestChannelMessage(msg(ch));
        assert.deepEqual([r.sent, r.logged, r.state, r.provider], [false, true, 'logged', 'log'], ch);
        assert.equal(logLines(ch), 1, ch + ': שורה אחת ביומן');
        const line = JSON.parse(fs.readFileSync(logFile(ch), 'utf8').trim());
        assert.deepEqual([line.channel, line.provider, line.kind], [ch, 'log', 'order_received']);
        const d = (await db.doc('notifications/' + r.notificationId).get()).data();
        assert.deepEqual([d.state, d.provider, d.reason], ['logged', 'log', null]);
      }
      assert.equal(logLines('whatsapp'), 1);
      // largpeami: מסרב, ולא נכתבת שורה
      process.env.GCLOUD_PROJECT = 'largpeami';
      const r2 = await N.requestChannelMessage(msg('sms'));
      assert.deepEqual([r2.state, r2.reason], ['held', 'log-not-allowed-here']);
      assert.equal(logLines('sms'), 1, 'לא נוספה שורה');
    } finally { watching = false; process.env.GCLOUD_PROJECT = H.PROJECT_ID; delete process.env.SMS_PROVIDER; delete process.env.WHATSAPP_PROVIDER; }
    assert.equal(mailLog(), mail0, 'יומן המיילים לא השתנה');
    assert.deepEqual(outside, [], 'אין פניות החוצה');
  });

  it('קלט שגוי נדחה בלי לכתוב כלום', async () => {
    const n0 = (await db.collection('notifications').get()).size;
    for (const m of [msg('telegram'), msg('sms', { to: '' }), msg('sms', { kind: '' }), msg('sms', { to: 5 }), null]) {
      const r = await N.requestChannelMessage(m);
      assert.equal(r.state, 'failed', JSON.stringify(m));
    }
    assert.equal((await db.collection('notifications').get()).size, n0);
  });

  it('אין בקוד של הערוצים שום פנייה לרשת, והקישורים הקיימים של wa.me נשארו', () => {
    const src = fs.readFileSync(path.join(FUNCS, 'lib', 'notify.js'), 'utf8');
    const a = src.indexOf('// === שלב 5.5 – התחלה ==='); const b = src.indexOf('// === שלב 5.5 – סוף ===');
    assert.ok(a > 0 && b > a, 'תנאי קיום: הבלוק המסומן קיים');
    const block = src.slice(a, b);
    assert.ok(block.includes('requestChannelMessage'), 'תנאי קיום: זה הבלוק הנכון');
    for (const re of [/\bfetch\s*\(/, /require\(['"](node:)?(https?|net|tls|dns|http2)['"]\)/, /XMLHttpRequest/, /twilio|vonage|nexmo|infobip|messagebird|api\.whatsapp|graph\.facebook/i, /https?:\/\//]) {
      assert.ok(!re.test(block), 'נמצא בבלוק: ' + re);
    }
    const siteMain = fs.readFileSync(path.join(H.ROOT, 'tests', 'fixtures', 'site-src', 'main.js'), 'utf8');
    const siteAcc = fs.readFileSync(path.join(H.ROOT, 'tests', 'fixtures', 'site-src', 'views-account.js'), 'utf8');
    assert.ok(siteMain.includes('https://wa.me/972${wa.replace(/^0/, \'\')}'), 'wa.me בכותרת התחתונה');
    assert.equal((siteAcc.match(/https:\/\/wa\.me\/972\$\{digits\(sup\.whatsapp\)\.replace\(\/\^0\/, ''\)\}/g) || []).length, 2, 'wa.me באזור האישי (2)');
    assert.deepEqual(outside, [], 'אין פניות החוצה');
  });
});
