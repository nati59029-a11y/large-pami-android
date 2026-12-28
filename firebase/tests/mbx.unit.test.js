'use strict';
// "מייל" ו"וואטסאפ" באפליקציה (functions/mbx.js, 22.12.2026). בלי אמולטור: Firestore ו-Storage בזיכרון, ו-Gmail / Meta – שרתי דמה מקומיים.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto'), http = require('node:http');
const FF = require('./fake-fs');
process.env.FUNCTIONS_EMULATOR = 'true'; process.env.GCLOUD_PROJECT = 'demo-largpeami';
const KEY = Buffer.alloc(32, 5).toString('base64');
Object.assign(process.env, { SEC_GOOGLE_KEY: KEY, GOOGLE_CLIENT_SECRET: 'x', GOOGLE_CLIENT_ID: 'cid', GOOGLE_OAUTH_REDIRECT: 'http://127.0.0.1/cb', WA_TOK_KEY: KEY, WA_ACCESS_TOKEN: 'GLOBAL', WA_APP_SECRET: 'appsecret' });
let F = FF.make(); const files = new Map();
const FA = '../functions/node_modules/firebase-admin/lib/';
const stub = (m, k, v) => { const p = require.resolve(m, { paths: [require('node:path').join(__dirname, '../functions')] }), real = require(p); require.cache[p].exports = new Proxy(real, { get: (t, x) => (x === k ? v : t[x]) }); };
stub('firebase-admin/firestore', 'getFirestore', () => new Proxy({}, { get: (t, k) => F[k] }));
stub('firebase-admin/storage', 'getStorage', () => ({ bucket: () => ({ file: (p) => ({ save: async (b) => { files.set(p, Buffer.from(b)); }, download: async () => { if (!files.has(p)) throw new Error('404'); return [files.get(p)]; }, delete: async () => { files.delete(p); } }) }) }));
void FA;
let srv, base, R, gmail, waFail, gq = null;
const MX = () => require('../functions/mbx.js'), W = () => require('../functions/lib/sec-wa.js');
const b64u = (s) => Buffer.from(s).toString('base64url');
before(async () => {
  srv = http.createServer((q, s) => { const c = []; q.on('data', (x) => c.push(x)); q.on('end', () => {
    const raw = Buffer.concat(c), u = new URL(q.url, 'http://x'), r = { m: q.method, p: u.pathname, q: u.searchParams, raw, auth: q.headers.authorization, ct: q.headers['content-type'] || '' }; try { r.j = JSON.parse(raw.toString()); } catch (e) { /* */ } R.push(r);
    const js = (o, code) => { s.writeHead(code || 200, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(o)); };
    if (u.pathname === '/token') return js({ access_token: 'AT' });
    if (/\/threads$/.test(u.pathname)) return js(gq ? gq(u.searchParams) : { threads: Object.keys(gmail).map((id) => ({ id })), nextPageToken: 'N' });
    let m = /\/threads\/(\w+)$/.exec(u.pathname); if (m) return js(gmail[m[1]]);
    if (/\/attachments\//.test(u.pathname)) return js({ data: b64u('FILE') });
    if (/\/labels\/INBOX$/.test(u.pathname)) return js({ threadsUnread: 7 });
    if ((m = /\/messages\/(\w+)$/.exec(u.pathname)) && q.method === 'GET' && u.pathname.includes('gmail')) return js(Object.values(gmail).flatMap((t) => t.messages).find((x) => x.id === m[1]));
    if (/messages\/send$/.test(u.pathname)) return js({ id: 'sent1', threadId: 'T1' });
    if (/\/(modify|trash)$/.test(u.pathname)) return js({});
    if (/\/v21\.0\/MEDIA1$/.test(u.pathname)) return js({ url: base + '/file', mime_type: 'image/jpeg', file_size: 4 });
    if (u.pathname === '/file') { s.writeHead(200); return s.end('IMG!'); }
    if (/\/media$/.test(u.pathname)) return js({ id: 'UP1' });
    if (/\/111000\/messages$/.test(u.pathname)) { if (waFail) return js({ error: { code: waFail } }, 400); return js({ messages: [{ id: 'wamid.OUT' + R.length }] }); }
    return js({ ok: true }); }); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); base = 'http://127.0.0.1:' + srv.address().port;
  process.env.WA_GRAPH_BASE = base; process.env.GOOGLE_API_BASE = base;
});
after(() => srv.close());
const B = 'b/biza/', BOX = 'gm' + 'a'.repeat(16), BOX2 = 'gm' + 'b'.repeat(16);
const part = (h) => ({ mimeType: 'multipart/mixed', headers: Object.entries(h).map(([name, value]) => ({ name, value })) });
beforeEach(async () => {
  F = FF.make(); files.clear(); R = []; waFail = 0; gq = null; MX()._core.atc.clear();
  const s = (p, v) => F.doc(p).set(v);
  for (const b of ['biza', 'bizb']) await s('b/' + b, { status: 'active', dataRoot: 'b', name: b, features: { secretary: true } });
  for (const [u, b, r] of [['m1', 'biza', 'admin'], ['m2', 'biza', 'admin'], ['e1', 'biza', 'worker'], ['e2', 'biza', 'worker'], ['mb', 'bizb', 'admin'], ['su', 'bizb', 'admin']]) { await s('users/' + u, { bizId: b, role: r, active: true }); await s('b/' + b + '/' + (r === 'admin' ? 'admins/' : 'staff/') + u, { name: 'שם ' + u, email: u + '@x.example', active: true }); }
  await s('superadmins/su', { x: 1 });
  await s(B + 'sec_cfg/wa', { pnid: '111000', num: '97230000000', link: 'coexist', tpls: [{ name: 'hello', label: 'פתיחה', lang: 'he' }] });
  await s('sec_route/111000', { biz: 'biza', mgr: { 972500000001: 'm1' } });
  await s(B + 'sec_cfg/mail', { boxes: { [BOX]: { addr: 'office@x.example', st: 'ok', at: 1, clean: true }, [BOX2]: { addr: 'two@x.example', st: 'ok', at: 1, clean: false } } });
  const G = require('../functions/lib/sec-google.js'); for (const id of [BOX, BOX2]) { const p = G.tokPath('mail', id); await s(B + p, { box: G.seal(KEY, 'biza', p, { rt: 'RT' }) }); }
  gmail = { T1: { id: 'T1', messages: [{ id: 'M1', internalDate: '1000', labelIds: ['INBOX', 'UNREAD'], snippet: 'a &amp; b', payload: Object.assign(part({ From: '"כהן, שרה" <sara@x.example>', To: 'office@x.example, "R" <r@x.example>', Subject: '=?UTF-8?B?' + Buffer.from('שלום').toString('base64') + '?=', 'Message-ID': '<m1@x.example>' }), { parts: [{ mimeType: 'text/html', headers: [], body: { data: b64u('<p onclick="x()">גוף</p><script>bad()</script><a href="javascript:z()">k</a>') } }, { mimeType: 'application/pdf', filename: 'א.pdf', headers: [], body: { attachmentId: 'ATT1', size: 4 } }] }) }] } };
});
const call = async (fn, uid, data) => { try { return await MX()._core.call[fn]({ auth: { uid, token: { email: uid + '@x.example' } }, data: data || {} }); } catch (e) { if (!e.details) throw e; return { err: e.details.reason, msg: e.message }; } };
const acc = (d) => F.doc(B + 'sec_cfg/mbx').set(d);
const sid = () => 's' + crypto.randomBytes(12).toString('hex');
const now = () => Date.now(), ts = (d) => String(Math.floor((now() + (d || 0)) / 1000));
const wb = (field, v) => ({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field, value: Object.assign({ metadata: { display_phone_number: '97230000000', phone_number_id: '111000' } }, v) }] }] });
const inb = (from, id, text, o) => wb('messages', { contacts: [{ wa_id: from, profile: { name: 'לקוח' } }], messages: [Object.assign({ from, id, timestamp: ts(), type: 'text', text: { body: text } }, o)] });
const hook = (b) => MX()._core.hook(b, now());
const C1 = '972541111111', C2 = '972542222222';

