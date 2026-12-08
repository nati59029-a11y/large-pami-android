'use strict';
// דף אכיל, שלב ד' (7.12.2026) – "גיטי המזכירה AI": החלק הטהור (lib/edb-mail.js, lib/edb-fix.js) – הגדרות לעסק, חתימה, שורת האיסוף, הדפסה ישירה,
// "להדפיס?", שאלה על פרטים חסרים, מחיר, נציג אנושי, ודף A4 מלא. וגם: הציור של הדף המלא בשרת (directAlb). בלי אמולטור.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const EM = require('../functions/lib/edb-mail.js');
const FX = require('../functions/lib/edb-fix.js');
const TK = require('../functions/lib/tk-time.js');
const FN = path.join(__dirname, '..', 'functions');
const sharp = require(require.resolve('sharp', { paths: [FN] }));

// רגע בשעון ישראל ביום בשבוע wd (0 = ראשון) בשעה hh:mm
function at(wd, hh, mm) {
  for (let d = 0; d < 7; d++) { const t = TK.zoned(2026, 11, 6 + d, hh, mm || 0); if (TK.wall(t).wd === wd) return t; }
  throw new Error('no day');
}
const on = (c) => Object.assign({}, c, { on: true });
const LP = on(EM.cfgOf(null, true)), OTHER = on(EM.cfgOf(null, false));

