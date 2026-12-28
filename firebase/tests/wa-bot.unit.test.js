'use strict';
// הבוט בווצאפ (secretary-wa-bot.js, lib/wa-bot.js): הודעה שלמה דרך doSec, מול מסד בזיכרון. בלי אמולטור, בלי Meta ובלי AI.
const test = require('node:test'), assert = require('node:assert'), path = require('path'), F = (p) => require(path.join(__dirname, '..', 'functions', p));
const fsm = require(require.resolve('firebase-admin/firestore', { paths: [path.join(__dirname, '..', 'functions')] }));
let ROOT = null; const FB = Object.assign({}, fsm); Object.defineProperty(FB, 'getFirestore', { value: () => ROOT });
require.cache[require.resolve('firebase-admin/firestore', { paths: [path.join(__dirname, '..', 'functions')] })].exports = FB;
const { memDb } = require('./wa-mem'), T = F('lib/tenant'), B = F('lib/wa-bot');
const NOW = Date.parse('2026-12-28T10:00:00Z'), C1 = '972501234567', C2 = '972521234567', ME = 'mgr1', EMP = 'emp1';
const JOB = { name: 'דרוש עובד', st: 'on', hint: 'מועמדים לעבודה', bg: 'מחפשים עובד מחסן, 6 שעות ביום', hi: 'תודה על ההתעניינות במשרה.', end: 'תודה, נחזור אליכם.', offT: 'המשרה אוישה. תודה על הפנייה.', ask: ['מה השם המלא?', 'מה הניסיון שלכם?'], uid: EMP, task: true, at: 1,
  qa: [{ id: 'q1', q: 'מה שעות העבודה?', alt: ['מתי עובדים'], a: 'מ-8:00 עד 14:00.', ok: true }, { id: 'q2', q: 'מה השכר?', a: '', ag: true, ok: true }, { id: 'q3', q: 'יש חניה?', a: 'יש חניה בחינם', ok: false }] };
async function world(fn, o) {
  o = o || {}; const db = ROOT = memDb(), sent = [], calls = [], push = []; let n = 0; const E = { now: o.now || NOW };
  const biz = { bizId: 'bb' + Math.floor(Math.random() * 1e6), status: 'active', name: 'עסק', features: Object.assign({ secretary: true, tasks: true, orders: true }, o.f) };
  const put = (p, v) => db.doc(p).set(v);
  await put('sec_cfg/main', {}); await put('sec_cfg/wa', Object.assign({ pnid: '12345678' }, o.wa)); await put('sec_cfg/bot', Object.assign({ on: true, who: 'all', nums: [], bg: 'חנות בבית שמש' }, o.bot));
  await put('sec_bcat/job', Object.assign({}, JOB, o.job)); await put('admins/' + ME, { name: 'נתן', email: 'n@x.co' }); await put('staff/' + EMP, { name: 'דוד', active: true, phone: '0509999999' }); await put('staff/emp2', { name: 'משה', active: true });
  if (o.wo) await put('sec_cfg/wo', o.wo); if (o.seed) await o.seed(put, db);
  const WAc = F('secretary-wa')._core, S = F('secretary')._core, DR = F('daily-rep')._core, sv = [T.tdb, S.meter, S.settle, DR.pushTo, Date.now];
  T.tdb = () => db; S.meter = async () => ({ reserved: 0, saving: E.saving }); S.settle = async () => {}; DR.pushTo = async (d, to, m) => { push.push({ to, m }); return 1; }; Date.now = () => E.now;
  const ai = (L) => async (q) => { calls.push(q); if (!L.length) throw new Error('לא היה אמור לפנות למודל: ' + q.system.slice(0, 40)); let a = L.shift(); if (typeof a === 'function') a = await a(q); if (a instanceof Error) throw a; const name = a.nm || (q.tools && q.tools[0].name); return { text: '', calls: [{ name, args: a }], usage: {} }; };
  // m: טקסט או { btn }. A: תשובות המודל לפי הסדר; אחריהן מותרת רק טיוטה למנהל
  E.say = async (m, ...A) => {
    E.now += 5000; const from = E.from || C1, id = 'm' + (++n) + 'abcdefgh', x = Object.assign({ from, pnid: '12345678', name: 'רינה כהן', wamid: 'wamid.' + id, t: E.now, type: 'text', st: 'new', own: 'sec', ch: 'wa' }, typeof m === 'string' ? { text: m } : m);
    await put('sec_in/' + id, x); await db.doc('sec_snd/' + from).set({ wa: from, lastIn: E.now }, { merge: true });
    const k = sent.length, k2 = calls.length, L = A.slice(), one = ai(L);
    const r = await WAc.workIn(id, { now: E.now, token: 't', waitMs: 0, send: async (a, b, to, p) => { if (E.down) throw new Error('down'); sent.push({ to, text: p.text, wi: p.wi }); return { wamid: 'w' + sent.length }; }, ai: async (q) => (!L.length && /WA-IN/.test(q.system) ? { calls: [{ name: 'prepareReplyDraft', args: { text: 'נחזור אליכם', cls: 'other' } }], usage: {} } : one(q)) });
    assert.equal(L.length, 0, 'נשארו תשובות מודל שלא נצרכו');
    return { r, id, k: sent.length - k, m: sent.length > k ? sent[sent.length - 1] : null, txt: sent.length > k ? sent[sent.length - 1].text : '', calls: calls.slice(k2), x: (await db.doc('sec_in/' + id).get()).data() };
  };
  E.btn = (t) => { const w = sent.filter((x) => x.wi).pop().wi, b = (w.btn || w.list.rows).find((x) => x.t.includes(t)); assert.ok(b, 'אין כפתור ' + t); return { btn: b.id, text: b.t }; };
  E.api = async (op, d, o2) => { const u = (o2 && o2.uid) || ME, L = ((o2 && o2.ai) || []).slice(), r0 = FAKE.who; FAKE.who = { uid: u, role: u === ME ? 'manager' : 'employee' }; try { return await F('secretary-wa-bot')._core.secWaBot({ auth: { uid: u }, data: Object.assign({ op }, d) }, { now: E.now, ai: ai(L) }); } finally { FAKE.who = r0; } };
  E.q = async (c) => (await db.collection(c).get()).docs.map((d) => Object.assign({ id: d.id }, d.data()));
  E.doc = async (p) => (await db.doc(p).get()).data();
  try { await T.runInBiz({ bizId: biz.bizId, prefix: '', biz }, () => fn(Object.assign(E, { db, sent, calls, push, put, biz }))); } finally { [T.tdb, S.meter, S.settle, DR.pushTo, Date.now] = sv; }
}
// requireStaff האמיתי נבדק באמולטור (sec-wa-bot.test.js). כאן – התפקיד בלבד
const FAKE = { who: null }; const RL = F('lib/roles'), rs = RL.requireStaff; RL.requireStaff = async (q, o) => (FAKE.who ? Object.assign({ biz: (T.scope() || {}).biz }, FAKE.who) : rs(q, o));
delete require.cache[require.resolve(path.join(__dirname, '..', 'functions', 'secretary-wa-bot'))];
const A = (o) => Object.assign({ intent: 'question', cat: 0, qa: -1, ok: false }, o);

