'use strict';
// עריכת מסמך מיובא בודד (16.12.2026, "חובות מכספית" בדוח החובות): arImpEdit ב-ar-import.js. מנהל בלבד.
// חלק 1 – פונקציות טהורות (editIn, amtPlan), בלי אמולטור. חלק 2 – בתוך התהליך (.run) מול אמולטור auth+firestore+storage (כמו hk-import.test.js),
// חלק מ-test:multibiz:2. כל הנתונים – נתוני דוגמה שנוצרו בבדיקה.
//   - סכום: חובה / זכות, לא פחות ממה שהוקצה; open ו-cust.ar (bal/open/cr) = חישוב מחדש מכל המסמכים וההקצאות; הכרטסת = cust.ar.bal.
//   - תאריך לתשלום, מספר מסמך, הערה; היסטוריה (מי, מתי, קודם / חדש) בלי למחוק ערכים.
//   - ביטול מסמך בודד: void, ההקצאות מבוטלות, הקבלה שסגרה אותו נפתחת מחדש, cust.ar מתעדכן.
//   - בלי עריכה / עריכה שנדחתה / בלי שינוי – שום מסמך, הקצאה או cust.ar לא משתנים. עובד / בלי כניסה / מסמך לא מיובא / מבוטל – נדחים.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const IMP = () => require('../functions/ar-import.js')._core;

describe('arImpEdit – פונקציות טהורות', () => {
  it('editIn: קלט תקין, שדות לא מוכרים, סכום / תאריך / מספר / הערה לא תקינים, ביטול עם שינויים', () => {
    const { editIn } = IMP();
    const bad = (o, r) => assert.throws(() => editIn(o), (e) => e.details && e.details.reason === r, JSON.stringify(o));
    assert.deepEqual(editIn({ id: 'x_ob_c1', amt: 12345 }), { id: 'x_ob_c1', del: false, amt: 12345 });
    assert.deepEqual(editIn({ id: 'x_inv_103_v2', due: '2027-02-28', no: ' 103א ', note: 'שורה‮  חדשה' }), { id: 'x_inv_103_v2', del: false, due: '2027-02-28', no: '103א', note: 'שורה חדשה' });
    assert.deepEqual(editIn({ id: 'x_ob_c1', del: true, reason: 'כפול' }), { id: 'x_ob_c1', del: true, why: 'כפול' });
    bad({ id: 'x_ob_c1', amt: 1, gross: 5 }, 'bad-field');
    bad({ id: 'invD1', amt: 1 }, 'bad-id');
    bad({ id: 'x_ob/../c1', amt: 1 }, 'bad-id');
    bad({ id: 'x_ob_c1' }, 'no-change');
    for (const a of [0, -5, 1.5, '100', 1000000001, NaN]) bad({ id: 'x_ob_c1', amt: a }, 'bad-amt');
    for (const d of ['2026-02-30', '30/12/2026', '1980-01-01', 20261230]) bad({ id: 'x_ob_c1', due: d }, 'bad-due');
    bad({ id: 'x_ob_c1', no: 'א'.repeat(31) }, 'bad-no');
    bad({ id: 'x_ob_c1', no: 103 }, 'bad-no');
    bad({ id: 'x_ob_c1', note: 'א'.repeat(201) }, 'bad-note');
    bad({ id: 'x_ob_c1', del: true, amt: 5 }, 'bad-del');
    bad({ id: 'x_ob_c1', del: 'yes' }, 'bad-del');
  });
  it('amtPlan: חובה / זכות, הפרש ל-cust.ar, סטטוס, ולא פחות ממה שהוקצה', () => {
    const { amtPlan } = IMP();
    // חובה 1000, שולם 300 (open 700)
    assert.deepEqual(amtPlan({ k: 'dr', gross: 1000, open: 700 }, 1500), { gross: 1500, open: 1200, st: 'part', dc: { bal: 500, open: 500, cr: 0 } });
    assert.deepEqual(amtPlan({ k: 'dr', gross: 1000, open: 700 }, 300), { gross: 300, open: 0, st: 'paid', dc: { bal: -700, open: -700, cr: 0 } });
    assert.deepEqual(amtPlan({ k: 'dr', gross: 1000, open: 1000 }, 400), { gross: 400, open: 400, st: 'open', dc: { bal: -600, open: -600, cr: 0 } });
    assert.deepEqual(amtPlan({ k: 'dr', gross: 1000, open: 700 }, 299), { why: 'below-used', used: 300 });
    // זכות 500, הוקצו 200 (open 300)
    assert.deepEqual(amtPlan({ k: 'cr', gross: 500, open: 300 }, 800), { gross: 800, open: 600, st: 'ok', dc: { bal: -300, open: 0, cr: 300 } });
    assert.deepEqual(amtPlan({ k: 'cr', gross: 500, open: 300 }, 200), { gross: 200, open: 0, st: 'ok', dc: { bal: 300, open: 0, cr: -300 } });
    assert.deepEqual(amtPlan({ k: 'cr', gross: 500, open: 300 }, 199), { why: 'below-used', used: 200 });
    assert.equal(amtPlan({ k: 'dr', gross: 100, open: 200 }, 300).why, 'bad-doc');
  });
});

