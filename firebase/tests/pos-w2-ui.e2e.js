'use strict';
// POS:W2 – איחוד גל 2, סבב 2 (18.11.2026): בדיקת Playwright לחיבורים של pos-w2.js בתוך index.html האמיתי (file://), עם שכבת הנתונים
// האמיתית (pos-data.js) ושרת מדומה (fnCall / fsx מוחלפים כאן). מכסה:
//   קטגוריות ואריחים – לשונית לכל קטגוריה ראשית שיש בה מוצרים (תת־קטגוריה בתוך הראשית, קטגוריה ריקה – בלי לשונית).
//   אישור אחראי – קופאי מבקש הנחה, חלון PIN אמיתי (posAuth leads / approve), קוד שגוי – הודעה, קוד נכון – ההנחה נכנסת; מזהה האישור נשלח ל-posSale.
//   מספר המסמך – הקבלה עם מספר המסמך מהשרת; בלי רשת – "ממתין למסמך", והמסמך מגיע כשהרשת חוזרת.
//   החזרה – posReturn עם המכירה, השורות, אמצעי ההחזר ומזהה האישור; חשבונית זיכוי בקבלה; החזרה שהשרת דחה – הודעה בחלון ולא נשארת בתור.
// הרצה: node tests/pos-w2-ui.e2e.js   (צריך playwright)
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const URL = 'file://' + path.join(__dirname, '../../app-source/www/index.html');
const modal = '#pos .pos-modal';
const txt = (page, sel) => page.locator(sel).first().innerText();

