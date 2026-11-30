'use strict';
// "תטפלי בזה" שלב 1 (29.11.2026): functions/ar.js – docDirect (חשבונית מס / חשבונית מס קבלה בלי הזמנה) ו-rcCore (הלב של arReceipt).
// פנימי בלבד – אין callable. רץ בתוך התהליך מול אמולטור Firestore (כמו sec-ord-create.test.js). אין שליחה אמיתית (מייל – בלי סודות באמולטור).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

const A = 'biz-ardir';
const MGR = 'ad_mgr', E1 = 'ad_e1';
const WS = 'cWS', PR = 'cPR', MV = 'cMV';
let env, T, AR, PDF, n = 0;
const rid = () => 'dreq' + Date.now().toString(36) + (n++) + 'xx';
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
const W = (uid, role) => ({ uid, role: role || 'manager', bizId: A, mine: null });
const inBiz = async (fn) => { const b = await T.loadBiz(A); return T.runInBiz({ bizId: A, prefix: T.bizPrefix(b), biz: b }, () => fn()); };
const dd = (o, w) => inBiz(() => AR.docDirect(w || W(MGR), o));
const rc = (o, w, x) => inBiz(() => AR.rcCore(w || W(MGR), o, x));
async function fails(p, reason) {
  let err = null;
  try { await p; } catch (e) { err = e; }
  assert.ok(err, 'הייתה אמורה להיות שגיאה (' + reason + ')');
  assert.equal(err.details && err.details.reason, reason, String(err && err.message));
}
const base = (extra) => Object.assign({ reqId: rid(), cust: PR, t: 'ir', vm: 'inc', lines: [{ n: 'תשלום עבור הזמנה', q: 1, p: 1170 }], pay: { method: 'transfer' } }, extra || {});

