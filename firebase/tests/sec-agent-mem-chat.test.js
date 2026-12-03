'use strict';
// גיטי כסוכנת כללית – שלב 5 (זיכרון, 2.12.2026): מול אמולטור Firestore + Storage, עם Gemini דמה בלבד (gemini-mock, 127.0.0.1:9799).
// הפונקציות רצות בתוך תהליך הבדיקה (כמו sec-agent-chat.test.js). הסודות – ערכי דמה בלבד.
// בודק: כללים (שורש ו-b/{bizId}) חוסמים את sec_mem מהמכשיר; הפרדה בין מנהלים; "אשר" פעמיים → פריט אחד; proposeMemory לא כותב;
// דגל כבוי – אין קריאה ל-sec_mem ואין בלוק בהנחיה; הזיכרון נכנס להנחיה כשהדגל דלוק; סיכום יומי (רגיש/מייל/חיפוש לא נכנסים, פעם אחת ביום,
// בלי יתרה – בלי קריאה למודל); runSecBackup כולל את האוסף.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GEMINI_API_BASE = 'http://127.0.0.1:9799';
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';
process.env.SEC_SENS_KEY = Buffer.from('test-only-sec-sens-key-32-bytes!').toString('base64');

const path = require('node:path');
const zlib = require('node:zlib');
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const GM = require('./gemini-mock');

const A = 'biz-mem';
const M1 = 'mm_m1', M2 = 'mm_m2', SUPER = 'mm_super';
let env, SEC, SECF, MEM, T;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function put(p, data) { await prep((d) => d.doc(p).set(data)); }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
async function fn(name, uid, data) { try { return { ok: true, r: await SECF[name].run(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; } }
const chat = (uid, text) => SECF.secChat.run(req(uid, { text }));
const secReqs = () => GM.state.requests.filter((x) => x.kind === 'sec');
const CARD = (id, text) => ({ k: 'mem', id, text });

async function seed(o) {
  const opt = o || {};
  await env.clearFirestore();
  GM.reset(); GM.state.sec = null;
  const ver = SEC.CONSENT_VER;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'עסק זיכרון', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { secretary: true } });
    for (const u of [M1, M2]) {
      b.set(d.doc(`b/${A}/admins/${u}`), { email: u + '@mem.example' });
      b.set(d.doc('users/' + u), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    const mgr = {}; for (const u of [M1, M2]) mgr[u] = { cv: ver, ca: 1, nm: 'גיטי', ad: 'f' };
    b.set(d.doc(`b/${A}/sec_cfg/main`), Object.assign({ mode: 'all', mainUid: '', emp: false, pay: {}, mgr }, opt.agentUids ? { agentUids: opt.agentUids } : {}));
    if (opt.capCents !== undefined) b.set(d.doc(`b/${A}/sec_cfg/cap`), { capCents: opt.capCents });
    await b.commit();
  });
}
// כרטיס "לזכור?" בהודעה של המשתמש (כמו ש-secChat שומר – am.cards)
const cardMsg = (uid, mid, cards) => put(`b/${A}/sec_chat/${uid}/m/${mid}`, { t: 5, role: 'a', text: 'לזכור?', mode: 'ok', cards });
const inBiz = (fnc) => T.runInBiz({ bizId: A, prefix: `b/${A}/`, biz: { bizId: A, dataRoot: 'b' } }, fnc);