// ---------- מול האמולטור ----------
const H = (() => { try { return require('./helpers'); } catch (e) { return null; } })();
const EMU = !!process.env.FIRESTORE_EMULATOR_HOST;
const A = 'biz-xed', B2 = 'biz-xed2';
const MGR = 'xe_mgr', E1 = 'xe_e1', MB = 'xe_mb';
const C1 = 'p0541230001', C2 = 'p0541230002';
let FX, adm, env;
async function call(name, uid, data) {
  try { return { status: 'OK', result: await FX[name].run({ auth: uid ? { uid, token: { uid } } : null, data: data || {}, rawRequest: { headers: {} } }) }; } catch (e) {
    return { status: (e && e.code) || 'ERR', reason: e && e.details && e.details.reason, text: String(e && e.message).slice(0, 300) };
  }
}
const ok = async (name, uid, data) => { const r = await call(name, uid, data); assert.equal(r.status, 'OK', name + ': ' + r.text); return r.result; };
const get = async (p, biz) => { const s = await adm().doc(`b/${biz || A}/${p}`).get(); return s.exists ? s.data() : null; };
const all = async (c, biz) => (await adm().collection(`b/${biz || A}/${c}`).get()).docs.map((s) => Object.assign({ id: s.id }, s.data()));
// תמונת מצב של כל מה שהעריכה יכולה לגעת בו
const state = async (biz) => JSON.stringify({ d: await all('ardoc', biz), a: (await all('aralloc', biz)).map((x) => Object.assign({}, x, { id: '' })).sort((x, y) => (x.rc + x.inv).localeCompare(y.rc + y.inv)), c: (await all('cust', biz)).map((x) => [x.id, x.ar || null]) });
// יתרה מחושבת מחדש מכל המסמכים = cust.ar (כמו ar-import.test.js / hk-import.test.js), והכרטסת = cust.ar.bal
async function balanced(cid) {
  const docs = (await all('ardoc')).filter((x) => x.cust === cid);
  const al = (await all('aralloc')).filter((a) => !a.void);
  let bal = 0, open = 0, cr = 0;
  for (const x of docs) {
    const dr = x.t === 'inv' || (['ob', 'old'].includes(x.t) && x.k === 'dr');
    const crd = x.t === 'rc' || x.t === 'cr' || (['ob', 'old'].includes(x.t) && x.k === 'cr');
    for (const k of ['gross', 'open']) assert.ok(Number.isInteger(x[k]), k + ' שלם ' + x.id);
    if (x.void) { assert.equal(x.open, 0); assert.equal(x.st, 'void'); continue; }
    if (dr) { bal += x.gross; open += x.open; assert.equal(x.gross - al.filter((a) => a.inv === x.id).reduce((s, a) => s + a.amt, 0), x.open, 'חובה ' + x.id); }
    if (crd) { bal -= x.gross; cr += x.open; assert.equal(x.gross - al.filter((a) => a.rc === x.id).reduce((s, a) => s + a.amt, 0), x.open, 'זכות ' + x.id); }
  }
  const c = await get('cust/' + cid);
  const a = (c && c.ar) || { bal: 0, open: 0, cr: 0 };
  assert.deepEqual({ bal: a.bal, open: a.open, cr: a.cr }, { bal, open, cr }, 'cust.ar = חישוב מחדש ' + cid);
  assert.equal(require('../functions/lib/ar-calc').ledger(docs).bal, a.bal, 'כרטסת ' + cid);
  return a;
}

