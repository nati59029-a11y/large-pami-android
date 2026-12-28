'use strict';
// רובוט כספית – צד השרת (functions/caspit-bot.js) מול האמולטור. חלק מ-test:multibiz:3. כל הנתונים מומצאים.
//   - אסימון: רק מנהל יוצר; נשמר רק גיבוב; פורמט שהתוסף מקבל (caspit-extension/src/lib/api.js). שגוי / בוטל / הוחלף / עסק אחר / עסק לא פעיל – נדחה.
//   - רק הפעולות שבחוזה; CORS רק לתוסף; גוף גדול מדי; מגבלת פניות / ריצות ביום; ניסיונות כושלים לכל IP.
//   - קטלוג ראשון → first-manual. אישור אוטומטי: האפליקציה מנצחת. מכירות: העלאה חוזרת לא מורידה פעמיים; "לא בטוח" לא עוצר.
//   - מנעול משותף עם הטלפון. export מעל המגבלה – סירוב לפני סימון pd / קוד חדש. דיווח ריצה → היום האחרון שנקלט (days ב-hello).
//   - cxBotWatch: התראות + פעם ביום לכל סוג + "לא סנכרן" רק אחרי 10:00. דוח היכרות – מנהל־על בלבד.
//   - "סנכרן עכשיו": רק מנהל, pending / running / no-dev, poll פטור מהמונה, hello לוקח בקשה פעם אחת, בלי הגבלה יומית.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-cb', B = 'biz-cc', OFF = 'biz-cd', NOORD = 'biz-ce';
const MGR = 'b_mgr', E1 = 'b_e1', SA = 'b_sa', MB = 'b_mb';
const FN = path.join(H.ROOT, 'functions');
const EXT = require('../../caspit-extension/src/lib/api.js');
let FX, BOT, TK, CC, adm, env;
async function call(name, uid, data) {
  FX = FX || require('../functions/index.js');
  try { return { status: 'OK', result: await FX[name].run({ auth: uid ? { uid, token: { uid } } : null, data: data || {}, rawRequest: { headers: {} } }) }; } catch (e) {
    return { status: (e && e.code) || 'ERR', reason: e && e.details && e.details.reason, text: String(e && e.message).slice(0, 300) };
  }
}
const ok = async (name, uid, data) => { const r = await call(name, uid, data); assert.equal(r.status, 'OK', name + ': ' + r.text); return r.result; };
const PUSH = [];
const send = async (tokens, msg) => { PUSH.push(msg); return tokens.map((t) => ({ token: t, ok: true })); };
// קריאה ל-cxBot (בתוך התהליך, כמו yemot-hook בבדיקות) – בקשה ותשובה מדומות
async function bot(tok, body, o) {
  const opt = o || {};
  const raw = Buffer.from(JSON.stringify(body || {}));
  const headers = Object.assign({ 'content-type': 'application/json', 'x-forwarded-for': opt.ip || '10.0.0.1', origin: 'chrome-extension://mianlmahikfdnffiipdfpojnfjhcipbp' }, tok ? { authorization: 'Bearer ' + tok } : {}, opt.headers || {});
  for (const k of Object.keys(headers)) if (headers[k] === null) delete headers[k];
  const req = { method: opt.method || 'POST', headers, body: body === undefined ? {} : body, rawBody: opt.raw || raw };
  const res = { code: 0, body: null, h: {}, headersSent: false, status(c) { this.code = c; return this; }, set(k, v) { this.h[k] = v; return this; }, json(b) { this.body = b; this.headersSent = true; return this; }, send(b) { this.body = b; this.headersSent = true; return this; } };
  await BOT.handle(req, res, Object.assign({ send }, opt.o || {}));
  return res;
}
const okb = async (tok, body, o) => { const r = await bot(tok, Object.assign({ ver: '0.1.0' }, body), o); assert.equal(r.code, 200, body.op + ': ' + JSON.stringify(r.body)); assert.equal(r.body.ok, true); return r.body; };
let n = 0;
const rid = (p) => (p || 'bt') + Date.now().toString(36) + (n++) + 'zzzz';
const HDR = ['קוד פריט', 'שם פריט', 'ברקוד', 'ספק', 'קטגוריה ראשית', 'קטגוריה משנית', 'מחיר עלות', 'מחיר לצרכן', 'פריט ללא מעמ'];
const cr = (c, nm, p, cost) => [c, nm, '', 'ללא ספק', '', '', cost || 0, p, 'לא'];
const SHDR = ['תאריך מכירה', 'שם פריט', 'מספר ברקוד', 'מספר עסקה', 'שם סניף', 'מספר סניף', 'משקל', 'הנחה', 'פדיון'];
const P = (biz, id) => adm().doc(`b/${biz}/prod/${id}`);
const q = async (id) => ((await P(A, id).get()).get('q') || {})._ || 0;
const dev = async (biz) => (await adm().doc(`b/${biz || A}/private/cxbot`).get()).data();
let TOK;
let today, yday;

