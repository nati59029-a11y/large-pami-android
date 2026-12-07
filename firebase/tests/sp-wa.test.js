'use strict';
// ספיישל פרינט (29.11.2026, המשך): ערוץ לכל לקוח (spc.ch), ווצאפ אוטומטי בתבנית Meta עם גיבוי למייל, שליחה ידנית (spSend ch / op:'text'), מחירון וקישור.
// Meta מוחלפת ב-wa-mock (127.0.0.1:9795); SMTP (רק כדי לוודא שלא נשלח דרכו) והתראות – מדומים (setDeps); Google – google-mock. אין שום פנייה החוצה. המפתח – ערך דמה.
const E = require('./sp-mail-env');
process.env.WA_GRAPH_BASE = 'http://127.0.0.1:9795';
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const WM = require('./wa-mock');
const { X, A, B, MGR, EMP, MB, get, coll, put, gcall, scall, rid, connect } = E;
// 6.12.2026: מיילים ללקוח רק מה-Gmail של העסק (בלי SMTP) – כשבודקים מייל שיוצא, מחברים Gmail קודם (connect) וקוראים את ההודעה מ-google-mock
const GS = () => E.gsent();

const NOW = Date.UTC(2026, 10, 29, 10, 0);
const day = (n) => new Date(Date.UTC(2026, 10, 29) + n * 864e5).toISOString().slice(0, 10);
const TOKEN = 'DUMMY-WA-TOKEN-7f3e';
const PN = '1098765432';
const CUST = 'cust@client.example', PH = '050-1234567', PHN = '972501234567';
let OPS, K;

before(async () => {
  await E.start();
  await WM.start();
  OPS = require('../functions/sp-ops.js');
  K = require('../functions/sp-card.js')._core;
  X.M.setDeps({
    secrets: () => ({ user: 'system@mail.example', pass: 'dummy-app-pass-123' }),
    smtp: () => ({ host: 'smtp.example.com', port: '465', from: '' }),
    transport: () => ({ sendMail: async (m) => { X.SENT.push(m); return { messageId: 'x' }; }, close() {} }),
    push: async (db, msg) => { X.PUSH.push(msg); return 1; },
    waToken: () => TOKEN,
  });
});
after(async () => { await WM.stop(); await E.stop(); });
beforeEach(async () => {
  await E.seed();
  WM.reset();
  await put(`b/${A}/sec_cfg/wa`, { pnid: PN });
});

