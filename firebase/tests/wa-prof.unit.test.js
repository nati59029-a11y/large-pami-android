'use strict';
// פרופיל העסק בווצאפ (secWaProf) – בדיקות יחידה: בלי אמולטור ובלי רשת. fetch מוחלף בשרת דמה של Meta, ו-Firestore באובייקט בזיכרון. חלק מ-test:multibiz:3.
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-largpeami';
process.env.META_APP_ID = '123456789';
process.env.WA_ACCESS_TOKEN = 'GLOBAL-TOKEN-SECRET-1234567890';
const { describe, it, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../functions/lib/wa-prof.js');
const MOD = require('../functions/secretary-wa-prof.js');
const { run, HOUR } = MOD._core;
const TOK = process.env.WA_ACCESS_TOKEN, PN = '555000111';

// ---------- שרת דמה ----------
const realFetch = globalThis.fetch;
let calls = [], reply = () => ({});
globalThis.fetch = async (url, o) => {
  const u = new URL(url), c = { m: o.method, path: u.pathname.replace(/^\/v[\d.]+\//, ''), q: Object.fromEntries(u.searchParams), auth: o.headers.Authorization, h: o.headers, body: typeof o.body === 'string' ? JSON.parse(o.body) : o.body };
  calls.push(c);
  const r = reply(c) || {}, st = r.status || 200;
  if (r.net) throw new Error('net');
  return { ok: st < 300, status: st, json: async () => r.j || {} };
};
after(() => { globalThis.fetch = realFetch; });
// ---------- מסד דמה ----------
function fakeDb(docs) {
  const log = [], merge = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(a[k] && typeof a[k] === 'object' ? a[k] : {}, v) : v; return a; };
  const snap = (p) => ({ exists: !!docs[p], data: () => docs[p], get: (k) => (docs[p] || {})[k] });
  const doc = (p) => ({ p, get: async () => snap(p) });
  return { log, docs, doc, collection: (c) => ({ doc: () => ({ set: async (d) => { assert.equal(c, 'sec_log'); log.push(d); } }) }),
    runTransaction: async (fn) => fn({ get: async (r) => snap(r.p), set: (r, d) => { docs[r.p] = merge(docs[r.p] || {}, d); } }) };
}
const env = (docs, sa) => { const db = fakeDb(docs || { 'sec_cfg/wa': { pnid: PN } }); return { db, a: { who: { uid: 'u1', bizId: 'biz-a' }, db, sa: !!sa } }; };
const fails = async (p, reason, re) => { let e = null; try { await p; } catch (x) { e = x; } assert.ok(e, 'היה צריך להיכשל'); assert.equal(e.details && e.details.reason, reason, e.message); if (re) assert.match(e.message, re); assert.ok(!JSON.stringify([e.message, e.details]).includes(TOK)); return e; };
const jpg = (n) => { const b = Buffer.alloc(n || 500, 1); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return b; };
const why = (fn, reason) => assert.throws(fn, (e) => e.details.reason === reason, reason);
beforeEach(() => { calls = []; reply = () => ({ j: { success: true } }); });

describe('בדיקת קלט', () => {
  it('about: 1–139 תווים, שורה אחת, בלי תווי כיוון נסתרים', () => {
    assert.deepEqual(P.profBody({ about: ' שלום\nעולם\u202e ' }), { about: 'שלום עולם' });
    assert.equal(P.profBody({ about: 'א'.repeat(139) }).about.length, 139);
    why(() => P.profBody({ about: 'א'.repeat(140) }), 'bad-about'); why(() => P.profBody({ about: '  ' }), 'bad-about'); why(() => P.profBody({ about: 5 }), 'bad-about');
  });
  it('address 256, description 512 (ירידת שורה נשמרת), ריק מותר', () => {
    assert.deepEqual(P.profBody({ address: '', description: 'א\r\nב' }), { address: '', description: 'א\nב' });
    why(() => P.profBody({ address: 'x'.repeat(257) }), 'bad-address'); why(() => P.profBody({ description: 'x'.repeat(513) }), 'bad-description');
  });
  it('email', () => {
    assert.equal(P.profBody({ email: 'a.b@x.co.il' }).email, 'a.b@x.co.il'); assert.equal(P.profBody({ email: '' }).email, '');
    for (const e of ['a@b', 'a b@c.com', '@c.com', 'a@c.com<x>', 'a'.repeat(125) + '@c.com']) why(() => P.profBody({ email: e }), 'bad-email');
  });
  it('websites: עד 2, רק http/https, בלי סיסמה, כפול יוצא', () => {
    assert.deepEqual(P.profBody({ websites: ['https://x.co.il/a', 'http://y.com'] }).websites, ['https://x.co.il/a', 'http://y.com']);
    assert.deepEqual(P.profBody({ websites: ['https://x.co.il', 'https://x.co.il'] }).websites, ['https://x.co.il']);
    assert.deepEqual(P.profBody({ websites: [] }).websites, []);
    for (const w of ['javascript:alert(1)', 'ftp://x.com', 'x.com', 'https://localhost', 'https://u:p@x.com', 'https:x.com', 'https://x.com/' + 'a'.repeat(260)]) why(() => P.profBody({ websites: [w] }), 'bad-websites');
    why(() => P.profBody({ websites: ['https://a.co', 'https://b.co', 'https://c.co'] }), 'bad-websites'); why(() => P.profBody({ websites: 'https://a.co' }), 'bad-websites');
  });
  it('vertical מהרשימה בלבד; שדה זר ובקשה ריקה נדחים', () => {
    assert.equal(P.profBody({ vertical: 'RETAIL' }).vertical, 'RETAIL');
    for (const v of ['', 'retail', 'UNDEFINED', 'constructor']) why(() => P.profBody({ vertical: v }), 'bad-vertical');
    why(() => P.profBody({ messaging_product: 'x' }), 'bad-field'); why(() => P.profBody({ profile_picture_handle: 'x' }), 'bad-field');
    for (const f of [{}, null, [], 'x']) why(() => P.profBody(f), 'bad-input');
  });
  it('שאלות מהירות: עד 4, עד 80, בלי אימוג\'י ובלי כפולות; ספרות מותרות', () => {
    assert.deepEqual(P.promptsOf([' מה השעות? ', '', 'יש משלוחים ב-24 שעות?']), ['מה השעות?', 'יש משלוחים ב-24 שעות?']); assert.deepEqual(P.promptsOf([]), []);
    for (const a of [['a', 'b', 'c', 'd', 'e'], ['x'.repeat(81)], ['היי 😀'], ['🇮🇱'], ['1️⃣'], ['א', 'א'], [1], 'x']) why(() => P.promptsOf(a), 'bad-prompts');
  });
  it('תמונה: לפי הבתים הראשונים, עד 5MB', () => {
    assert.equal(P.photoOf(jpg().toString('base64')).mime, 'image/jpeg');
    assert.equal(P.photoOf(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300)]).toString('base64')).mime, 'image/png');
    assert.equal(P.photoOf(jpg(P.PHOTO_MAX).toString('base64')).buf.length, P.PHOTO_MAX);
    why(() => P.photoOf(jpg(P.PHOTO_MAX + 1).toString('base64')), 'photo-big'); why(() => P.photoOf(jpg(P.PHOTO_MAX + 100).toString('base64')), 'photo-big');
    for (const b of ['', null, 'data:image/jpeg;base64,/9j/', 'א'.repeat(400), Buffer.alloc(300, 65).toString('base64'), Buffer.from('<svg onload=1>'.repeat(20)).toString('base64')]) why(() => P.photoOf(b), 'bad-photo');
  });
});