test('תשובה שאושרה – מילה במילה, גם אם המודל ניסח אחרת; פתיחה פעם אחת; תשובה שלא אושרה לא מגיעה למודל', () => world(async (E) => {
  let r = await E.say('מתי עובדים אצלכם?', A({ qa: 0, ok: true, text: 'עובדים 24 שעות' }));
  assert.match(r.txt, /כאן העוזרת האוטומטית/); assert.match(r.txt, /תודה על ההתעניינות/); assert.match(r.txt, /מ-8:00 עד 14:00\.$/); assert.doesNotMatch(r.txt, /24/); assert.equal(r.x.st, 'replied'); assert.equal(r.k, 1);
  assert.ok(r.m.wi.btn.some((b) => b.t === 'השארת פרטים')); assert.doesNotMatch(r.calls[0].turns[0].text, /חניה/);
  r = await E.say('ומתי מתחילים?', A({ qa: 0 })); assert.equal(r.txt, 'מ-8:00 עד 14:00.');
  assert.equal((await E.q('sec_draft')).filter((d) => d.st === 'pend').length, 0);
}));
test('ניסוח – רק ממה שאושר: מספר, קישור או שם עובד שלא מופיעים → עובד, והשאלה נשמרת בלי פרטים', () => world(async (E) => {
  let r = await E.say('כמה שעות ביום?', A({ ok: true, text: 'המשרה היא 6 שעות ביום.' })); assert.match(r.txt, /6 שעות ביום/);
  for (const t of ['השכר 45 שקלים לשעה', 'פרטים ב-https://evil.co/x', 'דברו עם דוד']) { await E.db.doc('sec_bs/' + C1).delete(); r = await E.say('שאלה אחרת לגמרי 0521112233', A({ ok: true, text: t, asked: 'שאלה של רינה כהן 052-1112233' })); assert.match(r.txt, /הועברה לנציג/); assert.ok(!r.txt.includes(t)); }
  const Q = await E.q('sec_bq'); assert.equal(Q.length, 3); for (const q of Q) { assert.doesNotMatch(q.q, /\d{4}|רינה|כהן/); assert.equal(q.wa, undefined); assert.equal(q.cat, 'job'); }
  assert.deepEqual(E.push[0].to.sort(), [EMP, ME]); assert.equal(E.push[0].m.k, 'bot'); assert.doesNotMatch(JSON.stringify(E.push), /97250/);
  assert.equal(r.x.st, 'done'); assert.equal((await E.q('sec_draft')).filter((d) => d.st === 'pend').length, 3); // וגם טיוטה למנהל, כמו היום
}));
test('לא שייך לאף קטגוריה: שאלת הבהרה אחת עם כפתורים, ובפעם השנייה עובד. בחירת נושא – עונה על השאלה המקורית', () => world(async (E) => {
  let r = await E.say('מה קורה עם הדבר ההוא?', A({ cat: -1, asked: 'מה עם הדבר' })); assert.match(r.txt, /באיזה נושא/); assert.ok(r.m.wi.btn.some((b) => b.t === 'דרוש עובד'));
  const b = E.btn('דרוש עובד'); r = await E.say(b, A({ cat: -1, qa: 0 })); assert.match(r.txt, /8:00/); assert.match(r.calls[0].turns[0].text, /הדבר ההוא/); assert.match(r.calls[0].turns[0].text, /הלקוח בחר את הנושא/);
  E.from = C2; await E.say('משהו אחר', A({ cat: -1 })); r = await E.say('שוב משהו', A({ cat: -1, asked: 'שאלה אחרת' })); assert.match(r.txt, /הועברה לנציג/); assert.equal((await E.q('sec_bq')).length, 1);
}));
test('איסוף פרטים: שאלה באמצע נענית וממשיכים; כרטיס, משימה והתראה לעובד הנבחר, בלי פרטים במשימה', () => world(async (E) => {
  let r = await E.say('אני רוצה להגיש מועמדות', A({ intent: 'start' })); assert.match(r.txt, /כמה פרטים קצרים/); assert.match(r.txt, /מה השם המלא\?$/);
  r = await E.say('יוסי לוי', A({ intent: 'detail', vals: [{ i: 0, v: 'יוסי לוי' }] })); assert.equal(r.txt, 'מה הניסיון שלכם?');
  r = await E.say('מה השעות?', A({ qa: 0 })); assert.match(r.txt, /8:00[\s\S]*מה הניסיון שלכם\?$/);
  r = await E.say('שנתיים במחסן', A({ intent: 'unclear', cat: -1 })); assert.equal(r.txt, 'תודה, נחזור אליכם.');
  const [c] = await E.q('sec_bcard'); assert.deepEqual(c.f, [{ l: 'מה השם המלא?', v: 'יוסי לוי' }, { l: 'מה הניסיון שלכם?', v: 'שנתיים במחסן' }]); assert.equal(c.uid, EMP); assert.equal(c.wa, C1);
  const [t] = await E.q('tasks'); assert.deepEqual(t.to, [EMP]); assert.equal(t.ow, EMP); assert.doesNotMatch(JSON.stringify(t), /יוסי|לוי|97250|רינה/);
  const p = E.push.find((x) => x.m.k === 'botc'); assert.deepEqual(p.to, [EMP]); assert.doesNotMatch(JSON.stringify(p), /יוסי|97250|רינה/);
  assert.equal((await E.doc('sec_bs/' + C1)).s.col, null);
}));
test('באמצע איסוף: ביטול עוצר; קובץ (קורות חיים) נרשם ולא הולך לתור החשבוניות', () => world(async (E) => {
  await E.say('מועמדות', A({ intent: 'start' })); let r = await E.say('לא רוצה להמשיך'); assert.match(r.txt, /לא נרשמו פרטים/); assert.equal((await E.q('sec_bcard')).length, 0);
  await E.say('בעצם כן, רוצה להגיש', A({ intent: 'start', vals: [{ i: 0, v: 'יוסי' }] })); r = await E.say({ type: 'other', media: { id: 'f1', mime: 'application/pdf', fn: 'cv.pdf' } }); assert.equal(r.txt, 'תודה, נחזור אליכם.');
  assert.match((await E.q('sec_bcard'))[0].f[1].v, /נשלח קובץ/); assert.equal((await E.q('sec_inv')).length, 0);
}));
test('תלונה, החזר ובקשת נציג – לעובד בלי מודל; אחר כך הודעת המתנה אחת, ושתיקה; "המשך עם העוזרת" מחזיר', () => world(async (E) => {
  for (const t of ['קיבלתי מוצר שבור', 'אני רוצה החזר כספי', 'אפשר לדבר עם נציג', 'נציג']) { await E.db.doc('sec_bs/' + C1).delete(); const r = await E.say(t); assert.match(r.txt, /הועברה לנציג/, t); assert.equal(r.calls.filter((q) => /WA-BOT/.test(q.system)).length, 0); }
  let r = await E.say('נו?'); assert.match(r.txt, /נחזור אליכם/); assert.ok(r.m.wi.btn.some((b) => /המשך עם/.test(b.t))); const b = E.btn('המשך עם');
  r = await E.say('הלו'); assert.equal(r.k, 0);
  r = await E.say(b); assert.match(r.txt, /אפשר להמשיך כאן/); r = await E.say('מתי עובדים?', A({ qa: 0 })); assert.match(r.txt, /8:00/);
  assert.equal((await E.q('sec_bq')).length, 0); // תלונה ובקשת נציג לא נאספות
}));
test('שאלה שסומנה "תמיד לעובד" – לעובד, בלי להישמר כשאלה חסרה', () => world(async (E) => { const r = await E.say('מה השכר?', A({ qa: 1, ok: true, text: 'שכר מעולה' })); assert.match(r.txt, /הועברה/); assert.equal((await E.q('sec_bq')).length, 0); }));
test('למי עונים: כבוי / מספרי ניסיון / קטגוריה בניסיון / "עצור הכל" / שבת / מודול כבוי', async () => {
  await world(async (E) => { const r = await E.say('מתי עובדים?'); assert.equal(r.k, 0); }, { bot: { on: false } });
  await world(async (E) => { let r = await E.say('מתי עובדים?'); assert.equal(r.k, 0); E.from = C2; r = await E.say('מתי עובדים?', A({ qa: 0 })); assert.equal(r.k, 1); }, { bot: { who: 'test', nums: [C2] } });
  await world(async (E) => { let r = await E.say('מתי עובדים?', A({ cat: -1 })); assert.doesNotMatch(r.calls[0].turns[0].text, /דרוש עובד/); E.from = C2; r = await E.say('מתי עובדים?', A({ qa: 0 })); assert.match(r.txt, /8:00/); }, { bot: { nums: [C2] }, job: { st: 'test' } });
  await world(async (E) => { const r = await E.say('מתי עובדים?', A({ cat: -1 })); assert.doesNotMatch(r.calls[0].turns[0].text, /דרוש עובד/); }, { job: { st: 'draft' } });
  await world(async (E) => { const r = await E.say('מתי עובדים?'); assert.equal(r.k, 0); }, { wa: { stop: { on: true } } });
  await world(async (E) => { const r = await E.say('מתי עובדים?'); assert.equal(r.k, 0); assert.equal(r.x.st, 'hold'); }, { now: Date.parse('2026-12-26T09:00:00Z') });
});
test('קטגוריה שנסגרה או שעבר תאריך הסיום – תשובת הסגירה, בלי איסוף פרטים', async () => {
  for (const job of [{ st: 'off' }, { endAt: '2026-12-01' }]) await world(async (E) => { const r = await E.say('אני רוצה להגיש מועמדות', A({ intent: 'start' })); assert.match(r.txt, /המשרה אוישה/); assert.doesNotMatch(r.calls[0].turns[0].text, /8:00/); assert.equal((await E.q('sec_bcard')).length, 0); }, { job });
});
test('עובד כתב ללקוח: הבוט שותק, והתשובה נשמרת לאפיון הבא בלי פרטים – ולא נלמדת לבד', () => world(async (E) => {
  await E.say('יש מדים?', A({ asked: 'האם יש מדים' })); await F('secretary-wa-ord')._core.answered(E.db, C1, 'שלום רינה, כן, נותנים מדים. טלפון 0501112222');
  const [q] = await E.q('sec_bq'); assert.match(q.a, /נותנים מדים/); assert.doesNotMatch(q.a, /רינה|0501112222/);
  let r = await E.say('תודה ומתי עובדים?'); assert.equal(r.k, 0); E.now += 13 * 36e5; r = await E.say('יש מדים?', A({})); assert.match(r.txt, /הועברה/);
}));
test('עובד התחיל שיחה מהטלפון – הבוט לא מתערב', () => world(async (E) => { await F('secretary-wa-ord')._core.phoned(E.db, C1, 'שלום'); const r = await E.say('מתי עובדים?'); assert.equal(r.k, 0); }));
test('תקלה בשליחה: הפנייה לא הולכת לאיבוד (טיוטה למנהל). תקרת עלות: בלי מענה', async () => {
  await world(async (E) => { E.down = true; const r = await E.say('מתי עובדים?', A({ qa: 0 })); assert.equal(r.k, 0); assert.equal((await E.q('sec_draft')).filter((d) => d.st === 'pend').length, 1); });
  await world(async (E) => { E.saving = true; const r = await E.say('מתי עובדים?'); assert.equal(r.k, 0); assert.equal(r.x.st, 'saving'); });
});
test('אותה הודעה פעמיים – תשובה אחת, כרטיס אחד', () => world(async (E) => { const r = await E.say('מתי עובדים?', A({ qa: 0 })); await E.db.doc('sec_in/' + r.id).update({ st: 'new' }); await F('secretary-wa')._core.workIn(r.id, { now: E.now + 1, token: 't', waitMs: 0, send: async () => { throw new Error('פעמיים'); }, ai: async () => { throw new Error('ai'); } }); assert.equal(E.sent.length, 1); assert.equal((await E.doc('sec_in/' + r.id)).st, 'done'); }));
test('מספר כרטיס: מוסתר, לא מגיע למודל ולא נשמר', () => world(async (E) => { const r = await E.say('הכרטיס 4580458045804580 מתי עובדים?', A({ qa: 0 })); assert.match(r.txt, /לא שולחים מספר כרטיס/); assert.doesNotMatch(JSON.stringify([r.calls, [...E.db.D].filter(([k]) => !k.startsWith('sec_in/'))]), /4580458045804580/); assert.doesNotMatch(r.x.text, /4580458045804580/); }));