async function run(width, height) {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'he-IL' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('lp-pos-dev', JSON.stringify({ bizId: 'biz-w2', dev: 'K1' })); localStorage.setItem('lp-pos-inst', 'inst_w2test_aaaaaaaaaaaa'); } catch (e) {} });
  await page.goto(URL);
  await page.waitForFunction(() => typeof window.posOpen === 'function' && !!window.PosData && window.PosData.isMock === false && !!window.PosApprove);
  await page.evaluate(() => {
    document.body.classList.remove('gate', 'susp'); const g = document.getElementById('gate'); if (g) g.style.display = 'none';
    SY.bizId = 'biz-w2'; SY.uid = 'u_cash'; SY.name = 'קופאית';
    window.Devices = undefined; // ההדפסות והמגירה – דרך הגרסה המדומה של PosUI.Dev (נספרות ב-PosUI.UI.printed / drawer)
    const F = (v) => (typeof v === 'number' ? { doubleValue: v } : { stringValue: String(v) });
    const doc = (coll, id, o) => ({ name: 'projects/x/databases/(default)/documents/b/biz-w2/' + coll + '/' + id, fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, F(v)])) });
    const PROD = [['p1', { name: 'קולה', price: 5, cat: 'drinks', barcode: '7290000000101' }], ['p2', { name: 'לחמניה', price: 3.5, cat: 'bake', barcode: '7290000000102' }], ['p3', { name: 'מיץ תפוזים', price: 8, cat: 'juice', barcode: '7290000000103' }]];
    const CAT = [['drinks', { name: 'משקאות', ord: 1 }], ['bake', { name: 'מאפים', ord: 2 }], ['misc', { name: 'שונות', ord: 3 }], ['juice', { name: 'מיצים', parent: 'drinks', ord: 4 }]];
    const W = window.__w2 = { calls: [], off: false, seq: 0, rseq: 0, doc: 1000, rejectRet: false, rejSale: false };
    window.fsx = async (p) => {
      if (W.off) { const e = new Error('אין חיבור לאינטרנט'); e.offline = true; throw e; }
      if (p.startsWith('/prod')) return { documents: PROD.map(([id, o]) => doc('prod', id, o)) };
      if (p.startsWith('/cat')) return { documents: CAT.map(([id, o]) => doc('cat', id, o)) };
      if (p.startsWith('/posdev/')) return doc('posdev', 'K1', { lastSeq: W.seq });
      return { documents: [] };
    };
    const err = (reason, msg) => { const e = new Error(msg); e.details = { reason }; e.code = 'failed-precondition'; return e; };
    window.fnCall = async (fn, b) => {
      W.calls.push({ fn, b: JSON.parse(JSON.stringify(b || {})) });
      if (W.off) { const e = new Error('אין חיבור לאינטרנט'); e.offline = true; throw e; }
      if (fn === 'posAuth' && b.op === 'leads') return { ok: true, staff: [{ uid: 'u_lead', name: 'אבי', role: 'lead', locked: false }, { uid: 'u_mgr', name: 'מירב', role: 'manager', locked: false }] };
      if (fn === 'posAuth' && b.op === 'approve') {
        if (b.pin !== '4826') throw Object.assign(new Error('קוד שגוי. נותרו 4 ניסיונות'), { details: { reason: 'bad-pin' }, code: 'permission-denied' });
        return { ok: true, ap: 'ApW2test' + String(W.calls.length).padStart(6, '0'), by: b.by, name: b.by === 'u_mgr' ? 'מירב' : 'אבי', role: b.by === 'u_mgr' ? 'manager' : 'lead', need: b.need === 'manager' ? 'manager' : 'lead' };
      }
      if (fn === 'posSale' && W.rejSale) { W.rejSale = false; throw Object.assign(new Error('פג תוקף האישור (30 דקות) – בקשו אישור חדש'), { details: { reason: 'ap-old' }, code: 'permission-denied' }); }
      if (fn === 'posSale' && b.seq !== W.seq + 1) throw err(b.seq > W.seq + 1 ? 'seq-gap' : 'seq-used', 'מספור');
      if (fn === 'posSale') { W.seq = b.seq; W.doc += 1; return { ok: true, id: 'K1-' + String(b.seq).padStart(6, '0'), seq: b.seq, gross: b.gross, docs: [{ t: 'ir', id: 'irD-K1-' + b.seq, no: W.doc }] }; }
      // 16.12.2026: חיפוש בשרת לפי המספר שעל הקבלה – מכירה מקופה K2 (מספר 777)
      if (fn === 'posReturn' && b.op === 'find') return { ok: true, sales: b.q === 777 ? [{ id: 'K2-000009', reqId: 'rqK2', no: 9, dev: 'K2', at: Date.now() - 2 * 86400000, gross: 2000, chg: 0, debt: 0,
        lines: [{ pid: 'p9', name: 'צלחת', qty: 2, unit: 1000, fin: 2000, pg: 2000 }], pays: [{ m: 'cash', amt: 2000 }], retQty: [0], retAmt: [0], retByM: {}, docs: [{ t: 'ir', id: 'irO-K2-777', no: 777 }] }] : [] };
      if (fn === 'posReturn') {
        if (W.rejectRet) throw err('ret-qty', 'הכמות גדולה ממה שנשאר להחזרה בשורה');
        W.rseq += 1; const amt = (b.refunds || []).reduce((s, r) => s + r.amt, 0);
        return { ok: true, id: 'K1-R' + String(W.rseq).padStart(6, '0'), amt, debtOff: 0, refunds: (b.refunds || []).map((r) => Object.assign({ src: r.m }, r)), vouchers: [], docs: [{ t: 'cr', id: 'crD-K1-' + W.rseq, no: 500 + W.rseq }] };
      }
      throw err('not-found', 'לא קיים בבדיקה');
    };
  });
  await page.evaluate(() => window.posOpen());
  await page.waitForSelector('#pos #posTiles .pos-t');
  const tag = String(width);
  const tot = async () => (await txt(page, '#posTotal')).trim();

  // ---- קטגוריות ואריחים ----
  /* 16.12.2026: כפתורים קבועים במקום לשוניות; קטגוריה נפתחת כרשימה עם "חזרה" */
  const cat = async (v) => { if (await page.locator('#posCatV').isVisible()) await page.click('#pos [data-pa=tiles]'); await page.click(`#posTiles [data-v=${v}]`); };
  await page.waitForFunction(() => document.querySelectorAll('#posTiles [data-pa=cat]').length >= 3);
  const tabs = await page.$$eval('#posTiles [data-pa=cat]', (b) => b.map((x) => x.textContent.trim()));
  assert.deepEqual(tabs, ['מועדפים', 'משקאות', 'מאפים'], tag + ' לשוניות: רק קטגוריות ראשיות עם מוצרים, לפי הסדר');
  await cat('drinks');
  await page.waitForFunction(() => document.querySelectorAll('#pos .pos-row').length === 2);
  const tiles = await page.$$eval('#pos .pos-row .n', (b) => b.map((x) => x.firstChild.textContent.trim()).sort());
  assert.deepEqual(tiles, ['מיץ תפוזים', 'קולה'].sort(), tag + ' משקאות: כולל תת־הקטגוריה מיצים');
  await cat('bake');
  await page.waitForFunction(() => document.querySelectorAll('#pos .pos-row').length === 1);
  await cat('drinks');
  await page.waitForFunction(() => document.querySelectorAll('#pos .pos-row').length === 2);

  // ---- אישור אחראי: קופאית מבקשת 10% הנחה ----
  await page.click('#pos .pos-row:has-text("קולה")'); await page.click('#pos .pos-row:has-text("קולה")');
  assert.equal(await tot(), '₪10.00', tag);
  assert.equal(await page.locator('#pos [data-pa=disc]').count(), 1, tag + ' לקופאית יש כפתור הנחה (באישור)');
  await page.click('#pos [data-pa=disc]'); await page.fill('#dPct', '10'); await page.click(`${modal} [data-v=ok]`);
  await page.waitForSelector('#apPin');
  await page.waitForFunction(() => document.querySelectorAll('#apBy option').length === 2);
  assert.match(await txt(page, `${modal} h2`), /נדרש אישור אחראי/, tag);
  await page.fill('#apPin', '0000'); await page.click(`${modal} [data-v=ok]`);
  await page.waitForSelector(`${modal} .pos-err`);
  assert.match(await txt(page, `${modal} .pos-err`), /קוד שגוי/, tag + ' קוד שגוי – הודעה, החלון נשאר');
  assert.equal(await tot(), '₪10.00', tag + ' בלי אישור – בלי הנחה');
  await page.fill('#apPin', '4826'); await page.click(`${modal} [data-v=ok]`);
  await page.waitForFunction(() => !document.querySelector('#pos .pos-modal'));
  assert.equal(await tot(), '₪9.00', tag + ' אחרי אישור – ההנחה נכנסה');
  const appr = await page.evaluate(() => window.__w2.calls.filter((c) => c.fn === 'posAuth' && c.b.op === 'approve').map((c) => c.b));
  assert.equal(appr.length, 2); assert.deepEqual([appr[1].act, appr[1].by, appr[1].pct, appr[1].dev, appr[1].ref], ['disc', 'u_lead', 10, 'K1', 'l:p1'], tag + ' האישור קשור לשורה ולאחוז');

  // ---- סבב 2 (ליקוי 3): אישור שפג (25 דקות במכשיר) – מתבקש מחדש לפני התשלום; סירוב – ההנחה יורדת ולא גובים ----
  await page.evaluate(() => { window.POS_DEBUG.S.cart[0].mdisc.apAt = Date.now() - 26 * 60000; });
  await page.click('#pos [data-pa=payM][data-v=cash]');
  await page.waitForSelector('#apPin');
  assert.match(await txt(page, `${modal} .pos-ask`), /פג/, tag + ' בקשת אישור מחדש');
  await page.click(`${modal} [data-v=no]`);
  await page.waitForFunction(() => !document.querySelector('#pos .pos-modal'));
  assert.equal(await tot(), '₪10.00', tag + ' בלי אישור מחדש – ההנחה ירדה, לא נפתח תשלום');
  await page.click('#pos [data-pa=disc]'); await page.fill('#dPct', '10'); await page.click(`${modal} [data-v=ok]`);
  await page.waitForSelector('#apPin'); await page.waitForFunction(() => document.querySelectorAll('#apBy option').length === 2);
  await page.fill('#apPin', '4826'); await page.click(`${modal} [data-v=ok]`);
  await page.waitForFunction(() => !document.querySelector('#pos .pos-modal'));
  assert.equal(await tot(), '₪9.00', tag);

  // ---- תשלום: מזהה האישור ל-posSale, מספר המסמך בקבלה ----
  await page.click('#pos [data-pa=payM][data-v=cash]'); await page.click(`${modal} [data-pa=m][data-v=cash]`); await page.click(`${modal} [data-pa=all]`);
  await page.waitForSelector('#posChg');
  const s1 = await page.evaluate(() => window.__w2.calls.filter((c) => c.fn === 'posSale').map((c) => c.b));
  assert.equal(s1.length, 1); assert.equal(s1[0].gross, 900); assert.equal(s1[0].lines[0].mdisc.amt, 100);
  assert.equal(s1[0].aps, undefined);
  assert.ok(/^ApW2test/.test(s1[0].lines[0].mdisc.ap), tag + ' מזהה האישור בהנחה של השורה');
  await page.waitForFunction(() => PosUI.UI.printed.length >= 1); // הקבלה יוצאת ברקע, אחרי שמספר המסמך הגיע (הקופאי לא מחכה)
  let pr = await page.evaluate(() => PosUI.UI.printed.map((p) => ({ kind: p.kind, docs: p.doc.docs })));
  assert.deepEqual(pr[0].docs, [{ t: 'ir', id: 'irD-K1-1', no: 1001 }], tag + ' הקבלה מודפסת עם מספר המסמך מהשרת');
  await page.click('#pos [data-pa=last]');
  assert.match(await txt(page, `${modal} .pos-rcpt`), /חשבונית מס קבלה 1001/, tag);
  await page.click(`${modal} [data-v=no]`);

  // ---- בלי רשת: "ממתין למסמך", והמסמך מגיע כשהרשת חוזרת ----
  await ctx.setOffline(true); await page.evaluate(() => { window.__w2.off = true; });
  await cat('bake'); await page.waitForFunction(() => document.querySelectorAll('#pos .pos-row').length === 1);
  await page.click('#pos .pos-row:has-text("לחמניה")');
  await page.click('#pos [data-pa=payM][data-v=cash]'); await page.click(`${modal} [data-pa=m][data-v=cash]`); await page.click(`${modal} [data-pa=all]`);
  await page.waitForSelector('#posChg'); await page.waitForFunction(() => PosUI.UI.printed.length >= 2);
  pr = await page.evaluate(() => PosUI.UI.printed.map((p) => ({ kind: p.kind, docs: p.doc.docs })));
  assert.deepEqual(pr[1].docs, [], tag + ' בלי רשת – בלי מסמך');
  await page.click('#pos [data-pa=last]');
  assert.match(await txt(page, `${modal} .pos-rcpt`), /ממתין למסמך/, tag);
  await page.click(`${modal} [data-v=no]`);
  await page.evaluate(() => { window.__w2.off = false; }); await ctx.setOffline(false);
  await page.waitForFunction(() => { const l = window.POS_DEBUG.S.last; return l && Array.isArray(l.docs) && l.docs.length; }, null, { timeout: 15000 });
  await page.click('#pos [data-pa=last]');
  assert.match(await txt(page, `${modal} .pos-rcpt`), /חשבונית מס קבלה 1002/, tag + ' המסמך הגיע כשהרשת חזרה');
  await page.click(`${modal} [data-v=no]`);

  // ---- החזרה: posReturn עם אישור; חשבונית זיכוי ----
  await page.click('#pos [data-pa=nav][data-v=ret]');
  await page.waitForSelector(`${modal} [data-pa=pick][data-no="1"]`); await page.click(`${modal} [data-pa=pick][data-no="1"]`);
  await page.click(`${modal} .pos-line:has-text("קולה") [data-pa=rq][data-d="1"]`);
  assert.equal((await txt(page, '#retTotal')).trim(), '₪4.50', tag + ' מה ששולם בפועל (אחרי ההנחה)');
  await page.selectOption('#retWhy', { index: 1 }); await page.check('#retTag');
  await page.click(`${modal} [data-pa=do]`);
  await page.waitForSelector('#apPin'); await page.waitForFunction(() => document.querySelectorAll('#apBy option').length === 2);
  await page.fill('#apPin', '4826'); await page.click('#pos .pos-modal:last-child [data-v=ok]');
  await page.waitForFunction(() => !document.querySelector('#pos .pos-modal'));
  const r1 = await page.evaluate(() => window.__w2.calls.filter((c) => c.fn === 'posReturn').map((c) => c.b));
  assert.equal(r1.length, 1);
  assert.deepEqual([r1[0].op, r1[0].sale, r1[0].items, r1[0].refunds, r1[0].tag], ['do', 'K1-000001', [{ i: 0, qty: 1 }], [{ m: 'cash', amt: 450 }], true], tag);
  assert.ok(/^ApW2test/.test(r1[0].aps[0]) && typeof r1[0].reqId === 'string', tag + ' אישור ו-reqId להחזרה');
  const ra = await page.evaluate(() => window.__w2.calls.filter((c) => c.fn === 'posAuth' && c.b.op === 'approve' && c.b.act === 'ret').map((c) => c.b));
  assert.deepEqual([ra[0].ref, ra[0].amt], ['K1-000001', 450], tag + ' אישור ההחזרה קשור למכירה ולסכום');
  pr = await page.evaluate(() => PosUI.UI.printed.filter((p) => p.kind === 'ret').map((p) => p.doc.docs));
  assert.deepEqual(pr[0], [{ t: 'cr', id: 'crD-K1-1', no: 501 }], tag + ' חשבונית זיכוי מהשרת');
  assert.ok(await page.evaluate(() => PosUI.UI.drawer.includes('refund')), tag + ' מגירה נפתחה להחזר במזומן');

  // ---- 16.12.2026: החזרה של מכירה מקופה אחרת – נמצאת בשרת לפי המספר שעל הקבלה ----
  const retMap0 = await page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => /^lp-pos-w2:.*:ret$/.test(k)).map((k) => localStorage.getItem(k))));
  await page.click('#pos [data-pa=nav][data-v=ret]');
  await page.waitForSelector('#retQ'); await page.fill('#retQ', '777'); await page.press('#retQ', 'Enter');
  await page.waitForFunction(() => /החזרה – קבלה 777/.test(document.querySelector('#pos .pos-modal').textContent));
  await page.click(`${modal} .pos-line:has-text("צלחת") [data-pa=rq][data-d="1"]`);
  assert.equal((await txt(page, '#retTotal')).trim(), '₪10.00', tag + ' מכירה מקופה אחרת – סכום השורה');
  await page.selectOption('#retWhy', { index: 1 }); await page.check('#retTag');
  await page.click(`${modal} [data-pa=do]`);
  await page.waitForSelector('#apPin'); await page.waitForFunction(() => document.querySelectorAll('#apBy option').length === 2);
  await page.fill('#apPin', '4826'); await page.click('#pos .pos-modal:last-child [data-v=ok]');
  await page.waitForFunction(() => !document.querySelector('#pos .pos-modal'));
  const r2 = await page.evaluate(() => window.__w2.calls.filter((c) => c.fn === 'posReturn' && c.b.op === 'do').map((c) => c.b));
  const rr = r2[r2.length - 1];
  assert.deepEqual([rr.sale, rr.items, rr.refunds], ['K2-000009', [{ i: 0, qty: 1 }], [{ m: 'cash', amt: 1000 }]], tag + ' החזרה בשרת למכירה של K2');
  assert.ok(!('_sr' in rr), tag + ' בלי תלות במכירה מקומית');
  assert.equal(await page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => /^lp-pos-w2:.*:ret$/.test(k)).map((k) => localStorage.getItem(k)))), retMap0, tag + ' לא נרשם על מכירה מקומית');
  // מספר שלא קיים בשום מקום – "לא נמצאה"
  await page.click('#pos [data-pa=nav][data-v=ret]');
  await page.waitForSelector('#retQ'); await page.fill('#retQ', '778'); await page.press('#retQ', 'Enter');
  await page.waitForFunction(() => /לא נמצאה קבלה 778/.test(document.querySelector('#pos .pos-modal').textContent));
  await page.click(`${modal} [data-pa=x]`);

  // ---- החזרה שהשרת דחה: הודעה בחלון, לא נשארת בתור ----
  await page.evaluate(() => { window.__w2.rejectRet = true; });
  await page.click('#pos [data-pa=nav][data-v=ret]');
  await page.waitForSelector(`${modal} [data-pa=pick][data-no="1"]`); await page.click(`${modal} [data-pa=pick][data-no="1"]`);
  await page.click(`${modal} .pos-line:has-text("קולה") [data-pa=rq][data-d="1"]`);
  await page.selectOption('#retWhy', { index: 1 }); await page.check('#retTag');
  await page.click(`${modal} [data-pa=do]`);
  await page.waitForSelector('#apPin'); await page.waitForFunction(() => document.querySelectorAll('#apBy option').length === 2);
  await page.fill('#apPin', '4826'); await page.click('#pos .pos-modal:last-child [data-v=ok]');
  await page.waitForSelector(`${modal} .pos-err`);
  assert.match(await txt(page, `${modal} .pos-err`), /הכמות גדולה ממה שנשאר/, tag);
  assert.equal(await page.evaluate(() => PosData.retPending()), 0, tag + ' ההחזרה שנדחתה לא בתור');
  await page.click(`${modal} [data-pa=x]`); await page.click(`${modal} [data-pa=x]`);
  await page.evaluate(() => { window.__w2.rejectRet = false; });

  // ---- סבב 2 (ליקוי 3): מכירה שהשרת דחה (אישור פג) – הודעה, "מכירות שנדחו", נורית אדומה, והמכירה הבאה נשלחת ----
  await page.evaluate(() => { window.__w2.rejSale = true; });
  await cat('bake'); await page.waitForFunction(() => document.querySelectorAll('#pos .pos-row').length === 1);
  await page.click('#pos .pos-row:has-text("לחמניה")');
  await page.click('#pos [data-pa=payM][data-v=cash]'); await page.click(`${modal} [data-pa=m][data-v=cash]`); await page.click(`${modal} [data-pa=all]`);
  await page.waitForFunction(() => PosData.rejected().length === 1, null, { timeout: 10000 });
  await page.waitForSelector('#pos .pos-toast.bad');
  assert.match(await txt(page, '#pos .pos-toast.bad'), /נדחתה|נדחו/, tag);
  assert.equal(await page.evaluate(() => PosData.net().net), 'err', tag + ' נורית אדומה');
  await page.click('#pos .pos-row:has-text("לחמניה")');
  await page.click('#pos [data-pa=payM][data-v=cash]'); await page.click(`${modal} [data-pa=m][data-v=cash]`); await page.click(`${modal} [data-pa=all]`);
  await page.waitForFunction(() => PosData.net().pending === 0, null, { timeout: 10000 });
  const nos = await page.evaluate(() => window.__w2.calls.filter((c) => c.fn === 'posSale').map((c) => c.b.seq));
  assert.equal(nos[nos.length - 1], 3, tag + ' המכירה הבאה נשלחה עם המספר הבא בשרת (בלי חור): ' + nos.join(','));

  // ---- סבב 3 – POC-A: הנחת עגלה בסכום קבוע (2 ₪ = 10%) אושרה ע"י אחראי, ואז ירדה כמות (13.3%) – לפני הגבייה מתבקש אישור חדש
  //      עם האחוז הנוכחי (מעל 10% – מנהל), והמכירה נשלחת עם האישור החדש. סירוב – ההנחה יורדת, הקופאי רואה את הסכום החדש, לא גובים ----
  const sales = async () => page.evaluate(() => window.__w2.calls.filter((c) => c.fn === 'posSale').map((c) => c.b));
  const approvals = async () => page.evaluate(() => window.__w2.calls.filter((c) => c.fn === 'posAuth' && c.b.op === 'approve').map((c) => c.b));
  const pin = async () => { await page.waitForSelector('#apPin'); await page.waitForFunction(() => document.querySelectorAll('#apBy option').length >= 1); await page.fill('#apPin', '4826'); await page.click(`${modal} [data-v=ok]`); await page.waitForFunction(() => !document.querySelector('#apPin')); };
  const cartDisc = async (amt) => { await page.click('#pos [data-pa=disc]'); await page.click(`${modal} [data-sc=all]`); await page.fill('#dAmt', amt); await page.click(`${modal} [data-v=ok]`); };
  const cash = async () => { await page.click(`${modal} [data-pa=m][data-v=cash]`); await page.click(`${modal} [data-pa=all]`); await page.waitForSelector('#posChg'); };
  await cat('drinks'); await page.waitForFunction(() => document.querySelectorAll('#pos .pos-row').length === 2);
  const colas = async (n) => { for (let i = 0; i < n; i++) await page.click('#pos .pos-row:has-text("קולה")'); };
  for (const refuse of [false, true]) {
    await colas(4); assert.equal(await tot(), '₪20.00', tag);
    await cartDisc('2');
    await page.waitForSelector('#apPin'); assert.match(await txt(page, `${modal} h2`), /נדרש אישור אחראי/, tag + ' 10% – אחראי');
    await pin(); assert.equal(await tot(), '₪18.00', tag);
    const apLead = await page.evaluate(() => window.POS_DEBUG.S.manDisc.ap);
    await page.click('#pos [data-pa=qty][data-d="-1"]'); assert.equal(await tot(), '₪13.00', tag + ' העגלה קטנה, ההנחה בסכום קבוע');
    const n0 = (await sales()).length;
    await page.click('#pos [data-pa=payM][data-v=cash]');
    await page.waitForSelector('#apPin');
    assert.match(await txt(page, `${modal} h2`), /נדרש אישור מנהל/, tag + ' POC-A: 13.3% – אישור חדש של מנהל לפני הגבייה');
    assert.match(await txt(page, `${modal} .pos-ask`), /13\.3%.*לתשלום: ₪13\.00/, tag + ' האחוז הנוכחי והסכום לתשלום');
    if (refuse) {
      await page.click(`${modal} [data-v=no]`); await page.waitForFunction(() => !document.querySelector('#pos .pos-modal'));
      assert.equal(await tot(), '₪15.00', tag + ' בלי אישור – ההנחה ירדה, הסכום החדש מוצג');
      assert.match(await txt(page, '#pos .pos-toast.warn'), /הוסרה.*₪15\.00/, tag);
      assert.equal((await sales()).length, n0, tag + ' לא נשלחה מכירה ולא נפתח תשלום');
      await page.click('#pos [data-pa=payM][data-v=cash]'); await cash();
      const s = (await sales()).pop(); assert.deepEqual([s.gross, s.manDisc], [1500, undefined], tag + ' נגבה הסכום החדש, בלי הנחה');
    } else {
      await pin();
      const ap = (await approvals()).pop();
      assert.deepEqual([ap.by, ap.ref, ap.need, ap.pct], ['u_mgr', 'cart', 'manager', 13.34], tag + ' האישור החדש – לעגלה, לאחוז הנוכחי');
      await cash();
      const s = (await sales()).pop();
      assert.equal(s.gross, 1300, tag); assert.equal(s.manDisc.amt, 200);
      assert.ok(/^ApW2test/.test(s.manDisc.ap) && s.manDisc.ap !== apLead, tag + ' המכירה נשלחה עם האישור החדש');
    }
  }
  // ---- סבב 3 – POC-B: 10% על שורה (אחראי) ואז 10% על העגלה – ביחד 19%, מעל התקרה של אחראי: חלון האישור של ההנחה השנייה דורש מנהל ----
  await colas(4); assert.equal(await tot(), '₪20.00', tag);
  await page.click('#pos [data-pa=disc]'); await page.fill('#dPct', '10'); await page.click(`${modal} [data-v=ok]`);
  await page.waitForSelector('#apPin'); assert.match(await txt(page, `${modal} h2`), /נדרש אישור אחראי/, tag); await pin();
  await page.click('#pos [data-pa=disc]'); await page.click(`${modal} [data-sc=all]`); await page.fill('#dPct', '10'); await page.click(`${modal} [data-v=ok]`);
  await page.waitForSelector('#apPin');
  assert.match(await txt(page, `${modal} h2`), /נדרש אישור מנהל/, tag + ' POC-B: ההנחה השנייה חורגת מהתקרה המשותפת – מנהל');
  await pin(); assert.equal(await tot(), '₪16.20', tag);
  const nB = (await sales()).length;
  await page.click('#pos [data-pa=payM][data-v=cash]'); await cash();
  const sB = await sales(); assert.equal(sB.length, nB + 1, tag + ' בלי בקשת אישור נוספת');
  assert.equal(sB[sB.length - 1].gross, 1620, tag);
  assert.ok(sB[sB.length - 1].lines[0].mdisc.ap && sB[sB.length - 1].manDisc.ap, tag + ' שני האישורים נשלחו');

  // ---- סבב 2 (ליקוי 5): החזרה בלי רשת (אחראי – בלי אישור): בלי קבלה ובלי מגירה; כשהשרת מאשר – הודעה "אפשר להחזיר כסף", קבלה ומגירה ----
  await page.evaluate(async () => { SY.perms = { posMgr: true }; });
  await page.evaluate(() => window.posClose()); await page.waitForFunction(() => !document.querySelector('#pos'));
  await page.evaluate(() => window.posOpen()); await page.waitForSelector('#pos #posTiles .pos-t');
  const pr0 = await page.evaluate(() => [PosUI.UI.printed.filter((p) => p.kind === 'ret').length, PosUI.UI.drawer.filter((x) => x === 'refund').length]);
  await ctx.setOffline(true); await page.evaluate(() => { window.__w2.off = true; });
  await page.click('#pos [data-pa=nav][data-v=ret]');
  await page.waitForSelector(`${modal} [data-pa=pick][data-no="2"]`); await page.click(`${modal} [data-pa=pick][data-no="2"]`);
  await page.click(`${modal} .pos-line:has-text("לחמניה") [data-pa=rq][data-d="1"]`);
  await page.selectOption('#retWhy', { index: 1 }); await page.check('#retTag');
  await page.click(`${modal} [data-pa=do]`);
  await page.waitForFunction(() => !document.querySelector('#pos .pos-modal'));
  await page.waitForSelector('#pos .pos-toast.warn');
  assert.match(await txt(page, '#pos .pos-toast.warn'), /אין להחזיר כסף/, tag);
  let pr1 = await page.evaluate(() => [PosUI.UI.printed.filter((p) => p.kind === 'ret').length, PosUI.UI.drawer.filter((x) => x === 'refund').length]);
  assert.deepEqual(pr1, pr0, tag + ' ממתינה – בלי קבלה ובלי מגירה');
  assert.equal((await page.evaluate(() => PosData.dayStats())).returns, 2, tag + ' רק ההחזרות שאושרו קודם בדוח היום (כולל זו של מכירה מקופה אחרת – הכסף יצא מהמגירה הזו)');
  await page.evaluate(() => { window.__w2.off = false; }); await ctx.setOffline(false);
  await page.waitForFunction(([p0, d0]) => PosUI.UI.printed.filter((p) => p.kind === 'ret').length > p0 && PosUI.UI.drawer.filter((x) => x === 'refund').length > d0, pr0, { timeout: 15000 }); // 17.12.2026: יותר ממה שהיה לפני (בגודל השני כבר היו 2 – ההמתנה הקודמת עברה מיד)
  pr1 = await page.evaluate(() => [PosUI.UI.printed.filter((p) => p.kind === 'ret').length, PosUI.UI.drawer.filter((x) => x === 'refund').length]);
  assert.deepEqual(pr1, [pr0[0] + 1, pr0[1] + 1], tag + ' אושרה – קבלה ומגירה');
  assert.match(await page.evaluate(() => [...document.querySelectorAll('#pos .pos-toast, .pos-toast')].map((x) => x.textContent).join(' ')), /אפשר להחזיר כסף/, tag);
  assert.equal((await page.evaluate(() => PosData.dayStats())).returns, 3, tag + ' עכשיו בדוח היום');

  // בלי גלישה אופקית, בלי שגיאות JS
  const ov = await page.evaluate(() => document.querySelector('#pos').scrollWidth - document.querySelector('#pos').clientWidth);
  assert.ok(ov <= 0, tag + ' overflow ' + ov);
  assert.deepEqual(errs.filter((e) => /pos|Pos/.test(e)), [], tag + ' שגיאות JS');
  await browser.close();
}

(async () => {
  for (const [w, h] of [[390, 844], [1280, 800]]) { await run(w, h); console.log('ok', w); }
  console.log('PASS');
})().catch((e) => { console.error(e); process.exit(1); });