describe('get', () => {
  const PROF = { data: [{ about: 'א', address: 'ב', description: 'ג', email: 'a@b.co', websites: ['https://x.co'], vertical: 'RETAIL', profile_picture_url: 'https://pps.whatsapp.net/v/1.jpg', messaging_product: 'whatsapp' }] };
  it('קריאה מלאה; האסימון לא חוזר; שום כתיבה', async () => {
    reply = (c) => ({ j: c.path.endsWith('profile') ? PROF : { verified_name: 'חנות', name_status: 'APPROVED', display_phone_number: '+972 1', quality_rating: 'GREEN', conversational_automation: { prompts: ['שאלה'] } } });
    const { db, a } = env(); const r = await run({ op: 'get' }, a);
    assert.deepEqual(r.prof, { about: 'א', address: 'ב', description: 'ג', email: 'a@b.co', websites: ['https://x.co'], vertical: 'RETAIL', photo: 'https://pps.whatsapp.net/v/1.jpg' });
    assert.deepEqual(r.name, { cur: 'חנות', st: 'APPROVED', stL: 'אושר', num: '+972 1', quality: 'GREEN' }); assert.deepEqual(r.auto, { prompts: ['שאלה'] });
    assert.ok(r.ok && r.connected && r.canPhoto); assert.ok(!JSON.stringify(r).includes(TOK));
    assert.ok(calls.every((c) => c.m === 'GET' && c.auth === 'Bearer ' + TOK)); assert.equal(db.log.length, 0); assert.equal(calls.length, 2);
  });
  it('החלק השני נכשל בגלל השאלות – השם עדיין נקרא, auto=null; נכשל לגמרי – name=null', async () => {
    reply = (c) => (c.path.endsWith('profile') ? { j: { data: [] } } : /conv/.test(c.q.fields) ? { status: 400, j: { error: { code: 100 } } } : { j: { verified_name: 'חנות' } });
    let r = await run({ op: 'get' }, env().a); assert.equal(r.name.cur, 'חנות'); assert.equal(r.auto, null); assert.equal(r.prof.about, '');
    reply = (c) => (c.path.endsWith('profile') ? { j: PROF } : { status: 400 });
    r = await run({ op: 'get' }, env().a); assert.equal(r.name, null); assert.equal(r.prof.about, 'א');
  });
  it('לא מחובר – בלי פנייה ל-Meta; תמונה מכתובת זרה לא מוחזרת', async () => {
    assert.deepEqual(await run({ op: 'get' }, env({}).a), { ok: true, connected: false }); assert.equal(calls.length, 0);
    await fails(run({ op: 'save', f: { about: 'א' } }, env({}).a), 'not-connected'); assert.equal(calls.length, 0);
    for (const u of ['http://pps.whatsapp.net/x', 'https://evil.com/x', 'https://whatsapp.net.evil.com/x', 'javascript:1']) assert.equal(P.picUrl(u), '');
  });
});