const WOC = { on: true, mode: 'auto', who: 'all' };
test('הזמנות פעילות: הזמנה – כמו היום; שאלה על הנושא – הבוט; באמצע הזמנה – התשובה המאושרת וההזמנה נשמרת', () => world(async (E) => {
  let r = await E.say('3 צלחות', { nm: 'orderTurn', intent: 'order', ops: [{ op: 'add', txt: 'צלחת גדולה לבנה', qty: 3 }] }); assert.doesNotMatch(r.txt, /דרוש עובד/); assert.ok((await E.doc('sec_wo/' + C1)).cart.items.length); assert.equal((await E.q('sec_bs')).length, 0);
  r = await E.say('מתי עובדים אצלכם במחסן?', { nm: 'orderTurn', intent: 'question', ops: [], faq: 4 }); assert.match(r.txt, /8:00/); assert.ok((await E.doc('sec_wo/' + C1)).cart.items.length);
  E.from = C2; r = await E.say('אתם מחפשים עובדים?', { nm: 'orderTurn', intent: 'question', ops: [] }, A({ intent: 'start' })); assert.match(r.txt, /מה השם המלא/);
  r = await E.say('20 כוסות זה השם שלי', A({ intent: 'detail', vals: [{ i: 0, v: '20 כוסות' }] })); assert.match(r.txt, /מה הניסיון/); assert.equal((await E.doc('sec_wo/' + C2)).cart || null, null); // באמצע מסירת פרטים – לא הזמנה
  r = await E.say('ביטול'); r = await E.say('רוצה להזמין 2 צלחות', A({ intent: 'order', cat: -1 }), { nm: 'orderTurn', intent: 'order', ops: [{ op: 'add', txt: 'צלחת גדולה לבנה', qty: 2 }] }); assert.ok((await E.doc('sec_wo/' + C2)).cart.items.length); assert.equal(r.k, 1);
}, { wo: WOC, seed: async (put) => { await put('prod/p1', { name: 'צלחת גדולה לבנה', price: 15, on: true }); } }));
test('נוסחים כלליים – גם בהזמנות כשהבוט עונה ללקוח; בוט כבוי, בניסיון או בלי נוסח – הטקסט הרגיל', async () => {
  await world(async (E) => { const r = await E.say('נציג'); assert.match(r.txt, /עובד יחזור אליכם\./); }, { wo: WOC, bot: { gen: { agent: 'עובד יחזור אליכם.' } } });
  for (const bot of [{ on: false }, { who: 'test' }]) await world(async (E) => { const r = await E.say('נציג'); assert.doesNotMatch(r.txt, /עובד יחזור/); assert.match(r.txt, /הועברה לנציג אנושי/); }, { wo: WOC, bot: Object.assign({ gen: { agent: 'עובד יחזור אליכם.' } }, bot) }); // כבוי או בניסיון – לא משפיע על לקוחות
  await world(async (E) => { const r = await E.say('נציג'); assert.equal(r.txt.split('\n')[0], 'פנייתכם הועברה לנציג אנושי. נחזור אליכם בהקדם.'); }, { wo: WOC, bot: { on: false } });
});