describe('הרשאות', () => {
  it('עובד בלי הרשאה – אין מייל, אין וואטסאפ, אין הגדרות', async () => {
    assert.deepEqual([(await call('mbxState', 'e1')).mail, (await call('mbxState', 'e1')).wa], ['', '']);
    assert.equal((await call('mbxMail', 'e1', { op: 'list' })).err, 'no-mail'); assert.equal((await call('mbxWa', 'e1', { op: 'chats' })).err, 'no-wa'); assert.equal((await call('mbxCfg', 'e1', { op: 'get' })).err, 'not-manager');
  });
  it('צפייה בלבד לא שולחת; ביטול גישה חוסם מיד', async () => {
    assert.ok((await call('mbxCfg', 'm1', { op: 'staff', uid: 'e1', k: 'wa', v: 'r' })).ok); await call('mbxCfg', 'm1', { op: 'staff', uid: 'e1', k: 'mail', v: 'r' });
    await hook(inb(C1, 'w1', 'היי'));
    assert.equal((await call('mbxWa', 'e1', { op: 'chats' })).L.length, 1);
    assert.equal((await call('mbxWa', 'e1', { op: 'send', wa: C1, text: 'x', sendId: sid() })).err, 'read-only');
    assert.equal((await call('mbxMail', 'e1', { op: 'send', to: ['a@x.example'], text: 'x', sendId: sid() })).err, 'read-only');
    await call('mbxCfg', 'm1', { op: 'staff', uid: 'e1', k: 'wa', v: '' }); assert.equal((await call('mbxWa', 'e1', { op: 'chats' })).err, 'no-wa');
  });
  it('בידוד: עסק אחר לא רואה, ומנהל־על שאינו מנהל בעסק לא רואה תוכן', async () => {
    await hook(inb(C1, 'w1', 'סודי'));
    assert.equal((await call('mbxWa', 'mb', { op: 'chats' })).L.length, 0);
    assert.equal((await call('mbxWa', 'su', { op: 'chats', bizId: 'biza' })).err, 'no-wa'); assert.equal((await call('mbxMail', 'su', { op: 'list', bizId: 'biza' })).err, 'no-mail');
    assert.equal((await call('mbxWa', 'mb', { op: 'chats', bizId: 'biza' })).err, 'foreign-biz');
  });
  it('תיבות לפי עובד', async () => {
    await acc({ mail: { e1: 'r' }, mb: { e1: [BOX2] } });
    assert.deepEqual((await call('mbxMail', 'e1', { op: 'boxes' })).boxes.map((b) => b.id), [BOX2]); assert.equal((await call('mbxMail', 'e1', { op: 'list', box: BOX })).err, 'no-box'); assert.ok((await call('mbxMail', 'e1', { op: 'list', box: BOX2 })).ok);
  });
});
describe('וואטסאפ', () => {
  it('נכנסת, כפולה, הד מהטלפון, סטטוס, תגובה ומחיקה', async () => {
    await hook(inb(C1, 'w1', 'שלום')); await hook(inb(C1, 'w1', 'שלום'));
    let r = await call('mbxWa', 'm1', { op: 'chats' }); assert.equal(r.L[0].un, 1); assert.equal(r.L[0].name, 'לקוח');
    await hook(wb('smb_message_echoes', { message_echoes: [{ from: '97230000000', to: C1, id: 'p1', timestamp: ts(1000), type: 'text', text: { body: 'מהטלפון' } }] }));
    await hook(wb('messages', { statuses: [{ id: 'p1', status: 'read' }] })); await hook(wb('messages', { statuses: [{ id: 'p1', status: 'delivered' }] }));
    await hook(inb(C1, 'w2', '', { type: 'reaction', reaction: { message_id: 'p1', emoji: '👍' } }));
    r = await call('mbxWa', 'm1', { op: 'msgs', wa: C1 }); assert.deepEqual(r.L.map((m) => [m.d, m.x]), [['i', 'שלום'], ['o', 'מהטלפון']]); assert.equal(r.L[1].st, 'read'); assert.equal(r.L[1].rx.i, '👍');
    await hook(inb(C1, 'w3', '', { type: 'revoke', revoke: { original_message_id: 'p1' } })); // הצד השני לא יכול למחוק הודעה שלנו
    await hook(inb(C1, 'w4', '', { type: 'revoke', revoke: { original_message_id: 'w1' } }));
    r = await call('mbxWa', 'm1', { op: 'msgs', wa: C1 }); assert.equal(r.L[0].del, true); assert.equal(r.L[0].x, ''); assert.equal(r.L[1].del, undefined);
  });
  it('שליחה: יוצאת ל-Meta פעם אחת, עם שם השולח; לחיצה כפולה לא שולחת שוב', async () => {
    await acc({ wa: { e1: 'w' } }); await hook(inb(C1, 'w1', 'שלום'));
    const id = sid(), a = await call('mbxWa', 'e1', { op: 'send', wa: C1, text: 'תשובה', sendId: id }), b = await call('mbxWa', 'e1', { op: 'send', wa: C1, text: 'תשובה', sendId: id });
    assert.equal(a.m.byN, 'שם e1'); assert.equal(b.already, true);
    const s = R.filter((x) => /messages$/.test(x.p) && x.j.type === 'text'); assert.equal(s.length, 1); assert.equal(s[0].j.to, C1); assert.equal(s[0].j.text.body, 'תשובה');
    assert.equal((await call('mbxWa', 'e1', { op: 'msgs', wa: C1 })).L.length, 2);
  });
  it('מצב העוזרת בשיחה: רק בעסק עם הזמנות, רק ללקוח שהיא מנהלת, ובלי לשנות כלום', async () => {
    await hook(inb(C1, 'w1', 'שלום')); const g = async () => { const r = await call('mbxWa', 'm1', { op: 'msgs', wa: C1 }); assert.equal(r.ok, true); return r.bot; };
    assert.equal(await g(), null); await F.doc('b/biza').set({ features: { secretary: true, orders: true } }, { merge: true }); await F.doc(B + 'sec_cfg/wo').set({ on: true, who: 'all' });
    assert.equal(await g(), null); // אין כרטיס
    await F.doc(B + 'sec_wo/' + C1).set({ wa: C1, man: true, need: 'agent', cart: { items: [{ pid: 'x' }] } }); assert.deepEqual(await g(), { man: true, need: 'הלקוח ביקש נציג', cart: true });
    for (const k of ['c', 'd']) { const r = await call('mbxWa', 'm1', { op: 'send', wa: C1, text: 'תשובה ' + k, sendId: 's' + k.repeat(24) }); assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(r.bot, { man: true, need: '', cart: true }); assert.equal((await g()).man, true); }
    await F.doc(B + 'sec_wo/' + C1).set({ wa: C1, man: false, need: '' }); assert.deepEqual(await g(), { man: false, need: '', cart: false });
    await F.doc(B + 'sec_cfg/wo').set({ on: false }); assert.equal(await g(), null); await F.doc('b/biza').set({ features: { secretary: true, orders: false } }, { merge: true }); await F.doc(B + 'sec_cfg/wo').set({ on: true, who: 'all' }); assert.equal(await g(), null);
  });
  it('מעל 24 שעות: טקסט נחסם, תבנית עוברת; דחייה מ-Meta מאפשרת ניסיון חוזר', async () => {
    assert.equal((await call('mbxWa', 'm1', { op: 'send', wa: C2, text: 'x', sendId: sid() })).err, 'window-closed'); assert.ok((await call('mbxWa', 'm1', { op: 'tpl', wa: C2, name: 'hello', sendId: sid() })).ok);
    await hook(inb(C1, 'w1', 'שלום')); waFail = 131000; const id = sid(); assert.equal((await call('mbxWa', 'm1', { op: 'send', wa: C1, text: 'x', sendId: id })).err, 'wa-rejected'); waFail = 0; assert.ok((await call('mbxWa', 'm1', { op: 'send', wa: C1, text: 'x', sendId: id })).ok);
  });
  it('ברירת מחדל "כולם רואים"; שיחה שהוסתרה – רק מי שהסתיר, בכל הדרכים', async () => {
    await acc({ wa: { e1: 'w' } }); await hook(inb(C1, 'w1', 'פרטי לגמרי', {})); await hook(inb(C2, 'w2', 'פרטי אחר'));
    const mid = W().msgId('w1');
    assert.equal((await call('mbxWa', 'e1', { op: 'chats' })).L.length, 2); assert.equal((await call('mbxWa', 'e1', { op: 'vis', wa: C1, v: 'hide' })).err, 'not-manager');
    await call('mbxWa', 'm1', { op: 'vis', wa: '054-1111111', v: 'hide' });
    for (const u of ['e1', 'm2']) { assert.deepEqual((await call('mbxWa', u, { op: 'chats' })).L.map((c) => c.wa), [C2]); assert.deepEqual((await call('mbxWa', u, { op: 'search', q: 'פרטי' })).L.map((c) => c.wa), [C2]); assert.equal((await call('mbxWa', u, { op: 'msgs', wa: C1 })).err, 'hidden'); assert.equal((await call('mbxWa', u, { op: 'send', wa: C1, text: 'x', sendId: sid() })).err, 'hidden'); }
    await F.doc(B + 'wam/' + mid).update({ ty: 'image', md: { id: 'MEDIA1', mime: 'image/jpeg', fn: '' } }); assert.equal((await call('mbxWa', 'e1', { op: 'media', id: mid })).err, 'hidden');
    await hook(inb(C1, 'w9', 'עוד')); assert.equal((await call('mbxState', 'e1')).waN, 1); assert.equal((await call('mbxWa', 'm1', { op: 'chats' })).L.length, 2);
  });
  it('ברירת מחדל "רק מה שאישרתי": עובד רואה רק אחרי אישור', async () => {
    await acc({ wa: { e1: 'r' }, waDef: 'hide' }); await hook(inb(C1, 'w1', 'א')); assert.equal((await call('mbxWa', 'e1', { op: 'chats' })).L.length, 0);
    await call('mbxWa', 'm2', { op: 'vis', wa: C1, v: 'show' }); assert.equal((await call('mbxWa', 'e1', { op: 'chats' })).L.length, 1);
  });
  it('המספר הפרטי של מנהל נחסם מראש', async () => { await acc({ wa: { e1: 'w' } }); await hook(inb('972500000001', 'w1', 'יומן')); assert.equal((await call('mbxWa', 'e1', { op: 'chats' })).L.length, 0); assert.equal((await call('mbxWa', 'm1', { op: 'chats' })).L.length, 1); });
  it('קובץ נכנס: נשמר דרך התור, ונפתח גם אחרי ש-Meta מחקה', async () => {
    await hook(inb(C1, 'w1', '', { type: 'image', image: { id: 'MEDIA1', mime_type: 'image/jpeg' } })); const q = [...F.D.entries()].find(([k]) => k.startsWith('mbxq/')); assert.equal(q[1].k, 'med'); await MX()._core.work(q[1]);
    R = []; const r = await call('mbxWa', 'm1', { op: 'media', id: W().msgId('w1') }); assert.equal(Buffer.from(r.b64, 'base64').toString(), 'IMG!'); assert.equal(R.length, 0);
  });
  it('שליחת קובץ: העלאה ואז הודעה', async () => { await hook(inb(C1, 'w1', 'שלום')); const r = await call('mbxWa', 'm1', { op: 'file', wa: C1, text: 'הנה', f: { fn: 'הצעה.pdf', mime: 'application/pdf', b64: Buffer.from('%PDF').toString('base64') }, sendId: sid() }); assert.ok(r.ok, JSON.stringify(r)); const s = R.find((x) => x.j && x.j.type === 'document'); assert.deepEqual(s.j.document, { id: 'UP1', caption: 'הנה', filename: 'הצעה.pdf' }); });
  it('היסטוריה ואנשי קשר: דרך התור, בלי "לא נקראו", בלי כפילות, קובץ מגיע אחר כך', async () => {
    await hook(wb('smb_app_state_sync', { state_sync: [{ type: 'contact', action: 'add', contact: { full_name: 'דוד לוי', phone_number: C1 } }] }));
    const h = (extra) => wb('history', Object.assign({ history: [{ metadata: { phase: 0, progress: 100 }, threads: [{ id: C1, messages: [{ from: C1, id: 'h1', timestamp: ts(-9e8), type: 'text', text: { body: 'ישן' }, history_context: { status: 'READ' } }, { from: '97230000000', to: C1, id: 'h2', timestamp: ts(-8e8), type: 'media_placeholder', history_context: { status: 'read' } }] }] }] }, extra));
    const run = async () => { for (const [k, v] of [...F.D.entries()].filter(([x]) => x.startsWith('mbxq/'))) { await MX()._core.work(v); F.D.delete(k); } };
    await hook(h()); await run(); await hook(h()); await run();
    await hook(wb('history', { messages: [{ from: '97230000000', to: C1, id: 'h2', timestamp: ts(-8e8), type: 'image', image: { id: 'MEDIA1', mime_type: 'image/jpeg' } }] })); await run();
    const c = (await call('mbxWa', 'm1', { op: 'chats' })).L[0], m = (await call('mbxWa', 'm1', { op: 'msgs', wa: C1 })).L; assert.equal(c.name, 'דוד לוי'); assert.equal(c.un, 0); assert.deepEqual(m.map((x) => [x.d, x.ty]), [['i', 'text'], ['o', 'image']]); assert.equal(files.size, 0);
  });
  it('חיפוש מוצא מילה גם עם ה"א הידיעה', async () => { await hook(inb(C1, 'w1', 'מתי החשבונית מוכנה?')); assert.equal((await call('mbxWa', 'm1', { op: 'search', q: 'חשבונית' })).L.length, 1); assert.equal((await call('mbxWa', 'm1', { op: 'search', q: 'קרטון' })).L.length, 0); });
  it('הודעות שהמזכירה כבר קיבלה נכנסות לשיחות', async () => { await F.doc(B + 'sec_in/a').set({ ch: 'wa', from: C1, wamid: 'o1', t: 5, type: 'text', text: 'ישן' }); await F.doc(B + 'sec_draft/d').set({ st: 'sent', wa: C1, wamid: 'o2', sentAt: 9, text: 'ענינו' }); await F.doc(B + 'sec_draft/e').set({ st: 'sent', ch: 'mail', wa: C1, wamid: 'o3', text: 'מייל' }); await MX()._core.work({ biz: 'biza', k: 'fill' }); assert.deepEqual((await call('mbxWa', 'm1', { op: 'msgs', wa: C1 })).L.map((m) => m.x), ['ישן', 'ענינו']); });
  it('הודעה שהמערכת שולחת לבד מופיעה בשיחה', async () => { const T = require('../functions/lib/tenant.js'); await T.runInBiz({ bizId: 'biza', prefix: B }, () => W().send('tk', '111000', C1, { text: 'אוטומטי' })); assert.equal((await call('mbxWa', 'm1', { op: 'msgs', wa: C1 })).L[0].x, 'אוטומטי'); });
});
describe('webhook', () => {
  const post = async (body, sig) => { const raw = Buffer.from(JSON.stringify(body)); let code; const h = { 'content-length': String(raw.length), 'x-hub-signature-256': sig || 'sha256=' + crypto.createHmac('sha256', 'appsecret').update(raw).digest('hex') }; const res = { status: (c) => { code = c; return res; }, set: () => res, send: () => res }; await require('../functions/secretary-wa.js')._core.handleHook({ method: 'POST', rawBody: raw, get: (k) => h[k.toLowerCase()] }, res); return code; };
  const big = (f) => wb(f, { history: [{ threads: [{ id: C1, messages: Array.from({ length: 3000 }, (_, i) => ({ from: C1, id: 'b' + i, timestamp: ts(-1e6), type: 'text', text: { body: 'ט'.repeat(60) } })) }] }] });
  it('היסטוריה גדולה עוברת רק עם חתימה; גוף גדול אחר נדחה', async () => { assert.equal(await post(big('history')), 200); assert.equal(await post(big('history'), 'sha256=' + '0'.repeat(64)), 413); assert.equal(await post(big('messages')), 413); });
});
describe('מייל', () => {
  it('רשימה ושרשור: שמות, נושא מקודד, HTML מנוקה, קבצים, סימון כנקרא רק עם הרשאת ניהול', async () => {
    const l = await call('mbxMail', 'm1', { op: 'list', q: 'x' }); assert.deepEqual([l.L[0].subj, l.L[0].who, l.L[0].snip, l.L[0].att, l.next], ['שלום', ['כהן, שרה'], 'a & b', true, 'N']);
    const t = await call('mbxMail', 'm1', { op: 'thread', id: 'T1' }), m = t.L[0]; assert.ok(!/onclick|script|javascript/i.test(m.html), m.html); assert.match(m.html, /גוף/); assert.deepEqual(m.to.map((x) => x.a), ['office@x.example', 'r@x.example']); assert.equal(m.att[0].fn, 'א.pdf');
    assert.equal(R.filter((r) => /modify$/.test(r.p)).length, 1); R = []; await call('mbxMail', 'm1', { op: 'thread', id: 'T1', box: BOX2 }); assert.equal(R.filter((r) => /modify$/.test(r.p)).length, 0);
    assert.equal((await call('mbxMail', 'm1', { op: 'act', id: 'T1', v: 'trash', box: BOX2 })).err, 'google-scope'); assert.equal((await call('mbxState', 'm1')).mailN, 7);
  });
  it('עובד בצפייה בלבד לא מסמן כנקרא', async () => { await acc({ mail: { e1: 'r' } }); await call('mbxMail', 'e1', { op: 'thread', id: 'T1' }); assert.equal(R.filter((r) => /modify$/.test(r.p)).length, 0); });
  it('שליחה: כמה נמענים, קובץ בעברית, שרשור, פעם אחת, ושם השולח נשמר', async () => {
    await acc({ mail: { e1: 'w' } }); const d = { op: 'send', to: ['a@x.example', 'b@x.example'], cc: ['c@x.example'], subj: 'נושא ארוך מאוד '.repeat(8), text: 'שלום\nעולם', att: [{ fn: 'מחירון.xlsx', mime: 'application/vnd.ms-excel', b64: Buffer.from('DATA').toString('base64') }], thr: 'T1', irt: '<m1@x.example>', sendId: sid() };
    assert.ok((await call('mbxMail', 'e1', d)).ok); assert.equal((await call('mbxMail', 'e1', d)).already, true);
    const s = R.filter((r) => /send$/.test(r.p)); assert.equal(s.length, 1); assert.equal(s[0].j.threadId, 'T1'); const raw = Buffer.from(s[0].j.raw, 'base64url').toString();
    assert.match(raw, /^To: a@x\.example,\r\n b@x\.example\r\nCc: c@x\.example/); assert.match(raw, /In-Reply-To: <m1@x\.example>/); assert.match(raw, /filename\*=UTF-8''%D7%9E/); assert.ok(raw.split('\r\n').every((x) => x.length < 998)); assert.ok(raw.includes(Buffer.from('DATA').toString('base64')));
    gmail.T1.messages.push({ id: 'sent1', labelIds: ['SENT'], internalDate: '2000', payload: part({ From: 'office@x.example' }) }); assert.equal((await call('mbxMail', 'm1', { op: 'thread', id: 'T1' })).L[1].byN, 'שם e1');
  });
  it('הזרקת כותרות וכתובת לא תקינה נדחות', async () => { assert.equal((await call('mbxMail', 'm1', { op: 'send', to: ['bad'], text: 'x', sendId: sid() })).err, 'bad-to'); await call('mbxMail', 'm1', { op: 'send', to: ['a@x.example'], subj: 'hi\r\nBcc: evil@x.example', text: 'x', sendId: sid() }); const raw = Buffer.from(R.find((r) => /send$/.test(r.p)).j.raw, 'base64url').toString(); assert.ok(!/\r\nBcc:/.test(raw)); });
  it('העברה: הטקסט והקבצים המקוריים מצורפים', async () => { const r = await call('mbxMail', 'm1', { op: 'send', to: ['a@x.example'], subj: 'Fwd', text: 'ראה', fwd: 'M1', sendId: sid() }); assert.ok(r.ok, JSON.stringify(r)); const raw = Buffer.from(R.find((q) => /send$/.test(q.p)).j.raw, 'base64url').toString(); assert.ok(raw.includes(Buffer.from('FILE').toString('base64'))); });
  it('מייל בקידוד עברי ישן נקרא', () => { const M = require('../functions/lib/mbx-mail.js'); assert.equal(M.bytesText(Buffer.from([0xf9, 0xec, 0xe5, 0xed]), 'text/plain; charset=windows-1255'), 'שלום'); });
});