const prep = (fn) => X.env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const patch = (p, data) => prep((d) => d.doc(p).update(data));
const spm = async () => (await coll(`b/${A}/spm`)).filter((d) => !/^gm/.test(d.kind));
const TPL = { use: { n: 'sp_print' }, load: { n: 'sp_load' }, void: { n: 'sp_void' }, adj: { n: 'sp_adj' }, low: { n: 'sp_low' }, exp: { n: 'sp_exp' } };
const setWa = (tpl) => scall('spCfgSet', MGR, { wa: { tpl: tpl || TPL } });
const setModes = (m) => scall('spCfgSet', MGR, { mail: { modes: m } });
async function sell(cust, o) {
  const r = await scall('spLoad', MGR, Object.assign({ cust: Object.assign({ n: 'רינה כהן', ph: PH, em: CUST }, cust || {}), t: 'basic', start: '2026-11-01', reqId: rid(), mail: { skip: true } }, o || {}), { now: NOW });
  assert.ok(r.ok, JSON.stringify(r));
  return r.r;
}
const print = (p, uid) => scall('spUse', uid || EMP, { p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, { now: NOW });
const nothingOut = () => { assert.equal(WM.sends().length, 0, 'ווצאפ'); assert.equal(X.SENT.length + E.GO.state.sent.length, 0, 'מייל'); };

describe('ערוץ הלקוח: שדה, ברירת מחדל, ייבוא, שחזור והגדרות', () => {
  it('spCust: ch נשמר רק כשנבחר; ערך לא מוכר – bad-ch; לקוח בלי שדה – לא נכתב כלום', async () => {
    const a = await scall('spCust', MGR, { op: 'add', n: 'א', em: 'a@x.example', reqId: rid() });
    assert.ok(a.ok);
    assert.equal('ch' in (await get(`b/${A}/spc/${a.r.id}`)), false, 'בלי מיגרציה – אין שדה');
    const b = await scall('spCust', EMP, { op: 'add', n: 'ב', ph: PH, ch: 'wa', reqId: rid() });
    assert.equal((await get(`b/${A}/spc/${b.r.id}`)).ch, 'wa');
    assert.equal((await scall('spCust', MGR, { op: 'add', n: 'ג', ch: 'sms', reqId: rid() })).reason, 'bad-ch');
    assert.ok((await scall('spCust', MGR, { op: 'set', id: a.r.id, ch: 'both' })).ok);
    assert.equal((await get(`b/${A}/spc/${a.r.id}`)).ch, 'both');
    assert.equal((await scall('spCust', MGR, { op: 'set', id: a.r.id, ch: '' })).reason, 'bad-ch');
    const s = await sell({ ch: 'none' });
    assert.equal((await get(`b/${A}/spc/${s.c}`)).ch, 'none');
    const W = require('../functions/lib/sp-wa');
    assert.deepEqual([W.chOf({ em: 'a@x.example' }), W.chOf({ em: '' }), W.chOf({}), W.chOf({ ch: 'x', em: 'a@x.example' }), W.chOf({ ch: 'wa' })], ['mail', 'none', 'none', 'mail', 'wa']);
  });
  it('ייבוא לקוחות: עמודה רביעית (רשות) – ערוץ בעברית/אנגלית; ריק – לא נשמר; לא מוכר – שגיאת שורה', async () => {
    const r = await scall('spImport', MGR, { mode: 'c', rows: [['שם', 'טלפון', 'אימייל', 'ערוץ'], ['דנה', '0501111111', 'd@x.example', 'וואטסאפ'], ['רון', '0502222222', '', 'both'], ['גיל', '0503333333', 'g@x.example', ''], ['טל', '0504444444', '', 'פקס']], reqId: rid() });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.r.added, 3); assert.equal(r.r.err.length, 1); assert.match(r.r.err[0], /ערוץ/);
    const L = await coll(`b/${A}/spc`);
    const by = (n) => L.find((x) => x.n === n);
    assert.equal(by('דנה').ch, 'wa'); assert.equal(by('רון').ch, 'both'); assert.equal('ch' in by('גיל'), false);
  });
  it('spRestore: ch תקין נשמר; ch לא מוכר – bad; הגדרות wa משוחזרות דרך אותו ניקוי', async () => {
    const R = OPS._core.call.spRestore();
    const call = (data) => R({ auth: { uid: MGR, token: {} }, data });
    const r = await call({ s: 'spc', docs: [{ id: 'c1', d: { n: 'א', ch: 'wa' } }, { id: 'c2', d: { n: 'ב', ch: 'fax' } }] });
    assert.deepEqual([r.made, r.bad], [1, 1]);
    assert.equal((await get(`b/${A}/spc/c1`)).ch, 'wa');
    const c = await call({ s: 'cfg', docs: [{ id: 'main', d: { wa: { tpl: { use: { n: 'sp_print' } } } } }] });
    assert.equal(c.made + c.dup, 1);
    assert.equal((await call({ s: 'cfg', docs: [{ id: 'main', d: { wa: { tpl: { use: { n: 'BAD NAME' } } } } }] })).bad, 1);
  });
  it('spCfgSet({wa}): שם תבנית, שפה ופרמטרים נבדקים; מנהל בלבד; ערך נקי נשמר', async () => {
    assert.ok((await setWa({ use: { n: 'sp_print', lang: 'he', p: ['n', 'amt', 'bal'] }, pl: { n: 'sp_pricelist' }, low: { n: '' } })).ok);
    const w = (await get(`b/${A}/spcfg/main`)).wa;
    assert.deepEqual(w, { tpl: { use: { n: 'sp_print', lang: 'he', p: ['n', 'amt', 'bal'] }, pl: { n: 'sp_pricelist', lang: 'he' } } });
    for (const bad of [{ use: { n: 'Sp-Print' } }, { use: { n: 'ok', p: ['pl'] } }, { xx: { n: 'ok' } }, { use: { n: 'ok', lang: 'עב' } }, { use: { n: 'ok', p: Array(11).fill('n') } }, { use: { n: 'ok', x: 1 } }]) {
      assert.equal((await setWa(bad)).reason, 'bad-wa', JSON.stringify(bad));
    }
    assert.equal((await scall('spCfgSet', EMP, { wa: { tpl: {} } })).reason, 'not-manager');
  });
});

