'use strict';
// גיטי כסוכנת כללית – שלב 2 (2.12.2026): queryData / calc בתוך secChat מול אמולטור Firestore, עם Gemini דמה בלבד.
// שרת הדמה כאן מאזין על פורט אקראי (listen(0)) ועונה דרך gemini-mock.rawAnswer – בלי פורט קבוע ובלי פנייה החוצה. הסודות – ערכי דמה בלבד.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';
process.env.SEC_SENS_KEY = Buffer.from('test-only-sec-sens-key-32-bytes!').toString('base64');

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const H = require('./helpers');
const GM = require('./gemini-mock');

const A = 'biz-agd';
const M1 = 'agd_m1', M2 = 'agd_m2', MBR = 'agd_mbr', SUPER = 'agd_super';
let env, SECF, srv;
const reqs = [];
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
const chat = (uid, text) => SECF.secChat.run(req(uid, { text }));
const declsIn = (b) => (((b.tools || [])[0] || {}).functionDeclarations || []);
const resp = (b, name) => { for (const c of b.contents || []) for (const p of c.parts || []) if (p.functionResponse && p.functionResponse.name === name) return p.functionResponse.response.content; return null; };
function model(steps) { let i = 0; GM.state.sec = (body) => { const f = steps[Math.min(i++, steps.length - 1)]; return typeof f === 'function' ? f(body) : f; }; }

