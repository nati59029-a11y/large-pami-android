'use strict';
// שלב 8, תיקון סבב 1 (ליקוי 1, 3.12.2026): תשובת secChat של מנהל – זהה ל-main. מול אמולטור Firestore, Gemini דמה בלבד.
// שתי גרסאות של firebase/functions נטענות זו לצד זו: הענף, ו-main מתיקייה שבנתיב MAIN_FN (git archive origin/main firebase/functions,
// עם קישור ל-node_modules של הענף). בלי MAIN_FN – הבדיקה מדולגת (לא ב-CI; מריצים מקומית).
// לכל תרחיש (מתג "גיטי לעובדים" כבוי / דלוק; דגל agent כבוי / דלוק; תקרה יומית שנגמרה) – אותו seed, אותה תשובת מודל:
// משווים pct, saving, mode ו-reply, ואת מספר הקריאות למסד (DocumentReference.get / Query.get, לפי נתיב) בזמן התור.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GEMINI_API_BASE = 'http://127.0.0.1:' + (Number(process.env.GEMINI_MOCK_PORT) || 9799);
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';
process.env.SEC_SENS_KEY = Buffer.from('test-only-sec-sens-key-32-bytes!').toString('base64');

const path = require('node:path');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const GM = require('./gemini-mock');

const MAIN = process.env.MAIN_FN || '';
const A = 'biz-main';
const M1 = 'mn_m1';
let env, BR, MN, FS;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const req = (uid, data) => ({ auth: { uid, token: { email: uid + '@x.invalid' } }, data: data || {} });

async function seed(o) {
  await env.clearFirestore();
  GM.reset();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('b/' + A), { name: 'עסק', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { secretary: true, orders: true } });
    b.set(d.doc(`b/${A}/admins/${M1}`), { email: M1 + '@x.example' });
    b.set(d.doc('users/' + M1), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: M1 + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/sec_cfg/main`), Object.assign({ mode: 'all', mainUid: '', emp: false, pay: {}, mgr: { [M1]: { cv: o.cv, ca: 1, nm: 'גיטי', ad: 'f' } } }, o.agent ? { agentUids: [M1] } : {}, o.stf ? { stf: true } : {}));
    b.set(d.doc(`b/${A}/sec_cfg/cap`), { capCents: 1000 });
    if (o.dayFull) { const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }); b.set(d.doc(`b/${A}/sec_cfg/use`), { m: day.slice(0, 7), mc: 1000, d: day, dmc: 10 ** 9 }); }
    await b.commit();
  });
}
// מונה קריאות לפי נתיב (בלי מזהה המסמך האחרון של sec_chat – משתנה בין ריצות)
function counter() {
  const C = {};
  const key = (p) => p.replace(/^b\/[^/]+\//, '').replace(/\/m\/[^/]+$/, '/m/*');
  const dg = FS.DocumentReference.prototype.get, qg = FS.Query.prototype.get;
  FS.DocumentReference.prototype.get = function () { const k = 'doc:' + key(this.path); C[k] = (C[k] || 0) + 1; return dg.apply(this, arguments); };
  FS.Query.prototype.get = function () { const k = 'q:' + key((this._queryOptions && this._queryOptions.collectionId) || '?'); C[k] = (C[k] || 0) + 1; return qg.apply(this, arguments); };
  return { C, stop: () => { FS.DocumentReference.prototype.get = dg; FS.Query.prototype.get = qg; } };
}
async function turn(M, o) {
  await seed(Object.assign({ cv: M._core.CONSENT_VER }, o));
  GM.state.sec = () => ({ text: 'שלום, אפשר לעזור?' });
  const c = counter();
  let r;
  try { r = await M.secChat.run(req(M1, { text: 'מה שלומך?', aq: 1 })); } catch (e) { r = { err: e.details && e.details.reason }; } finally { c.stop(); }
  return { out: r.err ? { err: r.err } : { pct: r.pct, saving: r.saving, mode: r.mode, reply: r.reply }, reads: c.C };
}

describe('secChat של מנהל – כמו main (ליקוי 1)', { skip: !MAIN && 'MAIN_FN לא הוגדר' }, () => {
  before(async () => {
    env = await H.getEnv(); await GM.start();
    require('../functions/index.js');
    BR = require('../functions/secretary.js');
    MN = require(path.join(MAIN, 'secretary.js'));
    FS = require(require.resolve('@google-cloud/firestore', { paths: [path.join(__dirname, '../functions')] }));
  });
  after(async () => { await GM.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
  for (const [nm, o] of [
    ['דגל כבוי, מתג כבוי', {}],
    ['דגל כבוי, מתג דלוק', { stf: true }],
    ['דגל דלוק, מתג כבוי', { agent: true }],
    ['דגל דלוק, מתג דלוק', { agent: true, stf: true }],
    ['תקרה יומית נגמרה, מתג דלוק', { stf: true, dayFull: true }],
  ]) {
    it(nm + ': pct / saving / mode / reply ומספר הקריאות למסד – זהים ל-main', async () => {
      const m = await turn(MN, o);
      const b = await turn(BR, o);
      assert.deepEqual(b.out, m.out);
      // ההבדל היחיד המכוון: תיקון השכר (החלטה 27.2) – main קורא את sec_mirror/pay גם כשמתג השכר כבוי; הענף לא
      const noPay = (x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'doc:sec_mirror/pay'));
      assert.equal(b.reads['doc:sec_mirror/pay'], undefined, 'מתג השכר כבוי – בלי קריאה של מראת השכר');
      assert.deepEqual(noPay(b.reads), noPay(m.reads));
      assert.ok(Object.keys(m.reads).length > 0, 'המונה באמת סופר');
    });
  }
});