test('הרשאות: עובד לא נוגע בהגדרות, ורואה רק פניות שלו; מנהל רואה הכול', () => world(async (E) => {
  for (const [id, uid] of [['c1', EMP], ['c2', '']]) await E.put('sec_bcard/' + id, { cat: 'job', catN: 'דרוש עובד', wa: C1, name: 'א', f: [{ l: 'שם', v: id }], uid, t: 1, st: 'new' });
  for (const op of ['get', 'cfgSet', 'catSet', 'catSt', 'catDel', 'qaSet', 'qaDel', 'qaOkAll', 'iv', 'scan', 'gOk', 'gNo', 'sugSet', 'sim']) await assert.rejects(E.api(op, { cfg: { on: false }, id: 'job', cat: 'job', text: 'א' }, { uid: EMP }), /למנהל בלבד/, op);
  assert.deepEqual((await E.api('cards', {}, { uid: EMP })).cards.map((c) => c.id), ['c1']); assert.equal((await E.api('cards', {}, { uid: 'emp2' })).cards.length, 0); assert.equal((await E.api('cards', {})).cards.length, 2);
  await assert.rejects(E.api('cardSt', { id: 'c2', st: 'ok' }, { uid: EMP }), /לא נמצאה/); await assert.rejects(E.api('cardDel', { id: 'c1' }, { uid: EMP }), /למנהל בלבד/); await E.api('cardSt', { id: 'c1', st: 'ok' }, { uid: EMP }); assert.equal((await E.doc('sec_bcard/c1')).st, 'ok');
}));
test('פתיחת קטגוריה: טיוטה → ראיון → תשובות לאישור → הפעלה. סכום שבעל העסק לא כתב – התשובה נשארת ריקה', () => world(async (E) => {
  let r = await E.api('catSet', { v: { name: 'סדנאות', bg: 'סדנאות בימי ג' } }); const id = r.id; assert.equal(r.cats.find((c) => c.id === id).st, 'draft');
  await assert.rejects(E.api('catSet', { v: { name: 'סדנאות' } }), /כבר יש/);
  r = await E.api('iv', { cat: id, act: 'start' }, { ai: [{ done: false, q: 'כמה עולה סדנה?', opts: ['לפי סוג'], left: 5 }] }); assert.equal(r.iv.T[0].q, 'כמה עולה סדנה?');
  r = await E.api('iv', { cat: id, act: 'open' }); assert.equal(r.iv.T.length, 1); // חזרה למסך – בלי פנייה נוספת למודל
  await assert.rejects(E.api('iv', { cat: id, act: 'ans', i: 0, a: ' ' }), /כתבו תשובה/); await assert.rejects(E.api('iv', { cat: id, act: 'ans', i: 5, a: 'x' }), /התעדכן/);
  r = await E.api('iv', { cat: id, act: 'ans', i: 0, a: '120 שקלים לאדם' }, { ai: [{ done: true }] }); assert.equal(r.iv.done, true);
  r = await E.api('iv', { cat: id, act: 'build' }, { ai: [{ hint: 'מי ששואל על סדנאות', hi: 'שמחים שפניתם', ask: ['כמה משתתפים?'], qa: [{ q: 'כמה עולה?', a: '120 שקלים לאדם', alt: ['מה המחיר'] }, { q: 'כמה זמן?', a: 'שעתיים, 90 דקות' }, { q: 'כמה עולה?', a: 'כפול' }] }] }); assert.equal(r.built, 2);
  let c = (await E.api('get')).cats.find((x) => x.id === id); assert.equal(c.qa[0].a, '120 שקלים לאדם'); assert.equal(c.qa[1].a, ''); assert.ok(c.qa.every((q) => !q.ok)); assert.equal(c.hi, ''); assert.equal(c.sug.hi, 'שמחים שפניתם'); assert.deepEqual(c.ask, []); // הצעה בלבד עד אישור
  c = (await E.api('sugSet', { id, ok: true })).cats.find((x) => x.id === id); assert.equal(c.hi, 'שמחים שפניתם'); assert.deepEqual(c.ask, ['כמה משתתפים?']); assert.equal(c.sug, null);
  r = await E.api('qaOkAll', { cat: id }); assert.equal(r.n, 1); // רק מה שיש לו תשובה
  await assert.rejects(E.api('qaSet', { cat: id, v: { id: c.qa[1].id, q: 'כמה זמן?', a: '', ok: true } }), /צריך לכתוב תשובה/);
  await E.api('catSt', { id, st: 'on' }); E.from = C2; const m = await E.say('כמה עולה סדנה?', { intent: 'question', cat: 1, qa: 2, ok: true }); assert.match(m.txt, /120 שקלים/);
}));
test('אי אפשר להפעיל קטגוריה ריקה; עובד לא פעיל לא נבחר; שדה זר נדחה', () => world(async (E) => {
  const r = await E.api('catSet', { v: { name: 'ריקה' } }); await assert.rejects(E.api('catSt', { id: r.id, st: 'on' }), /לאשר לפחות/); await assert.rejects(E.api('catSet', { id: 'job', v: { uid: 'nobody' } }), /לא נמצא/); await assert.rejects(E.api('cfgSet', { cfg: { qa: [] } }), /לא מוכר/); await assert.rejects(E.api('cfgSet', { cfg: { nums: ['12'] } }), /לא תקין/);
}));
test('אפיון חדש: שאלות מהשיחות השמורות בלי שמות, טלפונים, שיחות מוסתרות ועובדים; קבוצות; אישור מוסיף תשובה', () => world(async (E) => {
  let k = 0; const wam = (wa, d, x, src, dt) => E.put('wam/w' + (++k), { wa, wamid: 'wamid.h' + k, d, t: NOW - 5 * 864e5 + (dt || k * 1000), ty: 'text', x, src: src || 'live' });
  await E.put('wac/' + C1, { wa: C1, name: 'שמואל גרין' }); await E.put('wac/' + C2, { wa: C2, vis: 'hide' });
  await wam(C1, 'i', 'שלום אני שמואל, יש לכם חניה? 052-1112222'); await wam(C1, 'o', 'כן שמואל, יש חניה מאחור', 'phone'); await wam(C1, 'i', 'תודה'); await wam(C2, 'i', 'סוד משפחתי, מתי האירוע?'); await wam('972509999999', 'i', 'מתי המשמרת שלי?'); await wam('972547777777', 'i', 'אפשר לחנות אצלכם?'); await wam('972546666666', 'i', 'מתי אתם פתוחים?'); await wam('972546666666', 'o', 'פתוחים תמיד', 'api');
  let seen = ''; const ai = [{ L: [{ q: 'האם יש חניה?', ids: [0, 1], cat: 0, a: 'יש חניה מאחור', sim: [{ q: 'החניה בחינם?', a: 'חינם 100' }] }] }];
  const r = await E.api('scan', {}, { ai }); seen = E.calls.at(-1).turns[0].text; const list = seen.split('<<שאלות של לקוחות')[1];
  assert.match(list, /חניה/); assert.doesNotMatch(seen, /שמואל|גרין|1112222|סוד משפחתי|המשמרת|פתוחים/);
  assert.equal(r.groups.length, 1); assert.equal(r.groups[0].n, 2); assert.equal(r.groups[0].a, 'יש חניה מאחור'); assert.equal(r.groups[0].cat, 'job'); assert.equal(r.groups[0].sim[0].a, ''); assert.equal(r.nNew, 0);
  assert.equal((await E.api('scan', {})).scan.n, 0); // סריקה חוזרת – בלי כפילויות ובלי פנייה למודל
  const g = r.groups[0], x = await E.api('gOk', { id: g.id, cat: 'job', v: { q: g.q, a: g.a }, sim: [{ q: 'החניה בחינם?', a: 'כן' }] }); assert.equal(x.groups.length, 0); assert.equal(x.cats[0].qa.filter((q) => q.ok).length, 4);
  await assert.rejects(E.api('gNo', { id: g.id }), /כבר טופלה/);
}));
test('אישור לתשובות הקבועות של ההזמנות – לא דורס את הקיימות', () => world(async (E) => { await E.put('sec_cfg/wofaq', { L: [{ id: 'old', q: 'ישנה', a: 'תשובה' }] }); await E.put('sec_cfg/botq', { G: [{ id: 'g1', q: 'יש משלוח?', n: 1, ex: [], sim: [] }] }); await E.api('gOk', { id: 'g1', cat: 'ord', v: { q: 'יש משלוח?', a: 'כן' } }); assert.deepEqual((await E.doc('sec_cfg/wofaq')).L.map((x) => x.q), ['ישנה', 'יש משלוח?']); }));
test('מסך הניסיון: אותה תשובה, גם לטיוטה, בלי לשלוח ובלי לשמור', () => world(async (E) => {
  const D = [...E.db.D.keys()].length; let r = await E.api('sim', { text: 'מתי עובדים?', cat: 'job' }, { ai: [A({ qa: 0 })] }); assert.match(r.text, /8:00/); assert.equal(r.src, 'fixed'); assert.equal(r.cat, 'דרוש עובד');
  r = await E.api('sim', { btn: r.btns.find((b) => /פרטים/.test(b.t)).id, text: '', cat: 'job', s: r.s }); assert.match(r.text, /השם המלא/); r = await E.api('sim', { text: 'משה', cat: 'job', s: r.s }, { ai: [A({ intent: 'detail', vals: [{ i: 0, v: 'משה' }, { i: 1, v: 'אין' }] })] }); assert.equal(r.card.length, 2);
  assert.equal(E.sent.length, 0); assert.equal([...E.db.D.keys()].length, D); r = await E.api('sim', { text: 'א', cat: 'job', s: { cat: 'job', at: E.now, col: { i: 99, v: ['x'] } } }, { ai: [A({ qa: 0 })] }); assert.match(r.text, /8:00/);
}, { job: { st: 'draft' } }));
test('מחיקה: פרטי פונים – 6 חודשים אחרי הסגירה, לא לפני; תאריך סיום סוגר לבד', () => world(async (E) => {
  const M = 864e5; await E.put('sec_bcat/a', { name: 'א', st: 'off', offAt: NOW - 200 * M }); await E.put('sec_bcat/b', { name: 'ב', st: 'off', offAt: NOW - 100 * M }); await E.put('sec_bcat/c', { name: 'ג', st: 'off', del: true, offAt: NOW - 200 * M }); await E.put('sec_bcat/d', { name: 'ד', st: 'on', endAt: '2026-12-01' });
  for (const c of ['a', 'b', 'c', 'job']) await E.put('sec_bcard/k' + c, { cat: c, t: 1 });
  await F('secretary-wa-bot')._core.daily(E.db, NOW); assert.deepEqual((await E.q('sec_bcard')).map((x) => x.id).sort(), ['kb', 'kjob']); assert.equal((await E.doc('sec_bcat/d')).st, 'off'); assert.equal((await E.doc('sec_bcat/d')).offAt, NOW); assert.ok(await E.doc('sec_bcat/a')); assert.equal(await E.doc('sec_bcat/c'), undefined);
}));
test('הסרת פרטים מזהים', () => {
  for (const [t, n] of [['שמי יוסף כהן ואני גר ברחוב הרצל 12 דירה 3', []], ['תתקשרו 050-123 4567 או a.b@gmail.com', []], ['אני ליוסף, מה קורה', ['יוסף']], ['ת.ז 123456789 https://x.co/abc', []]]) assert.doesNotMatch(B.strip(t, n), /יוסף|הרצל|4567|gmail|123456789|x\.co/, t);
  assert.equal(B.strip('יש לכם חניה?', ['לכ', 'רינה']), 'יש לכם חניה?');
});