before(async () => {
  env = await H.getEnv();
  process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || H.PROJECT_ID;
  FX = require('../functions/index.js');
  BOT = require('../functions/caspit-bot.js')._core;
  TK = require('../functions/lib/tk-time.js');
  CC = require('../functions/lib/caspit-core.js');
  adm = () => require(require.resolve('firebase-admin/firestore', { paths: [FN] })).getFirestore();
  today = BOT.ilDay(Date.now()); yday = BOT.addDays(today, -1);
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore(); const b = d.batch();
    const biz = (id, st, f) => b.set(d.doc('b/' + id), { name: 'עסק ' + id, status: st, dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: f, org: { v: 1, branches: [], banks: [], cards: [] } });
    biz(A, 'active', { orders: true, cxSales: true }); // cxSales – תוספת נפרדת מ-#140 (כבויה כברירת מחדל); בדיקות מכירות היום קוראות ל-cxSales
    biz(B, 'active', { orders: true }); biz(OFF, 'suspended', { orders: true }); biz(NOORD, 'active', { orders: false });
    for (const [bz, m] of [[A, MGR], [A, SA], [B, MB]]) {
      b.set(d.doc(`b/${bz}/admins/${m}`), { email: m + '@x.invalid' });
      b.set(d.doc(`b/${bz}/staff/${m}`), { name: m, role: 'manager', active: true });
      b.set(d.doc('users/' + m), { bizId: bz, role: 'admin', active: true, bizStatus: 'active', email: m + '@x.invalid', createdAt: 1 });
    }
    b.set(d.doc('superadmins/' + SA), { email: SA + '@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: E1, role: 'employee', active: true });
    b.set(d.doc('users/' + E1), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email: E1 + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/push_tokens/${MGR}`), { pushTokens: ['tokM'] });
    await b.commit();
  });
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('רובוט כספית – cxBotTok ו-cxBot', () => {
  it('cxBotTok: עובד ובלי התחברות נחסמים; מנהל מקבל אסימון בפורמט של התוסף, ובמסד רק גיבוב', async () => {
    assert.equal((await call('cxBotTok', E1, { op: 'new' })).reason, 'manager-only');
    assert.notEqual((await call('cxBotTok', null, { op: 'new' })).status, 'OK');
    assert.equal((await call('cxBotTok', MGR, { op: 'zz' })).reason, 'bad-op');
    const r = await ok('cxBotTok', MGR, { op: 'new' });
    assert.ok(EXT.TOKEN_RE.test(r.token), r.token);
    assert.ok(r.token.startsWith(A + '.'));
    TOK = r.token;
    const d = await dev();
    assert.equal(d.h, crypto.createHash('sha256').update(TOK).digest('hex'));
    assert.ok(!JSON.stringify(d).includes(TOK.split('.')[1]), 'האסימון עצמו לא נשמר');
    const i = await ok('cxBotTok', MGR, { op: 'info' });
    assert.equal(i.dev.id, r.id); assert.equal(i.newMax, 1); assert.equal(i.first, true); assert.deepEqual(i.runs, []);
    assert.equal(i.disc, undefined, 'דוח היכרות – רק למנהל־על');
  });

  it('אסימון שגוי / חסר / של עסק אחר → 401; CORS רק לתוסף; רק POST JSON; גוף גדול מדי → 413', async () => {
    assert.equal((await bot(null, { op: 'hello' })).code, 401);
    assert.equal((await bot(TOK.slice(0, -2) + 'AA', { op: 'hello' })).code, 401);
    assert.equal((await bot(B + '.' + TOK.split('.')[1], { op: 'hello' })).code, 401, 'אותו סוד עם עסק אחר');
    const r401 = await bot('zz', { op: 'hello' });
    assert.equal(r401.body.reason, 'auth'); assert.match(r401.body.msg, /[א-ת]/);
    assert.equal((await bot(TOK, { op: 'hello' }, { headers: { origin: 'https://evil.example' } })).code, 403);
    const pf = await bot(TOK, undefined, { method: 'OPTIONS' });
    assert.equal(pf.code, 204); assert.equal(pf.h['Access-Control-Allow-Origin'], BOT.EXT_ORIGIN);
    assert.equal((await bot(TOK, { op: 'hello' }, { method: 'GET' })).code, 405);
    assert.equal((await bot(TOK, { op: 'hello' }, { headers: { 'content-type': 'text/plain' } })).code, 415);
    assert.equal((await bot(TOK, { op: 'hello' }, { raw: Buffer.alloc(10 * 1024 * 1024 + 1) })).code, 413);
    const ok1 = await bot(TOK, { op: 'hello', mode: 'connect', ver: '0.1.0' }, { headers: { origin: null } });
    assert.equal(ok1.code, 200, 'בלי Origin (לא דפדפן) – מותר'); assert.equal(ok1.h['Access-Control-Allow-Origin'], undefined);
  });

  it('רק הפעולות שבחוזה; שדה לא מוכר נדחה; log מתעלמים', async () => {
    for (const op of ['cxSetCfg', 'cxFix', 'cxDnOk', 'cxBotTok', 'saveCust', 'setCfg', '__proto__', '']) {
      const r = await bot(TOK, { op, ver: '0.1.0' });
      assert.equal(r.code, 400, op); assert.equal(r.body.reason, 'bad-op', op);
    }
    assert.equal((await bot(TOK, { op: 'cfg', ver: '0.1.0', newMax: 50 })).body.reason, 'bad-field');
    const c = await okb(TOK, { op: 'cfg', log: 'whatever' });
    assert.deepEqual(c.schedule, { at: '03:00', tz: 'Asia/Jerusalem' });
    assert.equal((await bot(TOK, { op: 'cfg', ver: '0.0.1' })).body.reason, 'min-ver');
  });

  it('hello: ימים = אתמול (אין עדיין יום שנקלט), מגבלות (newMax=1), runId בפורמט של התוסף, יומן ריצה', async () => {
    const h = await okb(TOK, { op: 'hello', mode: 'sync', manual: true });
    assert.deepEqual(h.days, [yday]);
    assert.equal(h.lastSales, null);
    assert.deepEqual(h.limits, { price: 500, newMax: 1, updMax: 1 }); // 26.11.2026: "עדכון פריטים" פועל; סבב בדיקה 1 – מתחילים מ-1 בכל ריצה
    assert.equal(h.minVer, BOT.MIN_VER); assert.equal(h.enabled, true); assert.equal(h.biz.name, 'עסק ' + A);
    assert.match(h.runId, /^[A-Za-z0-9_-]{6,40}$/);
    const r = (await adm().doc(`b/${A}/cxBotRun/${h.runId}`).get()).data();
    assert.equal(r.st, 'run'); assert.equal(r.manual, true); assert.deepEqual(r.days, [yday]);
    assert.ok((await dev()).last > 0, 'heartbeat');
    assert.deepEqual(BOT.daysFor(BOT.addDays(today, -30), today).length, 14, 'לכל היותר 14 ימים');
    assert.deepEqual(BOT.daysFor(yday, today), []);
  });

  it('קטלוג ראשון – רק באפליקציה: preview בלי חישוב, apply → first-manual; שום מוצר לא נוצר', async () => {
    const g = CC.groupCat([HDR, cr('400001', 'כוס נייר', 10, 6), cr('400002', 'צלחת', 20, 12)]);
    const run = rid();
    await okb(TOK, { op: 'upload', run, log: 'x', part: 0, parts: 1, items: g.items });
    const pv = await okb(TOK, { op: 'preview', run, log: 'x' });
    assert.equal(pv.first, true); assert.equal(pv.cnt, null);
    const ap = await bot(TOK, { op: 'apply', run, ver: '0.1.0' });
    assert.equal(ap.code, 409); assert.equal(ap.body.reason, 'first-manual');
    assert.equal((await adm().collection(`b/${A}/prod`).get()).size, 0);
  });

  it('אחרי קטלוג ראשון בטלפון: אישור אוטומטי – האפליקציה מנצחת בהתנגשות מחיר', async () => {
    const g = CC.groupCat([HDR, cr('400001', 'כוס נייר', 10, 6), cr('400002', 'צלחת', 20, 12)]);
    const run = rid('ph');
    await ok('cxUpload', MGR, { run, part: 0, parts: 1, items: g.items });
    await ok('cxPreview', MGR, { run });
    assert.equal((await ok('cxApply', MGR, { run })).done, true);
    await P(A, 'cx400001').update({ price: 12 }); // שינוי באפליקציה
    const g2 = CC.groupCat([HDR, cr('400001', 'כוס נייר', 11, 6), cr('400002', 'צלחת', 21, 12)]);
    const r2 = rid();
    await okb(TOK, { op: 'upload', run: r2, part: 0, parts: 1, items: g2.items });
    const pv = await okb(TOK, { op: 'preview', run: r2 });
    assert.equal(pv.first, false); assert.ok(pv.cnt && pv.cnt.link === 2);
    const ap = await okb(TOK, { op: 'apply', run: r2 });
    assert.equal(ap.done, true);
    assert.equal((await P(A, 'cx400001').get()).get('price'), 12, 'קונפליקט – האפליקציה קובעת');
    assert.equal((await P(A, 'cx400002').get()).get('price'), 21, 'שינוי מכספית בלבד – נקלט');
    assert.equal((await okb(TOK, { op: 'apply', run: r2 })).dup, true, 'אישור חוזר לא מכפיל');
  });

  it('מנעול משותף: טלפון באמצע אישור → הרובוט מחכה (busy); הרובוט באמצע → הטלפון מקבל busy', async () => {
    const L = adm().doc(`b/${A}/private/cxbot.lock`);
    await L.set({ o: 'u:' + MGR, exp: Date.now() + 600e3, at: Date.now() });
    const r = await bot(TOK, { op: 'export', kind: 'price', max: 500, ver: '0.1.0' });
    assert.equal(r.code, 409); assert.equal(r.body.reason, 'busy');
    await L.set({ o: 'bot:' + (await dev()).id, exp: Date.now() + 600e3, at: Date.now() });
    const p = await call('cxExport', MGR, { kind: 'new' });
    assert.equal(p.reason, 'busy'); assert.match(p.text, /הרובוט/);
    await L.set({ o: 'bot:x', exp: Date.now() - 1, at: 1 }); // פג תוקף – מותר
    await ok('cxExport', MGR, { kind: 'new' });
    assert.equal((await L.get()).exists, false, 'הטלפון משחרר אחרי היצוא');
  });

  it('מכירות: העלאה חוזרת לא מורידה פעמיים; "לא בטוח" נקלט ומסומן בלי לעצור', async () => {
    const [y, m, d] = yday.split('-');
    const dmy = `${d}/${m}/${y}`;
    const rows = [SHDR, [dmy, 'כוס נייר', '400001', '8001', 'סניף א', '6200', '', '0.0', '24'], [dmy, 'צלחת', '400002', '8002', 'סניף א', '6200', '', '0.0', '13']];
    const lines = CC.parseSales(rows).lines;
    const q0 = await q('cx400001');
    const up = async () => {
      const run = rid('cs');
      await okb(TOK, { op: 'upload', run, kind: 'sales', day: yday, part: 0, parts: 1, lines });
      await okb(TOK, { op: 'preview', run });
      return okb(TOK, { op: 'apply', run });
    };
    const a1 = await up();
    assert.equal(a1.done, true);
    assert.equal(await q('cx400001'), q0 - 2, '24 ₪ / 12 ₪ = 2');
    assert.ok(a1.res.unsure >= 1, 'צלחת 13 ₪ מול 21 ₪ – לא בטוח, נקלט');
    const a2 = await up();
    assert.equal(a2.res.lines || 0, 0); assert.equal(await q('cx400001'), q0 - 2, 'אין הורדה כפולה');
    const bd = await bot(TOK, { op: 'upload', run: rid('cs'), kind: 'sales', day: today, part: 0, parts: 1, lines, ver: '0.1.0' });
    assert.equal(bd.body.reason, 'bad-day', 'היום (לא שלם) – לא');
    const mm = await bot(TOK, { op: 'upload', run: rid('cs'), kind: 'sales', day: BOT.addDays(yday, -1), part: 0, parts: 1, lines, ver: '0.1.0' });
    assert.equal(mm.body.reason, 'day-mismatch', 'שורות מיום אחר מהיום שנשלח – נדחות');
  });

  it('דיווח ריצה: היום האחרון שנקלט מתקדם רק לפי הימים שהשרת ביקש; המנעול משתחרר; hello הבא – בלי ימים', async () => {
    const h = await okb(TOK, { op: 'hello', mode: 'sync' });
    assert.deepEqual(h.days, [yday]);
    await adm().doc(`b/${A}/private/cxbot.lock`).set({ o: 'bot:' + (await dev()).id, exp: Date.now() + 600e3, at: 1 });
    await okb(TOK, { op: 'report', run: h.runId, kind: 'run', st: 'ok', steps: [{ s: 'hello', ok: true, at: 1, junk: 'x'.repeat(5000) }], info: { days: [yday], sales: { [yday]: { n: 2 } } } });
    const d = await dev();
    assert.equal(d.sd, yday); assert.equal(d.lr.st, 'ok'); assert.ok(d.lok);
    assert.equal((await adm().doc(`b/${A}/private/cxbot.lock`).get()).exists, false);
    const run = (await adm().doc(`b/${A}/cxBotRun/${h.runId}`).get()).data();
    assert.equal(run.st, 'ok'); assert.equal(run.steps[0].junk, undefined);
    assert.deepEqual((await okb(TOK, { op: 'hello', mode: 'sync' })).days, []);
    await okb(TOK, { op: 'importResult', run: h.runId, kind: 'price', n: 2, ok: true, text: 'נטענו 2 פריטים', hash: 'a'.repeat(64) });
    assert.equal((await adm().doc(`b/${A}/cxBotRun/${h.runId}`).get()).get('imp.price.n'), 2);
    // תוסף 0.1.4: השורה ב"טעינות קודמות" של כספית – נשמרת בריצה ובכרטיס (li)
    await okb(TOK, { op: 'importResult', run: h.runId, kind: 'new', n: 1, ok: false, text: 'מזהה 25522', hash: 'b'.repeat(64), id: 25522, status: 'בוצע', errors: 1, loaded: 0 });
    const im = (await adm().doc(`b/${A}/cxBotRun/${h.runId}`).get()).get('imp.new');
    assert.deepEqual([im.id, im.status, im.errors, im.loaded], [25522, 'בוצע', 1, 0]);
    assert.equal((await dev()).li.id, 25522);
    assert.equal((await bot(TOK, { op: 'importResult', run: h.runId, kind: 'new', n: 1, ok: true, id: 'x', ver: '0.1.0' })).body.reason, 'bad-import');
    const i = await ok('cxBotTok', MGR, { op: 'info' });
    assert.ok(i.runs.length >= 2); assert.equal(i.sd, yday);
    // info גדול: נשמרים רק ימים תקינים; דיווח פגום – המנעול משתחרר בכל זאת
    await okb(TOK, { op: 'report', run: h.runId, kind: 'run', st: 'ok', steps: [], info: { days: ['x'.repeat(9000), yday, 5], big: 'y'.repeat(9000) } });
    assert.deepEqual((await adm().doc(`b/${A}/cxBotRun/${h.runId}`).get()).get('info'), { days: [yday] });
    const L = adm().doc(`b/${A}/private/cxbot.lock`);
    await L.set({ o: 'bot:' + (await dev()).id, exp: Date.now() + 600e3, at: 1 });
    const br = await bot(TOK, { op: 'report', run: h.runId, kind: 'run', st: 'ok', zz: 1, ver: '0.1.0' });
    assert.equal(br.body.reason, 'bad-field');
    assert.equal((await L.get()).exists, false, 'המנעול שוחרר גם בדיווח שנדחה');
  });

  it('export מעל המגבלה – סירוב לפני סימון pd / קוד חדש; newMax מהאפליקציה', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const d = c.firestore();
      for (const id of ['app1', 'app2']) await d.doc(`b/${A}/prod/${id}`).set({ name: 'מוצר ' + id, price: 5, barcode: '', on: true, q: {}, at: 1 });
    });
    await P(A, 'cx400001').update({ price: 13 }); await P(A, 'cx400002').update({ price: 22 });
    const pdOf = async (c) => ((await adm().doc(`b/${A}/cxItem/${c}`).get()).get('pr') || {}).pd;
    const pd0 = [await pdOf('400001'), await pdOf('400002')]; // 400001: 12 מהקונפליקט (האפליקציה ניצחה – ממתין לכספית)
    const pr = await bot(TOK, { op: 'export', kind: 'price', max: 1, ver: '0.1.0' });
    assert.equal(pr.code, 409); assert.equal(pr.body.reason, 'limit');
    assert.deepEqual([await pdOf('400001'), await pdOf('400002')], pd0, 'לא סומן pd חדש');
    const nw = await bot(TOK, { op: 'export', kind: 'new', max: 50, ver: '0.1.0' });
    assert.equal(nw.body.reason, 'limit', 'newMax=1 ויש 2 מוצרים חדשים');
    assert.equal((await P(A, 'app1').get()).get('cx'), undefined, 'לא ניתן קוד חדש');
    assert.equal((await call('cxSetCfg', E1, { newMax: 5 })).reason, 'manager-only');
    assert.equal((await call('cxSetCfg', MGR, { newMax: 100001 })).reason, 'bad-newmax');
    // 24.11.2026 (בעל העסק): "ללא הגבלה" = 100000
    await ok('cxSetCfg', MGR, { newMax: 100000 });
    assert.equal((await okb(TOK, { op: 'hello', mode: 'connect' })).limits.newMax, 100000);
    assert.equal((await bot(TOK, { op: 'export', kind: 'price', max: 501, ver: '0.1.0' })).body.reason, 'bad-max', 'מחירים – עדיין עד 500');
    assert.equal((await bot(TOK, { op: 'export', kind: 'new', max: 100001, ver: '0.1.0' })).body.reason, 'bad-max');
    await ok('cxSetCfg', MGR, { newMax: 5 });
    assert.equal((await okb(TOK, { op: 'hello', mode: 'connect' })).limits.newMax, 5);
    const n2 = await okb(TOK, { op: 'export', kind: 'new', max: 100000 }); // תוסף 0.1.20 שולח עד 100000; השרת חותך לפי newMax (5)
    assert.equal(n2.n, 2); assert.match(n2.csv, /מוצר app1/);
    const p2 = await okb(TOK, { op: 'export', kind: 'price', max: 500 });
    assert.equal(p2.n, 2);
    assert.equal((await adm().doc(`b/${A}/cxItem/400001`).get()).get('pr.pd'), 13);
  });

  it('26.11 (תוסף 0.1.23): export upd לפי updMax; report kind:prod → p30 / pok ושחרור המנעול; info.prod ו-flags.back בדיווח ריצה; caps prod30; עד 60 קטלוגים ביום', async () => {
    const i0 = await ok('cxBotTok', MGR, { op: 'info' });
    assert.deepEqual([i0.updOff, i0.updMax], [null, 1], 'פועל כברירת מחדל, 1 בכל ריצה (מתג חירום: cxcfg.updOk=false)');
    assert.ok(BOT.CAPS.includes('upf') && (await okb(TOK, { op: 'poll', ver: '0.1.24' })).caps.includes('upf'), 'סבב בדיקה 1: cap upf');
    await P(A, 'cx400001').update({ name: 'כוס נייר גדולה' }); await P(A, 'cx400002').update({ name: 'צלחת גדולה' });
    const nmPd = async (c) => ((await adm().doc(`b/${A}/cxItem/${c}`).get()).get('nm') || {}).pd;
    // תוסף לפני 0.1.24 טוען upd בסוג "פריטים חדשים" (שלא מעדכן) – מקבל קובץ ריק, ושום דבר לא מסומן
    const old = await okb(TOK, { op: 'export', kind: 'upd', max: 100, ver: '0.1.23' });
    assert.deepEqual([old.n, old.csv], [0, '']); assert.equal(await nmPd('400001'), undefined);
    await ok('cxSetCfg', MGR, { updMax: 0 });
    const z = await okb(TOK, { op: 'export', kind: 'upd', max: 100, ver: '0.1.24' });
    assert.equal(z.n, 0, 'updMax 0 = כבוי, בלי limit'); assert.equal(await nmPd('400001'), undefined);
    await ok('cxSetCfg', MGR, { updMax: 1 });
    const l1 = await bot(TOK, { op: 'export', kind: 'upd', max: 100, ver: '0.1.24' });
    assert.equal(l1.body.reason, 'limit', 'updMax=1 ויש 2 עדכונים');
    assert.equal(await nmPd('400001'), undefined, 'לא סומן');
    assert.equal((await call('cxSetCfg', MGR, { updMax: -1 })).reason, 'bad-updmax');
    await ok('cxSetCfg', MGR, { updMax: 5 });
    const h0 = await okb(TOK, { op: 'hello', mode: 'connect' });
    assert.deepEqual([h0.limits.updMax, h0.limits.newMax], [5, 5], 'newMax לא נפגע');
    assert.equal((await bot(TOK, { op: 'export', kind: 'upd', max: 100001, ver: '0.1.0' })).body.reason, 'bad-max');
    const u = await okb(TOK, { op: 'export', kind: 'upd', max: 100000, ver: '0.1.24' });
    assert.equal(u.n, 2); assert.ok(u.csv.startsWith('\ufeff' + CC.HDR_UPD.join(',') + '\n400001,כוס נייר גדולה,,'), u.csv.slice(0, 400));
    assert.equal(await nmPd('400001'), 'כוס נייר גדולה');
    // סבב בדיקה 1: מונה הניסיונות עולה רק בדיווח טעינה של אותו קובץ (sha256) עם מזהה טעינה – לא בהפקה, לא בקובץ אחר, לא בלי מזהה
    const uqOf = async (c) => (await adm().doc(`b/${A}/cxItem/${c}`).get()).get('uq');
    const hu = crypto.createHash('sha256').update(Buffer.from(u.csv, 'utf8')).digest('hex');
    assert.equal(await uqOf('400001'), undefined, 'הפקה – לא נספר');
    await okb(TOK, { op: 'importResult', run: rid('ci'), kind: 'upd', n: 2, ok: true, text: 'x', hash: hu });
    await okb(TOK, { op: 'importResult', run: rid('ci'), kind: 'upd', n: 2, ok: true, text: 'x', hash: 'c'.repeat(64), id: 25600, status: 'בוצע', errors: 0, loaded: 2 });
    assert.equal(await uqOf('400001'), undefined, 'בלי מזהה טעינה / קובץ אחר – לא נספר');
    await okb(TOK, { op: 'importResult', run: rid('ci'), kind: 'upd', n: 2, ok: true, text: 'x', hash: hu, id: 25601, status: 'בוצע', errors: 0, loaded: 2 });
    assert.deepEqual([await uqOf('400001'), await uqOf('400002')], [1, 1], 'נטען – נספר פעם אחת');
    await okb(TOK, { op: 'importResult', run: rid('ci'), kind: 'upd', n: 2, ok: true, text: 'x', hash: hu, id: 25602, status: 'בוצע', errors: 0, loaded: 2 });
    assert.equal(await uqOf('400001'), 1, 'אותו קובץ שוב – לא נספר פעמיים');
    // "נסה שוב" (מנהל): פריט תקוע – המונה מתאפס ויוצא מרשימת "לא נקלט"
    await adm().doc(`b/${A}/cxItem/400002`).update({ uq: 3 });
    await okb(TOK, { op: 'export', kind: 'upd', max: 100000, ver: '0.1.24' });
    assert.deepEqual((await dev()).upStuck.l.map((d) => d.c), ['400002']);
    assert.equal((await call('cxBotTok', MGR, { op: 'retry', c: '../x' })).reason, 'bad-code');
    assert.ok((await ok('cxBotTok', MGR, { op: 'retry', c: '400002' })).ok);
    assert.equal(await uqOf('400002'), undefined);
    assert.deepEqual([(await dev()).upStuck.n, (await dev()).upStuck.l], [0, []]);
    const L = adm().doc(`b/${A}/private/cxbot.lock`);
    assert.ok((await L.get()).exists, 'export לקח את המנעול');
    assert.equal((await bot(TOK, { op: 'report', kind: 'prod', run: rid('cp'), st: 'maybe', ver: '0.1.0' })).body.reason, 'bad-report');
    // סבב בדיקה 1: ריצה לילית של המחשב באמצע – הדיווח של ריצת המוצרים לא משחרר את המנעול שלה; אחרי הדיווח הלילי – משוחרר
    const hN = await okb(TOK, { op: 'hello', mode: 'sync' });
    await okb(TOK, { op: 'export', kind: 'price', max: 500 });
    await okb(TOK, { op: 'report', kind: 'prod', run: rid('cp'), st: 'ok', n: { cat: 2, nw: 0, pr: 0, up: 2, bad: 'x' } });
    assert.ok((await L.get()).exists, 'ריצה לילית פעילה – המנעול נשאר');
    await okb(TOK, { op: 'report', run: hN.runId, kind: 'run', st: 'ok', steps: [], info: {} });
    assert.ok(!(await L.get()).exists, 'הריצה הלילית דיווחה – המנעול שוחרר');
    await okb(TOK, { op: 'export', kind: 'price', max: 500 });
    await okb(TOK, { op: 'report', kind: 'prod', run: rid('cp'), st: 'ok', n: { cat: 2, nw: 0, pr: 0, up: 2, bad: 'x' } });
    assert.ok(!(await L.get()).exists, 'בלי ריצה לילית פעילה – ריצת המוצרים משחררת');
    const d1 = await dev();
    assert.deepEqual([d1.p30.st, d1.p30.n], ['ok', { cat: 2, nw: 0, pr: 0, up: 2 }]); assert.ok(d1.pok > 0);
    await okb(TOK, { op: 'report', kind: 'prod', run: rid('cp'), st: 'fail', c: 'import-errors' });
    const info = await ok('cxBotTok', MGR, { op: 'info' });
    assert.deepEqual([info.p30.st, info.p30.c, info.pok, info.updMax], ['fail', 'import-errors', d1.pok, 5], 'כישלון לא מוחק את "מוצרים סונכרנו לאחרונה"');
    // דיווח ריצה לילית: המוצרים עברו, המכירות של הסניף השני נכשלו, והחזרה לסניף שהיה מוצג נכשלה (אזהרה)
    const h = await okb(TOK, { op: 'hello', mode: 'sync' });
    await okb(TOK, { op: 'report', run: h.runId, kind: 'run', st: 'fail', err: { code: 'branch-switch', msg: 'x', step: 'sales' }, steps: [], info: { prod: true, flags: { back: { code: 'branch-back', br: 'נחל לכיש', msg: 'לא חזר' } } } });
    const d2 = await dev();
    assert.ok(d2.pok >= d1.pok); assert.deepEqual([d2.bw.br, d2.bw.msg], ['נחל לכיש', 'לא חזר']); assert.equal(d2.lr.code, 'branch-switch');
    // 27.11.2026: "פירוט פקד הסניף" – brd מדיווח ריצה שנכשל (flags.br.brd) מגיע ל"הריצות האחרונות" מסונן: שדות לא צפויים / אירוע לא מוכר נזרקים
    const DG = { found: true, tag: 'div', sel: false, ms: true, act: false, open: true, cur: 'יהודה הנשיא', nOpt: 2, dlg: [{ kw: true, btns: ['אישור'], el: 'x' }], keys: ['l:store'], html: '<b>owner@x.co.il</b>' };
    const h3 = await okb(TOK, { op: 'hello', mode: 'sync' });
    await okb(TOK, { op: 'report', run: h3.runId, kind: 'run', st: 'fail', err: { code: 'branch-switch', msg: 'x', step: 'sales' }, steps: [], info: { days: [today], flags: { br: { code: 'branch-switch', msg: 'x', brd: { want: 'נחל לכיש', tries: [{ pre: DG, post: DG, ev: ['focus', 'click', 'evil'], shown: false, rel: 'zz', pw: '1' }] } }, hrs: { code: 'hours-format', msg: 'x', fmt: { n: 6 } } } } });
    // 15.12.2026: דיווח רגיל (עם days) נשמר במלואו – קודם ה-flags הוחלפו ב-{ code, msg } בכל ריצה
    const raw3 = (await adm().doc(`b/${A}/cxBotRun/${h3.runId}`).get()).data();
    assert.deepEqual(raw3.info.flags.hrs.fmt, { n: 6 }, 'fmt לא נמחק'); assert.equal(raw3.info.flags.br.brd.want, 'נחל לכיש');
    const rb = (await ok('cxBotTok', MGR, { op: 'info' })).runs.find((x) => x.id === h3.runId);
    assert.equal(rb.brd.length, 1);
    const b0 = rb.brd[0], t0 = b0.tries[0];
    assert.deepEqual([b0.src, b0.want, t0.shown, t0.rel, t0.ev], ['br', 'נחל לכיש', false, '', ['focus', 'click']]);
    assert.deepEqual(t0.pre, { found: true, tag: 'div', sel: false, ms: true, act: false, open: true, cur: 'יהודה הנשיא', nOpt: 2, dlg: [{ kw: true, btns: ['אישור'] }], keys: ['l:store'] });
    assert.equal(t0.after, null); assert.ok(!JSON.stringify(rb.brd).includes('owner@') && !('pw' in t0));
    assert.equal((await ok('cxBotTok', MGR, { op: 'info' })).runs.find((x) => x.id === h.runId).brd, null, 'בלי brd – null');
    // דיווח גדול מדי (מעל 8000): days + flags בקוד והודעה בלבד, ופירוט פקד הסניף הקטן נשמר
    const h4 = await okb(TOK, { op: 'hello', mode: 'sync' });
    await okb(TOK, { op: 'report', run: h4.runId, kind: 'run', st: 'fail', err: { code: 'branch-switch', msg: 'x', step: 'sales' }, steps: [], info: { days: [today], big: 'y'.repeat(9000), flags: { hrs: { code: 'hours-format', msg: 'm', fmt: { n: 6 } }, br: { code: 'branch-switch', msg: 'x', brd: { want: 'נחל לכיש', tries: [] } } } } });
    const raw4 = (await adm().doc(`b/${A}/cxBotRun/${h4.runId}`).get()).data();
    assert.equal(raw4.info.big, undefined); assert.deepEqual(raw4.info.days, [today]);
    assert.deepEqual(raw4.info.flags.hrs, { code: 'hours-format', msg: 'm' }); assert.equal(raw4.info.flags.br.brd.want, 'נחל לכיש');
    const h2 = await okb(TOK, { op: 'hello', mode: 'sync' });
    await okb(TOK, { op: 'report', run: h2.runId, kind: 'run', st: 'ok', steps: [], info: { prod: true, flags: {} } });
    assert.equal((await dev()).bw, null, 'ריצה תקינה מנקה את האזהרה');
    assert.ok((await okb(TOK, { op: 'poll', ver: '0.1.23' })).caps.includes('prod30'));
    // עד 60 קטלוגים ביום (נספר בחלק הראשון)
    const D = adm().doc(`b/${A}/private/cxbot`);
    await D.set({ cu: { d: today, n: 60 } }, { merge: true });
    const g = CC.groupCat([HDR, cr('400001', 'כוס נייר', 11, 6)]);
    const rr = await bot(TOK, { op: 'upload', run: rid(), part: 0, parts: 1, items: g.items, ver: '0.1.0' });
    assert.equal(rr.code, 429); assert.equal(rr.body.reason, 'rate');
    await D.set({ cu: { d: today, n: 0 } }, { merge: true });
    await okb(TOK, { op: 'upload', run: rid(), part: 0, parts: 1, items: g.items });
    assert.equal((await dev()).cu.n, 1);
  });
  it('אסימון שהוחלף / בוטל → 401; עסק מושהה / בלי הזמנות → 403', async () => {
    const r2 = await ok('cxBotTok', MGR, { op: 'new' });
    assert.equal((await bot(TOK, { op: 'cfg', ver: '0.1.0' })).code, 401, 'הקודם בוטל');
    assert.equal((await dev()).sd, yday, 'היום האחרון נשמר בהחלפה');
    await okb(r2.token, { op: 'cfg' });
    await ok('cxBotTok', MGR, { op: 'revoke' });
    assert.equal((await bot(r2.token, { op: 'cfg', ver: '0.1.0' })).code, 401);
    assert.equal((await ok('cxBotTok', MGR, { op: 'info' })).dev, null);
    TOK = (await ok('cxBotTok', MGR, { op: 'new' })).token;
    for (const bz of [OFF, NOORD]) {
      const t = bz + '.' + crypto.randomBytes(32).toString('base64url');
      await adm().doc(`b/${bz}/private/cxbot`).set({ h: crypto.createHash('sha256').update(t).digest('hex'), id: 'zz' });
      const r = await bot(t, { op: 'cfg', ver: '0.1.0' });
      assert.equal(r.code, 403, bz); assert.equal(r.body.reason, 'biz-off');
    }
  });

  it('מגבלות: 1500 פניות (26.11: היה 600) / 10 ריצות ביום לעסק; 30 ניסיונות כושלים ביום מאותה כתובת', async () => {
    const U = adm().doc(`b/${A}/private/cxbot.use`);
    const day = (await U.get()).get('day');
    await U.set({ day, n: 5, runs: 10 });
    assert.equal((await bot(TOK, { op: 'hello', mode: 'sync', ver: '0.1.0' })).code, 429, '11 ריצות');
    await okb(TOK, { op: 'hello', mode: 'connect' });
    await U.set({ day, n: 1500, runs: 0 });
    const r = await bot(TOK, { op: 'cfg', ver: '0.1.0' });
    assert.equal(r.code, 429); assert.equal(r.body.reason, 'rate');
    await U.set({ day, n: 0, runs: 0 });
    // התוקף מחליף את הערך השמאלי ב-X-Forwarded-For בכל בקשה; הערך הימני (שהתשתית מוסיפה) – אותו
    for (let i = 0; i < 30; i++) await bot('nope', { op: 'cfg' }, { ip: `1.2.3.${i}, 10.9.9.9` });
    const blocked = await bot('nope2', { op: 'cfg' }, { ip: '8.8.8.8, 10.9.9.9' });
    assert.equal(blocked.code, 429, 'זיוף הערך השמאלי לא עוקף את המגבלה');
    assert.equal(blocked.body.reason, 'rate');
    // אסימון תקין לא נחסם לעולם בגלל המונה – גם מאותה כתובת, וגם כשמישהו "מתחזה" לכתובת של החנות
    await okb(TOK, { op: 'cfg' }, { ip: '10.9.9.9' });
    await okb(TOK, { op: 'cfg' }, { ip: '6.6.6.6, 10.9.9.9' });
    assert.equal(BOT.clientIp({ headers: { 'x-forwarded-for': 'evil, 1.1.1.1 , 10.9.9.9' } }), '10.9.9.9');
    assert.equal(BOT.clientIp({ headers: {}, ip: '5.5.5.5' }), '5.5.5.5');
  });

  it('מוני הכישלונות: מספר מסמכים קבוע גם עם אלפי כתובות מזויפות', async () => {
    for (let i = 0; i < 300; i += 30) await Promise.all(Array.from({ length: 30 }, (_, k) => bot('zz', { op: 'cfg' }, { ip: `9.${i}.${k}.1` })));
    const ids = (await adm().collection('cxbot_fail').get()).docs.map((d) => d.id);
    assert.ok(ids.length <= BOT.FAIL_BUCKETS, String(ids.length));
    assert.ok(ids.every((x) => /^b\d{1,2}$/.test(x)), ids.join(','));
  });

  it('דוח היכרות: נשמר בחלקים; רק מנהל־על צופה ומוריד; גדול מ-1MB נדחה', async () => {
    const data = { pages: [{ p: '#/catalogs', x: 'א'.repeat(500000) }], ok: true };
    const r = await okb(TOK, { op: 'report', kind: 'disc', data });
    assert.equal((await call('cxBotDisc', MGR, {})).reason, 'not-superadmin');
    const l = await ok('cxBotDisc', SA, { bizId: A });
    assert.equal(l.list[0].id, r.id);
    const g = await ok('cxBotDisc', SA, { bizId: A, id: r.id });
    assert.deepEqual(JSON.parse(g.data), data);
    assert.equal((await ok('cxBotTok', SA, { bizId: A, op: 'info' })).disc[0].id, r.id);
    const big = await bot(TOK, { op: 'report', kind: 'disc', data: 'x'.repeat(1024 * 1024 + 10), ver: '0.1.0' });
    assert.equal(big.body.reason, 'too-big');
  });
});

describe('רובוט כספית – החוקים', () => {
  it('יומן הריצות, דוח ההיכרות, האסימון, המנעול והמונים – סגורים לקריאה ולכתיבה מהאפליקציה (גם למנהל)', async () => {
    const { assertFails } = require('@firebase/rules-unit-testing');
    const c = env.authenticatedContext(MGR, { email: MGR + '@example.invalid' }).firestore();
    for (const p of [`b/${A}/cxBotRun/x`, `b/${A}/cxBotDisc/x`, `b/${A}/private/cxbot`, `b/${A}/private/cxbot.lock`, `b/${A}/private/cxbot.use`, 'cxbot_fail/x']) {
      await assertFails(c.doc(p).get()); await assertFails(c.doc(p).set({ x: 1 }));
    }
    await assertFails(c.collection(`b/${A}/cxBotRun`).get());
  });
});

describe('רובוט כספית – חוזה מול הלקוח של התוסף (caspit-extension/src/lib/api.js)', () => {
  // fetch מדומה שמעביר את הבקשה של הלקוח האמיתי של התוסף ל-cxBot (בתוך התהליך) – אותו סיווג שגיאות שהתוסף מקבל בפועל
  const shim = async (url, init) => {
    const body = JSON.parse(init.body);
    const r = await bot(init.headers.Authorization.replace(/^Bearer /, ''), body, { headers: { 'content-type': init.headers['Content-Type'] } });
    return { status: r.code, ok: r.code >= 200 && r.code < 300, json: async () => r.body };
  };
  const cl = (tok) => EXT.client({ url: 'http://127.0.0.1:1/cxBot', token: tok, ver: '0.1.0', fetch: shim });
  const code = async (p) => { try { await p; return 'ok'; } catch (e) { return e.code; } };
  it('hello / cfg עובדים; אסימון שבוטל → auth; מנעול → busy (ניסיון חוזר); מעל המגבלה → limit', async () => {
    const h = await cl(TOK).call('hello', { mode: 'sync', manual: true });
    assert.ok(Array.isArray(h.days) && h.runId && h.schedule.at === '03:00');
    assert.ok((await cl(TOK).call('cfg', {})).limits);
    assert.equal(await code(cl(A + '.' + 'B'.repeat(43)).call('cfg', {})), 'auth');
    await adm().doc(`b/${A}/private/cxbot.lock`).set({ o: 'u:' + MGR, exp: Date.now() + 600e3, at: 1 });
    assert.equal(await code(cl(TOK).call('export', { kind: 'price', max: 500, log: h.runId })), 'busy');
    await adm().doc(`b/${A}/private/cxbot.lock`).delete();
    await ok('cxSetCfg', MGR, { newMax: 1 });
    assert.equal(await code(cl(TOK).call('export', { kind: 'new', max: 1, log: h.runId })), 'limit', '2 פריטים חדשים ממתינים, מגבלה 1');
    await cl(TOK).call('report', { run: h.runId, kind: 'run', st: 'fail', err: { code: 'limit', msg: 'x', step: 'exportNew' }, steps: [], info: { days: h.days, sales: {} } });
  });
  it('0.1.12: info.scr (תמונת מסך הייבוא) בדיווח ריצה שנכשל → נשמר, ובאפליקציה (info.runs[].scr) רק השדות הצפויים, מקוצרים', async () => {
    const h = await cl(TOK).call('hello', { mode: 'sync', manual: true });
    const scr = { v: 1, flow: 'importPrice', op: 'setFile', err: 'no-queue', qhead: 'none', heads: ['טעינות קודמות', 'x'.repeat(200)], wait: [{ tag: 'h4', t: 'קבצים ממתינים', vis: true, zz: 1 }],
      tables: [{ vis: true, rows: 3, th: ['שם', 'סוג קובץ'], cells: ['סודי'] }], btns: ['העלה קבצים והרץ טעינה'], files: [{ css: 'input#a', vis: false, multi: true, accept: '.csv', n: 1, val: true, lbl: 'בחר קובץ', up: [{ tag: 'div', t: 'בחר קובץ', len: 8 }, { tag: 'div', t: '', len: 900 }] }],
      dialogs: [{ tag: 'div', role: 'dialog', t: 'שים לב' }], evil: '<script>' };
    await cl(TOK).call('report', { run: h.runId, kind: 'run', st: 'fail', err: { code: 'selector-miss', msg: 'עדכון מחירים: ...', step: 'exportPrice' }, steps: [], info: { days: h.days, sales: {}, scr } });
    const r = (await ok('cxBotTok', MGR, { op: 'info' })).runs.find((x) => x.id === h.runId);
    assert.ok(r && r.scr, JSON.stringify(r));
    assert.deepEqual(Object.keys(r.scr).sort(), ['btns', 'dialogs', 'err', 'files', 'flow', 'heads', 'op', 'qhead', 'tables', 'wait']);
    assert.equal(r.scr.heads[1].length, 60);
    assert.deepEqual(r.scr.wait, [{ t: 'קבצים ממתינים', vis: true }]);
    assert.deepEqual(r.scr.tables, [{ rows: 3, vis: true, th: ['שם', 'סוג קובץ'] }]);
    assert.deepEqual(r.scr.files, [{ vis: false, multi: true, accept: '.csv', n: 1, val: true, lbl: 'בחר קובץ', up: ['בחר קובץ'] }]);
    assert.deepEqual(r.scr.dialogs, ['שים לב']);
    assert.ok(!JSON.stringify(r.scr).includes('סודי') && !JSON.stringify(r.scr).includes('script'));
    assert.equal(BOT.scrOut(null), null); assert.equal(BOT.scrOut([1]), null);
  });
});

describe('רובוט כספית – "סנכרן עכשיו" מהטלפון (cxBotTok op:now, poll, hello עם req)', () => {
  const U = () => adm().doc(`b/${A}/private/cxbot.use`);
  const runsOf = async (id) => (await adm().collection(`b/${A}/cxBotRun`).where('req', '==', id).get()).size;
  it('רק מנהל; בקשה נכתבת; בקשה שנייה בזמן המתנה → pending (בלי כתיבה); עסק בלי מחשב → no-dev', async () => {
    await adm().doc(`b/${A}/private/cxbot`).set({ req: null, lr: null }, { merge: true });
    assert.equal((await call('cxBotTok', E1, { op: 'now' })).reason, 'manager-only');
    assert.notEqual((await call('cxBotTok', null, { op: 'now' })).status, 'OK');
    assert.equal((await call('cxBotTok', MB, { op: 'now' })).reason, 'no-dev');
    const r = await ok('cxBotTok', MGR, { op: 'now' });
    assert.match(r.req.id, /^q[a-z0-9]{6,30}$/);
    const d = await dev();
    assert.equal(d.req.id, r.req.id); assert.equal(d.req.by, MGR); assert.equal(d.req.took, undefined);
    const r2 = await call('cxBotTok', MGR, { op: 'now' });
    assert.equal(r2.reason, 'pending'); assert.match(r2.text, /[א-ת]/);
    assert.equal((await dev()).req.id, r.req.id, 'הבקשה הקיימת לא נדרסה');
    const i = await ok('cxBotTok', MGR, { op: 'info' });
    assert.equal(i.req.id, r.req.id); assert.equal(i.nowVer, BOT.NOW_VER); assert.ok(i.now > 0);
  });

  it('poll: פטור מהמונה היומי (גם כשהמונה מלא); pl נכתב פעם ב-5 דקות; אסימון שגוי → 401 ונספר במונה ה-IP; שדה לא מוכר נדחה', async () => {
    const day = BOT.ilDay(Date.now());
    await U().set({ day, n: 0, runs: 0 });
    const want = (await dev()).req.id;
    const first = await okb(TOK, { op: 'poll', ver: '0.1.5' });
    assert.equal(first.want, true); assert.equal(first.id, want);
    const pl = (await dev()).pl;
    assert.ok(pl > 0); assert.equal((await dev()).ver, '0.1.5');
    for (let k = 0; k < 40; k += 10) await Promise.all(Array.from({ length: 10 }, () => okb(TOK, { op: 'poll', ver: '0.1.5' })));
    assert.equal((await U().get()).get('n'), 0, 'poll לא נספר');
    assert.equal((await dev()).pl, pl, 'pl לא נכתב שוב בתוך 5 דקות');
    await U().set({ day, n: 1500, runs: 0 });
    assert.equal((await bot(TOK, { op: 'cfg', ver: '0.1.5' })).code, 429, 'המונה מלא');
    await okb(TOK, { op: 'poll', ver: '0.1.5' }); // גם אז poll עובד
    await U().set({ day, n: 0, runs: 0 });
    assert.equal((await bot(TOK, { op: 'poll', ver: '0.1.5', x: 1 })).body.reason, 'bad-field');
    // אסימון שגוי: 401, והניסיון נספר במונה של ה-IP (הדלי של הכתובת)
    const ip = '203.0.113.77', bucket = parseInt(crypto.createHash('sha256').update('cxip:' + ip, 'utf8').digest('hex').slice(0, 8), 16) % BOT.FAIL_BUCKETS;
    await adm().doc('cxbot_fail/b' + bucket).set({ day, n: 0 });
    const bad = await bot(A + '.' + 'C'.repeat(43), { op: 'poll', ver: '0.1.5' }, { ip });
    assert.equal(bad.code, 401);
    assert.equal((await adm().doc('cxbot_fail/b' + bucket).get()).get('n'), 1);
  });

  it('hello עם req לוקח את הבקשה פעם אחת; hello שני → req-gone בלי ריצה; בזמן הריצה → running; אחרי הדיווח – בקשה חדשה מותרת', async () => {
    const id = (await dev()).req.id;
    assert.equal((await bot(TOK, { op: 'hello', mode: 'sync', ver: '0.1.5', req: '../x' })).body.reason, 'bad-req');
    const h = await okb(TOK, { op: 'hello', mode: 'sync', manual: true, req: id });
    let d = await dev();
    assert.ok(d.req.took > 0); assert.equal(d.req.run, h.runId);
    const run = (await adm().doc(`b/${A}/cxBotRun/${h.runId}`).get()).data();
    assert.equal(run.manual, true); assert.equal(run.req, id);
    const again = await bot(TOK, { op: 'hello', mode: 'sync', manual: true, ver: '0.1.5', req: id });
    assert.equal(again.code, 409); assert.equal(again.body.reason, 'req-gone');
    assert.equal(await runsOf(id), 1, 'ריצה אחת לבקשה');
    assert.equal((await okb(TOK, { op: 'poll', ver: '0.1.5' })).want, false, 'הבקשה נלקחה');
    assert.equal((await call('cxBotTok', MGR, { op: 'now' })).reason, 'running');
    await okb(TOK, { op: 'report', run: h.runId, kind: 'run', st: 'ok', steps: [], info: { days: h.days, sales: {} } });
    const r = await ok('cxBotTok', MGR, { op: 'now' });
    assert.notEqual(r.req.id, id);
    d = await dev();
    assert.equal(d.req.id, r.req.id);
    assert.ok(!d.req.took && !d.req.run && !d.req.wait, 'בקשה חדשה לא יורשת took/run/wait מהקודמת: ' + JSON.stringify(d.req));
    assert.equal((await okb(TOK, { op: 'poll', ver: '0.1.5' })).want, true, 'הבקשה השנייה פעילה ונלקחת');
    const i = await ok('cxBotTok', MGR, { op: 'info' });
    assert.equal(i.runs.find((x) => x.id === h.runId).req, true);
  });

  it('בלי הגבלה יומית: ריצה מבקשה בטלפון לא נספרת במגבלת 10 הריצות; בקשה שפגה (10 דקות) לא נלקחת ולא חוסמת בקשה חדשה', async () => {
    const day = BOT.ilDay(Date.now());
    await U().set({ day, n: 0, runs: 10 });
    assert.equal((await bot(TOK, { op: 'hello', mode: 'sync', ver: '0.1.5' })).code, 429, 'ריצה רגילה – מעל המגבלה');
    const id = (await dev()).req.id;
    const h = await okb(TOK, { op: 'hello', mode: 'sync', manual: true, req: id });
    assert.equal((await U().get()).get('runs'), 10, 'לא נספרה');
    await okb(TOK, { op: 'report', run: h.runId, kind: 'run', st: 'ok', steps: [], info: { days: h.days, sales: {} } });
    await U().set({ day, n: 0, runs: 0 });
    // בקשה ישנה (11 דקות) – poll לא מחזיר אותה, hello לא לוקח אותה, ובקשה חדשה מותרת
    const old = await ok('cxBotTok', MGR, { op: 'now' });
    await adm().doc(`b/${A}/private/cxbot`).set({ req: { id: old.req.id, at: Date.now() - BOT.REQ_MS - 60e3, by: MGR } }, { merge: true });
    assert.equal((await okb(TOK, { op: 'poll', ver: '0.1.5' })).want, false);
    assert.equal((await bot(TOK, { op: 'hello', mode: 'sync', ver: '0.1.5', req: old.req.id })).body.reason, 'req-gone');
    const nw = await ok('cxBotTok', MGR, { op: 'now' });
    assert.notEqual(nw.req.id, old.req.id);
    await adm().doc(`b/${A}/private/cxbot`).set({ req: null }, { merge: true });
  });

  it('במקביל: שתי בקשות "סנכרן עכשיו" → אחת נכתבת, השנייה pending; שני hello עם אותה בקשה → ריצה אחת בלבד', async () => {
    await adm().doc(`b/${A}/private/cxbot`).set({ req: null, lr: null }, { merge: true });
    const two = await Promise.all([call('cxBotTok', MGR, { op: 'now' }), call('cxBotTok', MGR, { op: 'now' })]);
    assert.equal(two.filter((r) => r.status === 'OK').length, 1, JSON.stringify(two));
    assert.equal(two.filter((r) => r.reason === 'pending').length, 1, JSON.stringify(two));
    const id = (await dev()).req.id;
    assert.equal(two.find((r) => r.status === 'OK').result.req.id, id);
    const day = BOT.ilDay(Date.now());
    await U().set({ day, n: 0, runs: 0 });
    const hs = await Promise.all([1, 2].map(() => bot(TOK, { op: 'hello', mode: 'sync', manual: true, ver: '0.1.5', req: id })));
    assert.equal(hs.filter((r) => r.code === 200).length, 1, JSON.stringify(hs.map((r) => r.body)));
    assert.equal(hs.filter((r) => r.body.reason === 'req-gone').length, 1);
    assert.equal(await runsOf(id), 1, 'ריצה אחת לבקשה');
    const h = hs.find((r) => r.code === 200).body;
    await okb(TOK, { op: 'report', run: h.runId, kind: 'run', st: 'ok', steps: [], info: { days: h.days, sales: {} } });
  });

  it('poll עם wait (ריצה שממתינה לניסיון חוזר) נרשם על הבקשה ומוצג ב-info; wait לא תקין נדחה', async () => {
    await adm().doc(`b/${A}/private/cxbot`).set({ req: null, lr: null }, { merge: true });
    const r = await ok('cxBotTok', MGR, { op: 'now' });
    const w = Date.now() + 240e3;
    assert.equal((await bot(TOK, { op: 'poll', ver: '0.1.5', wait: 'x' })).body.reason, 'bad-field');
    assert.equal((await okb(TOK, { op: 'poll', ver: '0.1.5', wait: w })).want, true);
    assert.equal((await dev()).req.wait, w);
    assert.equal((await dev()).req.id, r.req.id, 'שאר שדות הבקשה נשמרו');
    assert.equal((await ok('cxBotTok', MGR, { op: 'info' })).req.wait, w);
    await adm().doc(`b/${A}/private/cxbot`).set({ req: null }, { merge: true });
  });
});

describe('רובוט כספית – cxBotWatch', () => {
  const at = (day, hh) => { const [y, m, d] = day.split('-').map(Number); return TK.zoned(y, m - 1, d, hh, 5); };
  it('needs-login – התראה מיד בדיווח, פעם אחת ביום', async () => {
    PUSH.length = 0;
    const h = await okb(TOK, { op: 'hello', mode: 'sync' });
    await okb(TOK, { op: 'report', run: h.runId, kind: 'run', st: 'needs-login', err: { code: 'needs-login', msg: 'x', step: 'login' }, steps: [], info: {} });
    assert.equal(PUSH.length, 1); assert.equal(PUSH[0].k, 'cx'); assert.match(PUSH[0].body, /להתחבר מחדש לכספית/);
    await okb(TOK, { op: 'report', run: h.runId, kind: 'run', st: 'needs-login', err: { code: 'needs-login', msg: 'x', step: 'login' }, steps: [], info: {} });
    assert.equal(PUSH.length, 1, 'פעם ביום');
  });
  it('לפני 10:00 – רק תקלה (מסך השתנה); אחרי 10:00 – "לא סנכרן" (חזק יותר אחרי יומיים) ו-pd אחרי 2 קטלוגים; בלי כפילות באותו יום', async () => {
    const D = '2026-11-20';
    const t9 = at(D, 9), t11 = at(D, 11);
    await adm().doc(`b/${A}/private/cxbot.watch`).delete();
    await adm().doc(`b/${A}/private/cxbot`).set({ lr: { id: 'r1', at: t9 - 3600e3, st: 'fail', code: 'endpoint-changed', msg: '', step: 'catalog' }, sd: '2026-11-17' }, { merge: true });
    // pd: שני קטלוגים; פריט שיצא לפני הקטלוג הלפני-אחרון ועדיין ממתין
    await adm().doc(`b/${A}/cxcfg/main`).set({ cats: [t9 - 5 * 864e5, t9 - 2 * 864e5] }, { merge: true });
    await adm().doc(`b/${A}/cxItem/400001`).set({ xAt: t9 - 6 * 864e5, pr: { fb: 10, ab: 13, pd: 13 } }, { merge: true });
    PUSH.length = 0;
    let r = await BOT.runWatch({ now: t9, send });
    assert.deepEqual(r[A], ['selector-miss']);
    r = await BOT.runWatch({ now: t11, send });
    assert.deepEqual(r[A].sort(), ['nosync2', 'pd']);
    assert.match(PUSH.find((x) => x.id === 'nosync2').body, /יומיים/);
    assert.match(PUSH.find((x) => x.id === 'pd').body, /^\d+ שינויים/);
    r = await BOT.runWatch({ now: t11 + 3600e3, send });
    assert.deepEqual(r[A], [], 'פעם ביום');
    assert.equal(r[B], undefined, 'עסק בלי מחשב מחובר – לא נבדק');
    // טעינה לכספית עם שגויים – התראה
    await adm().doc(`b/${A}/private/cxbot`).set({ lr: { id: 'r4', at: t11 + 2 * 3600e3, st: 'fail', code: 'import-errors', msg: '', step: 'exportNew' } }, { merge: true });
    PUSH.length = 0;
    assert.deepEqual((await BOT.runWatch({ now: t11 + 2.5 * 3600e3, send }))[A], ['import-errors']);
    assert.match(PUSH[0].body, /שורות שגויות/);
    // התוסף עצר בדף שאינו המשרד האחורי (wrong-page) – התראה, פעם ביום
    await adm().doc(`b/${A}/private/cxbot`).set({ lr: { id: 'r3', at: t11 + 2 * 3600e3, st: 'fail', code: 'wrong-page', msg: '', step: 'exportNew' } }, { merge: true });
    PUSH.length = 0;
    assert.deepEqual((await BOT.runWatch({ now: t11 + 3 * 3600e3, send }))[A], ['wrong-page']);
    assert.match(PUSH[0].body, /התוסף הגיע לדף שאינו המשרד האחורי של כספית ועצר/);
    assert.deepEqual((await BOT.runWatch({ now: t11 + 4 * 3600e3, send }))[A], [], 'פעם ביום');
    // יום אחרי: סנכרן עד אתמול – אין "לא סנכרן"; היום האחרון שלשום → "לא סנכרן הלילה" (הרגיל)
    await adm().doc(`b/${A}/private/cxbot`).set({ sd: '2026-11-20', lr: null }, { merge: true });
    assert.deepEqual((await BOT.runWatch({ now: at('2026-11-21', 11), send }))[A].filter((k) => k.startsWith('nosync')), []);
    await adm().doc(`b/${A}/private/cxbot`).set({ sd: '2026-11-20' }, { merge: true });
    assert.deepEqual((await BOT.runWatch({ now: at('2026-11-22', 11), send }))[A].filter((k) => k.startsWith('nosync')), ['nosync']);
  });
  it('pd: פריטים חדשים שלא נשלחים בכוונה (וריאנט / ברקוד בקוד אחר / מוצר שנמחק) לא נספרים; מה שנשלח באמת – כן', async () => {
    const t11 = at('2026-12-23', 11), old = t11 - 6 * 864e5, D = (p) => adm().doc(`b/${A}/${p}`);
    const X = async () => (await adm().collection(`b/${A}/cxItem`).get()).docs;
    // מנקים שאריות: רק הפריטים של הבדיקה הזו ממתינים (ומחזירים בסוף)
    const keep = (await X()).filter((d) => d.get('nw') === true || d.get('xAt')).map((d) => [d.ref, d.data()]);
    for (const [r] of keep) await r.delete();
    const bc0 = await D('cxcfg/seenBc').get(), cats0 = (await D('cxcfg/main').get()).get('cats') || [];
    await D('cxcfg/main').set({ cats: [t11 - 2 * 864e5, t11 - 864e5, t11 - 3600e3] }, { merge: true });
    await D('cxcfg/seenBc').set({ s: '7290000009991\t501\n7290000009992\t970003' });
    const nw = (c, pid, o) => D('cxItem/' + c).set(Object.assign({ c, pid, st: 'link', nw: true, at: old, pr: { fb: null, ab: 5, pd: 5 }, co: { fb: null, ab: null, pd: null } }, o || {}));
    const pr = (id, bc) => D('prod/' + id).set({ name: id, price: 5, on: true, barcode: bc || '' });
    const run = async () => { await D('private/cxbot.watch').delete(); PUSH.length = 0; await BOT.runWatch({ now: t11, send }); const x = PUSH.find((z) => z.id === 'pd'); return x ? +x.body.match(/^\d+/)[0] : 0; };
    try {
      await pr('wv', '7290000009991'); await nw('970001', 'wv', { var: '501' });
      await pr('wd', '7290000009991'); await nw('970002', 'wd');
      await nw('970005', 'w-gone');
      assert.equal(await run(), 0, 'רק פריטים שלא נשלחים – אין התראה');
      await pr('ws', '7290000009992'); await nw('970003', 'ws'); // הברקוד בקוד שלו עצמו
      await pr('wr', '7290000009993'); await nw('970004', 'wr'); // נשלח וכספית לא קלטה
      await pr('wf', '7290000009991'); await nw('970006', 'wf', { from: '501' }); // קוד חדש שהמנהל בחר
      await D('cxItem/970007').set({ c: '970007', pid: 'wr', st: 'link', xAt: old, pr: { fb: 10, ab: 13, pd: 13 } }); // מחיר שנשלח
      assert.equal(await run(), 4, 'מה שנשלח וממתין – נספר');
    } finally {
      for (const c of [1, 2, 3, 4, 5, 6, 7]) await D('cxItem/97000' + c).delete();
      for (const p of ['wv', 'wd', 'ws', 'wr', 'wf']) await D('prod/' + p).delete();
      for (const [r, d] of keep) await r.set(d);
      await D('cxcfg/main').set({ cats: cats0 }, { merge: true });
      if (bc0.exists) await D('cxcfg/seenBc').set(bc0.data()); else await D('cxcfg/seenBc').delete();
    }
  });
  it('עדכון אוטומטי (0.1.7): upd ב-hello נשמר מסונן (לא תקין – מתעלמים); התראות: נכשל פעמיים / לא רץ 48 שעות / הורד ולא נטען; בלי upd – אין התראה', async () => {
    const ref = adm().doc(`b/${A}/private/cxbot`);
    await ref.set({ upd: null }, { merge: true });
    await okb(TOK, { op: 'hello', mode: 'connect', upd: 'x' });
    assert.equal((await ref.get()).get('upd'), null, 'upd לא תקין – מתעלמים, hello עובר');
    const fut = Date.now() + 864e5;
    await okb(TOK, { op: 'hello', mode: 'connect', upd: { at: fut, ok: false, ver: '0.1.7', err: 'bad <hash>', fails: 2, z: 1 } });
    const u = (await ref.get()).get('upd');
    assert.ok(u.at <= Date.now() && u.rx >= u.at, 'at לא בעתיד');
    assert.deepEqual({ ok: u.ok, ver: u.ver, err: u.err, fails: u.fails, z: u.z }, { ok: false, ver: '0.1.7', err: 'bad hash', fails: 2, z: undefined });
    const upd = () => (r) => r[A].filter((x) => x.startsWith('upd'));
    const day = (dd) => at(dd, 11);
    // נכשל ברצף → updfail (פעם ביום). 0.1.10 (בדיקה כל 10 דקות): 2 כישלונות לפני שעתיים – עוד לא (תקלת רשת קצרה); 6 ברצף – כן
    let t = day('2026-12-01');
    await ref.set({ sd: '2026-11-30', lr: null, last: t - 3600e3, ver: '0.1.7', upd: { at: t - 7200e3, ok: false, ver: '0.1.7', err: 'bad-hash', fails: 2, rx: t } }, { merge: true });
    PUSH.length = 0;
    assert.deepEqual(upd()(await BOT.runWatch({ now: t, send })), [], '2 כישלונות, האחרון לפני שעתיים');
    await ref.set({ upd: { at: t - 600e3, ok: false, ver: '0.1.7', err: 'bad-hash', fails: 6, rx: t } }, { merge: true });
    assert.deepEqual(upd()(await BOT.runWatch({ now: t, send })), ['updfail']);
    assert.match(PUSH.find((x) => x.id === 'updfail').body, /נכשל/);
    assert.deepEqual(upd()(await BOT.runWatch({ now: t + 3600e3, send })), [], 'פעם ביום');
    // בדיקה יומית ישנה: 2 כישלונות, האחרון לפני 7 שעות → updfail
    t = day('2026-12-07');
    await ref.set({ sd: '2026-12-06', upd: { at: t - 7 * 3600e3, ok: false, ver: '0.1.7', err: 'x', fails: 2, rx: t } }, { merge: true });
    assert.deepEqual(upd()(await BOT.runWatch({ now: t, send })), ['updfail']);
    // כישלון אחד – עוד לא
    t = day('2026-12-02');
    await ref.set({ sd: '2026-12-01', upd: { at: t - 7200e3, ok: false, ver: '0.1.7', err: 'x', fails: 1, rx: t } }, { merge: true });
    assert.deepEqual(upd()(await BOT.runWatch({ now: t, send })), []);
    // לא רץ 48 שעות, והמחשב פעיל → updstale; המחשב כבוי (לא נראה 24 שעות) → לא (יש "לא סנכרן")
    t = day('2026-12-03');
    await ref.set({ sd: '2026-12-02', last: t - 3600e3, upd: { at: t - 50 * 3600e3, ok: true, ver: '0.1.7', err: '', fails: 0, rx: t } }, { merge: true });
    assert.deepEqual(upd()(await BOT.runWatch({ now: t, send })), ['updstale']);
    t = day('2026-12-04');
    await ref.set({ sd: '2026-12-03', last: t - 30 * 3600e3, pl: null, upd: { at: t - 50 * 3600e3, ok: true, ver: '0.1.7', err: '', fails: 0, rx: t } }, { merge: true });
    assert.deepEqual(upd()(await BOT.runWatch({ now: t, send })), []);
    // הורד 0.1.8 אבל נטען 0.1.7 → updlag
    t = day('2026-12-05');
    await ref.set({ sd: '2026-12-04', last: t - 3600e3, ver: '0.1.7', upd: { at: t - 5 * 3600e3, ok: true, ver: '0.1.8', err: '', fails: 0, rx: t } }, { merge: true });
    PUSH.length = 0;
    assert.deepEqual(upd()(await BOT.runWatch({ now: t, send })), ['updlag']);
    assert.match(PUSH.find((x) => x.id === 'updlag').body, /Chrome/);
    // בלי upd (העדכון האוטומטי לא הותקן) – אין התראת עדכון
    t = day('2026-12-06');
    await ref.set({ sd: '2026-12-05', upd: null }, { merge: true });
    assert.deepEqual(upd()(await BOT.runWatch({ now: t, send })), []);
  });
});

describe('רובוט כספית – מכירות היום (חלקי) ו"עדכון המחשב" (תוסף 0.1.10)', () => {
  const at = (day, hm) => { const [y, m, d] = day.split('-').map(Number); const [H, M] = hm.split(':').map(Number); return TK.zoned(y, m - 1, d, H, M); };
  const DAY = '2026-11-25'; // יום רביעי. תאריך קבוע בעבר: בדיקה קודמת בקובץ מעלה מכירות "סופיות" ליום אתמול לפי השעון האמיתי, ויום שהוא אתמול/היום מתנגש בה (נכשל ב-3.12.2026 כשהיה 2.12)
  const dmyOf = (day) => day.split('-').reverse().join('/');
  const lines = (day, rows) => CC.parseSales([SHDR, ...rows.map((r) => [dmyOf(day), ...r])]).lines;
  const part = (b, now) => bot(TOK, Object.assign({ op: 'upload', ver: '0.1.10', run: rid('ct'), kind: 'sales', partial: true, part: 0, parts: 1 }, b), { o: { now } });
  const PD = (id) => adm().doc(`b/${A}/cxDayP/${id}`);

  it('upload חלקי: רק cxDayP עם pt (בלי מלאי, בלי cxDay, בלי sd); cxSales רק עם pt:true; העלאה נוספת מחליפה; שעה עתידית – מתוקנת', async () => {
    const t = at(DAY, '10:05');
    const L1 = lines(DAY, [['כוס נייר', '400001', '9101', 'סניף א', '6200', '', '0.0', '24'], ['צלחת', '400002', '9102', 'סניף ב', '7700', '', '0.0', '13'], ['פריט כללי', '1000', '9102', 'סניף ב', '7700', '', '0.0', '5']]);
    const q0 = await q('cx400001'), d0 = await dev();
    const r = await part({ day: DAY, hm: '10:05', lines: L1 }, t);
    assert.equal(r.code, 200, JSON.stringify(r.body)); assert.equal(r.body.partial, true); assert.equal(r.body.n, 3);
    assert.equal(await q('cx400001'), q0, 'המלאי לא השתנה');
    assert.equal((await adm().collection(`b/${A}/cxDay`).where('d', '==', DAY).get()).size, 0, 'בלי סיכום יומי "סופי"');
    assert.equal((await adm().collection(`b/${A}/cxTx`).where('d', '==', DAY).get()).size, 0, 'בלי עסקאות');
    const a = (await PD('6200_20261125').get()).data(), b = (await PD('7700_20261125').get()).data();
    assert.deepEqual(a.pt, { at: t, hm: '10:05' });
    assert.equal(a.gross, 24); assert.equal(a.ntx, 1); assert.equal(a.it['400001'].q, 2, '24 ₪ / 12 ₪ = 2');
    assert.equal(b.gross, 18); assert.equal(b.sp, 5); assert.equal(b.it['1000'].sp, true); assert.equal(b.un, 1, 'צלחת 13 ₪ מול 21 ₪ – לא בטוח');
    const d1 = await dev();
    assert.equal(d1.sd, d0.sd, 'היום האחרון שנקלט לא זז'); assert.deepEqual({ d: d1.tp.d, hm: d1.tp.hm, n: d1.tp.n }, { d: DAY, hm: '10:05', n: 3 });
    // cxSales: אפליקציה ישנה (בלי pt) – לא רואה; חדשה – רואה עם pt
    assert.equal((await ok('cxSales', MGR, { from: DAY, to: DAY })).days.length, 0);
    const s1 = await ok('cxSales', MGR, { from: DAY, to: DAY, pt: true });
    assert.equal(s1.days.length, 2); assert.ok(s1.days.every((x) => x.pt && x.pt.hm === '10:05'));
    assert.equal(CC.aggDays(CC.unpackDays(s1)).net, 42);
    assert.equal((await call('cxSales', MGR, { from: DAY, to: DAY, pt: 1 })).reason, 'bad-field');
    // שעה אחר כך: רק סניף א (26.11.2026: המעבר לסניף השני נכשל – סניף ב נשאר מההעלאה הקודמת, לא נמחק), סכום חדש
    const L2 = lines(DAY, [['כוס נייר', '400001', '9101', 'סניף א', '6200', '', '0.0', '24'], ['כוס נייר', '400001', '9103', 'סניף א', '6200', '', '0.0', '12']]);
    assert.equal((await part({ day: DAY, hm: '11:05', lines: L2 }, at(DAY, '11:05'))).code, 200);
    assert.equal((await PD('7700_20261125').get()).get('pt.hm'), '10:05', 'סניף שלא נשלח – נשאר כמו שהיה');
    const a2 = (await PD('6200_20261125').get()).data();
    assert.equal(a2.gross, 36); assert.equal(a2.ntx, 2); assert.equal(a2.pt.hm, '11:05'); assert.equal(a2.it['400001'].q, 3);
    // שעון מחשב שמקדים – "עד השעה" לא בעתיד
    assert.equal((await part({ day: DAY, hm: '12:30', lines: L2 }, at(DAY, '12:01'))).code, 200);
    assert.equal((await PD('6200_20261125').get()).get('pt.hm'), '12:01');
    // מגבלת קצב: העלאה חלקית אחת ל-20 דקות לעסק
    const rr = await part({ day: DAY, hm: '12:10', lines: L1 }, at(DAY, '12:10'));
    assert.equal(rr.code, 429); assert.equal(rr.body.reason, 'rate');
    assert.equal((await PD('6200_20261125').get()).get('pt.hm'), '12:01', 'לא נשמר');
    assert.equal((await part({ day: DAY, hm: '12:22', lines: L2 }, at(DAY, '12:22'))).code, 200, 'אחרי 20 דקות – מותר');
    // שני סניפים בהעלאות נפרדות – שניהם נשארים, וכל אחד מתעדכן רק בהעלאה שלו
    const L3 = lines(DAY, [['כוס נייר', '400001', '9201', 'סניף ב', '7700', '', '0.0', '30']]);
    assert.equal((await part({ day: DAY, hm: '13:05', lines: L3 }, at(DAY, '13:05'))).code, 200);
    const a3 = (await PD('6200_20261125').get()).data(), b3 = (await PD('7700_20261125').get()).data();
    assert.deepEqual([a3.pt.hm, a3.gross], ['12:22', 36], 'סניף א מההעלאה שלו');
    assert.deepEqual([b3.pt.hm, b3.gross, b3.ntx], ['13:05', 30, 1], 'סניף ב – רק מההעלאה החדשה');
    assert.equal((await ok('cxSales', MGR, { from: DAY, to: DAY, pt: true })).days.length, 2);
  });

  it('upload חלקי נדחה: לא היום, לפני 07:00, שישי מ-14:00 / שבת, כמה חלקים, שורות מיום אחר, שעה / שדה לא תקינים', async () => {
    const L = lines(DAY, [['כוס נייר', '400001', '9201', 'סניף א', '6200', '', '0.0', '24']]);
    const t = at(DAY, '15:00');
    assert.equal((await part({ day: BOT.addDays(DAY, -1), hm: '15:00', lines: lines(BOT.addDays(DAY, -1), [['כוס נייר', '400001', '9201', 'סניף א', '6200', '', '0.0', '24']]) }, t)).body.reason, 'bad-day');
    assert.equal((await part({ day: DAY, hm: '06:30', lines: L }, at(DAY, '06:30'))).body.reason, 'today-off');
    assert.equal((await part({ day: DAY, hm: '06:57', lines: L }, at(DAY, '06:57'))).body.reason, 'today-off');
    // סובלנות שעון: 2 דקות לפני תחילת החלון – מתקבל ונשמר (השעה – של השרת)
    assert.equal((await part({ day: DAY, hm: '07:00', lines: L }, at(DAY, '06:58'))).code, 200);
    assert.equal((await PD('6200_20261125').get()).get('pt.hm'), '06:58');
    const FRI = '2026-11-27', SAT = '2026-11-28';
    assert.equal((await part({ day: FRI, hm: '15:00', lines: lines(FRI, [['כוס נייר', '400001', '9201', 'סניף א', '6200', '', '0.0', '24']]) }, at(FRI, '15:00'))).body.reason, 'today-off');
    assert.equal((await part({ day: FRI, hm: '13:00', lines: lines(FRI, [['כוס נייר', '400001', '9201', 'סניף א', '6200', '', '0.0', '24']]) }, at(FRI, '13:00'))).code, 200, 'שישי לפני 14:00 – מותר');
    assert.equal((await part({ day: SAT, hm: '12:00', lines: lines(SAT, [['כוס נייר', '400001', '9201', 'סניף א', '6200', '', '0.0', '24']]) }, at(SAT, '12:00'))).body.reason, 'today-off');
    assert.equal((await part({ day: SAT, hm: '21:00', lines: lines(SAT, [['כוס נייר', '400001', '9201', 'סניף א', '6200', '', '0.0', '24']]) }, at(SAT, '20:57'))).body.reason, 'today-off');
    assert.equal((await part({ day: SAT, hm: '21:00', lines: lines(SAT, [['כוס נייר', '400001', '9201', 'סניף א', '6200', '', '0.0', '24']]) }, at(SAT, '20:58'))).code, 200, 'מוצאי שבת 20:58 – סובלנות שעון');
    assert.equal((await part({ day: DAY, hm: '15:00', lines: L, parts: 2 }, t)).body.reason, 'bad-part');
    assert.equal((await part({ day: DAY, hm: '15:00', lines: lines(BOT.addDays(DAY, -1), [['כוס נייר', '400001', '9201', 'סניף א', '6200', '', '0.0', '24']]) }, t)).body.reason, 'day-mismatch');
    assert.equal((await part({ day: DAY, hm: '25:00', lines: L }, t)).body.reason, 'bad-hm');
    assert.equal((await part({ day: DAY, hm: '15:00', lines: L, partial: 'yes' }, t)).body.reason, 'bad-field');
    assert.equal((await part({ day: DAY, hm: '15:00', lines: L, zz: 1 }, t)).body.reason, 'bad-field');
    // בלי partial – יום לא שלם נדחה כמו קודם
    assert.equal((await bot(TOK, { op: 'upload', ver: '0.1.10', run: rid('cs'), kind: 'sales', day: DAY, part: 0, parts: 1, lines: L }, { o: { now: t } })).body.reason, 'bad-day');
  });

  it('הלילה דורס: יום עם סיכום סופי (cxDay) – cxSales מחזיר רק אותו; דיווח שמקדם את sd מוחק את התמונות החלקיות', async () => {
    assert.ok((await PD('6200_20261125').get()).exists);
    await adm().doc(`b/${A}/cxDay/6200_20261125`).set({ d: DAY, bk: '6200', bn: 'סניף א', gross: 100, ret: 0, disc: 0, ntx: 4, nl: 4, sp: 0, un: 0, it: {} });
    const s = await ok('cxSales', MGR, { from: DAY, to: DAY, pt: true });
    assert.equal(s.days.length, 1); assert.equal(s.days[0].pt, undefined); assert.equal(s.days[0].gross, 100);
    // הסנכרון הלילי של 3.12: מבקש את 2.12 ומדווח שנקלט
    await adm().doc(`b/${A}/private/cxbot`).set({ sd: BOT.addDays(DAY, -1), req: null }, { merge: true });
    const n3 = at(BOT.addDays(DAY, 1), '03:10');
    const h = await okb(TOK, { op: 'hello', mode: 'sync' }, { o: { now: n3 } });
    assert.deepEqual(h.days, [DAY]);
    await okb(TOK, { op: 'report', run: h.runId, kind: 'run', st: 'ok', steps: [], info: { days: [DAY], sales: { [DAY]: { n: 4 } } } }, { o: { now: n3 } });
    assert.equal((await dev()).sd, DAY);
    assert.equal((await adm().collection(`b/${A}/cxDayP`).where('d', '<=', DAY).get()).size, 0, 'התמונות החלקיות נמחקו');
    await adm().doc(`b/${A}/cxDay/6200_20261125`).delete();
  });

  it('"עדכון המחשב": רק מנהל; תוסף ישן → old-ext; בקשה → poll מחזיר uq רק לתוסף 0.1.10+, ו-caps תמיד; ack נשמר פעם אחת; pending; info; upd ב-poll – רק כשהשתנה', async () => {
    const ref = adm().doc(`b/${A}/private/cxbot`);
    // tp קבוע של אתמול: הבדיקה הקודמת משאירה tp של תאריך קבוע (למשל שבת 2026-12-05), שבאותו יום אמיתי הוא "היום"
    await ref.set({ ver: '0.1.9', ureq: null, req: null, tp: { d: yday, hm: '20:58', at: Date.now() - 864e5, n: 1 } }, { merge: true });
    assert.equal((await call('cxBotTok', E1, { op: 'upd' })).reason, 'manager-only');
    assert.equal((await call('cxBotTok', MB, { op: 'upd' })).reason, 'no-dev');
    const o1 = await call('cxBotTok', MGR, { op: 'upd' });
    assert.equal(o1.reason, 'old-ext'); assert.match(o1.text, /0\.1\.10/);
    await ref.set({ ver: '0.1.10' }, { merge: true });
    const r = await ok('cxBotTok', MGR, { op: 'upd' });
    assert.match(r.req.id, /^q[a-z0-9]{6,30}$/);
    assert.equal((await call('cxBotTok', MGR, { op: 'upd' })).reason, 'pending');
    assert.equal((await dev()).req, null, 'לא נוגע בבקשת "סנכרן עכשיו"');
    const p9 = await okb(TOK, { op: 'poll', ver: '0.1.9' });
    assert.equal(p9.uq, undefined, 'תוסף ישן לא מקבל את הבקשה'); assert.deepEqual(p9.caps, BOT.CAPS); assert.equal(p9.want, false);
    const p10 = await okb(TOK, { op: 'poll', ver: '0.1.10' });
    assert.equal(p10.uq, r.req.id);
    for (const res of [null, 'x', { st: 'boom' }, { st: 'same', z: 1 }]) assert.equal((await bot(TOK, { op: 'poll', ver: '0.1.10', ack: r.req.id, res })).body.reason, 'bad-field', JSON.stringify(res));
    assert.equal((await bot(TOK, { op: 'poll', ver: '0.1.10', ack: '../x', res: { st: 'same' } })).body.reason, 'bad-field');
    const pa = await okb(TOK, { op: 'poll', ver: '0.1.10', ack: r.req.id, res: { st: 'reload', cur: '0.1.10', disk: '0.1.11<x>' } });
    assert.equal(pa.uq, undefined);
    const u = (await dev()).ureq;
    assert.ok(u.took > 0); assert.deepEqual(u.res, { st: 'reload', cur: '0.1.10', disk: '' });
    await okb(TOK, { op: 'poll', ver: '0.1.10', ack: r.req.id, res: { st: 'same' } });
    assert.equal((await dev()).ureq.res.st, 'reload', 'תשובה שנייה לאותה בקשה – לא נרשמת');
    assert.equal((await okb(TOK, { op: 'poll', ver: '0.1.10' })).uq, undefined, 'הבקשה טופלה');
    const i = await ok('cxBotTok', MGR, { op: 'info' });
    assert.equal(i.ureq.id, r.req.id); assert.equal(i.ureq.res.st, 'reload'); assert.equal(i.updVer, BOT.UPD_VER); assert.equal(i.tp, null, 'העדכון האחרון אינו של היום – לא מוחזר');
    assert.notEqual((await ok('cxBotTok', MGR, { op: 'upd' })).req.id, r.req.id, 'אחרי תשובה – בקשה חדשה מותרת');
    // מצב העדכון האוטומטי ב-poll: נשמר מסונן, ולא נכתב שוב כשלא השתנה
    const U1 = { at: Date.now() - 60e3, ok: true, ver: '0.1.10', err: '', fails: 0 };
    await okb(TOK, { op: 'poll', ver: '0.1.10', upd: U1 });
    const s1 = (await dev()).upd;
    assert.equal(s1.at, U1.at); assert.equal(s1.ok, true);
    await okb(TOK, { op: 'poll', ver: '0.1.10', upd: U1 });
    assert.equal((await dev()).upd.rx, s1.rx, 'לא נכתב שוב');
    assert.equal((await bot(TOK, { op: 'poll', ver: '0.1.10', upd: { at: 'x' } })).body.reason, 'bad-field');
    await ref.set({ ureq: null }, { merge: true });
  });

  // 24.11.2026 (תוסף 0.1.19): העדכון השעתי שנכשל – poll tf → private/cxbot; cxSales (pt) מחזיר bot; info מחזיר tf; botLate
  it('0.1.19 tf: caps כולל tf; נשמר רק כשהשתנה; קלט פגום נדחה; cxSales עם pt מחזיר bot (רק לטווח שכולל את היום); info; botLate', async () => {
    const ref = adm().doc(`b/${A}/private/cxbot`);
    assert.ok((await okb(TOK, { op: 'poll', ver: '0.1.19' })).caps.includes('tf'));
    const S = today + ' 11';
    for (const tf of [null, 'x', [], { s: S }, { c: 'tab' }, { s: today, c: 'tab' }, { s: today + ' 24', c: 'tab' }, { s: S, c: 'Bad!' }, { s: S, c: 'tab', z: 1 }, { s: S, c: 'x'.repeat(31) }])
      assert.equal((await bot(TOK, { op: 'poll', ver: '0.1.19', tf })).body.reason, 'bad-field', JSON.stringify(tf));
    await ref.set({ tf: null, pl: 0, tp: { d: today, hm: '10:00', at: Date.now() - 3 * 3600e3, n: 2 } }, { merge: true });
    await okb(TOK, { op: 'poll', ver: '0.1.19', tf: { s: S, c: 'needs-login' } });
    const t1 = (await dev()).tf;
    assert.equal(t1.s, S); assert.equal(t1.c, 'needs-login'); assert.ok(t1.at > 0);
    await okb(TOK, { op: 'poll', ver: '0.1.19', tf: { s: S, c: 'needs-login' } });
    assert.equal((await dev()).tf.at, t1.at, 'לא השתנה – לא נכתב שוב');
    await okb(TOK, { op: 'poll', ver: '0.1.19', tf: { s: today + ' 12', c: 'stuck' } });
    assert.equal((await dev()).tf.c, 'stuck');
    // cxSales: עם pt ולטווח שכולל את היום – bot; בלי pt / טווח שהסתיים – אין
    const s1 = await ok('cxSales', MGR, { from: yday, to: today, pt: true });
    assert.equal(s1.bot.tf.s, today + ' 12'); assert.equal(s1.bot.tf.c, 'stuck'); assert.equal(s1.bot.tp.hm, '10:00'); assert.ok(s1.bot.pl > 0, 'poll רשם pl');
    assert.equal(typeof s1.bot.late, 'boolean'); assert.ok(Math.abs(s1.bot.now - Date.now()) < 60e3);
    assert.deepEqual(Object.keys(s1.bot).sort(), ['late', 'now', 'pl', 'tf', 'tp'], 'רק זמנים וקוד – בלי פרטי חיבור');
    assert.equal((await ok('cxSales', MGR, { from: yday, to: today })).bot, undefined);
    assert.equal((await ok('cxSales', MGR, { from: yday, to: yday, pt: true })).bot, null);
    // tf / tp מיום אחר – לא מוחזרים
    await ref.set({ tf: { s: yday + ' 12', c: 'tab', at: 1 }, tp: { d: yday, hm: '22:00', at: 1, n: 1 } }, { merge: true });
    const s2 = await ok('cxSales', MGR, { from: today, to: today, pt: true });
    assert.equal(s2.bot.tf, null); assert.equal(s2.bot.tp, null);
    await ref.set({ tf: { s: S, c: 'needs-login', at: Date.now() } }, { merge: true });
    assert.equal((await ok('cxBotTok', MGR, { op: 'info' })).tf.c, 'needs-login');
    // botLate: יום שלישי 24.11.2026 (שעון ישראל)
    const L = require('../functions/caspit.js')._core.botLate, AT = (d, hm) => { const [y, m, dd] = d.split('-').map(Number); const [H, M] = hm.split(':').map(Number); return TK.zoned(y, m - 1, dd, H, M); };
    assert.equal(L(AT('2026-11-24', '16:56'), AT('2026-11-24', '10:00')), true, 'המקרה מ-24.11');
    assert.equal(L(AT('2026-11-24', '16:56'), AT('2026-11-24', '16:00')), false);
    assert.equal(L(AT('2026-11-24', '08:00'), 0), false, 'בבוקר – עוד לא עברו 75 דקות מ-07:00');
    assert.equal(L(AT('2026-11-24', '08:20'), 0), true);
    assert.equal(L(AT('2026-11-27', '16:00'), AT('2026-11-27', '13:00')), false, 'שישי אחרי 14:00');
    assert.equal(L(AT('2026-11-28', '21:30'), 0), false, 'מוצאי שבת – רק מ-22:15');
    assert.equal(L(AT('2026-11-28', '22:20'), 0), true);
    await ref.set({ tf: null, tp: null }, { merge: true });
  });
});

describe('רובוט כספית – שעות העובדים (תוסף 0.1.14, upload kind:hours, cxBotTok op:hours)', () => {
  const at = (day, hm) => { const [y, m, d] = day.split('-').map(Number); const [H, M] = hm.split(':').map(Number); return TK.zoned(y, m - 1, d, H, M); };
  const M = '2026-12', PM = '2026-11';
  let NOW = 0;
  const up = (b, now, tok) => bot(tok || TOK, Object.assign({ op: 'upload', ver: '0.1.14', run: rid('ch'), kind: 'hours', br: 'יהודה הנשיא', m: M }, b), { o: { now: now || NOW } });
  const R1 = [{ d: '2026-12-01', i: '07:41', o: '15:58', b: 30, t: 467 }, { d: '2026-12-02', i: '22:10', o: '06:05', b: 15, t: 460, n: 1 }, { d: '2026-12-03', i: '07:39', o: '', b: 0 }];
  const HD = (biz) => adm().collection(`b/${biz}/cxHrs`);
  let t = 0;
  const next = () => (t += 61e3);
  before(() => { NOW = at('2026-12-03', '08:10'); t = NOW; }); // TK נטען ב-before הכללי

  it('העלאה נשמרת לכל סניף+חודש+עובד; העלאה נוספת מחליפה רק את אותו עובד; caps כולל hours; בלי שמות / שעות ב-private/cxbot', async () => {
    const r = await up({ emps: [{ id: '12', nm: 'מיכל רוזנצוויג', rows: R1 }, { id: '15', nm: 'יואב שטרנברג', rows: [{ d: '2026-12-02', i: '09:00', o: '13:00', b: 0, t: 240 }] }] }, next());
    assert.equal(r.code, 200, JSON.stringify(r.body)); assert.equal(r.body.n, 2); assert.equal(r.body.rows, 4);
    const r2 = await up({ br: 'נחל לכיש', emps: [{ id: '13', nm: 'עומר טננבאום', rows: [{ d: '2026-12-01', i: '10:00', o: '18:00', b: 30 }] }] }, next());
    assert.equal(r2.code, 200, JSON.stringify(r2.body));
    const all = (await HD(A).where('m', '==', M).get()).docs.map((d) => d.data());
    assert.equal(all.length, 3);
    const e12 = all.find((x) => x.e === '12');
    assert.deepEqual(e12.rows, R1); assert.equal(e12.nm, 'מיכל רוזנצוויג'); assert.equal(e12.br, 'יהודה הנשיא'); assert.equal(e12.n, 3);
    assert.notEqual(all.find((x) => x.e === '13').bk, e12.bk, 'מפתח סניף שונה');
    // העלאה חוזרת של עובד 12 בלבד – מחליפה אותו, 15 נשאר
    assert.equal((await up({ emps: [{ id: '12', nm: 'מיכל רוזנצוויג', rows: R1.slice(0, 1) }] }, next())).code, 200);
    const again = (await HD(A).where('m', '==', M).get()).docs.map((d) => d.data());
    assert.equal(again.length, 3); assert.equal(again.find((x) => x.e === '12').rows.length, 1); assert.equal(again.find((x) => x.e === '15').rows.length, 1);
    // החודש הקודם מותר; poll מודיע hours
    assert.equal((await up({ m: PM, emps: [{ id: '12', nm: 'x', rows: [{ d: '2026-11-28', i: '08:00', o: '16:00', b: 30 }] }] }, next())).code, 200);
    assert.ok((await okb(TOK, { op: 'poll' })).caps.includes('hours'));
    const d = JSON.stringify(await dev());
    for (const w of ['רוזנצוויג', 'שטרנברג', '07:41']) assert.ok(!d.includes(w), w);
    assert.equal((await dev()).hrl.n, 1);
  });

  it('אימות קפדני: שדות, טיפוסים, תאריך מחודש אחר, שעה, מזהה כפול, גבולות; חודש עתידי / ישן; סוג לא מוכר', async () => {
    const e = (rows, x) => [Object.assign({ id: '21', nm: 'בדיקה', rows }, x || {})];
    const bad = async (b, reason) => { const r = await up(b, next()); assert.equal(r.code, 400, JSON.stringify(b).slice(0, 120) + ' ' + JSON.stringify(r.body)); assert.equal(r.body.reason, reason, JSON.stringify(r.body)); };
    await bad({ emps: e(R1), x: 1 }, 'bad-field');
    await bad({ emps: e([{ d: '2026-12-01', i: '07:00', o: '', b: 0, z: 1 }]) }, 'bad-field');
    await bad({ emps: e(R1, { phone: '050' }) }, 'bad-field');
    await bad({ m: '2026-13', emps: e(R1) }, 'bad-month');
    await bad({ m: '2027-01', emps: e([{ d: '2027-01-01', i: '07:00', o: '', b: 0 }]) }, 'bad-month');
    await bad({ m: '2026-10', emps: e([{ d: '2026-10-01', i: '07:00', o: '', b: 0 }]) }, 'bad-month');
    await bad({ br: '', emps: e(R1) }, 'bad-br');
    await bad({ br: 'a/b', emps: e(R1) }, 'bad-br');
    await bad({ br: 'x'.repeat(41), emps: e(R1) }, 'bad-br');
    await bad({ emps: [] }, 'bad-emps');
    await bad({ emps: Array.from({ length: 301 }, (_, k) => ({ id: String(k + 1), nm: 'x', rows: R1 })) }, 'bad-emps');
    await bad({ emps: [{ id: 'abc', nm: 'x', rows: R1 }] }, 'bad-emp');
    await bad({ emps: [{ id: '1', nm: 'x', rows: R1 }, { id: '1', nm: 'y', rows: R1 }] }, 'bad-emp');
    await bad({ emps: e(R1, { nm: 'x'.repeat(61) }) }, 'bad-emp');
    await bad({ emps: e(R1, { nm: 'a\nb' }) }, 'bad-emp');
    await bad({ emps: e([]) }, 'bad-rows');
    await bad({ emps: e(Array.from({ length: 201 }, () => R1[0])) }, 'bad-rows');
    await bad({ emps: Array.from({ length: 60 }, (_, k) => ({ id: String(k + 1), nm: 'x', rows: Array.from({ length: 170 }, () => R1[0]) })) }, 'bad-rows');
    await bad({ emps: e([{ d: '2026-11-30', i: '07:00', o: '', b: 0 }]) }, 'bad-row');
    await bad({ emps: e([{ d: '2026-12-32', i: '07:00', o: '', b: 0 }]) }, 'bad-row');
    await bad({ emps: e([{ d: '2026-12-01', i: '7:00', o: '', b: 0 }]) }, 'bad-row');
    await bad({ emps: e([{ d: '2026-12-01', i: '07:00', o: '24:00', b: 0 }]) }, 'bad-row');
    await bad({ emps: e([{ d: '2026-12-01', i: '07:00', o: '', b: -1 }]) }, 'bad-row');
    await bad({ emps: e([{ d: '2026-12-01', i: '07:00', o: '', b: 0, t: 1.5 }]) }, 'bad-row');
    await bad({ emps: e([{ d: '2026-12-01', i: '07:00', o: '', b: 0, n: 1 }]) }, 'bad-row');
    await bad({ emps: e(['x']) }, 'bad-row');
    await bad({ run: 'bad id!', emps: e(R1) }, 'bad-run');
    const r = await bot(TOK, { op: 'upload', ver: '0.1.14', kind: 'shifts', emps: [] }, { o: { now: next() } });
    assert.equal(r.code, 400);
    assert.equal((await HD(A).where('e', '==', '21').get()).size, 0, 'שום דבר לא נשמר');
  });

  it('קצב: אותו סניף+חודש פעם בדקה (סניף אחר – מותר); עד 160 ביום (0.1.15)', async () => {
    const T0 = next() + 120e3;
    const em = [{ id: '31', nm: 'x', rows: R1.slice(0, 1) }];
    assert.equal((await up({ emps: em }, T0)).code, 200);
    const r = await up({ emps: em }, T0 + 30e3);
    assert.equal(r.code, 429); assert.equal(r.body.reason, 'rate');
    assert.equal((await up({ br: 'נחל לכיש', emps: em }, T0 + 30e3)).code, 200, 'סניף אחר');
    assert.equal((await up({ emps: em }, T0 + 61e3)).code, 200, 'אחרי דקה');
    await adm().doc(`b/${A}/private/cxbot`).set({ hr: { d: BOT.ilDay(T0), n: 159, k: {} } }, { merge: true });
    assert.equal((await up({ br: 'סניף ב', emps: em }, T0 + 200e3)).code, 200, '159 → עוד אחת מותרת');
    assert.equal((await up({ br: 'סניף אחר', emps: em }, T0 + 200e3)).body.reason, 'rate', 'מעל 160 ביום');
    await adm().doc(`b/${A}/private/cxbot`).set({ hr: null }, { merge: true });
    t = T0 + 300e3;
  });

  it('קריאה: רק מנהל (עובד / בלי התחברות – לא); עסק אחר לא רואה; חודש לא תקין; האפליקציה לא קוראת ישירות מהמסד', async () => {
    const r = await ok('cxBotTok', MGR, { op: 'hours', m: M });
    assert.equal(r.m, M);
    const e12 = r.list.find((x) => x.e === '12' && x.br === 'יהודה הנשיא');
    assert.ok(e12, JSON.stringify(r.list.map((x) => [x.br, x.e]))); assert.equal(e12.nm, 'מיכל רוזנצוויג'); assert.equal(e12.rows.length, 1);
    assert.ok(r.list.some((x) => x.e === '13' && x.br === 'נחל לכיש'));
    assert.ok(!r.list.some((x) => x.e === '12' && x.rows.some((y) => y.d.startsWith(PM))), 'רק החודש המבוקש');
    assert.equal((await ok('cxBotTok', MGR, { op: 'hours', m: PM })).list.length, 1);
    assert.equal((await call('cxBotTok', E1, { op: 'hours', m: M })).reason, 'manager-only');
    assert.notEqual((await call('cxBotTok', null, { op: 'hours', m: M })).status, 'OK');
    assert.deepEqual((await ok('cxBotTok', MB, { op: 'hours', m: M })).list, [], 'עסק אחר – ריק');
    assert.equal((await call('cxBotTok', MGR, { op: 'hours', m: '2026-1' })).reason, 'bad-month');
    assert.equal((await call('cxBotTok', MGR, { op: 'hours', m: M, x: 1 })).reason, 'bad-field');
    assert.equal((await call('cxBotTok', MGR, { op: 'info', m: M })).reason, 'bad-field', 'm רק ב-op hours');
    const id = (await HD(A).limit(1).get()).docs[0].id;
    const { assertFails } = require('@firebase/rules-unit-testing');
    await assertFails(env.authenticatedContext(MGR).firestore().doc(`b/${A}/cxHrs/${id}`).get());
  });
  it('0.1.15 empty: מוחק רק את סניף+חודש+עובד שברשימה – לא סניף / חודש / עסק אחר, לא עובד שלא הופיע; emps ריק מותר רק עם empty; קלט לא תקין נדחה; החודש הקודם → bad-empty-month; caps כולל hours2', async () => {
    assert.ok((await okb(TOK, { op: 'poll' })).caps.includes('hours2'));
    const em = (id) => ({ id, nm: 'x', rows: R1.slice(0, 1) });
    const pm = (id) => ({ id, nm: 'x', rows: [{ d: '2026-11-28', i: '08:00', o: '16:00', b: 30 }] });
    // הכנה: 41 ו-42 ביהודה הנשיא, 41 גם בנחל לכיש ובחודש הקודם, 41 בעסק B
    assert.equal((await up({ emps: [em('41'), em('42')] }, next())).code, 200);
    assert.equal((await up({ br: 'נחל לכיש', emps: [em('41')] }, next())).code, 200);
    assert.equal((await up({ m: PM, emps: [pm('41')] }, next())).code, 200);
    const TB = (await ok('cxBotTok', MB, { op: 'new' })).token;
    assert.equal((await up({ emps: [em('41')] }, next(), TB)).code, 200);
    const has = async (biz, m, br, id) => (await HD(biz).where('m', '==', m).where('e', '==', id).get()).docs.some((d) => d.get('br') === br);
    // empty עם emps ריק → רק 41 / יהודה הנשיא / החודש הנוכחי / עסק A
    const r = await up({ emps: [], empty: ['41'] }, next());
    assert.equal(r.code, 200, JSON.stringify(r.body)); assert.equal(r.body.n, 0); assert.equal(r.body.del, 1);
    assert.equal(await has(A, M, 'יהודה הנשיא', '41'), false, 'נמחק');
    assert.equal(await has(A, M, 'יהודה הנשיא', '42'), true, 'עובד שלא ברשימה – נשאר');
    assert.equal(await has(A, M, 'נחל לכיש', '41'), true, 'סניף אחר – נשאר');
    assert.equal(await has(A, PM, 'יהודה הנשיא', '41'), true, 'חודש אחר – נשאר');
    assert.equal(await has(B, M, 'יהודה הנשיא', '41'), true, 'עסק אחר – נשאר');
    // יחד עם emps: 42 נמחק, 43 נשמר; מזהה שאין לו מסמך – בלי שגיאה
    const r2 = await up({ emps: [em('43')], empty: ['42', '99'] }, next());
    assert.equal(r2.code, 200, JSON.stringify(r2.body)); assert.equal(r2.body.del, 2);
    assert.equal(await has(A, M, 'יהודה הנשיא', '42'), false); assert.equal(await has(A, M, 'יהודה הנשיא', '43'), true);
    assert.equal((await up({ emps: [em('42')] }, next())).code, 200); // 42 חוזר – לבדיקות הקלט הלא תקין
    // החודש הקודם (מותר ל-emps) – empty נדחה (bad-empty-month), כלום לא נשמר ולא נמחק
    const r3 = await up({ m: PM, emps: [pm('44')], empty: ['41'] }, next());
    assert.equal(r3.code, 400, JSON.stringify(r3.body)); assert.equal(r3.body.reason, 'bad-empty-month');
    assert.equal(await has(A, PM, 'יהודה הנשיא', '41'), true, 'החודש הקודם – לא נמחק'); assert.equal(await has(A, PM, 'יהודה הנשיא', '44'), false);
    assert.equal((await up({ m: PM, emps: [], empty: ['41'] }, next())).body.reason, 'bad-empty-month');
    // קלט לא תקין – שום דבר לא נמחק
    const bad = async (b, reason) => { const x = await up(b, next()); assert.equal(x.code, 400, JSON.stringify(b).slice(0, 100) + ' ' + JSON.stringify(x.body)); assert.equal(x.body.reason, reason); };
    await bad({ emps: [], empty: [] }, 'bad-empty');
    await bad({ emps: [], empty: '42' }, 'bad-empty');
    await bad({ emps: [], empty: [42] }, 'bad-empty');
    await bad({ emps: [], empty: ['4a'] }, 'bad-empty');
    await bad({ emps: [], empty: ['../x'] }, 'bad-empty');
    await bad({ emps: [], empty: ['1234567890123'] }, 'bad-empty');
    await bad({ emps: [], empty: ['42', '42'] }, 'bad-empty');
    await bad({ emps: [em('42')], empty: ['42'] }, 'bad-empty');
    await bad({ emps: [], empty: Array.from({ length: 301 }, (_, k) => String(k + 1)) }, 'bad-empty');
    await bad({ emps: [em('1')], empty: Array.from({ length: 300 }, (_, k) => String(k + 2)) }, 'bad-emps');
    await bad({ m: '2026-10', emps: [], empty: ['42'] }, 'bad-month');
    await bad({ m: PM, emps: [], empty: ['42'] }, 'bad-empty-month');
    await bad({ m: '2027-01', emps: [], empty: ['42'] }, 'bad-month');
    await bad({ emps: [] }, 'bad-emps');
    assert.equal(await has(A, M, 'יהודה הנשיא', '42'), true, 'קלט שנדחה לא מחק');
  });
});

describe('רובוט כספית – סבב 2: התראת איחור משעות כספית, ותקלות שעות בהתראות', () => {
  const at = (day, hm) => { const [y, m, d] = day.split('-').map(Number); const [H, M] = hm.split(':').map(Number); return TK.zoned(y, m - 1, d, H, M); };
  const M = '2026-12';
  let br = 0;
  // כל העלאה – סניף אחר (בלי מגבלת הקצב של סניף+חודש)
  const up = (emps, now, tok) => bot(tok || TOK, { op: 'upload', ver: '0.1.14', run: rid('cl'), kind: 'hours', br: 'סניף ' + (br++), m: M, emps }, { o: { now } });
  const sent = async (biz, day) => { const s = await adm().doc(`b/${biz}/shfsent/${day}`).get(); return (s.exists && s.get('late')) || {}; };
  const late = () => PUSH.filter((x) => /^lt/.test(x.id));
  before(async () => {
    await adm().doc(`b/${A}/private/cxbot`).set({ hr: null }, { merge: true });
    await adm().doc(`b/${A}/shfcfg/map`).set({ m: { 'דנה  כהן': E1 } }); // רווח כפול – ההתאמה מנרמלת
    for (const [id, d] of [['LT1', '2026-12-08'], ['LT2', '2026-12-09'], ['LT3', '2026-12-12']]) await adm().doc(`b/${A}/shf/${id}`).set({ d, s: '08:00', e: '14:00', u: E1, nm: E1, fx: false });
    await adm().doc(`b/${B}/shfcfg/map`).set({ m: { 'יוסי לוי': MB } });
    await adm().doc(`b/${B}/shf/LB1`).set({ d: '2026-12-10', s: '08:00', e: '14:00', u: MB, nm: MB, fx: false });
  });

  it('איחור של 6 דקות → התראה אחת למנהל; העלאה נוספת באותו יום (גם מסניף אחר) → אין התראה נוספת; בלי שם ביומן / ב-private', async () => {
    PUSH.length = 0;
    const D = '2026-12-08';
    let r = await up([{ id: '501', nm: 'דנה כהן', rows: [{ d: D, i: '08:06', o: '', b: 0 }] }], at(D, '09:00'));
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.equal(late().length, 1, JSON.stringify(PUSH));
    assert.equal(late()[0].k, 'sh'); assert.match(late()[0].body, /08:06/); assert.match(late()[0].body, /08:00/); assert.match(late()[0].body, /6 דקות/);
    assert.ok((await sent(A, D))[E1], 'נרשם ב-shfsent.late');
    r = await up([{ id: '501', nm: 'דנה כהן', rows: [{ d: D, i: '08:06', o: '', b: 0 }] }], at(D, '09:30'));
    assert.equal(r.code, 200);
    r = await up([{ id: '777', nm: 'דנה כהן', rows: [{ d: D, i: '08:20', o: '', b: 0 }] }], at(D, '10:00'));
    assert.equal(r.code, 200);
    assert.equal(late().length, 1, 'פעם אחת לעובד ליום');
    assert.ok(!JSON.stringify(await dev()).includes('דנה'));
  });

  it('איחור של 4 דקות → אין; עובד לא ממופה → אין; החודש הקודם / יום בלי משמרת → אין', async () => {
    PUSH.length = 0;
    const D = '2026-12-09';
    assert.equal((await up([{ id: '501', nm: 'דנה כהן', rows: [{ d: D, i: '08:04', o: '', b: 0 }] }], at(D, '09:00'))).code, 200);
    assert.equal((await up([{ id: '502', nm: 'מישהו אחר', rows: [{ d: D, i: '09:30', o: '', b: 0 }] }], at(D, '10:00'))).code, 200);
    assert.equal(late().length, 0);
    assert.deepEqual(await sent(A, D), {});
    // יום בלי משמרת לעובד
    assert.equal((await up([{ id: '501', nm: 'דנה כהן', rows: [{ d: '2026-12-11', i: '10:00', o: '', b: 0 }] }], at('2026-12-11', '10:30'))).code, 200);
    assert.equal(late().length, 0);
  });

  it('עסק אחר מבודד: מיפוי ומשמרת בעסק B לא מתריעים על העלאה של עסק A', async () => {
    PUSH.length = 0;
    const D = '2026-12-10';
    assert.equal((await up([{ id: '601', nm: 'יוסי לוי', rows: [{ d: D, i: '08:30', o: '', b: 0 }] }], at(D, '09:00'))).code, 200);
    assert.equal(late().length, 0);
    assert.deepEqual(await sent(A, D), {}); assert.deepEqual(await sent(B, D), {});
  });

  it('שבת → אין התראה', async () => {
    PUSH.length = 0;
    const D = '2026-12-12';
    assert.equal((await up([{ id: '501', nm: 'דנה כהן', rows: [{ d: D, i: '08:30', o: '', b: 0 }] }], at(D, '09:00'))).code, 200);
    assert.equal(late().length, 0);
    assert.deepEqual(await sent(A, D), {});
  });

  // שעון הקופה (shifts.js posLate, נקרא מ-pos-clock.js אחרי החתמת כניסה) – אותו רישום כפילויות כמו כספית
  const posIn = async (D, hm, prev) => {
    const SH = require('../functions/shifts.js')._core, T = require('../functions/lib/tenant.js');
    const tt = at(D, hm), id = E1 + '_' + tt;
    for (const p of prev || []) await adm().doc(`b/${A}/posclock/${E1}_${at(D, p)}`).set({ who: E1, in: at(D, p), out: at(D, p) + 60e3, day: D.replace(/-/g, '') });
    await adm().doc(`b/${A}/posclock/${id}`).set({ who: E1, in: tt, out: null, day: D.replace(/-/g, '') });
    return T.runInBiz({ bizId: A, prefix: 'b/' + A + '/', biz: { bizId: A, dataRoot: 'b' } }, () => SH.posLate(E1, tt, { send }));
  };
  it('שעון הקופה: איחור 6 דק\' → התראה אחת; 4 → אין; אחרי התראה מכספית באותו יום → אין (ולהפך); שבת / בלי משמרת / כניסה שנייה ביום → אין', async () => {
    for (const [id, d] of [['LP1', '2026-12-15'], ['LP2', '2026-12-16'], ['LP3', '2026-12-17'], ['LP4', '2026-12-19'], ['LP5', '2026-12-21']]) await adm().doc(`b/${A}/shf/${id}`).set({ d, s: '08:00', e: '14:00', u: E1, nm: E1, fx: false });
    PUSH.length = 0;
    assert.equal(await posIn('2026-12-15', '08:06'), 1);
    assert.equal(late().length, 1); assert.match(late()[0].body, /08:06/); assert.match(late()[0].body, /6 דקות/); assert.match(late()[0].body, /שעון הקופה/);
    assert.ok((await sent(A, '2026-12-15'))[E1]);
    assert.equal(await posIn('2026-12-15', '08:20'), 0, 'פעם ביום');
    // אחרי הקופה – כספית לא שולחת שוב
    assert.equal((await up([{ id: '501', nm: 'דנה כהן', rows: [{ d: '2026-12-15', i: '08:07', o: '', b: 0 }] }], at('2026-12-15', '09:00'))).code, 200);
    assert.equal(late().length, 1, 'כספית אחרי הקופה – אין נוספת');
    // 4 דקות → אין
    assert.equal(await posIn('2026-12-16', '08:04'), 0); assert.deepEqual(await sent(A, '2026-12-16'), {});
    // כספית קודם, הקופה אחריה → אין
    PUSH.length = 0;
    assert.equal((await up([{ id: '501', nm: 'דנה כהן', rows: [{ d: '2026-12-17', i: '08:10', o: '', b: 0 }] }], at('2026-12-17', '09:00'))).code, 200);
    assert.equal(late().length, 1);
    assert.equal(await posIn('2026-12-17', '08:11'), 0); assert.equal(late().length, 1, 'הקופה אחרי כספית – אין נוספת');
    // שבת; יום בלי משמרת; כניסה שנייה ביום (הראשונה בזמן)
    PUSH.length = 0;
    assert.equal(await posIn('2026-12-19', '08:30'), 0, 'שבת');
    assert.equal(await posIn('2026-12-18', '10:00'), 0, 'בלי משמרת');
    assert.equal(await posIn('2026-12-21', '13:00', ['07:58']), 0, 'כניסה שנייה ביום');
    assert.equal(late().length, 0);
    assert.ok(!JSON.stringify(await dev()).includes('דנה'));
  });

  it('תקלות שעות (hours-*) בדיווח הריצה → התראה למנהל בעברית, פעם ביום', async () => {
    const T1 = at('2026-12-14', '11:00');
    await adm().doc(`b/${A}/private/cxbot.watch`).delete();
    await adm().doc(`b/${A}/private/cxbot`).set({ sd: '2026-12-13', lr: { id: 'rh', at: T1 - 3600e3, st: 'fail', code: 'hours-branch', msg: '', step: 'hours' } }, { merge: true });
    PUSH.length = 0;
    assert.ok((await BOT.runWatch({ now: T1, send }))[A].includes('hours-branch')); // pd – שארית מבדיקה קודמת, לא רלוונטי
    assert.match(PUSH.find((x) => x.id === 'hours-branch').body, /נחל לכיש/);
    assert.ok(!(await BOT.runWatch({ now: T1 + 3600e3, send }))[A].includes('hours-branch'), 'פעם ביום');
    for (const c of ['hours-format', 'hours-list', 'hours-month', 'hours-branch', 'hours-fail']) assert.ok(typeof BOT.MSG[c] === 'string' && /[א-ת]/.test(BOT.MSG[c]), c);
    await adm().doc(`b/${A}/private/cxbot`).set({ lr: null }, { merge: true });
  });
});

describe('רובוט כספית – 0.1.31 העברת מבצעים חדשים (promoQ / promoMark / report promo)', () => {
  let TB;
  const D = (k) => adm().doc(`b/${B}/${k}`);
  const q1 = (body) => bot(TB, Object.assign({ ver: '0.1.31' }, body));
  const NEW = Date.now() + 3600e3; // נוצר אחרי promoCut (שייקבע בקריאה הראשונה ל-promoQ)
  const R1 = 'p' + 'r'.repeat(8), R2 = 'p' + 's'.repeat(8);
  before(async () => {
    TB = (await ok('cxBotTok', MB, { op: 'new' })).token;
    const d = adm(), b = d.batch(), fut = BOT.addDays(today, 30);
    b.set(D('push_tokens/' + MB), { pushTokens: ['tokB'] });
    b.set(D('prod/p1'), { name: 'קולה', barcode: '7290000000017', cx: '101' });
    b.set(D('cxItem/101'), { c: '101', pid: 'p1', st: 'link' });
    b.set(D('prod/p2'), { name: 'במבה', barcode: '7290000000024' }); // בלי cx – לפי הברקוד בקטלוג האחרון
    b.set(D('cxcfg/seenBc'), { s: '7290000000024\t102\n7290000000031\t103' });
    b.set(D('prod/p3'), { name: 'חדש', barcode: '7290000009999', cx: '900001' });
    b.set(D('cxItem/900001'), { c: '900001', pid: 'p3', nw: true }); // עוד לא בכספית
    const P = (id, o) => { const v = Object.assign({ on: true, cx: 'q', at: 1, upd: 5, pids: ['p1'], crAt: NEW }, o); if (v.crAt === null) delete v.crAt; b.set(D('promo/' + id), v); };
    P('a1', { n: 'קולה 2 ב-12', type: 'nForX', cnt: 2, price: 1200, at: 1 });
    P('a2', { n: 'במבה 10%', type: 'pct', pct: 10, pids: ['p2', 'p1'], from: fut, to: BOT.addDays(fut, 10), at: 2 });
    P('a3', { n: 'קולה ב-5', type: 'fixed', price: 500, at: 3 });
    P('m1', { n: 'לפי קטגוריה', type: 'pct', pct: 5, pids: [], cats: ['c1'], at: 4 });
    P('m2', { n: 'סל', type: 'basket', minAmt: 100, pct: 5, at: 5 });
    P('m3', { n: 'מוצר חדש', type: 'fixed', price: 300, pids: ['p3'], at: 6 });
    P('m4', { n: 'מועדון', type: 'fixed', price: 300, clubOnly: true, at: 7 });
    P('o1', { n: 'כבוי', type: 'fixed', price: 300, on: false, at: 8 });
    P('o2', { n: 'נגמר', type: 'fixed', price: 300, to: BOT.addDays(today, -1), at: 9 });
    P('z1', { n: 'כבר הועבר', type: 'fixed', price: 300, cx: 'ok', at: 10 });
    // ישנים (תיקון בודק 1): מתאימים בדיוק להעברה, אבל נוצרו לפני ההפעלה – בלי crAt / crAt לפני promoCut
    P('q1', { n: 'ישן שנערך', type: 'fixed', price: 400, at: 11, crAt: null });
    P('q2', { n: 'ישן עם תאריך', type: 'fixed', price: 400, at: 12, crAt: 5 });
    await b.commit();
  });

  it('pqPlan / pqNew: מיפוי סוגים, ברירת מחדל לתאריך סיום (+שנה), מחיר באגורות, סיבות לטיפול ידני; "חדש" רק crAt ≥ promoCut', () => {
    const t = '2026-12-07', pl = (p, c) => BOT.pqPlan('x', Object.assign({ n: 'מ', on: true, pids: ['a'] }, p), t, c || ['7']);
    assert.deepEqual(pl({ type: 'fixed', price: 1990 }).x, { id: 'x', n: 'מ', k: 'fixed', buy: 1, val: 19.9, dt: 'ש"ח', from: '07/12/2026', to: '07/12/2027', items: ['7'] });
    assert.deepEqual([pl({ type: 'nForX', n: 3, price: 1000 }).why, pl({ type: 'nForX', cnt: 3, price: 1000 }).x.buy], ['name', 3], 'נתון ישן: n = הכמות ובלי שם → ידני');
    assert.equal(pl({ type: 'pct', pct: 12.5, from: '2026-12-01', to: '2026-12-31' }).x.from, '07/12/2026');
    assert.equal(pl({ type: 'pct', pct: 100 }).why, 'value');
    assert.equal(pl({ type: 'bxgy' }).why, 'type');
    assert.equal(pl({ type: 'fixed', price: 0 }).why, 'value');
    assert.equal(pl({ type: 'fixed', price: 5, maxPerCust: 2 }).why, 'limit');
    assert.equal(pl({ type: 'fixed', price: 5, custGrp: 'g' }).why, 'club');
    assert.equal(pl({ type: 'fixed', price: 5 }, ['']).why, 'no-code');
    assert.equal(pl({ type: 'fixed', price: 5, pids: Array.from({ length: 31 }, (_, i) => 'p' + i) }, []).why, 'many-items');
    assert.deepEqual(pl({ type: 'fixed', price: 5, on: false }), { off: 'off' });
    assert.deepEqual(pl({ type: 'fixed', price: 5, to: '2026-12-06' }), { off: 'ended' });
    assert.equal(BOT.addYear('2028-02-29'), '2029-02-28');
    assert.deepEqual([BOT.pqNew({ crAt: 10 }, 10), BOT.pqNew({ crAt: 9 }, 10), BOT.pqNew({}, 10), BOT.pqNew({ crAt: 10 }, null), BOT.pqNew({ crAt: '11' }, 10)], [true, false, false, false, false]);
  });

  it('תיקון 1: promoCut נקבע פעם אחת (גם בשתי קריאות במקביל) ולא משתנה; ישנים → רק man "old" עם הסיבה, אף פעם לא list', async () => {
    assert.equal((await D('cxcfg/main').get()).get('promoCut'), undefined);
    const t0 = Date.now();
    const [ra, rb] = await Promise.all([q1({ op: 'promoQ', max: 0 }), q1({ op: 'promoQ', max: 0 })]);
    assert.deepEqual([ra.code, rb.code], [200, 200], JSON.stringify([ra.body, rb.body]));
    const cut = (await D('cxcfg/main').get()).get('promoCut');
    assert.ok(Number.isInteger(cut) && cut >= t0 && cut <= Date.now(), String(cut));
    await q1({ op: 'promoQ', max: 0 });
    assert.equal((await D('cxcfg/main').get()).get('promoCut'), cut, 'לא זז');
    const r = await q1({ op: 'promoQ', max: 10 });
    assert.ok(!r.body.list.some((x) => ['q1', 'q2'].includes(x.id)));
    const old = r.body.man.filter((x) => x.why === 'old');
    assert.deepEqual(old.map((x) => x.id).sort(), ['q1', 'q2']);
    assert.ok(old.every((x) => x.r === 'מבצע ישן – להוסיף בכספית ידנית אם צריך'));
    // גם אחרי עריכה / הדלקה באפליקציה (cx:'q', upd חדש) – עדיין ישן
    await D('promo/q1').update({ upd: 99, cx: 'q', on: true });
    assert.ok((await q1({ op: 'promoQ', max: 10 })).body.man.some((x) => x.id === 'q1' && x.why === 'old'));
    // ושרת לא מאפשר לרשום אותו (p)
    assert.equal((await q1({ op: 'promoMark', id: 'q1', st: 'p', nm: 'x', run: R1 })).body.reason, 'promo-old');
    assert.equal((await q1({ op: 'promoMark', id: 'q2', st: 'p', nm: 'x', run: R1 })).body.reason, 'promo-old');
    assert.equal((await D('cxPromo/q1').get()).exists, false);
  });

  it('promoQ: רק חדשים עם cx:q בלי רישום, עד max (הישן קודם, more); קוד מ-cxItem מקושר או מהברקוד; nw / קטגוריה / סל / מועדון → ידני; כבוי / נגמר → off', async () => {
    const r = await q1({ op: 'promoQ', max: 2 });
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.list.map((x) => [x.id, x.k, x.buy, x.val, x.dt, x.items.join(',')]), [['a1', 'nForX', 2, 12, 'ש"ח', '101'], ['a2', 'pct', 1, 10, 'אחוז הנחה', '102,101']]);
    assert.equal(r.body.more, 2, 'a3 ו-m3 – מעבר למגבלה, בלי לקרוא מוצרים'); assert.equal(r.body.off, 2); assert.equal(r.body.ed, 0);
    assert.deepEqual(r.body.man.map((x) => x.id + ':' + x.why).sort(), ['m1:cats', 'm2:type', 'm4:club', 'q1:old', 'q2:old']);
    const r10 = await q1({ op: 'promoQ', max: 10 });
    assert.deepEqual(r10.body.list.map((x) => x.id), ['a1', 'a2', 'a3']);
    assert.deepEqual(r10.body.man.map((x) => x.id + ':' + x.why).sort(), ['m1:cats', 'm2:type', 'm3:no-code', 'm4:club', 'q1:old', 'q2:old']);
    assert.equal((await q1({ op: 'promoQ', max: BOT.PQ_MAX + 1 })).body.reason, 'bad-max'); // 0.1.32: PQ_MAX = 300 (בלי מגבלת מספר)
    assert.equal((await q1({ op: 'promoQ', max: 1, x: 1 })).body.reason, 'bad-field');
  });

  it('תיקון 6: promoQ עם ids – רק המבצעים שאושרו (ונבדקים שוב); ids לא תקין → bad-ids', async () => {
    const r = await q1({ op: 'promoQ', max: 3, ids: ['a3', 'q1', 'zz'] });
    assert.deepEqual(r.body.list.map((x) => x.id), ['a3']);
    assert.deepEqual(r.body.man.map((x) => x.id + ':' + x.why), ['q1:old'], 'ישן לא הופך לחדש גם אם אושר');
    for (const ids of [[], 'a1', ['a b'], Array.from({ length: BOT.PQ_MAX + BOT.PQ_CL + 1 }, (_, i) => 'x' + i)]) assert.equal((await q1({ op: 'promoQ', max: 3, ids })).body.reason, 'bad-ids', JSON.stringify(ids));
  });

  it('promoMark: run חובה; p רק פעם אחת; d רק אחרי p, cx → ok; עריכה אחרי d → "ed" (שונה אחרי ההעברה); x משחרר; נערך בין p ל-d → ed; לא מוחק כלום', async () => {
    const mk = (id, st, run) => q1({ op: 'promoMark', id, st, nm: 'שם', run: run || R1 });
    assert.equal((await q1({ op: 'promoMark', id: 'a1', st: 'p', nm: 'שם' })).body.reason, 'bad-mark', 'בלי run');
    assert.equal((await mk('a1', 'd')).body.reason, 'promo-not-claimed');
    assert.equal((await mk('a1', 'p')).code, 200);
    assert.equal((await mk('a1', 'p')).body.reason, 'promo-claimed');
    let r = await q1({ op: 'promoQ', max: 3 });
    assert.equal(r.body.busy, 1, 'p צעיר – ריצה באמצע: לא נוגעים, לא ב-list ולא ב-cl');
    assert.ok(!r.body.list.some((x) => x.id === 'a1') && !r.body.cl.length);
    assert.equal((await q1({ op: 'promoMark', id: 'a1', st: 'd', nm: 'שם', run: R1, xid: '9001' })).code, 200); // שלב 3 (תוסף 0.1.58): d עם מזהה המבצע בכספית
    assert.equal((await mk('a1', 'd')).body.dup, true);
    assert.equal((await D('promo/a1').get()).get('cx'), 'ok');
    assert.equal((await D('cxPromo/a1').get()).get('st'), 'd');
    assert.equal((await D('cxPromo/a1').get()).get('xid'), '9001');
    await D('promo/a1').update({ cx: 'q', upd: 9 }); // נערך באפליקציה אחרי ההעברה
    r = await q1({ op: 'promoQ', max: 3 });
    assert.equal(r.body.ed, 1); assert.ok(!r.body.list.some((x) => x.id === 'a1'));
    assert.equal((await D('promo/a1').get()).get('cx'), 'ed', 'הערה ב\': מסומן "שונה אחרי ההעברה", לא נשאר q');
    assert.equal((await q1({ op: 'promoQ', max: 3 })).body.ed, 0, 'כבר לא בתור');
    // x: שחרור, ואז אפשר לרשום שוב
    assert.equal((await mk('a3', 'x')).body.reason, 'promo-not-claimed');
    assert.equal((await mk('a3', 'p')).code, 200);
    assert.equal((await mk('a3', 'x')).code, 200);
    assert.equal((await mk('a3', 'p')).code, 200);
    await D('promo/a3').update({ upd: 77 }); // נערך בין p ל-d
    assert.equal((await mk('a3', 'd')).code, 200);
    assert.equal((await D('promo/a3').get()).get('cx'), 'ed', 'נערך מאז הרישום – לא ok אלא "שונה אחרי ההעברה"');
    // שלב 3 (תוסף 0.1.58): xid – רק עם d, ספרות בלבד; d חוזר משלים xid חסר ולא מחליף קיים
    const mx = (id, st, xid) => q1({ op: 'promoMark', id, st, nm: 'שם', run: R1, xid });
    assert.equal((await mx('a3', 'd', 'abc')).body.reason, 'bad-mark');
    assert.equal((await mx('a3', 'x', '77')).body.reason, 'bad-mark');
    assert.equal((await D('cxPromo/a3').get()).get('xid'), undefined);
    assert.equal((await mx('a3', 'd', '4501')).body.dup, true);
    assert.equal((await D('cxPromo/a3').get()).get('xid'), '4501');
    assert.equal((await mx('a3', 'd', '4502')).body.dup, true);
    assert.equal((await D('cxPromo/a3').get()).get('xid'), '4501', 'לא מחליף מזהה קיים');
    assert.equal((await mk('nope', 'p')).body.reason, 'no-promo');
    assert.equal((await mk('z1', 'p')).body.reason, 'promo-not-q');
    assert.equal((await mk('m2', 'p')).body.reason, 'promo-not-ready');
    assert.equal((await q1({ op: 'promoMark', id: 'a2', st: 'q', run: R1 })).body.reason, 'bad-mark');
    assert.equal((await q1({ op: 'promoMark', id: 'a2', st: 'm', run: R1 })).body.reason, 'bad-mark', 'm רק בבדיקת קריסה (rc)');
    assert.equal((await q1({ op: 'promoMark', id: 'a2', st: 'x', run: R1, rc: true })).body.reason, 'bad-mark');
    assert.equal((await D('promo/m1').get()).exists, true);
  });

  it('תיקון 3: x / d רק מאותה ריצה ואותו מחשב כמו p (בטרנזקציה); rc – רק על p ישן מאותו מחשב', async () => {
    const mk = (id, st, run, rc) => q1(Object.assign({ op: 'promoMark', id, st, nm: 'שם', run }, rc ? { rc: true } : {}));
    assert.equal((await mk('a2', 'p', R1)).code, 200);
    assert.equal((await mk('a2', 'x', R2)).body.reason, 'promo-not-owner');
    assert.equal((await mk('a2', 'd', R2)).body.reason, 'promo-not-owner');
    assert.equal((await mk('a2', 'd', R2, true)).body.reason, 'promo-not-owner', 'rc על p צעיר – לא');
    assert.equal((await D('cxPromo/a2').get()).get('st'), 'p');
    // מחשב אחר (אסימון חדש לעסק) – אותה ריצה, ובכל זאת לא
    TB = (await ok('cxBotTok', MB, { op: 'new' })).token;
    assert.equal((await mk('a2', 'x', R1)).body.reason, 'promo-not-owner');
    assert.equal((await mk('a2', 'd', R1)).body.reason, 'promo-not-owner');
    await D('cxPromo/a2').update({ at: Date.now() - BOT.PQ_STALE - 1000 }); // ישן
    assert.equal((await mk('a2', 'd', R2, true)).body.reason, 'promo-not-owner', 'rc – רק מאותו מחשב');
    assert.equal((await D('cxPromo/a2').get()).get('st'), 'p');
    assert.equal((await D('promo/a2').get()).get('cx'), 'q');
  });

  it('תיקון 4: p ישן לא חוסם – לא נספר ב-max, man "stale" + cl (מאותו מחשב); rc d / m; מנהל משחרר (promoRel) – רק תקוע', async () => {
    const dev = (await D('private/cxbot').get()).get('id');
    await D('cxPromo/a1').set({ st: 'p', nm: 'קולה 2 ב-12', at: Date.now() - BOT.PQ_STALE - 1000, run: R1, dev, pu: 5 }); // נתוני בדיקה: מדמים קריסה ישנה
    await D('promo/a1').update({ cx: 'q' });
    await D('cxPromo/a2').update({ dev });
    await D('cxPromo/m3').set({ st: 'p', nm: 'מוצר חדש', at: Date.now() - BOT.PQ_STALE - 1000, run: R1, dev: 'other', pu: 5 });
    const r = await q1({ op: 'promoQ', max: 1 });
    assert.equal(r.body.list.length, 0, 'a3 כבר הועבר (ed) – אין עוד חדשים; התקועים לא תופסים מקום');
    assert.deepEqual(r.body.cl.map((x) => x.id).sort(), ['a1', 'a2'], 'רק מהמחשב הזה');
    const st = r.body.man.filter((x) => x.why === 'stale');
    assert.deepEqual(st.map((x) => x.id).sort(), ['a1', 'a2', 'm3']);
    assert.equal(r.body.man[0].why, 'stale', 'תקועים בראש הרשימה'); assert.match(st[0].r, /לשחרר באפליקציה/);
    // max לא נתפס: מבצע חדש נוסף נכנס ל-list גם עם max 1
    await D('promo/a4').set({ n: 'עוד חדש', type: 'fixed', price: 250, on: true, cx: 'q', at: 20, upd: 1, pids: ['p1'], crAt: NEW });
    assert.deepEqual((await q1({ op: 'promoQ', max: 1 })).body.list.map((x) => x.id), ['a4']);
    // בדיקת קריסה: a2 נמצא בשם → d (rc); a1 לא נמצא → m (rc)
    assert.equal((await q1({ op: 'promoMark', id: 'a2', st: 'd', run: R2, rc: true })).code, 200);
    assert.equal((await D('promo/a2').get()).get('cx'), 'ok');
    assert.equal((await q1({ op: 'promoMark', id: 'a1', st: 'm', run: R2, rc: true })).code, 200);
    const r2 = await q1({ op: 'promoQ', max: 1 });
    assert.ok(r2.body.man.some((x) => x.id === 'a1' && x.why === 'check' && /ידנית/.test(x.r))); assert.ok(!r2.body.cl.some((x) => x.id === 'a1'));
    // האפליקציה: info מציג תקועים; מנהל משחרר; עובד / עסק אחר – לא
    const i = await ok('cxBotTok', MB, { op: 'info' });
    assert.deepEqual(i.pstuck.map((x) => x.id + ':' + x.st).sort(), ['a1:m', 'm3:p']);
    assert.equal((await call('cxBotTok', E1, { op: 'promoRel', id: 'a1' })).reason, 'manager-only');
    assert.equal((await call('cxBotTok', MGR, { op: 'promoRel', id: 'a1' })).reason, 'promo-not-stuck', 'עסק אחר – אין רישום אצלו');
    assert.equal((await ok('cxBotTok', MB, { op: 'promoRel', id: 'a1' })).ok, true);
    assert.equal((await D('cxPromo/a1').get()).get('st'), 'x');
    assert.equal((await D('cxPromo/a1').get()).get('relBy'), MB);
    await D('cxPromo/a4').set({ st: 'p', nm: 'x', at: Date.now(), run: R1, dev, pu: 1 });
    assert.equal((await call('cxBotTok', MB, { op: 'promoRel', id: 'a4' })).reason, 'promo-not-stuck', 'p צעיר – ריצה אולי עדיין רצה');
    assert.equal((await call('cxBotTok', MB, { op: 'promoRel', id: 'a b' })).reason, 'bad-id');
    assert.equal((await call('cxBotTok', MB, { op: 'promoRel', id: 'a1', x: 1 })).reason, 'bad-field');
    // אחרי שחרור: חוזר להיות מועמד (התוסף יחפש בשם לפני יצירה)
    assert.ok((await q1({ op: 'promoQ', max: 3 })).body.list.some((x) => x.id === 'a1'));
  });

  it('report promo: נשמר pp (מספרים בלבד); אזעקה → התראה למנהל בעברית; קלט פגום נדחה', async () => {
    const run = 'p' + 'z'.repeat(9);
    assert.equal((await q1({ op: 'report', kind: 'promo', run, st: 'ok', n: { ok: 2, man: 1, zz: 5 } })).code, 200);
    assert.deepEqual((await D('private/cxbot').get()).get('pp').n, { ok: 2, man: 1 });
    PUSH.length = 0;
    const r = await bot(TB, { op: 'report', ver: '0.1.31', kind: 'promo', run, st: 'alarm', c: 'promo-push-alarm', n: {} }, { o: { send } });
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.equal((await D('private/cxbot').get()).get('pp').st, 'alarm');
    assert.ok(PUSH.some((m) => /מבצעים/.test(JSON.stringify(m))), JSON.stringify(PUSH));
    assert.equal((await q1({ op: 'report', kind: 'promo', run, st: 'weird' })).body.reason, 'bad-report');
  });
});

describe('רובוט כספית – 0.1.32 העברה אוטומטית של מבצעים (promoQ / promoMark auto, promoAutoOff, cxBotTok promoAuto)', () => {
  let TB;
  const D = (k) => adm().doc(`b/${B}/${k}`);
  const FV = () => require(require.resolve('firebase-admin/firestore', { paths: [FN] })).FieldValue;
  const q1 = (body) => bot(TB, Object.assign({ ver: '0.1.32' }, body));
  const NEW = Date.now() + 7200e3;
  const RA = 'a' + 'q'.repeat(9), RB = 'a' + 'w'.repeat(9);
  const IDS = Array.from({ length: 12 }, (_, i) => 'au' + String(i).padStart(2, '0'));
  before(async () => {
    TB = (await ok('cxBotTok', MB, { op: 'new' })).token;
    const b = adm().batch();
    IDS.forEach((id, i) => b.set(D('promo/' + id), { n: 'אוטו ' + i, type: 'fixed', price: 300 + i, on: true, cx: 'q', at: 100 + i, upd: 1, pids: ['p1'], crAt: NEW }));
    b.set(D('promo/aold'), { n: 'ישן אוטו', type: 'fixed', price: 300, on: true, cx: 'q', at: 99, upd: 1, pids: ['p1'], crAt: 5 });
    b.set(D('cxcfg/main'), { promoAutoOff: FV().delete(), promoAuto: FV().delete(), promoAutoOn: FV().delete() }, { merge: true }); // האזעקה מהבדיקה הקודמת – מתחילים מברירת המחדל
    await b.commit();
  });

  it('ברירת מחדל – פועל; promoQ auto: כל התור בלי מגבלת מספר (12 > 10 הישן), בלי ids; ישן – לעולם לא list; max עד 300', async () => {
    const r = await q1({ op: 'promoQ', max: BOT.PQ_MAX, auto: true });
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.equal(r.body.auto, true); assert.equal(r.body.pauto.on, true); assert.equal(r.body.pauto.off, null);
    const ids = r.body.list.map((x) => x.id);
    assert.ok(IDS.every((id) => ids.includes(id)), JSON.stringify(ids));
    assert.ok(!ids.includes('aold') && r.body.man.some((x) => x.id === 'aold' && x.why === 'old'), 'ישן → man old');
    assert.ok(!r.body.more);
    assert.equal((await q1({ op: 'promoQ', max: 3, auto: true, ids: ['au00'] })).body.reason, 'bad-ids', 'auto – בלי ids');
    assert.equal((await q1({ op: 'promoQ', max: 3, auto: 1 })).body.reason, 'bad-ids');
    assert.equal((await q1({ op: 'promoMark', id: 'aold', st: 'p', nm: 'x', run: RA, auto: true })).body.reason, 'promo-old', 'ישן – גם באוטומטי');
    assert.equal((await q1({ op: 'promoMark', id: 'au00', st: 'd', nm: 'x', run: RA, auto: true })).body.reason, 'bad-mark', 'auto רק ב-p');
    const i = await ok('cxBotTok', MB, { op: 'info' });
    assert.deepEqual([i.pauto.on, i.pauto.en, i.pauto.off], [true, true, null]);
  });

  it('אזעקה → promoAutoOff (סיבה, זמן, ריצה, aid) + התראה; התשובה מחזירה aid; אחריה הכול עצור – גם בלי auto (לחיצה / תוסף ישן); אזעקה נוספת נרשמת ב-more ומתריעה; שליחה חוזרת – לא כפולה', async () => {
    assert.equal((await q1({ op: 'promoMark', id: 'au00', st: 'p', nm: 'אוטו 0', run: RA, auto: true })).code, 200);
    PUSH.length = 0; // ליקוי 2: בלי למחוק את cxbot.watch – הבדיקה הקודמת כבר שלחה promo-alarm היום, ובכל זאת מתריעים
    const t0 = Date.now(), A1 = 'h' + 'a'.repeat(9);
    const r = await bot(TB, { op: 'report', ver: '0.1.32', kind: 'promo', run: RA, st: 'alarm', c: 'promo-push-alarm', auto: true, aid: A1, n: { ok: 1, man: 2, stk: 1, left: 3, zz: 1 } }, { o: { send } });
    assert.equal(r.code, 200, JSON.stringify(r.body)); assert.equal(r.body.aid, A1, 'השרת מאשר שרשם את האזעקה');
    const off = (await D('cxcfg/main').get()).get('promoAutoOff');
    assert.deepEqual([off.c, off.run, off.id, off.n, off.more], ['promo-push-alarm', RA, A1, 1, []]); assert.ok(off.at >= t0);
    assert.ok(PUSH.some((m) => /כבויה עד שתפעילו/.test(JSON.stringify(m))), JSON.stringify(PUSH).slice(0, 300));
    assert.deepEqual((await D('private/cxbot').get()).get('pa').n, { ok: 1, man: 2, stk: 1, left: 3 });
    const q = await q1({ op: 'promoQ', max: BOT.PQ_MAX, auto: true });
    assert.deepEqual([q.body.auto, q.body.halted, q.body.list.length, q.body.cl.length, q.body.pauto.on, q.body.pauto.off.c], [false, true, 0, 0, false, 'promo-push-alarm']);
    assert.equal((await q1({ op: 'promoMark', id: 'au01', st: 'p', nm: 'x', run: RB, auto: true })).body.reason, 'promo-halted');
    // ליקוי 1: הלחיצה הידנית (בלי auto) ותוסף ישן (0.1.31) – גם עצורים
    const qm = await q1({ op: 'promoQ', max: 3, ids: ['au01'] });
    assert.deepEqual([qm.body.halted, qm.body.list.length], [true, 0]);
    assert.equal((await q1({ op: 'promoMark', id: 'au01', st: 'p', nm: 'x', run: RB })).body.reason, 'promo-halted');
    assert.equal((await bot(TB, { op: 'promoMark', ver: '0.1.31', id: 'au01', st: 'p', nm: 'x', run: RB })).body.reason, 'promo-halted');
    assert.equal((await bot(TB, { op: 'promoQ', ver: '0.1.31', max: 3 })).body.list.length, 0);
    assert.equal((await D('cxPromo/au01').get()).exists, false);
    // סיום מבצע שכבר נרשם לפני העצירה (d) – מותר
    assert.equal((await q1({ op: 'promoMark', id: 'au00', st: 'd', nm: 'x', run: RA })).code, 200);
    // ליקוי 3: אזעקה נוספת בזמן העצירה – נרשמת (more, n) ומתריעה שוב
    PUSH.length = 0;
    const A2 = 'h' + 'b'.repeat(9);
    const r2 = await bot(TB, { op: 'report', ver: '0.1.32', kind: 'promo', run: RB, st: 'alarm', c: 'promo-mark', aid: A2, n: {} }, { o: { send } });
    assert.equal(r2.body.aid, A2);
    let o2 = (await D('cxcfg/main').get()).get('promoAutoOff');
    assert.deepEqual([o2.run, o2.n, o2.more.map((a) => [a.id, a.c, a.run])], [RA, 2, [[A2, 'promo-mark', RB]]]);
    assert.ok(PUSH.length >= 1, 'התראה גם על האזעקה השנייה');
    // שליחה חוזרת של אותה אזעקה – לא נרשמת שוב ולא מתריעה, אבל מאושרת (aid)
    PUSH.length = 0;
    const r3 = await bot(TB, { op: 'report', ver: '0.1.32', kind: 'promo', run: RB, st: 'alarm', c: 'promo-mark', aid: A2, n: {} }, { o: { send } });
    assert.equal(r3.body.aid, A2); assert.equal(PUSH.length, 0);
    o2 = (await D('cxcfg/main').get()).get('promoAutoOff'); assert.equal(o2.n, 2);
    // תוסף ישן (בלי aid) – מזהה הריצה
    const r4 = await q1({ op: 'report', kind: 'promo', run: 'p' + 'c'.repeat(9), st: 'alarm', c: 'promo-push-alarm', n: {} });
    assert.equal(r4.body.aid, 'p' + 'c'.repeat(9));
    assert.equal((await q1({ op: 'report', kind: 'promo', run: RB, st: 'ok', aid: A2, n: {} })).body.reason, 'bad-report', 'aid רק באזעקה');
    const i = await ok('cxBotTok', MB, { op: 'info' });
    assert.deepEqual([i.pauto.on, i.pauto.off.c, i.pauto.off.n, i.pauto.off.more.map((a) => a.id), i.pa.st], [false, 'promo-push-alarm', 3, [A2, 'p' + 'c'.repeat(9)], 'alarm']);
  });

  it('cxBotTok promoAuto – מנהל בלבד; on:true = הפעלה מחדש (מנקה את העצירה, onAt); on:false = כבוי; עסק אחר לא מושפע', async () => {
    assert.equal((await call('cxBotTok', E1, { op: 'promoAuto', on: true })).reason, 'manager-only');
    assert.equal((await call('cxBotTok', MB, { op: 'promoAuto', on: 'yes' })).reason, 'bad-on');
    assert.equal((await call('cxBotTok', MB, { op: 'promoAuto', on: true, x: 1 })).reason, 'bad-field');
    assert.ok((await D('cxcfg/main').get()).get('promoAutoOff'), 'עדיין עצור');
    const t0 = Date.now();
    const r = await ok('cxBotTok', MB, { op: 'promoAuto', on: true });
    assert.deepEqual([r.ok, r.pauto.on, r.pauto.off], [true, true, null]); assert.ok(r.pauto.onAt >= t0);
    const c = (await D('cxcfg/main').get()).data();
    assert.equal(c.promoAutoOff, undefined); assert.equal(c.promoAutoOn.by, MB); assert.ok(Number.isInteger(c.promoCut), 'promoCut לא נגע');
    // ליקוי 4: מזהי האזעקות שנוקו – התוסף מבטל עצירה מקומית רק לפיהם
    const A1 = 'h' + 'a'.repeat(9), A2 = 'h' + 'b'.repeat(9);
    assert.deepEqual(c.promoAutoOn.ids, [A1, A2, 'p' + 'c'.repeat(9)]); assert.deepEqual(r.pauto.clr, [A1, A2, 'p' + 'c'.repeat(9)]);
    // שליחה חוזרת של אזעקה שכבר נוקתה – לא עוצרת שוב
    const rr = await q1({ op: 'report', kind: 'promo', run: RB, st: 'alarm', c: 'promo-mark', aid: A2, n: {} });
    assert.equal(rr.body.aid, A2); assert.equal((await D('cxcfg/main').get()).get('promoAutoOff'), undefined);
    assert.equal((await q1({ op: 'promoQ', max: BOT.PQ_MAX, auto: true })).body.auto, true);
    assert.equal((await q1({ op: 'promoMark', id: 'au01', st: 'p', nm: 'x', run: RB, auto: true })).code, 200, 'אחרי ההפעלה מחדש – מותר');
    // כיבוי ידני
    const r2 = await ok('cxBotTok', MB, { op: 'promoAuto', on: false });
    assert.deepEqual([r2.pauto.on, r2.pauto.en, r2.pauto.off], [false, false, null]);
    assert.equal((await q1({ op: 'promoQ', max: BOT.PQ_MAX, auto: true })).body.auto, false);
    assert.equal((await q1({ op: 'promoMark', id: 'au02', st: 'p', nm: 'x', run: RB, auto: true })).body.reason, 'promo-auto-off');
    assert.equal((await q1({ op: 'promoQ', max: 3, ids: ['au02'] })).body.list.length, 1, 'מתג כבוי (בלי אזעקה) – הלחיצה מותרת');
    // מנהל של עסק אחר – רק אצלו
    await ok('cxBotTok', MGR, { op: 'promoAuto', on: true });
    assert.equal((await D('cxcfg/main').get()).get('promoAuto'), false, 'העסק הזה לא השתנה');
    assert.equal((await adm().doc(`b/${A}/cxcfg/main`).get()).get('promoAuto'), true);
    await ok('cxBotTok', MB, { op: 'promoAuto', on: true });
    assert.equal((await q1({ op: 'promoQ', max: BOT.PQ_MAX, auto: true })).body.auto, true);
    assert.deepEqual(BOT.pqAuto(null), { on: true, en: true, off: null, onAt: null, clr: [] }, 'ברירת מחדל – פועל');
    // ליקוי 2: אזעקה חדשה אחרי הפעלה מחדש, באותו יום – מתריעה
    PUSH.length = 0;
    await bot(TB, { op: 'report', ver: '0.1.32', kind: 'promo', run: RB, st: 'alarm', c: 'promo-push-alarm', aid: 'h' + 'd'.repeat(9), n: {} }, { o: { send } });
    assert.ok(PUSH.length >= 1);
    await ok('cxBotTok', MB, { op: 'promoAuto', on: true });
  });

  it('promoCut נקבע גם בריצה האוטומטית הראשונה (עסק שעוד לא לחץ) ולא זז אחר כך', async () => {
    const ref = adm().doc(`b/${A}/cxcfg/main`);
    await ref.set({ promoCut: FV().delete() }, { merge: true });
    const TA = (await ok('cxBotTok', MGR, { op: 'new' })).token;
    const t0 = Date.now();
    const r = await bot(TA, { op: 'promoQ', ver: '0.1.32', max: BOT.PQ_MAX, auto: true });
    assert.equal(r.code, 200, JSON.stringify(r.body));
    const cut = (await ref.get()).get('promoCut');
    assert.ok(Number.isInteger(cut) && cut >= t0, String(cut));
    await bot(TA, { op: 'promoQ', ver: '0.1.32', max: 0, auto: true });
    assert.equal((await ref.get()).get('promoCut'), cut);
  });

  it('סבב בדיקה 2: ההתראה נכשלה → בלי aid בתשובה, al חסר; השליחה החוזרת מתריעה פעם אחת ומסמנת al; שליחה שלישית – בלי התראה', async () => {
    const cfg = () => D('cxcfg/main').get().then((x) => x.get('promoAutoOff'));
    const AF = 'h' + 'f'.repeat(9);
    let n = 0;
    const alertBad = async () => { n++; throw new Error('push down'); };
    const r1 = await bot(TB, { op: 'report', ver: '0.1.32', kind: 'promo', run: RB, st: 'alarm', c: 'promo-push-alarm', aid: AF, n: {} }, { o: { send, alert: alertBad } });
    assert.notEqual(r1.code, 200, JSON.stringify(r1.body)); assert.equal(n, 1);
    let off = await cfg();
    assert.ok(off.ids.includes(AF), 'העצירה נרשמה'); assert.ok(!(off.al || []).includes(AF));
    assert.equal((await q1({ op: 'promoMark', id: 'au03', st: 'p', nm: 'x', run: RB })).body.reason, 'promo-halted', 'עצור גם בלי ההתראה');
    PUSH.length = 0;
    const r2 = await bot(TB, { op: 'report', ver: '0.1.32', kind: 'promo', run: RB, st: 'alarm', c: 'promo-push-alarm', aid: AF, n: {} }, { o: { send } });
    assert.equal(r2.code, 200, JSON.stringify(r2.body)); assert.equal(r2.body.aid, AF);
    assert.ok(PUSH.length >= 1, 'ההתראה שחסרה נשלחה');
    off = await cfg(); assert.ok(off.al.includes(AF)); assert.equal(off.n, 1, 'לא נספרה פעמיים');
    PUSH.length = 0;
    const r3 = await bot(TB, { op: 'report', ver: '0.1.32', kind: 'promo', run: RB, st: 'alarm', c: 'promo-push-alarm', aid: AF, n: {} }, { o: { send } });
    assert.equal(r3.body.aid, AF); assert.equal(PUSH.length, 0, 'בלי התראה כפולה');
    await ok('cxBotTok', MB, { op: 'promoAuto', on: true });
  });

  it('סבב בדיקה 2: 25 אזעקות בעצירה אחת – פרטים עד 20, כל המזהים נשמרים ונוקים בהפעלה מחדש; promoQ { aid } → clr; ids מלא (300) → בלי aid (ניסיון חוזר)', async () => {
    const aids = Array.from({ length: 25 }, (_, i) => 'hm' + String(i).padStart(8, '0'));
    for (const aid of aids) assert.equal((await bot(TB, { op: 'report', ver: '0.1.32', kind: 'promo', run: RB, st: 'alarm', c: 'promo-push-alarm', aid, n: {} }, { o: { send } })).body.aid, aid);
    const off = (await D('cxcfg/main').get()).get('promoAutoOff');
    assert.deepEqual([off.n, off.more.length, off.ids.length, off.al.length], [25, 20, 25, 25]);
    const i = await ok('cxBotTok', MB, { op: 'info' });
    assert.deepEqual([i.pauto.off.n, i.pauto.off.more.length], [25, 20]);
    assert.deepEqual((await q1({ op: 'promoQ', max: 0, auto: true, aid: aids[0] })).body.pauto.clr, [], 'עוד לא נוקה');
    await ok('cxBotTok', MB, { op: 'promoAuto', on: true });
    const c = (await D('cxcfg/main').get()).data();
    assert.ok(aids.every((a) => c.promoAutoClr.includes(a)), 'כל ה-25 נוקו'); assert.equal(c.promoAutoOn.ids.length, 25);
    for (const a of [aids[0], aids[24]]) assert.deepEqual((await q1({ op: 'promoQ', max: 0, auto: true, aid: a })).body.pauto.clr, [a]);
    assert.deepEqual((await q1({ op: 'promoQ', max: 0, auto: true, aid: 'hnope12345' })).body.pauto.clr, []);
    assert.equal((await q1({ op: 'promoQ', max: 0, auto: true, aid: 'a b' })).body.reason, 'bad-ids');
    // ids מלא: עצירה עם 300 מזהים – אזעקה חדשה נספרת, לא מאושרת (התוסף ממשיך לשלוח)
    const full = Array.from({ length: 300 }, (_, k) => 'hz' + String(k).padStart(8, '0'));
    await D('cxcfg/main').set({ promoAutoOff: { at: Date.now(), c: 'promo-push-alarm', run: RB, id: full[0], more: [], n: 300, ids: full, al: full } }, { merge: true });
    const rf = await bot(TB, { op: 'report', ver: '0.1.32', kind: 'promo', run: RB, st: 'alarm', c: 'promo-push-alarm', aid: 'hextra1234', n: {} }, { o: { send } });
    assert.equal(rf.code, 200); assert.equal(rf.body.aid, undefined);
    const o2 = (await D('cxcfg/main').get()).get('promoAutoOff'); assert.deepEqual([o2.n, o2.ids.length], [301, 300]);
    await ok('cxBotTok', MB, { op: 'promoAuto', on: true });
    // אחרי ההפעלה מחדש – השליחה החוזרת פותחת עצירה חדשה (נרשמת ומאושרת), כך שהפעלה מחדש תנקה אותה
    const rg = await bot(TB, { op: 'report', ver: '0.1.32', kind: 'promo', run: RB, st: 'alarm', c: 'promo-push-alarm', aid: 'hextra1234', n: {} }, { o: { send } });
    assert.equal(rg.body.aid, 'hextra1234');
    await ok('cxBotTok', MB, { op: 'promoAuto', on: true });
    assert.deepEqual((await q1({ op: 'promoQ', max: 0, auto: true, aid: 'hextra1234' })).body.pauto.clr, ['hextra1234']);
  });
});

describe('רובוט כספית – שלב 3: ייבוא מבצעים מכספית (promoIn)', () => {
  let TI;
  const D = (k) => adm().doc(`b/${B}/${k}`);
  const pin = (body) => bot(TI, Object.assign({ ver: '0.1.60', op: 'promoIn' }, body));
  const it0 = (xid, o) => Object.assign({ xid, act: true, nm: 'מבצע ' + xid, dt: 'Fix', tiers: 1, grp: false, cust: false, tm: false, sel: false, wt: false, pad: false, hbc: false, aw: true, mba: 1, unk: 0, bm: 'mul', qty: 2, val: 12, from: '', to: '', it: [{ c: '201' }] }, o);
  const ITEMS = () => [
    it0('701'),
    it0('702', { it: [{ c: '201' }, { c: '203' }] }), // 203 – שני מוצרים עם אותו קוד → לא מותאם; המבצע חל על 201 (28.12.2026)
    it0('703', { qty: 1, val: 5.9, it: [{ c: '202', b: '7290000002020' }, { b: '7290000004040' }] }), // 202 לא חי (nw) → ברקוד; bcx
    it0('704', { nm: 'מבצע מהאפליקציה' }), // הועבר מהאפליקציה – קישור בשם
    it0('705', { nm: 'שם' }), // שני cxPromo d בשם הזה (מהבדיקות הקודמות) → ספק
    it0('706', { act: false }),
    it0('707', { tiers: 2 }),
    it0('708', { from: BOT.addDays(today, 5) }),
    it0('999'),
  ];
  const IDS = ['701', '702', '703', '704', '705', '706', '707', '708', '999'];
  const R1 = 'pin' + 'a'.repeat(6), R2 = 'pin' + 'b'.repeat(6), R3 = 'pin' + 'c'.repeat(6), R4 = 'pin' + 'd'.repeat(6), R5 = 'pin' + 'e'.repeat(6);
  const APP = { n: 'מבצע מהאפליקציה', type: 'fixed', price: 700, pids: ['x1'], on: true, cx: 'ok', at: 3, crAt: 3 };
  const OTHER = { n: 'לא מיובא', type: 'pct', pct: 5, pids: ['x1'], on: true, at: 4 };
  before(async () => {
    TI = (await ok('cxBotTok', MB, { op: 'new' })).token;
    const b = adm().batch();
    b.set(D('prod/x1'), { name: 'א', cx: '201' }); b.set(D('cxItem/201'), { c: '201', pid: 'x1' });
    b.set(D('prod/x2'), { name: 'ב', cx: '202', barcode: '7290000002020' }); b.set(D('cxItem/202'), { c: '202', pid: 'x2', nw: true });
    b.set(D('prod/x3a'), { name: 'ג1', cx: '203' }); b.set(D('prod/x3b'), { name: 'ג2', cx: '203' }); b.set(D('cxItem/203'), { c: '203', pid: 'x3a' });
    b.set(D('prod/x4'), { name: 'ד', barcode: '7290000000000', bcx: ['7290000004040'] });
    b.set(D('cxPromo/ap1'), { st: 'd', nm: 'מבצע מהאפליקציה', at: 1, run: 'r', dev: 'd' });
    b.set(D('promo/ap1'), APP);
    b.set(D('promo/cx_999'), OTHER);
    await b.commit();
  });
  const snapAll = { ids: IDS, tot: IDS.length, full: true };

  it('ריצה יבשה (ברירת מחדל): רק סופר – לא נכתב כלום (promo, cxPromoX, cxPromo)', async () => {
    const r = await pin({ run: R1, items: ITEMS(), snap: snapAll });
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.equal(r.body.dry, true);
    const n = r.body.n;
    assert.deepEqual([n.new, n.link, n.amb, n.off, n.conf, n.ro, n.miss, n.upd, n.same], [5, 1, 1, 1, 1, 1, 1, 0, 0], JSON.stringify(n));
    assert.equal((await D('promo/cx_701').get()).exists, false);
    assert.equal((await adm().collection(`b/${B}/cxPromoX`).get()).size, 0);
    assert.equal((await D('cxPromo/ap1').get()).get('xid'), undefined);
    assert.equal((await ok('cxBotTok', MB, { op: 'info' })).piDry, true);
  });

  it('promoRaw: מבנה מבצע מורכב נשמר ב-cxPromoRaw (גם בריצה יבשה), סגור לאפליקציה; קלט לא תקין נדחה; promoIn מודיע raw:1', async () => {
    assert.equal((await pin({ run: R1, items: ITEMS(), snap: snapAll })).body.raw, 1);
    const go = (raw) => bot(TI, { ver: '0.1.60', op: 'promoRaw', run: R1, raw });
    const r = await go([{ xid: '703', s: '{"nt":2}' }]);
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.equal((await D('cxPromoRaw/703').get()).get('s'), '{"nt":2}');
    for (const bad of [[], [{ xid: 'x', s: '{}' }], [{ xid: '1', s: 'לא' }], [{ xid: '1', s: '[]' }], [{ xid: '1', s: '{}', z: 1 }], [{ xid: '1', s: '{"a":"' + 'x'.repeat(8000) + '"}' }]]) assert.equal((await go(bad)).code, 400);
    assert.equal((await D('promo/cx_703').get()).exists, false);
  });

  it('כתיבה: סוג 1 מותאם → חל בקופה; התאמה חלקית / מדרגות → לצפייה; עתידי → כבוי; קישור בשם; ספק / לא פעיל / רשומה לא מיובאת – לא נוגעים', async () => {
    assert.equal((await call('cxBotTok', E1, { op: 'promoInDry', on: false })).status !== 'OK', true, 'לא עובד');
    assert.equal((await ok('cxBotTok', MB, { op: 'promoInDry', on: false })).piDry, false);
    const r = await pin({ run: R1, items: ITEMS(), snap: snapAll });
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.equal(r.body.dry, false);
    assert.deepEqual([r.body.n.new, r.body.n.link, r.body.n.amb, r.body.n.off, r.body.n.conf, r.body.n.ro, r.body.n.miss], [5, 1, 1, 1, 1, 1, 1]);
    const p = async (id) => (await D('promo/' + id).get()).data();
    const a = await p('cx_701');
    assert.deepEqual([a.src, a.xid, a.type, a.cnt, a.price, a.on, a.ro, a.pids.join(), a.n], ['cx', '701', 'nForX', 2, 1200, true, false, 'x1', 'מבצע 701']);
    assert.ok(!('crAt' in a) && !('cx' in a), 'בלי crAt ובלי cx:q');
    const b2 = await p('cx_702');
    assert.deepEqual([b2.type, b2.ro, b2.miss, b2.why, b2.pids.join()], ['nForX', false, ['203'], undefined, 'x1']);
    const c = await p('cx_703');
    assert.deepEqual([c.type, c.price, c.pids.join(), c.ro], ['fixed', 590, 'x2,x4', false]);
    assert.deepEqual([(await p('cx_707')).type, (await p('cx_707')).ro], ['cxTier', true]);
    assert.deepEqual([(await p('cx_708')).on, (await p('cx_708')).ro], [false, false], 'עתידי – כבוי עד התאריך');
    for (const id of ['cx_704', 'cx_705', 'cx_706']) assert.equal((await D('promo/' + id).get()).exists, false, id);
    assert.deepEqual(await p('ap1'), APP, 'מבצע האפליקציה לא נגעו בו');
    assert.deepEqual(await p('cx_999'), OTHER, 'רשומה בלי src:cx לא נדרסת');
    const x4 = (await D('cxPromoX/704').get()).data();
    assert.deepEqual([x4.app, x4.lnk, x4.imp], ['ap1', 'name', undefined]);
    assert.equal((await D('cxPromo/ap1').get()).get('xid'), '704');
    assert.equal((await D('cxPromoX/705').get()).exists, false, 'ספק – לא נשמר, נבדק שוב בריצה הבאה');
    // ריצה חוזרת – 0 חדשים
    const r2 = await pin({ run: R1, items: ITEMS(), snap: snapAll });
    assert.deepEqual([r2.body.n.new, r2.body.n.upd, r2.body.n.same, r2.body.n.link, r2.body.n.amb], [0, 0, 6, 0, 1], JSON.stringify(r2.body.n));
    // מבצע מכספית במנוע הקופה: 2 יחידות ב-12 ₪
    const PP = require('../functions/lib/pos-promo.js');
    assert.equal(PP.apply([{ pid: 'x1', qty: 2, unit: 900 }], [Object.assign({ id: 'cx_701' }, a)], { at: Date.now() }).lines[0].pdisc, 600);
    assert.equal(PP.apply([{ pid: 'x1', qty: 2, unit: 900 }], [Object.assign({ id: 'cx_702' }, b2)], { at: Date.now() }).lines[0].pdisc > 0, true, 'התאמה חלקית – חל על המוצר שהותאם');
  });

  it('לא חוזר לכספית: promoQ לא מחזיר מבצע מיובא (גם עם cx:q), promoMark p → promo-ro; pqPlan → cx', async () => {
    await D('promo/cx_703').update({ cx: 'q', crAt: Date.now() + 7200e3 });
    const q = await bot(TI, { ver: '0.1.32', op: 'promoQ', max: 50 });
    assert.equal(q.code, 200, JSON.stringify(q.body));
    assert.equal(q.body.halted, undefined, 'לא עצור – הבדיקה אמיתית');
    assert.ok(!q.body.list.concat(q.body.man).some((x) => /^cx_/.test(x.id)), JSON.stringify(q.body));
    assert.equal((await bot(TI, { ver: '0.1.32', op: 'promoMark', id: 'cx_703', st: 'p', nm: 'x', run: R1 })).body.reason, 'promo-ro');
    assert.equal((await D('cxPromo/cx_703').get()).exists, false);
    assert.deepEqual(BOT.pqPlan('cx_1', { src: 'cx', n: 'x', type: 'fixed', price: 100, on: true, pids: ['a'] }, today, ['1']), { why: 'cx' });
    await D('promo/cx_703').update({ cx: FieldValueDel(), crAt: FieldValueDel() });
  });

  it('שינוי בכספית: מבצע מיובא → upd; מבצע של האפליקציה → רק chg (בלי לגעת ברשומה); לא פעיל אחרי ייבוא → מתעדכן כבוי', async () => {
    const r = await pin({ run: R1, items: [it0('701', { val: 11 }), it0('704', { nm: 'מבצע מהאפליקציה', val: 13 }), it0('702', { act: false, it: [{ c: '201' }, { c: '203' }] })], snap: undefined });
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.n.upd, r.body.n.chg], [2, 1]);
    assert.equal((await D('promo/cx_701').get()).get('price'), 1100);
    assert.equal((await D('promo/cx_702').get()).get('on'), false);
    assert.ok(Number.isInteger((await D('cxPromoX/704').get()).get('chg')));
    assert.deepEqual((await D('promo/ap1').get()).data(), APP);
  });

  it('נמחק בכספית: רק אחרי שתי ריצות מלאות רצופות (פעם אחת לכל run); ריצה חלקית / tot שונה – כלום; חזרה מנקה; אף פעם לא מוחקים', async () => {
    const miss = IDS.filter((q) => q !== '701' && q !== '704');
    let r = await pin({ run: R2, items: [], snap: { ids: miss, tot: miss.length, full: true } });
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.n.nf, r.body.n.gone], [2, 0]);
    r = await pin({ run: R2, items: [], snap: { ids: miss, tot: miss.length, full: true } });
    assert.deepEqual([r.body.n.nf, r.body.n.gone], [0, 0], 'אותה ריצה – לא נספר פעמיים');
    r = await pin({ run: R3, items: [], snap: { ids: miss, tot: miss.length + 1, full: true } });
    assert.deepEqual([r.body.full, r.body.n.nf, r.body.n.gone], [false, 0, 0], 'tot לא תואם – לא מלא');
    r = await pin({ run: R3, items: [], snap: { ids: miss, tot: miss.length, full: false } });
    assert.deepEqual([r.body.n.nf, r.body.n.gone], [0, 0]);
    assert.equal((await D('promo/cx_701').get()).get('on'), true);
    r = await pin({ run: R4, items: [], snap: { ids: miss, tot: miss.length, full: true } });
    assert.equal(r.body.n.gone, 2);
    const g = (await D('promo/cx_701').get()).data();
    assert.deepEqual([g.on, Number.isInteger(g.gone), g.type], [false, true, 'nForX'], 'נשמר, כבוי ומסומן');
    assert.ok(Number.isInteger((await D('cxPromoX/704').get()).get('gone')));
    assert.deepEqual((await D('promo/ap1').get()).data(), APP, 'מבצע האפליקציה – רק סימון ב-cxPromoX');
    r = await pin({ run: R5, items: [], snap: snapAll });
    assert.equal(r.body.n.back, 2);
    const b = (await D('promo/cx_701').get()).data();
    assert.deepEqual([b.on, b.gone], [true, undefined]);
    assert.equal((await D('cxPromoX/704').get()).get('gone'), undefined);
  });

  it('piPromo (תמחור): מבצע מכספית – לא עריכה / צירוף / הוצאה (promo-ro), לא מוצע לצירוף, מוצג עם xs/ro ו-ed:false; המזהים cx_ שמורים', async () => {
    const pr = (d) => call('piPromo', MB, d);
    const before0 = (await D('promo/cx_701').get()).data();
    for (const id of ['cx_701', 'cx_702']) {
      assert.equal((await pr({ op: 'set', id, pid: 'x1', p: { n: 'x', type: 'nForX', cnt: 2, price: 900, on: true } })).reason, 'promo-ro', id);
      assert.equal((await pr({ op: 'att', id, pid: 'x4' })).reason, 'promo-ro', id);
      assert.equal((await pr({ op: 'det', id, pid: 'x1' })).reason, 'promo-ro', id);
    }
    await D('promo/other').set(Object.assign({}, before0, { xid: '1' }));
    assert.equal((await pr({ op: 'att', id: 'other', pid: 'x4' })).reason, 'promo-ro', 'src:cx גם במזהה אחר');
    assert.equal((await pr({ op: 'set', id: 'cx_998', pid: 'x1', p: { n: 'x', type: 'fixed', price: 100, on: true } })).reason, 'promo-ro');
    assert.deepEqual((await D('promo/cx_701').get()).data(), before0, 'לא השתנה');
    const g = await pr({ op: 'get', pids: ['x1'] });
    assert.equal(g.status, 'OK', g.text);
    const v = g.result.pr.find((x) => x.id === 'cx_701'), w = g.result.pr.find((x) => x.id === 'cx_702'), a = g.result.pr.find((x) => x.id === 'ap1');
    assert.deepEqual([v.ed, v.xs, v.ro, w.ed, w.xs, w.ro], [false, 'cx', false, false, 'cx', false]); // התאמה חלקית – חל (28.12.2026)
    assert.deepEqual([a.ed, a.xs, a.ro], [true, undefined, undefined], 'מבצע רגיל – כמו קודם');
    assert.ok(!g.result.all.some((x) => ['cx_701', 'cx_702', 'cx_703', 'other'].includes(x.id)), 'לא מוצעים לצירוף: ' + JSON.stringify(g.result.all.map((x) => [x.id, x.xs])));
    assert.ok(g.result.all.some((x) => x.id === 'ap1'), 'מבצע רגיל – מוצע לצירוף כמו קודם');
    await D('promo/other').delete();
  });

  it('סבב בדיקה 1: מבצע מהאפליקציה בשם הזה במצב p (גם צעיר) / m → ספק: לא מייבאים, לא שומרים cxPromoX; x לא נחשב; לא פעיל לא "תופס" קישור', async () => {
    await D('cxPromo/apP').set({ st: 'p', nm: 'תקוע', at: Date.now(), run: 'r', dev: 'd' });
    await D('cxPromo/apM').set({ st: 'm', nm: 'בבדיקה', at: 1, run: 'r', dev: 'd' });
    await D('cxPromo/apX').set({ st: 'x', nm: 'שוחרר', at: 1, run: 'r', dev: 'd' });
    await D('cxPromo/apD').set({ st: 'd', nm: 'ישן כבוי', at: 1, run: 'r', dev: 'd' });
    const r = await pin({ run: R1, items: [it0('721', { nm: 'תקוע' }), it0('722', { nm: 'בבדיקה' }), it0('723', { nm: 'שוחרר' }), it0('724', { nm: 'ישן כבוי', act: false })] });
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.n.amb, r.body.n.new, r.body.n.off, r.body.n.link], [2, 1, 1, 0], JSON.stringify(r.body.n));
    for (const x of ['721', '722', '724']) { assert.equal((await D('promo/cx_' + x).get()).exists, false, x); assert.equal((await D('cxPromoX/' + x).get()).exists, false, x); }
    assert.equal((await D('promo/cx_723').get()).get('src'), 'cx', 'שוחרר (x) – לא נוצר בכספית מהאפליקציה, מייבאים');
    assert.equal((await D('cxPromo/apD').get()).get('xid'), undefined, 'לא פעיל – לא מקשר');
    // אחרי שהמצב מתיישב ל-d – הריצה הבאה מקשרת (ולא מייבאת)
    await D('cxPromo/apP').update({ st: 'd' });
    const r2 = await pin({ run: R1, items: [it0('721', { nm: 'תקוע' })] });
    assert.equal(r2.body.n.link, 1);
    assert.equal((await D('cxPromoX/721').get()).get('app'), 'apP');
  });

  it('סבב בדיקה 1: ברקוד קצר / קוד לא תקין לא דוחים את המנה – נזרקים ונספרים (drop); רשימה מעל 3000 – נקלטת בלי gone', async () => {
    const r = await pin({ run: R1, items: [it0('731', { it: [{ c: '201', b: '12' }] }), it0('732', { it: [{ c: 'a b' }] })] });
    assert.equal(r.code, 200, JSON.stringify(r.body));
    assert.equal(r.body.n.drop, 2);
    assert.deepEqual([(await D('promo/cx_731').get()).get('ro'), (await D('promo/cx_731').get()).get('type')], [false, 'nForX'], 'הברקוד הפגום נזרק, הקוד הותאם');
    assert.deepEqual((await D('promo/cx_732').get()).get('why'), ['items', 'no-items']);
    const big = Array.from({ length: 3001 }, (_, i) => String(100000 + i));
    const r2 = await pin({ run: R2, items: [it0('733')], snap: { ids: big, tot: 3001, full: true } });
    assert.equal(r2.code, 200, JSON.stringify(r2.body));
    assert.deepEqual([r2.body.full, r2.body.n.new, r2.body.n.nf, r2.body.n.gone], [false, 1, 0, 0]);
  });

  it('מבצע מיובא חל בכל המקומות (החלטת בעל העסק 17.12) – הזמנות (ordPromos) מדלגות עליו רק אם promoInAll כבוי (מנהל בלבד)', async () => {
    const has = async () => { const r = await call('ordPromos', MB, {}); assert.equal(r.status, 'OK', r.text); return r.result.L.some((p) => p.id === 'cx_701'); };
    assert.equal((await D('promo/cx_701').get()).get('on'), true);
    assert.equal(await has(), true, 'ברירת מחדל: בכל המקומות');
    assert.equal((await ok('cxBotTok', MB, { op: 'info' })).piAll, true);
    assert.ok((await call('ordPromos', MB, {})).result.L.some((p) => p.id === 'ap1'), 'מבצע רגיל – כמו קודם');
    assert.notEqual((await call('cxBotTok', E1, { op: 'promoInAll', on: false })).status, 'OK', 'לא עובד');
    assert.equal((await ok('cxBotTok', MB, { op: 'promoInAll', on: false })).piAll, false);
    assert.equal(await has(), false);
    await ok('cxBotTok', MB, { op: 'promoInAll', on: true });
    assert.equal(await has(), true);
  });

  it('קלט לא תקין נדחה; דיווח promoIn – מספרים בלבד ב-private/cxbot ובכרטיס (info.pi)', async () => {
    const bad = async (body, why) => assert.equal((await pin(Object.assign({ run: R1 }, body))).body.reason, why, JSON.stringify(body).slice(0, 80));
    await bad({ items: Array.from({ length: 26 }, (_, i) => it0(String(800 + i))) }, 'bad-items');
    await bad({ items: [Object.assign(it0('801'), { secret: 1 })] }, 'bad-items');
    await bad({ items: [it0('801'), it0('801')] }, 'bad-items');
    await bad({ items: [it0('801')], snap: { ids: ['802'], tot: 1, full: true } }, 'bad-snap');
    await bad({ items: [], snap: { ids: ['1', '1'], tot: 2, full: true } }, 'bad-snap');
    await bad({ items: [] }, 'bad-items');
    await bad({ items: [it0('801')], x: 1 }, 'bad-field');
    assert.equal((await pin({ run: 'a b', items: [it0('801')] })).body.reason, 'bad-run');
    assert.equal((await D('promo/cx_801').get()).exists, false);
    const rp = await bot(TI, { ver: '0.1.60', op: 'report', kind: 'promoIn', run: R1, st: 'ok', dry: false, n: { new: 5, ro: 2, tot: 80, nm: 'שם', x: -1 } });
    assert.equal(rp.code, 200, JSON.stringify(rp.body));
    const pi = (await dev(B)).pi;
    assert.deepEqual([pi.st, pi.dry, pi.n], ['ok', false, { new: 5, ro: 2, tot: 80 }]);
    assert.deepEqual((await ok('cxBotTok', MB, { op: 'info' })).pi.n, { new: 5, ro: 2, tot: 80 });
    assert.equal((await bot(TI, { ver: '0.1.60', op: 'report', kind: 'promoIn', run: R1, st: 'ok', nm: 'x' })).body.reason, 'bad-field');
    await ok('cxBotTok', MB, { op: 'promoInDry', on: true });
    assert.equal((await D('cxcfg/main').get()).get('promoInDry'), true);
  });
});
function FieldValueDel() { return require(require.resolve('firebase-admin/firestore', { paths: [FN] })).FieldValue.delete(); }