before(async () => {
  env = await H.getEnv(); await GM.start();
  require('../functions/index.js');
  SEC = require('../functions/secretary.js')._core; SECF = require('../functions/secretary.js');
  MEM = require('../functions/lib/sec-agent-mem'); T = require('../functions/lib/tenant');
});
after(async () => { await GM.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('sec_mem – רק לשרת (כללים, שני המקומות)', () => {
  beforeEach(() => seed({ agentUids: [M1] }));
  it('קריאה וכתיבה ישירה מהמכשיר נדחות – גם לבעל הזיכרון, בשורש וב-b/{bizId}', async () => {
    await put(`b/${A}/sec_mem/${M1}`, { items: [{ id: 'mm0000000000000001', t: 1, text: 'x', k: 'pref' }], v: 1 });
    await put(`sec_mem/${M1}`, { items: [], v: 1 });
    const db = env.authenticatedContext(M1, { email: M1 + '@x.invalid' }).firestore();
    for (const p of [`b/${A}/sec_mem/${M1}`, `sec_mem/${M1}`, `b/${A}/sec_mem/${M2}`]) {
      await assertFails(db.doc(p).get());
      await assertFails(db.doc(p).set({ items: [], v: 1 }));
      await assertFails(db.doc(p).delete());
    }
    await assertFails(db.collection(`b/${A}/sec_mem`).get());
  });
});

describe('ops ב-secPrefs – הפרדה בין מנהלים, כפילות, דגל כבוי', () => {
  beforeEach(() => seed({ agentUids: [M1, M2] }));
  it('"אשר" פעמיים → פריט אחד; הטקסט מהכרטיס בשרת; הכרטיס מסומן; מנהל ב\' לא רואה ולא מוחק', async () => {
    const id = 'mm' + 'a'.repeat(16);
    await cardMsg(M1, 'msg1', [CARD(id, 'הספק של הקמח הוא טוחנות הצפון')]);
    const r1 = await fn('secPrefs', M1, { op: 'memAdd', mid: 'msg1', id, text: 'טקסט אחר מהמכשיר' });
    assert.ok(r1.ok, JSON.stringify(r1));
    const r2 = await fn('secPrefs', M1, { op: 'memAdd', mid: 'msg1', id });
    assert.ok(r2.ok); assert.equal(r2.r.already, true);
    const m = await get(`b/${A}/sec_mem/${M1}`);
    assert.equal(m.items.length, 1); assert.equal(m.items[0].text, 'הספק של הקמח הוא טוחנות הצפון'); assert.equal(m.items[0].k, 'pref');
    assert.equal((await get(`b/${A}/sec_chat/${M1}/m/msg1`)).cards[0].mst, 'ok');
    // מנהל ב': אותו כרטיס לא קיים בשיחה שלו; הרשימה שלו ריקה; מחיקה ו"מחקי הכול" שלו לא נוגעים בזיכרון של א'
    assert.equal((await fn('secPrefs', M2, { op: 'memAdd', mid: 'msg1', id })).reason, 'not-found');
    const l2 = await fn('secPrefs', M2, { op: 'memList', uid: M1 });
    assert.equal(l2.r.on, true); assert.deepEqual(l2.r.items, []);
    assert.equal((await fn('secPrefs', M2, { op: 'memDel', id, uid: M1 })).r.gone, true);
    assert.equal((await fn('secPrefs', M2, { op: 'memClear', sure: true, uid: M1 })).r.deleted, 0);
    assert.equal((await get(`b/${A}/sec_mem/${M1}`)).items.length, 1, 'הזיכרון של א\' נשאר');
    const l1 = await fn('secPrefs', M1, { op: 'memList' });
    assert.equal(l1.r.items.length, 1); assert.equal(l1.r.items[0].id, id);
    // יומן – בלי הטקסט
    const logs = []; await prep(async (d) => { (await d.collection(`b/${A}/sec_log`).get()).forEach((x) => logs.push(x.data())); });
    assert.ok(logs.some((x) => x.act === 'memAdd'));
    assert.ok(!JSON.stringify(logs).includes('טוחנות'));
  });
  it('"מחקי הכול" מוחק רק את שלו; מחיקת פריט; בטל מסמן את הכרטיס בלי לשמור', async () => {
    const a = 'mm' + '1'.repeat(16), b = 'mm' + '2'.repeat(16), c = 'mm' + '3'.repeat(16);
    await cardMsg(M1, 'm1', [CARD(a, 'מעדיף תשובות קצרות'), CARD(b, 'הלקוח הקבוע הוא משה')]);
    await cardMsg(M2, 'm2', [CARD(c, 'של מנהל ב\'')]);
    for (const id of [a, b]) assert.ok((await fn('secPrefs', M1, { op: 'memAdd', mid: 'm1', id })).ok);
    assert.ok((await fn('secPrefs', M2, { op: 'memAdd', mid: 'm2', id: c })).ok);
    assert.ok((await fn('secPrefs', M1, { op: 'memDel', id: a })).r.deleted);
    assert.deepEqual((await get(`b/${A}/sec_mem/${M1}`)).items.map((x) => x.id), [b]);
    assert.equal((await fn('secPrefs', M1, { op: 'memClear' })).reason, 'bad-input', 'בלי אישור – לא מוחק');
    assert.equal((await fn('secPrefs', M1, { op: 'memClear', sure: true })).r.deleted, 1);
    assert.deepEqual((await get(`b/${A}/sec_mem/${M1}`)).items, []);
    assert.equal((await get(`b/${A}/sec_mem/${M2}`)).items.length, 1, 'של מנהל ב\' נשאר');
    const d = 'mm' + '4'.repeat(16);
    await cardMsg(M1, 'm3', [CARD(d, 'לא לשמור')]);
    assert.equal((await fn('secPrefs', M1, { op: 'memNo', mid: 'm3', id: d })).r.st, 'no');
    assert.equal((await get(`b/${A}/sec_chat/${M1}/m/m3`)).cards[0].mst, 'no');
    assert.equal((await fn('secPrefs', M1, { op: 'memAdd', mid: 'm3', id: d })).reason, 'not-pending');
  });
  it('תקרה: 60 העדפות → "הזיכרון מלא"; סיכום ישן יוצא כדי לפנות מקום', async () => {
    const items = Array.from({ length: 59 }, (_, i) => ({ id: 'mm' + String(i).padStart(16, '0'), t: 100 + i, text: 'פריט ' + i, k: 'pref' })).concat([{ id: 'ms' + 'f'.repeat(16), t: 1, text: 'סיכום ישן', k: 'sum' }]);
    await put(`b/${A}/sec_mem/${M1}`, { items, v: 1 });
    const x = 'mm' + 'b'.repeat(16), y = 'mm' + 'c'.repeat(16);
    await cardMsg(M1, 'mf', [CARD(x, 'חדש'), CARD(y, 'עוד חדש')]);
    assert.ok((await fn('secPrefs', M1, { op: 'memAdd', mid: 'mf', id: x })).ok);
    const m = await get(`b/${A}/sec_mem/${M1}`);
    assert.equal(m.items.length, 60); assert.ok(!m.items.some((i) => i.k === 'sum'), 'הסיכום הישן יצא');
    assert.equal((await fn('secPrefs', M1, { op: 'memAdd', mid: 'mf', id: y })).reason, 'mem-full');
    assert.equal((await get(`b/${A}/sec_mem/${M1}`)).items.length, 60);
    assert.equal((await fn('secPrefs', M1, { op: 'memList' })).r.full, true);
  });
  it('דגל כבוי: memList → on:false, memAdd נדחה, מחיקה עדיין מותרת', async () => {
    await seed({ agentUids: [M2] });
    const id = 'mm' + 'd'.repeat(16);
    await put(`b/${A}/sec_mem/${M1}`, { items: [{ id, t: 1, text: 'ישן', k: 'pref' }], v: 1 });
    await cardMsg(M1, 'mo', [CARD('mm' + 'e'.repeat(16), 'משהו')]);
    const l0 = (await fn('secPrefs', M1, { op: 'memList' })).r; // הערת בודק (סבב 1): כבוי עם פריטים – רשימה למחיקה בלבד
    assert.equal(l0.on, false); assert.equal(l0.delOnly, true); assert.equal(l0.items.length, 1);
    assert.equal((await fn('secPrefs', M1, { op: 'memAdd', mid: 'mo', id: 'mm' + 'e'.repeat(16) })).reason, 'not-available');
    assert.ok((await fn('secPrefs', M1, { op: 'memDel', id })).r.deleted);
    assert.ok((await fn('secPrefs', M1, { op: 'memClear', sure: true })).ok);
    assert.deepEqual((await fn('secPrefs', M1, { op: 'memList' })).r, { ok: true, on: false }, 'בלי פריטים – מוסתר');
  });
  it('מסמך ישן / משוחזר בלי v ועם פריטים פגומים – נקרא בלי לקרוס', async () => {
    await put(`b/${A}/sec_mem/${M1}`, { items: [null, 5, { id: 'x' }, { id: 'mm' + '9'.repeat(16), text: 'תקין', k: 'pref' }] });
    const l = await fn('secPrefs', M1, { op: 'memList' });
    assert.ok(l.ok, JSON.stringify(l)); assert.equal(l.r.items.length, 1);
  });
});

describe('proposeMemory לא כותב; הנחיה ושמירה מראש לפי הדגל', () => {
  beforeEach(() => seed({ agentUids: [M1] }));
  it('הכלי רק מוסיף כרטיס – שום מסמך לא נוצר; טקסט עם טלפון נדחה', async () => {
    const before = []; await prep(async (d) => { for (const c of ['sec_mem', 'sec_facts']) (await d.collection(`b/${A}/${c}`).get()).forEach((x) => before.push(x.ref.path)); });
    const ctx = { agent: true, cards: [], mem: { items: [] }, now: Date.now(), uid: M1 };
    const r = await inBiz(() => MEM.run('proposeMemory', { text: 'הספק של הקמח הוא X' }, ctx));
    assert.equal(r.proposed, true); assert.equal(ctx.cards.length, 1); assert.equal(ctx.cards[0].k, 'mem');
    assert.equal((await inBiz(() => MEM.run('proposeMemory', { text: 'הטלפון שלו 050-1234567' }, ctx))).error, 'private');
    assert.equal(ctx.cards.length, 1);
    const after = []; await prep(async (d) => { for (const c of ['sec_mem', 'sec_facts']) (await d.collection(`b/${A}/${c}`).get()).forEach((x) => after.push(x.ref.path)); });
    assert.deepEqual(after, before);
  });
  it('דלוק: בלוק הזיכרון בהנחיה (מידע בלבד); כבוי: אין קריאה ל-sec_mem ואין בלוק', async () => {
    await put(`b/${A}/sec_mem/${M1}`, { items: [{ id: 'mm' + '5'.repeat(16), t: 1, text: 'הספק של הקמח הוא טוחנות הצפון', k: 'pref' }], v: 1 });
    await put(`b/${A}/sec_mem/${M2}`, { items: [{ id: 'mm' + '6'.repeat(16), t: 1, text: 'זיכרון של מנהל ב', k: 'pref' }], v: 1 });
    const load0 = MEM.load; let loads = [];
    MEM.load = (db, uid) => { loads.push(uid); return load0(db, uid); };
    try {
      GM.state.sec = () => ({ text: 'שלום' });
      await chat(M1, 'מי הספק של הקמח?');
      const s1 = secReqs()[0].body.systemInstruction.parts[0].text;
      assert.ok(s1.includes(MEM.PROMPT_HEAD) && s1.includes('טוחנות הצפון')); assert.ok(!s1.includes('זיכרון של מנהל ב'));
      assert.deepEqual(loads, [M1]);
      GM.reset(); GM.state.sec = () => ({ text: 'שלום' }); loads = [];
      await chat(M2, 'שלום'); // הדגל כבוי למנהל ב'
      const s2 = secReqs()[0].body.systemInstruction.parts[0].text;
      assert.ok(!s2.includes(MEM.PROMPT_HEAD) && !s2.includes('זיכרון של מנהל ב'));
      assert.deepEqual(loads, [], 'אין קריאה ל-sec_mem כשהדגל כבוי');
    } finally { MEM.load = load0; }
  });
});

describe('חלק ב\' (חיבור): דרך secChat', () => {
  beforeEach(() => seed({ agentUids: [M1] }));
  it('proposeMemory מוצע רק כשהדגל דלוק; הכרטיס חוזר בתשובה ובהודעה, שום דבר לא נשמר עד "אשר"; "אשר" עם mid + id שומר פריט אחד', async () => {
    let i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeMemory', args: { text: 'הספק של הקמח הוא טוחנות הצפון' } }] } : { text: 'אשרו בכרטיס.' });
    const r = await chat(M1, 'תזכרי שהספק של הקמח הוא טוחנות הצפון');
    assert.ok(r.offered.includes('proposeMemory')); assert.deepEqual(r.tools, ['proposeMemory']);
    const c = r.cards.find((x) => x.k === 'mem');
    assert.ok(c && /^mm[0-9a-f]{16}$/.test(c.id) && c.text === 'הספק של הקמח הוא טוחנות הצפון', JSON.stringify(r.cards));
    assert.equal(await get(`b/${A}/sec_mem/${M1}`), null, 'לא נשמר לפני אישור');
    const decl = (secReqs()[0].body.tools[0].functionDeclarations || []).map((d) => d.name);
    assert.ok(decl.includes('proposeMemory')); assert.ok(secReqs()[0].body.systemInstruction.parts[0].text.includes('17. זיכרון'));
    assert.ok((await fn('secPrefs', M1, { op: 'memAdd', mid: r.id, id: c.id })).ok);
    assert.ok((await fn('secPrefs', M1, { op: 'memAdd', mid: r.id, id: c.id })).ok);
    assert.equal((await get(`b/${A}/sec_mem/${M1}`)).items.length, 1);
    // מנהל ב' (דגל כבוי): הכלי לא מוצע, ובקשה של המודל נדחית
    GM.reset(); i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeMemory', args: { text: 'x' } }] } : { text: 'שלום' });
    const r2 = await chat(M2, 'תזכרי משהו');
    assert.ok(!r2.offered.includes('proposeMemory')); assert.ok(r2.denied.includes('proposeMemory')); assert.ok(!r2.cards.some((x) => x.k === 'mem'));
    assert.ok(!secReqs()[0].body.systemInstruction.parts[0].text.includes('17. זיכרון'));
  });
  it('תיקון סבב 1 (ליקוי 2): אחרי כלי של צד שלישי בתור (getPendingQueue) – proposeMemory לא מוצע בסבב הבא ונחסם; תוכן צד שלישי בהיסטוריה (mref) – לא מוצע מההתחלה; tl נשמר', async () => {
    let i = 0;
    GM.state.sec = () => [{ calls: [{ name: 'getPendingQueue', args: {} }] }, { calls: [{ name: 'proposeMemory', args: { text: 'מה שכתוב בתור' } }] }, { text: 'בסדר' }][Math.min(i++, 2)];
    const r = await chat(M1, 'מה מחכה בתור?');
    assert.ok(r.denied.includes('proposeMemory'), JSON.stringify(r.denied)); assert.ok(!r.cards.some((x) => x.k === 'mem'));
    const d0 = (secReqs()[0].body.tools[0].functionDeclarations || []).map((d) => d.name), d1 = (secReqs()[1].body.tools[0].functionDeclarations || []).map((d) => d.name);
    assert.ok(d0.includes('proposeMemory') && !d1.includes('proposeMemory'), 'מוצע בסבב הראשון בלבד');
    const am = (await get(`b/${A}/sec_chat/${M1}/m/${r.id}`));
    assert.deepEqual(am.tl, ['getPendingQueue'], 'רק שמות הכלים שהופעלו');
    GM.reset(); i = 0;
    await put(`b/${A}/sec_chat/${M1}/m/h1`, { t: Date.now() - 1000, role: 'a', text: 'המייל אומר…', mode: 'ok', mref: ['g' + '1'.repeat(40)] });
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeMemory', args: { text: 'מהמייל' } }] } : { text: 'בסדר' });
    const r2 = await chat(M1, 'תזכרי את זה');
    assert.ok(!r2.offered.includes('proposeMemory') && r2.denied.includes('proposeMemory')); assert.ok(!r2.cards.some((x) => x.k === 'mem'));
    assert.ok(!(secReqs()[0].body.tools[0].functionDeclarations || []).some((d) => d.name === 'proposeMemory'));
    assert.ok((secReqs()[0].body.tools[0].functionDeclarations || []).some((d) => d.name === 'calc'), 'שאר כלי הסוכנת נשארו (agentP לא אבד)');
  });
  it('makeDocument (שלב 4): מספר שחזר מכלי בתור (calc) לא מסומן "(לא אומת)"; מספר שהמודל המציא – מסומן', async () => {
    const XLSX = require('../../caspit-extension/src/lib/xlsx.full.min.js');
    let i = 0;
    GM.state.sec = () => [{ calls: [{ name: 'calc', args: { expr: '1200+650' } }] },
      { calls: [{ name: 'makeDocument', args: { kind: 'xlsx', title: 'סיכום', table: { head: ['פריט', 'סכום'], rows: [['מחושב', { num: 1850 }], ['מומצא', { num: 4321 }]] } } }] },
      { text: 'הכנתי.' }][Math.min(i++, 2)];
    const r = await chat(M1, 'תחשבי 1200 ועוד 650 ותכיני טבלה באקסל');
    assert.deepEqual(r.tools, ['calc', 'makeDocument'], JSON.stringify(r.tools));
    const atts = []; await prep(async (d) => { (await d.collection(`b/${A}/sec_att`).get()).forEach((x) => atts.push(x.data())); });
    assert.equal(atts.length, 1);
    const wb = XLSX.read(Buffer.from(atts[0].data.toUint8Array ? atts[0].data.toUint8Array() : atts[0].data), { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const all = Object.keys(ws).filter((k) => k[0] !== '!').map((k) => ws[k]);
    assert.ok(all.some((c) => c.t === 'n' && c.v === 1850), 'המספר מ-calc נשאר מספר, בלי סימון');
    assert.ok(all.some((c) => c.t === 's' && c.v === '4321 (לא אומת)'), 'המספר המומצא מסומן');
  });
});

describe('סיכום יומי (secRemind)', () => {
  const NOW = Date.parse('2026-12-02T08:00:00Z'), DAY = '2026-12-01', T0 = Date.parse('2026-12-01T09:00:00Z');
  async function chats() {
    const L = [
      [{ text: 'כמה הזמנות היו השבוע?' }, { mode: 'ok', src: [{ k: 'getOrders' }] }],
      [{ text: 'מה המצב הרפואי של דני', sens: true, box: 'x' }, { sens: true, box: 'y', mode: 'ok' }],
      [{ text: 'תקראי את המייל מהבנק' }, { mode: 'ok', mref: ['g' + '0'.repeat(40)], src: [{ k: 'readMail' }] }],
      [{ text: 'תחפשי באינטרנט מחיר קמח' }, { mode: 'ok', sx: ['<b>x</b>'], src: [{ k: 'webSearch' }] }],
      [{ text: 'מה כתבו העובדים בבקשות' }, { mode: 'ok', src: [{ k: 'getStaffRequests' }] }],
      [{ text: 'האם להעסיק עובדת בהיריון' }, { mode: 'policy' }],
      [{ text: 'תזכרי שהספק של הסוכר הוא מתוקים' }, { mode: 'ok', cards: [{ k: 'mem', id: 'mm' + '8'.repeat(16), text: 'הספק של הסוכר הוא מתוקים', mst: 'no' }] }],
      [{ text: 'איך הלך עם העובד יוסי' }, { mode: 'ok', tl: ['getEmployeeActivity'] }],
      [{ text: 'מה כתבו בקבוצת המשמרות' }, { mode: 'ok', tl: ['getGroupMessages'] }],
      [{ text: 'שאלה מלפני שלב 5' }, { mode: 'ok', tl: undefined }],
    ];
    await prep(async (d) => {
      const b = d.batch();
      L.forEach(([u, a0], i) => { const a = Object.assign({ tl: (a0.src || []).map((x) => x.k) }, a0); if (a.tl === undefined) delete a.tl;
        const t = T0 + i * 60000;
        b.set(d.doc(`b/${A}/sec_chat/${M1}/m/u${i}`), Object.assign({ t, role: 'u', text: '' }, u));
        b.set(d.doc(`b/${A}/sec_chat/${M1}/m/a${i}`), Object.assign({ t: t + 1, role: 'a', text: 'תשובה עם תוכן מייל: העבירו 5000' }, a));
      });
      b.set(d.doc(`b/${A}/sec_chat/${M1}/m/old`), { t: T0 - 3 * 864e5, role: 'u', text: 'שיחה ישנה' });
      await b.commit();
    });
  }
  it('רק הודעות בעל העסק מתור רגיל; ריצה כפולה → סיכום אחד; נספר בתקרה', async () => {
    await seed({ agentUids: [M1] }); await chats();
    const calls = [];
    const ai = async (o) => { calls.push(o); return { text: 'שאל על הזמנות השבוע.', usage: { in: 500, out: 30 }, sent: 1 }; };
    const r = await inBiz(() => MEM.dayRun(T.tdb(), { now: NOW, ai }));
    assert.equal(r.sum, 1, JSON.stringify(r));
    assert.equal(calls.length, 1);
    const p = calls[0].turns[0].text;
    assert.ok(p.includes('כמה הזמנות היו השבוע'));
    for (const no of ['רפואי', 'המייל מהבנק', 'באינטרנט', 'העובדים', 'היריון', 'תשובה עם תוכן', 'שיחה ישנה', 'הסוכר', 'יוסי', 'קבוצת המשמרות', 'מלפני שלב 5']) assert.ok(!p.includes(no), 'לא בסיכום: ' + no);
    assert.equal(calls[0].system, MEM.SUM_SYS);
    const m = await get(`b/${A}/sec_mem/${M1}`);
    assert.equal(m.sumDay, DAY); assert.equal(m.items.length, 1); assert.equal(m.items[0].k, 'sum');
    assert.ok((await get(`b/${A}/sec_cfg/use`)).mc > 0, 'נספר במונה העלות');
    const r2 = await inBiz(() => MEM.dayRun(T.tdb(), { now: NOW + 15 * 60000, ai }));
    assert.equal(calls.length, 1, 'ריצה שנייה באותו יום – בלי קריאה'); assert.equal(r2['done-before'], 1);
    assert.equal((await get(`b/${A}/sec_mem/${M1}`)).items.length, 1);
    // שתי ריצות במקביל – עדיין סיכום אחד
    await put(`b/${A}/sec_mem/${M1}`, { items: [], v: 1 });
    await Promise.all([inBiz(() => MEM.dayRun(T.tdb(), { now: NOW, ai })), inBiz(() => MEM.dayRun(T.tdb(), { now: NOW, ai }))]);
    assert.equal(calls.length, 2); assert.equal((await get(`b/${A}/sec_mem/${M1}`)).items.length, 1);
  });
  it('תיקון סבב 1 (ליקוי 1): מחיקת העדפה חלה על הסיכום של אותו יום – נמחק אם קיים, ואם עוד לא רץ – היום לא יסוכם; "מחקי הכול" – אתמול והיום לא יסוכמו', async () => {
    await seed({ agentUids: [M1] }); await chats();
    const pref = { id: 'mm' + 'a1'.repeat(8), t: T0 + 3600e3, text: 'העדפה מאתמול', k: 'pref' };
    await put(`b/${A}/sec_mem/${M1}`, { items: [pref], v: 1 });
    let n = 0; const ai = async () => { n++; return { text: 'סיכום', usage: { in: 10, out: 10 }, sent: 1 }; };
    assert.ok((await fn('secPrefs', M1, { op: 'memDel', id: pref.id })).r.deleted);
    const r = await inBiz(() => MEM.dayRun(T.tdb(), { now: NOW, ai }));
    assert.equal(r.skipped, 1, JSON.stringify(r)); assert.equal(n, 0);
    let m = await get(`b/${A}/sec_mem/${M1}`); assert.equal(m.sumDay, DAY); assert.deepEqual(m.items, []);
    // הסיכום כבר קיים → נמחק יחד עם ההעדפה מאותו יום
    await put(`b/${A}/sec_mem/${M1}`, { items: [pref, { id: MEM.sumId(DAY), t: Date.parse(DAY + 'T10:00:00Z'), text: 'סיכום אתמול', k: 'sum' }, { id: MEM.sumId('2026-11-20'), t: 5, text: 'סיכום ישן', k: 'sum' }], sumDay: DAY, v: 1 });
    assert.ok((await fn('secPrefs', M1, { op: 'memDel', id: pref.id })).r.deleted);
    m = await get(`b/${A}/sec_mem/${M1}`); assert.deepEqual(m.items.map((x) => x.text), ['סיכום ישן']);
    // "מחקי הכול" → הימים האלה מסומנים, וגם סיכום שרץ במקביל לא יתווסף (clrAt)
    await put(`b/${A}/sec_mem/${M1}`, { items: [], v: 1 });
    assert.ok((await fn('secPrefs', M1, { op: 'memClear', sure: true })).ok);
    m = await get(`b/${A}/sec_mem/${M1}`); assert.ok(m.skipDays.length >= 1 && m.clrAt > 0);
  });
  it('בלי יתרה בתקרה – אין קריאה למודל (והיום ייסוכם בריצה הבאה); דגל כבוי – אין סיכום', async () => {
    await seed({ agentUids: [M1], capCents: 0 }); await chats();
    let n = 0; const ai = async () => { n++; return { text: 'x', usage: { in: 1, out: 1 }, sent: 1 }; };
    const r = await inBiz(() => MEM.dayRun(T.tdb(), { now: NOW, ai }));
    assert.equal(n, 0); assert.equal(r.saving, 1);
    const m = await get(`b/${A}/sec_mem/${M1}`);
    assert.ok(!m || m.sumDay === undefined, 'לא סומן – ינסה שוב');
    await seed({}); await chats();
    assert.deepEqual(await inBiz(() => MEM.dayRun(T.tdb(), { now: NOW, ai })), { off: 1 });
    assert.equal(n, 0); assert.equal(await get(`b/${A}/sec_mem/${M1}`), null);
  });
  it('סיכום שהמודל כתב עם מספר טלפון – לא נשמר', async () => {
    await seed({ agentUids: [M1] }); await chats();
    const ai = async () => ({ text: 'דיבר עם הספק 0501234567', usage: { in: 10, out: 10 }, sent: 1 });
    await inBiz(() => MEM.dayRun(T.tdb(), { now: NOW, ai }));
    const m = await get(`b/${A}/sec_mem/${M1}`);
    assert.equal(m.sumDay, DAY); assert.ok(!(m.items || []).length);
  });
});

describe('גיבוי', () => {
  it('runSecBackup כולל את sec_mem', async () => {
    await seed({ agentUids: [M1] });
    await put(`b/${A}/sec_mem/${M1}`, { items: [{ id: 'mm' + '7'.repeat(16), t: 1, text: 'גיבוי', k: 'pref' }], v: 1 });
    assert.ok(SEC.SEC_COLLS.includes('sec_mem'));
    const BUCKET = H.PROJECT_ID;
    const r = await SEC.runSecBackup({ bucket: BUCKET, now: Date.parse('2026-12-02T01:30:00Z') });
    const fa = r.files.find((f) => f.bizId === A);
    assert.ok(fa);
    const st = require(require.resolve('firebase-admin/storage', { paths: [path.join(H.ROOT, 'functions')] })).getStorage().bucket(BUCKET);
    const [buf] = await st.file(fa.path).download();
    const data = JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
    assert.ok(JSON.stringify(data.docs).includes('sec_mem/' + M1), 'המסמך בקובץ הגיבוי');
  });
});