// ---------- ליקויים מהבדיקה העצמאית (28.12.2026) ----------
const spoke = (E, t) => F('secretary-wa-ord')._core.phoned(E.db, C1, t || 'שלום'), pend = async (E) => (await E.q('sec_draft')).filter((d) => d.st === 'pend').length;
test('עובד ענה, או שהבוט כובה, בזמן שהמודל חושב – לא נשלח, הסימון נשאר, ויש טיוטה', async () => {
  await world(async (E) => { const r = await E.say('מתי עובדים?', async () => { await spoke(E); return A({ qa: 0 }); }); assert.equal(r.k, 0); const d = await E.doc('sec_bs/' + C1); assert.equal(d.man, true); assert.equal(d.manBy, 'staff'); assert.equal(await pend(E), 1); });
  await world(async (E) => { const r = await E.say('מתי עובדים?', async () => { await E.db.doc('sec_cfg/bot').update({ on: false }); return A({ qa: 0 }); }); assert.equal(r.k, 0); assert.equal(await pend(E), 1); });
});
test('ביקש נציג ומיד כתב עוד הודעה – נשאר ברשימת "מחכים לעובד"', () => world(async (E) => {
  await E.say('מתי עובדים?', A({ qa: 0 }));
  const p = E.say('שאלה קשה', async () => { await new Promise((r) => setTimeout(r, 60)); return A({ intent: 'agent' }); }); await new Promise((r) => setTimeout(r, 20)); const b = E.say('זה בנוגע למשרה'); await p; const r = await b;
  assert.doesNotMatch(r.txt, /השם המלא/); assert.equal((await E.api('get')).waits.length, 1);
}));
test('טקסט ומיד קובץ / כפתור – שניהם מטופלים', () => world(async (E) => {
  const two = async (t, m2, ...ai) => { const now = Date.now(); await E.db.doc('sec_bs/' + (E.from || C1)).set({ q: [{ id: 'other1', t: now, a: now, text: t }] }, { merge: true }); return E.say(m2, ...ai); };
  await E.say('מועמדות', A({ intent: 'start' })); await two('יוסי לוי', { type: 'other', media: { id: 'f1', mime: 'application/pdf' } }, A({ intent: 'detail', vals: [{ i: 0, v: 'יוסי לוי' }] }));
  const [c] = await E.q('sec_bcard'); assert.equal(c.f[0].v, 'יוסי לוי'); assert.match(c.f[1].v, /נשלח קובץ/);
  E.from = C2; const r = await two('מה השעות?', { btn: 'bc:ask:job', text: 'השארת פרטים' }, A({ qa: 0 })); assert.match(r.txt, /8:00[\s\S]*השם המלא/);
}));
test('הודעה שהגיעה תוך כדי עיבוד לא נעלמת: שלוש הודעות, והמודל רואה את כולן', () => world(async (E) => {
  const w = (ms) => new Promise((r) => setTimeout(r, ms)), slow = async () => { await w(80); return A({ qa: 0 }); };
  const a = E.say('הודעה א', slow); await w(20); const b = E.say('הודעה ב', slow).catch((e) => e), c = E.say('הודעה ג', slow).catch((e) => e); await Promise.all([a, b, c]);
  const all = E.calls.filter((q) => /WA-BOT/.test(q.system)).map((q) => q.turns[0].text).join('\n'); for (const x of ['הודעה א', 'הודעה ב', 'הודעה ג']) assert.ok(all.includes(x), x); assert.deepEqual((await E.doc('sec_bs/' + C1)).q, []);
}));
test('תקלה במודל: ההודעה הולכת לטיוטה, ולא מצטרפת להודעה הבאה', () => world(async (E) => { await E.say('מה השכר המדויק?', new Error('x')); assert.equal(await pend(E), 1); E.now += 864e5; const r = await E.say('מתי עובדים?', A({ qa: 0 })); assert.doesNotMatch(r.calls[0].turns[0].text.split('<<הודעת הלקוח')[1], /השכר/); }));
test('עיבוד חוזר אחרי נפילה: השליחה נכשלה – טיוטה למנהל', () => world(async (E) => { const r = await E.say('מתי עובדים?', A({ qa: 0 })); await E.db.doc('sec_in/' + r.id).update({ st: 'new' }); await E.db.doc('sec_bs/' + C1).update({ owe: { id: r.id, msg: 'א', wi: null } }); await F('secretary-wa')._core.workIn(r.id, { now: E.now + 1, token: 't', waitMs: 0, send: async () => { throw new Error('down'); }, ai: async () => ({ calls: [{ name: 'prepareReplyDraft', args: { text: 'נחזור', cls: 'other' } }], usage: {} }) }); assert.equal(await pend(E), 1); }));
test('דף אכיל לפני הבוט: "דף אכיל" ותיקון לטיוטה שמחכה', () => world(async (E) => {
  await E.say('מתי עובדים?', A({ qa: 0 })); const first = F('secretary-wa-bot')._core.first, o = { wo: { ord: false, edb: true } }, x = { from: C1, t: E.now, type: 'text' };
  assert.equal(await first(E.db, x, E.now, 'ומה עוד?', o), true); assert.equal(await first(E.db, x, E.now, 'אני רוצה דף אכיל', o), false);
  await E.put('edbm/m1', { from: F('edb-wa').addr(C1), st: 'new', pv: { st: 'sent', at: E.now } }); assert.equal(await first(E.db, x, E.now, 'תגדילו את הכיתוב', o), false); assert.equal(await first(E.db, x, E.now, 'מאשר', o), false);
}));
test('ניסוח של המודל: ספרה אחת, מספר במילים, אחוז, התחייבות וקישור בלי http – נחסמים', () => {
  const al = 'המשרה 6 שעות ביום, שלוש משמרות. www.shop.co.il';
  for (const t of ['כן, יש 5% הנחה', 'השכר חמישים שקלים', 'היכנסו ל-bit.ly/abc', 'מתחילים בעוד 3 ימים', 'המשרה שלכם אושרה', 'משלוח חינם', 'תוך שעתיים', 'בחמישה ימים']) assert.equal(B.textOk(t, al), false, t);
  for (const t of ['המשרה היא 6 שעות ביום', 'יש שלוש משמרות', 'פרטים באתר shop.co.il', 'אפשר לפנות אלינו בכל שעה']) assert.equal(B.textOk(t, al), true, t);
});
test('"תמיד לעובד" – גם באמצע הזמנה', () => world(async (E) => {
  await E.say('3 צלחות', { nm: 'orderTurn', intent: 'order', ops: [{ op: 'add', txt: 'צלחת גדולה לבנה', qty: 3 }] }); const r = await E.say('מה השכר?', { nm: 'orderTurn', intent: 'question', ops: [], faq: 5 }); assert.match(r.txt, /העברתי את השאלה לנציג/); assert.equal((await E.doc('sec_wo/' + C1)).need, 'q'); assert.equal(await E.doc('sec_bs/' + C1), undefined); // הבוט לא מטפל שוב באותה הודעה
}, { wo: WOC, seed: async (put) => { await put('prod/p1', { name: 'צלחת גדולה לבנה', price: 15, on: true }); } }));
test('"נציג מכירות" ו"עורך דין" הם תשובה באיסוף פרטים; בקשה אמיתית לנציג שומרת את מה שנמסר', () => world(async (E) => {
  await E.say('מועמדות', A({ intent: 'start', vals: [{ i: 0, v: 'יוסי' }] })); await E.say('נציג מכירות שנתיים, ואצל עורך דין שנה', A({ intent: 'detail', vals: [{ i: 1, v: 'נציג מכירות' }] })); let [c] = await E.q('sec_bcard'); assert.equal(c.f[1].v, 'נציג מכירות');
  E.from = C2; await E.say('מועמדות', A({ intent: 'start', vals: [{ i: 0, v: 'דן' }] })); const r = await E.say('אפשר לדבר עם מישהו?'); assert.match(r.txt, /הועברה/); c = (await E.q('sec_bcard')).find((y) => y.wa === C2); assert.equal(c.f[0].v, 'דן');
}));
test('"מחכים לעובד": שיחות שעובד ענה בהן לא ממלאות אותה; האחראי רואה ומטפל רק בשלו', () => world(async (E) => {
  for (let i = 0; i < 30; i++) await spokeTo(E, '9725400000' + (10 + i)); await E.say('מה השכר?', A({ qa: 1 })); assert.deepEqual((await E.api('get')).waits.map((w) => w.wa), [C1]);
  assert.equal((await E.api('cards', {}, { uid: EMP })).waits.length, 1); assert.equal((await E.api('cards', {}, { uid: 'emp2' })).waits.length, 0); await assert.rejects(E.api('waitOk', { wa: C1 }, { uid: 'emp2' }), /לא נמצא/); await E.api('waitOk', { wa: C1 }, { uid: EMP }); assert.equal((await E.api('get')).waits.length, 0);
}));
const spokeTo = (E, wa) => F('secretary-wa-ord')._core.phoned(E.db, wa, 'שלום');
test('מספר כרטיס כשעוברים לעובד: מוסתר בהודעה ובמסך השיחות', () => world(async (E) => { const id = F('lib/sec-wa').msgId('wamid.m1abcdefgh'); await E.put('wam/' + id, { wa: C1, x: 'נציג, הכרטיס 4580458045804580' }); const r = await E.say('נציג, הכרטיס 4580458045804580'); assert.doesNotMatch(r.x.text, /4580458045804580/); assert.doesNotMatch((await E.doc('wam/' + id)).x, /4580458045804580/); }));
test('הודעת הפתיחה של המזכירה לא נשלחת אחרי שהבוט כבר פתח', () => world(async (E) => { await E.say('נציג'); for (const t of ['נו', 'מה קורה', 'הלו']) { const r = await E.say(t); assert.doesNotMatch(r.txt, /הגעתם לחנות/); } }, { wa: { open: { on: true, text: 'שלום! הגעתם לחנות' } } }));
test('הסרת שמות וכתובות בלי מילת מפתח, ובלי לפגוע בשאלות', () => {
  for (const t of ['היי אני דנה כהן, יש חניה?', 'שלום זאת מרים לוי, מתי פתוח?', 'אפשר משלוח להרצל 15 בני ברק?']) assert.doesNotMatch(B.strip(t, []), /דנה|כהן|מרים|לוי|הרצל/, t);
  for (const t of ['אני מחפשת עבודה', 'אני רוצה לדעת מתי פתוח', 'זה עולה הרבה?', 'יש לכם 20 כוסות?']) assert.equal(B.strip(t, []), t);
});
test('אפיון: קטגוריה שהמזכירה הציעה נפתחת כטיוטה; רשימה מלאה – השאלות נשארות', () => world(async (E) => {
  await E.put('sec_cfg/botq', { G: [{ id: 'g1', q: 'יש החלפות?', n: 1, ex: [], sim: [], cat: '', nw: 'החלפות' }] }); const r = await E.api('gOk', { id: 'g1', cat: 'new', v: { q: 'יש החלפות?', a: 'כן, עם קבלה' } }); const c = r.cats.find((y) => y.name === 'החלפות'); assert.equal(c.st, 'draft'); assert.equal(c.qa.length, 1);
  await E.put('sec_cfg/botq', { G: Array.from({ length: 60 }, (_, i) => ({ id: 'z' + i, q: 'ש' + i, n: 1, ex: [], sim: [] })) }); await E.put('sec_bq/q1', { q: 'שאלה חדשה?', a: '', cat: '', t: 1, st: 'new' }); await assert.rejects(E.api('scan', {}), /60 שאלות/); assert.equal((await E.doc('sec_bq/q1')).st, 'new');
}));

