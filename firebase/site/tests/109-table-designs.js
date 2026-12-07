'use strict';
// שלב 4.2א: עיצובי שולחן שמורים (table_designs) כפי שהעורך כותב אותם. הכללים כבר קיימים (שלב 1), ולכן כאן בודקים את המסמך האמיתי של העורך מולם.
// חלק 1 – יחידה: המרת עיצוב למסמך ובחזרה (זהה), קלט לא תקין, קישור שיתוף ותוקפו. חלק 2 – אמולטור: הכללים על המסמך הזה.
// כל בדיקת "נחסם" מוודאת קודם שהמסמך קיים ושהבעלים כן קורא אותו (כלל 12).
const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const SRC = path.join(H.ROOT, 'tests', 'fixtures', 'site-src');
let D; let L;
before(async () => {
  D = await import(pathToFileURL(path.join(SRC, 'editor-design.js')).href);
  L = await import(pathToFileURL(path.join(SRC, 'table-layout.js')).href);
});
const design = () => ({
  shape: 'het3', dims: { lengthCm: 420, widthCm: 80 }, seats: 24,
  placeSetting: { glassPosition: 'center', napkinPosition: 'left', napkinFold: 'fan' },
  items: [{ productId: 'p1', variantId: 'v1' }, { productId: 'p2', variantId: null }], staging: { drinks: true, rolls: false, salads: true },
  sourceInspirationId: 'insp_ok',
});

describe('4.2א – יחידה: מודל העיצוב', () => {
  it('עיצוב ← מסמך ← עיצוב: זהה בדיוק, והמסמך בלי מחיר ובלי שדות אסורים', () => {
    const d = D.parseDesign(design());
    const doc = D.toDesignDoc(d, 'c_a');
    assert.deepEqual(D.fromDesignDoc(doc), d);
    assert.equal(doc.ownerUid, 'c_a'); assert.equal(doc.guests, 24); assert.equal(doc.tableShape, 'het3');
    assert.ok(Object.keys(doc).every((k) => ['ownerUid', 'sourceInspirationId', 'items', 'layout', 'guests', 'placeSetting', 'staging', 'tableShape', 'dimensions'].includes(k)));
    assert.ok(!/price|cost|total/i.test(JSON.stringify(doc)));
  });
  it('קלט לא תקין נדחה בהודעה בעברית: צורה, מידה, מקומות, סידור מקום, מזהה מוצר, יותר מ-50 מוצרים, מקומות מעל הקיבולת', () => {
    const bad = (mut) => { const x = design(); mut(x); try { D.parseDesign(x); } catch (e) { return e.name === 'DesignError' && /[א-ת]/.test(e.message) ? 'נדחה' : 'שגיאה אחרת: ' + e; } return 'לא נדחה'; };
    assert.equal(D.parseDesign(design()).seats, 24, 'תנאי קיום: העיצוב התקין עובר');
    assert.equal(bad((x) => { x.shape = 'hexagon'; }), 'נדחה');
    assert.equal(bad((x) => { x.shape = 'toString'; }), 'נדחה');
    assert.equal(bad((x) => { x.dims.lengthCm = 5; }), 'נדחה');
    assert.equal(bad((x) => { x.dims.lengthCm = '420'; }), 'נדחה');
    assert.equal(bad((x) => { x.seats = 0; }), 'נדחה');
    assert.equal(bad((x) => { x.seats = 1.5; }), 'נדחה');
    assert.equal(bad((x) => { x.seats = 26; }), 'נדחה'); // קיבולת ח' 420 = 25
    assert.equal(bad((x) => { x.placeSetting.glassPosition = 'top'; }), 'נדחה');
    assert.equal(bad((x) => { x.items[0].productId = 'a/b'; }), 'נדחה');
    assert.equal(bad((x) => { x.items[0].productId = '<img src=x>'; }), 'נדחה');
    assert.equal(bad((x) => { x.items[0].variantId = 5; }), 'נדחה');
    assert.equal(bad((x) => { x.items = Array.from({ length: 51 }, (_, i) => ({ productId: 'p' + i })); }), 'נדחה');
    assert.equal(bad((x) => { x.sourceInspirationId = 'a/b'; }), 'נדחה');
    assert.equal(bad((x) => { x.dims = null; x.shape = 'rect'; x.seats = 4; }), 'לא נדחה', 'מידות חסרות מקבלות ברירת מחדל');
  });
  it('שדות זרים בעיצוב נזרקים (לא נכנסים למסמך)', () => {
    const x = design(); x.photoPath = 'customer_tables/x.jpg'; x.corners = [1, 2, 3, 4]; x.price = 5; x.dims.extra = 9;
    const doc = D.toDesignDoc(x, 'c_a');
    assert.ok(!('photoPath' in doc) && !('corners' in doc) && !('price' in doc) && !('extra' in doc.dimensions));
  });
  it('קישור שיתוף: חוזר זהה, תקף עד 30 יום, ופגום או זדוני נדחה', () => {
    const now = 1_800_000_000_000; const d = D.parseDesign(design());
    const code = D.encodeShare(d, now);
    const same = D.decodeShare(code, now + 29 * D.DAY_MS);
    assert.deepEqual(same.design, d); assert.equal(same.expired, false); assert.equal(same.expiresAt, now + 30 * D.DAY_MS);
    assert.equal(D.decodeShare(code, now + 30 * D.DAY_MS).expired, false, 'יום 30 עדיין תקף');
    assert.equal(D.decodeShare(code, now + 30 * D.DAY_MS + 1).expired, true, 'אחרי 30 יום פג');
    assert.ok(!code.includes('{') && /^[A-Za-z0-9_-]+$/.test(code));
    const reject = (c) => { try { D.decodeShare(c, now); } catch (e) { return e.name === 'DesignError'; } return false; };
    assert.ok(reject('abc') && reject('A'.repeat(60)) && reject('x/y+z=='.repeat(3)) && reject(null) && reject(''));
    const evil = Buffer.from(JSON.stringify({ v: 1, t: now, s: 'rect', m: {}, n: 4, p: d.placeSetting, i: [['<script>']], g: {} })).toString('base64url');
    assert.ok(reject(evil));
    assert.ok(reject(Buffer.from(JSON.stringify({ v: 2, t: now, i: [] })).toString('base64url')));
    assert.ok(!decodeURIComponent(D.waLink(D.shareText(d, 'https://x.invalid/#/editor?d=' + code))).includes('₪'));
    assert.match(D.waLink('שלום'), /^https:\/\/wa\.me\/\?text=/);
  });
  it('העיצוב שהעורך שומר מתאים למנוע הסידור: 24 מקומות בח\' 420', () => {
    assert.equal(L.layoutTable({ shape: 'het3', lengthCm: 420, widthCm: 80, seats: 24 }).seatCount, 24);
  });
});

