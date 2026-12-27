'use strict';
// עזרה לצוות בווצאפ (secretary-help.js): הסבר לפי המדריך, בירור, סיכום ואישור, פתיחת בקשה. בלי אמולטור, בלי Meta ובלי AI.
const test = require('node:test'), assert = require('node:assert'), path = require('path'), F = (p) => require(path.join(__dirname, '..', 'functions', p));
const fsm = require(require.resolve('firebase-admin/firestore', { paths: [path.join(__dirname, '..', 'functions')] }));
let ROOT = null; const FB = Object.assign({}, fsm); Object.defineProperty(FB, 'getFirestore', { value: () => ROOT });
require.cache[require.resolve('firebase-admin/firestore', { paths: [path.join(__dirname, '..', 'functions')] })].exports = FB;
const { memDb } = require('./wa-mem'), T = F('lib/tenant'), H = F('lib/sec-help'), sharp = F('node_modules/sharp');
const W = '972501112222', M = '972503334444', NOW = Date.parse('2026-12-28T10:00:00Z');
async function world(fn, cfg) {
  const E = {}, db = ROOT = memDb(), sent = [], calls = []; let n = 0, now = NOW;
  const biz = { bizId: 'b' + Math.floor(Math.random() * 1e6), status: 'active', name: 'עסק', features: { secretary: true, requests: true, orders: true } };
  await db.doc('sec_cfg/main').set(Object.assign({ hlp: true }, cfg)); await db.doc('sec_cfg/wa').set({ pnid: '12345678' });
  await db.doc('staff/w1').set({ name: 'משה', phone: '0501112222', active: true, perms: { ord: true } }); await db.doc('admins/a1').set({ phone: '0503334444' });
  await db.doc('superadmins/s1').set({ x: 1 });
  const png = await sharp({ create: { width: 900, height: 1800, channels: 3, background: '#223' } }).png().toBuffer(), WAc = F('secretary-wa')._core, C = F('secretary')._core;
  const t0 = T.tdb, sv = [C.meter, C.settle, WAc.notifyMgrs]; T.tdb = () => db; C.meter = async () => ({ reserved: 0 }); C.settle = async () => {}; WAc.notifyMgrs = async () => {};
  // ai: תשובות המודל לפי הסדר (null = אסור לפנות)
  const say = async (from, x, ...ai) => {
    now += 5000; const id = 'x' + (++n) + 'abcdefgh', d = Object.assign({ from, pnid: '12345678', name: 'בודק', t: now, type: 'text', st: 'new', own: 'sec', ch: 'wa' }, typeof x === 'string' ? { text: x } : x.img ? { type: 'other', text: '', cap: x.cap || '', media: { id: x.img, mime: 'image/png' } } : x);
    await db.doc('sec_in/' + id).set(d); const k = sent.length, L = ai.slice();
    const o = { now, token: 't', send: async (a, b, to, p) => { if (E.down) throw new Error('down'); sent.push({ to, text: p.text }); return { wamid: 'w' }; }, multi: async (q) => { calls.push(q); if (!L.length) throw new Error('לא היה אמור לפנות למודל'); return { text: JSON.stringify(L.shift()), usage: {} }; },
      ai: async () => ({ calls: [{ name: 'staffReply', args: { kind: 'other' } }], usage: {} }), media: async () => ({ buf: png, mime: 'image/png' }), push: async () => {} };
    const who = await F('lib/sec-staff').whoOf(db, { phone: from }); assert.ok(who);
    const r = await WAc.staffWa(db, id, d, o, d.text || '', 'he', [], ''); assert.equal(L.length, 0, 'נשארו תשובות מודל שלא נצרכו');
    return { r, m: sent.length > k ? sent[sent.length - 1].text : '', id, x: (await db.doc('sec_in/' + id).get()).data() };
  };
  const q = async (c) => (await db.collection(c).get()).docs.map((d) => Object.assign({ id: d.id }, d.data()));
  try { await T.runInBiz({ bizId: biz.bizId, prefix: '', biz }, () => fn(Object.assign(E, { db, say, sent, calls, q, biz }))); } finally { T.tdb = t0; [C.meter, C.settle, WAc.notifyMgrs] = sv; }
}
const SEC = 'איך נכנסים לאפליקציה', ans = (text, src) => ({ kind: 'app', act: 'answer', text, src: src || [SEC] });
const T1 = { title: 'כפתור שמירה בהזמנה', where: 'הזמנה חדשה', what: 'לוחצים שמירה ולא קורה כלום', want: 'שההזמנה תישמר', steps: 'הוספתי מוצר', see: 'כפתור אפור' };
test('שאלה של עובד: הסבר לפי המדריך, עם ההרשאות שלו; סעיף שחסר נשלף בסבב שני', () => world(async (E) => {
  let r = await E.say(W, 'איך אני נכנס לאפליקציה?', ans('1. כותבים אימייל וסיסמה.\n2. לוחצים "כניסה".'));
  assert.match(r.m, /^היי, כאן המזכירה/); assert.match(r.m, /לוחצים "כניסה"/); assert.equal(r.x.st, 'replied'); assert.equal(r.x.stf, 'app');
  const t = E.calls[0].parts.at(-1).text; assert.match(t, /יש לו הרשאה: הזמנות\./); assert.match(t, /אין לו הרשאה: [^\n]*משכורות/);
  r = await E.say(W, 'ואם שכחתי?', { kind: 'app', act: 'look', need: ['תקלה: שכחתי סיסמה או לא קיבלתי מייל לקביעת סיסמה'] }, ans('לוחצים "שכחתי סיסמה".', ['תקלה: שכחתי סיסמה או לא קיבלתי מייל לקביעת סיסמה']));
  assert.equal(r.m, 'לוחצים "שכחתי סיסמה".'); assert.match(E.calls[2].parts.at(-1).text, /לחץ "שכחתי סיסמה/); assert.match(E.calls[2].parts.at(-1).text, /שולח: איך אני נכנס/);
}));
test('הסבר בלי מקור מהמדריך, עם קישור או עם הבטחה – לא נשלח', () => world(async (E) => {
  for (const a of [ans('לחצו על הכפתור הסודי', ['סעיף שלא קיים']), ans('היכנסו ל-www.x.com'), ans('נתקן את זה מחר')]) { const r = await E.say(W, 'איך נכנסים לאפליקציה', a); assert.match(r.m, /להעביר את השאלה לבדיקה/); assert.doesNotMatch(r.m, /סודי|www|מחר/); }
  assert.equal((await E.q('sec_appq')).length, 0); const r = await E.say(W, 'כן'); assert.match(r.m, /העברתי את השאלה/); assert.equal((await E.q('sec_appq'))[0].k, 'q');
}));
test('תקלה בצילום: בירור, סיכום, ורק "כן" פותח – פעם אחת, עם הצילום; פרט נוסף מצטרף', () => world(async (E) => {
  let r = await E.say(W, { img: 'pic1' }, { kind: 'bug', act: 'ask', text: 'מה לחצתם לפני שזה קרה?' }); assert.match(r.m, /מה לחצתם/); assert.equal(E.calls[0].parts[0].mime, 'image/jpeg');
  r = await E.say(W, 'לחצתי שמירה', { kind: 'bug', act: 'confirm', same: true, t: T1 }); assert.match(r.m, /הבנתי כך/); assert.match(r.m, /הזמנה חדשה/); assert.match(r.m, /יצורף צילום מסך אחד/); assert.equal(E.calls[1].parts.length, 2); assert.equal((await E.q('sec_appq')).length, 0);
  r = await E.say(W, 'לא, זה במסך הזמנות פתוחות', { kind: 'bug', act: 'confirm', same: true, t: Object.assign({}, T1, { where: 'הזמנות פתוחות' }) }); assert.match(r.m, /הזמנות פתוחות/);
  r = await E.say(W, 'כן'); assert.match(r.m, /פתחתי בקשת תיקון/); let L = await E.q('sec_appq'); assert.equal(L.length, 1);
  assert.match(L[0].txt, /הזמנות פתוחות/); assert.match(L[0].txt, /לחצתי שמירה/); assert.equal(L[0].ni, 1); assert.equal(L[0].to, W); assert.equal(L[0].role, 'worker'); assert.equal(r.x.appq, L[0].id);
  r = await E.say(W, { img: 'pic2', cap: 'עוד צילום' }, { kind: 'bug', act: 'add' }); assert.match(r.m, /צירפתי/); L = await E.q('sec_appq'); assert.equal(L.length, 1); assert.equal(L[0].ni, 2);
  r = await E.say(W, 'כן', { kind: 'other' }); assert.equal((await E.q('sec_appq')).length, 1);
}));
test('"לא" – לא נפתחת בקשה', () => world(async (E) => {
  await E.say(M, 'השמירה בהזמנה לא עובדת', { kind: 'bug', act: 'confirm', t: T1 }); const r = await E.say(M, 'לא'); assert.match(r.m, /לא פתחתי/); assert.equal((await E.q('sec_appq')).length, 0);
}));
test('שינוי: עובד → למנהלי העסק; מנהל → לתור של בעל המערכת', () => world(async (E) => {
  const f = { kind: 'feature', act: 'confirm', t: { title: 'סינון', where: 'הזמנות', want: 'סינון לפי עיר' } };
  await E.say(W, 'אפשר להוסיף סינון?', f); let r = await E.say(W, 'כן, תפתחי'); assert.match(r.m, /למנהל/); assert.equal((await E.q('appreq')).length, 1); assert.equal((await E.q('sec_appq')).length, 0); assert.ok(r.x.ar);
  await E.say(M, 'אפשר להוסיף סינון?', f); r = await E.say(M, 'מאשר'); assert.equal((await E.q('sec_appq')).length, 1);
}));
test('לא קשור לאפליקציה (חשבונית, לקוח) – הזרימה הקיימת; קובץ דף אכיל וכפתורי הזמנה לא נגעים', () => world(async (E) => {
  let r = await E.say(M, { img: 'inv' }, { kind: 'other' }); assert.equal(r.r, null); assert.equal(r.m, '');
  r = await E.say(W, { img: 'e', cap: 'דף אכיל' }); assert.equal(r.r, null); r = await E.say(M, { text: 'מאשר', btn: 'wo:ok:1' }); assert.equal(r.r, null);
  await E.db.doc('sec_wo/' + W).set({ cart: { items: [] } }); r = await E.say(W, '3 צלחות'); assert.equal(E.calls.length, 1);
}));
test('כבוי בעסק – לא פונים; אחרי יותר מדי שאלות מציעים לפתוח ולא מאבדים את הפנייה', async () => {
  await world(async (E) => { await E.say(W, 'איך נכנסים לאפליקציה'); assert.equal(E.calls.length, 0); }, { hlp: false });
  await world(async (E) => { let r; for (let i = 0; i < 7; i++) r = await E.say(W, 'זה לא עובד', { kind: 'bug', act: 'ask', text: 'מה קרה?' }); assert.match(r.m, /הבנתי כך/); await E.say(W, 'כן'); assert.equal((await E.q('sec_appq')).length, 1); });
});
test('כשל בפתיחה – הודעה, ו"כן" נוסף פותח', () => world(async (E) => {
  await E.say(M, 'השמירה לא עובדת', { kind: 'bug', act: 'confirm', t: T1 }); const SF = F('secretary-staff')._core, f = SF.newItem; SF.newItem = async () => { throw new Error('x'); };
  let r = await E.say(M, 'כן'); assert.match(r.m, /הייתה תקלה/); SF.newItem = f; r = await E.say(M, 'כן'); assert.match(r.m, /פתחתי/); assert.equal((await E.q('sec_appq')).length, 1);
}));
test('הרשאות: ברירת מחדל, "רק מה שהזין", מנהל', () => {
  assert.match(H.permsTxt('worker', null), /יש לו הרשאה: [^\n]*ספקים/); assert.match(H.permsTxt('worker', { expR: 'own' }), /רק מה שהזין/); assert.match(H.permsTxt('admin'), /מנהל בעסק/);
});

test('מספר המנהל: שאלה על האפליקציה (גם על הוצאות) נענית; יומן – בלי פנייה לעזרה; תקלה נפתחת', () => world(async (E) => {
  const WAc = F('secretary-wa')._core, C = F('secretary')._core; await E.db.doc('sec_cfg/main').set({ mgr: { a1: { cv: C.CONSENT_VER } } }, { merge: true });
  let k = 0; const go = async (text, ...ai) => { const id = 'g' + (++k) + 'abcdefgh', d = { from: M, pnid: '12345678', t: NOW, type: 'text', text, mgr: 'a1', st: 'new' }; await E.db.doc('sec_in/' + id).set(d); const sent = [];
    const r = await WAc.doMgr(E.db, id, d, { now: NOW + k * 5000, token: 't', send: async (a, b, c, p) => { sent.push(p.text); return { wamid: 'w' }; }, multi: async () => { if (!ai.length) throw new Error('לא היה אמור לפנות'); return { text: JSON.stringify(ai.shift()), usage: {} }; }, ai: async () => ({ calls: [], usage: {} }), push: async () => {} }); assert.equal(ai.length, 0); return Object.assign(r, { m: sent[0] || '' }); };
  let r = await go('איך מוסיפים הוצאה?', ans('לוחצים על "＋".', [F('lib/sec-tools').appHelp('איך מוסיפים הוצאה?').sections[0].title])); assert.match(r.m, /לוחצים על "＋"/); assert.equal(r.staff, 'app');
  r = await go('מה יש לי היום'); assert.equal(r.intent, 'cal');
  r = await go('הדוח לא נפתח', { kind: 'bug', act: 'confirm', t: T1 }); assert.match(r.m, /הבנתי כך/); r = await go('כן'); assert.match(r.m, /פתחתי/); assert.equal(r.staff, 'req'); assert.equal((await E.q('sec_appq')).length, 1);
}));

const CONF = { kind: 'bug', act: 'confirm', t: T1 }, ASK = { kind: 'bug', act: 'ask', text: 'מה קרה?' };
test('"מאשר" אחרי סיכום הזמנה או טיוטת דף אכיל מאוחרים יותר – לא פותח בקשה; מעבר לנושא אחר סוגר את הסיכום', () => world(async (E) => {
  let r = await E.say(W, 'השמירה לא עובדת', CONF); await E.db.doc('sec_wo/' + W).set({ cart: { ask: { k: 'sum' }, sentAt: NOW + 6000 } });
  r = await E.say(W, 'מאשר'); assert.equal(r.r, null); assert.equal((await E.q('sec_appq')).length, 0);
  await E.db.doc('sec_wo/' + W).delete(); await E.say(M, 'לא עובד', CONF); await E.db.doc('edbm/m1').set({ from: M + '@wa.invalid', st: 'new', pv: { st: 'sent', at: NOW + 16000 }, wsn: { at: NOW + 16000 } });
  r = await E.say(M, 'מאשר'); assert.equal((await E.q('sec_appq')).length, 0);
  await E.db.doc('edbm/m1').delete(); await E.say(M, 'לא עובד', CONF); await E.say(M, 'מתי מגיע הספק', { kind: 'other' }); await E.say(M, 'כן', { kind: 'other' }); assert.equal((await E.q('sec_appq')).length, 0);
}));
test('נושא חדש: צילום וטקסט של הנושא הקודם לא נכנסים לבקשה, והסיכום אומר מה יצורף ולמי', () => world(async (E) => {
  await E.say(W, { img: 'tlush', cap: 'איך רואים תלוש' }, ASK); let r = await E.say(W, 'רוצה סינון בהזמנות', { kind: 'feature', act: 'confirm', same: false, t: { where: 'הזמנות', want: 'סינון' } });
  assert.doesNotMatch(r.m, /צילום/); assert.match(r.m, /גלויים לצוות/); await E.say(W, 'כן'); const a = (await E.q('appreq'))[0]; assert.equal(a.ni, 0); assert.doesNotMatch(a.txt, /תלוש/);
}));
test('"כן" ואחריו שורת תיקון – לא פותח; בקשה ישנה ממתינה לא נשלחת במקום הסיכום', () => world(async (E) => {
  await E.say(M, 'לא עובד', CONF); let r = await E.say(M, 'כן\nאבל זה במסך ספקים', Object.assign({}, CONF, { same: true, t: Object.assign({}, T1, { where: 'ספקים' }) })); assert.match(r.m, /ספקים/); assert.equal((await E.q('sec_appq')).length, 0);
  await E.db.doc('sec_stq/w' + M).set({ pq: 'בקשה ישנה', pqT: NOW, pqUntil: NOW + 9e8 }, { merge: true }); await E.say(M, 'כן'); const L = await E.q('sec_appq'); assert.equal(L.length, 1); assert.match(L[0].txt, /ספקים/); assert.doesNotMatch(L[0].txt, /ישנה/);
}));
test('שני צילומים יחד – שניהם בבקשה; צילום מעבר למספר המרבי – אומרים שלא צורף', () => world(async (E) => {
  await Promise.all([E.say(W, { img: 'a1' }, ASK), E.say(W, { img: 'a2' }, Object.assign({ same: true }, ASK))]);
  let r = await E.say(W, 'השמירה', Object.assign({ same: true }, CONF)); assert.match(r.m, /יצורפו 2/); await E.say(W, 'כן'); assert.equal((await E.q('sec_appq'))[0].ni, 2);
  for (const i of ['a3', 'a4']) await E.say(W, { img: i }, { kind: 'bug', act: 'add' }); r = await E.say(W, { img: 'a5' }, { kind: 'bug', act: 'add' }); assert.match(r.m, /לא צורף/);
}));
test('התשובה לא יצאה – הפנייה עוברת לזרימה הרגילה, ו"כן" אחר כך לא פותח בקשה שלא נראתה', () => world(async (E) => {
  E.down = true; let r = await E.say(M, 'לא עובד', CONF); assert.equal(r.r, null); E.down = false; await E.say(M, 'כן', { kind: 'other' }); assert.equal((await E.q('sec_appq')).length, 0);
}));
test('שיחות הבירור למנהלים דלוקות – בקשת שינוי ממשיכה אליהן; קישור מהצילום לא נכנס לסיכום; סימון ישן של דף אכיל לא חוסם צילום', async () => {
  await world(async (E) => { const SF = F('secretary-staff')._core, f = SF.run; let n = 0; SF.run = async () => { n++; return { handled: true, kind: 'mrq', item: 'x', sent: true, att: false }; }; try { await E.say(M, 'אפשר להוסיף סינון', { kind: 'feature', act: 'ask', text: 'איפה?' }); } finally { SF.run = f; } assert.equal(n, 1); }, { mrq: true });
  await world(async (E) => { await E.db.doc('sec_wo/' + W).set({ eb: { st: 'col', at: NOW - 3 * 864e5 } }); const r = await E.say(W, { img: 'z' }, Object.assign({}, CONF, { t: Object.assign({}, T1, { what: 'כתוב www.evil.com בצד' }) })); assert.match(r.m, /הבנתי כך/); assert.doesNotMatch(r.m, /evil/); });
});

test('כפתור, סל או "מאשר" של הזמנה סוגרים את הסיכום – "בסדר" אחר כך לא פותח בקשה', () => world(async (E) => {
  await E.say(W, 'לא עובד', CONF); await E.say(W, { text: '✅ מאשר', btn: 'wo:ok:1' }); await E.say(W, 'בסדר תודה', { kind: 'other' });
  await E.say(M, 'לא עובד', CONF); await E.db.doc('sec_wo/' + M).set({ cart: { ask: { k: 'sum' }, sentAt: NOW + 9e5 } }); await E.say(M, 'מאשר'); await E.db.doc('sec_wo/' + M).delete(); await E.say(M, 'בסדר', { kind: 'other' });
  assert.equal((await E.q('sec_appq')).length, 0);
}));
test('בירור ארוך לא מאבד צילום; הודעה לא קשורה במקביל לא מוחקת את הסיכום; ברקוד נשאר בסיכום', () => world(async (E) => {
  await E.say(W, { img: 'p1' }, ASK); for (let i = 0; i < 6; i++) await E.say(W, 'עוד פרט ' + i, Object.assign({ same: true }, CONF)); await E.say(W, 'כן'); assert.equal((await E.q('sec_appq'))[0].ni, 1);
  await Promise.all([E.say(M, 'לא עובד', Object.assign({}, CONF, { t: Object.assign({}, T1, { what: 'מוצר 7290001234567 לא נסרק מ-27.12.2026, 050-1234567' }) })), E.say(M, 'מתי מגיע הספק', { kind: 'other' })]);
  assert.match(E.sent.at(-1).text, /7290001234567 לא נסרק מ-27\.12\.2026/); assert.doesNotMatch(E.sent.at(-1).text, /1234567$|050-/); await E.say(M, 'כן'); assert.equal((await E.q('sec_appq')).length, 2);
}));