test('הזמנות במצב "מציעה": שאלה לנציג – אין תשובה נוספת מהבוט', () => world(async (E) => { await E.say('3 צלחות', { nm: 'orderTurn', intent: 'order', ops: [{ op: 'add', txt: 'צלחת גדולה לבנה', qty: 3 }] }); const r = await E.say('מה השכר?', { nm: 'orderTurn', intent: 'question', ops: [], faq: 5 }); assert.equal(r.k, 0); assert.equal(await E.doc('sec_bs/' + C1), undefined); }, { wo: Object.assign({}, WOC, { mode: 'sug' }), seed: async (put) => { await put('prod/p1', { name: 'צלחת גדולה לבנה', price: 15, on: true }); } }));
test('קורות חיים באמצע פנייה – לא נכנסים לתמונות של דף אכיל', () => world(async (E) => { await E.say('מועמדות', A({ intent: 'start' })); const x = { from: C1, t: E.now, type: 'other', media: { id: 'cv', mime: 'application/pdf' } }; await E.put('edbm/m1', { from: F('edb-wa').addr(C1), st: 'new', pv: { st: 'sent', at: E.now } }); assert.equal(await F('secretary-wa-bot')._core.first(E.db, x, E.now, '', { wo: { edb: true } }), true); assert.equal(((await E.doc('sec_wo/' + C1)) || {}).im, undefined); }));
test('לקוח שמחכה לעובד נשאר ברשימה גם אם הבוט ענה לו שוב אחרי יממה', () => world(async (E) => { await E.say('נציג'); E.now += 25 * 36e5; const r = await E.say('מתי עובדים?', A({ qa: 0 })); assert.match(r.txt, /8:00/); assert.equal((await E.api('get')).waits.length, 1); }));
test('אפיון חוזר שאין בו מה לשאול – מסתיים בלי שגיאה', () => world(async (E) => { const r = await E.api('iv', { cat: 'job', act: 'start' }, { ai: [{ done: true }] }); assert.equal(r.iv.done, true); assert.match(E.calls.at(-1).turns[0].text, /אפיון חוזר/); }));
test('ניסוח: שלילה, הבטחות ומועדים', () => { for (const t of ['יש הנחה', 'נחזיר לכם את הכסף', 'בטוח תתקבלו לעבודה', 'נשלח לכם היום']) assert.equal(B.textOk(t, 'אין הנחה. שולחים בדואר.'), false, t); assert.equal(B.textOk('אין הנחה כרגע', 'אין הנחה. שולחים'), true); });
test('הסרת פרטים: חתימה, משפחה ושמות נפוצים', () => { for (const t of ['זה יעקב ישראלי', 'תודה, בברכה, משה כהן', 'משפחת פרידמן', 'אני רחל אברהם', 'אפשר משלוח לחזון איש 12?']) assert.doesNotMatch(B.strip(t, []), /יעקב|ישראלי|משה|כהן|פרידמן|רחל|אברהם|חזון/, t + ' ← ' + B.strip(t, [])); for (const t of ['יש משלוח לירושלים?', 'מתי מקבלים תשובה?', 'כמה עולה סדנה?']) assert.equal(B.strip(t, []), t); });
test('יותר מ-60 קבוצות – השאלות העודפות נשארות', () => { const it = Array.from({ length: 70 }, (_, i) => ({ q: 'שאלה מספר ' + i, a: '' })); let k = 0; const m = B.mergeGroups({ L: it.map((x, i) => ({ q: x.q, ids: [i], cat: -1 })) }, [], [], it, [], 1, () => 'g' + k++); assert.equal(m.G.length, 60); assert.equal(m.full.size, 10); });