describe('arImpEdit – מול האמולטור', { skip: EMU ? false : 'אין אמולטור Firestore (FIRESTORE_EMULATOR_HOST)' }, () => {
  before(async () => {
    env = await H.getEnv();
    process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || H.PROJECT_ID;
    FX = require('../functions/index.js');
    adm = () => require(require.resolve('firebase-admin/firestore', { paths: [path.join(H.ROOT, 'functions')] })).getFirestore();
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (c) => {
      const d = c.firestore(), b = d.batch();
      for (const [bz, m] of [[A, MGR], [B2, MB]]) {
        b.set(d.doc('b/' + bz), { name: 'עסק ' + bz, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { orders: true }, org: { v: 1, branches: [], banks: [], cards: [] } });
        b.set(d.doc(`b/${bz}/admins/${m}`), { email: m + '@x.invalid' });
        b.set(d.doc(`b/${bz}/staff/${m}`), { name: m, role: 'manager', active: true });
        b.set(d.doc('users/' + m), { bizId: bz, role: 'admin', active: true, bizStatus: 'active', email: m + '@x.invalid', createdAt: 1 });
        b.set(d.doc(`b/${bz}/ordcfg/main`), { vat: 18 });
        b.set(d.doc(`b/${bz}/arcfg/main`), { on: true, name: 'עסק' });
      }
      b.set(d.doc(`b/${A}/staff/${E1}`), { name: E1, role: 'employee', active: true });
      b.set(d.doc('users/' + E1), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email: E1 + '@x.invalid', createdAt: 1 });
      b.set(d.doc(`b/${A}/cust/${C1}`), { name: 'לקוח א', phone: '0541230001', terms: { b: 'eom', d: 30 }, at: 1, upd: 1, x: {} });
      b.set(d.doc(`b/${A}/cust/${C2}`), { name: 'לקוח ב', phone: '0541230002', at: 1, upd: 1, x: {} });
      // חשבונית של האפליקציה (לא מיובאת) – לא ניתנת לעריכה כאן
      b.set(d.doc(`b/${A}/ardoc/invD1`), { t: 'inv', ser: 'D', no: 1, d: '2026-11-01', due: '2026-11-30', cust: C2, gross: 5000, net: 4237, vat: 763, open: 5000, st: 'open', lines: [], at: 1, upd: 1 });
      b.set(d.doc(`b/${A}/cust/${C2}`), { name: 'לקוח ב', phone: '0541230002', at: 1, upd: 1, x: {}, ar: { bal: 5000, open: 5000, cr: 0, at: 1 } });
      await b.commit();
    });
    // ייבוא דרך arImp הקיים: יתרת פתיחה 1,000 ₪ + חשבונית ישנה 200 ₪ ללקוח א; קבלה ישנה 300 ₪ (סוגרת חלק מהחוב הוותיק); יתרה ללקוח ב
    await ok('arImp', MGR, { batch: 'bXED00001', kind: 'ob', rows: [{ phone: '0541230001', amt: '1000', d: '01/01/2026' }, { phone: '0541230002', amt: 70, d: '2026-01-01' }] });
    await ok('arImp', MGR, { batch: 'bXED00002', kind: 'inv', rows: [{ phone: '0541230001', no: '7001', amt: 200, d: '2026-02-01' }] });
    await ok('arImp', MGR, { batch: 'bXED00003', kind: 'rc', rows: [{ phone: '0541230001', no: '9001', amt: 300, d: '2026-03-01' }] });
  });
  after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

  it('נקודת פתיחה: הייבוא מאוזן, הקבלה הוקצתה לחוב הוותיק', async () => {
    const ob = await get('ardoc/x_ob_' + C1), rc = await get('ardoc/x_rc_9001');
    assert.equal(ob.gross, 100000); assert.equal(ob.open, 70000); assert.equal(ob.st, 'part'); assert.equal(rc.open, 0);
    assert.deepEqual(await balanced(C1), { bal: 90000, open: 90000, cr: 0, at: (await get('cust/' + C1)).ar.at });
    await balanced(C2);
  });

  it('הרשאות וקלט: בלי כניסה, עובד, מסמך לא מיובא, לא קיים, סכום מתחת למה ששולם – נדחים, ושום דבר לא משתנה', async () => {
    const s0 = await state(), s2 = await state(B2);
    assert.notEqual((await call('arImpEdit', null, { id: 'x_ob_' + C1, amt: 5 })).status, 'OK');
    assert.equal((await call('arImpEdit', E1, { id: 'x_ob_' + C1, amt: 5 })).reason, 'manager-only');
    assert.equal((await call('arImpEdit', MGR, { id: 'x_invD1', amt: 5 })).reason, 'no-doc');
    assert.equal((await call('arImpEdit', MGR, { id: 'invD1', amt: 5 })).reason, 'bad-id');
    assert.equal((await call('arImpEdit', MGR, { id: 'x_ob_' + C1, amt: 29999 })).reason, 'below-used'); // שולם 300 ₪
    assert.equal((await call('arImpEdit', MGR, { id: 'x_rc_9001', due: '2027-01-01' })).reason, 'bad-due'); // תאריך לתשלום – רק בחוב
    assert.equal((await call('arImpEdit', MGR, { id: 'x_inv_7001', no: '' })).reason, 'no-no'); // מסמך ישן – חובה מספר
    assert.equal((await call('arImpEdit', MB, { id: 'x_ob_' + C1, amt: 5 })).reason, 'no-doc'); // מנהל של עסק אחר – לא רואה
    const r = await ok('arImpEdit', MGR, { id: 'x_ob_' + C1, amt: 100000, note: 'מסמך מיובא' }); // אותם ערכים – בלי כתיבה
    assert.equal(r.same, true);
    assert.equal(await state(), s0, 'בלי עריכה בפועל – שום מסמך, הקצאה או cust.ar לא השתנו');
    assert.equal(await state(B2), s2);
  });

  it('סכום חוב: הגדלה והקטנה – open, st ו-cust.ar מתעדכנים; היסטוריה עם הערך הקודם', async () => {
    const id = 'x_ob_' + C1, c2 = JSON.stringify(await get('cust/' + C2));
    await ok('arImpEdit', MGR, { id, amt: 150000 });
    let x = await get('ardoc/' + id);
    assert.deepEqual([x.gross, x.net, x.open, x.st], [150000, 150000, 120000, 'part']);
    assert.equal(x.hist.length, 1);
    assert.equal(x.hist[0].by, MGR); assert.equal(x.hist[0].op, 'edit'); assert.ok(x.hist[0].at > 0);
    assert.deepEqual(x.hist[0].ch, { gross: [100000, 150000], open: [70000, 120000] });
    let a = await balanced(C1);
    assert.deepEqual([a.bal, a.open, a.cr], [140000, 140000, 0]);
    // הקטנה בדיוק עד מה ששולם → שולם
    await ok('arImpEdit', MGR, { id, amt: 30000 });
    x = await get('ardoc/' + id);
    assert.deepEqual([x.gross, x.open, x.st], [30000, 0, 'paid']);
    assert.deepEqual(x.hist[1].ch, { gross: [150000, 30000], open: [120000, 0], st: ['part', 'paid'] });
    assert.equal(x.hist.length, 2, 'ההיסטוריה הקודמת נשמרה');
    a = await balanced(C1);
    assert.deepEqual([a.bal, a.open, a.cr], [20000, 20000, 0]);
    await ok('arImpEdit', MGR, { id, amt: 100000 }); // חזרה ל-1,000 ₪
    assert.equal(JSON.stringify(await get('cust/' + C2)), c2, 'לקוח אחר לא השתנה');
    await balanced(C1);
  });

  it('סכום זכות: הגדלת קבלה מיובאת – הזכות שלא הוקצתה גדלה; הקטנה – לא פחות ממה שהוקצה', async () => {
    await ok('arImpEdit', MGR, { id: 'x_rc_9001', amt: 45000 });
    const x = await get('ardoc/x_rc_9001');
    assert.deepEqual([x.gross, x.open, x.st], [45000, 15000, 'ok']);
    let a = await balanced(C1);
    assert.deepEqual([a.bal, a.open, a.cr], [75000, 90000, 15000]);
    assert.equal((await call('arImpEdit', MGR, { id: 'x_rc_9001', amt: 29999 })).reason, 'below-used');
    await ok('arImpEdit', MGR, { id: 'x_rc_9001', amt: 30000 });
    a = await balanced(C1);
    assert.deepEqual([a.bal, a.open, a.cr], [90000, 90000, 0]);
  });

  it('תאריך לתשלום, מספר מסמך והערה – בלי שינוי ביתרה; כל שינוי בהיסטוריה', async () => {
    const id = 'x_inv_7001', c0 = (await get('cust/' + C1)).ar, x0 = await get('ardoc/' + id);
    assert.ok(x0.due && x0.dueT === 1, 'נקבע לפי תנאי התשלום בייבוא');
    await ok('arImpEdit', MGR, { id, due: '2027-01-15', no: '7001-א', note: 'הוסכם בטלפון' });
    const x = await get('ardoc/' + id);
    assert.deepEqual([x.due, x.dueT, x.ext, x.no, x.note, x.gross, x.open], ['2027-01-15', 0, '7001-א', '7001-א', 'הוסכם בטלפון', 20000, 20000]);
    assert.deepEqual(x.hist[0].ch, { due: [x0.due, '2027-01-15'], no: ['7001', '7001-א'], note: ['מסמך מיובא', 'הוסכם בטלפון'] });
    const c1 = (await get('cust/' + C1)).ar;
    assert.deepEqual([c1.bal, c1.open, c1.cr], [c0.bal, c0.open, c0.cr]);
    // יתרת פתיחה – מספר ריק מותר
    await ok('arImpEdit', MGR, { id: 'x_ob_' + C1, no: 'פ-1' });
    await ok('arImpEdit', MGR, { id: 'x_ob_' + C1, no: '' });
    assert.equal((await get('ardoc/x_ob_' + C1)).ext, '');
    await balanced(C1);
  });

  it('ביטול חוב בודד: void, ההקצאה מבוטלת והקבלה נפתחת מחדש כזכות; שאר המסמכים והקבוצה לא נוגעים', async () => {
    const id = 'x_ob_' + C1, b0 = await get('arimp/bXED00001'), o2 = JSON.stringify(await get('ardoc/x_ob_' + C2));
    const r = await ok('arImpEdit', MGR, { id, del: true, reason: 'כפול' });
    assert.equal(r.void, true); assert.equal(r.allocs, 1);
    const x = await get('ardoc/' + id);
    assert.equal(x.st, 'void'); assert.equal(x.open, 0); assert.equal(x.gross, 100000, 'הסכום המקורי נשמר'); assert.equal(x.void.why, 'כפול'); assert.equal(x.void.by, MGR);
    assert.equal(x.hist[x.hist.length - 1].op, 'void');
    assert.equal((await get('ardoc/x_rc_9001')).open, 30000, 'הקבלה חזרה להיות זכות פתוחה');
    assert.ok((await all('aralloc')).filter((a) => a.inv === id).every((a) => a.void === true));
    const a = await balanced(C1);
    assert.deepEqual([a.bal, a.open, a.cr], [-10000, 20000, 30000]);
    assert.equal(JSON.stringify(await get('ardoc/x_ob_' + C2)), o2, 'מסמך של לקוח אחר באותה קבוצה לא השתנה');
    assert.deepEqual(await get('arimp/bXED00001'), b0, 'הקבוצה לא השתנתה');
    assert.equal((await call('arImpEdit', MGR, { id, amt: 5000 })).reason, 'doc-void');
    assert.equal((await call('arImpEdit', MGR, { id, del: true })).reason, 'doc-void');
    // ביטול הקבוצה כולה אחרי ביטול בודד – עדיין מאוזן
    let left = 1, k = 0; while (left > 0 && k++ < 5) left = (await ok('arImpVoid', MGR, { batch: 'bXED00001', reason: 'בדיקה' })).left;
    await balanced(C1); await balanced(C2);
  });

  // ---------- תיקון סבב 2 (תרחישי הבודק) ----------
  const imp = (batch, kind, rows, dry) => ok('arImp', MGR, Object.assign({ kind, rows }, dry ? { dry: true } : { batch }));
  it('סבב 2 / ליקוי 1: חוב שנמחק בודד – ייבוא חוזר = "כבר יובא ונמחק", בלי _v2; ביטול קבוצה – כמו קודם (_v2)', async () => {
    const row = [{ phone: '0541230001', no: '7001', amt: 200, d: '2026-02-01' }];
    await ok('arImpEdit', MGR, { id: 'x_inv_7001', del: true });
    assert.equal((await get('ardoc/x_inv_7001')).void.one, true);
    const pv = await imp(null, 'inv', row, true);
    assert.deepEqual([pv.add, pv.dup, pv.bad], [0, 1, 0]);
    assert.match(pv.rows[0].msg, /נמחק ידנית/);
    const r = await imp('bXED00004', 'inv', row);
    assert.deepEqual([r.add, r.dup], [0, 1]);
    assert.equal(await get('ardoc/x_inv_7001_v2'), null, 'לא נוצר חוב מחדש');
    // הקבוצה bXED00001 בוטלה כולה (arImpVoid) – ייבוא חוזר יוצר _v2 כמו קודם
    const r2 = await imp('bXED00005', 'ob', [{ phone: '0541230002', amt: 70, d: '2026-01-01' }]);
    assert.equal(r2.add, 1);
    assert.equal((await get('ardoc/x_ob_' + C2 + '_v2')).gross, 7000);
    await balanced(C1); await balanced(C2);
  });

  it('סבב 2 / ליקוי 2: שינוי מספר – חסום כשהמספר תפוס; כינוי – ייבוא עם המספר החדש או הישן = "כבר יובא", בלי חוב כפול', async () => {
    await imp('bXED00006', 'inv', [{ phone: '0541230002', no: '8001', amt: 200, d: '2026-04-01' }, { phone: '0541230002', no: '8003', amt: 100, d: '2026-04-02' }]);
    await ok('arImpEdit', MGR, { id: 'x_inv_8001', no: '8002' });
    const al = await get('arxal/x_inv_8002');
    assert.equal(al.to, 'x_inv_8001'); assert.equal(al.by, MGR); assert.equal(al.ot, 'inv');
    const pv = await imp(null, 'inv', [{ phone: '0541230002', no: '8002', amt: 200, d: '2026-04-01' }], true);
    assert.deepEqual([pv.add, pv.dup], [0, 1]);
    assert.match(pv.rows[0].msg, /נערך באפליקציה/);
    const r = await imp('bXED00007', 'inv', [{ phone: '0541230002', no: '8002', amt: 200, d: '2026-04-01' }, { phone: '0541230002', no: '8001', amt: 200, d: '2026-04-01' }]);
    assert.deepEqual([r.add, r.dup, r.bad], [0, 2, 0]);
    assert.equal(await get('ardoc/x_inv_8002'), null, 'לא נוצר חוב כפול');
    const s0 = await state();
    assert.equal((await call('arImpEdit', MGR, { id: 'x_inv_8003', no: '8002' })).reason, 'no-taken', 'כינוי של מסמך פעיל');
    assert.equal((await call('arImpEdit', MGR, { id: 'x_inv_8003', no: '8001' })).reason, 'no-taken', 'המזהה המקורי של מסמך פעיל');
    assert.equal(await state(), s0, 'עריכה שנדחתה – בלי שינוי');
    // arxal – שרת בלבד: גם מנהל לא קורא ולא כותב מהאפליקציה
    const { assertFails } = require('@firebase/rules-unit-testing');
    const mdb = env.authenticatedContext(MGR).firestore();
    await assertFails(mdb.doc(`b/${A}/arxal/x_inv_8002`).get());
    await assertFails(mdb.doc(`b/${A}/arxal/x_inv_9999`).set({ to: 'x_inv_8003' }));
    // מספר של מסמך מיובא מסוג אחר (קבלה) – מותר
    await ok('arImpEdit', MGR, { id: 'x_inv_8003', no: '9001' });
    await balanced(C2);
  });

  it('סבב 2 / הערות: ייבוא חוזר אחרי עריכת סכום = "כבר יובא ונערך"; due המקורי בהיסטוריה כשיש dueX; מספר מוצג זהה – בלי שינוי', async () => {
    await ok('arImpEdit', MGR, { id: 'x_inv_8003', amt: 15000 });
    const pv = await imp(null, 'inv', [{ phone: '0541230002', no: '8003', amt: 100, d: '2026-04-02' }], true);
    assert.deepEqual([pv.add, pv.dup, pv.bad], [0, 1, 0]);
    assert.match(pv.rows[0].msg, /נערך באפליקציה/);
    const d0 = await get('ardoc/x_inv_8003');
    await adm().doc(`b/${A}/ardoc/x_inv_8003`).update({ dueX: '2027-03-01' }); // מועד שמנהל שינה בעבר
    await ok('arImpEdit', MGR, { id: 'x_inv_8003', due: '2027-04-01' });
    const x = await get('ardoc/x_inv_8003');
    assert.deepEqual([x.due, x.dueX], ['2027-04-01', '2027-04-01']);
    assert.deepEqual(x.hist[x.hist.length - 1].ch, { dueX: ['2027-03-01', '2027-04-01'], due: [d0.due, '2027-04-01'] });
    await adm().doc(`b/${A}/ardoc/x_inv_8001`).update({ no: 'פנימי' }); // ext ≠ no
    const s0 = await state();
    assert.equal((await ok('arImpEdit', MGR, { id: 'x_inv_8001', no: '8002' })).same, true, 'המספר המוצג (ext) לא השתנה');
    assert.equal(await state(), s0);
    await balanced(C2);
  });
});