describe('ניתוב אוטומטי לפי ערוץ (after)', () => {
  it('ch:wa + תבנית + חיבור: נשלח בווצאפ בלבד – מהמספר העסקי, לטלפון שבכרטיס, תבנית ופרמטרים לפי הסדר; יומן via:wa; בלי מייל', async () => {
    await setWa(); await setModes({ use: 'auto' });
    const pk = await sell({ ch: 'wa' });
    const u = await print(pk.p);
    assert.equal(u.r.mail.st, 'sent'); assert.equal(u.r.mail.via, 'wa'); assert.deepEqual(u.r.mail.wa, { ok: true });
    assert.equal(WM.sends().length, 1); assert.equal(X.SENT.length, 0);
    const q = WM.sends()[0];
    assert.equal(q.path, `/v21.0/${PN}/messages`); assert.equal(q.auth, 'Bearer ' + TOKEN);
    assert.equal(q.body.to, PHN); assert.equal(q.body.template.name, 'sp_print'); assert.equal(q.body.template.language.code, 'he');
    const P = q.body.template.components[0].parameters.map((x) => x.text);
    assert.equal(P.length, 6);
    assert.equal(P[0], 'רינה כהן'); assert.match(P[1], /20 דפי A4 צבע/); assert.match(P[2], /^₪/); assert.match(P[3], /^₪/); assert.equal(P[4], pk.exp); assert.equal(P[5], 'דפוס הצפון');
    const log = await spm();
    assert.equal(log.length, 1);
    assert.deepEqual([log[0].via, log[0].ok, log[0].to, log[0].why], ['wa', true, PHN, '']);
    const all = JSON.stringify(await coll(`b/${A}/spm`)) + JSON.stringify(await coll(`b/${A}/sec_log`));
    assert.ok(!all.includes(TOKEN), 'המפתח לא ביומנים');
    assert.equal((await get(`b/${A}/sec_cfg/wa_use`)).odn, 1, 'מונה היציאות של העסק');
  });
  it('ch:mail / לקוח בלי שדה עם מייל: מייל בלבד (כמו קודם, מ-Gmail העסק), בלי ווצאפ', async () => {
    await connect(MGR);
    await setWa(); await setModes({ use: 'auto' });
    const a = await sell();
    assert.deepEqual((await print(a.p)).r.mail, { st: 'sent', via: 'gmail' });
    const b = await sell({ n: 'משה', ch: 'mail' });
    assert.deepEqual((await print(b.p)).r.mail, { st: 'sent', via: 'gmail' });
    assert.equal(WM.sends().length, 0); assert.equal(GS().length, 2); assert.equal(X.SENT.length, 0, 'בלי SMTP');
    assert.equal(GS()[0].to, CUST);
  });
  it('ch:none (במפורש): לא נשלח כלום; גם במצב "לשאול" – none/ch-none', async () => {
    await setWa(); await setModes({ use: 'auto', load: 'ask' });
    const a = await sell({ ch: 'none' });
    assert.deepEqual((await print(a.p)).r.mail, { st: 'none', why: 'ch-none' });
    const l = await scall('spLoad', MGR, { c: a.c, t: 'basic', reqId: rid() }, { now: NOW });
    assert.deepEqual(l.r.mail, { st: 'none', why: 'ch-none' });
    nothingOut();
    assert.equal((await spm()).length, 0);
  });
  it('לשאול: הטיוטה מחזירה ch; לקוח ווצאפ בלי מייל – עדיין טיוטה; שליחת הטיוטה (spSend בלי ch) – בווצאפ', async () => {
    await setWa();
    const a = await sell({ em: '', ch: 'wa' });
    const u = await print(a.p);
    assert.equal(u.r.mail.st, 'ask'); assert.equal(u.r.mail.ch, 'wa');
    nothingOut();
    const r = await gcall('spSend', EMP, { kind: 'use', l: u.r.id, reqId: rid() });
    assert.equal(r.r.st, 'sent'); assert.equal(r.r.via, 'wa');
    assert.equal(WM.sends().length, 1); assert.equal(X.SENT.length, 0);
  });
  it('שניהם: ווצאפ ומייל, כל אחד פעם אחת (spm/{mid}_w + spm/{mid}); ווצאפ נכשל – המייל יוצא פעם אחת בלבד (בלי כפילות)', async () => {
    await connect(MGR);
    await setWa(); await setModes({ use: 'auto' });
    const a = await sell({ ch: 'both' });
    const u = await print(a.p);
    assert.equal(u.r.mail.st, 'sent'); assert.equal(u.r.mail.via, 'wa+gmail');
    assert.equal(WM.sends().length, 1); assert.equal(GS().length, 1); assert.equal(X.SENT.length, 0, 'בלי SMTP');
    const L = await spm();
    assert.equal(L.length, 2);
    assert.deepEqual(L.map((x) => x.via).sort(), ['gmail', 'wa']);
    assert.ok(L.some((x) => x.id.endsWith('_w') && x.via === 'wa' && x.to === PHN));
    WM.state.mode = 'fail';
    const u2 = await print(a.p);
    assert.equal(u2.r.mail.st, 'sent'); assert.equal(u2.r.mail.via, 'gmail'); assert.deepEqual(u2.r.mail.wa, { ok: false, why: 'wa-rejected' });
    assert.equal(GS().length, 2, 'מייל אחד לכל פעולה'); assert.equal(X.SENT.length, 0, 'בלי SMTP');
  });
});