const HAS_EMU = !!process.env.FIRESTORE_EMULATOR_HOST;
describe('4.2א – אמולטור: כללי table_designs על המסמך של העורך', { skip: !HAS_EMU && 'אין אמולטור' }, () => {
  let env;
  before(async () => { env = await H.getEnv(); });
  beforeEach(async () => {
    await H.seed(env);
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore(); const b = db.batch();
      const cust = (uid, type, active = true) => b.set(db.doc('customers/' + uid), { type, name: 'דמו – ' + uid, email: uid + '@example.invalid', createdVia: 'manager', active, isDemo: true });
      cust('c_a', 'customer_private'); cust('c_b', 'customer_private'); cust('c_whl', 'customer_wholesale'); cust('c_off', 'customer_private', false);
      await b.commit();
    });
  });
  const as = (uid) => env.authenticatedContext(uid, { email: uid + '@example.invalid' }).firestore();
  const docFor = (uid) => D.toDesignDoc(D.parseDesign(design()), uid);
  const exists = async (id) => { let e = false; await env.withSecurityRulesDisabled(async (c) => { e = (await c.firestore().doc('table_designs/' + id).get()).exists; }); return e; };

  it('לקוח שומר את המסמך של העורך, קורא אותו, ופותח אותו זהה', async () => {
    const ref = as('c_a').collection('table_designs').doc('td_new');
    await assertSucceeds(ref.set(docFor('c_a')));
    const snap = await assertSucceeds(as('c_a').doc('table_designs/td_new').get());
    assert.deepEqual(D.fromDesignDoc(snap.data()), D.parseDesign(design()));
    const list = await assertSucceeds(as('c_a').collection('table_designs').where('ownerUid', '==', 'c_a').get());
    assert.equal(list.size, 1);
  });
  it('עדכון של אותו עיצוב (שמירה חוזרת) מצליח לבעלים', async () => {
    await assertSucceeds(as('c_a').doc('table_designs/td_up').set(docFor('c_a')));
    const d2 = design(); d2.placeSetting.glassPosition = 'left';
    await assertSucceeds(as('c_a').doc('table_designs/td_up').set(D.toDesignDoc(D.parseDesign(d2), 'c_a')));
    assert.equal((await as('c_a').doc('table_designs/td_up').get()).data().placeSetting.glassPosition, 'left');
  });
  it('לקוח אחר לא קורא ולא מעדכן ולא מוחק, אחרי שוידאנו שהמסמך קיים ושהבעלים קורא', async () => {
    await assertSucceeds(as('c_a').doc('table_designs/td_x').set(docFor('c_a')));
    assert.ok(await exists('td_x'), 'תנאי קיום: המסמך קיים');
    await assertSucceeds(as('c_a').doc('table_designs/td_x').get());
    await assertFails(as('c_b').doc('table_designs/td_x').get());
    await assertFails(as('c_b').collection('table_designs').where('ownerUid', '==', 'c_a').get());
    await assertFails(as('c_b').doc('table_designs/td_x').set(docFor('c_b')));
    await assertFails(as('c_b').doc('table_designs/td_x').delete());
    assert.ok(await exists('td_x'), 'המסמך לא נמחק');
  });
  it('מי שלא מחובר, עובד, לקוח מושבת – לא קוראים. סיטונאי (גם הוא משתמש בעגלה) שומר וקורא את שלו', async () => {
    await assertSucceeds(as('c_a').doc('table_designs/td_y').set(docFor('c_a')));
    assert.ok(await exists('td_y'));
    await assertFails(env.unauthenticatedContext().firestore().doc('table_designs/td_y').get());
    await assertFails(env.authenticatedContext('u_emp', { email: 'u_emp@example.invalid' }).firestore().doc('table_designs/td_y').get());
    await assertFails(as('c_off').doc('table_designs/td_z').set(docFor('c_off')));
    await assertSucceeds(as('c_whl').doc('table_designs/td_w').set(docFor('c_whl')));
    await assertSucceeds(as('c_whl').doc('table_designs/td_w').get());
    await assertSucceeds(env.authenticatedContext('u_mgr', { email: 'u_mgr@example.invalid' }).firestore().doc('table_designs/td_y').get());
  });
  it('לא כותבים בשם אחר, ולא שדות של השרת (photoPath, corners, photoExpiresAt) או שדה לא מוכר', async () => {
    await assertSucceeds(as('c_a').doc('table_designs/td_ok').set(docFor('c_a')));
    await assertFails(as('c_a').doc('table_designs/td_o').set({ ...docFor('c_a'), ownerUid: 'c_b' }));
    for (const extra of [{ photoPath: 'customer_tables/x/a.jpg' }, { corners: [1, 2, 3, 4] }, { photoExpiresAt: 'x' }, { price: 5 }]) {
      await assertFails(as('c_a').doc('table_designs/td_bad').set({ ...docFor('c_a'), ...extra }));
    }
    assert.ok(!(await exists('td_bad')) && !(await exists('td_o')));
  });
  it('תקרות הכללים: אורח מעל 2000 ו-301 מוצרים נחסמים (העורך עצמו מגביל ל-200 ו-50)', async () => {
    await assertSucceeds(as('c_a').doc('table_designs/td_lim').set({ ...docFor('c_a'), guests: 2000 }));
    await assertFails(as('c_a').doc('table_designs/td_lim2').set({ ...docFor('c_a'), guests: 2001 }));
    await assertFails(as('c_a').doc('table_designs/td_lim3').set({ ...docFor('c_a'), items: Array.from({ length: 301 }, (_, i) => ({ productId: 'p' + i })) }));
  });
});