describe('שלב ד\' – הגדרות לעסק (edbc/_cfg) ומתג ראשי', () => {
  it('בלי מסמך: המתג כבוי בכל עסק; ברירות המחדל רק בלארג\' פעמי', () => {
    const a = EM.cfgOf(null, true), b = EM.cfgOf(null, false);
    assert.equal(a.on, false); assert.equal(b.on, false);
    assert.equal(a.sig, 'גיטי – המזכירה (AI)'); assert.match(a.pick, /יהודה הנשיא 2/); assert.equal(a.pq, true); assert.equal(a.price, 24.9);
    assert.deepEqual(a.hrs, { 0: '10:00-22:00', 1: '10:00-22:00', 2: '10:00-22:00', 3: '10:00-22:00', 4: '10:00-22:00', 5: '09:00-13:30', 6: '' });
    assert.deepEqual(b, { on: false, sig: '', pick: '', hrs: { 0: '', 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' }, pq: false, price: null, pday: null });
  });
  it('שדה שנשמר (גם ריק) גובר על ברירת המחדל; ערכים לא תקינים נופלים', () => {
    const c = EM.cfgOf({ on: true, sig: '', pick: 'בואו לאסוף', hrs: { 0: '08:00-12:00', 1: '25:00-26:00', 2: '12:00-10:00' }, pq: false, price: 'abc' }, true);
    assert.equal(c.on, true); assert.equal(c.sig, ''); assert.equal(c.pick, 'בואו לאסוף'); assert.equal(c.pq, false); assert.equal(c.price, null);
    assert.deepEqual(c.hrs, { 0: '08:00-12:00', 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' });
    assert.equal(EM.cfgOf({ on: 'yes' }, true).on, false, 'רק true מדליק');
  });
  it('cfgIn – בדיקה קפדנית של הקלט מהאפליקציה', () => {
    const ok = { on: true, sig: ' גיטי\n ', pick: 'איסוף <b>', hrs: { 0: '10:00-22:00', 6: '' }, pq: true, price: '24.9' };
    assert.deepEqual(EM.cfgIn(ok), { on: true, sig: 'גיטי', pick: 'איסוף b', hrs: { 0: '10:00-22:00', 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' }, pq: true, price: 24.9, pday: null });
    // תקרה יומית לעסק להדפסה ישירה (pday) – בעל העסק: ברירת מחדל ללא הגבלה (null / ריק), 0–500
    assert.equal(EM.cfgIn(Object.assign({}, ok, { pday: 7 })).pday, 7); assert.equal(EM.cfgIn(Object.assign({}, ok, { pday: 501 })), null); assert.equal(EM.cfgIn(Object.assign({}, ok, { pday: 2.5 })), null);
    assert.equal(EM.cfgOf({ pday: 3 }, false).pday, 3); assert.equal(EM.cfgOf({ pday: -1 }, true).pday, null); assert.equal(EM.cfgOf({}, true).pday, null);
    assert.equal(EM.cfgIn(Object.assign({}, ok, { pday: '' })).pday, null); assert.equal(EM.cfgIn(Object.assign({}, ok, { pday: null })).pday, null); assert.equal(EM.cfgIn(Object.assign({}, ok, { pday: '12' })).pday, 12); assert.equal(EM.cfgIn(Object.assign({}, ok, { pday: 'x' })), null);
    assert.equal(EM.cfgIn(Object.assign({}, ok, { x: 1 })), null, 'שדה זר');
    assert.equal(EM.cfgIn(Object.assign({}, ok, { on: 1 })), null);
    assert.equal(EM.cfgIn(Object.assign({}, ok, { hrs: { 0: '22:00-10:00' } })), null, 'סגירה לפני פתיחה');
    assert.equal(EM.cfgIn(Object.assign({}, ok, { hrs: { 7: '10:00-12:00' } })), null, 'יום לא קיים');
    assert.equal(EM.cfgIn(Object.assign({}, ok, { price: -3 })), null);
    assert.equal(EM.cfgIn(Object.assign({}, ok, { price: null })).price, null);
    assert.equal(EM.cfgIn(Object.assign({}, ok, { price: '' })).price, null);
  });
});

describe('שלב ד\' – חתימה דינמית (sigOf) ו"נציג אנושי"', () => {
  it('כבוי – בדיוק שורת ה-AI של שלב ב\' (הנוסחים הקיימים לא משתנים); דלוק – שם המזכירה + שורת ה-AI', () => {
    assert.equal(EM.sigOf(EM.cfgOf(null, true)), EM.AI_LINE);
    assert.equal(EM.sigOf(LP), 'גיטי – המזכירה (AI)\n' + EM.AI_LINE);
    assert.equal(EM.sigOf(OTHER), 'המזכירה (AI)\n' + EM.AI_LINE, 'עסק אחר – חתימה כללית');
    assert.equal(EM.pvText(2), EM.pvText(2, EM.AI_LINE)); assert.equal(FX.HUM_TEXT, FX.humText()); assert.equal(FX.IMG_TEXT, FX.imgText());
    assert.ok(FX.fixText(1, '', 1, EM.sigOf(LP)).endsWith(EM.sigOf(LP)));
  });
  it('wantsHuman מסנן את שורות החתימה (גם מצוטטות); רק בקשה שהלקוחה כתבה בעצמה מעבירה לנציג', () => {
    const sig = EM.sigOf(LP), q = sig.split('\n').map((l) => '> ' + l).join('\n');
    assert.equal(FX.wantsHuman('מאשרת\n' + sig, sig), false);
    assert.equal(FX.wantsHuman('תודה!\n' + q, sig), false);
    assert.equal(FX.wantsHuman('אני רוצה נציג אנושי', sig), true);
    assert.equal(FX.wantsHuman('אני רוצה נציג אנושי\n' + q, sig), true);
  });
});

describe('שלב ד\' – שורת האיסוף בהודעת "הודפס בהצלחה" (שעות לכל יום)', () => {
  it('לארג\' פעמי: ראשון 12:00 – עד 22; שישי 12:00 – עד 13:30; שישי 14:00 / שבת – בלי שורת איסוף; ראשון 8:00 – "היום מהשעה 10"', () => {
    assert.equal(EM.pickLine(LP, at(0, 12)), "מחכים לכם בלארג' פעמי, יהודה הנשיא 2, עד השעה 22.");
    assert.equal(EM.pickLine(LP, at(5, 12)), "מחכים לכם בלארג' פעמי, יהודה הנשיא 2, עד השעה 13:30.");
    assert.equal(EM.pickLine(LP, at(5, 14)), '');
    assert.equal(EM.pickLine(LP, at(6, 12)), '');
    assert.match(EM.pickLine(LP, at(0, 8)), /היום מהשעה 10 עד השעה 22\.$/);
    assert.equal(EM.pickLine(LP, at(4, 22, 0)), '', 'בדיוק בשעת הסגירה – כבר סגור');
  });
  it('okText: לארג\' פעמי – עם השורה והחתימה של גיטי; עסק אחר – בלי שורת איסוף, חתימה כללית', () => {
    const a = EM.okText(LP, at(0, 12)), b = EM.okText(OTHER, at(0, 12));
    assert.match(a, /^שלום,\nהדף האכיל הודפס בהצלחה\.\nמחכים לכם בלארג' פעמי, יהודה הנשיא 2, עד השעה 22\.\n\nגיטי – המזכירה \(AI\)\n/);
    assert.equal(b, 'שלום,\nהדף האכיל הודפס בהצלחה.\n\nהמזכירה (AI)\n' + EM.AI_LINE);
    assert.doesNotMatch(b, /יהודה|גיטי|לארג/);
  });
});

describe('שלב ד\' – הדפסה ישירה, "להדפיס?" ודף A4 מלא', () => {
  it('plainOf: "להדפיס" בלי שום דרישה → print; בלי מלל / רק "דף אכיל" / ברכה → empty (שואלים); כל דרישה אחרת → \'\'', () => {
    assert.equal(EM.plainOf('', 'בבקשה להדפיס את התמונה', ['IMG_1.jpg']), 'print');
    assert.equal(EM.plainOf('דף אכיל', 'תדפיסו לי, תודה!\nדנה', [], 'Dana דנה'), 'print');
    assert.equal(EM.plainOf('Fwd: IMG_2041.jpg', 'Please print', ['IMG_2041.jpg']), 'print');
    assert.equal(EM.plainOf('', '', ['IMG_1.jpg']), 'empty');
    assert.equal(EM.plainOf('דף אכיל', 'שלום', []), 'empty');
    assert.equal(EM.plainOf('', 'להדפיס לב 15 ס"מ', []), '', 'צורה ומידה');
    assert.equal(EM.plainOf('', 'להדפיס עיגול', []), '');
    assert.equal(EM.plainOf('', 'להדפיס עם הכיתוב מזל טוב', []), '');
    assert.equal(EM.plainOf('', 'להדפיס 3 עותקים', []), '', 'מספר');
    assert.equal(EM.plainOf('', 'כמה עולה להדפיס?', []), '', 'שאלה');
    assert.equal(EM.plainOf('', 'אפשר להדפיס עד מחר?', []), '');
  });
  it('yesPrint: "כן" / "כן, להדפיס" / "תדפיסו בבקשה" – כן; "לא", שאלה, או פרט נוסף – לא', () => {
    for (const t of ['כן', 'כן, להדפיס', 'תדפיסו בבקשה', 'כן בבקשה תודה', 'מאשרת']) assert.equal(EM.yesPrint(t, ''), true, t);
    for (const t of ['לא', 'כן אבל עיגול', 'כן, 2 עותקים', 'להדפיס?', '']) assert.equal(EM.yesPrint(t, ''), false, t);
    // תיקון בודק (המלצה, PRINT_YES_STRICT): "תודה" לבד – לא מדפיסים; נדרשת מילת אישור
    assert.equal(EM.PRINT_YES_STRICT, true);
    for (const t of ['תודה', 'תודה רבה', 'מושלם!', 'מעולה, תודה']) assert.equal(EM.yesPrint(t, ''), false, t);
    for (const t of ['בסדר', 'סגור, תודה', 'אוקיי']) assert.equal(EM.yesPrint(t, ''), true, t);
  });
  it('fullFit: תמונה לרוחב – דף לרוחב (מסובבת), כל התמונה בתוך שטח ההדפסה, צלע אחת ממלאת; לאורך – בלי סיבוב', () => {
    const L = EM.fullFit(1200, 900), P = EM.fullFit(900, 1600);
    assert.equal(L.rot, true); assert.equal(P.rot, false);
    for (const F of [L, P]) {
      assert.ok(F.x >= 5 - 1e-9 && F.y >= 5 - 1e-9 && F.x + F.w <= 205 + 1e-6 && F.y + F.h <= 292 + 1e-6, JSON.stringify(F));
      assert.ok(Math.abs(F.w - 200) < 1e-6 || Math.abs(F.h - 287) < 1e-6, 'צלע אחת ממלאת');
    }
    assert.ok(Math.abs(L.h / L.w - 1200 / 900) < 1e-3, 'היחס נשמר (מסובב)');
    assert.equal(EM.fullFit(0, 10), null);
  });
  it('directAlb – הציור בשרת: דף A4 (600 DPI) לבן מסביב, התמונה במרכז ומסובבת כשהיא לרוחב', async () => {
    const EMC = require('../functions/edb-mail.js')._core;
    const img = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#ff0000' } }).jpeg().toBuffer();
    const saved = {}, docs = {};
    const bucket = { file: (p) => ({ save: async (b) => { saved[p] = b; }, delete: async () => {} }) };
    const db = { doc: (p) => ({ create: async (v) => { docs[p] = v; }, delete: async () => {} }) };
    const alb = await EMC.directAlb(db, bucket, [img], 'בדיקה', 'auto', 1);
    assert.equal(alb.length, 1);
    const d = docs['edba/' + alb[0]];
    assert.equal(d.k, 'full'); assert.equal(d.st, 'ok'); assert.equal(d.w, 4961); assert.equal(d.h, 7016);
    const png = Object.entries(saved).find(([p]) => p.endsWith('page.png'))[1];
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    const px = (x, y) => Array.from(data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3));
    assert.deepEqual(px(info.width / 2 | 0, info.height / 2 | 0).map((v) => v > 200), [true, false, false], 'אדום במרכז');
    assert.deepEqual(px(5, 5), [255, 255, 255], 'לבן בפינה (שוליים)');
    // 1200×900 לרוחב → מסובבת: ממלאת את הרוחב (200 מ"מ), ובגובה 266.7 מ"מ ממורכזת – למעלה (y = 200px ≈ 8.5 מ"מ) לבן, בצד (x = 200px) אדום
    assert.deepEqual(px(200, info.height / 2 | 0).map((v) => v > 200), [true, false, false], 'ממלאת את הרוחב');
    assert.deepEqual(px(info.width / 2 | 0, 200), [255, 255, 255], 'לבן מעל התמונה');
  });
});

describe('שלב ד\' – תיקוני בודק האבטחה', () => {
  it('prKey: בלי +תג, וב-Gmail בלי נקודות (googlemail = gmail); בדומיין אחר הנקודות נשארות; normTo לא השתנה', () => {
    assert.equal(EM.prKey('Dana+cake@gmail.com'), EM.prKey('d.a.n.a@googlemail.com'));
    assert.equal(EM.prKey('dana+1@cust.example'), EM.prKey('dana@cust.example'));
    assert.notEqual(EM.prKey('d.ana@cust.example'), EM.prKey('dana@cust.example'));
    assert.notEqual(EM.prKey('dana@gmail.com'), EM.prKey('eli@gmail.com'));
    assert.equal(EM.normTo('Dana+cake@gmail.com'), 'dana+cake@gmail.com');
  });
  it('custText: חותך בציטוט בסגנון Outlook ומסנן את הנוסחים הקבועים שלנו והחתימה – ציטוט לא מעביר לנציג, לא "שאלת מחיר" ולא "כן"', () => {
    const sig = EM.sigOf(LP);
    const q = 'תודה\n\nFrom: office@shop.example\nSent: Monday\nאני רוצה נציג אנושי\nכמה עולה?';
    assert.equal(FX.custText(q, LP), 'תודה');
    assert.equal(FX.wantsHuman(FX.custText(q, LP), sig), false);
    assert.equal(FX.custText('מעולה\nמאת: העסק\nכן', LP), 'מעולה');
    assert.equal(FX.custText('אוקי\nOn Mon, Dec 7, 2026 Shop wrote:\n> x', LP), 'אוקי');
    assert.equal(FX.custText('נשלח לכם עוד קובץ\nב-7 בדצמ׳ 2026 העסק כתב:\nכן', LP), 'נשלח לכם עוד קובץ', 'רק "נשלח:" עם נקודתיים הוא כותרת');
    // הנוסחים שלנו בלי סימן ציטוט (Outlook / העתקה)
    const own = 'תודה\n' + EM.printAskText(LP) + '\n' + EM.priceText(LP) + '\n' + EM.ackText(LP, false) + '\n' + EM.delayText(LP) + '\n' + FX.humText(sig);
    const c = FX.custText(own, LP);
    assert.equal(EM.priceQ(c), false); assert.equal(FX.wantsHuman(c, sig), false); assert.equal(EM.yesPrint(c, ''), false);
    assert.equal(FX.custText('אני רוצה נציג אנושי\n' + sig, LP), 'אני רוצה נציג אנושי');
  });
});

describe('שלב ד\' – שאלות, מחיר ומענה מיידי (נוסחים קבועים)', () => {
  it('askMissText: מידה שלא נכנסת + פרטים חסרים (מהקוד) / שאלה כללית כשאין הוראות; סבב 2 – "עדיין"', () => {
    const plan = { items: [{ sh: 'c', w: 250, h: 250, n: 1, big: true }], miss: ['פריט 2: חסר / לא ברור – כמות'] };
    const t = EM.askMissText(plan, LP, 1);
    assert.match(t, /עיגול 25 ס"מ – גדול מדף ההדפסה/); assert.match(t, /• פריט 2: חסר \/ לא ברור – כמות/); assert.ok(t.endsWith(EM.sigOf(LP)));
    assert.match(EM.askMissText({ items: [], miss: [] }, OTHER, 1), /איזו צורה \(עיגול \/ ריבוע \/ מלבן\)/);
    assert.match(EM.askMissText(plan, LP, 2), /עדיין חסרים לי/);
  });
  it('מחיר: זיהוי בקוד; עונים רק כשהמענה מופעל ויש מחיר (בעסק אחר – לא)', () => {
    for (const t of ['כמה עולה דף אכיל?', 'מה המחיר?', 'what is the price']) assert.equal(EM.priceQ(t), true, t);
    for (const t of ['כמה עותקים צריך?', 'מאשרת']) assert.equal(EM.priceQ(t), false, t);
    assert.equal(EM.priceCan(LP), true); assert.equal(EM.priceCan(OTHER), false); assert.equal(EM.priceCan(EM.cfgOf(null, true)), false, 'המתג כבוי');
    assert.match(EM.priceText(LP), /המחיר של דף אכיל בגודל A4: 24\.9 ₪\./);
    assert.match(EM.ackText(LP, true), /^שלום,\nקיבלתי את המייל עם הדף האכיל, ואני מטפלת בזה\. אעדכן אותך בכל שלב\.\nהמחיר של דף אכיל בגודל A4: 24\.9 ₪\.\n\nגיטי/);
    assert.doesNotMatch(EM.ackText(OTHER, false), /מחיר|גיטי/);
  });
  it('תקרות (D6): עד 8 הודעות אוטומטיות לשרשור, 5 תמונות להדפסה ישירה, 10 ביום לכתובת, 2 סבבי שאלות', () => {
    assert.deepEqual([EM.THR_MAX, EM.PR_IMG_MAX, EM.PR_ADDR_DAY, EM.ASK_ROUNDS], [8, 5, 10, 2]);
  });
});