describe('גיבוי למייל בכל מקרה כשל של ווצאפ', () => {
  const fb = async (setup, why) => {
    await connect(MGR);
    await setModes({ use: 'auto' });
    const a = await sell({ ch: 'wa' });
    await setup(a);
    const u = await print(a.p);
    assert.equal(u.r.mail.st, 'sent', why + ': ' + JSON.stringify(u.r.mail));
    assert.equal(u.r.mail.via, 'gmail'); assert.equal(u.r.mail.fb, true); assert.deepEqual(u.r.mail.wa, { ok: false, why });
    assert.equal(GS().length, 1); assert.equal(GS()[0].to, CUST); assert.equal(X.SENT.length, 0, 'בלי SMTP');
    const log = await spm();
    assert.equal(log.length, 1, 'רשומה אחת');
    assert.equal(log[0].via, 'gmail'); assert.equal(log[0].ok, true); assert.equal(log[0].why, 'wa:' + why); assert.equal(log[0].fb, true);
  };
  it('אין תבנית לסוג', () => fb(() => setWa({ load: { n: 'sp_load' } }), 'no-tpl'));
  it('אין חיבור (אין מספר עסקי)', () => fb(async () => { await setWa(); await put(`b/${A}/sec_cfg/wa`, {}); }, 'no-wa'));
  it('אין מפתח בשרת', () => fb(async () => { await setWa(); X.M.setDeps(Object.assign({}, depsNow(), { waToken: () => '' })); }, 'no-token').finally(() => X.M.setDeps(depsNow())));
  it('Meta דחתה את השליחה', () => fb(async () => { await setWa(); WM.state.mode = 'fail'; }, 'wa-rejected'));
  it('"עצור הכל" פעיל (אוטומטי)', () => fb(async () => { await setWa(); await put(`b/${A}/sec_cfg/wa`, { pnid: PN, stop: { on: true } }); }, 'stopped'));
  it('מונה היציאות היומי מלא', () => fb(async () => {
    await setWa();
    const d = new Date(NOW).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
    await put(`b/${A}/sec_cfg/wa_use`, { od: d, odn: require('../functions/lib/sec-wa').OUT_DAY });
  }, 'limit'));
  it('אין טלפון בכרטיס', () => fb(async (a) => { await setWa(); await scall('spCust', MGR, { op: 'set', id: a.c, ph: '' }); }, 'no-phone'));
  it('אין גיבוי אפשרי (noMail / בלי כתובת): fail, לא נשלח כלום, נרשם עם הסיבה', async () => {
    await setWa(); await setModes({ use: 'auto' });
    WM.state.mode = 'fail';
    const a = await sell({ ch: 'wa', noMail: true });
    const u = await print(a.p);
    assert.equal(u.r.mail.st, 'fail'); assert.equal(u.r.mail.why, 'wa-rejected'); assert.deepEqual(u.r.mail.mail, { ok: false, why: 'no-mail' });
    assert.equal(X.SENT.length, 0);
    assert.equal((await spm())[0].why, 'wa:wa-rejected,no-mail');
  });
  it('ווצאפ נכשל ואין Gmail מחובר: הגיבוי למייל לא יוצא דרך SMTP – fail, gmail-none, נרשם עם הסיבה', async () => {
    await setWa(); await setModes({ use: 'auto' });
    WM.state.mode = 'fail';
    const a = await sell({ ch: 'wa' });
    const u = await print(a.p);
    assert.ok(u.ok);
    assert.equal(u.r.mail.st, 'fail', JSON.stringify(u.r.mail)); assert.equal(u.r.mail.why, 'gmail-none'); assert.equal(u.r.mail.fb, true);
    assert.deepEqual(u.r.mail.wa, { ok: false, why: 'wa-rejected' });
    assert.equal(u.r.mail.mail.ok, false); assert.equal(u.r.mail.mail.why, 'gmail-none');
    assert.equal(X.SENT.length, 0, 'בלי SMTP'); assert.equal(GS().length, 0);
    const log = await spm();
    assert.equal(log.length, 1); assert.equal(log[0].ok, false); assert.equal(log[0].why, 'wa:wa-rejected,gmail-none');
  });
  it('"עצור הכל" לא חוסם שליחה בלחיצה (spSend), כמו ar-send', async () => {
    await setWa(); await put(`b/${A}/sec_cfg/wa`, { pnid: PN, stop: { on: true } });
    const a = await sell({ ch: 'wa' });
    const u = await print(a.p);
    assert.equal(u.r.mail.st, 'ask');
    const r = await gcall('spSend', EMP, { kind: 'use', l: u.r.id, reqId: rid() });
    assert.equal(r.r.via, 'wa'); assert.equal(WM.sends().length, 1);
  });
});
function depsNow() {
  return {
    secrets: () => ({ user: 'system@mail.example', pass: 'dummy-app-pass-123' }),
    smtp: () => ({ host: 'smtp.example.com', port: '465', from: '' }),
    transport: () => ({ sendMail: async (m) => { X.SENT.push(m); return { messageId: 'x' }; }, close() {} }),
    push: async (db, msg) => { X.PUSH.push(msg); return 1; },
    waToken: () => TOKEN,
  };
}