async function seed(cfg, off) {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('b/' + A), { name: 'עסק בדיקה', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { orders: true, secretary: true } });
    b.set(d.doc(`b/${A}/ordcfg/main`), { vat: 18 });
    b.set(d.doc(`b/${A}/cust/${WS}`), { name: 'מסעדת הים', bn: 'מסעדת הים בע"מ', vat: '515555555', phone: '0541111111', mail: 'ws@x.invalid', wholesale: true, terms: { b: 'eom', d: 30 }, at: 1, upd: 1, x: {} });
    b.set(d.doc(`b/${A}/cust/${PR}`), { name: 'דנה', phone: '0542222222', mail: 'dana@x.invalid', at: 1, upd: 1, x: {} });
    b.set(d.doc(`b/${A}/cust/${MV}`), { name: 'הועבר', phone: '0543333333', mv: 't123', at: 1, upd: 1, x: {} });
    if (cfg !== false) b.set(d.doc(`b/${A}/arcfg/main`), Object.assign({ on: true, name: 'עסק בדיקה', bn: '512345678', mail: 'biz@x.invalid' }, cfg || {}));
    if (off) b.set(d.doc(`b/${A}/arcfg/off`), off);
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js'); // initializeApp
  T = require('../functions/lib/tenant');
  AR = require('../functions/ar.js')._core;
  PDF = require('../functions/lib/ar-pdf');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('docDirect – מסמך בלי הזמנה', () => {
  it('אין export חדש: docDirect ו-rcCore רק ב-_core (לא enumerable)', () => {
    const m = require('../functions/ar.js');
    assert.ok(!Object.keys(m).includes('docDirect') && !Object.keys(m).includes('rcCore') && !Object.keys(m).includes('_core'));
    assert.equal(typeof AR.docDirect, 'function');
    assert.equal(typeof AR.rcCore, 'function');
  });

  it('ir: חשבונית מס קבלה ללקוח בלי הזמנה, טיוטה בסדרה D, gross = סכום ה-PDF, תשלום ו-sec נשמרים, open=0', async () => {
    const r = await dd(base({ sec: { in: 'm123abc' }, note: 'לפי מייל הלקוח' }));
    assert.equal(r.t, 'ir'); assert.equal(r.no, 1); assert.equal(r.draft, true); assert.equal(r.id, 'irD1');
    assert.equal(r.gross, 117000);
    const d = await get(`b/${A}/ardoc/irD1`);
    assert.equal(d.cust, PR); assert.equal(d.ser, 'D'); assert.equal(d.open, 0); assert.equal(d.st, 'paid');
    assert.deepEqual(d.ord, []);
    assert.deepEqual(d.pay, { m: 'transfer' });
    assert.deepEqual(d.sec, { in: 'm123abc' });
    assert.equal(d.note, 'לפי מייל הלקוח');
    assert.ok(d.req, 'req נשמר');
    const k = PDF.calc({ lines: d.lines, vm: d.vm, rate: d.rate });
    assert.equal(k.gross, d.gross);
    assert.equal(d.vat, Math.round(117000 - 117000 / 1.18));
    assert.equal(d.net + d.vat, d.gross);
    // docRender לא נכשל על sum-mismatch (אותו חישוב כמו בקובץ)
    const buf = await inBiz(() => AR.docRender(T.tdb(), W(MGR), Object.assign({ id: 'irD1' }, d), { name: 'x' }));
    assert.ok(Buffer.isBuffer(buf) && buf.length > 1000);
    // יתרת הלקוח לא משתנה ב-ir
    const c = await get(`b/${A}/cust/${PR}`);
    assert.equal((c.ar && c.ar.bal) || 0, 0);
  });

  it('inv: חשבונית מס, מועד תשלום ותנאים מהכרטיס, יתרה עולה; מספור רציף 1,2,3 בכל סדרה; vm=ex מוסיף מע"מ', async () => {
    const a = await dd(base({ cust: WS, t: 'inv', pay: undefined, vm: 'ex', lines: [{ n: 'שירות', q: 2, p: 100 }, { n: 'משלוח', q: 1, p: 25.5 }] }));
    assert.equal(a.t, 'inv'); assert.equal(a.id, 'invD1');
    assert.equal(a.gross, Math.round(22550 * 1.18));
    const d = await get(`b/${A}/ardoc/invD1`);
    assert.equal(d.terms, 'שוטף+30'); assert.ok(d.due);
    assert.equal(d.open, d.gross); assert.equal(d.st, 'open');
    assert.equal(PDF.calc({ lines: d.lines, vm: d.vm, rate: d.rate }).gross, d.gross);
    assert.equal((await get(`b/${A}/cust/${WS}`)).ar.bal, d.gross);
    const b2 = await dd(base({ cust: WS, t: 'inv', pay: undefined }));
    const c3 = await dd(base());
    const c4 = await dd(base());
    assert.deepEqual([b2.no, c3.no, c4.no], [2, 1, 2]);
    assert.equal((await get(`b/${A}/arcfg/seq_invD`)).n, 2);
    assert.equal((await get(`b/${A}/arcfg/seq_irD`)).n, 2);
  });

  it('רשמי (arcfg/off.on): סדרה O מ-start, draft=false', async () => {
    await seed(undefined, { on: true, start: { ir: 50 } });
    const r = await dd(base());
    assert.equal(r.id, 'irO50'); assert.equal(r.draft, false);
    const r2 = await dd(base());
    assert.equal(r2.no, 51);
  });

  it('אותו reqId פעמיים (גם במקביל) → אותו מסמך, dup, בלי מספר חדש ובלי שליחה שנייה', async () => {
    await prep((d) => d.doc(`b/${A}/cust/${PR}`).set({ snd: { ch: 'mail', inv: true } }, { merge: true }));
    const o = base();
    const r1 = await dd(o);
    const sent1 = ((await get(`b/${A}/ardoc/${r1.id}`)).sent || []).length;
    const r2 = await dd(o);
    assert.equal(r2.dup, true); assert.equal(r2.id, r1.id); assert.equal(r2.no, r1.no);
    assert.equal(r2.sent, undefined);
    assert.equal(((await get(`b/${A}/ardoc/${r1.id}`)).sent || []).length, sent1);
    const o2 = base();
    const rs = await Promise.all([1, 2, 3, 4].map(() => dd(o2)));
    assert.equal(new Set(rs.map((x) => x.id)).size, 1);
    assert.equal((await coll(`b/${A}/ardoc`)).length, 2);
    assert.equal((await get(`b/${A}/arcfg/seq_irD`)).n, 2);
    // אותו reqId ללקוח אחר / לפעולה אחרת – נדחה
    await fails(dd(Object.assign({}, o, { cust: WS })), 'bad-req');
    await fails(rc({ reqId: o.reqId, cust: PR, amt: 10, method: 'cash' }), 'bad-req');
  });

  it('inv מתקזז עם זכות פתוחה (קבלה קודמת עם עודף)', async () => {
    const k = await rc({ reqId: rid(), cust: PR, amt: 100, method: 'cash' });
    assert.equal(k.left, 10000);
    const r = await dd(base({ t: 'inv', pay: undefined, lines: [{ n: 'מוצר', q: 1, p: 250 }] }));
    assert.equal(r.left, 25000 - 10000);
    const inv = await get(`b/${A}/ardoc/${r.id}`);
    assert.equal(inv.open, 15000); assert.equal(inv.st, 'part');
    assert.equal((await get(`b/${A}/ardoc/${k.id}`)).open, 0);
    const al = await coll(`b/${A}/aralloc`);
    assert.equal(al.length, 1); assert.equal(al[0].amt, 10000); assert.equal(al[0].inv, r.id);
    const c = (await get(`b/${A}/cust/${PR}`)).ar;
    assert.equal(c.bal, 15000); assert.equal(c.open, 15000); assert.equal(c.cr, 0);
  });

  it('מספר הקצאה: לקוח עסקי מעל הסף → need-alloc; עם alloc נשמר; skipAlloc → alq; לקוח פרטי – לא נדרש', async () => {
    await seed(undefined, { amin: 5000 });
    const big = { cust: WS, lines: [{ n: 'סחורה', q: 1, p: 11800 }] };
    await fails(dd(base(big)), 'need-alloc');
    const a = await dd(base(Object.assign({ alloc: '123456789' }, big)));
    assert.equal((await get(`b/${A}/ardoc/${a.id}`)).alloc, '123456789');
    const s = await dd(base(Object.assign({ skipAlloc: true }, big)));
    assert.equal((await get(`b/${A}/ardoc/${s.id}`)).alq, true);
    const p = await dd(base({ lines: [{ n: 'סחורה', q: 1, p: 11800 }] }));
    assert.equal((await get(`b/${A}/ardoc/${p.id}`)).alq, undefined);
    const small = await dd(base({ cust: WS, lines: [{ n: 'סחורה', q: 1, p: 100 }] }));
    assert.ok(small.id);
  });

  it('נדחים: מסמכים כבויים, לקוח חסר / הועבר, סכום 0 / שלילי / 3 ספרות, שורות לא תקינות, סוג/vm/תשלום לא תקינים, עובד', async () => {
    await fails(dd(base({ cust: 'nope' })), 'no-cust');
    await fails(dd(base({ cust: MV })), 'no-cust');
    for (const p of [0, -5, 10.123, '10', NaN, 2e6]) await fails(dd(base({ lines: [{ n: 'x', q: 1, p }] })), 'bad-amt');
    for (const q of [0, -1, 1.0005, '1']) await fails(dd(base({ lines: [{ n: 'x', q, p: 10 }] })), 'bad-lines');
    await fails(dd(base({ lines: [] })), 'bad-lines');
    await fails(dd(base({ lines: Array.from({ length: 21 }, () => ({ n: 'x', q: 1, p: 1 })) })), 'bad-lines');
    await fails(dd(base({ lines: [{ n: '', q: 1, p: 1 }] })), 'bad-lines');
    await fails(dd(base({ lines: [{ n: 'x'.repeat(81), q: 1, p: 1 }] })), 'bad-lines');
    await fails(dd(base({ lines: [{ n: 'חשבון 12345678', q: 1, p: 1 }] })), 'bad-lines');
    await fails(dd(base({ lines: [{ n: 'x', q: 1, p: 1, pid: 'a' }] })), 'bad-field');
    await fails(dd(base({ lines: [{ n: 'x', q: 100000, p: 999999 }] })), 'bad-amt'); // סה"כ מעל ₪1,000,000
    await fails(dd(base({ t: 'rc' })), 'bad-type');
    await fails(dd(base({ t: 'cr' })), 'bad-type');
    await fails(dd(base({ vm: undefined })), 'bad-vm');
    await fails(dd(base({ pay: undefined })), 'bad-method');
    await fails(dd(base({ pay: { method: 'bitcoin' } })), 'bad-method');
    await fails(dd(base({ t: 'inv' })), 'bad-method'); // inv עם תשלום
    await fails(dd(base({ alloc: 'abc' })), 'bad-alloc');
    await fails(dd(base({ sec: { in: 'a/b' } })), 'bad-field');
    await fails(dd(base({ sec: { in: 'a', x: 1 } })), 'bad-field');
    await fails(dd(base({ ord: 'o1' })), 'bad-field');
    await fails(dd(base({ reqId: 'short' })), 'bad-req');
    await fails(dd(base(), W(E1, 'employee')), 'manager-only');
    assert.equal((await coll(`b/${A}/ardoc`)).length, 0);
    await seed({ on: false });
    await fails(dd(base()), 'ar-off');
    await seed(false);
    await fails(dd(base()), 'ar-off');
    assert.equal((await coll(`b/${A}/ardoc`)).length, 0);
  });
});