describe('מייל – קטגוריות (27.12.2026)', () => {
  const K = require('../functions/lib/mbx-cat.js');
  const th = (id, from, subj, labels, t) => ({ id, messages: [{ id: 'm' + id, internalDate: String(t || 1000), labelIds: labels || ['INBOX'], snippet: '', payload: part({ From: from, To: 'office@x.example', Subject: subj }) }] });
  const set = () => {
    gmail = { A1: th('A1', 'Ali <noreply@notice.aliexpress.com>', 'Your order', ['INBOX', 'CATEGORY_PROMOTIONS'], 9), A2: th('A2', 'Ali <noreply@notice.aliexpress.com>', 'Invoice #55', ['INBOX'], 8), I1: th('I1', 'ספק <s@sapak.example>', 'חשבונית מס/קבלה 10', ['INBOX'], 7),
      P1: th('P1', 'Shop <ads@shop.example>', 'מבצע', ['INBOX', 'CATEGORY_PROMOTIONS'], 6), S1: th('S1', 'x@bad.example', 'invoice urgent', ['SPAM'], 5), N1: th('N1', 'דנה <dana@gmail.com>', 'שאלה', ['INBOX'], 4), N2: th('N2', 'דנה <dana@gmail.com>', 'עוד שאלה', ['INBOX'], 3) };
    gq = () => ({ threads: Object.keys(gmail).map((id) => ({ id })) }); // מועמדים רחבים מדי בכוונה: הסינון נעשה אצלנו
  };
  const ls = async (cat, u) => { const r = await call('mbxMail', u || 'm1', { op: 'list', cat }); return r.err || r.L.map((t) => t.id); };
  it('זיהוי: אלי אקספרס, חשבונית בשתי קטגוריות, פרסומות וספאם, והשאר למיון', async () => {
    set(); assert.deepEqual(await ls('ali'), ['A1', 'A2']); assert.deepEqual(await ls('inv'), ['A2', 'I1']); assert.deepEqual(await ls('promo'), ['P1', 'S1']); assert.deepEqual(await ls('_'), ['N1', 'N2']);
    const r = await call('mbxMail', 'm1', { op: 'list' }); assert.deepEqual(r.L.find((t) => t.id === 'A2').c, ['inv', 'ali']);
    assert.equal(await ls('zzz'), 'not-found');
  });
  it('מיון אחד מלמד את השולח; קטגוריה חדשה; הסרה מחזירה למיון', async () => {
    set(); const c = await call('mbxMail', 'm1', { op: 'catSet', n: ' לקוחות ' }); assert.ok(c.ok); assert.equal((await call('mbxMail', 'm1', { op: 'catSet', n: 'לקוחות' })).err, 'cat-dup');
    assert.deepEqual((await call('mbxMail', 'm1', { op: 'sort', id: 'N1', sc: 'snd', a: 'dana@gmail.com', c: [c.id] })).c, [c.id]);
    assert.deepEqual(await ls(c.id), ['N1', 'N2']); assert.deepEqual(await ls('_'), []);
    assert.equal((await call('mbxMail', 'm1', { op: 'sort', id: 'N1', sc: 'dom', a: 'dana@gmail.com', c: [c.id] })).err, 'pub-dom');
    assert.equal((await call('mbxMail', 'm1', { op: 'sort', id: 'N1', sc: 'snd', a: 'other@x.example', c: [c.id] })).err, 'bad-addr');
    await call('mbxMail', 'm1', { op: 'catRm', id: c.id }); assert.deepEqual(await ls('_'), ['N1', 'N2']); assert.equal(R.filter((r) => /trash$/.test(r.p)).length, 0);
  });
  it('עריכה: מייל אחד בלבד, והורדת "חשבוניות" משולח; סימון "חשבוניות" ליד קטגוריה לא מכניס את כל המיילים של השולח', async () => {
    set(); const c = (await call('mbxMail', 'm1', { op: 'catSet', n: 'ספקים' })).id;
    await call('mbxMail', 'm1', { op: 'sort', id: 'N2', sc: 'one', c: [c] }); assert.deepEqual(await ls(c), ['N2']); assert.deepEqual(await ls('_'), ['N1']);
    let r = await call('mbxMail', 'm1', { op: 'sort', id: 'I1', sc: 'snd', a: 's@sapak.example', c: ['inv', c] }); assert.deepEqual(r.c, ['inv', c]); assert.deepEqual(r.rules.find((x) => x.a === 's@sapak.example').c, [c]);
    r = await call('mbxMail', 'm1', { op: 'sort', id: 'I1', sc: 'snd', a: 's@sapak.example', c: [c] }); assert.deepEqual(r.c, [c]); assert.deepEqual(await ls('inv'), ['A2']);
    await call('mbxMail', 'm1', { op: 'sort', id: 'A2', sc: 'one', c: [] }); assert.deepEqual(await ls('_'), ['A2', 'N1']);
  });
  it('שולח ידני, חברה שלמה, וכתובת פסולה', async () => {
    set(); const c = (await call('mbxMail', 'm1', { op: 'catSet', n: 'חנות' })).id;
    await call('mbxMail', 'm1', { op: 'rule', cat: c, a: '@shop.example' }); assert.deepEqual(await ls(c), ['P1']); assert.deepEqual(await ls('promo'), ['S1']);
    for (const a of ['@gmail.com', 'x', '@', 'a b@x.com', '} in:sent {@x.com']) assert.equal((await call('mbxMail', 'm1', { op: 'rule', cat: c, a })).err, 'bad-addr');
    await call('mbxMail', 'm1', { op: 'rule', cat: c, a: '@shop.example', v: 'rm' }); assert.deepEqual(await ls('promo'), ['P1', 'S1']);
  });
  it('מחיקה וחסימה: רק מה שנסרק, לאשפה; השולחים נחסמים בלי כתובות העסק, בלי כפילות', async () => {
    set(); const s = await call('mbxMail', 'm1', { op: 'catScan', cat: 'promo' }); assert.deepEqual(s.L.map((t) => [t.id, t.fr[0]]), [['P1', 'ads@shop.example'], ['S1', 'x@bad.example']]);
    const b = await call('mbxMail', 'm1', { op: 'catBlk', L: ['ads@shop.example', 'office@x.example', 'm2@x.example'] }); assert.deepEqual([b.n, b.own], [1, 2]); assert.equal((await call('mbxMail', 'm1', { op: 'catBlk', L: ['ads@shop.example'] })).n, 0);
    assert.deepEqual((await F.doc(B + 'sec_cfg/mail_blk').get()).get('L').map((v) => v.a), ['ads@shop.example']);
    assert.equal(R.filter((r) => /trash$/.test(r.p)).length, 0); const d = await call('mbxMail', 'm1', { op: 'catTrash', cat: 'promo', ids: ['P1', 'S1'] }); assert.deepEqual([d.n, d.left], [2, []]);
    assert.deepEqual(R.filter((r) => /trash$/.test(r.p)).map((r) => r.p.split('/').slice(-2)[0]).sort(), ['P1', 'S1']);
    assert.equal((await call('mbxMail', 'm1', { op: 'catScan', cat: 'promo', box: BOX2 })).err, 'google-scope'); assert.equal((await call('mbxMail', 'm1', { op: 'catTrash', ids: ['P1'], box: BOX2 })).err, 'google-scope');
  });
  it('עובד רואה קטגוריות אבל לא משנה; עסק אחר מנותק', async () => {
    set(); await acc({ mail: { e1: 'w' } }); assert.deepEqual(await ls('ali', 'e1'), ['A1', 'A2']); assert.equal((await call('mbxMail', 'e1', { op: 'list' })).rules, undefined);
    for (const op of ['catSet', 'catRm', 'sort', 'rule', 'catScan', 'catTrash', 'catBlk']) assert.equal((await call('mbxMail', 'e1', { op, id: 'A1', ids: ['A1'], n: 'x', cat: 'ali', L: [] })).err, 'not-manager', op);
    await call('mbxMail', 'm1', { op: 'catSet', n: 'שלי' }); assert.equal((await F.doc('b/bizb/sec_cfg/mbx_cat').get()).exists, false);
  });
  it('עמודים: ממשיך לחפש עד שיש מה להציג; אשפה לא מוצגת; רשימת שולחים ארוכה מתחלקת', async () => {
    set(); const ids = Object.keys(gmail); gq = (q) => { const i = Number(q.get('pageToken') || 0); return { threads: [{ id: ids[i] }], nextPageToken: i + 1 < ids.length ? String(i + 1) : undefined }; };
    const a = await call('mbxMail', 'm1', { op: 'list', cat: '_' }); assert.deepEqual(a.L, []); assert.ok(a.next); const b = await call('mbxMail', 'm1', { op: 'list', cat: '_', page: a.next }); assert.deepEqual(b.L.map((t) => t.id), ['N1', 'N2']); assert.equal(b.next, '');
    assert.equal((await call('mbxMail', 'm1', { op: 'list', cat: '_', page: 'AAAA' })).err, 'bad-page');
    const cfg = K.cfgOf({ exists: true, data: () => ({ L: [{ id: 'cx', n: 'א' }], R: Array.from({ length: 200 }, (_, i) => ({ a: 'sender' + i + '@example.com', c: ['cx'] })) }) }), q = K.queries(cfg, 'cx'); assert.ok(q.length > 1 && q.every((x) => x.q.length < 1500));
    set(); gmail.N1.messages[0].labelIds = ['TRASH', 'INBOX']; assert.deepEqual(await ls('_'), ['N2']);
  });
  it('נושא, דומיין', () => {
    for (const s of ['חשבונית מס 5', 'Re: Your receipt', 'הקבלה שלך', 'תעודת זיכוי 3']) assert.ok(K.isInv(s), s); for (const s of ['קבלת פנים', 'שלום', 'מתקבלה']) assert.ok(!K.isInv(s), s);
    assert.equal(K.domOf('a@news.shop.co.il'), 'shop.co.il'); assert.equal(K.domOf('a@x.y.aliexpress.com'), 'aliexpress.com');
  });
});
