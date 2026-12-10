'use strict';
// 10.12.2026 – גיטי: הורדה דרך הטלפון ו"פתח והורד" בצד המכשיר (app-source/www/sec-agent-dl.js). בלי דפדפן ובלי רשת:
// הקובץ רץ ב-vm עם window מדומה (Capacitor, CapacitorHttp, fnCall). בודק: dl:1 רק בטלפון עם CapacitorHttp, חסימת כתובות פנימיות,
// 25 שניות ו-7MB, שליחה ל-secDevFile, הודעת "מורידה דרך הטלפון…", כרטיס open עם כפתור "פתח והורד" (window.open _system).
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'app-source', 'www', 'sec-agent-dl.js'), 'utf8');
const PDF64 = Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF').toString('base64');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let W, calls, reqs, opened, timers;
function load(o) {
  o = o || {};
  calls = []; reqs = []; opened = []; timers = [];
  const httpPlug = { request: async (q) => { reqs.push(q); return typeof o.resp === 'function' ? o.resp(q) : o.resp || { status: 200, url: q.url, headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="101.pdf"' }, data: PDF64 }; } };
  W = {
    __sec: { msgs: [] },
    Capacitor: o.web ? { isNativePlatform: () => false, Plugins: {} } : { isNativePlatform: () => true, Plugins: o.noHttp ? {} : { CapacitorHttp: httpPlug } },
    fnCall: async (n, d) => { calls.push([n, d]); if (n === 'secChat') return o.chat || { reply: 'x', cards: [] }; if (n === 'secDevFile') return o.dev || { ok: true, sent: true, text: 'נשלח לקבוצה "א" (הורד דרך הטלפון): 101.pdf' }; return {}; },
    open: (u, t) => { opened.push([u, t]); },
  };
  const ctx = { window: W, ACT: {}, esc, toast: () => {}, cur: () => ({ v: 'sec' }), rerender: () => {}, URL, Promise, Object, Math, String, Array, setTimeout: (f, ms) => { timers.push(ms); const t = setTimeout(f, ms === 300 ? 0 : ms); if (ms > 1000) t.unref(); return t; } };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  W.ACT = ctx.ACT;
  return W.__secDl;
}
const tick = () => new Promise((r) => setTimeout(r, 15));
const DL = (o) => Object.assign({ k: 'dl', id: 'a'.repeat(24), url: 'https://www.gov.il/BlobFolder/101.pdf', auto: true }, o || {});
const chatWith = async (cards, o) => { load(Object.assign({ chat: { reply: 'x', cards } }, o || {})); const r = await W.fnCall('secChat', { text: 'q' }); await tick(); await tick(); return r; };

describe('sec-agent-dl.js (צד המכשיר)', () => {
  beforeEach(() => load());
  it('כתובת: https בלבד; חסימת IP, localhost, שם בלי נקודה, שמות פנימיים, פורט אחר ופרטי כניסה', () => {
    const D = load();
    assert.equal(D.urlOk('https://www.gov.il/a.pdf'), 'https://www.gov.il/a.pdf');
    assert.equal(D.urlOk('https://www.gov.il:443/a.pdf'), 'https://www.gov.il/a.pdf');
    for (const u of ['http://www.gov.il/a.pdf', 'https://192.168.1.1/a.pdf', 'https://10.0.0.1/', 'https://0x7f.1/', 'https://2130706433/', 'https://[::1]/', 'https://localhost/a.pdf',
      'https://router/a.pdf', 'https://nas.local/a.pdf', 'https://x.internal/', 'https://www.gov.il:8443/a.pdf', 'https://u:p@www.gov.il/a.pdf', 'javascript:alert(1)', '', 'https://a.b.123/'])
      assert.equal(D.urlOk(u), '', u);
  });
  it('secChat: dl:1 רק בטלפון עם CapacitorHttp; בדפדפן / בלי הרכיב – בלי dl', async () => {
    load(); await W.fnCall('secChat', { text: 'q' }); assert.equal(calls[0][1].dl, 1);
    load({ web: true }); await W.fnCall('secChat', { text: 'q' }); assert.ok(!('dl' in calls[0][1]));
    load({ noHttp: true }); await W.fnCall('secChat', { text: 'q' }); assert.ok(!('dl' in calls[0][1]));
    load(); await W.fnCall('secState', {}); assert.ok(!('dl' in calls[0][1]), 'רק secChat');
  });
  it('כרטיס dl עם auto – מוריד (25 שניות), מציג "מורידה דרך הטלפון…", שולח ל-secDevFile עם הבתים, השם והכתובת הסופית', async () => {
    await chatWith([DL()]);
    assert.equal(reqs.length, 1); assert.equal(reqs[0].url, 'https://www.gov.il/BlobFolder/101.pdf'); assert.equal(reqs[0].responseType, 'blob');
    assert.ok(reqs[0].connectTimeout <= 25000 && reqs[0].connectTimeout > 24000); assert.ok(reqs[0].readTimeout <= 25000 && reqs[0].readTimeout > 24000);
    assert.ok(timers.some((t) => t <= 25000 && t > 24000)); assert.equal(reqs[0].disableRedirects, true, 'הפניות – רק אחרי בדיקה');
    const dv = calls.find((c) => c[0] === 'secDevFile');
    assert.ok(dv, 'נשלח לשרת'); assert.equal(dv[1].id, 'a'.repeat(24)); assert.equal(dv[1].b64, PDF64); assert.equal(dv[1].cd, 'attachment; filename="101.pdf"'); assert.equal(dv[1].fu, 'https://www.gov.il/BlobFolder/101.pdf');
    assert.equal(W.__sec.msgs.length, 1); assert.match(W.__sec.msgs[0].text, /^נשלח לקבוצה/);
    assert.match(W.__secDl.cardH(DL()), /נשלח דרך הטלפון/); assert.doesNotMatch(W.__secDl.cardH(DL()), /secDlOpen/);
  });
  it('בזמן ההורדה – ההודעה "מורידה דרך הטלפון…"', async () => {
    let release; load({ chat: { reply: 'x', cards: [DL()] }, resp: () => new Promise((r) => { release = r; }) });
    await W.fnCall('secChat', { text: 'q' }); await tick();
    assert.equal(W.__sec.msgs[0].text, 'מורידה דרך הטלפון…'); assert.match(W.__secDl.cardH(DL()), /מורידה דרך הטלפון/);
    release({ status: 200, url: DL().url, headers: {}, data: PDF64 }); await tick();
  });
  it('כרטיס dl בלי auto (טעינה מחדש) – לא מוריד; מציג "פתח והורד"', async () => {
    await chatWith([DL({ auto: false })]);
    assert.equal(reqs.length, 0); assert.match(W.__secDl.cardH(DL()), /data-a="secDlOpen"/);
  });
  it('כתובת פנימית בכרטיס – לא מוריד ולא שולח', async () => {
    await chatWith([DL({ url: 'https://192.168.1.1/x.pdf' })]);
    assert.equal(reqs.length, 0); assert.equal(calls.filter((c) => c[0] === 'secDevFile').length, 0);
  });
  it('גדול מ-7MB (לפי content-length או לפי הנתונים) – לא נשלח לשרת; הודעה עם "פתח והורד"', async () => {
    await chatWith([DL()], { resp: (q) => ({ status: 200, url: q.url, headers: { 'Content-Length': String(8 * 1024 * 1024) }, data: PDF64 }) });
    assert.equal(calls.filter((c) => c[0] === 'secDevFile').length, 0); assert.match(W.__sec.msgs[0].text, /7MB.*פתח והורד/);
    await chatWith([DL()], { resp: (q) => ({ status: 200, url: q.url, headers: {}, data: 'A'.repeat(Math.ceil(7 * 1024 * 1024 / 3) * 4 + 4) }) });
    assert.equal(calls.filter((c) => c[0] === 'secDevFile').length, 0); assert.match(W.__sec.msgs[0].text, /7MB/);
    assert.equal(W.__secDl.sizeOf('QUJD'), 3); assert.equal(W.__secDl.sizeOf('QUI='), 2);
  });
  it('האתר חוסם גם את הטלפון (403) – לא נשלח; הודעה וכפתור "פתח והורד"', async () => {
    await chatWith([DL()], { resp: { status: 403, headers: {}, data: 'blocked' } });
    assert.equal(calls.filter((c) => c[0] === 'secDevFile').length, 0); assert.match(W.__sec.msgs[0].text, /403/);
    assert.match(W.__secDl.cardH(DL()), /פתח והורד/);
  });
  it('השרת דחה (למשל סוג קובץ) – ההודעה של השרת + "פתח והורד"', async () => {
    await chatWith([DL()], { dev: { ok: false, code: 'bad-file', text: 'סוג הקובץ לא נתמך. לא נשלח.' } });
    assert.match(W.__sec.msgs[0].text, /^סוג הקובץ לא נתמך\. לא נשלח\.\n.*פתח והורד/);
  });
  describe('סבב בדיקה 1: הפניות', () => {
    const sent = () => calls.filter((c) => c[0] === 'secDevFile');
    const redir = (map) => (q) => (map[q.url] ? { status: 302, url: q.url, headers: { Location: map[q.url] }, data: '' } : { status: 200, url: q.url, headers: {}, data: PDF64 });
    it('הרכיב החזיר כתובת סופית פנימית (192.168.1.1) – לא נשלח לשרת; "פתח והורד"', async () => {
      await chatWith([DL()], { resp: () => ({ status: 200, url: 'https://192.168.1.1/backup.pdf', headers: {}, data: PDF64 }) });
      assert.equal(sent().length, 0); assert.match(W.__sec.msgs[0].text, /הפניה לכתובת לא מותרת.*פתח והורד/); assert.match(W.__secDl.cardH(DL()), /secDlOpen/);
    });
    for (const [lab, to] of [['IP פנימי', 'https://192.168.1.1/backup.pdf'], ['localhost', 'https://localhost/x.pdf'], ['שם בלי נקודה', 'https://nas/x.pdf'], ['http', 'http://files.example/101.pdf'],
      ['אתר לא רשמי בפורט 8443', 'https://files.example:8443/101.pdf'], ['כתובת ארוכה מ-2000', 'https://cdn.files.example/101.pdf?sig=' + 'a'.repeat(2000)], ['יחסית לפורט אחר', '//files.example:8443/x.pdf']]) {
      it('הפניה (302) ל' + lab + ' – לא פונים אליה ולא נשלח לשרת', async () => {
        await chatWith([DL()], { resp: redir({ [DL().url]: to }) });
        assert.equal(reqs.length, 1, 'בלי פנייה לכתובת ההפניה'); assert.equal(sent().length, 0); assert.match(W.__sec.msgs[0].text, /פתח והורד/);
      });
    }
    it('הפניה לכתובת תקינה – נבדקת, מורידים ממנה, והיא נשלחת לשרת כ-fu (השרת מחליט אם לשאול)', async () => {
      await chatWith([DL()], { resp: redir({ [DL().url]: '/other/101.pdf', 'https://www.gov.il/other/101.pdf': 'https://files.example/101.pdf' }) });
      assert.deepEqual(reqs.map((q) => q.url), [DL().url, 'https://www.gov.il/other/101.pdf', 'https://files.example/101.pdf']);
      assert.ok(reqs.every((q) => q.disableRedirects === true)); assert.equal(sent()[0][1].fu, 'https://files.example/101.pdf');
    });
    it('יותר מ-3 הפניות – לא נשלח', async () => {
      const m = {}; for (let i = 0; i < 5; i++) m[i ? 'https://www.gov.il/r' + i : DL().url] = 'https://www.gov.il/r' + (i + 1);
      await chatWith([DL()], { resp: redir(m) });
      assert.equal(reqs.length, 4); assert.equal(sent().length, 0); assert.match(W.__sec.msgs[0].text, /יותר מדי הפניות/);
    });
  });
  it('כרטיס open: הסבר וכפתור; לחיצה פותחת את הדפדפן של הטלפון (_system)', () => {
    load();
    const h = W.__secDl.cardH({ k: 'open', url: 'https://www.gov.il/BlobFolder/101.pdf' });
    assert.match(h, /הורידו, ואז שתפו לאפליקציה ובחרו קבוצה/); assert.match(h, /data-a="secDlOpen"/);
    W.ACT.secDlOpen({ dataset: { u: 'https://www.gov.il/BlobFolder/101.pdf' } });
    assert.deepEqual(opened, [['https://www.gov.il/BlobFolder/101.pdf', '_system']]);
    W.ACT.secDlOpen({ dataset: { u: 'https://127.0.0.1/x' } }); assert.equal(opened.length, 1);
    assert.equal(W.__secDl.cardH({ k: 'open', url: 'http://x.example/a' }), '');
  });
});