describe('שליחה ידנית: spSend ch:"mail" / ch:"wa" (טקסט ל-wa.me)', () => {
  it('ch:mail ללקוח ווצאפ: מייל בלבד לכתובת שבכרטיס, גם כשהמצב האוטומטי כבוי; אותו reqId – dup', async () => {
    await connect(MGR);
    await setWa(); await setModes({ use: 'off' });
    const a = await sell({ ch: 'wa' });
    const u = await print(a.p);
    assert.deepEqual(u.r.mail, { st: 'off' });
    assert.equal((await gcall('spSend', EMP, { kind: 'use', l: u.r.id, reqId: rid() })).reason, 'mail-off', 'בלי ch – כפוף למצב');
    const reqId = rid();
    const r = await gcall('spSend', EMP, { kind: 'use', l: u.r.id, ch: 'mail', reqId });
    assert.deepEqual(r.r, { ok: true, st: 'sent', via: 'gmail' });
    assert.equal((await gcall('spSend', EMP, { kind: 'use', l: u.r.id, ch: 'mail', reqId })).r.st, 'dup');
    assert.equal(GS().length, 1); assert.equal(GS()[0].to, CUST); assert.equal(WM.sends().length, 0); assert.equal(X.SENT.length, 0, 'בלי SMTP');
  });
  it('ch:wa / op:text: מחזיר טקסט ומספר מהכרטיס, בלי שליחה ובלי רישום; reqId לא נדרש', async () => {
    await setWa();
    const a = await sell({ ch: 'mail' });
    const u = await print(a.p);
    for (const data of [{ kind: 'use', l: u.r.id, ch: 'wa' }, { kind: 'use', l: u.r.id, op: 'text' }, { kind: 'rep', c: a.c, op: 'text', reqId: rid() }]) {
      const r = await gcall('spSend', EMP, data);
      assert.ok(r.ok, JSON.stringify(r));
      assert.equal(r.r.st, 'text'); assert.equal(r.r.wa, PHN); assert.equal(r.r.ch, 'mail');
      assert.match(r.r.text, /רינה כהן/); assert.ok(!r.r.text.includes('נסיר אתכם'), 'בלי שורת הסרה של מייל');
    }
    nothingOut();
    assert.equal((await spm()).length, 0);
  });
  it('אין נמען זר: שדה כתובת/טלפון בקלט – bad-input; ערוץ לא מוכר – bad-ch; לקוח של עסק אחר – none', async () => {
    const a = await sell({ ch: 'wa' });
    for (const extra of [{ to: 'evil@x.example' }, { ph: '0509999999' }, { em: 'evil@x.example' }]) {
      assert.equal((await gcall('spSend', MGR, Object.assign({ kind: 'rep', c: a.c, ch: 'mail', reqId: rid() }, extra))).reason, 'bad-input');
    }
    assert.equal((await gcall('spSend', MGR, { kind: 'rep', c: a.c, ch: 'sms', reqId: rid() })).reason, 'bad-ch');
    assert.equal((await gcall('spSend', MB, { kind: 'rep', c: a.c, ch: 'mail', reqId: rid() })).r.why, 'no-cust');
    assert.equal((await gcall('spSend', MB, { kind: 'rep', c: a.c, op: 'text' })).r.why, 'no-cust');
    nothingOut();
  });
});