describe('save / photo / auto', () => {
  it('save: רק השדות שנשלחו; יומן עם שמות השדות בלבד', async () => {
    const { db, a } = env(null, true); const r = await run({ op: 'save', f: { about: 'סוד-תוכן', websites: [] } }, a);
    assert.deepEqual(r, { ok: true, f: { about: 'סוד-תוכן', websites: [] } }); assert.equal(calls.length, 1);
    assert.equal(calls[0].path, PN + '/whatsapp_business_profile'); assert.deepEqual(calls[0].body, { messaging_product: 'whatsapp', about: 'סוד-תוכן', websites: [] });
    assert.equal(db.log.length, 1); assert.deepEqual([db.log[0].act, db.log[0].note, db.log[0].who, db.log[0].ch, db.log[0].by], ['waProf', 'about,websites', 'sa', 'wa', 'u1']);
  });
  it('photo: סשן העלאה → בתים → handle', async () => {
    const buf = jpg(700);
    reply = (c) => ({ j: c.path.endsWith('/uploads') ? { id: 'upload:MTphdHRh?sig=ARZ' } : c.path.startsWith('upload') ? { h: '4::aW==' } : { success: true } });
    const { db, a } = env(); assert.deepEqual(await run({ op: 'photo', b64: buf.toString('base64') }, a), { ok: true });
    assert.equal(calls[0].path, '123456789/uploads'); assert.deepEqual(calls[0].q, { file_length: '700', file_type: 'image/jpeg', file_name: 'logo.jpg' });
    assert.equal(calls[1].auth, 'OAuth ' + TOK); assert.equal(calls[1].h.file_offset, '0'); assert.equal(calls[1].q.sig, 'ARZ'); assert.ok(buf.equals(calls[1].body));
    assert.deepEqual(calls[2].body, { messaging_product: 'whatsapp', profile_picture_handle: '4::aW==' }); assert.equal(db.log[0].act, 'waProfPic');
  });
  it('photo: תשובה בלי מזהה / בלי handle – שגיאה, ולא ממשיכים', async () => {
    reply = () => ({ j: { id: '../me' } }); await fails(run({ op: 'photo', b64: jpg().toString('base64') }, env().a), 'meta-rejected'); assert.equal(calls.length, 1);
    calls = []; reply = (c) => ({ j: c.path.endsWith('/uploads') ? { id: 'upload:x' } : {} }); await fails(run({ op: 'photo', b64: jpg().toString('base64') }, env().a), 'meta-rejected'); assert.equal(calls.length, 2);
  });
  it('auto: רק prompts נשלח', async () => {
    const { db, a } = env(); assert.deepEqual(await run({ op: 'auto', prompts: ['מה השעות?', ''] }, a), { ok: true, prompts: ['מה השעות?'] });
    assert.equal(calls[0].path, PN + '/conversational_automation'); assert.deepEqual(calls[0].body, { prompts: ['מה השעות?'] }); assert.equal(db.log[0].act, 'waProfAuto');
  });
  it('קלט לא תקין / פעולה זרה – בלי פנייה ל-Meta ובלי ספירה', async () => {
    const { db, a } = env();
    await fails(run({ op: 'save', f: { about: '' } }, a), 'bad-about'); await fails(run({ op: 'photo', b64: 'x' }, a), 'bad-photo'); await fails(run({ op: 'auto', prompts: ['😀'] }, a), 'bad-prompts'); await fails(run({ op: 'name' }, a), 'bad-op');
    assert.equal(calls.length, 0); assert.equal(db.docs['sec_cfg/waprof_use'], undefined); assert.equal(db.log.length, 0);
  });
  it('מגבלת שמירות לשעה', async () => {
    const { a } = env(); for (let i = 0; i < HOUR; i++) await run({ op: 'save', f: { about: 'א' + i } }, a);
    await fails(run({ op: 'save', f: { about: 'ב' } }, a), 'rate-limit'); assert.equal(calls.length, HOUR); await run({ op: 'get' }, a);
  });
});