// השנה הנוכחית (secChat משתמש בשעון האמיתי): הזמנות בינואר (2) ובמרץ (1) + אחת שבוטלה + אחת משנה שעברה
const Y = new Date().getUTCFullYear();
const at = (m, d) => Date.UTC(Y, m - 1, d, 9);
async function seed() {
  await env.clearFirestore();
  GM.reset(); GM.state.sec = null; reqs.length = 0;
  const ver = require('../functions/secretary.js')._core.CONSENT_VER;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'עסק בדיקה', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { secretary: true, orders: true } });
    b.set(d.doc(`b/${A}/admins/${M1}`), { email: 'm1@agd.example', name: 'נתי' });
    b.set(d.doc(`b/${A}/admins/${M2}`), { email: 'm2@agd.example' });
    b.set(d.doc(`b/${A}/admins/${MBR}`), { email: 'mbr@agd.example', br: ['br1'] });
    for (const u of [M1, M2, MBR]) b.set(d.doc('users/' + u), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    const mgr = {}; for (const u of [M1, M2, MBR]) mgr[u] = { cv: ver, ca: 1, nm: 'גיטי', ad: 'f' };
    b.set(d.doc(`b/${A}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: false, pay: {}, mgr, agentUids: [M1, MBR] });
    b.set(d.doc(`b/${A}/ord/o1`), { at: at(1, 10), status: 'done', total: 120, cust: { name: 'משה', phone: '0501234567' } });
    b.set(d.doc(`b/${A}/ord/o2`), { at: at(1, 20), status: 'new', total: 80, cust: { name: 'דוד' } });
    b.set(d.doc(`b/${A}/ord/o3`), { at: at(3, 5), status: 'done', total: 300 });
    b.set(d.doc(`b/${A}/ord/o4`), { at: at(3, 6), status: 'cancel', total: 999 });
    b.set(d.doc(`b/${A}/ord/o5`), { at: Date.UTC(Y - 1, 11, 20, 9), status: 'done', total: 777 });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  srv = http.createServer((q, s) => {
    let raw = ''; q.on('data', (c) => { raw += c; });
    q.on('end', () => {
      s.writeHead(200, { 'Content-Type': 'application/json' });
      if (q.method === 'GET') return s.end(JSON.stringify({ models: GM.MODELS }));
      let body = {}; try { body = JSON.parse(raw); } catch (e) { /* */ }
      reqs.push({ url: q.url, body });
      s.end(JSON.stringify(GM.rawAnswer('sec', body)));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.GEMINI_API_BASE = 'http://127.0.0.1:' + srv.address().port;
  require('../functions/index.js');
  SECF = require('../functions/secretary.js');
});
after(async () => { await new Promise((ok) => srv.close(ok)); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('queryData בשיחה (שלב 2)', () => {
  beforeEach(() => seed());
  it('"כמה הזמנות היו בכל חודש השנה ומה הממוצע" – קריאה אחת ל-queryData, מספרים עם [n] ובלי "(לא אומת)"', async () => {
    let got = null;
    model([
      { calls: [{ name: 'queryData', args: { dataset: 'orders', filters: [{ field: 'month', op: '>=', value: Y + '-01' }, { field: 'status', op: '!=', value: 'cancel' }], groupBy: 'month', metrics: [{ op: 'count' }, { op: 'sum', field: 'total' }] } }] },
      (b) => { got = resp(b, 'queryData'); const g = got.groups; return { text: 'בינואר היו ' + g[0].count + ' הזמנות בסך ' + g[0].sum_total + ' ₪, בפברואר ' + g[1].count + ', ובמרץ ' + g[2].count + ' בסך ' + g[2].sum_total + ' ₪. הממוצע: ' + got.acrossGroups.count.avg + ' הזמנות לחודש, ' + got.acrossGroups.sum_total.avg + ' ₪ לחודש.' }; },
    ]);
    const r = await chat(M1, 'כמה הזמנות היו בכל חודש השנה ומה הממוצע');
    assert.deepEqual(r.tools, ['queryData']);
    assert.deepEqual(got.groups.map((g) => [g.month, g.count, g.sum_total]), [[Y + '-01', 2, 200], [Y + '-02', 0, 0], [Y + '-03', 1, 300]]);
    assert.equal(got.acrossGroups.count.avg, 1); assert.equal(got.acrossGroups.sum_total.avg, 166.67);
    assert.doesNotMatch(JSON.stringify(got), /0501234567|phone/);
    assert.doesNotMatch(r.reply, /לא אומת/, r.reply);
    assert.match(r.reply, /200 \[1\] ₪/); assert.match(r.reply, /166\.67 \[1\] ₪/);
    assert.deepEqual(r.unverified, []);
    assert.match(r.src[0].l, /ניתוח נתונים – הזמנות לקוחות · נתוני הענן/);
    // ההצהרה שנשלחה: queryData + calc, ורק המקורות המותרים (אין payroll – מתג השכר כבוי; אין shifts – תוספת המשימות כבויה)
    const d0 = declsIn(reqs[0].body);
    const q = d0.find((x) => x.name === 'queryData');
    assert.ok(q && d0.some((x) => x.name === 'calc'));
    assert.ok(!q.parameters.properties.dataset.enum.includes('payroll')); assert.ok(!q.parameters.properties.dataset.enum.includes('shifts'));
    assert.ok(q.parameters.properties.dataset.enum.includes('orders'));
    assert.match(reqs[0].body.systemInstruction.parts[0].text, /רק דרך calc או queryData/);
  });
  it('calc: התוצאה מאומתת עם מקור "חישוב"', async () => {
    model([{ calls: [{ name: 'calc', args: { expr: '(300-200)/200*100' } }] }, (b) => ({ text: 'העלייה היא ' + resp(b, 'calc').result + '%.' })]);
    const r = await chat(M1, 'בכמה אחוז עלו ההזמנות?');
    assert.deepEqual(r.tools, ['calc']); assert.match(r.reply, /50% \[1\]/); assert.deepEqual(r.unverified, []);
  });
  it('דגל כבוי (M2): הכלים לא מוצעים, ההנחיה בלי כלל 2 החדש; בקשה של המודל ל-queryData נדחית', async () => {
    model([{ calls: [{ name: 'queryData', args: { dataset: 'orders' } }] }, { text: 'אין לי גישה.' }]);
    const r = await chat(M2, 'כמה הזמנות היו?');
    assert.ok(!r.offered.includes('queryData') && !r.offered.includes('calc'));
    assert.deepEqual(r.denied, ['queryData']); assert.deepEqual(r.tools, []);
    const d0 = declsIn(reqs[0].body).map((x) => x.name);
    assert.ok(!d0.includes('queryData') && !d0.includes('calc'));
    assert.doesNotMatch(reqs[0].body.systemInstruction.parts[0].text, /calc או queryData/);
  });
  it('מנהל עם הגבלת סניפים (דגל דלוק): רק calc; queryData נדחה גם אם המודל ביקש', async () => {
    model([{ calls: [{ name: 'queryData', args: { dataset: 'orders' } }] }, { text: 'אין לי גישה לנתונים האלה.' }]);
    const r = await chat(MBR, 'כמה הזמנות היו?');
    assert.ok(r.offered.includes('calc') && !r.offered.includes('queryData'));
    assert.deepEqual(r.denied, ['queryData']);
  });
});