describe('מחירון וקישור לאזור אישי', () => {
  it('מחירון במייל: ללקוח מהרשימה בלבד, גם עובד עם sp; פרטי העסק מההגדרות; הנחה; סוג אחד', async () => {
    await connect(MGR);
    const a = await sell();
    const r = await gcall('spSend', MGR, { kind: 'pl', c: a.c, ch: 'mail', reqId: rid() });
    assert.deepEqual(r.r, { ok: true, st: 'sent', via: 'gmail' });
    assert.equal(X.SENT.length, 0, 'בלי SMTP');
    const m = GS()[0];
    assert.equal(m.to, CUST); assert.match(m.subject, /מחירון/);
    assert.match(m.text, /רינה כהן/); assert.match(m.text, /בסיס A4/); assert.match(m.text, /מוסדית A4/); assert.match(m.text, /דפוס הצפון · 04-1234567/); assert.ok(!/מע[״"]?מ/.test(m.text), 'בלי המילה מע"מ (החלטה 2.12.2026, commit 3340e519)');
    assert.ok(!m.text.includes('051-5005011'), 'בלי פרטי המקור הקבועים');
    const t = await gcall('spSend', MGR, { kind: 'pl', c: a.c, op: 'text', t: 'basic', d: 10 });
    assert.equal(t.r.st, 'text'); assert.match(t.r.text, /הנחה מיוחדת: 10%/); assert.ok(!/מוסדית A4/.test(t.r.text));
    assert.equal((await gcall('spSend', MGR, { kind: 'pl', c: a.c, op: 'text', d: 120 })).reason, 'bad-input');
    assert.equal((await gcall('spSend', MGR, { kind: 'rep', c: a.c, op: 'text', d: 5 })).reason, 'bad-input');
    assert.equal((await gcall('spSend', MGR, { kind: 'pl', c: 'nope_c', ch: 'mail', reqId: rid() })).r.why, 'no-cust');
  });
  it('קישור לאזור אישי: בלי קישור פעיל – none/no-link; אחרי spLink – במייל ובטקסט; גם עובד עם sp', async () => {
    await connect(MGR);
    const a = await sell();
    assert.equal((await gcall('spSend', MGR, { kind: 'link', c: a.c, ch: 'mail', reqId: rid() })).r.why, 'no-link');
    const l = await K.call.spLink({ now: NOW })({ auth: { uid: MGR, token: {} }, data: { op: 'make', c: a.c } });
    const r = await gcall('spSend', MGR, { kind: 'link', c: a.c, ch: 'mail', reqId: rid() });
    assert.equal(r.r.st, 'sent'); assert.ok(GS()[0].text.includes(l.url)); assert.equal(X.SENT.length, 0, 'בלי SMTP');
    const t = await gcall('spSend', MGR, { kind: 'link', c: a.c, op: 'text' });
    assert.ok(t.r.text.includes(l.url));
    const te = await gcall('spSend', EMP, { kind: 'link', c: a.c, op: 'text' });
    assert.ok(te.r && te.r.text.includes(l.url), JSON.stringify(te));
    const pe = await gcall('spSend', EMP, { kind: 'pl', c: a.c, op: 'text' });
    assert.ok(pe.r && pe.r.st === 'text', JSON.stringify(pe));
  });
});

describe('spDaily לפי ערוץ', () => {
  it('ch:wa – תזכורת יתרה נמוכה בווצאפ, מסומנת פעם אחת; ריצה שנייה לא שולחת', async () => {
    await setWa(); await setModes({ low: 'auto' });
    const a = await sell({ ch: 'wa', em: '' });
    await patch(`b/${A}/spp/${a.p}`, { bal: 500 });
    const r = await OPS._core.runAll({ now: NOW, only: A });
    assert.equal(r[A].sent, 1);
    assert.equal(WM.sends().length, 1); assert.equal(WM.sends()[0].body.template.name, 'sp_low');
    assert.equal((await get(`b/${A}/spp/${a.p}`)).nt.low, true);
    await OPS._core.runAll({ now: NOW, only: A });
    assert.equal(WM.sends().length, 1);
  });
  it('ch:wa בלי מייל, ווצאפ עוד לא מחובר: התזכורת לא נספרת ככשל ולא מסומנת – נשלחת כשמתחברים', async () => {
    await setModes({ low: 'auto' });
    const a = await sell({ ch: 'wa', em: '' });
    await patch(`b/${A}/spp/${a.p}`, { bal: 500 });
    for (let i = 0; i < 4; i++) {
      const r = await OPS._core.runAll({ now: NOW + i * 864e5, only: A });
      assert.equal(r[A].fail, 0); assert.equal(r[A].sent, 0);
    }
    const nt = (await get(`b/${A}/spp/${a.p}`)).nt || {};
    assert.equal(nt.low, undefined); assert.equal(nt.lowF, undefined);
    await setWa();
    const r = await OPS._core.runAll({ now: NOW + 5 * 864e5, only: A });
    assert.equal(r[A].sent, 1); assert.equal(WM.sends().length, 1);
  });
  it('ch:wa בלי תבנית לתפוגה – גיבוי למייל; לקוח עסק אחר לא נוגע', async () => {
    await connect(MGR);
    await setWa({ low: { n: 'sp_low' } }); await setModes({ exp: 'auto' });
    const a = await sell({ ch: 'wa' });
    await patch(`b/${A}/spp/${a.p}`, { exp: day(5) });
    const r = await OPS._core.runAll({ now: NOW, only: A });
    assert.equal(r[A].sent, 1);
    assert.equal(WM.sends().length, 0); assert.equal(GS().length, 1); assert.equal(GS()[0].to, CUST); assert.equal(X.SENT.length, 0, 'בלי SMTP');
    const L = await spm();
    assert.equal(L[0].why, 'wa:no-tpl');
    assert.equal((await coll(`b/${B}/spm`)).length, 0);
  });
});