describe('שגיאות Meta והרשאות', () => {
  it('כל שגיאה בעברית עם סיבה, ובלי יומן הצלחה', async () => {
    const E = (code, status, message) => ({ status: status || 400, j: { error: { code, message } } });
    for (const [r, reason, re] of [[E(190, 401), 'meta-token', /לחבר שוב/], [E(200, 403, 'perm'), 'meta-perm', /הרשאה/], [E(10), 'meta-perm', /הרשאה/], [E(80007), 'meta-rate', /כמה דקות/], [E(100, 400, 'bad about ' + 'A'.repeat(60) + ' see https://x.co/y'), 'meta-rejected', /Meta: bad about <x> see\)/], [{ net: 1 }, 'wa-unavailable', /נסו שוב/], [{ status: 500 }, 'wa-unavailable', /נסו שוב/], [{ j: { success: false } }, 'meta-rejected', /בדקו/]]) {
      reply = () => r; const { db, a } = env(); await fails(run({ op: 'save', f: { about: 'א' } }, a), reason, re); assert.equal(db.log.length, 0);
    }
  });
  it('לא מחובר למערכת – נחסם; הפונקציה מוגדרת בשני האזורים עם הסודות', async () => {
    await assert.rejects(MOD._core.call.secWaProf({ data: { op: 'get' } }), (e) => e.code === 'unauthenticated'); assert.equal(calls.length, 0);
    const ep = MOD.secWaProf.__endpoint; assert.ok(ep.callableTrigger); assert.deepEqual([...ep.region].sort(), ['europe-west1', 'us-central1']);
    assert.deepEqual(ep.secretEnvironmentVariables.map((x) => x.key).sort(), ['WA_ACCESS_TOKEN', 'WA_TOK_KEY']);
  });
});
