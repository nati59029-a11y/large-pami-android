'use strict';
// "מה זה?" על מייל (30.11.2026): זיהוי הכוונה בקוד, כללי שולח, ומסמך PDF מגוף המייל. טהור – בלי אמולטור.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const MC = require('../functions/lib/mail-cls');
const SI = require('../functions/lib/sec-inv');
const G = require('../functions/lib/sec-google');

describe('mail-cls: זיהוי הכוונה במילים (בלי AI)', () => {
  it('חשבונית / קבלה / מסמך להכניס למערכת → inv (החלטת בעל העסק: מסמך = חשבונית)', () => {
    for (const t of ['קבלה', 'חשבונית', 'זו חשבונית מס', 'חשבון', 'מסמך להכניס למערכת', 'להכניס למערכת', 'הקבלה של החודש', 'Invoice', 'תעודת משלוח', 'קבלה!!']) assert.equal(MC.intentOf(t), 'inv', t);
  });
  it('ספאם / פרסומת / לא חשוב', () => {
    for (const t of ['ספאם', 'זה ספאם', 'זבל', 'spam']) assert.equal(MC.intentOf(t), 'spam', t);
    for (const t of ['פרסומת', 'דיוור', 'ניוזלטר', 'פרסומות']) assert.equal(MC.intentOf(t), 'promo', t);
    for (const t of ['לא חשוב', 'לא רלוונטי', 'להתעלם', 'טופל', 'סתם']) assert.equal(MC.intentOf(t), 'ignore', t);
  });
  it('לא ברור / שלילה / שתי כוונות / ריק → "" (ואז AI או שאלה)', () => {
    for (const t of ['', '   ', 'שלום', 'מה זה', 'זה לא חשבונית', 'ספאם ופרסומת', 'קבלה או פרסומת', null, undefined, 123]) assert.equal(MC.intentOf(t), '', String(t));
  });
  it('ניקוד וגרשיים לא מפריעים; טקסט ארוך נחתך ל-200 תווים', () => {
    assert.equal(MC.intentOf('קַבָּלָה'), 'inv');
    assert.equal(MC.norm('א'.repeat(500)).length, MC.TEXT_MAX);
  });
});

describe('mail-cls: כללי שולח', () => {
  const snap = (L) => ({ exists: true, get: () => L });
  it('רק כתובת מנורמלת וסוג מותר (בלי ספאם – הוא ברשימת החסומים)', () => {
    const L = MC.sndOf(snap([{ a: 'a@x.example', k: 'inv' }, { a: 'B@x.example', k: 'promo' }, { a: 'c@x.example', k: 'spam' }, { a: 'd@x.example', k: 'ignore' }, null, { a: 5, k: 'inv' }]), G.addrOf);
    assert.deepEqual(L.map((x) => x.a), ['a@x.example', 'd@x.example']);
    assert.deepEqual(MC.sndOf({ exists: false }, G.addrOf), []);
  });
});

describe('mail-cls: גוף המייל כמסמך PDF', () => {
  const m = { from: 'sup@sup.example', name: 'ספק בע"מ', subj: 'קבלה על תשלום 123', t: 1764500000000, text: 'שלום,\nמצורפת קבלה על סך 1,234.50 ₪ (כולל מע"מ).\nתודה, ABC Ltd.' };
  it('קובץ PDF תקין שעובר את בדיקת הקבצים של תור החשבוניות (עד 4 עמודים, בלי פקודות)', async () => {
    const b = await MC.mailPdf(m);
    assert.equal(b.slice(0, 5).toString('latin1'), '%PDF-');
    const r = SI.inspect(b);
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.mime, 'application/pdf'); assert.ok(!r.long);
  });
  it('אותו מייל = אותו קובץ (בלי כפילות בתור); מייל אחר – קובץ אחר', async () => {
    const [a, b, c] = await Promise.all([MC.mailPdf(m), MC.mailPdf(Object.assign({}, m)), MC.mailPdf(Object.assign({}, m, { subj: 'אחר' }))]);
    assert.ok(a.equals(b)); assert.ok(!a.equals(c));
  });
  it('טקסט ארוך מאוד – נחתך, ונשאר מתחת לגבול העמודים; מייל ריק – עדיין מסמך', async () => {
    const big = await MC.mailPdf(Object.assign({}, m, { text: 'שורה ארוכה מאוד '.repeat(5000) }));
    const r = SI.inspect(big);
    assert.equal(r.ok, true); assert.ok(r.pages <= SI.MAX_PAGES, 'pages ' + r.pages);
    assert.equal(SI.inspect(await MC.mailPdf({})).ok, true);
  });
});