describe('rcCore – הלב של arReceipt (אותה התנהגות)', () => {
  it('קבלה מכרטיס לקוח: הקצאה לחשבונית פתוחה, אותו פלט; sec רק מפרמטר פנימי, לא מהקלט', async () => {
    const inv = await dd(base({ t: 'inv', pay: undefined, lines: [{ n: 'מוצר', q: 1, p: 100 }] }));
    await fails(rc({ reqId: rid(), cust: PR, amt: 100, method: 'transfer', sec: { in: 'm1' } }), 'bad-field');
    const r = await rc({ reqId: rid(), cust: PR, amt: 100, method: 'transfer', conf: 'A1' }, undefined, { sec: { in: 'm1', rule: 'r1' } });
    assert.deepEqual(Object.keys(r).filter((k) => k !== 'sent').sort(), ['alloc', 'bal', 'draft', 'gross', 'id', 'left', 'no'].sort());
    assert.equal(r.gross, 10000); assert.equal(r.left, 0);
    assert.deepEqual(r.alloc, [{ inv: inv.id, amt: 10000 }]);
    const d = await get(`b/${A}/ardoc/${r.id}`);
    assert.deepEqual(d.sec, { in: 'm1', rule: 'r1' });
    assert.deepEqual(d.pay, { m: 'transfer', conf: 'A1' });
    assert.equal((await get(`b/${A}/ardoc/${inv.id}`)).st, 'paid');
    // בלי o – אין שדה sec (כמו arReceipt היום)
    const r2 = await rc({ reqId: rid(), cust: PR, amt: 5, method: 'cash' });
    assert.equal((await get(`b/${A}/ardoc/${r2.id}`)).sec, undefined);
    // עובד בלי אסמכתא – נדחה כמו קודם
    await fails(rc({ reqId: rid(), cust: PR, amt: 5, method: 'cash' }, W(E1, 'employee')), 'need-proof');
  });
});