test('"החזרה לעוזרת" ממסך השיחות משחררת גם את הבוט, והמסך מראה שהוא שותק', () => world(async (E) => {
  await E.say('3 צלחות', { nm: 'orderTurn', intent: 'order', ops: [{ op: 'add', txt: 'צלחת גדולה לבנה', qty: 3 }] }); const C = F('secretary-wa-bot')._core, O = F('secretary-wa-ord')._core;
  await O.human(E.db, C1, ME, E.now); assert.equal(await C.paused(E.db, C1, Date.now()), true);
  const W = F('orders')._core, w0 = W.who; W.who = async () => ({ uid: ME, role: 'manager', biz: E.biz, m: {}, isMgr: true });
  try { await O.secWaOrd({ data: { op: 'back', wa: C1, how: 'keep' } }, { now: E.now + 5, token: 't', send: async () => ({ wamid: 'z' }) }); } finally { W.who = w0; }
  assert.equal(await C.paused(E.db, C1, Date.now()), false); assert.equal((await E.doc('sec_wo/' + C1)).man, false);
}, { wo: WOC, seed: async (put) => { await put('prod/p1', { name: 'צלחת גדולה לבנה', price: 15, on: true }); } }));

test('שתי הודעות ברצף שההזמנות כבר ענו עליהן – הבוט לא עונה גם על השנייה', () => world(async (E) => {
  await E.say('3 צלחות', { nm: 'orderTurn', intent: 'order', ops: [{ op: 'add', txt: 'צלחת גדולה לבנה', qty: 3 }] });
  await E.db.doc('sec_wo/' + C1).set({ q: [{ id: 'm3abcdefgh', t: E.now + 9000, text: 'ומה התנאים?' }] }, { merge: true });
  const p = (o) => ({ nm: 'orderTurn', intent: 'question', ops: [], faq: 5 }), k = E.sent.length;
  await E.say('מה השכר?', p()); const d = await E.doc('sec_wo/' + C1); assert.ok(d.seenP.includes('m3abcdefgh')); assert.ok(d.repP.includes('m3abcdefgh'));
  const n = E.sent.length; const r = await E.say('ומה התנאים?'); assert.equal(r.id, 'm3abcdefgh'); assert.equal(E.sent.length, n); assert.equal(await E.doc('sec_bs/' + C1), undefined); assert.ok(n > k);
}, { wo: WOC, seed: async (put) => { await put('prod/p1', { name: 'צלחת גדולה לבנה', price: 15, on: true }); } }));
test('בוט כבוי: הנוסחים שלו לא נשלחים מההזמנות; הסרת שמות לא פוגעת במילים רגילות', async () => {
  await world(async (E) => { const g = await F('secretary-wa-bot')._core.forOrders(E.db, C1, E.now); assert.deepEqual(g.gen, {}); assert.equal(g.on, false); }, { bot: { on: false, gen: { agent: 'נוסח הבוט' } } });
  for (const t of ['יש משרה פנויה?', 'השגחה כשרה?', 'משרה מלאה או חלקית?', 'שולחים לכל ארץ ישראל?', 'כמה זה נתן?']) assert.equal(B.strip(t, []), t);
});
